import { useQuery } from "@tanstack/react-query";
import { fetchBnaOfficialUsdRate } from "@/features/services/exchangeRateProvider";

export function useSupplierBnaRate(companyId: string | null) {
  return useQuery({
    queryKey: ["supplier-bna-rate", companyId],
    queryFn: fetchBnaOfficialUsdRate,
    enabled: false,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
