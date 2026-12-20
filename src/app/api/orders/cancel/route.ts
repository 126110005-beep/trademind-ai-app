import { NextRequest } from "next/server";
import { cancelOrderSchema } from "@/lib/validation";
import { cancelOrder } from "@/lib/orders/service";
import { assertCsrf, clientIp, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { orderId } = await parseBody(req, cancelOrderSchema);
  const order = await cancelOrder(user, orderId, clientIp(req));
  return jsonOk({ ok: true, status: order.status });
});

export { POST };
