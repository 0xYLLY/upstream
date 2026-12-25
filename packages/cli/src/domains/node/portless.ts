import { realpathSync } from "node:fs";
import { get } from "node:http";

import { Effect, Fiber, FileSystem, Schedule, Schema, Stream } from "effect";
import { HttpServerError } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { GatewayError } from "../../features/routing";
import { bindOnce } from "./local-ports";
import { portlessCommand } from "./portless-command";

type Options = {
	port: number;
	/** The loopback port that receives every request for a published hostname. */
	targetPort: number;
};

const MAX_ERROR_LENGTH = 2000;

const StatusSchema = Schema.fromJsonString(
	Schema.Struct({ routes: Schema.Array(Schema.Struct({ hostname: Schema.String })) }),
);

/** Removes the user's own Portless settings, and the npm variables that make Portless refuse to run. */
const environmentFor = (stateDirectory: string) => ({
	...Object.fromEntries(
		Object.keys(process.env).flatMap((name) =>
			/^(portless(_.*)?|npm_command|pnpm_script_src_dir)$/i.test(name)
				? [[name, undefined]]
				: [],
		),
	),
	PORTLESS_STATE_DIR: stateDirectory,
	PORTLESS_SYNC_HOSTS: "0",
	PORTLESS_HTTPS: "0",
	PORTLESS_LAN: "0",
	PORTLESS_BIND_ALL: "0",
	PORTLESS_TLD: "localhost",
});

/** The hostnames that the proxy serves now. Portless answers this itself, so no service sees it. */
const readHostnames = (port: number) =>
	Effect.callback<string, GatewayError>((resume) => {
		const fail = (error: Error) =>
			resume(Effect.fail(new GatewayError({ message: error.message })));
		const request = get(
			{
				host: "127.0.0.1",
				port,
				agent: false,
				headers: { host: "portless.localhost", accept: "application/json" },
			},
			(response) => {
				let body = "";
				response.setEncoding("utf8");
				response.on("data", (chunk: string) => (body += chunk));
				response.on("error", fail);
				response.on("end", () => resume(Effect.succeed(body)));
			},
		);
		request.on("error", fail);
		return Effect.sync(() => request.destroy());
	}).pipe(
		Effect.flatMap(Schema.decodeUnknownEffect(StatusSchema)),
		Effect.map(({ routes }) => new Set(routes.map(({ hostname }) => hostname))),
	);

/** Runs a private Portless proxy until the scope closes. */
export const startPortless = Effect.fnUntraced(
	function* (options: Options) {
		const fs = yield* FileSystem.FileSystem;
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

		// Portless would ask for elevated privileges or accept another proxy that already listens.
		const port = yield* bindOnce(options.port);
		const directory = yield* fs.makeTempDirectoryScoped({ prefix: "upstream-portless-" });
		// On Windows, watching a path that contains a short 8.3 name crashes the proxy.
		const stateDirectory = realpathSync.native(directory);

		const spawn = Effect.fnUntraced(function* (
			args: readonly string[],
			stdin: "ignore" | "pipe",
		) {
			const { command, args: allArgs } = portlessCommand(args);
			const handle = yield* spawner.spawn(
				ChildProcess.make(command, allArgs, {
					// Portless also reads configuration from its working directory.
					cwd: stateDirectory,
					env: environmentFor(stateDirectory),
					extendEnv: true,
					stdin,
					stdout: "ignore",
					forceKillAfter: "500 millis",
				}),
			);
			let errors = "";
			const reader = yield* handle.stderr.pipe(
				Stream.decodeText(),
				Stream.runForEach((text) =>
					Effect.sync(() => {
						errors = `${errors}${text}`.slice(-MAX_ERROR_LENGTH);
					}),
				),
				Effect.ignore,
				Effect.forkScoped,
			);
			return {
				handle,
				/** What the process wrote to stderr before it exited. */
				errors: Fiber.await(reader).pipe(Effect.map(() => errors.trim())),
			};
		});

		const run = Effect.fnUntraced(
			function* (args: readonly string[]) {
				const { handle, errors } = yield* spawn(args, "ignore");
				const exitCode = yield* handle.exitCode;
				if (exitCode !== 0)
					return yield* new GatewayError({
						message: `Portless ${args[0]} exited with ${exitCode}. ${yield* errors}`,
					});
			},
			Effect.scoped,
			Effect.mapError(({ message }) => new GatewayError({ message })),
		);

		const proxy = yield* spawn(
			["proxy", "start", "--foreground", "--no-tls", "--skip-trust", "-p", String(port)],
			"pipe",
		);

		const failure = Effect.exit(proxy.handle.exitStatus).pipe(
			Effect.andThen(proxy.errors),
			Effect.flatMap((errors) =>
				Effect.fail(
					new GatewayError({ message: `The Portless proxy stopped. ${errors}`.trim() }),
				),
			),
		);

		/** Portless applies a change to its routes a moment after the command returns. */
		const awaitHostnames = (hostnames: readonly string[]) =>
			readHostnames(port).pipe(
				Effect.map((served) => hostnames.every((hostname) => served.has(hostname))),
				Effect.orElseSucceed(() => false),
				Effect.repeat({
					schedule: Schedule.spaced("50 millis"),
					until: (isServed) => isServed,
				}),
				Effect.timeoutOrElse({
					duration: "15 seconds",
					orElse: () =>
						Effect.fail(
							new GatewayError({ message: "Portless did not answer in time." }),
						),
				}),
				Effect.raceFirst(failure),
			);

		yield* awaitHostnames([]);

		const published = new Set<string>();

		return {
			port,
			failure,
			publish: Effect.fnUntraced(function* (instanceIds: readonly string[]) {
				const missing = instanceIds.filter((id) => !published.has(id));
				if (missing.length === 0) return;
				yield* Effect.forEach(
					missing,
					(id) =>
						run(["alias", id, String(options.targetPort)]).pipe(
							// On Windows, the command fails if the proxy is reading the routes file.
							Effect.retry({ times: 5, schedule: Schedule.spaced("100 millis") }),
						),
					// Each command starts a process.
					{ concurrency: 4, discard: true },
				).pipe(Effect.raceFirst(failure));
				yield* awaitHostnames(missing.map((id) => `${id}.localhost`));
				for (const id of missing) published.add(id);
			}),
			withdraw: Effect.fnUntraced(function* (instanceId: string) {
				if (!published.delete(instanceId)) return;
				// The gateway already answers 404 for this hostname, so a leftover alias does no harm.
				yield* Effect.ignore(run(["alias", "--remove", instanceId]));
			}),
		};
	},
	Effect.mapError((cause) => new HttpServerError.ServeError({ cause })),
);
