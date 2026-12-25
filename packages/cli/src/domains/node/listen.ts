import type { Server, Socket } from "node:net";

import { Effect } from "effect";
import { HttpServerError } from "effect/http";

/** Resolves to the bound port. Closing the scope also ends open connections, upgraded ones too. */
export const listen = Effect.fnUntraced(function* (server: Server, port: number) {
	const sockets = new Set<Socket>();
	server.on("connection", (socket) => {
		sockets.add(socket);
		socket.once("close", () => sockets.delete(socket));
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
	return typeof address === "object" && address !== null ? address.port : port;
});
