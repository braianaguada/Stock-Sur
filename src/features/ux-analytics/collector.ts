import { matchesControl, UX_CONTROLS, UX_GRID_SIZE, type UxEvent, type UxRoute, type UxViewport, validUxFlow } from "./catalog";

export const UX_MAX_BATCH = 20;
export const UX_FLUSH_MS = 10_000;

export function viewportClass(width: number): UxViewport {
  return width < 1024 ? "compact" : "wide";
}

/** Use the tagged button's center, not the pointer position, and keep only the bucket. */
export function coarseCell(rect: Pick<DOMRect, "left" | "top" | "width" | "height">, width: number, height: number) {
  if (!(width > 0 && height > 0 && rect.width > 0 && rect.height > 0)) return null;
  const x = (rect.left + rect.width / 2) / width;
  const y = (rect.top + rect.height / 2) / height;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x >= 1 || y < 0 || y >= 1) return null;
  return Math.floor(y * UX_GRID_SIZE) * UX_GRID_SIZE + Math.floor(x * UX_GRID_SIZE);
}
export function clickEvent(target: EventTarget | null, route: UxRoute, width: number, height: number): UxEvent | null {
  if (!(target instanceof Element)) return null;
  const element = target.closest("button[data-ux-control],a[data-ux-control]");
  // No values, text, selectors, hrefs, DOM snapshot or click coordinates leave this routine.
  if (!element || element.matches(":disabled,[aria-disabled='true']")) return null;
  const control = element.getAttribute("data-ux-control");
  if (!control || !matchesControl(route, control)) return null;
  const cell = coarseCell(element.getBoundingClientRect(), width, height);
  return cell === null ? null : { route, control, kind: "click", viewport: viewportClass(width), cell };
}

type Scope = { route: UxRoute; viewport: UxViewport; record: (event: UxEvent) => void };
let activeScope: Scope | null = null;
/** Module singleton for QueryClient's mutation cache. No session IDs, payloads, error objects, or auth IDs. */
export function installMutationScope(scope: Scope) {
  activeScope = scope;
  return () => { if (activeScope === scope) activeScope = null; };
}
const pending = new WeakMap<object, { scope: Scope; event: UxEvent }>();
export function beginUxMutation(mutation: object, flow: unknown) {
  const scope = activeScope;
  if (!scope || !validUxFlow(flow) || UX_CONTROLS[flow][0] !== scope.route) return;
  const event: UxEvent = { route: scope.route, control: flow, kind: "start", viewport: scope.viewport, cell: -1 };
  pending.set(mutation, { scope, event });
  scope.record(event);
}
export function finishUxMutation(mutation: object, success: boolean) {
  const tracked = pending.get(mutation);
  pending.delete(mutation);
  // Drop outcomes if routing or consent changed; an unknown outcome is not a recorded failure.
  if (tracked && activeScope === tracked.scope) {
    tracked.scope.record({ ...tracked.event, kind: success ? "success" : "error" });
  }
}
