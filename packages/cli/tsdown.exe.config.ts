import { globSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import { defineConfig } from "tsdown";

import { findNodeLicense } from "./build/notices.ts";
import base from "./tsdown.config.ts";

const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
// Older versions ignore `useVfs` and build an executable that cannot find the dashboard.
if (major < 26 || (major === 26 && minor < 9)) {
	throw new Error(`Packaging needs Node.js 26.9 or later, not ${process.versions.node}.`);
}

const dashboard = resolve(import.meta.dirname, "../../apps/dashboard/dist");
const files = globSync("**/*", { cwd: dashboard, withFileTypes: true })
	.filter((entry) => entry.isFile())
	.map((entry) => join(entry.parentPath, entry.name));

export default defineConfig({
	...base,
	copy: [base.copy, { from: findNodeLicense(), to: "dist", rename: "NODE-LICENSE" }],
	exe: {
		fileName: "upstream",
		outDir: "dist",
		seaConfig: {
			// The bundle finds the dashboard through `import.meta.url`, as it does on disk.
			useVfs: true,
			assets: Object.fromEntries(
				files.map((file) => [
					`dashboard/${relative(dashboard, file).replaceAll(sep, "/")}`,
					file,
				]),
			),
		},
	},
});
