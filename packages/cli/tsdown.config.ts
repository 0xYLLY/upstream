import { defineConfig } from "tsdown";

import baseTsConfig from "../../tsconfig.base.json" with { type: "json" };

const {
	compilerOptions: {
		customConditions: [devExports],
	},
} = baseTsConfig;

export default defineConfig({
	entry: "src/main.ts",
	exports: {
		devExports,
		exclude: ["main"],
		bin: false,
	},
});
