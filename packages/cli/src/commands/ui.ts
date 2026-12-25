import { Console, Deferred, Effect, Layer } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { HttpServer } from "effect/http";

import { layerControlServer, ShutdownSignal } from "../features/control";
import { Gateway, RouteTable } from "../features/routing";
import { Runtime } from "../features/runtime";
import { RuntimePlatform } from "../platform";
import { CommandFailed } from "./command-failed";
import { jsonFlag, portFlag } from "./flags";

const DEFAULT_GATEWAY_PORT = 4781;

const serve = Effect.fnUntraced(function* (directories: readonly string[], isJson: boolean) {
	const { address } = yield* HttpServer.HttpServer;
	const gateway = yield* Gateway;
	const runtime = yield* Runtime;
	const shutdown = yield* ShutdownSignal;

	yield* Effect.forEach(directories, (directory) =>
		runtime
			.register(directory)
			.pipe(
				Effect.mapError(
					({ message }) =>
						new CommandFailed({ message: `Could not add ${directory}: ${message}` }),
				),
			),
	);

	const port = "port" in address ? address.port : 0;
	const url = `http://localhost:${port}`;
	yield* Console.log(
		isJson
			? JSON.stringify({ url, port })
			: `Upstream is running at ${url}\nPress Ctrl+C to stop it and the processes it started.`,
	);
	yield* Deferred.await(shutdown).pipe(
		Effect.raceFirst(gateway.failure),
		Effect.mapError(({ message }) => new CommandFailed({ message })),
	);
});

export const ui = Command.make(
	"ui",
	{
		directories: Argument.Directory("directory", { mustExist: true }).pipe(
			Argument.withDescription("Git repositories to add"),
			Argument.variadic(),
		),
		port: portFlag,
		gatewayPort: Flag.Int("gateway-port").pipe(
			Flag.withDescription("Port that serves the *.localhost service URLs"),
			Flag.withDefault(DEFAULT_GATEWAY_PORT),
		),
		json: jsonFlag,
	},
	Effect.fnUntraced(function* ({ directories, port, gatewayPort, json }) {
		const platform = yield* RuntimePlatform;
		const layer = layerControlServer(platform).pipe(
			Layer.provideMerge(Layer.mergeAll(Runtime.layer, ShutdownSignal.layer)),
			Layer.provideMerge(platform.layer({ controlPort: port, gatewayPort })),
			Layer.provide(RouteTable.layer),
		);

		yield* serve(directories, json).pipe(
			Effect.provide(layer),
			Effect.catchTag("ServeError", ({ cause }) =>
				Effect.fail(
					new CommandFailed({
						message: `Could not listen: ${cause instanceof Error ? cause.message : String(cause)}. Choose other ports with --port and --gateway-port.`,
					}),
				),
			),
		);
	}),
).pipe(Command.withDescription("Serve the dashboard and the service URLs until stopped"));
