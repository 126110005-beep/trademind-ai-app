import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Append-only audit trail for the signed-in user. No mutation endpoints. */
const GET = handler(async (req: NextRequest) => {
  const user = await requireUser();
  const category = req.nextUrl.searchParams.get("category");
  const cursor = req.nextUrl.searchParams.get("cursor");
  const logs = await prisma.auditLog.findMany({
    where: { userId: user.id, ...(category ? { category } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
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
