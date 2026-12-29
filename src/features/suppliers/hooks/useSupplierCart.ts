import { createContext, useContext, type ReactNode } from "react";
import type { SupplierComparisonOffer } from "../comparison/domain";
import type { CartEntry } from "../cart";

type Cart = {
  companyId: string;
  entries: CartEntry[];
  add: (offer: SupplierComparisonOffer, quantity?: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  open: () => void;
  workspace?:ReactNode;
  busy?:boolean;
};

export const SupplierCartContext = createContext<Cart | null>(null);
export const useSupplierCart = () => useContext(SupplierCartContext);
