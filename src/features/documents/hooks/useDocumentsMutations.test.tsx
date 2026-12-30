import { renderHook, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PropsWithChildren } from "react";
import { normalizeDraftLine, useDocumentsMutations } from "./useDocumentsMutations";
import type { DocRow, DocumentFormState, LineDraft, PriceListItemRow } from "../types";
import { supabase } from "@/integrations/supabase/client";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: "doc-1" }, error: null }) }) }),
      update: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ select: () => ({ single: async () => ({ data: { id: "converted-remito" }, error: null }) }) }) }) }) }),
      delete: () => ({ eq: () => ({}) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    }),
    rpc: vi.fn(),
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
  useMutation: (options: { mutationFn: (arg?: unknown) => Promise<unknown>; onSuccess?: (data: unknown, arg?: unknown) => unknown }) => ({
    mutateAsync: async (arg?: unknown) => { const data = await options.mutationFn(arg); await options.onSuccess?.(data, arg); return data; },
    isPending: false,
  }),
}));

beforeEach(() => localStorage.clear());
const savedPayload = (payload: Record<string,unknown>) => expect.objectContaining({p_kind:"commercial",p_request_id:expect.any(String),p_payload:expect.objectContaining(payload)});

describe("useDocumentsMutations", () => {
  it("does not reference an undefined draft form during validation", async () => {
    const wrapper = ({ children }: PropsWithChildren) => <>{children}</>;

    const { result } = renderHook(
      () =>
        useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
          currentCompanyId: "company-1",
          userId: "user-1",
          documents: [],
          customers: [],
          technicians: [],
          serviceOptions: [],
          lines: [],
          draftForm: {
            doc_type: "PRESUPUESTO",
            point_of_sale: 1,
            customer_id: "",
            technician_id: "",
            customer_name: "",
            customer_tax_condition: "",
            customer_tax_id: "",
            customer_kind: "GENERAL",
            internal_remito_type: "",
            payment_terms: "",
            delivery_address: "",
            salesperson: "",
            valid_until: "",
            price_list_id: "",
            notes: "",
          },
          totalDraft: 0,
          editingDocId: null,
          priceByItem: new Map(),
          priceListItemByItemId: new Map(),
          priceRoundingConfig: { enabled: false, increment: null },
          resetDraftForm: vi.fn(),
          setDialogOpen: vi.fn(),
          toast: vi.fn(),
        }),
      { wrapper },
    );

    await expect(act(() => result.current.upsertDraftMutation.mutateAsync())).rejects.toThrow(
      "Agrega al menos una linea valida",
    );
  });
});

const baseDraftForm: DocumentFormState = {
  doc_type: "PRESUPUESTO",
  point_of_sale: 1,
  customer_id: "",
  technician_id: "",
  customer_name: "",
  customer_tax_condition: "",
  customer_tax_id: "",
  customer_kind: "GENERAL",
  internal_remito_type: "",
  payment_terms: "",
  delivery_address: "",
  salesperson: "",
  valid_until: "",
  price_list_id: "list-1",
  notes: "",
};

const baseLine: LineDraft = {
  item_id: "item-1",
  sku_snapshot: "SKU-1",
  description: "Producto",
  unit: "un",
  quantity: 2,
  unit_price: 1256.35,
  pricing_mode: "LIST_PRICE",
  suggested_unit_price: 1256.35,
  base_cost_snapshot: null,
  list_flete_pct_snapshot: null,
  list_utilidad_pct_snapshot: null,
  list_impuesto_pct_snapshot: null,
  manual_margin_pct: null,
  price_overridden_by: null,
  price_overridden_at: null,
};

const basePriceRow: PriceListItemRow = {
  item_id: "item-1",
  is_active: true,
  base_cost: 1000,
  calculated_price: 1256.35,
  flete_pct: 5,
  utilidad_pct: 10,
  impuesto_pct: 21,
  final_price_override: null,
  manual_price_enabled: false,
  manual_price_note: null,
  items: null,
};

describe("document submission intents", () => {
  it("requires explicit per-line review even if changed catalog prices cancel out to the same total",async()=>{
    vi.mocked(supabase.rpc).mockReset();
    const second={...baseLine,item_id:"item-2",quantity:1,unit_price:200,suggested_unit_price:200};
    const first={...baseLine,quantity:1,unit_price:100,suggested_unit_price:100};
    const {result}=renderHook(()=>useDocumentsMutations({currentCompanyId:"company-1",userId:"user-1",documents:[],customers:[],technicians:[],serviceOptions:[],lines:[first,second],draftForm:baseDraftForm,totalDraft:300,editingDocId:null,priceByItem:new Map([["item-1",200],["item-2",100]]),priceListItemByItemId:new Map([["item-1",{...basePriceRow,calculated_price:200}],["item-2",{...basePriceRow,item_id:"item-2",calculated_price:100}]]),resetDraftForm:vi.fn(),setDialogOpen:vi.fn(),toast:vi.fn()}));
    await expect(result.current.upsertDraftMutation.mutateAsync("SAVE_DRAFT")).rejects.toThrow(/Cambió el precio/);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("emits an existing budget draft only after saving its exact ID and preserves its POS",async()=>{
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({data:"draft-existing",error:null,count:null,status:200,statusText:"OK"}).mockResolvedValueOnce({data:null,error:null,count:null,status:200,statusText:"OK"});
    const {result}=renderHook(()=>useDocumentsMutations({currentCompanyId:"company-1",defaultPointOfSale:1,userId:"user-1",documents:[{id:"draft-existing",doc_type:"PRESUPUESTO",status:"BORRADOR"} as DocRow],customers:[],technicians:[],serviceOptions:[],lines:[baseLine],draftForm:{...baseDraftForm,point_of_sale:7},totalDraft:2512.7,editingDocId:"draft-existing",priceByItem:new Map([["item-1",1256.35]]),priceListItemByItemId:new Map([["item-1",basePriceRow]]),resetDraftForm:vi.fn(),setDialogOpen:vi.fn(),toast:vi.fn()}));
    await result.current.upsertDraftMutation.mutateAsync("SEND_BUDGET");
    expect(supabase.rpc).toHaveBeenNthCalledWith(1,"save_document_attempt_v1",savedPayload({p_document_id:"draft-existing",p_header:expect.objectContaining({point_of_sale:7,total:2512.7})}));
    expect(supabase.rpc).toHaveBeenNthCalledWith(2,"transition_document_status",{p_document_id:"draft-existing",p_target_status:"ENVIADO"});
  });
  it("sends the saved commercial snapshot even after the product was renamed", async () => {
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({ data: "doc-1", error: null, count: null, status: 200, statusText: "OK" });
    const line = { ...baseLine, sku_snapshot: "OLD", description: "Descripción original" };
    const { result } = renderHook(() => useDocumentsMutations({
      currentCompanyId: "company-1", userId: "user-1", documents: [], customers: [], technicians: [], serviceOptions: [],
      lines: [line], draftForm: baseDraftForm, totalDraft: 2512.7, editingDocId: null,
      catalogItems: [{ id: "item-1", unit: "un" }], priceByItem: new Map([["item-1", 1256.35]]),
      priceListItemByItemId: new Map([["item-1", basePriceRow]]), resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(),
    }));
    await result.current.upsertDraftMutation.mutateAsync("SAVE_DRAFT");
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith("save_document_attempt_v1",
      savedPayload({ p_lines: [expect.objectContaining({ sku_snapshot: "OLD", description: "Descripción original", unit: "un", quantity: 2 })] }));
  });

  it("never sends a document whose catalog unit changed or is inaccessible", async () => {
    vi.mocked(supabase.rpc).mockReset();
    const options = {
      currentCompanyId: "company-1", userId: "user-1", documents: [], customers: [], technicians: [], serviceOptions: [],
      lines: [baseLine], draftForm: baseDraftForm, totalDraft: 2512.7, editingDocId: null,
      priceByItem: new Map([["item-1", 1256.35]]), priceListItemByItemId: new Map([["item-1", basePriceRow]]),
      resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(),
    };
    const mismatch = renderHook(() => useDocumentsMutations({ ...options, catalogItems: [{ id: "item-1", unit: "kg" }] }));
    await expect(mismatch.result.current.upsertDraftMutation.mutateAsync("SAVE_DRAFT")).rejects.toThrow(/unidad del catálogo cambió/);
    const absent = renderHook(() => useDocumentsMutations({ ...options, catalogItems: [] }));
    await expect(absent.result.current.upsertDraftMutation.mutateAsync("SAVE_DRAFT")).rejects.toThrow(/no está disponible/);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each(["SAVE_DRAFT", "ISSUE_REMITO"] as const)("%s reuses the remito converted from a budget", async (intent) => {
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({ data: "converted-remito", error: null, count: null, status: 200, statusText: "OK" }).mockResolvedValue({ data: null, error: null, count: null, status: 200, statusText: "OK" });
    const onRemitoIssued = vi.fn();
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1",
      documents: [{ id: "converted-remito", doc_type: "REMITO", status: "BORRADOR", origin_document_id: "budget-1" } as DocRow],
      customers: [], technicians: [], serviceOptions: [], lines: [baseLine],
      draftForm: { ...baseDraftForm, doc_type: "REMITO", recipient_type: "OCCASIONAL", customer_name: "Cliente ocasional" },
      totalDraft: 2512.7, editingDocId: "converted-remito", priceByItem: new Map([["item-1", 1256.35]]),
      priceListItemByItemId: new Map([["item-1", basePriceRow]]), priceRoundingConfig: { enabled: false, increment: null },
      resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(), onRemitoIssued,
    }));
    let outcome: unknown;
    await act(async () => { outcome = await result.current.upsertDraftMutation.mutateAsync(intent); });
    expect(outcome).toEqual({ intent, documentId: "converted-remito", issued: intent === "ISSUE_REMITO", issueError: null });
    expect(supabase.rpc).toHaveBeenNthCalledWith(1, "save_document_attempt_v1", savedPayload({ p_document_id: "converted-remito", p_company_id: "company-1", p_lines: [expect.objectContaining({ item_id: "item-1" })] }));
    if (intent === "ISSUE_REMITO") {
      expect(supabase.rpc).toHaveBeenNthCalledWith(2, "issue_document", { p_document_id: "converted-remito" });
      expect(onRemitoIssued).toHaveBeenCalledExactlyOnceWith("converted-remito");
    } else {
      expect(supabase.rpc).toHaveBeenCalledTimes(1);
      expect(onRemitoIssued).not.toHaveBeenCalled();
    }
  });

  it.each(["EMITIDO", "ANULADO"] as const)("does not edit or issue an existing %s remito", async (status) => {
    vi.mocked(supabase.rpc).mockReset();
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1",
      documents: [{ id: "converted-remito", doc_type: "REMITO", status } as DocRow],
      customers: [], technicians: [], serviceOptions: [], lines: [baseLine], draftForm: { ...baseDraftForm, doc_type: "REMITO" },
      totalDraft: 2512.7, editingDocId: "converted-remito", priceByItem: new Map(), priceListItemByItemId: new Map(),
      resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(),
    }));
    await expect(result.current.upsertDraftMutation.mutateAsync("ISSUE_REMITO")).rejects.toThrow("ya no es un borrador editable");
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("does not create a second draft or claim emission failed after an unknown issuance result", async () => {
    const toast=vi.fn(), close=vi.fn(), onRemitoIssued=vi.fn();
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({ data: "doc-1", error: null, count: null, status: 200, statusText: "OK" }).mockRejectedValueOnce(new Error("transport"));
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1", documents: [], customers: [], technicians: [], serviceOptions: [],
      lines: [baseLine], draftForm: { ...baseDraftForm, doc_type: "REMITO", recipient_type:"OCCASIONAL", customer_name:"Cliente ocasional" },
      totalDraft: 2512.7, editingDocId: null, priceByItem: new Map([["item-1",1256.35]]),
      priceListItemByItemId: new Map([["item-1",basePriceRow]]), resetDraftForm:vi.fn(),setDialogOpen:close,toast,onRemitoIssued,
    }));
    await expect(result.current.upsertDraftMutation.mutateAsync("ISSUE_REMITO")).resolves.toMatchObject({documentId:"doc-1",issueStatusUnknown:true,issued:false});
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
    expect(onRemitoIssued).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(false);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({title:"Documento guardado; emisión sin confirmar"}));
  });

  it.each([
    ["SAVE_DRAFT", "PRESUPUESTO", null],
    ["SEND_BUDGET", "PRESUPUESTO", "transition_document_status"],
    ["ISSUE_REMITO", "REMITO", "issue_document"],
  ] as const)("routes %s through the correct operation", async (intent, docType, rpcName) => {
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({ data: "doc-1", error: null, count: null, status: 200, statusText: "OK" }).mockResolvedValue({ data: null, error: null, count: null, status: 200, statusText: "OK" });
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1", documents: [], customers: [], technicians: [], serviceOptions: [],
      lines: [baseLine], draftForm: { ...baseDraftForm, doc_type: docType, recipient_type: "OCCASIONAL", customer_name: "Cliente ocasional" },
      totalDraft: 2512.7, editingDocId: null, priceByItem: new Map([["item-1", 1256.35]]),
      priceListItemByItemId: new Map([["item-1", basePriceRow]]), priceRoundingConfig: { enabled: false, increment: null },
      resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(),
    }));
    let outcome: unknown;
    await act(async () => { outcome = await result.current.upsertDraftMutation.mutateAsync(intent); });
    expect(outcome).toEqual({ intent, documentId: "doc-1", issued: intent === "ISSUE_REMITO", issueError: null });
    if (rpcName) expect(supabase.rpc).toHaveBeenCalledWith(rpcName, intent === "SEND_BUDGET" ? { p_document_id: "doc-1", p_target_status: "ENVIADO" } : { p_document_id: "doc-1" });
    else expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("normalizeDraftLine", () => {
  it("keeps base cost unchanged and uses rounded suggested price as initial list price", () => {
    const line = normalizeDraftLine({
      line: baseLine,
      draftForm: baseDraftForm,
      priceByItem: new Map([["item-1", 1256.35]]),
      priceListItemByItemId: new Map([["item-1", basePriceRow]]),
      priceRoundingConfig: { enabled: true, increment: 500 },
      userId: "user-1",
      nowIso: "2026-05-08T00:00:00.000Z",
    });

    expect(line.base_cost_snapshot).toBe(1000);
    expect(line.suggested_unit_price).toBe(1500);
    expect(line.unit_price).toBe(1500);
  });

  it("respects manual price overrides when normalizing", () => {
    const line = normalizeDraftLine({
      line: { ...baseLine, pricing_mode: "MANUAL_PRICE", unit_price: 1400 },
      draftForm: baseDraftForm,
      priceByItem: new Map([["item-1", 1256.35]]),
      priceListItemByItemId: new Map([["item-1", basePriceRow]]),
      priceRoundingConfig: { enabled: true, increment: 500 },
      userId: "user-1",
      nowIso: "2026-05-08T00:00:00.000Z",
    });

    expect(line.suggested_unit_price).toBe(1500);
    expect(line.unit_price).toBe(1400);
    expect(line.price_overridden_by).toBe("user-1");
  });

  it("uses active product override without rounding", () => {
    const line = normalizeDraftLine({
      line: baseLine,
      draftForm: baseDraftForm,
      priceByItem: new Map([["item-1", 2100]]),
      priceListItemByItemId: new Map([
        [
          "item-1",
          { ...basePriceRow, calculated_price: 1850, final_price_override: 2100, manual_price_enabled: true },
        ],
      ]),
      priceRoundingConfig: { enabled: true, increment: 500 },
      userId: "user-1",
      nowIso: "2026-05-16T00:00:00.000Z",
    });

    expect(line.suggested_unit_price).toBe(2100);
    expect(line.unit_price).toBe(2100);
  });
});


describe("sale unit validation", () => {
  it("rejects fractions of whole units before saving a document", async () => {
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1", documents: [], customers: [], technicians: [], serviceOptions: [],
      lines: [{ ...baseLine, quantity: 1.5 }], draftForm: { ...baseDraftForm, recipient_type: "OCCASIONAL", customer_name: "Cliente" },
      totalDraft: 1, editingDocId: null, priceByItem: new Map(), priceListItemByItemId: new Map(),
      priceRoundingConfig: { enabled: false, increment: null }, resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(),
    }));
    await expect(result.current.upsertDraftMutation.mutateAsync("SAVE_DRAFT")).rejects.toThrow("unidad entera");
  });
});


describe("budget approval and conversion", () => {
  it("creates the draft through one atomic RPC and propagates errors", async () => {
    const onRemitoCreated = vi.fn();
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1", documents: [{ id: "budget-1" } as DocRow],
      customers: [], technicians: [], serviceOptions: [], lines: [], draftForm: baseDraftForm,
      totalDraft: 0, editingDocId: null, priceByItem: new Map(), priceListItemByItemId: new Map(),
      resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(), onRemitoCreated,
    }));
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({ data: "remito-1", error: null, count: null, status: 200, statusText: "OK" });
    await expect(result.current.cloneAsRemitoMutation.mutateAsync("budget-1")).resolves.toBe("remito-1");
    expect(supabase.rpc).toHaveBeenCalledWith("approve_budget_create_remito", { p_document_id: "budget-1" });
    expect(onRemitoCreated).toHaveBeenCalledExactlyOnceWith("remito-1");
    vi.mocked(supabase.rpc).mockRejectedValueOnce(new Error("Sin permiso"));
    await expect(result.current.cloneAsRemitoMutation.mutateAsync("budget-1")).rejects.toThrow("Sin permiso");
    await expect(result.current.cloneAsRemitoMutation.mutateAsync("other-company-budget")).rejects.toThrow("ya no esta disponible");
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
    expect(onRemitoCreated).toHaveBeenCalledTimes(1);
  });

  it.each(["REMITO", "REMITO_DEVOLUCION"] as const)("offers Cash after issuing %s only when it is a sale", async (doc_type) => {
    const onRemitoIssued = vi.fn();
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1", documents: [{ id: "doc-1", doc_type, status: "BORRADOR", total: 1, origin_document_id: "original" } as DocRow],
      customers: [], technicians: [], serviceOptions: [], lines: [], draftForm: baseDraftForm,
      totalDraft: 0, editingDocId: null, priceByItem: new Map(), priceListItemByItemId: new Map(),
      resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(), onRemitoIssued,
    }));
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({ data: null, error: null, count: null, status: 200, statusText: "OK" });
    if (doc_type === "REMITO_DEVOLUCION") {
      await expect(result.current.issueMutation.mutateAsync("doc-1")).rejects.toThrow("selector de cantidades");
      expect(supabase.rpc).not.toHaveBeenCalled();
    } else {
      await act(async () => { await result.current.issueMutation.mutateAsync("doc-1"); });
    }
    expect(onRemitoIssued).toHaveBeenCalledTimes(doc_type === "REMITO" ? 1 : 0);
  });
});

describe("manual commercial budget persistence", () => {
  const free = { ...baseLine, item_id: null, sku_snapshot: "", description: "Producto de internet", pricing_mode: "MANUAL_PRICE" as const,
    quantity: 2, unit_price: 121, suggested_unit_price: 0 };
  it.each([false, true])("persists quick manual and mixed budget without stock or extra IVA (mixed: %s)", async (mixed) => {
    vi.mocked(supabase.rpc).mockReset().mockResolvedValueOnce({ data: "saved-budget", error: null, count: null, status: 200, statusText: "OK" }).mockResolvedValue({ data: null, error: null, count: null, status: 200, statusText: "OK" });
    const total = mixed ? 242 + 2512.7 : 242;
    const { result } = renderHook(() => useDocumentsMutations({ remitoWorkflow: { version: 1, can_create: true, can_edit: true, can_issue: true, can_annul: true, can_refund: true },
      currentCompanyId: "company-1", userId: "user-1", documents: [],
      customers: [], technicians: [], serviceOptions: [], lines: mixed ? [free, baseLine] : [free],
      draftForm: { ...baseDraftForm, recipient_type: "OCCASIONAL", customer_name: "Cliente ocasional", price_list_id: mixed ? "list-1" : "" },
      totalDraft: total, editingDocId: null, priceByItem: new Map(mixed ? [["item-1", 1256.35]] : []),
      priceListItemByItemId: new Map(mixed ? [["item-1", basePriceRow]] : []), priceRoundingConfig: { enabled: false, increment: null },
      resetDraftForm: vi.fn(), setDialogOpen: vi.fn(), toast: vi.fn(),
    }));
    await act(async () => { await result.current.upsertDraftMutation.mutateAsync("SEND_BUDGET"); });
    expect(supabase.rpc).toHaveBeenNthCalledWith(1, "save_document_attempt_v1", savedPayload({
      p_company_id: "company-1",
      p_header: expect.objectContaining({ total, price_list_id: mixed ? "list-1" : null, subtotal: Math.round(total / 1.21 * 100) / 100 }),
      p_lines: expect.arrayContaining([expect.objectContaining({
        item_id: null, description: "Producto de internet", quantity: 2, unit_price: 121, line_total: 242, pricing_mode: "MANUAL_PRICE",
        suggested_unit_price: 121, base_cost_snapshot: null, tax_pct: 21,
      })]),
    }));
    expect(supabase.rpc).toHaveBeenNthCalledWith(2, "transition_document_status", { p_document_id: "saved-budget", p_target_status: "ENVIADO" });
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
  });
});
