import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { Instance, Snapshot } from "@upstreamhq/contracts";
import { App } from "../src/app";
import { InstanceRow } from "../src/components/instance-row";
import { Navigation } from "../src/components/navigation";

const noop = () => {};

const stopped: Instance = {
	id: "api-shop-1",
	repositoryId: "shop",
	checkoutId: "main",
	groupIds: ["global:checkout"],
	service: "api",
	command: "node server.mjs",
	fallback: "http://dev.example",
	url: "http://api-shop-1.localhost:4781",
	target: { kind: "dev", url: "http://dev.example" },
	process: { status: "stopped" },
};

const renderRow = (instance: Instance) =>
	renderToStaticMarkup(
		<InstanceRow isSelected={false} instance={instance} onAction={noop} onSelect={noop} />,
	);

it("waits for the runtime before it shows any service", () => {
	expect(renderToStaticMarkup(<App />)).toContain("Connecting to the runtime");
});

describe("InstanceRow", () => {
	it("offers a start while dev serves the requests", () => {
		const html = renderRow(stopped);
		expect(html).toContain(">Dev<");
		expect(html).toContain(">Start<");
		expect(html).not.toContain(">Stop<");
	});

	it("offers a stop while the local process serves them", () => {
		const html = renderRow({
			...stopped,
			target: { kind: "local", url: "http://127.0.0.1:5000" },
			process: { status: "running", pid: 1, port: 5000 },
		});
		expect(html).toContain(">Local<");
		expect(html).toContain(">Stop<");
		expect(html).not.toContain(">Start<");
	});
});

it("lists repositories and groups", () => {
	const snapshot: Snapshot = {
		runtime: { protocolVersion: 1, version: "1.0.0" },
		repositories: [
			{
				id: "shop",
				name: "shop",
				namespace: "acme",
				path: "/repos/shop",
				checkouts: [],
				problem: null,
			},
		],
		groups: [{ id: "global:checkout", name: "checkout", scope: "global", owner: null }],
		instances: [stopped],
	};
	const html = renderToStaticMarkup(
		<Navigation snapshot={snapshot} filter={null} onFilter={noop} />,
	);
	expect(html).toContain("acme/");
	expect(html).toContain("checkout");
});
