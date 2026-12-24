import { NextRequest } from "next/server";
import { orm } from "@/lib/prisma";
import { ApiError, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const order = await orm.Order.where({ id }).include("fills").first();
  if (!order || order.userId !== user.id) throw new ApiError(404, "NOT_FOUND", "Order not found");
  return jsonOk({ order });
});

export { GET };
