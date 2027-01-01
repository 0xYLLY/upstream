import { Config, Effect, FileSystem, Option, Path, Schema, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const CliManifestSchema = Schema.fromJsonString(
	Schema.Struct({ bin: Schema.Struct({ upstream: Schema.String }) }),
);

const resolveWorkspaceCli = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const manifestPath = yield* path.fromFileUrl(
		new URL(import.meta.resolve("@upstreamhq/cli/package.json")),
	);
	const manifest = yield* fs
		.readFileString(manifestPath)
		.pipe(Effect.flatMap(Schema.decodeUnknownEffect(CliManifestSchema)));

	return {
		command: process.execPath,
		prefix: [path.resolve(path.dirname(manifestPath), manifest.bin.upstream)],
	};
});

const resolveExecutable = Effect.gen(function* () {
	const override = yield* Config.String("UPSTREAM_EXECUTABLE").pipe(Config.option);
	if (Option.isSome(override)) return { command: override.value, prefix: [] };
	return yield* resolveWorkspaceCli;
});

/** Runs in an empty temporary directory, so relative executable paths do not resolve. */
export const spawnExecutable = Effect.fnUntraced(function* (args: readonly string[]) {
	const fs = yield* FileSystem.FileSystem;
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const { command, prefix } = yield* resolveExecutable;
	const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "upstream-compat-" });
	return yield* spawner.spawn(ChildProcess.make(command, [...prefix, ...args], { cwd }));
});

export const runExecutable = Effect.fnUntraced(function* (args: readonly string[]) {
	const handle = yield* spawnExecutable(args);

	return yield* Effect.all(
		{
			stdout: handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
			stderr: handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
			exitCode: handle.exitCode,
		},
		{ concurrency: "unbounded" },
	);
}, Effect.scoped);
