import { NextRequest } from "next/server";
import { notifyUser } from "@/lib/notify";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const result = await notifyUser(
    user.id,
    "TradeMind AI test alert",
    `Hi ${user.name || "there"}, this is a test notification. Price, indicator and auto-paper messages will arrive here.`
  );
  await audit({ userId: user.id, category: "ALERT", action: "ALERT.TEST", detail: { ...result } });
  return jsonOk({ ok: true, ...result });
});

export { POST };
