import { logger } from "@/lib/log";
import { getEnv } from "@/lib/env";

/**
 * Email delivery.
 *
 * Demo mode (no SMTP_URL): emails are NOT sent. Verification and password
 * reset links are surfaced in the in-app "Demo inbox" (clearly labelled, at
 * /demo-inbox) and logged server-side. Supabase Auth owns current signup,
 * verification, and password recovery email flows.
 *
 * Real mode: set SMTP_URL to any SMTP server (e.g. Resend/SES/SMTP relay).
 * The nodemailer transport is created only when SMTP_URL is present.
 */
export async function sendEmail(to: string, subject: string, html: string): Promise<{ delivered: boolean; channel: string }> {
  const env = getEnv();
  const smtpUrl = env.SMTP_URL;
  if (!smtpUrl) {
    logger.info("email_demo_mode", { to, subject, channel: "demo-inbox" });
    return { delivered: false, channel: "demo-inbox" };
  }
  try {
    const nodemailer = await import("nodemailer");
    const transport = nodemailer.createTransport(smtpUrl);
    await transport.sendMail({
      from: env.MAIL_FROM,
      to,
      subject,
      html,
    });
    logger.info("email_sent", { to, subject, channel: "smtp" });
    return { delivered: true, channel: "smtp" };
  } catch (e) {
    logger.error("email_send_failed", { to, subject, err: String(e) });
    // Fail-soft: the link still exists in the demo inbox.
    return { delivered: false, channel: "demo-inbox-fallback" };
  }
}

export function verificationEmail(name: string, link: string): string {
  return `
  <div style="font-family:Arial,sans-serif;max-width:560px">
    <h2>Welcome to TradeMind AI, ${escapeHtml(name)}</h2>
    <p>Verify your email address to activate your account:</p>
    <p><a href="${link}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Verify email</a></p>
    <p style="color:#666;font-size:13px">This link expires in 24 hours. If you did not sign up, ignore this email.</p>
    <p style="color:#666;font-size:12px">TradeMind AI is a research tool. It does not provide investment advice. Market investments involve risk.</p>
  </div>`;
}

export function resetEmail(name: string, link: string): string {
  return `
  <div style="font-family:Arial,sans-serif;max-width:560px">
    <h2>Password reset — TradeMind AI</h2>
    <p>Hi ${escapeHtml(name)}, use this link to reset your password:</p>
    <p><a href="${link}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Reset password</a></p>
    <p style="color:#666;font-size:13px">This link expires in 1 hour. If you did not request this, ignore this email and your password stays unchanged.</p>
  </div>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)
  );
}
