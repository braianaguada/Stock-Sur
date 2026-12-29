import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { DEFAULT_COMPANY_SETTINGS } from "@/contexts/company-brand-context";
import { usePublicDocument } from "@/features/documents/hooks/usePublicDocument";
import { vatDisplayFromSearch } from "@/features/documents/lib/presentation";
import { buildDocumentPrintHtml } from "@/features/documents/print";
import { DocumentArticle } from "@/features/documents/components/DocumentArticle";
import { DOC_LABEL } from "@/features/documents/constants";
import { formatNumber } from "@/features/documents/utils";
import { savePrintHtmlAsPdf } from "@/lib/pdf-download";

export default function PublicDocumentPage() {
  const { token } = useParams();
  const [searchParams] = useSearchParams();
  const query = usePublicDocument(token ?? null);
  const payload = query.data;
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex,nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  if (query.isLoading) return <PublicMessage title="Cargando documento..." />;
  if (query.isError) return <PublicMessage title="No se pudo cargar el documento" onRetry={() => void query.refetch()} />;
  if (!payload || payload.status === "not_found") return <PublicMessage title="Documento no encontrado" />;
  if (payload.status === "revoked") return <PublicMessage title="Este documento ya no está disponible" />;
  if (payload.status === "expired") return <PublicMessage title="Este link expiró" />;
  // Defence in depth if an older database still exposes an internal link.
  if (payload.document.customer_kind === "INTERNO" || payload.document.internal_remito_type === "MATERIALES_TRABAJO") {
    return <PublicMessage title="Este documento ya no está disponible" />;
  }

  const article = {
    document: payload.document,
    lines: payload.lines,
    technicianName: payload.technician_name,
    registeredCustomer: payload.registered_customer,
    companySettings: { ...DEFAULT_COMPANY_SETTINGS, app_name: "", legal_name: null, document_tagline: null, ...payload.company },
    vatDisplay: vatDisplayFromSearch(searchParams),
  };
  const label = DOC_LABEL[payload.document.doc_type];
  const documentNumber = formatNumber(payload.document.document_number, payload.document.point_of_sale);
  const savePdf = async () => {
    setSaveError(null);
    setIsSaving(true);
    try {
      await savePrintHtmlAsPdf({
        html: buildDocumentPrintHtml(article),
        fileName: `${label}-${documentNumber}.pdf`,
        proof: { mode: "public", kind: "document", token: token ?? "" },
      });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setSaveError(error instanceof Error ? error.message : "No se pudo descargar el PDF.");
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100">
      <div className="sticky top-0 z-20 border-b bg-white px-3 py-3 shadow-sm print:hidden sm:px-5">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 break-words text-sm font-semibold text-slate-950">{label} {documentNumber}</p>
          <Button className="min-h-11" onClick={() => void savePdf()} disabled={isSaving}>
            <Download className="mr-2 h-4 w-4" /> {isSaving ? "Generando..." : "Descargar PDF"}
          </Button>
        </div>
        {saveError && <p role="alert" className="mx-auto mt-2 max-w-4xl text-sm text-red-700">{saveError}</p>}
      </div>
      <div className="mx-auto max-w-4xl min-w-0 px-2 py-4 sm:px-4 sm:py-6">
        <DocumentArticle {...article} />
      </div>
    </main>
  );
}

function PublicMessage({ title, onRetry }: { title: string; onRetry?: () => void }) {
  return <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6"><section className="space-y-4 rounded-xl border bg-white px-6 py-5 text-center shadow-sm"><h1 className="text-lg font-semibold text-slate-950">{title}</h1>{onRetry ? <Button onClick={onRetry}>Reintentar</Button> : null}</section></main>;
}
