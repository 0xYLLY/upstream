import { Context, Effect, Layer, Option } from "effect";

import type { RouteTarget } from "@upstreamhq/contracts";

/** Maps each hostname to the target that serves it at the moment of the lookup. */
export class RouteTable extends Context.Service<
	RouteTable,
	{
		readonly hostnames: Effect.Effect<readonly string[]>;
		register(hostname: string, target: Effect.Effect<RouteTarget>): Effect.Effect<void>;
		unregister(hostname: string): Effect.Effect<void>;
		lookup(hostname: string): Effect.Effect<Option.Option<RouteTarget>>;
	}
>()("@upstreamhq/cli/routing/RouteTable") {
	static readonly layer = Layer.sync(RouteTable, () => {
		const targets = new Map<string, Effect.Effect<RouteTarget>>();

		return RouteTable.of({
			hostnames: Effect.sync(() => [...targets.keys()]),
			register: (hostname, target) => Effect.sync(() => targets.set(hostname, target)),
			unregister: (hostname) => Effect.sync(() => targets.delete(hostname)),
			lookup: (hostname) =>
				Effect.suspend(() =>
					Effect.transposeOption(Option.fromUndefinedOr(targets.get(hostname))),
				),
		});
	});
}
