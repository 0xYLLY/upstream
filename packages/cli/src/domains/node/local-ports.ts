import { connect, createServer } from "node:net";

import { Effect, Layer, Option } from "effect";

import { LocalPorts, PortError } from "../../features/instances";

const LOOPBACK_ADDRESSES = ["127.0.0.1", "::1"];

const findFreePort = Effect.callback<number, PortError>((resume) => {
	const server = createServer();
	server.once("error", (error) =>
		resume(Effect.fail(new PortError({ message: `No free port: ${error.message}` }))),
	);
	server.listen(0, "127.0.0.1", () => {
		const address = server.address();
		const port = typeof address === "object" && address !== null ? address.port : 0;
		server.close(() => resume(Effect.succeed(port)));
	});
});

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

export const layerLocalPorts = Layer.sync(LocalPorts, () => {
	const reserved = new Set<number>();

	return LocalPorts.of({
		reserve: Effect.acquireRelease(
			findFreePort.pipe(
				Effect.repeat({ until: (port) => !reserved.has(port) }),
				Effect.tap((port) => Effect.sync(() => reserved.add(port))),
			),
			(port) => Effect.sync(() => reserved.delete(port)),
		),
		probe: (port) =>
			Effect.forEach(
				LOOPBACK_ADDRESSES,
				(address) =>
					accepts(address, port).pipe(
						Effect.map((isOpen) => (isOpen ? Option.some(address) : Option.none())),
					),
				{ concurrency: "unbounded" },
			).pipe(Effect.map(Option.firstSomeOf)),
	});
});
