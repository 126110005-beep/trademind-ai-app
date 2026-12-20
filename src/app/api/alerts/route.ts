import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { alertCreateSchema } from "@/lib/validation";
import { getInstrument } from "@/lib/market/data";
import { rsi } from "@/lib/engine/indicators";
import { getCandles } from "@/lib/market/data";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const user = await requireUser();
  const alerts = await prisma.alert.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });
  const notifications = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return jsonOk({ alerts, notifications, unread: notifications.filter((n) => !n.read).length });
});

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const body = await parseBody(req, alertCreateSchema);
  const inst = await getInstrument(body.symbol);
  if (!inst) throw new ApiError(400, "UNKNOWN_SYMBOL", `Unknown instrument ${body.symbol}`);
  const alert = await prisma.alert.create({
    data: { userId: user.id, symbol: body.symbol, kind: body.kind, threshold: body.threshold },
  });
  await audit({ userId: user.id, category: "ALERT", action: "ALERT.CREATE", target: alert.id, detail: { kind: body.kind, symbol: body.symbol, threshold: body.threshold } });
  return jsonOk({ alert }, { status: 201 });
});

export { GET, POST };
