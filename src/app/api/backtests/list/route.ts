import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const user = await requireUser();
  const runs = await prisma.backtestRun.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      label: true,
      strategyId: true,
      paramsJson: true,
      createdAt: true,
      status: true,
      isPublic: true,
      publicSlug: true,
    },
  });
  return jsonOk({
    runs: runs.map((r) => {
      const parsed = JSON.parse(r.paramsJson) as { params: Record<string, number> };
      return { ...r, params: parsed.params ?? {}, paramsJson: undefined };
    }),
  });
});

export { GET };
