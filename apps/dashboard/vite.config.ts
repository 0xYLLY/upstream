import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

import baseTsConfig from "../../tsconfig.base.json" with { type: "json" };

const { customConditions } = baseTsConfig.compilerOptions;

const RUNTIME_URL = "http://localhost:4780";

export default defineConfig(({ command }) => ({
	plugins: [react()],
	build: { license: { fileName: "license.json" } },
	server: {
		// The runtime only accepts requests that name its own origin.
		proxy: {
			"/api": { target: RUNTIME_URL, changeOrigin: true, headers: { origin: RUNTIME_URL } },
		},
	},
	resolve: {
		conditions:
			command === "serve"
				? [...customConditions, ...defaultClientConditions]
				: [...defaultClientConditions],
	},
}));
