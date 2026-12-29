import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { buildServiceDocumentPrintHtml } from "@/features/services/print";
import { fetchServiceDocumentForPrint } from "@/features/services/print-resources";
import { Button } from "@/components/ui/button";

const PRINT_DELAY_MS = 250;
const PRINT_ASSET_TIMEOUT_MS = 15_000;

function PrintState({ message, onRetry, error = false }: { message: string; onRetry?: () => void; error?: boolean }) {
  return (
    <div className="p-8 space-y-3" role={error ? "alert" : "status"}>
      <p>{message}</p>
      {onRetry ? <Button type="button" onClick={onRetry}>Reintentar</Button> : null}
    </div>
  );
}

function PrintPreview({
  html,
  scope,
  printOnce,
  printAgain,
  onRetry,
}: {
  html: string;
  scope: string;
  printOnce: (scope: string) => void;
  printAgain: (scope: string) => void;
  onRetry: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [assets, setAssets] = useState<{ html: string; status: "ready" | "error" } | null>(null);
  const assetStatus = assets?.html === html ? assets.status : "loading";

  useEffect(() => {
    let active = true;
    let settled = false;
    const cleanup: Array<() => void> = [];
    const finish = (status: "ready" | "error") => {
      if (active && !settled) {
        settled = true;
        setAssets({ html, status });
      }
    };

    const images = Array.from(rootRef.current?.querySelectorAll("img") ?? []);
    const ready = images.map((img) => new Promise<void>((resolve, reject) => {
      if (img.complete) {
        if (img.naturalWidth > 0) resolve();
        else reject(new Error("Imagen no disponible"));
        return;
      }

      const onLoad = () => resolve();
      const onError = () => reject(new Error("Imagen no disponible"));
      img.addEventListener("load", onLoad, { once: true });
      img.addEventListener("error", onError, { once: true });
      cleanup.push(() => {
        img.removeEventListener("load", onLoad);
        img.removeEventListener("error", onError);
      });
    }));

    const timeout = window.setTimeout(() => finish("error"), PRINT_ASSET_TIMEOUT_MS);
    void Promise.all([...ready, document.fonts?.ready ?? Promise.resolve()])
      .then(() => finish("ready"), () => finish("error"))
      .finally(() => window.clearTimeout(timeout));

    return () => {
      active = false;
      window.clearTimeout(timeout);
      cleanup.forEach((remove) => remove());
    };
  }, [html]);

  useEffect(() => {
    if (assetStatus !== "ready") return;
    const timer = window.setTimeout(() => printOnce(scope), PRINT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [assetStatus, html, printOnce, scope]);

  if (assetStatus === "error") {
    return <PrintState error message="No se pudieron cargar todas las imágenes del documento. No se imprimió." onRetry={onRetry} />;
  }

  return (
    <>
      {assetStatus === "loading" ? <PrintState message="Preparando imágenes del documento…" /> : null}
      {/* Keep resource nodes mounted to load them, but suppress unfinished content from print. */}
      <style>{"@media print{.service-print-pending{display:none!important}}"}</style>
      <div
        ref={rootRef}
        className={assetStatus === "ready" ? undefined : "service-print-pending"}
        aria-busy={assetStatus === "loading"}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {assetStatus === "ready" ? (
        <button className="print-action" type="button" onClick={() => printAgain(scope)}>Imprimir / Guardar PDF</button>
      ) : null}
    </>
  );
}

export default function PrintServiceDocumentPage() {
  const { id } = useParams();
  const { currentCompany, user, session, loading, switchingCompany, companyRoleCodes, companyPermissionCodes, impersonationMeta } = useAuth();
  const { settings, isLoading: brandLoading, error: brandError, retry: retryBrand } = useCompanyBrand();
  const companyId = currentCompany?.id ?? null;
  const canPrint = companyRoleCodes.includes("admin") || companyPermissionCodes.includes("documents.print");
  const identity = [session?.user.id ?? "", user?.id ?? "", impersonationMeta?.impersonationId ?? ""].join(":");
  const scope = JSON.stringify([identity, companyId, id ?? null]);
  const enabled = Boolean(!loading && !switchingCompany && session && user && companyId && id && canPrint);
  const printQuery = useQuery({
    queryKey: ["service-document-print", companyId, id, identity],
    enabled,
    queryFn: () => fetchServiceDocumentForPrint(companyId!, id!),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    // Closing the browser's print dialog often restores focus. It must not refetch
    // and trigger a second automatic print of the same document.
    refetchOnWindowFocus: false,
  });

  const resources = printQuery.data;
  const html = useMemo(() => {
    if (!enabled || printQuery.isFetching || printQuery.isError || brandLoading || brandError ||
      settings.company_id !== companyId || !resources || resources.document.company_id !== companyId ||
      resources.document.id !== id) return "";
    return buildServiceDocumentPrintHtml({
      document: resources.document,
      lines: resources.lines,
      attachments: resources.attachments,
      companySettings: settings,
      forPrinting: true,
      embedded: true, // The route supplies a button only after resources have loaded.
    });
  }, [enabled, printQuery.isFetching, printQuery.isError, brandLoading, brandError, settings, companyId, id, resources]);

  const printedScopes = useRef(new Set<string>());
  const printOnce = useCallback((key: string) => {
    if (printedScopes.current.has(key)) return;
    printedScopes.current.add(key);
    window.print();
  }, []);
  const printAgain = useCallback((key: string) => {
    printedScopes.current.add(key);
    window.print();
  }, []);

  const retry = () => {
    if (brandError || settings.company_id !== companyId) retryBrand?.();
    void printQuery.refetch();
  };

  if (!id) return <PrintState error message="Documento no encontrado." />;
  if (loading || switchingCompany) return <PrintState message="Verificando empresa…" />;
  if (!companyId || !session || !user) return <PrintState error message="Seleccioná una empresa activa para consultar el documento." />;
  if (!canPrint) return <PrintState error message="No tenés permiso para imprimir documentos de esta empresa." />;
  if (printQuery.isError || brandError) {
    return <PrintState error message="No se pudo cargar el documento completo para imprimir." onRetry={retry} />;
  }
  if (printQuery.isPending || printQuery.isFetching || brandLoading) {
    return <PrintState message="Cargando documento para imprimir…" />;
  }
  if (resources === null) return <PrintState error message="Documento no encontrado en la empresa activa." />;
  if (!html) return <PrintState error message="No se pudo preparar el documento de la empresa activa." onRetry={retry} />;

  return <PrintPreview key={scope} html={html} scope={scope} printOnce={printOnce} printAgain={printAgain} onRetry={retry} />;
}
