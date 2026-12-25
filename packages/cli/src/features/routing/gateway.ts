import { Context, Schema } from "effect";
import type { Effect } from "effect";

/** Names the target that served a response, so clients and tests can tell them apart. */
export const TARGET_HEADER = "x-upstream-target";

export class GatewayError extends Schema.TaggedError<GatewayError>()("GatewayError", {
	message: Schema.String,
}) {}

/** Serves every hostname in the route table and says where each one can be reached. */
export class Gateway extends Context.Service<
	Gateway,
	{
		hostnameOf(instanceId: string): string;
		urlOf(instanceId: string): string;
		/** Returns once the URL of every instance leads to the route table. */
		publish(instanceIds: readonly string[]): Effect.Effect<void, GatewayError>;
		withdraw(instanceId: string): Effect.Effect<void>;
		/** Fails when the URLs stop working. */
		readonly failure: Effect.Effect<never, GatewayError>;
	}
>()("@upstreamhq/cli/routing/Gateway") {}
