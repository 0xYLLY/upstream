import { expect, it } from "vitest";

import { parseWorktrees } from "../src/features/repositories/worktrees";

const record = (...attributes: string[]) => `${attributes.join("\0")}\0\0`;

it("reads each record of the porcelain output", () => {
	const output = [
		record("worktree /repos/shop", "HEAD abc", "branch refs/heads/main"),
		record("worktree /repos/with space\nand line", "HEAD def", "branch refs/heads/feat/cart"),
		record("worktree /repos/detached", "HEAD abc", "detached", "locked in use"),
		record("worktree /repos/gone", "HEAD abc", "detached", "prunable gitdir is missing"),
		record("worktree /repos/bare.git", "bare"),
	].join("");

	expect(parseWorktrees(output)).toEqual([
		{ path: "/repos/shop", branch: "main", hasFiles: true },
		{ path: "/repos/with space\nand line", branch: "feat/cart", hasFiles: true },
		{ path: "/repos/detached", branch: null, hasFiles: true },
		{ path: "/repos/gone", branch: null, hasFiles: false },
		{ path: "/repos/bare.git", branch: null, hasFiles: false },
	]);
});
