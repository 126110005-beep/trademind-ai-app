import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { savedStrategySchema } from "@/lib/validation";
import { getStrategy } from "@/lib/engine/strategies";
import { serializeSavedStrategy } from "@/lib/strategies/auto";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SAVED = 50;

const GET = handler(async () => {
  const user = await requireUser();
  const rows = await orm.SavedStrategy.where({ userId: user.id }).orderBy((m) => m.createdAt.desc()).limit(100).all();
  return jsonOk({ strategies: rows.map(serializeSavedStrategy) });
});

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const body = await parseBody(req, savedStrategySchema);

  if (body.strategyId !== "custom" && !getStrategy(body.strategyId)) {
    throw new ApiError(400, "UNKNOWN_STRATEGY", `Unknown strategy ${body.strategyId}`);
  }
  const count = await (await orm.SavedStrategy.where({ userId: user.id }).aggregate((a) => ({ n: a.count() }))).n;
  if (count >= MAX_SAVED) {
    throw new ApiError(422, "SAVED_LIMIT", `You can keep up to ${MAX_SAVED} saved strategies. Delete one first.`);
  }

  const saved = await orm.SavedStrategy.create({
      userId: user.id,
      name: body.name,
      strategyId: body.strategyId,
      symbol: body.symbol,
      paramsJson: JSON.stringify({ params: body.params }),
      rulesJson: body.strategyId === "custom" && body.customRules ? JSON.stringify(body.customRules) : "",
      autoPaper: body.autoPaper,
    });
  await audit({
    userId: user.id,
    category: "STRATEGY",
    action: "STRATEGY.SAVE",
    target: saved.id,
    detail: { strategyId: saved.strategyId, symbol: saved.symbol, autoPaper: saved.autoPaper },
  });
  return jsonOk({ strategy: serializeSavedStrategy(saved) }, { status: 201 });
});

export { GET, POST };
