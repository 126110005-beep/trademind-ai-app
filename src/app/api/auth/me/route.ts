import { handler, jsonOk, requireUser } from "@/lib/http";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const GET = handler(async () => {
  const user = await requireUser({ requireVerified: false });
  const full = await prisma.user.findUnique({ where: { id: user.id } });
  return jsonOk({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
      riskAcknowledged: !!full?.riskAcknowledgedAt,
      killSwitch: user.killSwitch,
      createdAt: full?.createdAt,
    },
  });
});

export { GET };
