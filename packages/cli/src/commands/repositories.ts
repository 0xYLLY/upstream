import { Effect, Path } from "effect";
import { Argument, Command } from "effect/cli";

import { jsonFlag, portFlag } from "./flags";
import { printSnapshot } from "./print-snapshot";
import { withClient } from "./with-client";

export const add = Command.make(
	"add",
	{
		directory: Argument.Directory("directory", { mustExist: true }),
		port: portFlag,
		json: jsonFlag,
	},
	Effect.fnUntraced(function* ({ directory, port, json }) {
		const path = yield* Path.Path;
		const snapshot = yield* withClient(port, (client) =>
			client.runtime.register({ payload: { path: path.resolve(directory) } }),
		);
		yield* printSnapshot(snapshot, json);
	}),
).pipe(Command.withDescription("Add a Git repository and all of its worktrees"));

export const refresh = Command.make(
	"refresh",
	{ port: portFlag, json: jsonFlag },
	Effect.fnUntraced(function* ({ port, json }) {
		const snapshot = yield* withClient(port, (client) => client.runtime.refresh());
		yield* printSnapshot(snapshot, json);
	}),
).pipe(Command.withDescription("Read worktrees and upstream.yaml files again"));

export const status = Command.make(
	"status",
	{ port: portFlag, json: jsonFlag },
	Effect.fnUntraced(function* ({ port, json }) {
		const snapshot = yield* withClient(port, (client) => client.runtime.snapshot());
		yield* printSnapshot(snapshot, json);
	}),
).pipe(Command.withDescription("List services and the target that serves each one"));
