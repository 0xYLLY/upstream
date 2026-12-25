import { Context } from "effect";

/** Names the target that served a response, so clients and tests can tell them apart. */
export const TARGET_HEADER = "x-upstream-target";

/** Serves every hostname in the route table and says where each one can be reached. */
export class Gateway extends Context.Service<
	Gateway,
	{
		hostnameOf(instanceId: string): string;
		urlOf(instanceId: string): string;
	}
>()("@upstreamhq/cli/routing/Gateway") {}
