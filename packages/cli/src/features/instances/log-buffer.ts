import { Clock, Effect, PubSub, Stream } from "effect";

import type { LogEntry } from "@upstreamhq/contracts";

const MAX_ENTRIES = 1000;
const MAX_LINE_LENGTH = 8192;

type TailOptions = { isFollowing: boolean };

/** Keeps the latest lines. A follower that falls too far behind skips lines. */
export const makeLogBuffer = Effect.gen(function* () {
	const live = yield* PubSub.sliding<LogEntry>(MAX_ENTRIES);
	yield* Effect.addFinalizer(() => PubSub.shutdown(live));
	const entries: LogEntry[] = [];
	let lastSequence = 0;

	const append = Effect.fnUntraced(function* (stream: LogEntry["stream"], text: string) {
		const timestamp = yield* Clock.currentTimeMillis;
		lastSequence += 1;
		const entry = {
			sequence: lastSequence,
			timestamp,
			stream,
			text: text.slice(0, MAX_LINE_LENGTH),
		};
		entries.push(entry);
		if (entries.length > MAX_ENTRIES) entries.shift();
		yield* PubSub.publish(live, entry);
	});

	const tail = ({ isFollowing }: TailOptions) => {
		if (!isFollowing) return Stream.suspend(() => Stream.fromIterable([...entries]));

		return Stream.unwrap(
			Effect.gen(function* () {
				// Subscribe before the copy, or lines written in between are lost.
				const subscription = yield* PubSub.subscribe(live);
				const backlog = [...entries];
				const lastCopied = lastSequence;
				return Stream.fromIterable(backlog).pipe(
					Stream.concat(
						Stream.fromSubscription(subscription).pipe(
							Stream.filter((entry) => entry.sequence > lastCopied),
						),
					),
				);
			}),
		);
	};

	return { append, tail };
});
