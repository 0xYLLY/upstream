import { NodeServices } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { Effect, Schema } from "effect";

import { RuntimeInfoSchema } from "@upstreamhq/contracts";
import { runExecutable } from "./support/executable";

const decodeRuntimeInfo = Schema.decodeUnknownEffect(Schema.fromJsonString(RuntimeInfoSchema));

describe("upstream executable", () => {
	layer(NodeServices.layer)((it) => {
		it.effect("info writes only the runtime contract to stdout", () =>
			Effect.gen(function* () {
				const result = yield* runExecutable(["info"]);
				assert.strictEqual(result.exitCode, 0, result.stderr);
				yield* decodeRuntimeInfo(result.stdout);
			}),
		);

		it.effect("--version agrees with info", () =>
			Effect.gen(function* () {
				const { version } = yield* decodeRuntimeInfo(
					(yield* runExecutable(["info"])).stdout,
				);
				const result = yield* runExecutable(["--version"]);
				assert.strictEqual(result.exitCode, 0, result.stderr);
				assert.include(result.stdout, version);
			}),
		);

		it.effect("an unknown command fails", () =>
			Effect.gen(function* () {
				const result = yield* runExecutable(["unknown"]);
				assert.notStrictEqual(result.exitCode, 0);
			}),
		);
	});
});
