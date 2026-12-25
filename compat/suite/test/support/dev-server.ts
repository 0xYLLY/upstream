import { createServer } from "node:http";

import { Effect } from "effect";

/** Stands in for the shared development environment and records what reaches it. */
export const startDevServer = Effect.gen(function* () {
	const requests: string[] = [];
	const server = createServer((request, response) => {
		requests.push(`${request.method} ${request.url}`);
		response.end(JSON.stringify({ marker: "dev", host: request.headers.host }));
	});

	yield* Effect.acquireRelease(
		Effect.callback<void>((resume) => {
			server.listen(0, "127.0.0.1", () => resume(Effect.void));
		}),
		() =>
			Effect.callback<void>((resume) => {
				server.close(() => resume(Effect.void));
				server.closeAllConnections();
			}),
	);

	const address = server.address();
	if (typeof address !== "object" || address === null)
		return yield* Effect.die("The dev server has no port");
	return { host: `127.0.0.1:${address.port}`, url: `http://127.0.0.1:${address.port}`, requests };
});
