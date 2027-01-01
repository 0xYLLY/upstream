import { Console, Effect, Schema, Stream } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { InstanceSchema } from "@upstreamhq/contracts";
import type { Instance } from "@upstreamhq/contracts";
import { jsonFlag, portFlag } from "./flags";
import { withClient } from "./with-client";

const idArgument = Argument.String("id").pipe(
	Argument.withDescription("Instance id from `upstream status`"),
);
const instanceConfig = { id: idArgument, port: portFlag, json: jsonFlag };

const encodeInstance = Schema.encodeEffect(Schema.fromJsonString(InstanceSchema));

const printInstance = Effect.fnUntraced(function* (instance: Instance, isJson: boolean) {
	yield* Console.log(
		isJson ? yield* encodeInstance(instance) : `${instance.id} is ${instance.process.status}`,
	);
});

export const start = Command.make(
	"start",
	instanceConfig,
	Effect.fnUntraced(function* ({ id, port, json }) {
		const instance = yield* withClient(port, (client) =>
			client.instances.start({ params: { id } }),
		);
		yield* printInstance(instance, json);
	}),
).pipe(Command.withDescription("Start the local process of a service"));

export const stop = Command.make(
	"stop",
	instanceConfig,
	Effect.fnUntraced(function* ({ id, port, json }) {
		const instance = yield* withClient(port, (client) =>
			client.instances.stop({ params: { id } }),
		);
		yield* printInstance(instance, json);
	}),
).pipe(Command.withDescription("Stop the local process and return to the dev target"));

export const restart = Command.make(
	"restart",
	instanceConfig,
	Effect.fnUntraced(function* ({ id, port, json }) {
		const instance = yield* withClient(port, (client) =>
			client.instances.restart({ params: { id } }),
		);
		yield* printInstance(instance, json);
	}),
).pipe(Command.withDescription("Restart the local process of a service"));

export const logs = Command.make(
	"logs",
	{
		id: idArgument,
		port: portFlag,
		follow: Flag.Boolean("follow").pipe(
			Flag.withAlias("f"),
			Flag.withDescription("Keep printing new lines"),
			Flag.withDefault(false),
		),
	},
	Effect.fnUntraced(function* ({ id, port, follow }) {
		yield* withClient(port, (client) =>
			client.instances
				.logs({ params: { id }, query: { follow: follow ? "true" : "false" } })
				.pipe(
					Effect.flatMap(
						Stream.runForEach((entry) =>
							entry.stream === "stdout"
								? Console.log(entry.text)
								: Console.error(entry.text),
						),
					),
					// The server never sends a reconnection delay.
					Effect.catchTag("Retry", () => Effect.void),
				),
		);
	}),
).pipe(Command.withDescription("Print the latest output of a service"));
