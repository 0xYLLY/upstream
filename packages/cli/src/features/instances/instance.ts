import { Effect, Exit, Fiber, Option, Schedule, Scope, Semaphore, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { ConfigurationError, StartError } from "@upstreamhq/contracts";
import type { LogEntry, ProcessState, RouteTarget } from "@upstreamhq/contracts";
import { LocalPorts } from "./local-ports";
import { makeLogBuffer } from "./log-buffer";

export type InstanceDefinition = {
	command: string;
	cwd: string;
	fallback: string;
};

type Run = {
	generation: number;
	scope: Scope.Closeable;
	logs: Fiber.Fiber<void>;
};

type Options = {
	definition: InstanceDefinition;
	/** While this yields a reason, starts and restarts fail and leave the process alone. */
	configurationProblem: Effect.Effect<string | null>;
	onChange: Effect.Effect<void>;
};

/** Supervises at most one process. The process stops when the surrounding scope closes. */
export const makeInstance = Effect.fnUntraced(function* (options: Options) {
	const ports = yield* LocalPorts;
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const instanceScope = yield* Effect.scope;
	const logs = yield* makeLogBuffer;
	const lifecycle = yield* Semaphore.make(1);

	let definition = options.definition;
	let state: ProcessState = { status: "stopped" };
	let generation = 0;
	let run: Run | null = null;
	/** The generation whose process serves requests. Null sends them to the fallback. */
	let route: { owner: number; url: string } | null = null;

	const change = (update: () => void) =>
		Effect.sync(update).pipe(Effect.andThen(options.onChange));

	const captureLines = (
		stream: LogEntry["stream"],
		output: ChildProcessSpawner.ChildProcessHandle["stdout"],
	) =>
		output.pipe(
			Stream.decodeText(),
			// shortcut: a line that never ends is held in memory; cap it here if a service needs that.
			Stream.splitLines,
			Stream.runForEach((line) => logs.append(stream, line)),
			Effect.ignore,
		);

	const claimRouteWhenReady = Effect.fnUntraced(function* (
		owner: number,
		pid: number,
		port: number,
	) {
		const address = yield* ports
			.probe(port)
			.pipe(
				Effect.repeat({ schedule: Schedule.spaced("100 millis"), until: Option.isSome }),
				Effect.map(Option.getOrThrow),
			);
		yield* change(() => {
			if (generation !== owner || state.status !== "starting") return;
			state = { status: "running", pid, port };
			route = {
				owner,
				url: `http://${address.includes(":") ? `[${address}]` : address}:${port}`,
			};
		});
	});

	const releaseRun = Effect.fnUntraced(function* (finished: Run) {
		yield* Scope.close(finished.scope, Exit.void);
		// A descendant can hold the output pipes open after the process exits.
		yield* Fiber.await(finished.logs).pipe(Effect.timeoutOption("1 second"));
		yield* Fiber.interrupt(finished.logs);
		if (run === finished) run = null;
	});

	const handleExit = Effect.fnUntraced(function* (
		finished: Run,
		handle: ChildProcessSpawner.ChildProcessHandle,
	) {
		const status = yield* Effect.option(handle.exitStatus);
		yield* change(() => {
			// The route may already belong to a newer generation.
			if (route?.owner === finished.generation) route = null;
			if (generation !== finished.generation) return;
			if (state.status !== "starting" && state.status !== "running") return;
			state = {
				status: "exited",
				exitCode:
					Option.isSome(status) && status.value._tag === "Exited"
						? status.value.code
						: null,
			};
		});
		// The last output must be read before the scope closes the pipes.
		yield* Fiber.await(finished.logs).pipe(Effect.timeoutOption("1 second"));
		yield* lifecycle.withPermit(releaseRun(finished));
	});

	const requireConfiguration = Effect.gen(function* () {
		const problem = yield* options.configurationProblem;
		if (problem === null) return;
		return yield* new ConfigurationError({
			message: `Cannot start with an old configuration. Fix this, then refresh: ${problem}`,
		});
	});

	const startUnlocked = Effect.gen(function* () {
		if (state.status === "starting" || state.status === "running") return;
		if (run !== null) yield* releaseRun(run);

		const scope = yield* Scope.fork(instanceScope);
		const { handle, port } = yield* Effect.gen(function* () {
			const reserved = yield* ports.reserve;
			const spawned = yield* spawner.spawn(
				ChildProcess.make(definition.command, {
					cwd: definition.cwd,
					env: { PORT: String(reserved) },
					extendEnv: true,
					shell: true,
					stdin: "ignore",
					forceKillAfter: "5 seconds",
				}),
			);
			return { handle: spawned, port: reserved };
		}).pipe(
			Scope.provide(scope),
			Effect.onError(() => Scope.close(scope, Exit.void)),
			Effect.mapError(
				(error) => new StartError({ message: `Could not start: ${error.message}` }),
			),
		);

		generation += 1;
		const current: Run = {
			generation,
			scope,
			logs: yield* Effect.all(
				[captureLines("stdout", handle.stdout), captureLines("stderr", handle.stderr)],
				{ concurrency: "unbounded", discard: true },
			).pipe(Effect.forkIn(instanceScope)),
		};
		run = current;
		yield* change(() => {
			state = { status: "starting", pid: handle.pid, port };
		});
		yield* claimRouteWhenReady(generation, handle.pid, port).pipe(Effect.forkIn(scope));
		yield* handleExit(current, handle).pipe(Effect.forkIn(instanceScope));
	});

	const stopUnlocked = Effect.gen(function* () {
		if (run === null) return;
		yield* change(() => {
			route = null;
			state = { status: "stopping" };
		});
		yield* releaseRun(run);
		yield* change(() => {
			state = { status: "stopped" };
		});
	});

	return {
		start: lifecycle
			.withPermit(Effect.andThen(requireConfiguration, startUnlocked))
			.pipe(Effect.uninterruptible),
		stop: lifecycle.withPermit(stopUnlocked).pipe(Effect.uninterruptible),
		restart: lifecycle
			.withPermit(Effect.all([requireConfiguration, stopUnlocked, startUnlocked]))
			.pipe(Effect.uninterruptible),
		/** A running process keeps its old command until it restarts. */
		redefine: (next: InstanceDefinition) =>
			Effect.sync(() => {
				definition = next;
			}),
		process: Effect.sync(() => state),
		target: Effect.sync((): RouteTarget =>
			route === null
				? { kind: "dev", url: definition.fallback }
				: { kind: "local", url: route.url },
		),
		logs: logs.tail,
	};
});

export type SupervisedInstance = Effect.Success<ReturnType<typeof makeInstance>>;
