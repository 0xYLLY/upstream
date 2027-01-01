import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";

import { ControlApi } from "@upstreamhq/contracts";

const makeClient = HttpApiClient.make(ControlApi);
type Client = Effect.Success<typeof makeClient>;

/** Resolves to the reason when the runtime refuses the request, and to null when it succeeds. */
const send = (
	request: (client: Client) => Effect.Effect<unknown, { _tag: string; message: string }>,
) =>
	makeClient.pipe(
		Effect.flatMap(request),
		Effect.match({
			onSuccess: () => null,
			onFailure: (error) =>
				error._tag === "HttpClientError" ? "The runtime did not answer." : error.message,
		}),
		Effect.provide(FetchHttpClient.layer),
		Effect.runPromise,
	);

export type InstanceAction = "start" | "stop" | "restart";

export const controlInstance = (id: string, action: InstanceAction) =>
	send((client) => client.instances[action]({ params: { id } }));

export const addRepository = (path: string) =>
	send((client) => client.runtime.register({ payload: { path } }));

export const refreshRepositories = () => send((client) => client.runtime.refresh());
