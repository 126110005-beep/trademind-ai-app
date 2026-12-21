import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/log";
import { sendEmail } from "@/lib/mail";

/**
 * Sends an in-app notification and, when configured, the same message by
 * email (SMTP_URL) and Telegram (TELEGRAM_BOT_TOKEN + user's chat ID).
 * External channels are best-effort: a failure never breaks the main flow.
 */
export interface NotifyResult {
  email: "sent" | "skipped" | "failed";
  telegram: "sent" | "skipped" | "failed";
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)
  );
}

function alertEmailHtml(title: string, body: string): string {
  return `
  <div style="font-family:Arial,sans-serif;max-width:560px">
    <h2 style="margin:0 0 8px">${escapeHtml(title)}</h2>
    <p style="color:#333;line-height:1.5">${escapeHtml(body)}</p>
    <p style="color:#888;font-size:12px;margin-top:16px">TradeMind AI · Research tool, not investment advice. Markets involve risk.</p>
  </div>`;
}

export async function notifyUser(userId: string, title: string, body: string): Promise<NotifyResult> {
  const result: NotifyResult = { email: "skipped", telegram: "skipped" };

  try {
    await prisma.notification.create({ data: { userId, title: title.slice(0, 160), body: body.slice(0, 1000) } });
  } catch (e) {
    logger.error("notification_create_failed", { userId, err: String(e) });
  }

  let user: { email: string; emailAlertsEnabled: boolean; telegramChatId: string; deletedAt: Date | null } | null = null;
  try {
    user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, emailAlertsEnabled: true, telegramChatId: true, deletedAt: true },
    });
  } catch (e) {
    logger.error("notification_user_lookup_failed", { userId, err: String(e) });
  }
  if (!user || user.deletedAt) return result;

  const env = getEnv();

  if (user.emailAlertsEnabled && env.SMTP_URL) {
    const sent = await sendEmail(user.email, title, alertEmailHtml(title, body));
    result.email = sent.delivered ? "sent" : "failed";
  }

  if (env.TELEGRAM_BOT_TOKEN && user.telegramChatId) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: user.telegramChatId,
          text: `${title}\n${body}`,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      });
      result.telegram = res.ok ? "sent" : "failed";
      if (!res.ok) logger.error("telegram_send_failed", { status: res.status });
    } catch (e) {
      result.telegram = "failed";
      logger.error("telegram_send_failed", { err: String(e) });
    }
  }

  return result;
}
