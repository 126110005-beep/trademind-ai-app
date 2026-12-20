import { prisma } from "@/lib/prisma";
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
      prisma.user.findUnique({ where: { id: user.id }, select: { id: true, email: true, name: true, createdAt: true, riskAcknowledgedAt: true, riskVersion: true } }),
      prisma.watchlist.findMany({ where: { userId: user.id }, include: { items: true } }),
      prisma.backtestRun.findMany({ where: { userId: user.id }, select: { id: true, label: true, strategyId: true, paramsJson: true, createdAt: true } }),
      prisma.order.findMany({ where: { userId: user.id } }),
      prisma.fill.findMany({ where: { userId: user.id } }),
      prisma.position.findMany({ where: { userId: user.id } }),
      prisma.alert.findMany({ where: { userId: user.id } }),
      prisma.auditLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 1000 }),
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
