import type { OrderStatus } from "@prisma/client";

/**
 * Durable order state machine. Every transition must go through
 * `assertTransition`, which throws on illegal moves and is paired with an
 * audit entry at each call site. Terminal states are immutable.
 */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  // PENDING_SUBMIT → CANCELLED: the API accepts cancels for this state and the
  // order has not reached a broker yet, so cancelling is always safe.
  PENDING_SUBMIT: ["SUBMITTED", "CANCELLED", "REJECTED", "FAILED"],
  // SUBMITTED → FILLED is legal: market orders can be accepted and filled in
  // one broker round-trip. SUBMITTED → CANCELLED covers instant cancels.
  SUBMITTED: ["ACCEPTED", "FILLED", "PARTIALLY_FILLED", "REJECTED", "FAILED", "CANCELLED"],
  ACCEPTED: ["PARTIALLY_FILLED", "FILLED", "CANCELLED", "REJECTED", "FAILED"],
  // PARTIALLY_FILLED → PARTIALLY_FILLED: another slice of the same order filled.
  PARTIALLY_FILLED: ["PARTIALLY_FILLED", "FILLED", "CANCELLED", "REJECTED", "FAILED"],
  FILLED: [],
  CANCELLED: [],
  REJECTED: [],
  FAILED: [],
};

export const TERMINAL_STATES: OrderStatus[] = ["FILLED", "CANCELLED", "REJECTED", "FAILED"];

export class IllegalTransitionError extends Error {
  constructor(from: OrderStatus, to: OrderStatus) {
    super(`Illegal order transition ${from} → ${to}`);
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!TRANSITIONS[from].includes(to)) {
    throw new IllegalTransitionError(from, to);
  }
}

/** Every state from which `to` can legally be reached. Used as the WHERE clause
 *  of status-conditional updates, so a transition that lost a race is a no-op
 *  instead of overwriting the winner. */
export function sourcesFor(to: OrderStatus): OrderStatus[] {
  return (Object.keys(TRANSITIONS) as OrderStatus[]).filter((from) => TRANSITIONS[from].includes(to));
}

export function isTerminal(status: OrderStatus): boolean {
  return TERMINAL_STATES.includes(status);
}

export function canCancel(status: OrderStatus): boolean {
  return ["PENDING_SUBMIT", "SUBMITTED", "ACCEPTED", "PARTIALLY_FILLED"].includes(status);
}

export function statusLabel(status: OrderStatus): string {
  return {
    PENDING_SUBMIT: "Pending submit",
    SUBMITTED: "Submitted",
    ACCEPTED: "Open / accepted",
    PARTIALLY_FILLED: "Partially filled",
    FILLED: "Filled",
    CANCELLED: "Cancelled",
    REJECTED: "Rejected",
    FAILED: "Failed",
  }[status];
}
