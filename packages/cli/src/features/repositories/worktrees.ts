import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { RepositoryError } from "@upstreamhq/contracts";

export type Worktree = {
	path: string;
	branch: string | null;
	/** Bare and prunable entries have no files to run a service from. */
	hasFiles: boolean;
};

/** Reads `git worktree list --porcelain -z`: NUL ends each attribute, and an empty one ends each record. */
export const parseWorktrees = (output: string): Worktree[] =>
	output.split("\0\0").flatMap((record) => {
		const attributes = new Map(
			record.split("\0").map((attribute) => {
				const space = attribute.indexOf(" ");
				return space === -1
					? [attribute, ""]
					: [attribute.slice(0, space), attribute.slice(space + 1)];
			}),
		);
		const path = attributes.get("worktree");
		if (path === undefined) return [];

		return {
			path,
			branch: attributes.get("branch")?.replace(/^refs\/heads\//, "") ?? null,
			hasFiles: !attributes.has("bare") && !attributes.has("prunable"),
		};
	});

/** Git lists the main worktree first, from any of the repository's worktrees. */
export const listWorktrees = Effect.fnUntraced(
	function* (path: string) {
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const handle = yield* spawner.spawn(
			ChildProcess.make("git", ["-C", path, "worktree", "list", "--porcelain", "-z"], {
				stdin: "ignore",
			}),
		);
		const { stdout, stderr, exitCode } = yield* Effect.all(
			{
				stdout: handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
				stderr: handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
				exitCode: handle.exitCode,
			},
			{ concurrency: "unbounded" },
		);
		if (exitCode !== 0) return yield* new RepositoryError({ message: stderr.trim() });
		return parseWorktrees(stdout);
	},
	Effect.scoped,
	Effect.catchTag("PlatformError", (error) =>
		Effect.fail(new RepositoryError({ message: `Could not run git: ${error.message}` })),
	),
);
