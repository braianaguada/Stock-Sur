import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSearch } from "./useSearch";

describe("scoped private search", () => {
  it("trims terms, resets immediately across identity/company scopes, and never restores private search history", () => {
    const { result, rerender } = renderHook(({ scope }) => useSearch("", scope), { initialProps: { scope: "company-a:actor" } });
    act(() => result.current.setSearch("  Cliente QA  "));
    expect(result.current.search).toBe("  Cliente QA  ");
    expect(result.current.trimmedSearch).toBe("Cliente QA");
    rerender({ scope: "company-b:actor" });
    expect(result.current.search).toBe("");
    expect(result.current.trimmedSearch).toBe("");
    act(() => result.current.setSearch("0007-00000566"));
    expect(result.current.trimmedSearch).toBe("0007-00000566");
    rerender({ scope: "company-a:actor" });
    expect(result.current.trimmedSearch).toBe("");
  });
});
