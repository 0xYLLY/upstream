import { defineConfig } from "vitest/config";

import baseTsConfig from "./tsconfig.base.json" with { type: "json" };

const conditions = baseTsConfig.compilerOptions.customConditions;

export default defineConfig({
	resolve: { conditions },
	ssr: { resolve: { conditions } },
	test: {
		include: ["test/**/*.test.{ts,tsx}"],
		maxWorkers: 1,
	},
});
