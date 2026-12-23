import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { symbolParamSchema } from "@/lib/validation";
import { getQuotes } from "@/lib/market/data";
import { estimateOrderCharges } from "@/lib/engine/charges";
import { ApiError, assertCsrf, handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const estimateSchema = z
  .object({
    symbol: symbolParamSchema,
    side: z.enum(["BUY", "SELL"]),
    quantity: z.number().int().min(1).max(100000),
    orderType: z.enum(["MARKET", "LIMIT"]),
    product: z.enum(["DELIVERY", "INTRADAY"]),
    limitPrice: z.number().positive().optional(),
  })
  .refine((d) => d.orderType !== "LIMIT" || d.limitPrice !== undefined, {
    message: "Limit orders require a limit price",
    path: ["limitPrice"],
  });

/**
 * Order preview: server-side validation + indicative charges, BEFORE the user
 * confirms. Used by the order ticket for its confirmation step.
 */
const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "BAD_JSON", "Request body must be valid JSON");
  }
  const input = estimateSchema.parse(raw);

  const quotes = await getQuotes([input.symbol]);
  const refPrice = input.orderType === "LIMIT" ? (input.limitPrice ?? 0) : (quotes[0]?.lastPrice ?? 0);
  if (!refPrice) throw new ApiError(400, "UNKNOWN_SYMBOL", `No market data for ${input.symbol}`);

  const value = refPrice * input.quantity;
  const charges = estimateOrderCharges(refPrice, input.quantity, input.side, input.product);
  const account = await prisma.portfolioAccount.findUnique({ where: { userId: user.id } });
  const position = await prisma.position.findUnique({
    where: { userId_symbol_product: { userId: user.id, symbol: input.symbol, product: input.product } },
  });

  return jsonOk({
    refPrice,
    estimatedValue: value,
    charges,
    totalCost: input.side === "BUY" ? value + charges.total : value - charges.total,
    availableCash: account?.cash ?? 0,
    positionQty: position?.quantity ?? 0,
    quote: quotes[0] ?? null,
    warnings: [
      ...(input.side === "SELL" && (position?.quantity ?? 0) < input.quantity
        ? ["You do not hold enough quantity for a full sell — short positions are not supported in paper mode."]
        : []),
      ...(value > (account?.cash ?? 0) && input.side === "BUY"
        ? ["Order value exceeds available cash — it will be blocked by safety controls."]
        : []),
    ],
  });
});

export { POST };
