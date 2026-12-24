import { db } from "@/prisma/db";

/** Model accessors for the public schema, e.g. `orm.User.where({ id }).first()`. */
export const orm = db.orm.public;

export { db };

/** True for a unique-constraint violation from the database (SQLSTATE 23505). */
export function isUniqueViolation(e: unknown): boolean {
  const x = e as { code?: unknown; sqlState?: unknown; cause?: { code?: unknown }; message?: unknown } | null;
  return (
    x?.code === "23505" ||
    x?.sqlState === "23505" ||
    x?.cause?.code === "23505" ||
    /duplicate key value violates unique constraint/.test(String(x?.message ?? ""))
  );
}

/**
 * Prisma's update/delete threw when no row matched. The orm lane returns null
 * instead, so callers that relied on the throw use `?? notFound("Model")`.
 */
export function notFound(model: string): never {
  throw new Error(`${model} row not found`);
}

/** The public-schema accessor type, for helpers that take a transaction's accessor. */
export type Orm = typeof orm;

/** Runs a trivial query. Throws when the database is unreachable. */
export async function pingDatabase(): Promise<void> {
  await orm.User.where({ id: "" }).first();
}
