import { orm } from "@/lib/prisma";
import { handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const user = await requireUser();
  const runs = await orm.BacktestRun.where({ userId: user.id }).orderBy((m) => m.createdAt.desc()).limit(50).select("id", "label", "strategyId", "paramsJson", "createdAt", "status", "isPublic", "publicSlug").all();
  return jsonOk({
    runs: runs.map((r) => {
      let params: Record<string, number> = {};
      try {
        const parsed = JSON.parse(r.paramsJson) as { params?: Record<string, number> };
        params = parsed.params ?? {};
      } catch {
        params = {};
      }
      return { ...r, params, paramsJson: undefined };
    }),
  });
});

export { GET };
