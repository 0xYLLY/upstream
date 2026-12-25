import { createServer } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import type { Socket } from "node:net";

import { Effect } from "effect";

/**
 * Stands in for the shared development environment and records what reaches it.
 * It leaves accepted WebSocket connections open and never answers an upgrade of `/silent`.
 */
export const startDevServer = Effect.fnUntraced(function* (hostname = "127.0.0.1") {
	const requests: string[] = [];
	const requestHeaders: IncomingHttpHeaders[] = [];
	const sockets = new Set<Socket>();
	let host = "";

	const server = createServer((request, response) => {
		requests.push(`${request.method} ${request.url}`);
		requestHeaders.push(request.headers);
		if (request.url === "/redirect")
			response.writeHead(302, { location: `http://${host}/landing?a=1` });
		if (request.url === "/relative-redirect") response.writeHead(302, { location: "landing" });
		if (request.url === "/malformed-redirect") response.writeHead(302, { location: "http://" });
		response.end(JSON.stringify({ marker: "dev", host: request.headers.host }));
	});
	server.on("connection", (socket) => {
		sockets.add(socket);
		socket.on("error", () => socket.destroy());
		socket.once("close", () => sockets.delete(socket));
	});
	server.on("upgrade", (request, socket) => {
		requests.push(`UPGRADE ${request.url}`);
		requestHeaders.push(request.headers);
		if (request.url === "/silent") return;
		socket.write(
			"HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\ndev",
		);
	});

	yield* Effect.acquireRelease(
		Effect.callback<void>((resume) => {
			server.once("error", (error) => resume(Effect.die(error)));
			server.listen(0, hostname, () => resume(Effect.void));
		}),
		() =>
			Effect.callback<void>((resume) => {
				server.close(() => resume(Effect.void));
				for (const socket of sockets) socket.destroy();
			}),
	);

	const address = server.address();
	if (typeof address !== "object" || address === null)
		return yield* Effect.die("The dev server has no port");
	host = `${hostname.includes(":") ? `[${hostname}]` : hostname}:${address.port}`;
	return { host, url: `http://${host}`, requests, requestHeaders };
});
