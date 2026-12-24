import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ enabled: z.boolean() });

const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const { enabled } = await parseBody(req, schema);
  await ((await orm.User.where({ id: user.id }).updateFirst({ killSwitch: enabled })) ?? notFound("User"));
  await audit({
    userId: user.id,
    category: "RISK",
    action: enabled ? "RISK.KILL_SWITCH_ON" : "RISK.KILL_SWITCH_OFF",
  });
  return jsonOk({ killSwitch: enabled });
});

export { POST };
