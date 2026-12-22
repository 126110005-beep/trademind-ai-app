export type PositionSizeResult =
  | {
      ok: true;
      quantity: number;
      riskBudget: number;
      riskAtStop: number;
      notional: number;
      capitalLimited: boolean;
    }
  | { ok: false; error: string };

export function calculatePositionSize(
  accountSize: number,
  riskPct: number,
  entryPrice: number,
  stopPrice: number
): PositionSizeResult {
  if (![accountSize, riskPct, entryPrice, stopPrice].every(Number.isFinite)) {
    return { ok: false, error: "Enter valid numbers for every field." };
  }
  if (accountSize <= 0 || entryPrice <= 0 || stopPrice <= 0) {
    return { ok: false, error: "Account size and prices must be greater than zero." };
  }
  if (riskPct <= 0 || riskPct > 100) {
    return { ok: false, error: "Risk per trade must be greater than 0% and no more than 100%." };
  }
  if (stopPrice >= entryPrice) {
    return { ok: false, error: "For this long-only calculator, the stop price must be below the entry price." };
  }

  const riskBudget = (accountSize * riskPct) / 100;
  const riskPerShare = entryPrice - stopPrice;
  const riskLimitedQuantity = Math.floor(riskBudget / riskPerShare);
  const capitalLimitedQuantity = Math.floor(accountSize / entryPrice);
  const quantity = Math.min(riskLimitedQuantity, capitalLimitedQuantity);

  if (quantity < 1) {
    return { ok: false, error: "The risk budget is smaller than the stop-loss exposure of one share." };
  }

  return {
    ok: true,
    quantity,
    riskBudget,
    riskAtStop: quantity * riskPerShare,
    notional: quantity * entryPrice,
    capitalLimited: capitalLimitedQuantity < riskLimitedQuantity,
  };
}
