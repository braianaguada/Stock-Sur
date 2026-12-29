import { useEffect, useMemo, useState } from "react";
import { CategoryBadge, InfoBadge, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmptyState } from "@/components/common/TableEmptyState";
import { getErrorMessage } from "@/lib/errors";
import { isValidCuitFormat, normalizeCuit } from "@/lib/cuit";
import type { BillingDiagnosticsResult, BillingPointOfSaleRow, BillingSettingsRow } from "../types";

type ToastFn = (toast: {
  title: string;
  description?: string;
  variant?: "default" | "destructive";
}) => void;

type BillingFiscalSettingsSectionProps = {
  settings: BillingSettingsRow[];
  pointsOfSale: BillingPointOfSaleRow[];
  isLoading: boolean;
  onSaveSettings: (input: {
    isEnabled: boolean;
    issuerTaxId: string;
    issuerName: string;
    issuerTaxCondition: string;
    notes: string;
  }, callbacks: { onSuccess: () => void; onError: (error: unknown) => void }) => void;
  onCreatePointOfSale: (input: {
    pointOfSale: number;
    description: string;
    isEnabled: boolean;
  }, callbacks: { onSuccess: () => void; onError: (error: unknown) => void }) => void;
  onUpdatePointOfSale: (input: {
    id: string;
    description: string;
    isEnabled: boolean;
  }, callbacks: { onSuccess: () => void; onError: (error: unknown) => void }) => void;
  savingSettings: boolean;
  creatingPointOfSale: boolean;
  updatingPointOfSale: boolean;
  toast: ToastFn;
  canEdit: boolean;
  diagnostics?: BillingDiagnosticsResult | null;
  diagnosticsLoading?: boolean;
  onPreflight?: () => void;
  preflightPending?: boolean;
};

type PointForm = Record<string, { description: string; isEnabled: boolean }>;

const CREDENTIALS_LABEL: Record<BillingSettingsRow["credentials_status"], string> = {
  NOT_CONFIGURED: "Pendiente",
  CONFIGURED: "Configuradas",
  ERROR: "Con error",
};

export function BillingFiscalSettingsSection({
  settings,
  pointsOfSale,
  isLoading,
  onSaveSettings,
  onCreatePointOfSale,
  onUpdatePointOfSale,
  savingSettings,
  creatingPointOfSale,
  updatingPointOfSale,
  toast,
  canEdit,
  diagnostics,
  diagnosticsLoading = false,
  onPreflight,
  preflightPending = false,
}: BillingFiscalSettingsSectionProps) {
  const devSettings = useMemo(
    () => settings.find((setting) => setting.provider === "ARCA_DIRECT" && setting.environment === "dev") ?? null,
    [settings],
  );
  const [settingsForm, setSettingsForm] = useState({
    isEnabled: false,
    issuerTaxId: "",
    issuerName: "",
    issuerTaxCondition: "",
    notes: "",
  });
  const [newPoint, setNewPoint] = useState({ pointOfSale: "", description: "", isEnabled: true });
  const [pointForms, setPointForms] = useState<PointForm>({});
  const [issuerTaxIdError, setIssuerTaxIdError] = useState("");

  useEffect(() => {
    setSettingsForm({
      isEnabled: Boolean(devSettings?.is_enabled),
      issuerTaxId: devSettings?.issuer_tax_id ?? "",
      issuerName: devSettings?.issuer_name ?? "",
      issuerTaxCondition: devSettings?.issuer_tax_condition ?? "",
      notes: devSettings?.notes ?? "",
    });
  }, [devSettings?.id, devSettings?.is_enabled, devSettings?.issuer_tax_id, devSettings?.issuer_name, devSettings?.issuer_tax_condition, devSettings?.notes]);

  useEffect(() => {
    setPointForms((current) => {
      const next: PointForm = {};
      for (const point of pointsOfSale) {
        next[point.id] = current[point.id] ?? {
          description: point.description ?? "",
          isEnabled: point.is_enabled,
        };
      }
      return next;
    });
  }, [pointsOfSale]);

  const saveSettings = () => {
    const normalizedIssuerTaxId = normalizeCuit(settingsForm.issuerTaxId);
    if (!isValidCuitFormat(settingsForm.issuerTaxId)) {
      setIssuerTaxIdError("El CUIT emisor debe tener 11 dígitos.");
      return;
    }

    setIssuerTaxIdError("");
    onSaveSettings({ ...settingsForm, issuerTaxId: normalizedIssuerTaxId }, {
      onSuccess: () => {
        toast({
          title: "Configuracion fiscal guardada",
          description: "No se guardaron secretos en la base ni en el frontend.",
        });
      },
      onError: (error) => {
        toast({
          title: "No se pudo guardar la configuracion fiscal",
          description: getErrorMessage(error),
          variant: "destructive",
        });
      },
    });
  };

  const createPoint = () => {
    const pointOfSale = Number(newPoint.pointOfSale);
    onCreatePointOfSale({
      pointOfSale,
      description: newPoint.description,
      isEnabled: newPoint.isEnabled,
    }, {
      onSuccess: () => {
        setNewPoint({ pointOfSale: "", description: "", isEnabled: true });
        toast({
          title: "Punto de venta creado",
          description: "Punto de venta guardado; la emisión requiere homologación configurada.",
        });
      },
      onError: (error) => {
        toast({
          title: "No se pudo crear el punto de venta",
          description: getErrorMessage(error),
          variant: "destructive",
        });
      },
    });
  };

  const updatePoint = (point: BillingPointOfSaleRow) => {
    const form = pointForms[point.id] ?? { description: "", isEnabled: point.is_enabled };
    onUpdatePointOfSale({
      id: point.id,
      description: form.description,
      isEnabled: form.isEnabled,
    }, {
      onSuccess: () => {
        toast({
          title: "Punto de venta actualizado",
          description: `Punto ${point.point_of_sale} guardado.`,
        });
      },
      onError: (error) => {
        toast({
          title: "No se pudo actualizar el punto de venta",
          description: getErrorMessage(error),
          variant: "destructive",
        });
      },
    });
  };

  return (
    <Card id="billing-fiscal-settings" className="border-primary/8 shadow-[var(--shadow-xs)]">
      <CardHeader>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle>Configuracion fiscal ARCA directo dev</CardTitle>
            <CardDescription>
              Datos no secretos y puntos de venta para homologacion. Los tokens y certificados viven en secretos del servidor Vercel Preview.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge tone={settingsForm.isEnabled ? "success" : "muted"}>
              {settingsForm.isEnabled ? "Interna activa" : "Interna apagada"}
            </StatusBadge>
            <InfoBadge>Proveedor ARCA directo</InfoBadge>
            <InfoBadge>Ambiente dev</InfoBadge>
            <CategoryBadge>WSFE</CategoryBadge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-3 text-sm md:grid-cols-3">
          <div className="rounded-lg border bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">Estado credenciales</p>
            <p className="mt-1 font-medium">{CREDENTIALS_LABEL[devSettings?.credentials_status ?? "NOT_CONFIGURED"]}</p>
            <p className="mt-1 text-xs text-muted-foreground">La comprobación se realiza en el servidor.</p>
          </div>
          <div className="rounded-lg border bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">Secretos</p>
            <p className="mt-1 font-medium">No visibles</p>
            <p className="mt-1 text-xs text-muted-foreground">Los tokens y certificados no se almacenan aca.</p>
          </div>
          <div className="rounded-lg border bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">Alcance</p>
            <p className="mt-1 font-medium">Factura B dev</p>
            <p className="mt-1 text-xs text-muted-foreground">No se habilita produccion desde esta pantalla.</p>
          </div>
        </div>

        <div className="rounded-lg border bg-muted/20 p-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="font-semibold">Estado de configuracion</h3>
            </div>
            <StatusBadge
              tone={diagnosticsLoading ? "info" : diagnostics?.edgeFunctionAvailable ? "success" : "warning"}
            >
              {diagnosticsLoading ? "Verificando" : diagnostics?.edgeFunctionAvailable ? "Servidor OK" : "Sin diagnostico"}
            </StatusBadge>
          </div>
          <div className="mt-4 grid gap-2 text-sm md:grid-cols-2 xl:grid-cols-4">
            {[
              ["Facturacion interna", diagnostics?.billingEnabled ?? settingsForm.isEnabled],
              ["Proveedor ARCA directo", (diagnostics?.provider ?? "ARCA_DIRECT") === "ARCA_DIRECT"],
              ["Environment dev", (diagnostics?.environment ?? "dev") === "dev"],
              ["CUIT emisor valido", diagnostics?.issuerTaxIdValid ?? isValidCuitFormat(settingsForm.issuerTaxId)],
              ["POS dev habilitado", diagnostics?.posConfigured ?? pointsOfSale.some((point) => point.is_enabled)],
              ["Certificado y cifrado del servidor", diagnostics?.credentialsConfigured ?? false],
              ["Conexión verificada (24 h)", diagnostics?.preflightReady ?? false],
              ["Listo para homologación", diagnostics?.emissionReady ?? false],
            ].map(([label, ok]) => (
              <div key={String(label)} className="flex items-center justify-between gap-3 rounded-md border bg-background px-3 py-2">
                <span>{label}</span>
                <StatusBadge tone={ok ? "success" : "warning"}>{ok ? "OK" : "Pendiente"}</StatusBadge>
              </div>
            ))}
          </div>
          {canEdit && onPreflight ? <Button type="button" variant="outline" className="mt-3" disabled={preflightPending || !diagnostics?.credentialsConfigured || !diagnostics?.posConfigured} onClick={onPreflight}>{preflightPending ? "Verificando conexión..." : "Probar conexión ARCA (sin emitir)"}</Button> : null}
          {diagnostics?.lastAuthorizedAt || diagnostics?.lastErrorAt ? (
            <div className="mt-3 grid gap-2 text-xs text-muted-foreground md:grid-cols-2">
              <p>Ultima autorizacion dev: {diagnostics.lastAuthorizedAt ?? "Sin autorizaciones"}</p>
              <p>Ultimo error dev: {diagnostics.lastErrorAt ? `${diagnostics.lastErrorAt} - ${diagnostics.lastErrorMessage ?? "sin detalle"}` : "Sin errores"}</p>
            </div>
          ) : null}
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-2">
            <Label htmlFor="billing-issuer-tax-id">CUIT emisor</Label>
            <Input
              id="billing-issuer-tax-id"
              value={settingsForm.issuerTaxId}
              onChange={(event) => {
                setIssuerTaxIdError("");
                setSettingsForm((current) => ({ ...current, issuerTaxId: event.target.value }));
              }}
              placeholder="Ingrese CUIT emisor"
              disabled={!canEdit}
            />
            {issuerTaxIdError ? <p className="text-xs text-destructive">{issuerTaxIdError}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="billing-issuer-name">Razon social</Label>
            <Input
              id="billing-issuer-name"
              value={settingsForm.issuerName}
              onChange={(event) => setSettingsForm((current) => ({ ...current, issuerName: event.target.value }))}
              placeholder="Opcional"
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="billing-issuer-tax-condition">Condicion IVA</Label>
            <Input
              id="billing-issuer-tax-condition"
              value={settingsForm.issuerTaxCondition}
              onChange={(event) => setSettingsForm((current) => ({ ...current, issuerTaxCondition: event.target.value }))}
              placeholder="Opcional"
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="billing-settings-notes">Notas internas</Label>
            <Input
              id="billing-settings-notes"
              value={settingsForm.notes}
              onChange={(event) => setSettingsForm((current) => ({ ...current, notes: event.target.value }))}
              placeholder="Sin secretos"
              disabled={!canEdit}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t pt-4 md:flex-row md:items-center md:justify-between">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={settingsForm.isEnabled}
              onCheckedChange={(checked) => setSettingsForm((current) => ({ ...current, isEnabled: checked === true }))}
              disabled={!canEdit}
            />
            Facturacion interna habilitada
          </label>
          {canEdit ? (
            <Button type="button" onClick={saveSettings} disabled={savingSettings || isLoading}>
              {savingSettings ? "Guardando..." : "Guardar configuracion"}
            </Button>
          ) : null}
        </div>

        {canEdit ? <div className="space-y-3 border-t pt-5">
          <div>
            <h3 className="font-semibold">Puntos de venta</h3>
            <p className="text-sm text-muted-foreground">Cada punto se usa con ambiente dev y afip_ws wsfe.</p>
          </div>

          <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 md:grid-cols-[140px_minmax(0,1fr)_auto_auto] md:items-end">
            <div className="space-y-2">
              <Label htmlFor="billing-new-pos">Punto</Label>
              <Input
                id="billing-new-pos"
                inputMode="numeric"
                type="number"
                min={1}
                value={newPoint.pointOfSale}
                onChange={(event) => setNewPoint((current) => ({ ...current, pointOfSale: event.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="billing-new-pos-description">Descripcion</Label>
              <Input
                id="billing-new-pos-description"
                value={newPoint.description}
                onChange={(event) => setNewPoint((current) => ({ ...current, description: event.target.value }))}
                placeholder="Mostrador, caja principal..."
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <Checkbox
                checked={newPoint.isEnabled}
                onCheckedChange={(checked) => setNewPoint((current) => ({ ...current, isEnabled: checked === true }))}
              />
              Activo
            </label>
            <Button type="button" onClick={createPoint} disabled={creatingPointOfSale}>
              {creatingPointOfSale ? "Creando..." : "Crear"}
            </Button>
          </div>

          <div className="min-w-0 rounded-lg border border-border/70">
          <Table tableId="billing-points" pattern="editor" keyboardScroll className="min-w-[720px]">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Punto</TableHead>
                <TableHead scope="col">Ambiente</TableHead>
                <TableHead scope="col">AFIP WS</TableHead>
                <TableHead scope="col">Descripción</TableHead>
                <TableHead scope="col">Estado</TableHead>
                <TableHead scope="col" className="text-right">Acción</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableEmptyState colSpan={6} variant="loading" title="Cargando puntos de venta..." />
              ) : pointsOfSale.length === 0 ? (
                <TableEmptyState colSpan={6} title="No hay puntos de venta configurados para ARCA directo dev." />
              ) : pointsOfSale.map((point) => {
                const form = pointForms[point.id] ?? { description: point.description ?? "", isEnabled: point.is_enabled };
                return (
                  <TableRow key={point.id}>
                    <TableCell className="font-semibold tabular-nums">{point.point_of_sale}</TableCell>
                    <TableCell><CategoryBadge>dev</CategoryBadge></TableCell>
                    <TableCell>wsfe</TableCell>
                    <TableCell>
                      <Input
                        aria-label={`Descripción del punto de venta ${point.point_of_sale}`}
                        value={form.description}
                        onChange={(event) => setPointForms((current) => ({
                          ...current,
                          [point.id]: { ...form, description: event.target.value },
                        }))}
                      />
                    </TableCell>
                    <TableCell>
                      <label className="flex items-center gap-2">
                        <Checkbox
                          aria-label={`Estado del punto de venta ${point.point_of_sale}`}
                          checked={form.isEnabled}
                          onCheckedChange={(checked) => setPointForms((current) => ({
                            ...current,
                            [point.id]: { ...form, isEnabled: checked === true },
                          }))}
                        />
                        <StatusBadge tone={form.isEnabled ? "success" : "muted"}>
                          {form.isEnabled ? "Activo" : "Inactivo"}
                        </StatusBadge>
                      </label>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-11 sm:min-h-9"
                        onClick={() => updatePoint(point)}
                        disabled={updatingPointOfSale}
                      >
                        Guardar
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>
        </div> : null}
      </CardContent>
    </Card>
  );
}
