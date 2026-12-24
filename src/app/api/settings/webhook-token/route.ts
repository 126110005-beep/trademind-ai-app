import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { hashToken, randomToken } from "@/lib/crypto";
import { notificationSettingsPayload } from "@/lib/notification-settings";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Generates (or rotates) the user's TradingView webhook token. */
const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const token = `tmwh_${randomToken(24)}`;
  await ((await orm.User.where({ id: user.id }).updateFirst({ webhookToken: hashToken(token) })) ?? notFound("User"));
  await audit({ userId: user.id, category: "ACCOUNT", action: "ACCOUNT.WEBHOOK_TOKEN_ROTATED" });
  return jsonOk({ ...await notificationSettingsPayload(user.id), webhookToken: token });
});

export { POST };
