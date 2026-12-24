import { describe, expect, it } from "vitest";
import { ApiClientError } from "@/lib/client/api";
import { OrderKey, parseOrderQuantity } from "@/lib/client/order-draft";

describe("parseOrderQuantity", () => {
  it.each([
    ["10", 10],
    [" 7 ", 7],
    ["100000", 100000],
    ["", null],
    ["0", null],
    ["-5", null],
    ["2.5", null],
    ["1e3", null],
    ["100001", null],
  ])("%j → %j", (text, expected) => {
    expect(parseOrderQuantity(text)).toBe(expected);
  });
});

describe("OrderKey", () => {
  const order = { symbol: "RELIANCE", quantity: 10 };
  const failure = (status: number) => new ApiClientError(status, { code: "X", message: "x" });

  it("keeps the key when the outcome is unknown, so a retry cannot place a second order", () => {
    const keys = new OrderKey();
    const first = keys.forOrder(order);
    keys.failed(new TypeError("Failed to fetch"));
    expect(keys.forOrder(order)).toBe(first);
    keys.failed(failure(502));
    expect(keys.forOrder(order)).toBe(first);
  });

  it("starts a new key after success, a definite refusal, or a changed order", () => {
    const keys = new OrderKey();
    const first = keys.forOrder(order);
    const changed = keys.forOrder({ ...order, quantity: 11 });
    keys.failed(failure(422));
    const afterRefusal = keys.forOrder({ ...order, quantity: 11 });
    keys.succeeded();
    const afterSuccess = keys.forOrder({ ...order, quantity: 11 });
    expect(new Set([first, changed, afterRefusal, afterSuccess]).size).toBe(4);
  });
});
