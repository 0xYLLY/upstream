import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { PROTOCOL_VERSION, RuntimeInfoSchema } from "../src/index";

const isRuntimeInfo = Schema.is(RuntimeInfoSchema);

describe("RuntimeInfoSchema", () => {
	it("accepts the current protocol", () => {
		expect(isRuntimeInfo({ protocolVersion: PROTOCOL_VERSION, version: "1.2.3" })).toBe(true);
	});

	it("rejects another protocol", () => {
		expect(isRuntimeInfo({ protocolVersion: PROTOCOL_VERSION + 1, version: "1.2.3" })).toBe(
			false,
		);
	});

	it("rejects an empty version", () => {
		expect(isRuntimeInfo({ protocolVersion: PROTOCOL_VERSION, version: "" })).toBe(false);
	});
});
