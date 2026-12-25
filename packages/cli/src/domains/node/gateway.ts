import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";

import { Effect, Layer, Option } from "effect";
import { HttpServerError } from "effect/http";
import { createProxyServer } from "httpxy";
import type { ProxyServerOptions } from "httpxy";

import type { RouteTarget } from "@upstreamhq/contracts";
import { Gateway, RouteTable, TARGET_HEADER } from "../../features/routing";
import { startPortless } from "./portless";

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
			}
		: {
				target: toProxyTarget(target.url),
				changeOrigin: true,
				// Keep cookies on the instance's hostname.
				cookieDomainRewrite: "",
			};

/** Keeps a redirect within the dev target on the instance's hostname. */
const rewriteLocation = (location: string, fallback: string, host: string) => {
	const { host: fallbackHost, protocol } = new URL(fallback);
	// A relative location does not parse here. It needs no change, because it names no host.
	const url = URL.parse(location.startsWith("//") ? `${protocol}${location}` : location);
	if (url === null || url.host !== fallbackHost) return location;
	url.protocol = "http:";
	// Setting a host without a port would keep the old port.
	url.port = "";
	url.host = host;
	return url.href;
};

// Portless adds these. They describe this computer, not an address that dev could use.
const FORWARDED_HEADERS = ["for", "host", "port", "proto"].map((name) => `x-forwarded-${name}`);

const describeFailure = (target: RouteTarget) =>
	target.kind === "local"
		? "The local process did not answer. The request was not sent to the dev target.\n"
		: "The dev target did not answer.\n";

export const layerGateway = ({ port }: Options) =>
	Layer.effect(
		Gateway,
		Effect.gen(function* () {
			const routes = yield* RouteTable;
			const findTarget = (request: IncomingMessage) => {
				const target = Option.getOrUndefined(
					Effect.runSync(routes.lookup(hostnameOf(request))),
				);
				if (target?.kind === "dev")
					for (const name of FORWARDED_HEADERS) delete request.headers[name];
				return target;
			};

			const proxy = createProxyServer();
			const fallbacks = new WeakMap<IncomingMessage, string>();
			// An error thrown in this listener would end the runtime.
			proxy.on("proxyRes", (response, request) => {
				const fallback = fallbacks.get(request);
				const { location } = response.headers;
				const { host } = request.headers;
				if (fallback !== undefined && location !== undefined && host !== undefined)
					response.headers.location = rewriteLocation(location, fallback, host);
				delete response.headers[TARGET_HEADER];
				response.headers.connection = "close";
			});
			proxy.on("proxyReqWs", (outgoing, _request, client) => {
				// httpxy leaves the target connection open when the client closes without an error.
				client.once("close", () => outgoing.destroy());
				outgoing.once("upgrade", (_response, target) => {
					client.once("close", () => target.destroy());
				});
			});

			// An upload can take longer than Node's default limit of five minutes.
			const server = createServer({ requestTimeout: 0, headersTimeout: 60_000 });
			const sockets = new Set<Socket>();
			server.on("connection", (socket) => {
				sockets.add(socket);
				socket.once("close", () => sockets.delete(socket));
			});

			// Each request picks its target once. A failure is reported, never sent elsewhere.
			server.on("request", (request, response) => {
				// Portless repeats a GET that fails on a reused connection.
				response.shouldKeepAlive = false;
				const target = findTarget(request);
				if (target === undefined) {
					response.writeHead(404, { "content-type": "text/plain" });
					response.end("No service has this hostname.\n");
					return;
				}
				response.setHeader(TARGET_HEADER, target.kind);
				if (target.kind === "dev") fallbacks.set(request, target.url);
				proxy.web(request, response, proxyOptionsFor(target)).catch(() => {
					if (response.headersSent) {
						response.destroy();
						return;
					}
					response.writeHead(502, { "content-type": "text/plain" });
					response.end(describeFailure(target));
				});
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
					server.listen(0, "127.0.0.1", () => resume(Effect.void));
				}),
				() =>
					Effect.callback<void>((resume) => {
						server.close(() => resume(Effect.void));
						for (const socket of sockets) socket.destroy();
					}),
			);
			const address = server.address();
			const targetPort = typeof address === "object" && address !== null ? address.port : 0;
			const portless = yield* startPortless({ port, targetPort });

			return Gateway.of({
				hostnameOf: (instanceId) => `${instanceId}.localhost`,
				urlOf: (instanceId) => `http://${instanceId}.localhost:${portless.port}`,
				publish: portless.publish,
				withdraw: portless.withdraw,
				failure: portless.failure,
			});
		}),
	);
