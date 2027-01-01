import { Console, Effect } from "effect";
import { Command } from "effect/cli";

import packageJson from "../package.json" with { type: "json" };
import { info } from "./commands/info";
import { logs, restart, start, stop } from "./commands/instances";
import { add, refresh, status } from "./commands/repositories";
import { shutdown } from "./commands/shutdown";
import { ui } from "./commands/ui";

const upstream = Command.make("upstream").pipe(
	Command.withDescription(packageJson.description),
	Command.withSubcommands([ui, add, refresh, status, start, stop, restart, logs, shutdown, info]),
);

const run = Command.runWith(upstream, { version: packageJson.version });

export const runProgram = (args: readonly string[]) =>
	run(args).pipe(
		Effect.tapError((error) =>
			error._tag === "CommandFailed"
				? Console.error(`upstream: ${error.message}`)
				: Effect.void,
		),
	);
