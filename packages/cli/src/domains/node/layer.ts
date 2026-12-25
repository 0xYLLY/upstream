import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

import { RuntimePlatform } from "../../platform";
import { layerGateway } from "./gateway";
import { layerLocalPorts } from "./local-ports";

const layerRuntimePlatform = Layer.succeed(RuntimePlatform, {
	// The build copies the dashboard next to the bundled entry point.
	dashboardDirectory: fileURLToPath(new URL("./dashboard", import.meta.url)),
	layer: ({ controlPort, gatewayPort }) =>
		Layer.mergeAll(
			layerGateway({ port: gatewayPort }).pipe(Layer.provide(NodeServices.layer)),
			layerLocalPorts,
			NodeHttpServer.layer(createServer, {
				host: "127.0.0.1",
				port: controlPort,
				// Open event streams never finish by themselves.
				gracefulShutdownTimeout: "500 millis",
			}),
		),
});

export const layerNode = Layer.mergeAll(
	NodeServices.layer,
	FetchHttpClient.layer,
	layerRuntimePlatform,
);
