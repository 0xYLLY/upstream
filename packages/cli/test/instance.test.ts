import { assert, describe, it } from "@effect/vitest";
import { Deferred, Effect, Option, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { LocalPorts } from "../src/features/instances";
import { makeInstance } from "../src/features/instances/instance";

/** An instance whose processes open their port and report their exit when the test says so. */
const setup = Effect.gen(function* () {
	const openPorts = new Set<number>();
	const exits: Deferred.Deferred<ChildProcessSpawner.ExitStatus>[] = [];
	let problem: string | null = null;
	let nextPort = 5000;

	const spawner = ChildProcessSpawner.make(() =>
		Effect.gen(function* () {
			const exit = yield* Deferred.make<ChildProcessSpawner.ExitStatus>();
			exits.push(exit);
			return ChildProcessSpawner.makeHandle({
				pid: ChildProcessSpawner.ProcessId(exits.length),
				exitCode: Effect.never,
				exitStatus: Deferred.await(exit),
				isRunning: Effect.succeed(true),
				kill: () => Effect.void,
				stdin: Sink.drain,
				stdout: Stream.empty,
				stderr: Stream.empty,
				all: Stream.empty,
				getInputFd: () => Sink.drain,
				getOutputFd: () => Stream.empty,
				unref: Effect.succeed(Effect.void),
			});
		}),
	);
	const instance = yield* makeInstance({
		definition: { command: "serve", cwd: "/shop", fallback: "http://dev.example" },
		configurationProblem: Effect.sync(() => problem),
		onChange: Effect.void,
	}).pipe(
		Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
		Effect.provideService(LocalPorts, {
			reserve: Effect.sync(() => nextPort++),
			probe: (port) =>
				Effect.sync(() => (openPorts.has(port) ? Option.some("127.0.0.1") : Option.none())),
		}),
	);

	return {
		instance,
		openPort: (port: number) =>
			Effect.sync(() => openPorts.add(port)).pipe(
				Effect.andThen(TestClock.adjust("1 second")),
			),
		reportExit: (run: number) =>
			Effect.suspend(() => {
				const exit = exits[run - 1];
				return exit === undefined
					? Effect.die(`Run ${run} has not started`)
					: Deferred.succeed(exit, {
							_tag: "Exited",
							code: ChildProcessSpawner.ExitCode(1),
						});
			}).pipe(Effect.andThen(TestClock.adjust("2 seconds"))),
		setProblem: (value: string | null) => Effect.sync(() => (problem = value)),
	};
});

const RUNNING_AGAIN = { status: "running", pid: 2, port: 5001 } as const;

describe("instance", () => {
	it.effect("ignores the late exit of a process that it has replaced", () =>
		Effect.gen(function* () {
			const { instance, openPort, reportExit } = yield* setup;
			yield* instance.start;
			yield* openPort(5000);
			yield* instance.restart;
			yield* openPort(5001);
			assert.deepStrictEqual(yield* instance.process, RUNNING_AGAIN);

			yield* reportExit(1);
			assert.deepStrictEqual(yield* instance.process, RUNNING_AGAIN);
			assert.deepStrictEqual(yield* instance.target, {
				kind: "local",
				url: "http://127.0.0.1:5001",
			});

			yield* reportExit(2);
			assert.deepStrictEqual(yield* instance.process, { status: "exited", exitCode: 1 });
			assert.strictEqual((yield* instance.target).kind, "dev");
		}),
	);

	it.effect("does not route to a port that opens after a stop", () =>
		Effect.gen(function* () {
			const { instance, openPort, reportExit } = yield* setup;
			yield* instance.start;
			yield* instance.stop;
			yield* openPort(5000);
			yield* reportExit(1);
			assert.deepStrictEqual(yield* instance.process, { status: "stopped" });
			assert.strictEqual((yield* instance.target).kind, "dev");
		}),
	);

	it.effect("refuses a restart before it stops the process", () =>
		Effect.gen(function* () {
			const { instance, openPort, setProblem } = yield* setup;
			yield* instance.start;
			yield* openPort(5000);
			const before = yield* instance.process;

			yield* setProblem("upstream.yaml not found");
			assert.strictEqual((yield* Effect.flip(instance.restart))._tag, "ConfigurationError");
			assert.strictEqual((yield* Effect.flip(instance.start))._tag, "ConfigurationError");
			assert.deepStrictEqual(yield* instance.process, before);
			assert.strictEqual((yield* instance.target).kind, "local");

			yield* setProblem(null);
			yield* instance.restart;
			yield* openPort(5001);
			assert.deepStrictEqual(yield* instance.process, RUNNING_AGAIN);
		}),
	);
});
