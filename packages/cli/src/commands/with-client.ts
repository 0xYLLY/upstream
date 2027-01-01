import { Effect } from "effect";

import { makeControlClient } from "../features/control";
import { CommandFailed } from "./command-failed";

type ControlClient = Effect.Success<ReturnType<typeof makeControlClient>>;

/** Runs a request against the runtime that listens on the port, and turns its errors into messages. */
export const withClient = <A, E extends { _tag: string; message: string }, R>(
	port: number,
	use: (client: ControlClient) => Effect.Effect<A, E, R>,
) =>
	makeControlClient(port).pipe(
		Effect.flatMap(use),
		Effect.mapError(
			(error) =>
				new CommandFailed({
					message:
						error._tag === "HttpClientError"
							? `No runtime answered on port ${port}. Start one with \`upstream ui\`.`
							: error.message,
				}),
		),
	);
