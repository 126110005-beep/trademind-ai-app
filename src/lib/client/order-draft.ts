import { ApiClientError, newIdempotencyKey } from "@/lib/client/api";

export const MAX_ORDER_QUANTITY = 100000;

/** The quantity as typed, or null when it is not a usable whole number.
 *  Never corrected silently: a blank field must not become an order for 1. */
export function parseOrderQuantity(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= 1 && n <= MAX_ORDER_QUANTITY ? n : null;
}

/**
 * Keeps one idempotency key per order the user means to place. Clicking again
 * after a timeout sends the same key, so the server returns the first order
 * instead of placing a second one. Changing the order starts a new key.
 */
export class OrderKey {
  private current: { order: string; key: string } | null = null;

  forOrder(order: unknown): string {
    const text = JSON.stringify(order);
    if (this.current?.order !== text) this.current = { order: text, key: newIdempotencyKey() };
    return this.current.key;
  }

  succeeded(): void {
    this.current = null;
  }

  /** A 4xx is a final answer, so trying again means a new order. After a
   *  network error or a 5xx the order may exist: keep the key. */
  failed(error: unknown): void {
    if (error instanceof ApiClientError && error.status < 500) this.current = null;
  }
}
