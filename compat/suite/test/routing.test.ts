import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Schedule } from "effect";
import { FetchHttpClient } from "effect/http";

import { startDevServer } from "./support/dev-server";
import {
	decodeEcho,
	decodeServiceReply,
	fetchText,
	findInstance,
	isProcessAlive,
	openUpgrade,
	resetUpgrade,
	startRuntime,
	waitForStatus,
} from "./support/runtime";
import { createWorkspace } from "./support/workspace";

const TARGET_HEADER = "x-upstream-target";

const TestLayer = Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer);

const setup = Effect.fnUntraced(function* (
	options: { devHostname?: string; devPath?: string } = {},
) {
	const { devHostname, devPath = "" } = options;
	const dev = yield* startDevServer(devHostname);
	const workspace = yield* createWorkspace(`${dev.url}${devPath}`);
	const runtime = yield* startRuntime([workspace.shop, workspace.billing]);
	const snapshot = yield* runtime.client.runtime.snapshot();
	return { dev, workspace, runtime, snapshot };
});

const fetchRedirect = Effect.fnUntraced(function* (url: string, location: string) {
	const reply = yield* fetchText(url, `/login?redirect=${encodeURIComponent(location)}`);
	assert.strictEqual(reply.status, 302);
	return reply.headers.location ?? "";
});

layer(TestLayer, { excludeTestServices: true })("routing", (it) => {
	it.effect("moves from dev to local and back without repeating a request on dev", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { dev, workspace, runtime, snapshot } = yield* setup();
			const { instances } = runtime.client;
			const { id, url } = findInstance(snapshot, "shop");
			const hold = path.join(workspace.shop, "hold");

			const before = yield* fetchText(url, "/before?a=1");
			assert.strictEqual(before.headers[TARGET_HEADER], "dev");
			assert.include(before.body, dev.host);

			yield* fs.writeFileString(hold, "");
			const starting = yield* instances.start({ params: { id } });
			assert.strictEqual(starting.process.status, "starting");
			assert.strictEqual(starting.target.kind, "dev");
			const whileStarting = yield* fetchText(url, "/starting");
			assert.strictEqual(whileStarting.headers[TARGET_HEADER], "dev");

			yield* fs.remove(hold);
			const running = yield* waitForStatus(runtime, id, "running");
			assert.strictEqual(running?.target.kind, "local");
			const devRequests = [...dev.requests];
			assert.deepStrictEqual(devRequests, ["GET /before?a=1", "GET /starting"]);

			const local = yield* fetchText(url, "/local");
			assert.strictEqual(local.headers[TARGET_HEADER], "local");
			assert.strictEqual((yield* decodeServiceReply(local)).marker, "shop");

			const failed = yield* fetchText(url, "/fail", { method: "POST" });
			assert.strictEqual(failed.status, 500);
			assert.strictEqual(failed.headers[TARGET_HEADER], "local");

			const dropped = yield* fetchText(url, "/drop", { method: "POST" });
			assert.strictEqual(dropped.status, 502);
			assert.strictEqual(dropped.headers[TARGET_HEADER], "local");
			assert.deepStrictEqual(dev.requests, devRequests);

			const stopped = yield* instances.stop({ params: { id } });
			assert.strictEqual(stopped.process.status, "stopped");
			const after = yield* fetchText(url, "/after");
			assert.strictEqual(after.headers[TARGET_HEADER], "dev");
			assert.deepStrictEqual(dev.requests, [...devRequests, "GET /after"]);
		}),
	);

	it.effect("returns to dev when the local process exits by itself", () =>
		Effect.gen(function* () {
			const { runtime, snapshot } = yield* setup();
			const { id, url } = findInstance(snapshot, "billing");
			yield* runtime.client.instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");

			assert.strictEqual((yield* fetchText(url, "/crash")).status, 502);
			const exited = yield* waitForStatus(runtime, id, "exited");
			assert.deepStrictEqual(exited?.process, { status: "exited", exitCode: 3 });
			assert.strictEqual((yield* fetchText(url)).headers[TARGET_HEADER], "dev");
		}),
	);

	it.effect("runs two worktrees and a second repository side by side", () =>
		Effect.gen(function* () {
			const { runtime, snapshot } = yield* setup();
			const { instances } = runtime.client;
			const names = ["shop", "shop-feature", "billing"];
			const selected = names.map((name) => findInstance(snapshot, name));
			assert.strictEqual(new Set(selected.map(({ url }) => url)).size, names.length);

			const pids = yield* Effect.forEach(
				selected,
				Effect.fnUntraced(function* ({ id, url }, index) {
					yield* instances.start({ params: { id } });
					yield* waitForStatus(runtime, id, "running");
					const reply = yield* decodeServiceReply(yield* fetchText(url));
					assert.strictEqual(reply.marker, names[index]);
					return reply.pid;
				}),
			);

			const [main, feature] = selected;
			if (main === undefined || feature === undefined) return assert.fail("Missing instance");

			yield* Effect.all(
				[
					instances.start({ params: { id: feature.id } }),
					instances.start({ params: { id: feature.id } }),
				],
				{ concurrency: "unbounded" },
			);
			const unchanged = yield* decodeServiceReply(yield* fetchText(feature.url));
			assert.strictEqual(unchanged.pid, pids[1]);

			yield* instances.stop({ params: { id: main.id } });
			assert.strictEqual((yield* fetchText(main.url)).headers[TARGET_HEADER], "dev");
			const stillLocal = yield* decodeServiceReply(yield* fetchText(feature.url));
			assert.strictEqual(stillLocal.pid, pids[1]);

			yield* instances.restart({ params: { id: feature.id } });
			yield* waitForStatus(runtime, feature.id, "running");
			const restarted = yield* decodeServiceReply(yield* fetchText(feature.url));
			assert.strictEqual(restarted.marker, "shop-feature");
			assert.notStrictEqual(restarted.pid, pids[1]);

			assert.strictEqual(yield* runtime.shutdown, 0);
			assert.deepStrictEqual([...pids, restarted.pid].filter(isProcessAlive), []);
		}),
	);

	it.effect("forwards WebSocket upgrades to the local process", () =>
		Effect.gen(function* () {
			const { runtime, snapshot } = yield* setup();
			const { id, url } = findInstance(snapshot, "shop");
			yield* runtime.client.instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			assert.strictEqual((yield* openUpgrade(url)).firstBytes, "shop");
		}),
	);

	it.effect("answers 404 for an unknown hostname", () =>
		Effect.gen(function* () {
			const { dev, snapshot } = yield* setup();
			const { url } = findInstance(snapshot, "shop");
			const { port } = new URL(url);
			const reply = yield* fetchText(`http://unknown.localhost:${port}`);
			assert.strictEqual(reply.status, 404);
			assert.deepStrictEqual(dev.requests, []);
		}),
	);

	for (const devHostname of ["127.0.0.1", "::1"]) {
		it.effect(`keeps running when dev at ${devHostname} sends redirects`, () =>
			Effect.gen(function* () {
				const { dev, runtime, snapshot } = yield* setup({ devHostname });
				const shop = findInstance(snapshot, "shop");
				const billing = findInstance(snapshot, "billing");
				yield* runtime.client.instances.start({ params: { id: shop.id } });
				yield* waitForStatus(runtime, shop.id, "running");

				const absolute = yield* fetchRedirect(billing.url, `${dev.url}/landing?a=1`);
				assert.strictEqual(absolute, "/landing?a=1");
				assert.strictEqual(yield* fetchRedirect(billing.url, "landing"), "landing");
				assert.strictEqual(yield* fetchRedirect(billing.url, "http://"), "http://");

				yield* runtime.client.runtime.snapshot();
				assert.strictEqual((yield* fetchText(shop.url)).headers[TARGET_HEADER], "local");
			}),
		);
	}

	it.effect("maps redirects and cookies below the path of the fallback URL", () =>
		Effect.gen(function* () {
			const { dev, runtime, snapshot } = yield* setup({ devPath: "/dev" });
			const { id, url } = findInstance(snapshot, "shop");
			for (const origin of ["", dev.url]) {
				const location = yield* fetchRedirect(url, `${origin}/dev/account?a=1`);
				yield* fetchText(url, location);
				assert.strictEqual(dev.requests.at(-1), "GET /dev/account?a=1");
			}
			assert.deepStrictEqual((yield* fetchText(url)).headers["set-cookie"], [
				"session=1; Path=/; HttpOnly",
				"admin=1; Path=/admin",
				"other=1; Path=/",
			]);

			yield* runtime.client.instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			assert.deepStrictEqual((yield* fetchText(url)).headers["set-cookie"], [
				"session=1; Path=/dev",
			]);
		}),
	);

	it.effect("serves requests that offer an upgrade to HTTP/2 as HTTP/1.1", () =>
		Effect.gen(function* () {
			const { runtime, snapshot } = yield* setup();
			const shop = findInstance(snapshot, "shop");
			const billing = findInstance(snapshot, "billing");
			yield* runtime.client.instances.start({ params: { id: shop.id } });
			yield* waitForStatus(runtime, shop.id, "running");

			const headers = {
				connection: "Upgrade, HTTP2-Settings",
				upgrade: "h2c",
				"http2-settings": "AAMAAABkAAQAAP__",
				"x-kept": "yes",
			};
			for (const [url, target] of [
				[shop.url, "local"],
				[billing.url, "dev"],
			] as const) {
				yield* fetchText(url, "/offer", { headers });
				const reply = yield* fetchText(url, "/offer", {
					method: "POST",
					headers,
					body: "hello",
				});
				assert.strictEqual(reply.status, 200);
				assert.strictEqual(reply.headers[TARGET_HEADER], target);
				const received = yield* decodeEcho(reply);
				assert.strictEqual(received.body, "hello");
				assert.strictEqual(received.headers["x-kept"], "yes");
				assert.notProperty(received.headers, "upgrade");
				assert.notProperty(received.headers, "http2-settings");
				assert.notMatch(received.headers["connection"] ?? "", /upgrade|http2/i);
			}
			assert.strictEqual((yield* openUpgrade(shop.url)).firstBytes, "shop");
			assert.strictEqual((yield* openUpgrade(billing.url)).firstBytes, "dev");
		}),
	);

	it.effect("keeps running when a target sends an invalid response", () =>
		Effect.gen(function* () {
			const { runtime, snapshot } = yield* setup();
			const shop = findInstance(snapshot, "shop");
			const billing = findInstance(snapshot, "billing");
			yield* runtime.client.instances.start({ params: { id: shop.id } });
			yield* waitForStatus(runtime, shop.id, "running");

			const replies = [
				{ head: "099 Odd\r\nContent-Length: 2", status: 502 },
				{ head: "101 Switching Protocols\r\nContent-Length: 2", status: 502 },
				{
					head: "101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: h2c",
					status: 502,
				},
				{ head: "200 O\u0001K\r\nContent-Length: 2", status: 200 },
				{ head: "200 OK\r\nTrailer: x-checksum\r\nContent-Length: 2", status: 200 },
			];
			for (const { head, status } of replies) {
				const raw = encodeURIComponent(`HTTP/1.1 ${head}\r\n\r\nok`);
				const reply = yield* fetchText(billing.url, `/?raw=${raw}`).pipe(
					Effect.timeout("5 seconds"),
				);
				assert.strictEqual(reply.status, status, head);
				assert.strictEqual(reply.headers[TARGET_HEADER], "dev");
			}

			yield* runtime.client.runtime.snapshot();
			assert.strictEqual((yield* fetchText(shop.url)).headers[TARGET_HEADER], "local");
		}),
	);

	it.effect("stops a service that is still starting", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { workspace, runtime, snapshot } = yield* setup();
			const { instances } = runtime.client;
			const { id, url } = findInstance(snapshot, "shop");
			const hold = path.join(workspace.shop, "hold");
			yield* fs.writeFileString(hold, "");

			const { process: starting } = yield* instances.start({ params: { id } });
			if (starting.status !== "starting") return assert.fail(`It is ${starting.status}`);
			const stopped = yield* instances.stop({ params: { id } });
			assert.strictEqual(stopped.process.status, "stopped");
			assert.isFalse(isProcessAlive(starting.pid));

			yield* fs.remove(hold);
			assert.strictEqual((yield* fetchText(url)).headers[TARGET_HEADER], "dev");
			yield* instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			assert.strictEqual((yield* fetchText(url)).headers[TARGET_HEADER], "local");
		}),
	);

	it.effect("keeps running when clients reset their upgrade requests", () =>
		Effect.gen(function* () {
			const { runtime, snapshot } = yield* setup();
			const { id, url } = findInstance(snapshot, "shop");
			yield* runtime.client.instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");

			const unknownUrl = `http://unknown.localhost:${new URL(url).port}`;
			const controlUrl = `http://127.0.0.1:${runtime.port}`;
			for (const target of [unknownUrl, url, controlUrl])
				yield* resetUpgrade(target).pipe(Effect.repeat({ times: 4 }));

			yield* runtime.client.runtime.snapshot();
			assert.strictEqual((yield* fetchText(url)).headers[TARGET_HEADER], "local");
		}),
	);

	it.effect("shuts down while dev holds WebSocket connections open", () =>
		Effect.gen(function* () {
			const { dev, runtime, snapshot } = yield* setup();
			const { url } = findInstance(snapshot, "shop");
			assert.strictEqual((yield* openUpgrade(url)).firstBytes, "dev");
			yield* openUpgrade(url, "/silent").pipe(Effect.forkScoped);
			yield* Effect.sync(() => dev.requests.includes("UPGRADE /silent")).pipe(
				Effect.repeat({
					schedule: Schedule.spaced("20 millis"),
					until: (isWaiting) => isWaiting,
				}),
			);

			const exitCode = yield* runtime.shutdown.pipe(Effect.timeout("5 seconds"));
			assert.strictEqual(exitCode, 0);
		}),
	);
});
