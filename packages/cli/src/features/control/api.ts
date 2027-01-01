import { Deferred, Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { ControlApi } from "@upstreamhq/contracts";
import { Runtime } from "../runtime";
import { ShutdownSignal } from "./shutdown";

export const layerRuntimeHandlers = HttpApiBuilder.group(
	ControlApi,
	"runtime",
	Effect.fnUntraced(function* (handlers) {
		const runtime = yield* Runtime;
		const shutdown = yield* ShutdownSignal;

		return handlers.handleAll({
			snapshot: () => runtime.snapshot,
			changes: () => Effect.succeed(runtime.changes),
			register: ({ payload }) => runtime.register(payload.path),
			refresh: () => runtime.refresh,
			shutdown: () => Effect.asVoid(Deferred.succeed(shutdown, undefined)),
		});
	}),
);

export const layerInstanceHandlers = HttpApiBuilder.group(
	ControlApi,
	"instances",
	Effect.fnUntraced(function* (handlers) {
		const runtime = yield* Runtime;

		return handlers.handleAll({
			start: ({ params }) => runtime.start(params.id),
			stop: ({ params }) => runtime.stop(params.id),
			restart: ({ params }) => runtime.restart(params.id),
			logs: ({ params, query }) =>
				runtime.logs(params.id, { isFollowing: query.follow === "true" }),
		});
	}),
);
