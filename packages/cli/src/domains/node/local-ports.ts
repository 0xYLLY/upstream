import { connect, createServer } from "node:net";

import { Effect, Layer, Option } from "effect";

import { LocalPorts, PortError } from "../../features/instances";

const LOOPBACK_ADDRESSES = ["127.0.0.1", "::1"];

/** Checks that the port can be bound, and picks a free one for port 0. The port is free again after. */
export const bindOnce = (requested: number, host = "127.0.0.1") =>
	Effect.callback<number, NodeJS.ErrnoException>((resume) => {
		const server = createServer();
		server.once("error", (error) => resume(Effect.fail(error)));
		server.listen(requested, host, () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			server.close(() => resume(Effect.succeed(port)));
		});
	});

const findFreePort = bindOnce(0).pipe(
	Effect.mapError((error) => new PortError({ message: `No free port: ${error.message}` })),
);

const accepts = (host: string, port: number) =>
	Effect.callback<boolean>((resume) => {
		const socket = connect({ host, port });
		socket.once("connect", () => {
			socket.destroy();
			resume(Effect.succeed(true));
		});
		socket.once("error", () => resume(Effect.succeed(false)));
		return Effect.sync(() => socket.destroy());
	});

const probe = (port: number) =>
	Effect.forEach(
		LOOPBACK_ADDRESSES,
		(address) =>
			accepts(address, port).pipe(
				Effect.map((isOpen) => (isOpen ? Option.some(address) : Option.none())),
			),
		{ concurrency: "unbounded" },
	).pipe(Effect.map(Option.firstSomeOf));

export const makeLocalPorts = (candidate: Effect.Effect<number, PortError>) => {
	const reserved = new Set<number>();

	/** Takes the next candidate, unless something else already uses it. */
	const tryReserve = Effect.gen(function* () {
		const port = yield* candidate;
		// A listener on the other loopback address would pass for the service.
		const listener = yield* probe(port);
		if (Option.isSome(listener) || reserved.has(port)) return Option.none();
		reserved.add(port);
		return Option.some(port);
	});

	return LocalPorts.of({
		reserve: Effect.acquireRelease(
			tryReserve.pipe(Effect.repeat({ until: Option.isSome }), Effect.map(Option.getOrThrow)),
			(port) => Effect.sync(() => reserved.delete(port)),
		),
		probe,
	});
};

export const layerLocalPorts = Layer.sync(LocalPorts, () => makeLocalPorts(findFreePort));
