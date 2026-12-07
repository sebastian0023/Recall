import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["tests/**/*.test.ts"],
        globalSetup: ["tests/setup/global.ts"],
        setupFiles: ["tests/setup/env.ts", "tests/setup/mocks.ts"],
        fileParallelism: false,
        testTimeout: 15_000,
        hookTimeout: 60_000,
        coverage: {
            provider: "v8",
            include: ["src/**/*.ts"],
            exclude: ["src/generated/**", "src/index.ts", "src/server.ts","src/types/**"],
            reporter: ["text-summary", "text", "html", "json-summary", "lcov"],
            reportsDirectory: "coverage",
        },
    },
});
