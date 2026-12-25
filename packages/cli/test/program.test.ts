import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { TestConsole } from "effect/testing";

import { PROTOCOL_VERSION, RuntimeInfoSchema } from "@upstreamhq/contracts";
import packageJson from "../package.json" with { type: "json" };
import { runProgram } from "../src/program";

const decodeRuntimeInfo = Schema.decodeUnknownEffect(Schema.fromJsonString(RuntimeInfoSchema));

describe("upstream", () => {
	it.effect("info prints one line that matches the contract", () =>
		Effect.gen(function* () {
			yield* runProgram(["info"]);

			const lines = yield* TestConsole.logLines;
			assert.strictEqual(lines.length, 1);
			assert.deepStrictEqual(yield* decodeRuntimeInfo(lines[0]), {
				protocolVersion: PROTOCOL_VERSION,
				version: packageJson.version,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	);

	it.effect("rejects an unknown command", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(runProgram(["unknown"]));
			assert.strictEqual(error._tag, "ShowHelp");
		}).pipe(Effect.provide(NodeServices.layer)),
	);
});
