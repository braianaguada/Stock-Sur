import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchServiceDocumentForPrint } from "./print-resources";

const mocks = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; operation: string; args: unknown[] }>,
  header: [] as unknown[],
  lines: [] as unknown[],
  attachments: [] as unknown[],
  errors: {} as Record<string, unknown>,
  sign: vi.fn(),
}));
vi.mock("./api", () => ({ createServiceAttachmentSignedUrl: mocks.sign }));
vi.mock("./db", () => ({
  serviceDb: {
    from(table: string) {
      const trace = (operation: string, args: unknown[]) => mocks.calls.push({ table, operation, args });
      trace("from", []);
      const rows = () => table === "service_documents" ? mocks.header : table === "service_document_lines" ? mocks.lines : mocks.attachments;
      const builder = {
        select(...args: unknown[]) { trace("select", args); return builder; },
        eq(...args: unknown[]) { trace("eq", args); return builder; },
        order(...args: unknown[]) { trace("order", args); return builder; },
        limit(size: number) { trace("limit", [size]); return Promise.resolve({ data: rows().slice(0, size), error: mocks.errors[table] ?? null }); },
        range(from: number, to: number) { trace("range", [from, to]); return Promise.resolve({ data: rows().slice(from, to + 1), error: mocks.errors[table] ?? null }); },
      };
      return builder;
    },
  },
}));

beforeEach(() => {
  mocks.calls.length = 0;
  mocks.header = [{ id: "doc-a", company_id: "company-a" }];
  mocks.lines = [];
  mocks.attachments = [];
  mocks.errors = {};
  mocks.sign.mockReset().mockImplementation(attachment => ({ ...attachment, signed_url: "https://example.invalid/image.png" }));
});

function filters(table: string) {
  return mocks.calls.filter(call => call.table === table && call.operation === "eq").map(call => call.args);
}

describe("fetchServiceDocumentForPrint", () => {
  it("loads only a verified company document and all paginated lines and included attachments", async () => {
    mocks.lines = Array.from({ length: 1002 }, (_, i) => ({ id: `line-${i}`, sort_order: i }));
    mocks.attachments = [{ id: "img-a", include_in_print: true }, { id: "img-b", include_in_print: true }];
    const result = await fetchServiceDocumentForPrint("company-a", "doc-a");
    expect(result?.lines).toHaveLength(1002);
    expect(result?.attachments).toHaveLength(2);
    expect(result?.attachments.every(attachment => Boolean(attachment.signed_url))).toBe(true);
    expect(filters("service_documents")).toContainEqual(["company_id", "company-a"]);
    expect(filters("service_documents")).toContainEqual(["id", "doc-a"]);
    expect(filters("service_document_lines")).toContainEqual(["document_id", "doc-a"]);
    expect(filters("service_document_attachments")).toContainEqual(["company_id", "company-a"]);
    expect(filters("service_document_attachments")).toContainEqual(["service_document_id", "doc-a"]);
    expect(filters("service_document_attachments")).toContainEqual(["include_in_print", true]);
    expect(mocks.calls.filter(call => call.table === "service_document_lines" && call.operation === "range").map(call => call.args)).toEqual([[0, 999], [1000, 1999]]);
    expect(new Set(mocks.calls.map(call => call.table))).toEqual(new Set(["service_documents", "service_document_lines", "service_document_attachments"]));
    // Avoid passing index as the signed-url expiry argument.
    expect(mocks.sign.mock.calls.every(args => args.length === 1)).toBe(true);
  });

  it.each([{ header: [] }, { header: [{ id: "doc-a", company_id: "other" }] }, { header: [{ id: "doc-b", company_id: "company-a" }] }])("stops before related queries when the requested company document is absent: $header", async ({ header }) => {
    mocks.header = header;
    expect(await fetchServiceDocumentForPrint("company-a", "doc-a")).toBeNull();
    expect(new Set(mocks.calls.map(call => call.table))).toEqual(new Set(["service_documents"]));
  });

  it.each(["service_documents", "service_document_lines", "service_document_attachments"])("rejects failure from %s instead of returning incomplete data", async table => {
    mocks.errors[table] = new Error("service unavailable");
    await expect(fetchServiceDocumentForPrint("company-a", "doc-a")).rejects.toThrow("service unavailable");
  });

  it("rejects unavailable signed URLs rather than omitting included attachments", async () => {
    mocks.attachments = [{ id: "img-a", include_in_print: true }];
    mocks.sign.mockResolvedValue({ id: "img-a", signed_url: null });
    await expect(fetchServiceDocumentForPrint("company-a", "doc-a")).rejects.toThrow("No se pudo cargar una imagen");
  });
});
