import { NextRequest } from "next/server";
import { getQuotes } from "@/lib/market/data";
import { handler, jsonOk } from "@/lib/http";
import { symbolParamSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async (req: NextRequest) => {
  const raw = (req.nextUrl.searchParams.get("symbols") ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 60)
    .map((s) => symbolParamSchema.parse(s));
  const quotes = await getQuotes(raw);
  return jsonOk({ quotes, asOf: new Date().toISOString() });
});

export { GET };
