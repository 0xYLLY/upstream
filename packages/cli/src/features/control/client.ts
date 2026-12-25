import { HttpApiClient } from "effect/http-api";

import { ControlApi } from "@upstreamhq/contracts";

export const makeControlClient = (port: number) =>
	HttpApiClient.make(ControlApi, { baseUrl: `http://127.0.0.1:${port}` });
