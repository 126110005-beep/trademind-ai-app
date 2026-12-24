import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth/session";
import { riskAckSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { ensureUserDefaults } from "@/lib/orders/service";
import { ApiError, assertCsrf, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";

const RISK_VERSION = "2026-12-01";

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  await parseBody(req, riskAckSchema);
  await ((await orm.User.where({ id: user.id }).updateFirst({ riskAcknowledgedAt: new Date(), riskVersion: RISK_VERSION })) ?? notFound("User"));
  await ensureUserDefaults(user.id);
  await audit({ userId: user.id, category: "ACCOUNT", action: "ACCOUNT.RISK_ACKNOWLEDGED", detail: { version: RISK_VERSION } });
  return jsonOk({ ok: true, riskVersion: RISK_VERSION });
});

export { POST };
