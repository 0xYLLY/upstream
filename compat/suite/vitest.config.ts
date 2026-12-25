import { defineConfig, mergeConfig } from "vitest/config";

import shared from "../../vitest.shared.ts";

// Each test starts the executable, which can be slow on a cold machine.
export default mergeConfig(shared, defineConfig({ test: { testTimeout: 30_000 } }));
