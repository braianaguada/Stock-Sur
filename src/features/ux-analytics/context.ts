import { createContext, useContext } from "react";
import type { UxState } from "./api";

type Context = {
  state: UxState | null;
  loading: boolean;
  error: boolean;
  choice: boolean | null;
  choose: (value: boolean) => void;
  refresh: () => Promise<unknown>;
};
const disabled: Context = { state: null, loading: false, error: false, choice: null, choose: () => {}, refresh: async () => {} };
export const UxContext = createContext<Context>(disabled);
export const useUxAnalytics = () => useContext(UxContext);
