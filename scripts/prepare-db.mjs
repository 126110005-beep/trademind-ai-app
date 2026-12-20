// Build-time helper: Prisma needs a literal datasource provider.
// Local dev uses SQLite; hosted deploys (Vercel) use Postgres (Supabase).
// When DATABASE_URL points at Postgres, switch the provider in schema.prisma
// before `prisma generate` runs. The edit lives only in the build workspace.
import { readFileSync, writeFileSync } from "node:fs";

const schemaPath = "prisma/schema.prisma";
const url = process.env.DATABASE_URL ?? "";
const isPostgres = /^postgres(ql)?:\/\//i.test(url);

const schema = readFileSync(schemaPath, "utf8");
const target = isPostgres ? "postgresql" : "sqlite";
const updated = schema.replace(
  /(datasource\s+db\s*\{[^}]*?provider\s*=\s*)"(sqlite|postgresql)"/,
  `$1"${target}"`
);

if (updated !== schema) {
  writeFileSync(schemaPath, updated);
}
console.log(`Prisma provider: ${target}${updated !== schema ? " (updated schema.prisma)" : ""}`);
