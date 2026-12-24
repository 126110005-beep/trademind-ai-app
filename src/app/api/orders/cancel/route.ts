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
  // A live order stays open until the broker confirms the cancel, and it may
  // have filled first, so `ok` alone must not claim "cancelled".
  return jsonOk({ ok: order.status === "CANCELLED", status: order.status, filledQty: order.filledQty, message: order.brokerMessage });
});

export { POST };
