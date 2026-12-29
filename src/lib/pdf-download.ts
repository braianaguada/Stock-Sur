import { supabaseAuth, IMPERSONATION_ACCESS_TOKEN_STORAGE_KEY } from "@/integrations/supabase/client";

type PdfProof =
  | { mode: "authenticated"; kind: "document" | "service" | "purchase_order"; documentId: string }
  | { mode: "public"; kind: "document" | "service"; token: string };

type SaveFilePickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
      abort?: () => Promise<void>;
    }>;
  }>;
};

export type PdfSaveTarget = {
  fileName: string;
  handle: Awaited<ReturnType<NonNullable<SaveFilePickerWindow["showSaveFilePicker"]>>> | null;
};

function normalizePdfFileName(fileName: string) {
  const base = fileName.replace(/\.pdf$/i, "").trim() || "documento";
  return `${base}.pdf`;
}

async function getAuthorizationHeader() {
  const impersonationToken = sessionStorage.getItem(IMPERSONATION_ACCESS_TOKEN_STORAGE_KEY);
  if (impersonationToken) return `Bearer ${impersonationToken}`;
  const { data } = await supabaseAuth.auth.getSession();
  return data.session?.access_token ? `Bearer ${data.session.access_token}` : null;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function choosePdfSaveTarget(fileName: string): Promise<PdfSaveTarget> {
  const normalizedFileName = normalizePdfFileName(fileName);
  // Downloads go through the browser's own download manager. This also
  // respects the user's browser-level "ask where to save" preference.
  return { fileName: normalizedFileName, handle: null };
}

export type PdfSaveResult = { fileName: string; method: "saved" | "downloaded"; blob: Blob };

export async function savePrintHtmlAsPdf(params: {
  html: string;
  fileName: string;
  proof: PdfProof;
  target?: PdfSaveTarget;
  isCurrent?: () => boolean;
}) {
  const target = params.target ?? await choosePdfSaveTarget(params.fileName);
  const { fileName, handle } = target;
  const assertCurrent = () => { if (params.isCurrent && !params.isCurrent()) throw new DOMException("La sesión cambió.", "AbortError"); };
  assertCurrent();

  const headers: Record<string, string> = { "content-type": "application/json" };
  if (params.proof.mode === "authenticated") {
    const authorization = await getAuthorizationHeader();
    if (!authorization) throw new Error("Tu sesión venció. Volvé a iniciar sesión.");
    headers.authorization = authorization;
  }

  assertCurrent();
  const response = await fetch("/api/render-pdf", {
    method: "POST",
    headers,
    body: JSON.stringify({ html: params.html, fileName, proof: params.proof }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(payload?.error ?? "No se pudo generar el PDF.");
  }

  if (!/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) throw new Error("El servidor no devolvió un archivo PDF válido.");
  const blob = await response.blob();
  assertCurrent();
  if (blob.size === 0) throw new Error("El PDF generado está vacío.");
  if (!handle) {
    downloadBlob(blob, fileName);
    return { fileName, method: "downloaded", blob } satisfies PdfSaveResult;
  }

  const writable = await handle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
    return { fileName, method: "saved", blob } satisfies PdfSaveResult;
  } catch (error) {
    await writable.abort?.();
    throw error;
  }
}
