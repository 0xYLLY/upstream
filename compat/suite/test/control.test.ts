import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect, Fiber, FileSystem, Layer, Path, Schema, Stream } from "effect";
import { FetchHttpClient } from "effect/http";

import { InstanceSchema, SnapshotSchema } from "@upstreamhq/contracts";
import { startDevServer } from "./support/dev-server";
import { runExecutable } from "./support/executable";
import { fetchText, findInstance, startRuntime, waitForStatus } from "./support/runtime";
import { addWorktree, createWorkspace } from "./support/workspace";

const TestLayer = Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer);

const decodeSnapshot = Schema.decodeUnknownEffect(Schema.fromJsonString(SnapshotSchema));
const decodeInstance = Schema.decodeUnknownEffect(Schema.fromJsonString(InstanceSchema));

layer(TestLayer, { excludeTestServices: true })("control", (it) => {
	it.effect("lists repositories, worktrees and shared groups with stable ids", () =>
		Effect.gen(function* () {
			const { url } = yield* startDevServer();
			const { shop, shopFeature, billing } = yield* createWorkspace(url);

			// Any worktree leads to the whole repository.
			const first = yield* startRuntime([shopFeature, billing]);
			const snapshot = yield* first.client.runtime.snapshot();
			assert.deepStrictEqual(
				snapshot.repositories.map(({ name, checkouts }) => [
					name,
					checkouts.map(({ branch, isMain }) => [branch, isMain]),
				]),
				[
					[
						"shop",
						[
							["main", true],
							["shop-feature", false],
						],
					],
					["billing", [["main", true]]],
				],
			);
			assert.deepStrictEqual(snapshot.groups, [
				{
					id: "namespace:acme/checkout",
					name: "checkout",
					scope: "namespace",
					owner: "acme",
				},
			]);
			assert.isTrue(snapshot.instances.every(({ groupIds }) => groupIds.length === 1));
			assert.strictEqual(yield* first.shutdown, 0);

			const second = yield* startRuntime([billing, shop]);
			const reordered = yield* second.client.runtime.snapshot();
			assert.sameMembers(
				reordered.instances.map(({ id }) => id),
				snapshot.instances.map(({ id }) => id),
			);
		}),
	);

	it.effect("streams both outputs and keeps them after a stop", () =>
		Effect.gen(function* () {
			const { url } = yield* startDevServer();
			const { shop } = yield* createWorkspace(url);
			const runtime = yield* startRuntime([shop]);
			const { instances, runtime: control } = runtime.client;
			const { id, url: serviceUrl } = findInstance(yield* control.snapshot(), "shop");

			const follower = yield* instances
				.logs({ params: { id }, query: { follow: "true" } })
				.pipe(
					Effect.flatMap((stream) => stream.pipe(Stream.take(3), Stream.runCollect)),
					Effect.timeout("15 seconds"),
					Effect.forkScoped,
				);
			yield* instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			yield* fetchText(serviceUrl, "/live");
			const lines = yield* Fiber.join(follower);
			assert.sameDeepMembers(
				lines.map(({ stream, text }) => ({ stream, text })),
				[
					{ stream: "stdout", text: "starting shop" },
					{ stream: "stderr", text: "warning from shop" },
					{ stream: "stdout", text: "GET /live" },
				],
			);

			yield* instances.stop({ params: { id } });
			const printed = yield* runExecutable(["logs", id, "--port", String(runtime.port)]);
			assert.strictEqual(printed.exitCode, 0, printed.stderr);
			assert.include(printed.stdout, "starting shop");
			assert.include(printed.stderr, "warning from shop");
		}),
	);

	it.effect("controls the runtime from the command line", () =>
		Effect.gen(function* () {
			const { url } = yield* startDevServer();
			const { shop } = yield* createWorkspace(url);
			const runtime = yield* startRuntime([]);
			const run = Effect.fnUntraced(function* (...args: string[]) {
				const result = yield* runExecutable([...args, "--port", String(runtime.port)]);
				assert.strictEqual(result.exitCode, 0, result.stderr);
				return result.stdout;
			});

			const { id } = findInstance(
				yield* decodeSnapshot(yield* run("add", shop, "--json")),
				"shop",
			);
			const started = yield* decodeInstance(yield* run("start", id, "--json"));
			assert.include(["starting", "running"], started.process.status);
			yield* waitForStatus(runtime, id, "running");
			assert.include(yield* run("status"), "served by local");
			const stopped = yield* decodeInstance(yield* run("stop", id, "--json"));
			assert.deepStrictEqual(stopped.process, { status: "stopped" });

			yield* addWorktree(shop, "shop-late");
			findInstance(yield* decodeSnapshot(yield* run("refresh", "--json")), "shop-late");

			const unknown = yield* runExecutable([
				"start",
				"unknown",
				"--port",
				String(runtime.port),
			]);
			assert.strictEqual(unknown.exitCode, 1);
			assert.include(unknown.stderr, "No instance has the id unknown");
			yield* run("shutdown");
			assert.strictEqual(yield* runtime.exitCode, 0);
		}),
	);

	it.effect("reports an invalid upstream.yaml without stopping the service", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { url } = yield* startDevServer();
			const { shop } = yield* createWorkspace(url);
			const runtime = yield* startRuntime([shop]);
			const { instances, runtime: control } = runtime.client;
			const { id } = findInstance(yield* control.snapshot(), "shop");
			yield* instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");

			yield* fs.writeFileString(
				path.join(shop, "upstream.yaml"),
				"name: shop\nservice: {}\n",
			);
			const snapshot = yield* control.refresh();
			const checkout = snapshot.repositories[0]?.checkouts.find(({ isMain }) => isMain);
			assert.include(checkout?.problem ?? "", "upstream.yaml");
			assert.strictEqual(findInstance(snapshot, "shop").process.status, "running");
		}),
	);

	it.effect("serves the dashboard and refuses requests from websites", () =>
		Effect.gen(function* () {
			const { url } = yield* startDevServer();
			const { shop } = yield* createWorkspace(url);
			const runtime = yield* startRuntime([shop]);
			const { id } = findInstance(yield* runtime.client.runtime.snapshot(), "shop");
			const dashboard = `http://localhost:${runtime.port}`;
			const start = `/api/instances/${id}/start`;

			const page = yield* fetchText(dashboard);
			assert.strictEqual(page.status, 200);
			assert.include(page.body, "<title>Upstream</title>");
			for (const [, asset] of page.body.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
				assert.strictEqual((yield* fetchText(dashboard, asset)).status, 200, asset);
			}

			const refused = [
				{ origin: "https://example.com" },
				{ origin: "null" },
				{ origin: `http://${id}.localhost:${runtime.port}` },
				{ "sec-fetch-site": "cross-site" },
				{ "sec-fetch-site": "same-site" },
				{ host: `example.com:${runtime.port}` },
			];
			for (const headers of refused) {
				const reply = yield* fetchText(dashboard, start, { method: "POST", headers });
				assert.strictEqual(reply.status, 403, JSON.stringify(headers));
			}
			const untouched = findInstance(yield* runtime.client.runtime.snapshot(), "shop");
			assert.strictEqual(untouched.process.status, "stopped");

			const accepted = yield* fetchText(dashboard, start, {
				method: "POST",
				headers: { origin: dashboard, "sec-fetch-site": "same-origin" },
			});
			assert.strictEqual(accepted.status, 200);
		}),
	);
});
