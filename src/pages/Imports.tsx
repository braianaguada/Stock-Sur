import { useEffect } from "react";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, Check, Upload } from "lucide-react";
import { ImportsPreviewTable } from "@/features/imports/components/ImportsPreviewTable";
import { useImportsFlow } from "@/features/imports/hooks/useImportsFlow";
import { StatusBadge } from "@/components/common/VisualSystem";
import { PageContainer, PageHeader } from "@/components/ui/page";

export default function ImportsPage() {
  const { currentCompany } = useAuth();
  return <AppLayout><ImportWorkspace key={currentCompany?.id ?? "no-company"} /></AppLayout>;
}

function ImportWorkspace() {
  const { currentCompany, companyRoleCodes, companyPermissionCodes } = useAuth();
  const { toast } = useToast();
  const canCreateImports =
    companyRoleCodes.includes("admin") || companyPermissionCodes.includes("imports.create");
  const {
    goPreview,
    handleFileUpload,
    headers,
    importMutation,
    mapping,
    notes,
    previewData,
    priceLists,
    reset,
    selectedPriceListId,
    setMapping,
    setNotes,
    setSelectedPriceListId,
    setStep,
    step,
    validRows,
    isReading, fileError, fileName, progress, result, hasStartedWrite,
    nonEmptyCount, issues, emptyCount, priceListsQuery, selectedPriceListStillExists,
  } = useImportsFlow({
    currentCompanyId: currentCompany?.id ?? null,
    toast,
  });
  useEffect(() => {
    if (!hasStartedWrite && !importMutation.isPending) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasStartedWrite, importMutation.isPending]);

  const currentStep = ["upload", "map", "preview", "done"].indexOf(step);

  return (
    <PageContainer archetype="workspace" className="page-shell">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para importar archivos y generar nuevas versiones de listas." />
        ) : null}
        <PageHeader
          eyebrow="Carga masiva"
          title="Importaciones"
          variant="workspace"
          meta={[
            "Archivo",
            "Mapeo",
            "Validacion",
            "Resultado",
          ].map((label, index) => (
            <StatusBadge key={label} tone={index < currentStep ? "success" : index === currentStep ? "warning" : "muted"}>
              {index + 1}. {label}
            </StatusBadge>
          ))}
        />

        {currentCompany && !canCreateImports ? (
          <CompanyAccessNotice description="Tu usuario puede ver importaciones, pero no crear nuevas versiones. Pedile a un administrador acceso de edicion para continuar." />
        ) : null}

        {step === "upload" && canCreateImports && currentCompany ? (
          <Card className="border-border/70 shadow-none">
            <CardHeader>
              <CardTitle>Archivo y destino</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
              <div className="space-y-5">
                <div className="space-y-2">
                <Label htmlFor="import-price-list">Lista de precios *</Label>
                <Select value={selectedPriceListId} onValueChange={setSelectedPriceListId}>
                  <SelectTrigger id="import-price-list" disabled={priceListsQuery.isLoading || priceListsQuery.isError || isReading}><SelectValue placeholder="Seleccionar lista" /></SelectTrigger>
                  <SelectContent>
                    {priceLists.map((priceList) => (
                      <SelectItem key={priceList.id} value={priceList.id}>{priceList.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {priceListsQuery.isError && <div role="alert" className="text-sm text-destructive">No se pudieron cargar las listas. <Button type="button" variant="link" onClick={() => priceListsQuery.refetch()}>Reintentar</Button></div>}
                {priceListsQuery.isLoading && <p role="status" className="text-sm text-muted-foreground">Cargando listas…</p>}
                {!priceListsQuery.isLoading && !priceListsQuery.isError && priceLists.length === 0 && <p className="text-sm text-muted-foreground">Creá una lista de precios para continuar.</p>}
                </div>
                <div className="space-y-2">
                <Label htmlFor="import-notes">Notas (opcional)</Label>
                <Input id="import-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Ej: Lista marzo 2026" />
                </div>
              </div>
              <div className="flex min-h-52 flex-col justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 p-6 text-center sm:p-8" onDragOver={event => event.preventDefault()} onDrop={event => {
                event.preventDefault();
                const file = event.dataTransfer.files[0];
                if (file && selectedPriceListStillExists && !isReading) void handleFileUpload(file);
              }}>
                <Upload className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                <p className="mb-3 text-sm text-muted-foreground">Arrastra o selecciona un archivo CSV/XLSX</p>
                <Input aria-label="Archivo de importación" type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" disabled={!selectedPriceListStillExists || isReading} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void handleFileUpload(file); }} className="mx-auto max-w-xs" />
                {!selectedPriceListStillExists && <p className="mt-2 text-sm text-muted-foreground">Elegí primero la lista de destino.</p>}
                {isReading && <p role="status" className="mt-2 text-sm">Leyendo {fileName}…</p>}
                {fileError && <p role="alert" className="mt-2 text-sm text-destructive">{fileError}</p>}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {step === "map" && canCreateImports ? (
          <Card className="border-border/70 shadow-none">
            <CardHeader>
              <CardTitle>Mapeo de columnas</CardTitle>
              <CardDescription>{nonEmptyCount} filas con datos en {fileName}. Indicá qué columna corresponde a cada dato.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="import-supplier-code">Codigo proveedor (opcional)</Label>
                  <Select value={mapping.supplier_code} onValueChange={(value) => setMapping({ ...mapping, supplier_code: value })}>
                    <SelectTrigger id="import-supplier-code"><SelectValue placeholder="No mapear" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No mapear</SelectItem>
                      {headers.map((header) => <SelectItem key={header} value={header}>{header}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="import-description">Descripcion *</Label>
                  <Select value={mapping.description} onValueChange={(value) => setMapping({ ...mapping, description: value })}>
                    <SelectTrigger id="import-description"><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                    <SelectContent>{headers.map((header) => <SelectItem key={header} value={header}>{header}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="import-price">Precio *</Label>
                  <Select value={mapping.price} onValueChange={(value) => setMapping({ ...mapping, price: value })}>
                    <SelectTrigger id="import-price"><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                    <SelectContent>{headers.map((header) => <SelectItem key={header} value={header}>{header}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
            <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t bg-card/95 px-4 py-4 backdrop-blur sm:px-6">
                <Button variant="outline" onClick={() => setStep("upload")}><ArrowLeft className="mr-2 h-4 w-4" />Volver</Button>
                <Button onClick={goPreview}>Previsualizar</Button>
            </div>
          </Card>
        ) : null}

        {step === "preview" && canCreateImports ? (
          <Card className="min-w-0 border-border/70 shadow-none">
            <CardHeader>
              <CardTitle>Validacion previa</CardTitle>
              <CardDescription>{validRows.length} válidas · {issues.length} con errores · {emptyCount} vacías. Se importarán únicamente las filas válidas de la lista seleccionada.</CardDescription>
            </CardHeader>
            <CardContent className="max-h-[60vh] overflow-auto p-0">
              <ImportsPreviewTable rows={previewData} />
              {issues.length > 0 && <div className="space-y-2 border-t p-4" role="alert">
                <h3 className="font-medium">Filas excluidas ({issues.length})</h3>
                <p className="text-sm text-muted-foreground">Corregí el archivo si querés incluirlas. Los números corresponden a las filas detectadas a partir del encabezado.</p>
                <ul className="max-h-40 overflow-auto text-sm">{issues.map(issue => <li key={issue.row} className="border-b py-2">Fila {issue.row}: {issue.description || "Sin descripción"} · {issue.reason} {issue.price ? `(${issue.price})` : ""}</li>)}</ul>
              </div>}
              {progress && <div role="status" className="space-y-2 border-t p-4">
                <p className="text-sm">Filas enviadas y confirmadas: {progress.completed} de {progress.total}</p>
                <progress className="w-full" value={progress.completed} max={progress.total} />
              </div>}
              {importMutation.isError && <div role="alert" className="border-t p-4 text-sm text-destructive">
                No se pudo confirmar la importación. {hasStartedWrite ? "No cambies el archivo ni salgas de esta pantalla: reintentá el mismo intento sin duplicar filas." : "No se creó una nueva versión. Revisá la conexión y volvé a intentar."}
              </div>}
            </CardContent>
            <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t bg-card/95 px-4 py-4 backdrop-blur sm:px-6">
                <Button variant="outline" disabled={importMutation.isPending || hasStartedWrite} onClick={() => setStep("map")}><ArrowLeft className="mr-2 h-4 w-4" />Volver</Button>
                <Button onClick={() => importMutation.mutate()} disabled={importMutation.isPending || validRows.length === 0}>
                  {importMutation.isPending ? "Importando..." : importMutation.isError ? "Reintentar importación" : `Importar ${validRows.length} filas válidas`}
                </Button>
            </div>
          </Card>
        ) : null}

        {step === "done" && canCreateImports ? (
          <Card className="border-border/70 shadow-none">
            <CardContent className="space-y-4 py-12 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
                <Check className="h-8 w-8 text-green-600" />
              </div>
              <h2 className="text-xl font-bold">Importacion completada</h2>
              <p className="text-muted-foreground">{result?.total ?? 0} filas confirmadas · {result?.matched ?? 0} vinculadas · {(result?.total ?? 0) - (result?.matched ?? 0)} pendientes de vinculación. Revisá los pendientes en la sección correspondiente.</p>
              <Button onClick={reset}>Nueva importacion</Button>
            </CardContent>
          </Card>
        ) : null}
    </PageContainer>
  );
}
