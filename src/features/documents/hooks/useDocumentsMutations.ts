import { normalizeSaleUnit } from '@/lib/stock-quantity';
import { validateDraftDocumentLines, quotedLineTotal, quotedLinesTotal, roundQuotedPrice, roundQuotedQuantity } from '../lib/manual-budget-lines';
import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { invalidateDocumentQueries, invalidateStockQueries } from "@/lib/invalidate";
import { STATUS_LABEL } from "../constants";
import { isDefiniteTransactionError, saveDraftWithCapability, type AtomicDraftArgs, type AtomicDraftRpc, type DraftSaveState } from "../lib/atomic-draft-save";
import { buildDocumentDraftPersistencePayload } from "../lib/draft-persistence";
import { buildReturnDraftPayload } from "../lib/returns";
import type {
  DocRow,
  DocStatus,
  DocumentFormState,
  DocumentDraftSubmissionIntent,
  DocumentServiceOption,
  LineDraft,
  PriceListItemRow,
} from "../types";
import { buildDocumentCustomerSnapshot, calculatePriceFromCostBase, formatNumber, validateDocumentRecipientDraft } from "../utils";
import { getOperationalPrice } from "@/features/pricing/operational-price";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";

import { customerPaymentTerms } from "../lib/payment-terms";

type ToastFn = (args: { title: string; description?: string; variant?: "default" | "destructive" }) => void;

type UseDocumentsMutationsParams = {
  currentCompanyId: string | null;
  userId: string | undefined;
  defaultPointOfSale?: number;
  documents: DocRow[];
  customers: Array<{ id: string; name: string; cuit: string | null; account_due_days?: number | null }>;
  technicians: Array<{ id: string; name: string }>;
  serviceOptions: DocumentServiceOption[];
  lines: LineDraft[];
  draftForm: DocumentFormState;
  totalDraft: number;
  editingDocId: string | null;
  editorOpen?: boolean;
  priceByItem: Map<string, number>;
  priceListItemByItemId: Map<string, PriceListItemRow>;
  priceRoundingConfig?: PriceRoundingConfig;
  resetDraftForm: () => void;
  setDialogOpen: (open: boolean) => void;
  toast: ToastFn;
  onRemitoCreated?: (documentId: string) => void;
  onRemitoIssued?: (documentId: string) => void;
};

export function normalizeDraftLine({
  line,
  draftForm,
  priceByItem,
  priceListItemByItemId,
  priceRoundingConfig,
  userId,
  nowIso,
}: {
  line: LineDraft;
  draftForm: DocumentFormState;
  priceByItem: Map<string, number>;
  priceListItemByItemId: Map<string, PriceListItemRow>;
  priceRoundingConfig?: PriceRoundingConfig;
  userId: string | undefined;
  nowIso: string;
}) {
  if (!draftForm.price_list_id || !line.item_id) {
    return {
      ...line,
      pricing_mode: "MANUAL_PRICE" as const,
      suggested_unit_price: line.unit_price,
      base_cost_snapshot: null,
      list_flete_pct_snapshot: null,
      list_utilidad_pct_snapshot: null,
      list_impuesto_pct_snapshot: null,
      manual_margin_pct: null,
      price_overridden_at: null,
      price_overridden_by: null,
    };
  }

  const priceRow = priceListItemByItemId.get(line.item_id);
  if (!priceRow || !priceByItem.has(line.item_id)) {
    throw new Error("Hay items sin precio en la lista seleccionada");
  }

  const operationalPrice = getOperationalPrice({
    calculatedPrice: Number(priceRow.calculated_price) || priceByItem.get(line.item_id) || 0,
    manualOverridePrice: priceRow.final_price_override,
    manualPriceEnabled: priceRow.manual_price_enabled,
    config: priceRoundingConfig,
  });
  const suggestedUnitPrice = operationalPrice.price;
  const baseCost = Number(priceRow.base_cost) || 0;
  const listFletePct = priceRow.flete_pct !== null ? Number(priceRow.flete_pct) : null;
  const listUtilidadPct = priceRow.utilidad_pct !== null ? Number(priceRow.utilidad_pct) : null;
  const listImpuestoPct = priceRow.impuesto_pct !== null ? Number(priceRow.impuesto_pct) : null;

  if (line.pricing_mode === "MANUAL_MARGIN") {
    const manualMarginPct = Number(line.manual_margin_pct ?? listUtilidadPct ?? 0);
    return {
      ...line,
      suggested_unit_price: suggestedUnitPrice,
      is_product_override: operationalPrice.source === "PRODUCT_OVERRIDE",
      base_cost_snapshot: baseCost,
      list_flete_pct_snapshot: listFletePct,
      list_utilidad_pct_snapshot: listUtilidadPct,
      list_impuesto_pct_snapshot: listImpuestoPct,
      manual_margin_pct: manualMarginPct,
      unit_price: calculatePriceFromCostBase(baseCost, listFletePct, manualMarginPct, listImpuestoPct),
      price_overridden_at: line.price_overridden_at ?? nowIso,
      price_overridden_by: line.price_overridden_by ?? userId ?? null,
    };
  }

  if (line.pricing_mode === "MANUAL_PRICE") {
    return {
      ...line,
      suggested_unit_price: suggestedUnitPrice,
      is_product_override: operationalPrice.source === "PRODUCT_OVERRIDE",
      base_cost_snapshot: baseCost,
      list_flete_pct_snapshot: listFletePct,
      list_utilidad_pct_snapshot: listUtilidadPct,
      list_impuesto_pct_snapshot: listImpuestoPct,
      manual_margin_pct: null,
      price_overridden_at: line.price_overridden_at ?? nowIso,
      price_overridden_by: line.price_overridden_by ?? userId ?? null,
    };
  }

  return {
    ...line,
    pricing_mode: "LIST_PRICE" as const,
    suggested_unit_price: suggestedUnitPrice,
    is_product_override: operationalPrice.source === "PRODUCT_OVERRIDE",
    base_cost_snapshot: baseCost,
    list_flete_pct_snapshot: listFletePct,
    list_utilidad_pct_snapshot: listUtilidadPct,
    list_impuesto_pct_snapshot: listImpuestoPct,
    manual_margin_pct: null,
    unit_price: suggestedUnitPrice,
    price_overridden_at: null,
    price_overridden_by: null,
  };
}

export function useDocumentsMutations({
  currentCompanyId,
  defaultPointOfSale = 1,
  userId,
  documents,
  customers,
  technicians,
  serviceOptions = [],
  lines,
  draftForm,
  totalDraft,
  editingDocId,
  editorOpen,
  priceByItem,
  priceListItemByItemId,
  priceRoundingConfig,
  resetDraftForm,
  setDialogOpen,
  toast,
  onRemitoCreated,
  onRemitoIssued,
}: UseDocumentsMutationsParams) {
  const qc = useQueryClient();
  const draftSaveState = useRef<DraftSaveState>({ uncertain: false });
  useEffect(() => {
    if (editorOpen === false) draftSaveState.current = { uncertain: false };
  }, [editorOpen]);

  const customersById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const documentsById = useMemo(
    () => new Map(documents.map((document) => [document.id, document])),
    [documents],
  );

  const techniciansById = useMemo(
    () => new Map(technicians.map((technician) => [technician.id, technician])),
    [technicians],
  );
  const serviceOptionsById = useMemo(
    () => new Map(serviceOptions.map((service) => [service.id, service])),
    [serviceOptions],
  );

  const upsertDraftMutation = useMutation({
    meta: { uxFlow: "documents.save" },
    mutationFn: async (intent: DocumentDraftSubmissionIntent = "SAVE_DRAFT") => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa antes de crear documentos");
      if (intent === "ISSUE_REMITO" && draftForm.doc_type !== "REMITO") {
        throw new Error("Solo se puede emitir un remito desde este formulario");
      }
      if (intent === "SEND_BUDGET" && (editingDocId || draftForm.doc_type !== "PRESUPUESTO")) {
        throw new Error("La emision directa solo esta disponible al crear un presupuesto nuevo");
      }
      if (draftForm.customer_id && !customersById.has(draftForm.customer_id)) {
        throw new Error("El cliente seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      if (draftForm.technician_id && !techniciansById.has(draftForm.technician_id)) {
        throw new Error("El tecnico seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      if (draftForm.service_id && draftForm.doc_type !== "REMITO") {
        throw new Error("Solo los remitos pueden asociarse a servicios");
      }
      if (draftForm.service_id && !serviceOptionsById.has(draftForm.service_id)) {
        throw new Error("El servicio seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      if (editingDocId && !documentsById.has(editingDocId)) {
        throw new Error("El borrador que intentas editar ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      if (editingDocId) {
        const existingDocument = documentsById.get(editingDocId)!;
        if (existingDocument.status !== "BORRADOR" || existingDocument.doc_type !== draftForm.doc_type) {
          throw new Error("El documento ya no es un borrador editable. Recarga Documentos e intenta de nuevo");
        }
      }

      const valid = validateDraftDocumentLines(lines, draftForm);
      if (totalDraft <= 0) throw new Error("El documento no puede guardarse con total cero");
      if (draftForm.doc_type === "PRESUPUESTO" && draftForm.customer_kind === "INTERNO") {
        throw new Error("Los presupuestos no aplican a personal interno");
      }
      if (draftForm.doc_type === "REMITO" && draftForm.customer_kind === "INTERNO" && !draftForm.internal_remito_type) {
        throw new Error("El remito interno requiere definir si va a cuenta corriente o descuento de sueldo");
      }
      if (draftForm.customer_kind !== "INTERNO" && draftForm.internal_remito_type) {
        throw new Error("El tipo de remito interno solo aplica a remitos del personal interno");
      }
      validateDocumentRecipientDraft(draftForm, serviceOptions);

      const nowIso = new Date().toISOString();
      const normalizedLines = valid.map((line) =>
          normalizeDraftLine({
            line,
            draftForm,
            priceByItem,
            priceListItemByItemId,
            priceRoundingConfig,
            userId,
            nowIso,
          }),
      );

      const hasManualLines = normalizedLines.some(line => !line.item_id);
      if (hasManualLines && quotedLinesTotal(normalizedLines) !== roundQuotedPrice(totalDraft)) {
        throw new Error("Cambió el precio de catálogo. Revisá los importes del presupuesto antes de guardarlo.");
      }

      const pickedCustomer = draftForm.customer_id ? customersById.get(draftForm.customer_id) ?? null : null;
      const customerSnapshot = buildDocumentCustomerSnapshot({
        customerId: draftForm.customer_id,
        pickedCustomer,
        manualCustomerName: draftForm.customer_name,
        manualTaxId: draftForm.customer_tax_id,
        manualTaxCondition: draftForm.customer_tax_condition,
      });
      const draftPayload = buildDocumentDraftPersistencePayload({
        draft: { ...draftForm, point_of_sale: defaultPointOfSale, payment_terms: customerPaymentTerms(pickedCustomer) },
        customerSnapshot,
        total: totalDraft,
      });

      const payload = normalizedLines.map((line, index) => ({
        line_order: index + 1,
        item_id: line.item_id,
        sku_snapshot: line.sku_snapshot || null,
        description: line.item_id ? line.description : line.description.trim(),
        unit: normalizeSaleUnit(line.unit) || null,
        quantity: hasManualLines ? roundQuotedQuantity(line.quantity) : line.quantity,
        unit_price: hasManualLines ? roundQuotedPrice(line.unit_price) : line.unit_price,
        tax_pct: 21,
        pricing_mode: line.pricing_mode,
        suggested_unit_price: line.suggested_unit_price,
        base_cost_snapshot: line.base_cost_snapshot,
        list_flete_pct_snapshot: line.list_flete_pct_snapshot,
        list_utilidad_pct_snapshot: line.list_utilidad_pct_snapshot,
        list_impuesto_pct_snapshot: line.list_impuesto_pct_snapshot,
        manual_margin_pct: line.manual_margin_pct,
        price_overridden_by: line.price_overridden_by,
        price_overridden_at: line.price_overridden_at,
        line_total: hasManualLines ? quotedLineTotal(line) : line.quantity * line.unit_price,
      }));

      const args: AtomicDraftArgs = {
        p_company_id: currentCompanyId,
        p_document_id: editingDocId,
        p_header: draftPayload,
        p_lines: payload,
      };
      const atomic: AtomicDraftRpc = (parameters) =>
        (supabase.rpc as unknown as (name: "save_document_draft_atomic", args: AtomicDraftArgs) => ReturnType<AtomicDraftRpc>)("save_document_draft_atomic", parameters);
      const documentId = await saveDraftWithCapability(args, atomic, async () => {
        let documentId = editingDocId;
        if (!documentId) {
          const { data: doc, error: docErr } = await supabase
            .from("documents")
            .insert({
              company_id: currentCompanyId,
              ...draftPayload,
              status: "BORRADOR",
              created_by: userId,
            })
            .select("id")
            .single();
          if (docErr) throw docErr;
          documentId = doc.id;
        } else {
          const { error: updErr } = await supabase
            .from("documents")
            .update({
              ...draftPayload,
              updated_at: nowIso,
            })
            .eq("id", documentId)
            .eq("status", "BORRADOR")
            .eq("company_id", currentCompanyId)
            .select("id")
            .single();
          if (updErr) throw updErr;

          const { error: delErr } = await supabase
            .from("document_lines")
            .delete()
            .eq("document_id", documentId);
          if (delErr) throw delErr;
        }

        if (!documentId) throw new Error("No se pudo identificar el borrador");
        const { error: lineErr } = await supabase.from("document_lines").insert(payload.map((line) => ({
          ...line, document_id: documentId!, created_by: userId,
        })));
        if (lineErr) throw lineErr;
        const { error: eventErr } = await supabase.from("document_events").insert({
          document_id: documentId,
          event_type: editingDocId ? "UPDATED" : "CREATED",
          payload: { source: "ui" },
          created_by: userId,
        });
        if (eventErr) throw eventErr;
        return documentId;
      }, draftSaveState.current);

      if (intent === "ISSUE_REMITO" || intent === "SEND_BUDGET") {
        try {
          const { error: issueError } = intent === "ISSUE_REMITO"
            ? await supabase.rpc("issue_document", { p_document_id: documentId })
            : await supabase.rpc("transition_document_status", { p_document_id: documentId, p_target_status: "ENVIADO" });
          if (!issueError) return { intent, documentId, issued: intent === "ISSUE_REMITO", issueError: null };
          if (isDefiniteTransactionError(issueError)) {
            return { intent, documentId, issued: false, issueError: getErrorMessage(issueError) };
          }
        } catch {
          // The draft save is confirmed already. Do not repeat it because the
          // separate issuance request's response is missing.
        }
        return {
          intent, documentId, issued: false,
          issueStatusUnknown: true,
          issueError: "Revisá el estado del documento antes de volver a emitir.",
        };
      }

      return { intent, documentId, issued: false, issueError: null };
    },
    onSuccess: (result) => {
      void Promise.all([
        invalidateDocumentQueries(qc),
        ...(result.issued || result.issueStatusUnknown ? [invalidateStockQueries(qc)] : []),
      ]);
      setDialogOpen(false);
      resetDraftForm();
      if (result.issued) onRemitoIssued?.(result.documentId);
      if (result.issueStatusUnknown) {
        toast({
          title: "Documento guardado; emisión sin confirmar",
          description: result.issueError,
          variant: "destructive",
        });
        return;
      }
      if (result.issueError) {
        toast({
          title: result.intent === "SEND_BUDGET" ? "Presupuesto guardado como borrador" : "Remito guardado como borrador",
          description: `No se pudo emitir: ${result.issueError}`,
          variant: "destructive",
        });
        return;
      }
      toast({
        title: result.intent === "SEND_BUDGET" ? "Presupuesto emitido" : result.issued
          ? "Remito emitido"
          : editingDocId
            ? "Borrador actualizado"
            : "Borrador guardado",
      });
    },
    onError: (error: unknown) => {
      if (draftSaveState.current.uncertain) void invalidateDocumentQueries(qc);
      toast({
        title: "Error",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  const issueMutation = useMutation({
    mutationFn: async (documentId: string) => {
      const currentDocument = documentsById.get(documentId);
      if (!currentDocument) {
        throw new Error("El documento seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      if (currentDocument.doc_type !== "REMITO" && currentDocument.doc_type !== "REMITO_DEVOLUCION") {
        throw new Error("Solo los remitos y sus devoluciones se emiten");
      }
      if (currentDocument.doc_type === "REMITO" && Number(currentDocument.total) <= 0) {
        throw new Error("No se puede emitir un remito con total cero");
      }
      if (currentDocument.doc_type === "REMITO_DEVOLUCION" && !currentDocument.origin_document_id) {
        throw new Error("La devolucion debe referenciar un remito original");
      }
      if (currentDocument.doc_type === "REMITO" && currentDocument.customer_kind === "INTERNO" && !currentDocument.technician_id) {
        throw new Error("El remito interno debe estar asociado a un tecnico");
      }
      if (currentDocument.doc_type === "REMITO" && currentDocument.customer_kind === "INTERNO") {
        if (!currentDocument.internal_remito_type) throw new Error("El remito interno requiere tipo interno");
        if (currentDocument.customer_id) throw new Error("El remito interno no puede tener cliente comercial");
        if (currentDocument.payment_terms) throw new Error("El remito interno no puede tener condicion de venta");
        if (currentDocument.service_id) throw new Error("El remito interno no puede tener servicio asociado");
      }
      const { data: remitoLines, error: linesError } = await supabase
        .from("document_lines")
        .select("item_id")
        .eq("document_id", documentId);
      if (linesError) throw linesError;
      if ((remitoLines ?? []).some((line) => !line.item_id)) {
        throw new Error("El documento tiene lineas sin item asociado y no se puede emitir");
      }
      const { error } = await supabase.rpc("issue_document", { p_document_id: documentId });
      if (error) throw error;
    },
    onSuccess: (_, documentId) => {
      void Promise.all([
        invalidateDocumentQueries(qc),
        invalidateStockQueries(qc),
      ]);
      toast({ title: "Documento emitido" });
      if (documentsById.get(documentId)?.doc_type === "REMITO") onRemitoIssued?.(documentId);
    },
    onError: (error: unknown) => {
      toast({
        title: "Error al emitir",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  const transitionMutation = useMutation({
    mutationFn: async ({ documentId, targetStatus }: { documentId: string; targetStatus: DocStatus }) => {
      if (!documentsById.has(documentId)) {
        throw new Error("El documento seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      const { error } = await supabase.rpc("transition_document_status", {
        p_document_id: documentId,
        p_target_status: targetStatus,
      });
      if (error) throw error;
    },
    onSuccess: (_, variables) => {
      void Promise.all([
        invalidateDocumentQueries(qc),
        invalidateStockQueries(qc),
      ]);
      toast({ title: `Documento ${STATUS_LABEL[variables.targetStatus].toLowerCase()}` });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo cambiar el estado",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  const cloneAsRemitoMutation = useMutation({
    mutationFn: async (sourceId: string) => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa antes de crear documentos");
      if (!documentsById.has(sourceId)) {
        throw new Error("El presupuesto seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      const { data, error } = await supabase.rpc("approve_budget_create_remito", { p_document_id: sourceId });
      if (error) throw error;
      if (!data) throw new Error("No se pudo crear el remito");
      return data;
    },
    onSuccess: (documentId) => {
      void invalidateDocumentQueries(qc);
      toast({ title: "Presupuesto aprobado. Remito borrador listo" });
      onRemitoCreated?.(documentId);
    },
    onError: (error: unknown) => {
      toast({ title: "No se pudo convertir a remito", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  const cloneAsReturnMutation = useMutation({
    mutationFn: async (sourceId: string) => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa antes de crear documentos");
      if (!documentsById.has(sourceId)) {
        throw new Error("El remito seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      const { data: src, error: srcErr } = await supabase
        .from("documents")
        .select("*")
        .eq("id", sourceId)
        .single();
      if (srcErr) throw srcErr;

      const { data: srcLines, error: lineErr } = await supabase
        .from("document_lines")
        .select("*")
        .eq("document_id", sourceId)
        .order("line_order");
      if (lineErr) throw lineErr;

      if (src.doc_type !== "REMITO") {
        throw new Error("Solo se puede generar devolucion desde un remito");
      }
      if (src.status !== "EMITIDO") {
        throw new Error("Solo se puede devolver un remito emitido");
      }
      const returnPayload = buildReturnDraftPayload({
        originDocument: src,
        originLines: srcLines ?? [],
        sourceNumber: formatNumber(src.document_number, src.point_of_sale),
      });

      const { data: newDoc, error: newDocErr } = await supabase
        .from("documents")
        .insert({
          company_id: currentCompanyId,
          ...returnPayload.document,
          created_by: userId,
        })
        .select("id")
        .single();
      if (newDocErr) throw newDocErr;

      const linesPayload = returnPayload.lines.map((line) => ({
        document_id: newDoc.id,
        line_order: line.line_order,
        item_id: line.item_id,
        sku_snapshot: line.sku_snapshot,
        description: line.description,
        unit: line.unit,
        quantity: line.quantity,
        unit_price: line.unit_price,
        tax_pct: 21,
        pricing_mode: line.pricing_mode,
        suggested_unit_price: line.suggested_unit_price,
        base_cost_snapshot: line.base_cost_snapshot,
        list_flete_pct_snapshot: line.list_flete_pct_snapshot,
        list_utilidad_pct_snapshot: line.list_utilidad_pct_snapshot,
        list_impuesto_pct_snapshot: line.list_impuesto_pct_snapshot,
        manual_margin_pct: line.manual_margin_pct,
        price_overridden_by: line.price_overridden_by,
        price_overridden_at: line.price_overridden_at,
        line_total: line.line_total,
        created_by: userId,
      }));
      const { error: insErr } = await supabase.from("document_lines").insert(linesPayload);
      if (insErr) throw insErr;

      await supabase.from("document_events").insert({
        document_id: newDoc.id,
        event_type: "CREATED",
        payload: {
          source: "remito_return",
          source_document_id: src.id,
          source_number: formatNumber(src.document_number, src.point_of_sale),
        },
        created_by: userId,
      });

      return newDoc.id as string;
    },
    onSuccess: () => {
      void invalidateDocumentQueries(qc);
      toast({ title: "Devolucion borrador creada" });
    },
    onError: (error: unknown) => {
      toast({ title: "No se pudo generar la devolucion", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  const duplicateDocumentMutation = useMutation({
    mutationFn: async (sourceId: string) => {
      if (!documentsById.has(sourceId)) {
        throw new Error("El documento seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }

      const { data, error } = await supabase.rpc("duplicate_document", {
        p_document_id: sourceId,
      });
      if (error) throw error;

      return data.id as string;
    },
    onSuccess: (newDocumentId) => {
      void invalidateDocumentQueries(qc);
      toast({
        title: "Documento duplicado",
        description: "Se creo un borrador nuevo con las mismas lineas y datos principales.",
      });
      return newDocumentId;
    },
    onError: (error: unknown) => {
      toast({ title: "No se pudo duplicar el documento", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  const setExternalInvoiceMutation = useMutation({
    mutationFn: async ({
      documentId,
      externalInvoiceNumber,
      externalInvoiceDate,
    }: {
      documentId: string;
      externalInvoiceNumber: string;
      externalInvoiceDate?: string | null;
    }) => {
      if (!documentsById.has(documentId)) {
        throw new Error("El documento seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      const { error } = await supabase.rpc("set_document_external_invoice", {
        p_document_id: documentId,
        p_external_invoice_number: externalInvoiceNumber,
        p_external_invoice_date: externalInvoiceDate ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void invalidateDocumentQueries(qc);
      toast({ title: "Factura externa registrada" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo registrar la factura externa",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  const clearExternalInvoiceMutation = useMutation({
    mutationFn: async (documentId: string) => {
      if (!documentsById.has(documentId)) {
        throw new Error("El documento seleccionado ya no esta disponible. Recarga Documentos e intenta de nuevo");
      }
      const { error } = await supabase.rpc("clear_document_external_invoice", {
        p_document_id: documentId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void invalidateDocumentQueries(qc);
      toast({ title: "Factura externa quitada" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo quitar la factura externa",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  return {
    upsertDraftMutation,
    issueMutation,
    transitionMutation,
    cloneAsRemitoMutation,
    cloneAsReturnMutation,
    duplicateDocumentMutation,
    setExternalInvoiceMutation,
    clearExternalInvoiceMutation,
  };
}
