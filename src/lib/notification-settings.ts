import { orm } from "@/lib/prisma";
import { getEnv } from "@/lib/env";

/** Owner-only settings payload for alert channels and the TradingView webhook. */
export async function notificationSettingsPayload(userId: string) {
  const user = await orm.User.where({ id: userId }).select("telegramChatId", "emailAlertsEnabled", "webhookToken").first();
  const env = getEnv();
  const appUrl = env.APP_URL.replace(/\/$/, "");
  return {
    telegramChatId: user?.telegramChatId ?? "",
    emailAlertsEnabled: user?.emailAlertsEnabled ?? true,
    webhookConfigured: Boolean(user?.webhookToken),
    webhookUrl: `${appUrl}/api/webhooks/tradingview`,
    telegramConfigured: !!env.TELEGRAM_BOT_TOKEN,
    emailConfigured: !!env.SMTP_URL,
  };
}
