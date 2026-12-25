import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Socket } from "node:net";

import { Effect, Layer, Option } from "effect";
import { HttpServerError } from "effect/http";
import { createProxyServer } from "httpxy";
import type { ProxyServerOptions } from "httpxy";

import type { RouteTarget } from "@upstreamhq/contracts";
import {
	Gateway,
	localizeCookie,
	localizeRedirect,
	RouteTable,
	TARGET_HEADER,
} from "../../features/routing";

type Options = { port: number };

const hostnameOf = (request: IncomingMessage) =>
	(request.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();

const toProxyTarget = (value: string) => {
	const url = new URL(value);
	if (!url.hostname.startsWith("[")) return url;
	// httpxy passes a URL's hostname to Node with the brackets, which Node cannot resolve.
	return {
		protocol: url.protocol,
		hostname: url.hostname.slice(1, -1),
		port: url.port,
		pathname: url.pathname,
	};
};

const proxyOptionsFor = (target: RouteTarget): ProxyServerOptions =>
	target.kind === "local"
		? {
				target: toProxyTarget(target.url),
				// A pooled connection could belong to a process that has since been replaced.
				agent: false,
				xfwd: true,
			}
		: {
				target: toProxyTarget(target.url),
				changeOrigin: true,
				// Keep cookies on the instance's hostname.
				cookieDomainRewrite: "",
			};

const isWebSocketUpgrade = ({ method, headers }: IncomingMessage) =>
	method === "GET" && headers.upgrade?.toLowerCase() === "websocket";

/** Declines an offer such as h2c, so that the target answers with ordinary HTTP/1.1. */
const removeUpgradeOffer = ({ headers }: IncomingMessage) => {
	if (headers.upgrade === undefined) return;
	delete headers.upgrade;
	delete headers["http2-settings"];
	const kept = (headers.connection ?? "")
		.split(",")
		.filter((option) => !["upgrade", "http2-settings"].includes(option.trim().toLowerCase()))
		.join(",")
		.trim();
	if (kept === "") delete headers.connection;
	else headers.connection = kept;
};

/** Node cannot send these on, although it parses them. Codes below 200 are never final. */
const hasInvalidStatus = ({ statusCode = 0 }: IncomingMessage) =>
	statusCode < 200 || statusCode > 999;

/** Removes what Node parses but throws on when it writes, which would end the runtime. */
const repairHead = (response: IncomingMessage) => {
	const { statusMessage = "" } = response;
	// Tab and the printable characters of Latin-1.
	if (!/^[\t\x20-\x7e\x80-\xff]*$/.test(statusMessage)) response.statusMessage = "";
	// The gateway does not forward trailers, and only a chunked response may announce them.
	delete response.headers.trailer;
};

const describeFailure = (target: RouteTarget) =>
	target.kind === "local"
		? "The local process gave no valid answer. The request was not sent to the dev target.\n"
		: "The dev target gave no valid answer.\n";

const sendFailure = (response: ServerResponse, target: RouteTarget) => {
	if (response.writableEnded) return;
	if (response.headersSent) {
		response.destroy();
		return;
	}
	response.writeHead(502, { "content-type": "text/plain" });
	response.end(describeFailure(target));
};

export const layerGateway = ({ port }: Options) =>
	Layer.effect(
		Gateway,
		Effect.gen(function* () {
			const routes = yield* RouteTable;
			const findTarget = (request: IncomingMessage) =>
				Option.getOrUndefined(Effect.runSync(routes.lookup(hostnameOf(request))));

			const proxy = createProxyServer();
			const targets = new WeakMap<IncomingMessage, RouteTarget>();
			// An error thrown in this listener would end the runtime.
			proxy.on("proxyRes", (response, request, clientResponse) => {
				const target = targets.get(request);
				if (target !== undefined && hasInvalidStatus(response)) {
					// httpxy forwards nothing once the client has its answer.
					sendFailure(clientResponse, target);
					response.destroy();
					return;
				}
				repairHead(response);
				if (target?.kind === "dev") {
					const { location, "set-cookie": cookies } = response.headers;
					if (location !== undefined)
						response.headers.location = localizeRedirect({
							location,
							fallback: target.url,
							requestUrl: request.url ?? "/",
						});
					if (cookies !== undefined)
						response.headers["set-cookie"] = cookies.map((cookie) =>
							localizeCookie(cookie, target.url),
						);
				}
				delete response.headers[TARGET_HEADER];
				// This header describes the connection to the target, not the one to the client.
				delete response.headers.connection;
			});
			proxy.on("proxyReq", (outgoing, request, response) => {
				// Node reports no error when a target switches protocols without being asked.
				outgoing.once("upgrade", (_response, socket) => {
					socket.destroy();
					const target = targets.get(request);
					if (target !== undefined) sendFailure(response, target);
				});
			});
			proxy.on("proxyReqWs", (outgoing, _request, client) => {
				// httpxy leaves the target connection open when the client closes without an error.
				client.once("close", () => outgoing.destroy());
				outgoing.once("upgrade", (_response, target) => {
					client.once("close", () => target.destroy());
				});
			});

			const server = createServer({
				// An upload can take longer than Node's default limit of five minutes.
				requestTimeout: 0,
				headersTimeout: 60_000,
				// Every other offer becomes an ordinary request.
				shouldUpgradeCallback: isWebSocketUpgrade,
			});
			const sockets = new Set<Socket>();
			server.on("connection", (socket) => {
				sockets.add(socket);
				socket.once("close", () => sockets.delete(socket));
			});

			// Each request picks its target once. A failure is reported, never sent elsewhere.
			server.on("request", (request, response) => {
				const target = findTarget(request);
				if (target === undefined) {
					response.writeHead(404, { "content-type": "text/plain" });
					response.end("No service has this hostname.\n");
					return;
				}
				response.setHeader(TARGET_HEADER, target.kind);
				targets.set(request, target);
				removeUpgradeOffer(request);
				proxy
					.web(request, response, proxyOptionsFor(target))
					.catch(() => sendFailure(response, target));
			});
			server.on("upgrade", (request, socket: Socket, head) => {
				// Node removes its own listener before this event. An unhandled error ends the runtime.
				socket.on("error", () => socket.destroy());
				const target = findTarget(request);
				if (target === undefined) {
					socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
					return;
				}
				proxy
					.ws(request, socket, proxyOptionsFor(target), head)
					.catch(() => socket.destroy());
			});

			yield* Effect.acquireRelease(
				Effect.callback<void, HttpServerError.ServeError>((resume) => {
					server.once("error", (cause) =>
						resume(Effect.fail(new HttpServerError.ServeError({ cause }))),
					);
					server.listen(port, "127.0.0.1", () => resume(Effect.void));
				}),
				() =>
					Effect.callback<void>((resume) => {
						server.close(() => resume(Effect.void));
						for (const socket of sockets) socket.destroy();
					}),
			);
			const address = server.address();
			const boundPort = typeof address === "object" && address !== null ? address.port : port;

			return Gateway.of({
				hostnameOf: (instanceId) => `${instanceId}.localhost`,
				urlOf: (instanceId) => `http://${instanceId}.localhost:${boundPort}`,
			});
		}),
	);
