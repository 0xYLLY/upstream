import { Command } from "effect/cli";

import packageJson from "../package.json" with { type: "json" };
import { info } from "./commands/info";

const upstream = Command.make("upstream").pipe(
	Command.withDescription(packageJson.description),
	Command.withSubcommands([info]),
);

export const runProgram = Command.runWith(upstream, { version: packageJson.version });
