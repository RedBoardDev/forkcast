import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/server.ts", "src/cli.ts"],
  format: "esm",
  platform: "node",
  target: "node26",
  outDir: "dist",
  clean: true,
  dts: false,
});
