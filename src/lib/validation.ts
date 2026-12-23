import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address");

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(128)
  .regex(/[A-Z]/, "Include at least one uppercase letter")
  .regex(/[a-z]/, "Include at least one lowercase letter")
  .regex(/[0-9]/, "Include at least one digit");

const mustAccept = z.boolean().refine((v) => v === true, {
  message: "You must accept the risk disclosure to continue",
});

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1, "Name is required").max(80),
  acceptRisk: mustAccept,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resendVerificationSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  password: passwordSchema,
});

export const riskAckSchema = z.object({
  version: z.string().min(1),
  acknowledged: z.literal(true),
});

export const watchlistCreateSchema = z.object({
  name: z.string().trim().min(1).max(40),
});

export const reorderSchema = z.object({
  order: z.array(z.string().min(1)).max(100),
});

// NSE/BSE tickers can contain digits, '_', '-', '.' and '&' (for example M&M).
export const symbolParamSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_.&\-]{1,24}$/, "Invalid symbol");

export const watchlistItemAddSchema = z.object({
  symbol: symbolParamSchema,
});

export const candlesQuerySchema = z.object({
  timeframe: z.enum(["1D", "1W", "1M"]).default("1D"),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(10).max(2000).default(750),
});

export const instrumentsQuerySchema = z.object({
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).default(100),
});

// Backtest config: fields are optional at the boundary; defaults are applied
// by parsing with this schema (see backtests route).
export const backtestConfigSchema = z.object({
  initialCapital: z.number().min(10000).max(100_000_000).default(1000000),
  positionSizePct: z.number().min(1).max(100).default(95),
  slippagePct: z.number().min(0).max(2).default(0.1),
  brokerage: z
    .object({
      flatPerOrder: z.number().min(0).max(1000).default(20),
      pctPerOrder: z.number().min(0).max(1).default(0.03),
      useFlatBelowValue: z.number().min(0).default(200000),
    })
    .default({ flatPerOrder: 20, pctPerOrder: 0.03, useFlatBelowValue: 200000 }),
  stt: z
    .object({
      deliveryBuy: z.number().default(0.1),
      deliverySell: z.number().default(0.1),
      intradaySell: z.number().default(0.025),
    })
    .default({ deliveryBuy: 0.1, deliverySell: 0.1, intradaySell: 0.025 }),
  exchangeFeePct: z.number().min(0).max(0.1).default(0.00297),
  sebiFeePerCrore: z.number().default(10),
  gstPct: z.number().default(18),
  stampDutyPct: z.number().default(0.015),
  product: z.enum(["DELIVERY", "INTRADAY"]).default("DELIVERY"),
  benchmark: symbolParamSchema.default("NIFTY50"),
  riskFreePct: z.number().min(0).max(15).default(6),
  trainTestSplitPct: z.number().min(0).max(90).default(70),
  walkForward: z
    .object({ enabled: z.boolean().default(false), windows: z.number().int().min(2).max(10).default(3) })
    .default({ enabled: false, windows: 3 }),
  sensitivity: z
    .object({ enabled: z.boolean().default(true), steps: z.number().int().min(3).max(9).default(5) })
    .default({ enabled: true, steps: 5 }),
});

export const BUILT_IN_STRATEGY_IDS = [
  "sma_crossover",
  "rsi_mean_reversion",
  "donchian_breakout",
  "momentum_rotation",
  "bollinger_reversion",
] as const;

export const operandKindSchema = z.enum([
  "PRICE",
  "SMA",
  "EMA",
  "RSI",
  "MACD",
  "MACD_SIGNAL",
  "BOLL_UPPER",
  "BOLL_LOWER",
  "ATR",
  "HIGH_52W",
  "LOW_52W",
  "VWAP",
  "CONST",
]);

export const operandSchema = z
  .object({
    kind: operandKindSchema,
    period: z.number().int().min(1).max(300).optional(),
    value: z.number().finite().min(-1_000_000).max(1_000_000).optional(),
  })
  .refine((o) => o.kind !== "CONST" || o.value !== undefined, {
    message: "A fixed value is required when the operand is \"Fixed value\"",
  });

export const ruleConditionSchema = z.object({
  left: operandSchema,
  op: z.enum(["CROSSES_ABOVE", "CROSSES_BELOW", "GREATER_THAN", "LESS_THAN"]),
  right: operandSchema,
});

export const customRulesSchema = z.object({
  entry: z.array(ruleConditionSchema).min(1, "Add at least one entry rule").max(3),
  exit: z.array(ruleConditionSchema).max(3).default([]),
  stopLossPct: z.number().min(0).max(50).default(0),
  targetPct: z.number().min(0).max(200).default(0),
  trailingStopPct: z.number().min(0).max(50).default(0),
  maxHoldingDays: z.number().int().min(0).max(500).default(0),
});

export const backtestSchema = z
  .object({
    strategyId: z.enum([...BUILT_IN_STRATEGY_IDS, "custom"]),
    symbol: symbolParamSchema,
    params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
    customRules: customRulesSchema.optional(),
    config: backtestConfigSchema.prefault({}),
    label: z.string().trim().max(80).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.strategyId === "custom" && !d.customRules) {
      ctx.addIssue({
        code: "custom",
        message: "Custom strategies need entry/exit rules",
        path: ["customRules"],
      });
    }
  });

export const savedStrategySchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(80),
    strategyId: z.enum([...BUILT_IN_STRATEGY_IDS, "custom"]),
    symbol: symbolParamSchema,
    params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
    customRules: customRulesSchema.optional(),
    autoPaper: z.boolean().default(false),
  })
  .superRefine((d, ctx) => {
    if (d.strategyId === "custom" && !d.customRules) {
      ctx.addIssue({
        code: "custom",
        message: "Custom strategies need entry/exit rules",
        path: ["customRules"],
      });
    }
  });

export const savedStrategyPatchSchema = z.object({
  autoPaper: z.boolean().optional(),
  name: z.string().trim().min(1).max(80).optional(),
});

export const backtestShareSchema = z.object({
  shared: z.boolean(),
  description: z.string().trim().max(280).optional(),
});

export const notificationSettingsSchema = z.object({
  telegramChatId: z
    .string()
    .trim()
    .max(32)
    .refine((v) => v === "" || /^-?\d{5,20}$/.test(v), "Enter a numeric Telegram chat ID"),
  emailAlertsEnabled: z.boolean(),
});

export const orderSchema = z
  .object({
    symbol: symbolParamSchema,
    side: z.enum(["BUY", "SELL"]),
    quantity: z.number().int().min(1, "Quantity must be at least 1").max(100000),
    orderType: z.enum(["MARKET", "LIMIT"]),
    product: z.enum(["DELIVERY", "INTRADAY"]),
    limitPrice: z.number().positive().max(10_000_000).optional(),
    confirm: mustAccept,
    mode: z.enum(["PAPER", "LIVE"]).default("PAPER"),
  })
  .refine((d) => d.orderType !== "LIMIT" || d.limitPrice !== undefined, {
    message: "Limit orders require a limit price",
    path: ["limitPrice"],
  });

export const cancelOrderSchema = z.object({ orderId: z.string().min(5) });

export const orderStatusFilterSchema = z.enum([
  "PENDING_SUBMIT",
  "SUBMITTED",
  "ACCEPTED",
  "PARTIALLY_FILLED",
  "FILLED",
  "CANCELLED",
  "REJECTED",
  "FAILED",
]);

export const alertCreateSchema = z
  .object({
    symbol: symbolParamSchema,
    kind: z.enum([
      "PRICE_ABOVE",
      "PRICE_BELOW",
      "RSI_ABOVE",
      "RSI_BELOW",
      "SMA200_CROSS_ABOVE",
      "SMA200_CROSS_BELOW",
      "HIGH_52W_BREAKOUT",
    ]),
    threshold: z.number().finite().default(0),
  })
  .refine(
    (d) =>
      !["PRICE_ABOVE", "PRICE_BELOW", "RSI_ABOVE", "RSI_BELOW"].includes(d.kind) ||
      d.threshold !== 0,
    { message: "Enter a non-zero threshold", path: ["threshold"] }
  );

export const riskSettingSchema = z.object({
  maxOrderValue: z.number().min(1000).max(10_000_000),
  maxGrossExposure: z.number().min(10000).max(100_000_000),
  dailyLossLimit: z.number().min(1000).max(10_000_000),
  maxOrdersPerDay: z.number().int().min(1).max(500),
});

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

export const strategyParamsSchema = z.record(
  z.string(),
  z.union([z.number(), z.string(), z.boolean()])
);
