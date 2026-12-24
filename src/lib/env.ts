import { z } from "zod";

/**
 * Central configuration. Validated lazily at first access with clear errors,
 * and eagerly by /api/health. Secrets never leave the server process.
 */
const secret = (name: string, howTo: string) =>
  z
    .string()
    .min(32, `${name} must be at least 32 chars`)
    // The example values are public, so anyone could sign or decrypt with them.
    .refine((v) => !v.startsWith("change-me"), `${name} is still the example value. Generate one: ${howTo}`);

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  SESSION_SECRET: secret("SESSION_SECRET", "openssl rand -base64 48"),
  TOKEN_ENCRYPTION_KEY: secret("TOKEN_ENCRYPTION_KEY", "openssl rand -hex 32"),
  APP_URL: z.string().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  LIVE_TRADING_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
  DEMO_MODE: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
  // yahoo = real NSE/BSE market data from Yahoo Finance (free, no key)
  DATA_SOURCE: z.enum(["yahoo", "demo", "upstox"]).default("yahoo"),
  MAIL_FROM: z.string().default("TradeMind AI <no-reply@trademind.local>"),
  SMTP_URL: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  UPSTOX_CLIENT_ID: z.string().optional(),
  UPSTOX_CLIENT_SECRET: z.string().optional(),
  UPSTOX_REDIRECT_URI: z.string().optional(),
  CRON_SECRET: z.string().optional(),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cached: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const errors = parsed.error.issues.map(
      (i) => `${i.path.join(".")}: ${i.message}`
    );
    console.error(
      JSON.stringify({
        level: "error",
        msg: "config_validation_failed",
        issues: errors,
      })
    );
    throw new Error(`Invalid configuration:\n${errors.join("\n")}`);
  }
  cached = parsed.data;
  return cached;
}

/** Non-throwing check used by /api/health and the status page. */
export function checkEnv(): { ok: boolean; errors: string[] } {
  try {
    getEnv();
    return { ok: true, errors: [] };
  } catch (e) {
    return { ok: false, errors: (e as Error).message.split("\n").slice(1) };
  }
}

export const isLiveTradingEnabled = () => getEnv().LIVE_TRADING_ENABLED;
export const isDemoMode = () => getEnv().DEMO_MODE;
