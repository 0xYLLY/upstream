import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Stream } from "effect";
import { FetchHttpClient } from "effect/http";

import { startDevServer } from "./support/dev-server";
import { runExecutable } from "./support/executable";
import {
	fetchText,
	findInstance,
	isPortOpen,
	openUpgrade,
	startRuntime,
	waitForStatus,
} from "./support/runtime";
import type { HttpResult } from "./support/runtime";
import { addWorktree, createWorkspace } from "./support/workspace";

const TestLayer = Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer);

/** Reads what Portless and Upstream each say about a response. */
const servedBy = ({ status, headers }: HttpResult) => ({
	status,
	portless: headers["x-portless"],
	target: headers["x-upstream-target"],
});

layer(TestLayer, { excludeTestServices: true })("portless", (it) => {
	it.effect("carries every service request, and no dashboard or control request", () =>
		Effect.gen(function* () {
			const dev = yield* startDevServer();
			const { shop } = yield* createWorkspace(dev.url);
			const runtime = yield* startRuntime([shop]);
			const { instances, runtime: control } = runtime.client;
			const { id, url } = findInstance(yield* control.snapshot(), "shop");

			assert.deepStrictEqual(servedBy(yield* fetchText(url)), {
				status: 200,
				portless: "1",
				target: "dev",
			});
			assert.strictEqual((yield* openUpgrade(url)).firstBytes, "dev");
			// The upgrade response has no header from Portless, but the request does.
			assert.deepStrictEqual(
				dev.requestHeaders.map((headers) => headers["x-portless-hops"]),
				["1", "1"],
			);
			assert.isTrue(
				dev.requestHeaders.every((headers) => headers["x-forwarded-host"] === undefined),
			);

			yield* instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			assert.deepStrictEqual(servedBy(yield* fetchText(url)), {
				status: 200,
				portless: "1",
				target: "local",
			});

			const unknown = yield* fetchText(`http://unknown.localhost:${new URL(url).port}`);
			assert.deepStrictEqual(servedBy(unknown), {
				status: 404,
				portless: "1",
				target: undefined,
			});
			for (const path of ["/", "/api/snapshot"]) {
				const reply = yield* fetchText(`http://localhost:${runtime.port}`, path);
				assert.isUndefined(reply.headers["x-portless"], path);
			}
		}),
	);

	it.effect("sends a failed GET to the local process once", () =>
		Effect.gen(function* () {
			const dev = yield* startDevServer();
			const { shop } = yield* createWorkspace(dev.url);
			const runtime = yield* startRuntime([shop]);
			const { instances, runtime: control } = runtime.client;
			const { id, url } = findInstance(yield* control.snapshot(), "shop");
			yield* instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");

			yield* fetchText(url, "/first");
			const dropped = yield* fetchText(url, "/drop");
			assert.deepStrictEqual(servedBy(dropped), {
				status: 502,
				portless: "1",
				target: "local",
			});
			yield* fetchText(url, "/last");

			const logs = yield* instances.logs({ params: { id }, query: { follow: "true" } }).pipe(
				Effect.flatMap((stream) =>
					stream.pipe(
						Stream.map(({ text }) => text),
						Stream.filter((text) => text.startsWith("GET ")),
						Stream.takeUntil((text) => text === "GET /last"),
						Stream.runCollect,
					),
				),
				Effect.timeout("15 seconds"),
			);
			assert.deepStrictEqual([...logs], ["GET /first", "GET /drop", "GET /last"]);
			assert.deepStrictEqual(dev.requests, []);
		}),
	);

	it.effect("follows worktrees that come and go", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dev = yield* startDevServer();
			const { shop } = yield* createWorkspace(dev.url);
			const runtime = yield* startRuntime([shop]);
			const { instances, runtime: control } = runtime.client;

			const late = yield* addWorktree(shop, "shop-late");
			const { id, url } = findInstance(yield* control.refresh(), "shop-late");
			assert.strictEqual(servedBy(yield* fetchText(url)).target, "dev");
			yield* instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			assert.strictEqual(servedBy(yield* fetchText(url)).target, "local");

			yield* instances.stop({ params: { id } });
			yield* fs.remove(late, { recursive: true });
			yield* control.refresh();
			assert.deepStrictEqual(servedBy(yield* fetchText(url)), {
				status: 404,
				portless: "1",
				target: undefined,
			});
		}),
	);

	it.effect("keeps two runtimes apart and closes the port of a stopped one", () =>
		Effect.gen(function* () {
			const dev = yield* startDevServer();
			const { shop } = yield* createWorkspace(dev.url);
			const first = yield* startRuntime([shop]);
			const second = yield* startRuntime([shop]);
			const { id, url } = findInstance(yield* first.client.runtime.snapshot(), "shop");
			const other = findInstance(yield* second.client.runtime.snapshot(), "shop");
			const { port } = new URL(url);

			yield* first.client.instances.start({ params: { id } });
			yield* waitForStatus(first, id, "running");
			assert.strictEqual(servedBy(yield* fetchText(url)).target, "local");
			assert.strictEqual(servedBy(yield* fetchText(other.url)).target, "dev");

			const refused = yield* runExecutable(["ui", "--port", "0", "--gateway-port", port]);
			assert.strictEqual(refused.exitCode, 1);
			assert.include(refused.stderr, "EADDRINUSE");
			assert.strictEqual(servedBy(yield* fetchText(url)).target, "local");

			assert.strictEqual(yield* first.shutdown, 0);
			assert.isFalse(yield* isPortOpen(Number(port)));
			assert.strictEqual(servedBy(yield* fetchText(other.url)).target, "dev");
		}),
	);
});
