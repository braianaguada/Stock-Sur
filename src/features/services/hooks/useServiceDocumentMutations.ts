import { useDocumentSaveAttempt } from "@/features/documents/lib/useDocumentSaveAttempt";
import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { serviceDb } from "../db";
import { roundServiceAmount, validateAndNormalizeServiceLine } from "../line-pricing";
import type { ServiceDocument, ServiceDocumentAttachmentDraft, ServiceDocumentForm, ServiceDocumentLine } from "../types";

type ToastFn = (args: { title: string; description?: string; variant?: "default" | "destructive" }) => void;

function parseOptionalNumber(value: string | undefined) {
  if (!value?.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

async function attachmentStoragePath(companyId:string,documentId:string,file:File) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await blobBytes(file)));
  const extension = ({ "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp" } as const)[file.type as "image/jpeg"|"image/png"|"image/webp"];
  if (!extension) throw Error("Formato de imagen no válido.");
  return `${companyId}/${documentId}/sha256-${Array.from(digest,value=>value.toString(16).padStart(2,"0")).join("")}.${extension}`;
}
export function useServiceDocumentMutations(params: {
  companyId: string | null;
  actorId: string | null | undefined;
  editorOpen?: boolean;
  editingDocumentId: string | null;
  form: ServiceDocumentForm;
  lines: ServiceDocumentLine[];
  attachments?: ServiceDocumentAttachmentDraft[];
  toast: ToastFn;
  onDone: (document?: ServiceDocument | null) => void | Promise<void>;
}) {
  const { companyId, actorId, editingDocumentId, form, lines, attachments = [], toast, onDone } = params;
  const qc = useQueryClient();
  const saveAttempt = useDocumentSaveAttempt(companyId, actorId, "service");
  const progress = useRef<{ document?: ServiceDocument; attempt?: {id: string;attachments: boolean}; fingerprint?: string; paths: Map<string, string>; saved: Set<string>; removed: Set<string> }>({ paths: new Map(), saved: new Set(), removed: new Set() });
  useEffect(() => {
    if (params.editorOpen === false) progress.current = { paths: new Map(), saved: new Set(), removed: new Set() };
  }, [params.editorOpen]);
  useEffect(() => {
    progress.current = { paths: new Map(), saved: new Set(), removed: new Set() };
  }, [companyId, actorId, editingDocumentId]);

  const upsertMutation = useMutation({
    meta: { uxFlow: "services.save" },
    mutationFn: async (intent: "DRAFT" | "SENT" = "DRAFT") => {
      if (!companyId || !actorId) throw new Error("Selecciona una empresa y sesión antes de guardar presupuestos de servicio");

      const isGlobalTotal = form.pricing_mode === "GLOBAL_TOTAL";
      const globalTotal = parseOptionalNumber(form.global_total);
      const taxRate = parseOptionalNumber(form.tax_rate);
      if (isGlobalTotal && (globalTotal == null || globalTotal < 0)) throw new Error("Carga un precio final global valido");
      if (form.include_tax && (taxRate == null || taxRate < 0 || taxRate > 100)) throw new Error("Carga una alicuota de IVA entre 0 y 100");
      const exchangeRate = parseOptionalNumber(form.exchange_rate);
      if (form.currency === "USD" && (exchangeRate == null || exchangeRate <= 0)) throw new Error("Carga la cotizacion USD antes de guardar");

      const validLines = lines
        .filter(line => line.description.trim())
        .map((line,index) => ({...validateAndNormalizeServiceLine(line,index,isGlobalTotal),description:line.description.trim(),sort_order:index+1}));

      if (!validLines.some((line) => (line.line_type ?? "ITEM") === "ITEM")) {
        throw new Error("Agrega al menos un item de servicio; los titulos y subtitulos no cuentan como items");
      }

      const draftPayload = {
        p_document_id: editingDocumentId,
        p_company_id: companyId,
        p_customer_id: form.customer_id || null,
        p_status: attachments.length ? "DRAFT" : intent,
        p_reference: form.reference.trim() || null,
        p_issue_date: form.issue_date,
        p_valid_until: form.valid_until || null,
        p_delivery_time: form.delivery_time.trim() || null,
        p_payment_terms: form.payment_terms.trim() || null,
        p_delivery_location: form.delivery_location.trim() || null,
        p_intro_text: form.intro_text.trim() || null,
        p_closing_text: form.closing_text.trim() || null,
        p_currency: form.currency || "ARS",
        p_lines: validLines.map((line) => ({
          description: line.description,
          line_type: line.line_type ?? "ITEM",
          quantity: line.line_type && line.line_type !== "ITEM" ? null : line.quantity,
          unit: line.line_type && line.line_type !== "ITEM" ? null : line.unit?.trim() || null,
          unit_price: line.line_type && line.line_type !== "ITEM" ? null : line.unit_price,
          line_total: line.line_type && line.line_type !== "ITEM" ? 0 : line.line_total,
          is_bold: Boolean(line.is_bold),
          is_underlined: Boolean(line.is_underlined),
        })),
        p_exchange_rate_source: form.currency === "USD" ? form.exchange_rate_source : null,
        p_exchange_rate: form.currency === "USD" && exchangeRate != null ? roundServiceAmount(exchangeRate, 4) : null,
        p_exchange_rate_date: form.currency === "USD" ? form.exchange_rate_date || null : null,
        p_exchange_rate_fetched_at: form.currency === "USD" ? form.exchange_rate_fetched_at || null : null,
        p_exchange_rate_snapshot_label: form.currency === "USD" ? form.exchange_rate_snapshot_label.trim() || null : null,
        p_show_exchange_rate_note: form.show_exchange_rate_note,
        p_pricing_mode: form.pricing_mode,
        p_global_total: isGlobalTotal && globalTotal != null ? roundServiceAmount(globalTotal) : null,
        p_hide_line_prices: form.hide_line_prices || isGlobalTotal,
        p_include_tax: Boolean(form.include_tax),
        p_tax_rate: taxRate ?? 21,
      };
      const fingerprint = JSON.stringify(draftPayload);
      if (progress.current.document && progress.current.fingerprint !== fingerprint) {
        throw new Error("El borrador ya está guardado. Recuperalo desde la lista antes de cambiar sus datos.");
      }
      if (!progress.current.document) {
        const { documentId, attempt } = await saveAttempt.save(draftPayload, attachments.length > 0);
        const { data, error } = await serviceDb.from("service_documents").select("*").eq("company_id", companyId).eq("id", documentId).single();
        if (error) throw error;
        const record = data as ServiceDocument | null;
        if (!record || record.id !== documentId) throw new Error("El borrador está registrado, pero no pudo recuperarse. Verificá el intento.");
        progress.current.document = record;
        progress.current.attempt = attempt;
        progress.current.fingerprint = fingerprint;
      }
      const savedDocument = progress.current.document;
      for (const attachment of attachments.filter((item) => item.remove && (item.storage_path || progress.current.paths.has(item.id)))) {
        if (progress.current.removed.has(attachment.id)) continue;
        const { error: removalError } = await supabase.storage.from("service-document-attachments").remove([attachment.storage_path ?? progress.current.paths.get(attachment.id)!]);
        if (removalError) throw removalError;
        const { error: deletionError } = await serviceDb
          .from("service_document_attachments")
          .delete()
          .eq("company_id", companyId)
          .eq("service_document_id",savedDocument.id)
          .eq("id", attachment.id);
        if (deletionError) throw deletionError;
        progress.current.removed.add(attachment.id);
      }

      const activeAttachments = attachments.filter((item) => !item.remove);
      for (const attachment of activeAttachments) {
        let storagePath = progress.current.paths.get(attachment.id) ?? attachment.storage_path;
        if (attachment.file && !storagePath) {
          storagePath = await attachmentStoragePath(companyId,savedDocument.id,attachment.file);
          const bucket = supabase.storage.from("service-document-attachments");
          try {
            const { error: uploadError } = await bucket.upload(storagePath, attachment.file, { contentType: attachment.file.type, upsert: false });
            if (uploadError) throw uploadError;
          } catch (reason) {
            // A lost upload response can leave the object at the deterministic
            // path. Read it back and accept only identical bytes.
            const { data: observed, error: readError } = await bucket.download(storagePath);
            if (readError || !observed || observed.size !== attachment.file.size) throw reason;
            const actual = new Uint8Array(await blobBytes(observed));
            const expected = new Uint8Array(await blobBytes(attachment.file));
            if (actual.some((value, index) => value !== expected[index])) throw reason;
          }
          progress.current.paths.set(attachment.id, storagePath);
        }
        if (!storagePath) continue;

        const payload = {
          company_id: companyId,
          service_document_id: savedDocument.id,
          storage_bucket: "service-document-attachments",
          storage_path: storagePath,
          file_name: attachment.file_name,
          mime_type: attachment.mime_type,
          size_bytes: attachment.size_bytes,
          title: attachment.title.trim() || null,
          description: attachment.description.trim() || null,
          sort_order: attachment.sort_order,
          include_in_print: attachment.include_in_print,
          created_by: actorId,
        };

        const { error: attachmentError } = attachment.file && !progress.current.saved.has(attachment.id)
          ? await serviceDb.from("service_document_attachments").insert({ ...payload, id: attachment.id }).select().single()
          : await serviceDb
            .from("service_document_attachments")
            .update({
              title: payload.title,
              description: payload.description,
              sort_order: payload.sort_order,
              include_in_print: payload.include_in_print,
            })
            .eq("company_id", companyId)
            .eq("service_document_id",savedDocument.id)
            .eq("id", attachment.id)
            .select()
            .single();
        if (attachmentError) {
          const { data, error } = await serviceDb.from("service_document_attachments").select("*").eq("company_id",companyId).eq("service_document_id",savedDocument.id).eq("storage_path",storagePath).single();
          const observed = data as Record<string, unknown> | null;
          if (error || !observed || Object.entries(payload).some(([key,value]) => key !== "created_by" && observed[key] !== value)) throw attachmentError;
        }
        progress.current.saved.add(attachment.id);
      }

      if (intent === "SENT" && attachments.length) {
        let result: ServiceDocument | null = null;
        try {
          const { data, error } = await serviceDb.rpc("transition_service_document_status", { p_document_id: savedDocument.id, p_target_status: "SENT" });
          if (!error) result = data as ServiceDocument;
        } catch { /* A missing reply is not evidence of rollback. */ }
        if (result?.status !== "SENT") {
          const {data,error} = await serviceDb.from("service_documents").select("*").eq("company_id",companyId).eq("id",savedDocument.id).single();
          if (error || (data as ServiceDocument | null)?.status !== "SENT") throw new Error("Borrador guardado. No se confirmó el envío; revisá su estado antes de continuar.");
          result = data as ServiceDocument;
        }
        if (progress.current.attempt) saveAttempt.clear(progress.current.attempt);
        return result;
      }
      if (progress.current.attempt) saveAttempt.clear(progress.current.attempt);
      return savedDocument;
    },
    onSuccess: async (savedDocument) => {
      await qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.company(companyId) });
      if (savedDocument?.id) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.detail(companyId, savedDocument.id) }),
          qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.lines(companyId, savedDocument.id) }),
          qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.attachments(companyId, savedDocument.id) }),
          qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.events(companyId, savedDocument.id) }),
        ]);
      }
      progress.current = { paths: new Map(), saved: new Set(), removed: new Set() };
      await onDone(savedDocument);
      toast({ title: editingDocumentId ? "Presupuesto actualizado" : "Presupuesto creado" });
    },
    onError: (error: unknown) => {
      toast({ title: "No se pudo guardar", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async (sourceDocumentId: string) => {
      if (!companyId) throw new Error("Selecciona una empresa antes de duplicar presupuestos de servicio");

      const { documentId, attempt } = await saveAttempt.save({p_operation:"copy",p_source_document_id:sourceDocumentId,p_target_type:"QUOTE"});
      saveAttempt.clear(attempt);
      return documentId;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.company(companyId) });
      toast({ title: "Presupuesto duplicado" });
    },
    onError: (error: unknown) => {
      toast({ title: "No se pudo duplicar", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  const convertToRemitoMutation = useMutation({
    mutationFn: async (sourceDocumentId: string) => {
      if (!companyId) throw new Error("Selecciona una empresa antes de convertir a remito");

      const { documentId, attempt } = await saveAttempt.save({p_operation:"copy",p_source_document_id:sourceDocumentId,p_target_type:"REMITO"});
      saveAttempt.clear(attempt);
      return documentId;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.company(companyId) });
      toast({ title: "Remito de servicio creado" });
    },
    onError: (error: unknown) => {
      toast({ title: "No se pudo convertir a remito", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  const transitionMutation = useMutation({
    mutationFn: async (params: { documentId: string; targetStatus: string }) => {
      if (!companyId) throw new Error("Selecciona una empresa antes de cambiar estados");
      const { error } = await serviceDb.rpc("transition_service_document_status", {
        p_document_id: params.documentId,
        p_target_status: params.targetStatus,
      });
      if (error) throw error;

    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.serviceDocuments.company(companyId) });
      toast({ title: "Estado actualizado" });
    },
    onError: (error: unknown) => {
      toast({ title: "No se pudo cambiar el estado", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  return { upsertMutation, duplicateMutation, convertToRemitoMutation, transitionMutation, saveAttempt };
}
