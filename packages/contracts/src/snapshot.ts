import { Effect, Schema } from "effect";

import { RuntimeInfoSchema } from "./runtime-info";

export const RouteTargetSchema = Schema.Struct({
	kind: Schema.Literals(["dev", "local"]),
	url: Schema.String,
});
export type RouteTarget = typeof RouteTargetSchema.Type;

export const ProcessStateSchema = Schema.Union([
	Schema.Struct({ status: Schema.Literal("stopped") }),
	Schema.Struct({
		status: Schema.Literals(["starting", "running"]),
		pid: Schema.Int,
		port: Schema.Int,
	}),
	Schema.Struct({ status: Schema.Literal("stopping") }),
	Schema.Struct({
		status: Schema.Literal("exited"),
		/** Null when a signal ended the process. */
		exitCode: Schema.NullOr(Schema.Int),
	}),
]);
export type ProcessState = typeof ProcessStateSchema.Type;

/** One service in one checkout. */
export const InstanceSchema = Schema.Struct({
	/** Also the first label of the hostname in `url`. */
	id: Schema.String,
	repositoryId: Schema.String,
	checkoutId: Schema.String,
	groupIds: Schema.Array(Schema.String),
	service: Schema.String,
	command: Schema.String,
	fallback: Schema.String,
	url: Schema.String,
	target: RouteTargetSchema,
	process: ProcessStateSchema,
	/**
	 * Why the last refresh left an old configuration in place. Starts are refused while it is set.
	 * Runtimes that do not report it count as having no problem.
	 */
	configurationProblem: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
});
export type Instance = typeof InstanceSchema.Type;

export const CheckoutSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	path: Schema.String,
	/** Null when HEAD is detached. */
	branch: Schema.NullOr(Schema.String),
	isMain: Schema.Boolean,
	/** Why the current `upstream.yaml` could not be used. */
	problem: Schema.NullOr(Schema.String),
});
export type Checkout = typeof CheckoutSchema.Type;

export const RepositorySchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	namespace: Schema.NullOr(Schema.String),
	path: Schema.String,
	checkouts: Schema.Array(CheckoutSchema),
	/** Why the last refresh could not read the repository. */
	problem: Schema.NullOr(Schema.String),
});
export type Repository = typeof RepositorySchema.Type;

export const GroupScopeSchema = Schema.Literals(["repo", "namespace", "global"]);
export type GroupScope = typeof GroupScopeSchema.Type;

export const GroupSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	scope: GroupScopeSchema,
	/** The repository or namespace name. Null for a global group. */
	owner: Schema.NullOr(Schema.String),
});
export type Group = typeof GroupSchema.Type;

export const SnapshotSchema = Schema.Struct({
	runtime: RuntimeInfoSchema,
	repositories: Schema.Array(RepositorySchema),
	groups: Schema.Array(GroupSchema),
	instances: Schema.Array(InstanceSchema),
});
export type Snapshot = typeof SnapshotSchema.Type;
