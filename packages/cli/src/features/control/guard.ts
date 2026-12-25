import { Effect } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";

type RequestHeaders = Readonly<Record<string, string | undefined>>;

/**
 * Accepts the dashboard's own requests and clients that are not browsers.
 *
 * The Host check stops a website that points its own domain at the loopback address. The Origin
 * and Sec-Fetch-Site checks stop a website that sends requests to the real address.
 */
export const isTrustedRequest = (headers: RequestHeaders, port: number) => {
	const { host, origin } = headers;
	const site = headers["sec-fetch-site"];
	if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) return false;
	if (origin !== undefined && origin !== `http://${host}`) return false;
	return site === undefined || site === "same-origin" || site === "none";
};

/** Follows a link to the dashboard, which only loads the page. */
const isPageLoad = (request: HttpServerRequest.HttpServerRequest) =>
	request.method === "GET" && request.url === "/";

export const layerGuard = HttpRouter.middleware(
	Effect.gen(function* () {
		const { address } = yield* HttpServer.HttpServer;
		const port = "port" in address ? address.port : 0;

		return (effect) =>
			Effect.gen(function* () {
				const request = yield* HttpServerRequest.HttpServerRequest;
				const headers = isPageLoad(request)
					? { host: request.headers.host }
					: request.headers;
				if (!isTrustedRequest(headers, port))
					return HttpServerResponse.text("Forbidden", { status: 403 });

				return HttpServerResponse.setHeaders(yield* effect, {
					"content-security-policy": "default-src 'self'; frame-ancestors 'none'",
					"x-content-type-options": "nosniff",
				});
			});
	}),
	{ global: true },
);
