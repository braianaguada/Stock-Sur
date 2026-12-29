import { beforeEach, describe, expect, it, vi } from "vitest";
import { offerIssuedRemitoCash } from "./offerIssuedRemitoCash";

const { from, eq, maybeSingle, rpc } = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, rpc } }));

beforeEach(() => {
  vi.clearAllMocks();
  eq.mockReturnValue({ eq, maybeSingle });
  from.mockReturnValue({ select: () => ({ eq }) });
});
const commercial = { id: "doc", doc_type: "REMITO", status: "EMITIDO", customer_kind: "GENERAL", total: 1500 };
const setup = () => ({ companyId: "company", documentId: "doc", isCurrentContext: vi.fn(() => true),
  isAlreadyRegistered: vi.fn(() => false), onOpen: vi.fn(), onError: vi.fn() });

describe("commercial offer after issue", () => {
  it.each(["GENERAL", "EMPRESA"])("offers but never registers a %s remito", async (kind) => {
    const doc = { ...commercial, customer_kind: kind };
    maybeSingle.mockResolvedValue({ data: doc, error: null });
    const opts = setup();
    await offerIssuedRemitoCash(opts);
    expect(eq.mock.calls).toEqual([["company_id", "company"], ["id", "doc"], ["status", "EMITIDO"]]);
    expect(opts.onOpen).toHaveBeenCalledWith(doc);
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each([
    { customer_kind: "INTERNO", internal_remito_type: "CUENTA_CORRIENTE" },
    { customer_kind: "INTERNO", internal_remito_type: "DESCUENTO_SUELDO" },
    { total: 0 }, { total: -5 }, { total: NaN }, { total: Infinity }, { total: null },
    { status: "BORRADOR" }, { doc_type: "REMITO_DEVOLUCION" }, { doc_type: "PRESUPUESTO" },
  ])("does not offer for %j", async (patch) => {
    maybeSingle.mockResolvedValue({ data: { ...commercial, ...patch }, error: null });
    const opts = setup();
    await offerIssuedRemitoCash(opts);
    expect(opts.onOpen).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("does not query without current authorized company or for a known registered remito", async () => {
    await offerIssuedRemitoCash({ ...setup(), companyId: null });
    await offerIssuedRemitoCash({ ...setup(), isCurrentContext: () => false });
    await offerIssuedRemitoCash({ ...setup(), isAlreadyRegistered: () => true });
    expect(from).not.toHaveBeenCalled();
  });
  it("discards delayed results when authorization/context changes or it becomes registered", async () => {
    maybeSingle.mockResolvedValue({ data: commercial, error: null });
    const opts = setup();
    opts.isCurrentContext.mockReturnValueOnce(true).mockReturnValueOnce(false);
    await offerIssuedRemitoCash(opts);
    expect(opts.onOpen).not.toHaveBeenCalled();
    const registered = setup();
    registered.isAlreadyRegistered.mockReturnValueOnce(false).mockReturnValueOnce(true);
    await offerIssuedRemitoCash(registered);
    expect(registered.onOpen).not.toHaveBeenCalled();
  });
  it("reports a scoped read error without starting a cash action", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: new Error("read failed") });
    const opts = setup();
    await offerIssuedRemitoCash(opts);
    expect(opts.onError).toHaveBeenCalledOnce();
    expect(opts.onOpen).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    const delayed = setup();
    delayed.isCurrentContext.mockReturnValueOnce(true).mockReturnValueOnce(false);
    await offerIssuedRemitoCash(delayed);
    expect(delayed.onError).not.toHaveBeenCalled();
  });
});
