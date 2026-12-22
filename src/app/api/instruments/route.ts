import { NextRequest } from "next/server";
import { getInstruments, marketDataSourceLabel } from "@/lib/market/data";
import { instrumentsQuerySchema } from "@/lib/validation";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";

const GET = handler(async (req: NextRequest) => {
  const query = instrumentsQuerySchema.parse({
    q: req.nextUrl.searchParams.get("q") ?? undefined,
    limit: req.nextUrl.searchParams.get("limit") ?? undefined,
  });
  const instruments = await getInstruments(query.q || undefined, Math.min(query.limit, 200));
  return jsonOk({ instruments, source: marketDataSourceLabel(), asOf: new Date().toISOString() });
});

export { GET };
