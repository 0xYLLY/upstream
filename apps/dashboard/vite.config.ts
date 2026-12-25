import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

import baseTsConfig from "../../tsconfig.base.json" with { type: "json" };

const { customConditions } = baseTsConfig.compilerOptions;

export default defineConfig(({ command }) => ({
	plugins: [react()],
	resolve: {
		conditions:
			command === "serve"
				? [...customConditions, ...defaultClientConditions]
				: [...defaultClientConditions],
	},
}));
