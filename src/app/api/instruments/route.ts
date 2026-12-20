import { NextRequest } from "next/server";
import { getInstruments, marketDataSourceLabel } from "@/lib/market/data";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";

const GET = handler(async (req: NextRequest) => {
  const search = req.nextUrl.searchParams.get("q")?.trim();
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") ?? 100), 200);
  const instruments = await getInstruments(search || undefined, limit);
  return jsonOk({ instruments, source: marketDataSourceLabel(), asOf: new Date().toISOString() });
});

export { GET };
