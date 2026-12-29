import { useEffect, useRef } from "react";

type Risk = "dirty" | "busy";
const active = new Map<symbol, Risk>();

/** Only reports active workspace changes; never stores field values. */
export function getNavigationRisk(): Risk | null {
  const risks = [...active.values()];
  return risks.includes("busy") ? "busy" : risks.includes("dirty") ? "dirty" : null;
}

/** Register mounted work for app-shell navigation and cleanup on unmount. */
export function useNavigationRisk({ dirty, busy = false, protectReload = false }: {
  dirty: boolean;
  busy?: boolean;
  protectReload?: boolean;
}) {
  const token = useRef(Symbol("workspace-draft"));
  useEffect(() => {
    const id = token.current;
    if (dirty || busy) active.set(id, busy ? "busy" : "dirty");
    return () => { active.delete(id); };
  }, [dirty, busy]);
  useEffect(() => {
    if (!protectReload || (!dirty && !busy)) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy, protectReload]);
}
