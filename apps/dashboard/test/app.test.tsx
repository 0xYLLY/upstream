import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { Instance, Snapshot } from "@upstreamhq/contracts";
import { App, Dashboard } from "../src/app";
import { InstanceRow } from "../src/components/instance-row";
import { keepFilter, Navigation } from "../src/components/navigation";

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
	configurationProblem: null,
};

const snapshot: Snapshot = {
	runtime: { protocolVersion: 1, version: "1.0.0" },
	repositories: [
		{
			id: "shop",
			name: "shop",
			namespace: "acme",
			path: "/repos/shop",
			checkouts: [
				{
					id: "main",
					name: "shop",
					path: "/repos/shop",
					branch: "main",
					isMain: true,
					problem: null,
				},
			],
			problem: null,
		},
	],
	groups: [{ id: "global:checkout", name: "checkout", scope: "global", owner: null }],
	instances: [stopped],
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

	it("offers only a stop while the configuration is unusable", () => {
		const html = renderRow({
			...stopped,
			process: { status: "running", pid: 1, port: 5000 },
			configurationProblem: "upstream.yaml not found",
		});
		expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Restart</);
		expect(html).toMatch(/<button type="button">Stop</);
		expect(html).toContain("fix the problem above");
	});
});

it("lists repositories and groups", () => {
	const html = renderToStaticMarkup(
		<Navigation snapshot={snapshot} filter={null} onFilter={noop} />,
	);
	expect(html).toContain("acme/");
	expect(html).toContain("checkout");
});

it("shows why a repository could not be read", () => {
	const repositories = snapshot.repositories.map((repository) => ({
		...repository,
		problem: "not a git repository",
	}));
	const html = renderToStaticMarkup(
		<Dashboard isConnected snapshot={{ ...snapshot, repositories }} />,
	);
	expect(html).toContain("shop: not a git repository");
});

describe("keepFilter", () => {
	it("keeps a filter that still selects something", () => {
		const group = { kind: "group", id: "global:checkout" } as const;
		expect(keepFilter(group, snapshot)).toBe(group);
		const repository = { kind: "repository", id: "shop" } as const;
		expect(keepFilter(repository, snapshot)).toBe(repository);
	});

	it("shows every service once the selected group is gone", () => {
		const group = { kind: "group", id: "global:checkout" } as const;
		expect(keepFilter(group, { ...snapshot, groups: [] })).toBeNull();
	});
});
