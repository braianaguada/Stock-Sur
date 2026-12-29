import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOneOf, isShortCatalogSearch, tablePreferenceScope, useScopedTablePreference } from "./useScopedTablePreference";

const a = tablePreferenceScope("items", "company-a", "user-a");
const b = tablePreferenceScope("items", "company-b", "user-a");
const anotherUser = tablePreferenceScope("items", "company-a", "user-b");

afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });

describe("scoped table preference", () => {
  it("restores catalog search after a remount without copying it to another company or user", () => {
    const first = renderHook(({ scope }) => useScopedTablePreference(scope, "search", "", isShortCatalogSearch), { initialProps: { scope: a } });
    act(() => first.result.current[1]("caño cobre"));
    expect(first.result.current[0]).toBe("caño cobre");
    first.unmount();
    const next = renderHook(({ scope }) => useScopedTablePreference(scope, "search", "", isShortCatalogSearch), { initialProps: { scope: a } });
    expect(next.result.current[0]).toBe("caño cobre");
    next.rerender({ scope: b });
    expect(next.result.current[0]).toBe("");
    next.rerender({ scope: anotherUser });
    expect(next.result.current[0]).toBe("");
    next.rerender({ scope: a });
    expect(next.result.current[0]).toBe("caño cobre");
    next.rerender({ scope: null });
    expect(next.result.current[0]).toBe("");
  });
  it("ignores corrupt data and defaults safely when storage is unavailable", () => {
    sessionStorage.setItem(`${a}:stock`, JSON.stringify("injected"));
    const view = renderHook(() => useScopedTablePreference(a, "stock", "all", isOneOf(["all", "in_stock"] as const)));
    expect(view.result.current[0]).toBe("all");
    view.unmount();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const next = renderHook(() => useScopedTablePreference(a, "search", "", isShortCatalogSearch));
    act(() => next.result.current[1]("test"));
    expect(next.result.current[0]).toBe("test");
  });
});
