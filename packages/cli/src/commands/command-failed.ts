import { Runtime, Schema } from "effect";

/** An expected failure. The program prints only its message and exits with code 1. */
export class CommandFailed extends Schema.TaggedError<CommandFailed>()("CommandFailed", {
	message: Schema.String,
}) {
	override readonly [Runtime.errorReported] = false;
}
