import { Schema } from "effect";
import { expect, it } from "vitest";

import { SnapshotSchema } from "../src/index";

const decodeSnapshot = Schema.decodeUnknownSync(SnapshotSchema);

it("reads a snapshot from a runtime that does not report configuration problems", () => {
	const snapshot = decodeSnapshot({
		runtime: { protocolVersion: 1, version: "0.0.0" },
		repositories: [],
		groups: [],
		instances: [
			{
				id: "api-shop-1",
				repositoryId: "shop",
				checkoutId: "main",
				groupIds: [],
				service: "api",
				command: "node server.mjs",
				fallback: "http://dev.example",
				url: "http://api-shop-1.localhost:4781",
				target: { kind: "dev", url: "http://dev.example" },
				process: { status: "stopped" },
			},
		],
	});
	expect(snapshot.instances[0]?.configurationProblem).toBeNull();
});
