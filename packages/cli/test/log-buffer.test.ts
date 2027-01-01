import { assert, it } from "@effect/vitest";
import { Effect, Fiber, Stream } from "effect";

import { makeLogBuffer } from "../src/features/instances/log-buffer";

it.effect("keeps the latest lines and continues with live ones", () =>
	Effect.gen(function* () {
		const logs = yield* makeLogBuffer;
		for (let line = 1; line <= 1002; line += 1) yield* logs.append("stdout", `line ${line}`);

		const kept = yield* logs.tail({ isFollowing: false }).pipe(Stream.runCollect);
		assert.strictEqual(kept.length, 1000);
		assert.strictEqual(kept[0]?.text, "line 3");

		const follower = yield* logs
			.tail({ isFollowing: true })
			.pipe(
				Stream.take(1001),
				Stream.runCollect,
				Effect.forkChild({ startImmediately: true }),
			);
		yield* logs.append("stderr", "live");
		const followed = yield* Fiber.join(follower);
		assert.deepInclude(followed.at(-1), { sequence: 1003, stream: "stderr", text: "live" });
	}),
);
