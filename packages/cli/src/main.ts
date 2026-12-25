#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Stdio } from "effect";

import { runProgram } from "./program";

Stdio.Stdio.pipe(
	Effect.flatMap((stdio) => stdio.args),
	Effect.flatMap(runProgram),
	Effect.provide(NodeServices.layer),
	NodeRuntime.runMain,
);
