import { Layer } from "effect";
import { HttpRouter, HttpStaticServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { ControlApi } from "@upstreamhq/contracts";
import { layerInstanceHandlers, layerRuntimeHandlers } from "./api";
import { layerGuard } from "./guard";

type Options = { dashboardDirectory: string };

export const layerControlServer = ({ dashboardDirectory }: Options) =>
	HttpRouter.serve(
		Layer.mergeAll(
			HttpApiBuilder.layer(ControlApi).pipe(
				Layer.provide([layerRuntimeHandlers, layerInstanceHandlers]),
			),
			HttpStaticServer.layer({ root: dashboardDirectory }),
			layerGuard,
		),
		{ disableLogger: true, disableListenLog: true },
	);
