import { getMarketStatus } from "@/lib/market/data";
import { isDemoMode } from "@/lib/env";
import { handler, jsonOk } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  return jsonOk({
    market: getMarketStatus(),
    demoMode: isDemoMode(),
  });
});

export { GET };
