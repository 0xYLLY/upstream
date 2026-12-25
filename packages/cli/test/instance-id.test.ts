import { describe, expect, it } from "vitest";

import { makeInstanceId } from "../src/features/runtime/instance-id";

const checkout = (path: string, name: string) => ({
	id: path,
	path,
	name,
	branch: "main",
	isMain: true,
	problem: null,
	config: null,
});

describe("makeInstanceId", () => {
	it("tells apart checkouts and services whose names look the same", () => {
		const ids = [
			makeInstanceId("api", checkout("/a/shop", "shop")),
			makeInstanceId("api", checkout("/b/shop", "shop")),
			makeInstanceId("a.b", checkout("/a/shop", "shop")),
			makeInstanceId("a_b", checkout("/a/shop", "shop")),
		];
		expect(new Set(ids).size).toBe(ids.length);
	});

	it.each([
		["api", "Shop Front!"],
		["s".repeat(80), "shop"],
		["api", "-"],
	])("makes a DNS label from %s and %s", (service, name) => {
		expect(makeInstanceId(service, checkout("/a", name))).toMatch(
			/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/,
		);
	});
});
