import { Context } from "effect";
import type { Layer } from "effect";
import type { Etag, HttpPlatform, HttpServer, HttpServerError } from "effect/http";

import type { LocalPorts } from "./features/instances";
import type { Gateway, RouteTable } from "./features/routing";

export type ListenOptions = {
	controlPort: number;
	gatewayPort: number;
};

/** What `upstream ui` needs from the host. The entry point supplies it. */
export class RuntimePlatform extends Context.Service<
	RuntimePlatform,
	{
		readonly dashboardDirectory: string;
		layer(
			options: ListenOptions,
		): Layer.Layer<
			| Etag.Generator
			| Gateway
			| HttpPlatform.HttpPlatform
			| HttpServer.HttpServer
			| LocalPorts,
			HttpServerError.ServeError,
			RouteTable
		>;
	}
>()("@upstreamhq/cli/RuntimePlatform") {}
