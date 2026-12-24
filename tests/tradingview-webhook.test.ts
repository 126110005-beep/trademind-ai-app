import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  userFirst: vi.fn(),
  userUpdateFirst: vi.fn(),
  userWhere: vi.fn(),
  assertCsrf: vi.fn(),
  requireUser: vi.fn(),
  audit: vi.fn(),
  notificationSettingsPayload: vi.fn(),
  getInstrument: vi.fn(),
  getQuotes: vi.fn(),
  placeOrder: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  notFound: (model: string) => {
    throw new Error(`${model} not found`);
  },
  orm: {
    User: {
      where: (...args: unknown[]) => {
        mocks.userWhere(...args);
        return { first: mocks.userFirst, updateFirst: mocks.userUpdateFirst };
      },
    },
  },
}));
vi.mock("@/lib/http", () => ({
  assertCsrf: mocks.assertCsrf,
  handler: (fn: (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>) => fn,
  jsonOk: (data: unknown) => NextResponse.json(data),
  requireUser: mocks.requireUser,
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/notification-settings", () => ({
  notificationSettingsPayload: mocks.notificationSettingsPayload,
}));
vi.mock("@/lib/market/data", () => ({
  getInstrument: mocks.getInstrument,
  getQuotes: mocks.getQuotes,
}));
vi.mock("@/lib/orders/service", () => ({ placeOrder: mocks.placeOrder }));
vi.mock("@/lib/strategies/auto", () => ({
  defaultPaperQuantity: vi.fn(),
  sessionUserFromRow: (user: unknown) => user,
}));

import { POST as tradingViewPost } from "@/app/api/webhooks/tradingview/route";
import { POST as generateTokenPost } from "@/app/api/settings/webhook-token/route";
import { hashToken } from "@/lib/crypto";

const routeContext = { params: Promise.resolve({}) };

describe("TradingView webhook credentials", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("rejects query-string tokens without looking up an account", async () => {
    const request = new NextRequest(
      "http://localhost/api/webhooks/tradingview?token=tmwh_query-secret-token",
      { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }
    );

    const response = await tradingViewPost(request);

    expect(response.status).toBe(401);
    expect(mocks.userWhere).not.toHaveBeenCalled();
  });

  it("looks up JSON-body tokens by their hash", async () => {
    const token = "tmwh_body-secret-token";
    mocks.userFirst.mockResolvedValue({
      id: "user-id",
      deletedAt: null,
      emailVerified: false,
    });
    const request = new NextRequest("http://localhost/api/webhooks/tradingview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });

    const response = await tradingViewPost(request);

    expect(response.status).toBe(403);
    expect(mocks.userWhere).toHaveBeenCalledWith({ webhookToken: hashToken(token) });
  });

  it("returns a generated token once and stores only its hash", async () => {
    const user = { id: "user-id" };
    mocks.userUpdateFirst.mockResolvedValue({ id: user.id });
    const settings = {
      webhookConfigured: true,
      webhookUrl: "http://localhost:3000/api/webhooks/tradingview",
    };
    mocks.requireUser.mockResolvedValue(user);
    mocks.notificationSettingsPayload.mockResolvedValue(settings);

    const response = await generateTokenPost(
      new NextRequest("http://localhost/api/settings/webhook-token", { method: "POST" }),
      routeContext
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.webhookToken).toMatch(/^tmwh_/);
    expect(mocks.userWhere).toHaveBeenCalledWith({ id: user.id });
    expect(mocks.userUpdateFirst).toHaveBeenCalledWith({ webhookToken: hashToken(body.webhookToken) });
    expect(body.webhookUrl).toBe(settings.webhookUrl);
  });
});
