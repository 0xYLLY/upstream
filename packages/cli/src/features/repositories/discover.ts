import { Effect, FileSystem, Path } from "effect";
import { Fnv1a } from "effect/encoding";

import { RepositoryError } from "@upstreamhq/contracts";
import type { Checkout } from "@upstreamhq/contracts";
import { CONFIG_FILE, parseConfig } from "./config";
import type { UpstreamConfig } from "./config";
import { listWorktrees } from "./worktrees";

export type DiscoveredCheckout = Checkout & { config: UpstreamConfig | null };

export type DiscoveredRepository = {
	id: string;
	path: string;
	checkouts: DiscoveredCheckout[];
};

/** Derived from the input alone, so ids and hostnames survive a restart of the runtime. */
export const stableHash = (input: string) =>
	Fnv1a.hash64(input).toString(16).padStart(16, "0").slice(-10);

const readConfig = Effect.fnUntraced(function* (checkoutPath: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = path.join(checkoutPath, CONFIG_FILE);

	return yield* fs.readFileString(file).pipe(
		Effect.flatMap(parseConfig),
		Effect.map((config) => ({ config, problem: null })),
		Effect.catch((error) =>
			Effect.succeed({
				config: null,
				problem:
					error._tag === "PlatformError" && error.reason._tag === "NotFound"
						? `${CONFIG_FILE} not found`
						: `${CONFIG_FILE}: ${error.message}`,
			}),
		),
	);
});

export const discoverRepository = Effect.fnUntraced(function* (directory: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const canonicalPath = (value: string) =>
		fs.realPath(value).pipe(Effect.orElseSucceed(() => path.resolve(value)));

	const [main, ...linked] = yield* listWorktrees(directory);
	if (main === undefined)
		return yield* new RepositoryError({ message: `Git listed no worktrees for ${directory}` });

	const root = yield* canonicalPath(main.path);
	const checkouts = yield* Effect.forEach(
		[main, ...linked].filter((worktree) => worktree.hasFiles),
		Effect.fnUntraced(function* (worktree) {
			const checkoutPath = yield* canonicalPath(worktree.path);
			return {
				id: stableHash(checkoutPath),
				name: path.basename(checkoutPath),
				path: checkoutPath,
				branch: worktree.branch,
				isMain: worktree === main,
				...(yield* readConfig(checkoutPath)),
			} satisfies DiscoveredCheckout;
		}),
	);

	return { id: stableHash(root), path: root, checkouts } satisfies DiscoveredRepository;
});
