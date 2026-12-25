import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";

import { parseConfig } from "../src/features/repositories/config";

const withService = (service: string, rest = "") =>
	`{name: shop, ${rest} services: {api: ${service}}}`;

describe("parseConfig", () => {
	it.effect("reads flow and block YAML alike", () =>
		Effect.gen(function* () {
			const flow = yield* parseConfig(
				'{name: shop, namespace: acme, groups: {scope: global}, services: {api: {command: "node server.mjs", fallback: "http://127.0.0.1:4000", groups: [checkout]}}}',
			);
			const block = yield* parseConfig(`
name: shop
namespace: acme
groups:
  scope: global
services:
  api:
    command: node server.mjs
    fallback: http://127.0.0.1:4000
    groups:
      - checkout
`);
			assert.deepStrictEqual(block, flow);
			assert.strictEqual(flow.services["api"]?.command, "node server.mjs");
		}),
	);

	it.effect.each([
		{ reason: "a missing fallback", text: withService("{command: run}") },
		{
			reason: "a fallback that is not HTTP",
			text: withService('{command: run, fallback: "file:///tmp"}'),
		},
		{
			reason: "credentials",
			text: withService('{command: run, fallback: "http://me:secret@dev.example"}'),
		},
		{
			reason: "an unknown key",
			text: withService('{command: run, fallback: "http://dev.example", port: 1}'),
		},
		{
			reason: "a namespace scope without a namespace",
			text: withService(
				'{command: run, fallback: "http://dev.example"}',
				"groups: {scope: namespace},",
			),
		},
		{ reason: "broken YAML", text: "name: [shop" },
	])("rejects $reason", ({ text }) => Effect.flip(parseConfig(text)));
});
