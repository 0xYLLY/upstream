import { globSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dist = dirname(fileURLToPath(import.meta.resolve("portless")));

/** The published files that the Portless command line needs, unchanged, and its license. */
export const portlessFiles = [
	resolve(dist, "cli.js"),
	// `cli.js` imports its shared code from a file whose name contains a hash.
	...globSync("chunk-*.js", { cwd: dist }).map((file) => resolve(dist, file)),
	resolve(dist, "../package.json"),
	resolve(import.meta.dirname, "third-party/portless/LICENSE"),
];
