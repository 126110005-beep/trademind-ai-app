import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";

/** Owner-only settings payload for alert channels and the TradingView webhook. */
export async function notificationSettingsPayload(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { telegramChatId: true, emailAlertsEnabled: true, webhookToken: true },
  });
  const env = getEnv();
  const appUrl = env.APP_URL.replace(/\/$/, "");
  return {
    telegramChatId: user?.telegramChatId ?? "",
    emailAlertsEnabled: user?.emailAlertsEnabled ?? true,
    webhookToken: user?.webhookToken ?? "",
    webhookUrl: user?.webhookToken ? `${appUrl}/api/webhooks/tradingview?token=${user.webhookToken}` : "",
    telegramConfigured: !!env.TELEGRAM_BOT_TOKEN,
    emailConfigured: !!env.SMTP_URL,
  };
}
