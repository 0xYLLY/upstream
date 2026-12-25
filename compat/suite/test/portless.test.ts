import { createServer } from "node:http";
import type { Server } from "node:http";

import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Schedule } from "effect";
import { FetchHttpClient } from "effect/http";

import { startDevServer } from "./support/dev-server";
import { runExecutable } from "./support/executable";
import {
	decodeServiceReply,
	fetchText,
	findInstance,
	isProcessAlive,
	openUpgrade,
	startRuntime,
	waitForStatus,
} from "./support/runtime";
import { addWorktree, createWorkspace } from "./support/workspace";

const PORTLESS_HEADER = "x-portless";
const HOPS_HEADER = "x-portless-hops";
const TARGET_HEADER = "x-upstream-target";

const TestLayer = Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer);

/** Gives a runtime its own temporary directory, so a test can see what the runtime puts there. */
const isolate = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const root = yield* fs.makeTempDirectoryScoped({ prefix: "upstream-isolated-" });
	const temporary = path.join(root, "temporary");
	const userState = path.join(root, "user-state");
	yield* fs.makeDirectory(temporary);
	yield* fs.makeDirectory(userState);

	return {
		environment: {
			TMPDIR: temporary,
			TEMP: temporary,
			TMP: temporary,
			// Settings that the user may have for their own Portless.
			PORTLESS: "0",
			PORTLESS_STATE_DIR: userState,
			PORTLESS_LAN: "1",
			PORTLESS_TLD: "test",
			// `npx` sets this.
			npm_command: "exec",
		},
		userFiles: fs.readDirectory(userState),
		stateDirectories: fs.readDirectory(temporary),
		proxyPid: Effect.gen(function* () {
			const [state = ""] = yield* fs.readDirectory(temporary);
			return Number(yield* fs.readFileString(path.join(temporary, state, "proxy.pid")));
		}),
	};
});

const waitForExit = (pid: number) =>
	Effect.sync(() => isProcessAlive(pid)).pipe(
		Effect.repeat({ schedule: Schedule.spaced("50 millis"), while: (isAlive) => isAlive }),
		Effect.timeout("10 seconds"),
	);

/** Answers as a Portless proxy that something else started. */
const startOtherProxy = (host: string) =>
	Effect.acquireRelease(
		Effect.callback<{ server: Server; port: number }>((resume) => {
			const server = createServer((_request, response) => {
				response.writeHead(200, { [PORTLESS_HEADER]: "1" });
				response.end(JSON.stringify({ routes: [] }));
			});
			server.once("error", (error) => resume(Effect.die(error)));
			server.listen(0, host, () => {
				const address = server.address();
				if (typeof address === "object" && address !== null)
					resume(Effect.succeed({ server, port: address.port }));
			});
		}),
		({ server }) =>
			Effect.callback<void>((resume) => {
				server.close(() => resume(Effect.void));
				server.closeAllConnections();
			}),
	).pipe(Effect.map(({ port }) => port));

layer(TestLayer, { excludeTestServices: true })("portless", (it) => {
	it.effect("serves both targets and upgrades, but not the dashboard", () =>
		Effect.gen(function* () {
			const dev = yield* startDevServer();
			const { shop } = yield* createWorkspace(dev.url);
			const runtime = yield* startRuntime([shop]);
			const { id, url } = findInstance(yield* runtime.client.runtime.snapshot(), "shop");

			const fromDev = yield* fetchText(url);
			assert.strictEqual(fromDev.headers[PORTLESS_HEADER], "1");
			assert.strictEqual(fromDev.headers[TARGET_HEADER], "dev");
			assert.strictEqual((yield* openUpgrade(url)).firstBytes, "dev");
			assert.deepStrictEqual(
				dev.headers.map((headers) => headers[HOPS_HEADER]),
				["1", "1"],
			);
			// Dev must not learn the local hostname, which it could put in links.
			const forwarded = dev.headers
				.flatMap(Object.keys)
				.filter((name) => name.startsWith("x-forwarded-"));
			assert.deepStrictEqual(forwarded, []);

			yield* runtime.client.instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			const fromLocal = yield* fetchText(url);
			assert.strictEqual(fromLocal.headers[PORTLESS_HEADER], "1");
			assert.strictEqual(fromLocal.headers[TARGET_HEADER], "local");

			const dashboard = yield* fetchText(`http://localhost:${runtime.port}`);
			assert.strictEqual(dashboard.status, 200);
			assert.notProperty(dashboard.headers, PORTLESS_HEADER);
		}),
	);

	it.effect("serves an added worktree and drops a removed one", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { url: devUrl } = yield* startDevServer();
			const { shop } = yield* createWorkspace(devUrl);
			const runtime = yield* startRuntime([]);
			const { instances, runtime: control } = runtime.client;
			yield* control.register({ payload: { path: shop } });

			const late = yield* addWorktree(shop, "shop-late");
			const { id, url } = findInstance(yield* control.refresh(), "shop-late");
			assert.strictEqual((yield* fetchText(url)).headers[TARGET_HEADER], "dev");
			yield* instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			assert.strictEqual(
				(yield* decodeServiceReply(yield* fetchText(url))).marker,
				"shop-late",
			);

			const config = path.join(late, "upstream.yaml");
			const text = yield* fs.readFileString(config);
			yield* fs.writeFileString(config, "{name: shop, services: {}}");
			yield* control.refresh();
			assert.strictEqual((yield* fetchText(url)).status, 404);

			yield* fs.writeFileString(config, text);
			yield* control.refresh();
			assert.strictEqual((yield* fetchText(url)).headers[TARGET_HEADER], "dev");
		}),
	);

	it.effect("keeps runtimes and the user's own Portless apart", () =>
		Effect.gen(function* () {
			const { url: devUrl } = yield* startDevServer();
			const { shop, billing } = yield* createWorkspace(devUrl);
			const isolated = yield* isolate;
			const first = yield* startRuntime([shop], isolated.environment);
			const second = yield* startRuntime([billing]);
			const { url } = findInstance(yield* first.client.runtime.snapshot(), "shop");
			const other = findInstance(yield* second.client.runtime.snapshot(), "billing");
			assert.strictEqual((yield* fetchText(url)).headers[TARGET_HEADER], "dev");
			assert.strictEqual((yield* fetchText(other.url)).headers[TARGET_HEADER], "dev");
			const crossed = new URL(url);
			crossed.port = new URL(other.url).port;
			assert.strictEqual((yield* fetchText(crossed.href)).status, 404);

			const proxyPid = yield* isolated.proxyPid;
			assert.isTrue(isProcessAlive(proxyPid));
			assert.strictEqual(yield* first.shutdown, 0);
			assert.isFalse(isProcessAlive(proxyPid));
			assert.deepStrictEqual(yield* isolated.stateDirectories, []);
			assert.deepStrictEqual(yield* isolated.userFiles, []);
			assert.strictEqual((yield* fetchText(other.url)).headers[TARGET_HEADER], "dev");
		}),
	);

	// Windows lets a program listen on 127.0.0.1 while another one holds 0.0.0.0.
	for (const host of ["0.0.0.0", "::1"]) {
		it.effect(`does not start when another proxy has the port on ${host}`, () =>
			Effect.gen(function* () {
				const port = yield* startOtherProxy(host);
				const result = yield* runExecutable([
					"ui",
					"--port",
					"0",
					"--gateway-port",
					String(port),
					"--json",
				]);
				assert.strictEqual(result.exitCode, 1);
				assert.strictEqual(result.stdout, "");
				assert.include(result.stderr, "Choose other ports");
			}),
		);
	}

	it.effect("stops the runtime and its services when Portless stops", () =>
		Effect.gen(function* () {
			const { url: devUrl } = yield* startDevServer();
			const { shop } = yield* createWorkspace(devUrl);
			const isolated = yield* isolate;
			const runtime = yield* startRuntime([shop], isolated.environment);
			const { id, url } = findInstance(yield* runtime.client.runtime.snapshot(), "shop");
			yield* runtime.client.instances.start({ params: { id } });
			yield* waitForStatus(runtime, id, "running");
			const { pid } = yield* decodeServiceReply(yield* fetchText(url));

			process.kill(yield* isolated.proxyPid, "SIGKILL");
			assert.strictEqual(yield* runtime.exitCode, 1);
			assert.isFalse(isProcessAlive(pid));
			assert.deepStrictEqual(yield* isolated.stateDirectories, []);
		}),
	);

	it.effect("leaves no proxy behind when the runtime is killed", () =>
		Effect.gen(function* () {
			const isolated = yield* isolate;
			const runtime = yield* startRuntime([], isolated.environment);
			const proxyPid = yield* isolated.proxyPid;
			process.kill(runtime.pid, "SIGKILL");
			yield* waitForExit(proxyPid);
		}),
	);
});
