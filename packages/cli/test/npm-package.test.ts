import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const PackResultSchema = Schema.fromJsonString(
	Schema.Tuple([Schema.Struct({ files: Schema.Array(Schema.Struct({ path: Schema.String })) })]),
);
const ManifestSchema = Schema.fromJsonString(
	Schema.Struct({ inlinedDependencies: Schema.Record(Schema.String, Schema.String) }),
);

layer(NodeServices.layer)("npm package", (it) => {
	it.effect(
		"ships the build and its notices without a standalone executable",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
				const source = path.resolve(import.meta.dirname, "..");
				const directory = yield* fs.makeTempDirectoryScoped({ prefix: "upstream-pack-" });
				const dashboard = path.join("dist", "dashboard");

				for (const name of [
					"package.json",
					"LICENSE",
					path.join("dist", "main.mjs"),
					path.join("dist", "THIRD-PARTY-NOTICES.md"),
					dashboard,
				]) {
					yield* fs.copy(path.join(source, name), path.join(directory, name));
				}
				// What `pnpm run package` leaves behind on each system.
				for (const name of ["upstream", "upstream.exe", "NODE-LICENSE"]) {
					yield* fs.writeFileString(path.join(directory, "dist", name), "stale");
				}

				const output = yield* spawner.string(
					ChildProcess.make("npm pack --dry-run --json", {
						cwd: directory,
						shell: true,
					}),
				);
				const [{ files }] = yield* Schema.decodeUnknownEffect(PackResultSchema)(output);
				const assets = yield* fs.readDirectory(path.join(source, dashboard, "assets"));
				assert.isNotEmpty(assets);
				assert.sameMembers(
					files.map((file) => file.path),
					[
						"LICENSE",
						"package.json",
						"dist/main.mjs",
						"dist/THIRD-PARTY-NOTICES.md",
						"dist/dashboard/index.html",
						"dist/dashboard/license.json",
						...assets.map((name) => `dist/dashboard/assets/${name}`),
					],
				);
			}),
		// npm can take several seconds to start on a cold machine.
		30_000,
	);

	it.effect("has a notice for each bundled package", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const source = path.resolve(import.meta.dirname, "..");
			const { inlinedDependencies } = yield* fs
				.readFileString(path.join(source, "package.json"))
				.pipe(Effect.flatMap(Schema.decodeUnknownEffect(ManifestSchema)));
			const notices = yield* fs.readFileString(
				path.join(source, "dist", "THIRD-PARTY-NOTICES.md"),
			);

			for (const [name, version] of Object.entries(inlinedDependencies)) {
				assert.include(notices, `\n## ${name}@${version} (`);
			}
			for (const name of ["react", "react-dom", "scheduler"]) {
				assert.include(notices, `\n## ${name}@`);
			}
		}),
	);
});
