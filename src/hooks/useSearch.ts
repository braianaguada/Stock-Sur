import { useDeferredValue, useState } from "react";

/** Private search terms live in memory only. Reset them on an identity/company
 * change before a new tenant's query can see the old deferred term. */
export function useSearch(initialValue = "", scope = "") {
  const [state, setState] = useState({ scope, value: initialValue });
  const deferred = useDeferredValue(state);
  if (state.scope !== scope) setState({ scope, value: initialValue });
  const search = state.scope === scope ? state.value : initialValue;
  const deferredSearch = deferred.scope === scope ? deferred.value : initialValue;
  const setSearch = (value: string) => setState({ scope, value });
  return { search, deferredSearch, setSearch, trimmedSearch: deferredSearch.trim() };
}
