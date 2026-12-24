import { NextRequest } from "next/server";
import { notFound, orm } from "@/lib/prisma";
import { notificationSettingsSchema } from "@/lib/validation";
import { notificationSettingsPayload } from "@/lib/notification-settings";
import { audit } from "@/lib/audit";
import { assertCsrf, handler, jsonOk, parseBody, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GET = handler(async () => {
  const user = await requireUser();
  return jsonOk(await notificationSettingsPayload(user.id));
});

const PUT = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const user = await requireUser();
  const body = await parseBody(req, notificationSettingsSchema);
  await ((await orm.User.where({ id: user.id }).updateFirst({ telegramChatId: body.telegramChatId, emailAlertsEnabled: body.emailAlertsEnabled })) ?? notFound("User"));
  await audit({
    userId: user.id,
    category: "ACCOUNT",
    action: "ACCOUNT.NOTIFICATION_SETTINGS",
    detail: { telegramEnabled: body.telegramChatId.length > 0, emailAlertsEnabled: body.emailAlertsEnabled },
  });
  return jsonOk(await notificationSettingsPayload(user.id));
});

export { GET, PUT };
