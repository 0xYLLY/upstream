import { request } from "node:http";
import type { IncomingHttpHeaders, RequestOptions } from "node:http";
import { connect } from "node:net";
import type { Duplex } from "node:stream";

import { Effect, Option, Schedule, Schema, Stream } from "effect";
import { HttpApiClient } from "effect/http-api";

import { ControlApi } from "@upstreamhq/contracts";
import type { Instance, Snapshot } from "@upstreamhq/contracts";
import { spawnExecutable } from "./executable";

const decodeReadyLine = Schema.decodeUnknownEffect(
	Schema.fromJsonString(Schema.Struct({ url: Schema.String, port: Schema.Int })),
);

/** Starts `upstream ui` on free ports. The scope kills it if the test does not shut it down. */
export const startRuntime = Effect.fnUntraced(function* (repositories: readonly string[]) {
	const handle = yield* spawnExecutable([
		"ui",
		...repositories,
		"--port",
		"0",
		"--gateway-port",
		"0",
		"--json",
	]);
	yield* handle.stderr.pipe(
		Stream.decodeText(),
		Stream.runForEach((text) => Effect.logError(text)),
		Effect.forkScoped,
	);
	const firstLine = yield* handle.stdout.pipe(
		Stream.decodeText(),
		Stream.splitLines,
		Stream.runHead,
	);
	const { port } = yield* decodeReadyLine(Option.getOrUndefined(firstLine));
	const client = yield* HttpApiClient.make(ControlApi, { baseUrl: `http://127.0.0.1:${port}` });

	return {
		port,
		client,
		/** Resolves once the runtime has stopped its processes and exited. */
		shutdown: client.runtime.shutdown().pipe(Effect.andThen(handle.exitCode)),
	};
});

type Runtime = Effect.Success<ReturnType<typeof startRuntime>>;

export const findInstance = (snapshot: Snapshot, checkoutName: string) => {
	const checkout = snapshot.repositories
		.flatMap(({ checkouts }) => checkouts)
		.find(({ name }) => name === checkoutName);
	const instance = snapshot.instances.find(({ checkoutId }) => checkoutId === checkout?.id);
	if (instance === undefined) throw new Error(`No instance in the checkout ${checkoutName}`);
	return instance;
};

export const waitForStatus = (
	{ client }: Runtime,
	id: string,
	status: Instance["process"]["status"],
) =>
	client.runtime.snapshot().pipe(
		Effect.map(({ instances }) => instances.find((instance) => instance.id === id)),
		Effect.repeat({
			schedule: Schedule.spaced("50 millis"),
			until: (instance) => instance?.process.status === status,
		}),
		Effect.timeout("15 seconds"),
	);

export type HttpResult = {
	status: number;
	headers: IncomingHttpHeaders;
	body: string;
};

/** Connects to the loopback address, because not every system resolves *.localhost names. */
const connectionOptions = (url: string): RequestOptions => {
	const { host, port } = new URL(url);
	return { host: "127.0.0.1", port, headers: { host }, agent: false };
};

export const fetchText = (
	url: string,
	path = "/",
	options: RequestOptions & { body?: string } = {},
) =>
	Effect.callback<HttpResult>((resume) => {
		const defaults = connectionOptions(url);
		const outgoing = request(
			{ ...defaults, ...options, path, headers: { ...defaults.headers, ...options.headers } },
			(response) => {
				let body = "";
				response.setEncoding("utf8");
				response.on("data", (chunk: string) => (body += chunk));
				response.on("end", () =>
					resume(
						Effect.succeed({
							status: response.statusCode ?? 0,
							headers: response.headers,
							body,
						}),
					),
				);
			},
		);
		outgoing.on("error", (error) => resume(Effect.die(error)));
		outgoing.end(options.body);
		return Effect.sync(() => outgoing.destroy());
	});

const upgradeHeaders = (url: string) => ({
	host: new URL(url).host,
	connection: "Upgrade",
	upgrade: "websocket",
	"sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
	"sec-websocket-version": "13",
});

/** Opens a WebSocket upgrade and resolves to the first bytes that the server sends on it. */
export const openUpgrade = (url: string, path = "/") =>
	Effect.acquireRelease(
		Effect.callback<{ socket: Duplex; firstBytes: string }>((resume) => {
			const outgoing = request({
				...connectionOptions(url),
				path,
				headers: upgradeHeaders(url),
			});
			outgoing.on("upgrade", (_response, socket, head) => {
				socket.on("error", () => socket.destroy());
				const finish = (chunk: Buffer) =>
					resume(Effect.succeed({ socket, firstBytes: chunk.toString() }));
				if (head.length > 0) finish(head);
				else socket.once("data", finish);
			});
			outgoing.on("error", (error) => resume(Effect.die(error)));
			outgoing.end();
			return Effect.sync(() => outgoing.destroy());
		}),
		({ socket }) => Effect.sync(() => socket.destroy()),
		{ interruptible: true },
	);

/** Sends an upgrade request and resets the connection as soon as the answer arrives. */
export const resetUpgrade = (url: string) =>
	Effect.callback<void>((resume) => {
		const { port } = new URL(url);
		const headers = Object.entries(upgradeHeaders(url)).map(
			([key, value]) => `${key}: ${value}`,
		);
		const socket = connect({ host: "127.0.0.1", port: Number(port) });
		socket.on("error", () => socket.destroy());
		socket.once("close", () => resume(Effect.void));
		socket.once("data", () => socket.resetAndDestroy());
		socket.write(["GET / HTTP/1.1", ...headers, "", ""].join("\r\n"));
		return Effect.sync(() => socket.destroy());
	});

const ServiceReplySchema = Schema.fromJsonString(
	Schema.Struct({ marker: Schema.String, pid: Schema.Int }),
);

const EchoSchema = Schema.fromJsonString(
	Schema.Struct({
		headers: Schema.Record(Schema.String, Schema.String),
		body: Schema.String,
	}),
);

/** Decodes what the fixture server or the dev server received. */
export const decodeEcho = ({ body }: HttpResult) => Schema.decodeUnknownEffect(EchoSchema)(body);

/** Decodes the reply of the fixture server. */
export const decodeServiceReply = ({ body }: HttpResult) =>
	Schema.decodeUnknownEffect(ServiceReplySchema)(body);

export const isProcessAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
