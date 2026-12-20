import { NextRequest } from "next/server";
import { destroySession, getSessionUser } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await getSessionUser();
  await destroySession();
  if (user) await audit({ userId: user.id, category: "AUTH", action: "AUTH.LOGOUT" });
  return jsonOk({ ok: true });
});

export { POST };
