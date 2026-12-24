import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { riskSettingSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const user = await requireUser();
  const settings = await orm.RiskSetting.upsert({ create: { userId: user.id, maxOrderValue: 100000, maxGrossExposure: 500000, dailyLossLimit: 50000, maxOrdersPerDay: 50 }, update: {}, conflictOn: ["userId"] });
  return jsonOk({ settings, killSwitch: user.killSwitch });
});

const PUT = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const body = await parseBody(req, riskSettingSchema);
  const settings = await orm.RiskSetting.upsert({ create: { userId: user.id, ...body }, update: body, conflictOn: ["userId"] });
  await audit({ userId: user.id, category: "RISK", action: "RISK.LIMITS_UPDATED", detail: body });
  return jsonOk({ settings });
});

export { GET, PUT };
