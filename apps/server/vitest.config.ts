import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.integration.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: ["src/**/*.integration.test.ts"],
          globalSetup: ["src/app/integration-support/global-setup.ts"],
          setupFiles: ["src/app/integration-support/setup.ts"],
          // One shared database: files must not run at the same time.
          fileParallelism: false,
        },
      },
    ],
  },
});
