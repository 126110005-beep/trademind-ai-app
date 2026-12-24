import { orm } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { handler, jsonOk, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/settings/export — full personal-data export (JSON download):
 * profile, watchlists, backtests, orders, fills, positions, alerts, audit trail.
 */
const GET = handler(async () => {
  const user = await requireUser();
  const [profile, watchlists, backtests, orders, fills, positions, alerts, auditLogs] =
    await Promise.all([
      orm.User.where({ id: user.id }).select("id", "email", "name", "createdAt", "riskAcknowledgedAt", "riskVersion").first(),
      orm.Watchlist.where({ userId: user.id }).include("items").all(),
      orm.BacktestRun.where({ userId: user.id }).select("id", "label", "strategyId", "paramsJson", "createdAt").all(),
      orm.Order.where({ userId: user.id }).all(),
      orm.Fill.where({ userId: user.id }).all(),
      orm.Position.where({ userId: user.id }).all(),
      orm.Alert.where({ userId: user.id }).all(),
      orm.AuditLog.where({ userId: user.id }).orderBy((m) => m.createdAt.desc()).limit(1000).all(),
    ]);
  await audit({ userId: user.id, category: "ACCOUNT", action: "ACCOUNT.DATA_EXPORTED" });
  return jsonOk(
    {
      exportedAt: new Date().toISOString(),
      note: "Contains all data associated with your account. Password and broker tokens are NOT included.",
      profile,
      watchlists,
      backtests,
      orders,
      fills,
      positions,
      alerts,
      auditTrail: auditLogs,
    },
    {
      headers: {
        "Content-Disposition": `attachment; filename="trademind-export-${user.id}.json"`,
      },
    }
  );
});

export { GET };
