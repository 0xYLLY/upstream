import { createServer } from "node:http";
import type { Socket } from "node:net";

import { Effect } from "effect";

const COOKIES = ["session=1; Path=/dev; HttpOnly", "admin=1; Path=/dev/admin", "other=1; Path=/"];

/**
 * Stands in for the shared development environment and records what reaches it.
 * It redirects to the `redirect` query parameter, answers with the bytes in `raw`, leaves accepted WebSocket connections open, and never answers an upgrade of `/silent`.
 */
export const startDevServer = Effect.fnUntraced(function* (hostname = "127.0.0.1") {
	const requests: string[] = [];
	const sockets = new Set<Socket>();
	let host = "";

	const server = createServer(async (request, response) => {
		requests.push(`${request.method} ${request.url}`);
		const { searchParams } = new URL(request.url ?? "/", `http://${host}`);
		const raw = searchParams.get("raw");
		if (raw !== null) {
			request.socket.end(raw, "latin1");
			return;
		}
		let body = "";
		for await (const chunk of request) body += String(chunk);
		const location = searchParams.get("redirect");
		if (location !== null) {
			response.statusCode = 302;
			response.setHeader("location", location);
		}
		response.setHeader("set-cookie", COOKIES);
		response.end(JSON.stringify({ marker: "dev", headers: request.headers, body }));
	});
	server.on("connection", (socket) => {
		sockets.add(socket);
		socket.on("error", () => socket.destroy());
		socket.once("close", () => sockets.delete(socket));
	});
	server.on("upgrade", (request, socket) => {
		requests.push(`UPGRADE ${request.url}`);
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
	return { host, url: `http://${host}`, requests };
});
