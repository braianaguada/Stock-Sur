import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { uxAnalyticsBuildEnabled } from "./gate";
import { type UxEvent, uxRoute } from "./catalog";
import { clickEvent, installMutationScope, UX_FLUSH_MS, UX_MAX_BATCH, viewportClass } from "./collector";
import { readUxState, sendUxBatch } from "./api";
import { UxContext, useUxAnalytics } from "./context";

function UxAnalyticsSession({ companyId, children }: { companyId: string; children: ReactNode }) {
  const location = useLocation();
  const route = uxRoute(location.pathname);
  const stateQuery = useQuery({
    queryKey: ["ux-analytics", "state", companyId],
    queryFn: () => readUxState(companyId),
    retry: false, staleTime: 0, refetchInterval: 30_000, refetchOnWindowFocus: true,
  });
  const state = stateQuery.isError ? null : stateQuery.data ?? null;
  const generation = state?.generation ?? -1;
  const [preference, setPreference] = useState<{ generation: number; value: boolean } | null>(null);
  const choice = preference?.generation === generation ? preference.value : null;
  const authorized = Boolean(state?.enabled && choice === true);
  const queue = useRef<UxEvent[]>([]);
  const inFlight = useRef(false);
  const previousView = useRef<UxEvent | null>(null);
  const live = useRef({ authorized: false, generation: -1 });
  live.current = { authorized, generation };
  const choose = useCallback((value: boolean) => {
    // Withdrawal stops newly queued events immediately; in-flight accepted aggregate cannot be attributed.
    if (!value) { live.current.authorized = false; queue.current.length = 0; }
    setPreference({ generation, value });
  }, [generation]);

  const record = useCallback((event: UxEvent) => {
    if (!live.current.authorized || live.current.generation !== generation) return;
    if (queue.current.length < 80) queue.current.push(event);
  }, [generation]);

  useEffect(() => {
    if (!authorized) {
      queue.current.length = 0;
      previousView.current = null;
      return;
    }
    const buffer = queue.current;
    // Memory-only, bounded, no local storage, no retry on failures.
    const flush = () => {
      if (inFlight.current || !live.current.authorized || live.current.generation !== generation) return;
      const batch = buffer.splice(0, UX_MAX_BATCH);
      if (!batch.length) return;
      inFlight.current = true;
      void sendUxBatch(companyId, generation, batch).catch(() => { /* measurement must not block work */ }).finally(() => {
        inFlight.current = false;
      });
    };
    const timer = window.setInterval(flush, UX_FLUSH_MS);
    return () => {
      window.clearInterval(timer);
      buffer.length = 0;
      previousView.current = null;
    };
  }, [authorized, companyId, generation]);

  useEffect(() => {
    if (!authorized || !route) {
      previousView.current = null;
      return;
    }
    const viewport = viewportClass(window.innerWidth);
    if (previousView.current?.route !== route) {
      const event: UxEvent = { route, control: "page", kind: "view", viewport, cell: -1 };
      record(event);
      previousView.current = event;
    }
    const onClick = (event: MouseEvent) => {
      const sanitized = clickEvent(event.target, route, window.innerWidth, window.innerHeight);
      if (sanitized) record(sanitized);
    };
    document.addEventListener("click", onClick, { capture: true });
    const release = installMutationScope({ route, get viewport() { return viewportClass(window.innerWidth); }, record });
    return () => {
      document.removeEventListener("click", onClick, true);
      release();
    };
  }, [authorized, route, record]);

  return (
    <UxContext.Provider value={{ state, choice, choose, loading: stateQuery.isLoading, error: stateQuery.isError, refresh: stateQuery.refetch }}>
      {children}
    </UxContext.Provider>
  );
}

/** Identity change, impersonation, inactivity or company switch unmounts and drops consent/buffer. */
export function UxAnalyticsProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const companyId = auth.currentCompany?.id;
  if (!uxAnalyticsBuildEnabled || auth.loading || auth.switchingCompany || auth.isImpersonating ||
      auth.currentCompany?.status !== "ACTIVE" || !auth.session || !auth.user?.id || !companyId) {
    return <>{children}</>;
  }
  return <UxAnalyticsSession key={`${companyId}:${auth.user.id}`} companyId={companyId}>{children}</UxAnalyticsSession>;
}

/** Voluntary notice stays visible while company pilot is enabled, including stop-participation. */
export function UxAnalyticsNotice() {
  const { state, choice, choose } = useUxAnalytics();
  if (!state?.enabled) return null;
  return (
    <aside aria-label="Medición opcional de experiencia" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-3 text-sm">
      <div className="min-w-0">
        <strong>{choice === true ? "Medición agregada activa en esta sesión" : choice === false ? "Medición opcional desactivada en esta sesión" : "Piloto opcional para mejorar Stock Sur"}</strong>
        <p className="text-xs text-muted-foreground">Solo módulos, botones seleccionados y resultados de guardado agrupados; sin nombres, montos, textos ni grabaciones. No es control de personal.</p>
      </div>
      {choice !== true && <Button type="button" variant="outline" size="sm" onClick={() => choose(true)}>Participar</Button>}
      {choice !== false && <Button type="button" variant="ghost" size="sm" onClick={() => choose(false)}>{choice === true ? "Dejar de participar" : "No participar"}</Button>}
    </aside>
  );
}
