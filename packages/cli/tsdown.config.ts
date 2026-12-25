import { defineConfig } from "tsdown";

import baseTsConfig from "../../tsconfig.base.json" with { type: "json" };
import { portlessFiles } from "./portless-files.ts";

const {
	compilerOptions: {
		customConditions: [devExports],
	},
} = baseTsConfig;

export default defineConfig({
	entry: "src/main.ts",
	copy: [
		{ from: "../../apps/dashboard/dist", to: "dist", rename: "dashboard" },
		{ from: portlessFiles, to: "dist/portless" },
	],
	// One file starts about five times faster than separate modules.
	deps: { onlyBundle: false },
	exports: {
		devExports,
		exclude: ["main"],
		bin: false,
	},
});
