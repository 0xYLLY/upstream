import { Effect, FileSystem, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const FIXTURE_SERVER = new URL("../fixtures/server.mjs", import.meta.url);

const GIT_SETTINGS = [
	"-c",
	"user.name=Test",
	"-c",
	"user.email=test@example.invalid",
	"-c",
	"commit.gpgsign=false",
	"-c",
	"core.hooksPath=/dev/null",
];

export const git = Effect.fnUntraced(function* (cwd: string, args: readonly string[]) {
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const exitCode = yield* spawner.exitCode(
		ChildProcess.make("git", [...GIT_SETTINGS, ...args], { cwd }),
	);
	if (exitCode !== 0) return yield* Effect.die(`git ${args.join(" ")} exited with ${exitCode}`);
});

/** The marker tells the tests which checkout a process runs in. */
export const writeMarker = Effect.fnUntraced(function* (checkout: string, marker: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* fs.writeFileString(path.join(checkout, "marker.txt"), marker);
});

export const createRepository = Effect.fnUntraced(function* (directory: string, config: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* fs.makeDirectory(directory, { recursive: true });
	yield* fs.copyFile(yield* path.fromFileUrl(FIXTURE_SERVER), path.join(directory, "server.mjs"));
	yield* fs.writeFileString(path.join(directory, "upstream.yaml"), config);
	yield* writeMarker(directory, path.basename(directory));
	yield* git(directory, ["init", "--quiet", "--initial-branch=main"]);
	yield* git(directory, ["add", "."]);
	yield* git(directory, ["commit", "--quiet", "--message=Initial"]);
	return directory;
});

export const addWorktree = Effect.fnUntraced(function* (repository: string, name: string) {
	const path = yield* Path.Path;
	const directory = path.join(path.dirname(repository), name);
	yield* git(repository, ["worktree", "add", "--quiet", "-b", name, directory]);
	yield* writeMarker(directory, name);
	return directory;
});

/** Two repositories in one namespace. The first one has a linked worktree. */
export const createWorkspace = Effect.fnUntraced(function* (devUrl: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const root = yield* fs.makeTempDirectoryScoped({ prefix: "upstream-workspace-" });

	const shop = yield* createRepository(
		path.join(root, "shop"),
		`{name: shop, namespace: acme, groups: {scope: namespace}, services: {api: {command: "node server.mjs", fallback: "${devUrl}", groups: [checkout]}}}`,
	);
	const shopFeature = yield* addWorktree(shop, "shop-feature");
	const billing = yield* createRepository(
		path.join(root, "billing"),
		[
			"name: billing",
			"namespace: acme",
			"groups:",
			"  scope: namespace",
			"services:",
			"  invoices:",
			"    command: node server.mjs",
			`    fallback: ${devUrl}`,
			"    groups:",
			"      - checkout",
			"",
		].join("\n"),
	);

	return { root, shop, shopFeature, billing };
});
