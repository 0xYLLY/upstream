import { Schema } from "effect";

export const LogEntrySchema = Schema.Struct({
	/** Increases by one for each line of an instance, across restarts. */
	sequence: Schema.Int,
	/** Milliseconds since the Unix epoch. */
	timestamp: Schema.Int,
	stream: Schema.Literals(["stdout", "stderr"]),
	text: Schema.String,
});
export type LogEntry = typeof LogEntrySchema.Type;
