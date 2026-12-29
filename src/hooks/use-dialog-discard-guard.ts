import { useEffect, useRef, useState } from "react";

type GuardOptions = {
  open: boolean;
  snapshot: string;
  ready?: boolean;
  busy?: boolean;
  onClose: () => void;
};

/** Confirm only if the current editor differs from the initial loaded snapshot. */
export function useDialogDiscardGuard({ open, snapshot, ready = true, busy = false, onClose }: GuardOptions) {
  const initial = useRef<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  useEffect(() => {
    if (!open) {
      initial.current = null;
      setConfirmOpen(false);
    } else if (ready && initial.current === null) {
      initial.current = snapshot;
    }
  }, [open, ready, snapshot]);

  const isDirty = initial.current !== null && initial.current !== snapshot;
  useEffect(() => {
    if (!open || !isDirty) return;
    const preventUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", preventUnload);
    return () => window.removeEventListener("beforeunload", preventUnload);
  }, [open, isDirty]);
  return {
    requestClose: () => {
      if (busy) return;
      if (isDirty) setConfirmOpen(true);
      else onClose();
    },
    confirmOpen,
    setConfirmOpen,
    discard: () => {
      setConfirmOpen(false);
      onClose();
    },
  };
}
