import { createServer } from "node:net";

import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";

import { makeLocalPorts } from "../src/domains/node/local-ports";

const listen = (host: string) =>
	Effect.acquireRelease(
		Effect.callback<{ port: number; close: Effect.Effect<void> }>((resume) => {
			const server = createServer();
			server.once("error", (error) => resume(Effect.die(error)));
			server.listen(0, host, () => {
				const address = server.address();
				const port = typeof address === "object" && address !== null ? address.port : 0;
				const close = Effect.callback<void>((done) => {
					server.close(() => done(Effect.void));
				});
				resume(Effect.succeed({ port, close }));
			});
		}),
		({ close }) => close,
	);

describe("local ports", () => {
	for (const host of ["127.0.0.1", "::1"]) {
		it.effect(`skips a port that something else uses on ${host}`, () =>
			Effect.gen(function* () {
				const used = yield* listen(host);
				const free = yield* listen("127.0.0.1");
				yield* free.close;

				const candidates = [used.port, free.port];
				const ports = makeLocalPorts(Effect.sync(() => candidates.shift() ?? 0));
				assert.strictEqual(yield* ports.reserve, free.port);
			}),
		);
	}

	it.effect("does not reserve the same port twice", () =>
		Effect.gen(function* () {
			const first = yield* listen("127.0.0.1");
			const second = yield* listen("127.0.0.1");
			yield* first.close;
			yield* second.close;

			const candidates = [first.port, first.port, second.port];
			const ports = makeLocalPorts(Effect.sync(() => candidates.shift() ?? 0));
			assert.strictEqual(yield* ports.reserve, first.port);
			assert.strictEqual(yield* ports.reserve, second.port);
		}),
	);
});
