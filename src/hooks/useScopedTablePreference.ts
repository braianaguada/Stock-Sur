import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

/** Tab-local list preferences. Scope must include both company and user; never store
 * customer names, tax IDs, costs, selected record IDs, or arbitrary document searches. */
export function tablePreferenceScope(module: string, companyId?: string | null, userId?: string | null) {
  return companyId && userId ? `stock-sur:table-v1:${module}:${encodeURIComponent(companyId)}:${encodeURIComponent(userId)}` : null;
}

function readPreference<T>(key: string | null, fallback: T, isValid: (value: unknown) => value is T): T {
  if (!key) return fallback;
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (isValid(parsed)) return parsed;
  } catch { /* Absent/blocked storage is not a list failure. */ }
  return fallback;
}

export function useScopedTablePreference<T>(scope: string | null, field: string, fallback: T, isValid: (value: unknown) => value is T): [T, Dispatch<SetStateAction<T>>] {
  const key = scope ? `${scope}:${field}` : null;
  const validator = useRef(isValid);
  validator.current = isValid;
  const [stored, setStored] = useState(() => ({ key, value: readPreference(key, fallback, isValid) }));
  // Reset immediately on identity switch; no previous tenant's filter is ever
  // returned to the consumer/query or copied into the new tenant's storage.
  const value = stored.key === key ? stored.value : readPreference(key, fallback, isValid);
  if (stored.key !== key) setStored({ key, value });
  useEffect(() => {
    if (!key || stored.key !== key) return;
    try {
      if (validator.current(stored.value)) sessionStorage.setItem(key, JSON.stringify(stored.value));
      else sessionStorage.removeItem(key);
    } catch { /* optional persistence */ }
  }, [key, stored]);
  const setValue: Dispatch<SetStateAction<T>> = (next) => {
    setStored((previous) => ({ key, value: typeof next === "function" ? (next as (value: T) => T)(previous.key === key ? previous.value : value) : next }));
  };
  return [value, setValue];
}

export const isShortCatalogSearch = (value: unknown): value is string => typeof value === "string" && value.length <= 300;
export const isDateFilter = (value: unknown): value is string => typeof value === "string" && (value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value));
export function isOneOf<T extends string | number>(options: readonly T[]) {
  return (value: unknown): value is T => options.some((option) => option === value);
}
