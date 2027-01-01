import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { LogEntrySchema } from "./log-entry";
import { InstanceSchema, SnapshotSchema } from "./snapshot";

export class RepositoryError extends Schema.TaggedError<RepositoryError>()(
	"RepositoryError",
	{ message: Schema.String },
	{ httpApiStatus: 422 },
) {}

export class InstanceNotFound extends Schema.TaggedError<InstanceNotFound>()(
	"InstanceNotFound",
	{ message: Schema.String },
	{ httpApiStatus: 404 },
) {}

/** The service cannot start until its configuration is readable again. */
export class ConfigurationError extends Schema.TaggedError<ConfigurationError>()(
	"ConfigurationError",
	{ message: Schema.String },
	{ httpApiStatus: 409 },
) {}

export class StartError extends Schema.TaggedError<StartError>()(
	"StartError",
	{ message: Schema.String },
	{ httpApiStatus: 500 },
) {}

const instanceParams = { id: Schema.String };

class RuntimeGroup extends HttpApiGroup.make("runtime").add(
	HttpApiEndpoint.get("snapshot", "/snapshot", { success: SnapshotSchema }),
	HttpApiEndpoint.get("changes", "/changes", {
		success: HttpApiSchema.StreamSse({ data: SnapshotSchema, keepAlive: "15 seconds" }),
	}),
	HttpApiEndpoint.post("register", "/repositories", {
		payload: Schema.Struct({ path: Schema.NonEmptyString }),
		success: SnapshotSchema,
		error: RepositoryError,
	}),
	HttpApiEndpoint.post("refresh", "/refresh", { success: SnapshotSchema }),
	HttpApiEndpoint.post("shutdown", "/shutdown", { success: HttpApiSchema.NoContent }),
) {}

class InstancesGroup extends HttpApiGroup.make("instances")
	.add(
		HttpApiEndpoint.post("start", "/:id/start", {
			params: instanceParams,
			success: InstanceSchema,
			error: [InstanceNotFound, ConfigurationError, StartError],
		}),
		HttpApiEndpoint.post("stop", "/:id/stop", {
			params: instanceParams,
			success: InstanceSchema,
			error: InstanceNotFound,
		}),
		HttpApiEndpoint.post("restart", "/:id/restart", {
			params: instanceParams,
			success: InstanceSchema,
			error: [InstanceNotFound, ConfigurationError, StartError],
		}),
		HttpApiEndpoint.get("logs", "/:id/logs", {
			params: instanceParams,
			query: { follow: Schema.optional(Schema.Literals(["true", "false"])) },
			success: HttpApiSchema.StreamSse({ data: LogEntrySchema, keepAlive: "15 seconds" }),
			error: InstanceNotFound,
		}),
	)
	.prefix("/instances") {}

/** The loopback API that the dashboard and the command line use to control a runtime. */
export class ControlApi extends HttpApi.make("upstream-control")
	.add(RuntimeGroup)
	.add(InstancesGroup)
	.prefix("/api") {}
