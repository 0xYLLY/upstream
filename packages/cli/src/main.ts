#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import { Effect, Stdio } from "effect";

import { layerNode } from "./domains/node/layer";
import { isPortlessProcess, runPortless } from "./domains/node/portless-command";
import { runProgram } from "./program";

if (isPortlessProcess()) await runPortless();
else {
	// Closing the terminal must stop the started processes too, as Ctrl+C does.
	process.once("SIGHUP", () => process.emit("SIGTERM"));

	Stdio.Stdio.pipe(
		Effect.flatMap((stdio) => stdio.args),
		Effect.flatMap(runProgram),
		Effect.provide(layerNode),
		NodeRuntime.runMain,
	);
}
