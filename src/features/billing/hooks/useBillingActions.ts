import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { billingDirectOperationsEnabled } from "@/lib/features";
import { queryKeys } from "@/lib/query-keys";
import { isValidCuitFormat, normalizeCuit } from "@/lib/cuit";
import { buildDisableBillingSettingsPayload, buildEnableBillingSettingsPayload } from "../lib/settings";
import { callArcaApi } from "../lib/arca-api";
import type { BillingDocumentRow, BillingInvoiceType, BillingSettingsRow } from "../types";

type SupabaseRpcResult = { data: unknown; error: Error | null };
type SupabaseWriteResult = { data: unknown; error: Error | null };
type SupabaseWriteBuilder = PromiseLike<SupabaseWriteResult> & {
  eq: (column: string, value: unknown) => SupabaseWriteBuilder;
  in: (column: string, values: unknown[]) => SupabaseWriteBuilder;
  limit: (count: number) => SupabaseWriteBuilder;
  select: (columns: string) => SupabaseWriteBuilder;
  single: () => Promise<SupabaseWriteResult>;
};
const billingRpc = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<SupabaseRpcResult>;
  from: (table: string) => {
    insert: (values: Record<string, unknown>) => SupabaseWriteBuilder;
    update: (values: Record<string, unknown>) => SupabaseWriteBuilder;
    select: (columns: string) => SupabaseWriteBuilder;
  };
};

type BillingSettingsFormInput = {
  isEnabled: boolean;
  issuerTaxId: string;
  issuerName: string;
  issuerTaxCondition: string;
  notes: string;
};

type BillingPointOfSaleCreateInput = {
  pointOfSale: number;
  description: string;
  isEnabled: boolean;
};

type BillingPointOfSaleUpdateInput = {
  id: string;
  description: string;
  isEnabled: boolean;
};

type UseBillingActionsParams = {
  companyId: string | null;
  businessDate?: string;
};

function assertBillingReleased() {
  if (!billingDirectOperationsEnabled) throw new Error("Facturación ARCA directa no habilitada; el proveedor anterior fue retirado.");
}

function nullableText(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function useBillingActions({ companyId, businessDate }: UseBillingActionsParams) {
  const queryClient = useQueryClient();

  const ensureDevBillingSettings = async (isEnabled = false) => {
    if (!companyId) throw new Error("No hay empresa activa para configurar facturacion.");

    const existingSettings = await billingRpc
      .from("billing_settings")
      .select("id")
      .eq("company_id", companyId)
      .eq("provider", "ARCA_DIRECT")
      .eq("environment", "dev")
      .limit(1);

    if (existingSettings.error) throw existingSettings.error;

    const existingId = ((existingSettings.data as Array<{ id: string }> | null) ?? [])[0]?.id;
    if (existingId) return existingId;

    const { data, error } = await billingRpc
      .from("billing_settings")
      .insert({
        company_id: companyId,
        provider: "ARCA_DIRECT",
        environment: "dev",
        default_currency: "ARS",
        default_concept: "PRODUCTS",
        credentials_status: "NOT_CONFIGURED",
        is_enabled: isEnabled,
      })
      .select("id")
      .single();

    if (error) throw error;
    return (data as { id: string }).id;
  };

  const createBillingDraftMutation = useMutation({
    mutationFn: async ({ cashSaleId, invoiceType }: { cashSaleId: string; invoiceType: BillingInvoiceType }) => {
      assertBillingReleased();
      const { data, error } = await billingRpc.rpc("create_billing_draft_from_cash_sale", {
        p_cash_sale_id: cashSaleId,
        p_invoice_type: invoiceType,
      });

      if (error) throw error;
      return data as BillingDocumentRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.documents(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.activeSourceIds(companyId) });
      if (businessDate) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.cash.sales(companyId, businessDate) });
      }
    },
  });

  const createBillingCreditNoteMutation = useMutation({
    mutationFn: async ({ billingDocumentId, invoiceType }: { billingDocumentId: string; invoiceType?:BillingInvoiceType }) => {
      assertBillingReleased();
      const { data, error } = await billingRpc.rpc(invoiceType==="FACTURA_A"?"create_billing_credit_note_a_from_invoice":"create_billing_credit_note_b_from_invoice", {
        p_billing_document_id: billingDocumentId,
      });

      if (error) throw error;
      return data as BillingDocumentRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.documents(companyId) });
    },
  });

  const enableBillingMutation = useMutation({
    mutationFn: async () => {
      assertBillingReleased();
      if (!companyId) throw new Error("No hay empresa activa para activar facturacion interna.");

      const existingSettings = await billingRpc
        .from("billing_settings")
        .select("id")
        .eq("company_id", companyId)
        .eq("provider", "ARCA_DIRECT")
        .eq("environment", "dev")
        .limit(1);

      if (existingSettings.error) throw existingSettings.error;

      const existingId = ((existingSettings.data as Array<{ id: string }> | null) ?? [])[0]?.id;
      const write = existingId
        ? billingRpc
          .from("billing_settings")
          .update(buildEnableBillingSettingsPayload(companyId))
          .eq("id", existingId)
        : billingRpc
          .from("billing_settings")
          .insert(buildEnableBillingSettingsPayload(companyId));

      const { data, error } = await write
        .select("id")
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.settings(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.diagnostics(companyId) });
    },
  });

  const disableBillingMutation = useMutation({
    mutationFn: async () => {
      if(!companyId) throw new Error("No hay empresa activa para desactivar facturación.");

      const { data, error } = await billingRpc
        .from("billing_settings")
        .update(buildDisableBillingSettingsPayload())
        .eq("company_id", companyId)
        .eq("provider", "ARCA_DIRECT")
        .eq("environment", "dev")
        .select("id")
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.settings(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.diagnostics(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.activeSourceIds(companyId) });
    },
  });

  const saveBillingSettingsMutation = useMutation({
    mutationFn: async (input: BillingSettingsFormInput) => {
      assertBillingReleased();
      if (!companyId) throw new Error("No hay empresa activa para guardar configuracion fiscal.");
      if (!isValidCuitFormat(input.issuerTaxId)) {
        throw new Error("El CUIT emisor debe tener 11 dígitos.");
      }

      const settingsId = await ensureDevBillingSettings(input.isEnabled);
      const { data, error } = await billingRpc
        .from("billing_settings")
        .update({
          is_enabled: input.isEnabled,
          issuer_tax_id: normalizeCuit(input.issuerTaxId),
          issuer_name: nullableText(input.issuerName),
          issuer_tax_condition: nullableText(input.issuerTaxCondition)?.trim().toUpperCase().replace(/\s+/g,"_"),
          notes: nullableText(input.notes),
        })
        .eq("id", settingsId)
        .select("id, company_id, provider, environment, is_enabled, default_currency, default_concept, credentials_status, issuer_tax_id, issuer_name, issuer_tax_condition, notes")
        .single();

      if (error) throw error;
      return data as BillingSettingsRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.settings(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.diagnostics(companyId) });
    },
  });

  const createBillingPointOfSaleMutation = useMutation({
    mutationFn: async (input: BillingPointOfSaleCreateInput) => {
      assertBillingReleased();
      if (!companyId) throw new Error("No hay empresa activa para crear punto de venta.");
      if (!Number.isInteger(input.pointOfSale) || input.pointOfSale <= 0) {
        throw new Error("El punto de venta debe ser un numero entero mayor a 0.");
      }

      const settingsId = await ensureDevBillingSettings(false);
      const { data, error } = await billingRpc
        .from("billing_points_of_sale")
        .insert({
          company_id: companyId,
          billing_settings_id: settingsId,
          point_of_sale: input.pointOfSale,
          description: nullableText(input.description),
          is_enabled: input.isEnabled,
        })
        .select("id")
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.settings(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.diagnostics(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.pointsOfSale(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.diagnostics(companyId) });
    },
  });

  const updateBillingPointOfSaleMutation = useMutation({
    mutationFn: async (input: BillingPointOfSaleUpdateInput) => {
      assertBillingReleased();
      const { data, error } = await billingRpc
        .from("billing_points_of_sale")
        .update({
          description: nullableText(input.description),
          is_enabled: input.isEnabled,
        })
        .eq("id", input.id)
        .select("id")
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.pointsOfSale(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.diagnostics(companyId) });
    },
  });

  const assignBillingDocumentPointOfSaleMutation = useMutation({
    mutationFn: async ({ billingDocumentId, pointOfSale }: { billingDocumentId: string; pointOfSale: number }) => {
      assertBillingReleased();
      if (!Number.isInteger(pointOfSale) || pointOfSale <= 0) {
        throw new Error("Selecciona un punto de venta fiscal valido.");
      }

      const {data,error}=await billingRpc.rpc("arca_homo_set_point_of_sale",{p_document:billingDocumentId,p_point:pointOfSale});
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.documents(companyId) });
    },
  });

  const authorizeBillingDocumentMutation = useMutation({
    mutationFn: async ({ billingDocumentId }: { billingDocumentId: string }) => {
      assertBillingReleased();
      if(!companyId)throw new Error("Sin empresa activa.");
      return await callArcaApi<{document:BillingDocumentRow}>({action:"authorize",companyId,billingDocumentId});
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.documents(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.settings(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.diagnostics(companyId) });
    },
  });

  const preflightBillingMutation = useMutation({
    mutationFn: async () => {
      assertBillingReleased();
      if(!companyId)throw new Error("Sin empresa activa.");
      return callArcaApi<{ok:boolean;checkedPoints:number}>({action:"preflight",companyId});
    },
    onSettled:()=>{void queryClient.invalidateQueries({queryKey:queryKeys.billing.diagnostics(companyId)});},
  });

  const resetStaleAuthorizationMutation = useMutation({
    mutationFn: async ({ billingDocumentId }: { billingDocumentId: string }) => {
      assertBillingReleased();
      if(!companyId)throw new Error("Sin empresa activa.");
      return (await callArcaApi<{document:BillingDocumentRow}>({action:"reconcile",companyId,billingDocumentId})).document;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billing.documents(companyId) });
    },
  });

  const retryReservedBillingMutation=useMutation({
    mutationFn:async({billingDocumentId}:{billingDocumentId:string})=>{
      assertBillingReleased();
      if(!companyId)throw new Error("Sin empresa activa.");
      return (await callArcaApi<{document:BillingDocumentRow}>({action:"retry_reserved",companyId,billingDocumentId})).document;
    },
    onSettled:()=>{void queryClient.invalidateQueries({queryKey:queryKeys.billing.documents(companyId)});}
  });

  return {
    createBillingDraftMutation,
    createBillingCreditNoteMutation,
    enableBillingMutation,
    disableBillingMutation,
    saveBillingSettingsMutation,
    createBillingPointOfSaleMutation,
    updateBillingPointOfSaleMutation,
    assignBillingDocumentPointOfSaleMutation,
    authorizeBillingDocumentMutation,
    resetStaleAuthorizationMutation,
    preflightBillingMutation,
    retryReservedBillingMutation,
  };
}
