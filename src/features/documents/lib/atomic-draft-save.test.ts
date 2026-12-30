import { describe, expect, it } from "vitest";
import { isDefiniteTransactionError } from "./atomic-draft-save";

describe("definite rollback classification", () => {
  it.each(["22023","23514","42501","P0001","40001","40P01"])("allows a corrected attempt for %s", code => {
    expect(isDefiniteTransactionError({code})).toBe(true);
  });
  it.each(["40003","08006","57P01","PGRST202","503",""])("does not infer rollback from %s", code => {
    expect(isDefiniteTransactionError({code})).toBe(false);
  });
});