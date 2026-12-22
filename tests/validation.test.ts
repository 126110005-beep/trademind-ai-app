import { describe, expect, it } from "vitest";
import { orderStatusFilterSchema } from "@/lib/validation";

describe("order status query validation", () => {
  it("accepts known order statuses", () => {
    expect(orderStatusFilterSchema.parse("FILLED")).toBe("FILLED");
  });

  it("rejects unknown order statuses", () => {
    expect(orderStatusFilterSchema.safeParse("NOT_A_STATUS").success).toBe(false);
  });
});
