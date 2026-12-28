import { defineConfig } from "knip/config";

export default defineConfig(({ production = false }) => ({
  treatConfigHintsAsErrors: true,
  // Tests import helpers directly from the module that uses them.
  ignoreExportsUsedInFile: production,
  workspaces: {
    ".": { entry: [], project: ["*.ts"] },
    "apps/server": {
      project: [
        "src/**/*.ts!",
        "database/**/*.{ts,prisma}!",
        "!src/**/test-support.ts!",
        "!src/app/integration-support/**!",
      ],
      // The generated Prisma client imports this runtime and is outside the Git tree.
      ignoreDependencies: production ? ["@prisma/client"] : [],
    },
    "apps/client": {
      project: ["src/**/*.{ts,tsx,css}!"],
      // Expo loads this plugin from app.config.ts at native build time.
      ignoreDependencies: production ? ["expo-status-bar"] : [],
    },
    "packages/core": {
      project: ["src/**/*.ts!"],
      includeEntryExports: true,
      includeSubpathExports: true,
    },
    "tooling/guards": {
      entry: ["src/cli/*.ts"],
      project: ["src/**/*.ts"],
    },
  },
}));
