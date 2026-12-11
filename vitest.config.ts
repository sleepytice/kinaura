import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    fileParallelism: false,
    testTimeout: 30000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://kinaura:kinaura@localhost:5432/kinaura_test",
      SESSION_SECRET: "test-secret-test-secret-test-secret-123",
      APP_URL: "http://test.local",
      ANTHROPIC_API_KEY: "",
      PMS_MODE: "mock",
      MESSAGING_MODE: "mock",
      EMAIL_MODE: "mock",
    },
  },
});
