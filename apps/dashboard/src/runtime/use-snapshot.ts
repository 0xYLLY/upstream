import { Option, Schema } from "effect";

import { useEffect, useState } from "react";

import { SnapshotSchema } from "@upstreamhq/contracts";
import type { Snapshot } from "@upstreamhq/contracts";

const decodeSnapshot = Schema.decodeUnknownOption(Schema.fromJsonString(SnapshotSchema));

/** Keeps the last snapshot while the connection is down. The browser reconnects by itself. */
export function useSnapshot() {
	const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
	const [isConnected, setIsConnected] = useState(false);

	useEffect(() => {
		const source = new EventSource("/api/changes");
		source.addEventListener("message", ({ data }) => {
			const decoded = decodeSnapshot(data);
			setIsConnected(Option.isSome(decoded));
			if (Option.isSome(decoded)) setSnapshot(decoded.value);
		});
		source.addEventListener("error", () => setIsConnected(false));
		return () => source.close();
	}, []);

	return { snapshot, isConnected };
}
