import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDialogDiscardGuard } from "./use-dialog-discard-guard";

describe("dialog discard protection", () => {
  it("allows a clean close", () => {
    const close = vi.fn();
    const { result } = renderHook(() => useDialogDiscardGuard({ open: true, snapshot: "clean", onClose: close }));
    act(() => result.current.requestClose());
    expect(close).toHaveBeenCalledOnce();
    expect(result.current.confirmOpen).toBe(false);
  });
  it("does not close a changed dialog until discard is confirmed", () => {
    const close = vi.fn();
    const { result, rerender } = renderHook(({ snapshot }) => useDialogDiscardGuard({ open: true, snapshot, onClose: close }), { initialProps: { snapshot: "clean" } });
    rerender({ snapshot: "dirty" });
    act(() => result.current.requestClose());
    expect(close).not.toHaveBeenCalled();
    expect(result.current.confirmOpen).toBe(true);
    act(() => result.current.setConfirmOpen(false));
    expect(close).not.toHaveBeenCalled();
    act(() => result.current.requestClose());
    act(() => result.current.discard());
    expect(close).toHaveBeenCalledOnce();
  });
  it("prevents closing during an active save and recognizes delayed hydration", () => {
    const close = vi.fn();
    const { result, rerender } = renderHook(({ busy, ready, snapshot }) => useDialogDiscardGuard({ open: true, snapshot, busy, ready, onClose: close }), { initialProps: { busy: true, ready: false, snapshot: "" } });
    act(() => result.current.requestClose());
    expect(close).not.toHaveBeenCalled();
    rerender({ busy: false, ready: true, snapshot: "server data" });
    act(() => result.current.requestClose());
    expect(close).toHaveBeenCalledOnce();
  });
});
