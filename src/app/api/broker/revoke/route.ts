import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/broker/revoke — one-click disconnect. Token ciphertext destroyed. */
const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  await prisma.brokerConnection.upsert({
    where: { userId: user.id },
    create: { userId: user.id, status: "REVOKED" },
    update: {
      status: "REVOKED",
      tokenCipher: null,
      tokenIv: null,
      tokenTag: null,
      expiresAt: null,
    },
  });
  await audit({ userId: user.id, category: "BROKER", action: "BROKER.REVOKED" });
  return jsonOk({ ok: true, status: "REVOKED" });
});

export { POST };
