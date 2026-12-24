import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { and } from "@prisma/orm-postgres/orm-client";
import { handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Append-only audit trail for the signed-in user. No mutation endpoints. */
const GET = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const category = req.nextUrl.searchParams.get("category");
  const cursor = req.nextUrl.searchParams.get("cursor");
  // Cursor pagination: the next page starts strictly before the cursor row.
  const cursorRow = cursor ? await orm.AuditLog.where({ id: cursor, userId: user.id }).first() : null;
  const logs = await orm.AuditLog.where((m) =>
    and(
      m.userId.eq(user.id),
      ...(category ? [m.category.eq(category)] : []),
      ...(cursorRow ? [m.createdAt.lt(cursorRow.createdAt)] : [])
    )
  )
    .orderBy((m) => m.createdAt.desc())
    .limit(100)
    .all();
  return jsonOk({
    entries: logs.map((l) => ({
      id: l.id,
      category: l.category,
      action: l.action,
      target: l.target,
      detail: parseDetail(l.detailJson),
      createdAt: l.createdAt,
    })),
    nextCursor: logs.length === 100 ? logs[logs.length - 1].id : null,
    note: "Append-only: entries can never be edited or deleted.",
  });
});

function parseDetail(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export { GET };
