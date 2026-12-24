import { defineConfig } from "vitest/config";
import path from "path";

/**
 * Tests that need a real database: `npm run test:db`. They cover races and
 * transactions, which mocks cannot show. DATABASE_URL must point at a local
 * throwaway database with the schema pushed (see README, "Tests").
 */
export default defineConfig({
  test: {
    include: ["tests/db/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    setupFiles: ["tests/db/setup.ts"],
    env: {
      DATA_SOURCE: "demo",
      DEMO_MODE: "false",
      LIVE_TRADING_ENABLED: "true",
      UPSTOX_CLIENT_ID: "test-client",
      UPSTOX_CLIENT_SECRET: "test-secret",
      UPSTOX_REDIRECT_URI: "http://localhost:3000/api/broker/upstox/callback",
      SESSION_SECRET: "vitest-session-secret-0123456789abcdef0123456789",
      TOKEN_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "vitest-anon-key",
    },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
});
