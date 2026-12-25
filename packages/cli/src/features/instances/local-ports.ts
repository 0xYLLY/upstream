import { Context, Schema } from "effect";
import type { Effect, Option, Scope } from "effect";

export class PortError extends Schema.TaggedError<PortError>()("PortError", {
	message: Schema.String,
}) {}

export class LocalPorts extends Context.Service<
	LocalPorts,
	{
		/** Picks a free loopback port and does not pick it again until the scope closes. */
		readonly reserve: Effect.Effect<number, PortError, Scope.Scope>;
		/** The loopback address that accepts connections on the port, if one does. */
		probe(port: number): Effect.Effect<Option.Option<string>>;
	}
>()("@upstreamhq/cli/instances/LocalPorts") {}
