import { Option, Schema } from "effect";

import { useEffect, useState } from "react";

import { LogEntrySchema } from "@upstreamhq/contracts";
import type { LogEntry } from "@upstreamhq/contracts";

const MAX_ENTRIES = 1000;
const FLUSH_INTERVAL = 100;

const decodeEntry = Schema.decodeUnknownOption(Schema.fromJsonString(LogEntrySchema));

export function useLogs(instanceId: string) {
	const [entries, setEntries] = useState<readonly LogEntry[]>([]);

	useEffect(() => {
		const source = new EventSource(
			`/api/instances/${encodeURIComponent(instanceId)}/logs?follow=true`,
		);
		let pending: LogEntry[] = [];
		// Render bursts of output in batches.
		const timer = setInterval(() => {
			if (pending.length === 0) return;
			const added = pending;
			pending = [];
			setEntries((current) => [...current, ...added].slice(-MAX_ENTRIES));
		}, FLUSH_INTERVAL);

		// The server sends its whole buffer again on each connection.
		source.addEventListener("open", () => {
			pending = [];
			setEntries([]);
		});
		source.addEventListener("message", ({ data }) => {
			const entry = decodeEntry(data);
			if (Option.isSome(entry)) pending.push(entry.value);
		});

		return () => {
			clearInterval(timer);
			source.close();
		};
	}, [instanceId]);

	return entries;
}
