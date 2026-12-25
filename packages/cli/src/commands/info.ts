import { Console, Effect, Schema } from "effect";
import { Command } from "effect/cli";

import { PROTOCOL_VERSION, RuntimeInfoSchema } from "@upstreamhq/contracts";
import packageJson from "../../package.json" with { type: "json" };

const encodeRuntimeInfo = Schema.encodeEffect(Schema.fromJsonString(RuntimeInfoSchema));

export const info = Command.make(
	"info",
	{},
	Effect.fnUntraced(function* () {
		const json = yield* encodeRuntimeInfo({
			protocolVersion: PROTOCOL_VERSION,
			version: packageJson.version,
		});
		yield* Console.log(json);
	}),
).pipe(Command.withDescription("Print the runtime and protocol versions as JSON"));
