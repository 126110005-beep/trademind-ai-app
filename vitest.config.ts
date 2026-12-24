import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // These need a database: npm run test:db
    exclude: ["tests/db/**"],
    environment: "node",
    // Dummy env so importing @/lib/market/data (database client creation)
    // succeeds; tests never query the database.
    env: {
      DATABASE_URL: "postgresql://postgres@127.0.0.1:5432/vitest_unused",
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
