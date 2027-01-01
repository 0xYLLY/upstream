import { Schema } from "effect";

/** Increase this when a change to a wire schema breaks existing clients. */
export const PROTOCOL_VERSION = 1;

export const RuntimeInfoSchema = Schema.Struct({
	protocolVersion: Schema.Literal(PROTOCOL_VERSION),
	version: Schema.NonEmptyString,
});

export type RuntimeInfo = typeof RuntimeInfoSchema.Type;
