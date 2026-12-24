import { checkEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { getMarketStatus, marketDataSourceText } from "@/lib/market/data";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const metadata = { title: "System status" };
export const dynamic = "force-dynamic";

export default async function StatusPage() {
  const env = checkEnv();
  const dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
  const allOk = env.ok && dbOk;
  const market = getMarketStatus();
  const rows: { name: string; state: "operational" | "degraded" | "info"; detail: string }[] = [
    { name: "Web app", state: "operational", detail: "Next.js server responding" },
    { name: "Database", state: dbOk ? "operational" : "degraded", detail: dbOk ? "Answering queries" : "Not answering queries" },
    { name: "Configuration", state: env.ok ? "operational" : "degraded", detail: env.ok ? "All required env vars valid" : env.errors.join("; ") },
    { name: "Market data", state: "info", detail: `${marketDataSourceText()} — ${marketDataSourceText().startsWith("Simulated") ? "DEMO_SIMULATED" : "real prices"}` },
    { name: "Order pipeline", state: "info", detail: "Paper mode active; live trading disabled by default" },
  ];

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">System status</h1>
        <Badge variant={allOk ? "success" : "warning"}>{allOk ? "All systems operational" : "Degraded"}</Badge>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        Market status: {market.label} · checked {new Date().toLocaleString("en-IN")}
      </p>
      <div className="mt-6 space-y-3">
        {rows.map((r) => (
          <Card key={r.name}>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm">{r.name}</CardTitle>
              <Badge variant={r.state === "operational" ? "success" : r.state === "degraded" ? "warning" : "secondary"}>{r.state}</Badge>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{r.detail}</CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
