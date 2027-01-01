import { writeFileSync } from "node:fs";

import { defineConfig } from "tsdown";

import baseTsConfig from "../../tsconfig.base.json" with { type: "json" };
import { renderNotices } from "./build/notices.ts";

const {
	compilerOptions: {
		customConditions: [devExports],
	},
} = baseTsConfig;

export default defineConfig({
	entry: "src/main.ts",
	copy: { from: "../../apps/dashboard/dist", to: "dist", rename: "dashboard" },
	// One file starts about five times faster than separate modules.
	deps: { onlyBundle: false },
	hooks: {
		"build:done": ({ chunks }) => {
			const moduleIds = chunks.flatMap((chunk) =>
				chunk.type === "chunk" ? chunk.moduleIds : [],
			);
			writeFileSync(
				"dist/THIRD-PARTY-NOTICES.md",
				renderNotices(moduleIds, "../../apps/dashboard/dist/license.json"),
			);
		},
	},
	exports: {
		devExports,
		exclude: ["main"],
		bin: false,
	},
});
