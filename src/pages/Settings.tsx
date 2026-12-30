import { AppLayout } from "@/components/AppLayout";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { DataState } from "@/components/common/DataState";
import { StatusBadge } from "@/components/common/VisualSystem";
import { canManageBillingSettings, canViewSettings, canManageUsers } from "@/lib/permissions";
import { useToast } from "@/hooks/use-toast";
import { useSettingsManagement } from "@/features/settings/hooks/useSettingsManagement";
import { BillingFiscalSettingsSection } from "@/features/billing/components/BillingFiscalSettingsSection";
import { useBillingActions } from "@/features/billing/hooks/useBillingActions";
import { useBillingDiagnostics, useBillingPointsOfSale, useBillingSettings } from "@/features/billing/hooks/useBillingData";
import { billingFeatureEnabled } from "@/lib/features";
import { uxAnalyticsBuildEnabled } from "@/features/ux-analytics/gate";
import { UxAnalyticsPanel } from "@/features/ux-analytics/UxAnalyticsPanel";

const SECTION_LABELS = {
  "company-settings": "Identidad y empresa",
  "operation-settings": "Operación",

  "service-settings": "Servicios",
  "brand-settings": "Apariencia",
  "fiscal-settings": "Fiscal",
} as const;
type SettingsSection = keyof typeof SECTION_LABELS;

export default function SettingsPage() {
  const { currentCompany, user, actorUser, impersonationMeta } = useAuth();
  const key = [currentCompany?.id, user?.id, actorUser?.id, impersonationMeta?.impersonationId].join(":");
  return <SettingsWorkspace key={key} />;
}

function SettingsWorkspace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [discardOpen, setDiscardOpen] = useState(false);
  const { roles, currentCompany, companyRoleCodes, companyPermissionCodes, isImpersonating } = useAuth();
  const { toast } = useToast();
  const {
    canManage,
    form,
    isLoading,
    ready,
    error,
    retry,
    dirty,
    conflict,
    validationError,
    restore,
    logoPreview,
    onLogoChange,
    removeLogo,
    previewTheme,
    saveMutation,
    setForm,
    setThemePreset,
    themePreset,
  } = useSettingsManagement({
    companyId: currentCompany?.id,
    roles,
    companyRoleCodes,
    companyPermissionCodes,
    toast,
  });
  const settingsAccessContext = { companyRoleCodes, companyPermissionCodes };
  const canViewCompanySettings = canManage || canViewSettings(roles, settingsAccessContext);
  const canEditBillingSettings = billingFeatureEnabled && canManageBillingSettings(roles, settingsAccessContext);
  const sections = (Object.keys(SECTION_LABELS) as SettingsSection[]).filter(section => section === "fiscal-settings" ? canEditBillingSettings : canViewCompanySettings);
  const requestedSection = searchParams.get("section");
  const activeSection = sections.find(section => section === requestedSection) ?? sections[0];
  const canAccessSettings = sections.length > 0;
  const billingSettingsQuery = useBillingSettings(currentCompany?.id ?? null);
  const billingPointsQuery = useBillingPointsOfSale(currentCompany?.id ?? null);
  const billingDiagnosticsQuery = useBillingDiagnostics(canEditBillingSettings ? currentCompany?.id ?? null : null);
  const {
    saveBillingSettingsMutation,
    createBillingPointOfSaleMutation,
    updateBillingPointOfSaleMutation,
  } = useBillingActions({ companyId: currentCompany?.id ?? null });

  if (!canAccessSettings) {
    return (
      <AppLayout>
        <PageContainer className="page-shell">
          <PageHeader title="Configuración" description="Acceso restringido a usuarios autorizados." />

          <Card className="max-w-2xl border-warning/25 bg-warning/10 shadow-none">
            <CardHeader>
              <CardTitle>Sin permisos</CardTitle>
              <CardDescription>
                La configuración global y fiscal requiere permisos específicos.
              </CardDescription>
            </CardHeader>
          </Card>
        </PageContainer>
      </AppLayout>
    );
  }

  if (!currentCompany) {
    return (
      <AppLayout>
        <PageContainer className="page-shell">
          <PageHeader title="Configuración" description="Todavía no hay una empresa activa seleccionada." />
        </PageContainer>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell">
        <PageHeader
          eyebrow="Administración de empresa"
          title="Configuración"
          meta={(
            <>
              <StatusBadge tone={canManage ? "success" : "muted"}>{canManage ? "Edición habilitada" : "Solo lectura"}</StatusBadge>
            </>
          )}
          tabs={sections.map(value => ({ label: SECTION_LABELS[value], value }))}
          activeTab={activeSection}
          onTabChange={(value) => {
            if (saveMutation.isPending || !sections.some(section => section === value)) return;
            setSearchParams(previous => {
              const next = new URLSearchParams(previous);
              next.set("section", value);
              return next;
            }, { replace: true });
          }}
          wrapTabs
          variant="workspace"
        />

        {activeSection !== "fiscal-settings" && error ? (
          <DataState variant="error" title="No se pudo cargar la configuración" description="No se muestran valores por defecto como si fueran los datos de tu empresa." actionLabel="Reintentar" onAction={retry} />
        ) : activeSection !== "fiscal-settings" && (!ready || isLoading) ? (
          <DataState variant="loading" title="Consultando configuración" />
        ) : activeSection !== "fiscal-settings" ? (
          <fieldset disabled={!canManage || saveMutation.isPending} className="min-w-0 space-y-4">
        {activeSection !== "brand-settings" ? (
          <Card
            aria-labelledby="company-settings-title"
            className="min-w-0 border-border/70 shadow-none"
          >
            <CardHeader>
              <CardTitle id="company-settings-title">{SECTION_LABELS[activeSection]}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-2">
                {activeSection === "company-settings" && <>
                  <section className="grid gap-4 rounded-lg border p-4 md:col-span-2 lg:grid-cols-2">
                    <div className="min-w-0 space-y-3">
                      <h3 className="font-semibold">Logo de empresa</h3>
                      <p className="text-xs text-muted-foreground">Se muestra junto al nombre de la empresa en el sistema, PDF e impresión.</p>
                      <Label htmlFor="settings-logo">Cambiar logo</Label>
                      <Input id="settings-logo" type="file" accept=".svg,image/*" onChange={onLogoChange} />
                      {logoPreview ? <Button type="button" variant="outline" size="sm" onClick={removeLogo}>Quitar logo</Button> : <p className="text-xs text-muted-foreground">Sin logo cargado. El nombre seguirá visible.</p>}
                    </div>
                    <div className="min-w-0 space-y-2">
                      <h3 className="font-semibold">Vista previa de marca</h3>
                      <div className="flex min-w-0 items-center gap-3 rounded-lg border p-4" style={{ background: previewTheme.primaryColor, color: `hsl(${previewTheme.tokens["primary-foreground"]})` }}>
                        {logoPreview ? <img key={logoPreview} src={logoPreview} alt="" className="max-h-16 max-w-24 rounded bg-white p-1 object-contain" onError={event => { event.currentTarget.hidden = true; }} /> : null}
                        <div className="min-w-0"><p className="break-words text-lg font-bold">{form.app_name.trim() || form.legal_name.trim() || "Tu empresa"}</p>{form.document_tagline.trim() ? <p className="mt-1 whitespace-pre-wrap break-words text-sm">{form.document_tagline.trim()}</p> : null}</div>
                      </div>
                      <dl className="space-y-1 rounded-lg border p-3 text-sm">
                        {([["CUIT",form.tax_id],["Dirección",form.address],["Teléfono",form.phone],["WhatsApp",form.whatsapp],["Correo",form.email]] as const).filter(([,v]) => v.trim()).map(([label,value]) => <div className="flex flex-wrap gap-x-2" key={label}><dt className="font-medium">{label}</dt><dd className="min-w-0 break-words">{value.trim()}</dd></div>)}
                        {![form.tax_id,form.address,form.phone,form.whatsapp,form.email].some(v=>v.trim()) ? <p className="text-muted-foreground">Sin contactos configurados.</p> : null}
                      </dl>
                    </div>
                  </section>

                <div className="space-y-2">
                  <Label htmlFor="settings-app_name">Nombre visible de la app</Label>
                  <Input id="settings-app_name" value={form.app_name} onChange={(e) => setForm((prev) => ({ ...prev, app_name: e.target.value }))} placeholder="Nombre de tu empresa" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-legal_name">Razón social</Label>
                  <Input id="settings-legal_name" value={form.legal_name} onChange={(e) => setForm((prev) => ({ ...prev, legal_name: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-tax_id">CUIT</Label>
                  <Input id="settings-tax_id" value={form.tax_id} onChange={(e) => setForm((prev) => ({ ...prev, tax_id: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-default_point_of_sale">Punto de venta por defecto</Label>
                  <Input id="settings-default_point_of_sale" type="number" min={1} value={form.default_point_of_sale} onChange={(e) => setForm((prev) => ({ ...prev, default_point_of_sale: e.target.value }))} />
                </div>
                </>}
                {activeSection === "operation-settings" && <>
                <div className="space-y-3 rounded-2xl border border-border/60 bg-background/60 p-4 md:col-span-2">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="allow_issue_remitos_without_stock"
                      checked={form.allow_issue_remitos_without_stock}
                      onCheckedChange={(checked) =>
                        setForm((prev) => ({
                          ...prev,
                          allow_issue_remitos_without_stock: checked === true,
                        }))
                      }
                    />
                    <div className="space-y-1">
                      <Label htmlFor="allow_issue_remitos_without_stock" className="cursor-pointer">
                        Permitir emitir remitos sin stock suficiente
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        Si se activa, los remitos pueden emitirse aunque el stock no alcance. La salida igual se registra y el stock puede quedar negativo.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="space-y-3 rounded-2xl border border-border/60 bg-card/80 p-4 md:col-span-2">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="auto_close_cash_enabled"
                      checked={form.auto_close_cash_enabled}
                      onCheckedChange={(checked) =>
                        setForm((prev) => ({
                          ...prev,
                          auto_close_cash_enabled: checked === true,
                        }))
                      }
                    />
                    <div className="space-y-1">
                      <Label htmlFor="auto_close_cash_enabled" className="cursor-pointer">
                        Cerrar caja automáticamente
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        Mientras Caja esté abierta con un usuario autorizado, al llegar la hora configurada se intentará cerrar automáticamente.
                      </p>
                    </div>
                  </div>
                  <div className="grid gap-2 md:max-w-xs">
                    <Label htmlFor="settings-auto_close_cash_time">Hora máxima de cierre</Label>
                    <Input id="settings-auto_close_cash_time"
                      type="time"
                      value={form.auto_close_cash_time}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          auto_close_cash_time: e.target.value,
                        }))
                      }
                      disabled={!form.auto_close_cash_enabled}
                    />
                  </div>
                </div>
                <div className="space-y-3 rounded-2xl border border-border/60 bg-card/80 p-4 md:col-span-2">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="quick_price_floating_enabled"
                      checked={form.quick_price_floating_enabled}
                      onCheckedChange={(checked) => setForm((prev) => ({ ...prev, quick_price_floating_enabled: checked === true }))}
                    />
                    <div className="space-y-1">
                      <Label htmlFor="quick_price_floating_enabled" className="cursor-pointer">Consulta rapida siempre visible</Label>
                      <p className="text-sm text-muted-foreground">Muestra un boton flotante para consultar precios y stock desde cualquier pantalla.</p>
                    </div>
                  </div>
                </div>
                <div className="space-y-3 rounded-2xl border border-border/60 bg-card/80 p-4 md:col-span-2">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="price_rounding_enabled"
                      checked={form.price_rounding_enabled}
                      onCheckedChange={(checked) =>
                        setForm((prev) => ({
                          ...prev,
                          price_rounding_enabled: checked === true,
                          price_rounding_increment: checked === true ? prev.price_rounding_increment || "500" : "",
                        }))
                      }
                    />
                    <div className="space-y-1">
                      <Label htmlFor="price_rounding_enabled" className="cursor-pointer">
                        Redondeo de precios
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        Redondea los precios sugeridos al múltiplo más cercano. Si un precio positivo quedara en cero, conserva el original. No modifica costos ni precios personalizados.
                      </p>
                    </div>
                  </div>
                  <div className="grid gap-2 md:max-w-xs">
                    <Label htmlFor="settings-rounding">Incremento</Label>
                    <Select
                      disabled={!canManage || saveMutation.isPending}
                      value={form.price_rounding_enabled ? form.price_rounding_increment || "500" : "none"}
                      onValueChange={(value) =>
                        setForm((prev) => ({
                          ...prev,
                          price_rounding_enabled: value !== "none",
                          price_rounding_increment: value === "none" ? "" : value,
                        }))
                      }
                    >
                      <SelectTrigger id="settings-rounding">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Sin redondeo</SelectItem>
                        <SelectItem value="100">Redondear a $100</SelectItem>
                        <SelectItem value="500">Redondear a $500</SelectItem>
                        <SelectItem value="1000">Redondear a $1000</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                </>}
                {activeSection === "company-settings" && <>
                <div className="md:col-span-2 border-t pt-4"><h3 className="font-semibold">Contacto y documentos</h3><p className="text-xs text-muted-foreground">Sólo se muestran en documentos los datos cargados. Usá contactos comerciales.</p></div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="settings-address">Dirección / ubicación</Label>
                  <Input id="settings-address" value={form.address} onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-phone">Teléfono comercial</Label>
                  <Input id="settings-phone" value={form.phone} onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-whatsapp">WhatsApp comercial</Label>
                  <Input id="settings-whatsapp" value={form.whatsapp} onChange={(e) => setForm((prev) => ({ ...prev, whatsapp: e.target.value }))} />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="settings-email">Correo electrónico comercial</Label>
                  <Input id="settings-email" value={form.email} onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))} />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="settings-document_tagline">Eslogan / texto de encabezado (opcional)</Label>
                  <Input id="settings-document_tagline" value={form.document_tagline} onChange={(e) => setForm((prev) => ({ ...prev, document_tagline: e.target.value }))} placeholder="Sin eslogan configurado" />
                  <p className="text-xs text-muted-foreground">Si lo dejás vacío, no se imprime ningún texto automático.</p>
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="settings-document_footer">Pie de documento</Label>
                  <Textarea id="settings-document_footer" value={form.document_footer} onChange={(e) => setForm((prev) => ({ ...prev, document_footer: e.target.value }))} rows={3} />
                </div>
                </>}
                {activeSection === "service-settings" && <>
                <p className="text-sm text-muted-foreground md:col-span-2">Se proponen como valores iniciales en nuevos presupuestos de servicio. No cambian los documentos existentes.</p>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="settings-service_default_intro_text">Introducción</Label>
                  <Textarea id="settings-service_default_intro_text" value={form.service_default_intro_text} onChange={(e) => setForm((prev) => ({ ...prev, service_default_intro_text: e.target.value }))} rows={3} />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="settings-service_default_closing_text">Cierre</Label>
                  <Textarea id="settings-service_default_closing_text" value={form.service_default_closing_text} onChange={(e) => setForm((prev) => ({ ...prev, service_default_closing_text: e.target.value }))} rows={3} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-service_default_delivery_time">Plazo de entrega por defecto</Label>
                  <Input id="settings-service_default_delivery_time" value={form.service_default_delivery_time} onChange={(e) => setForm((prev) => ({ ...prev, service_default_delivery_time: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-service_default_payment_terms">Condiciones de pago por defecto</Label>
                  <Input id="settings-service_default_payment_terms" value={form.service_default_payment_terms} onChange={(e) => setForm((prev) => ({ ...prev, service_default_payment_terms: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-service_default_delivery_location">Lugar de entrega por defecto</Label>
                  <Input id="settings-service_default_delivery_location" value={form.service_default_delivery_location} onChange={(e) => setForm((prev) => ({ ...prev, service_default_delivery_location: e.target.value }))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-service_default_valid_days">Vigencia por defecto (días)</Label>
                  <Input id="settings-service_default_valid_days" type="number" min={1} value={form.service_default_valid_days} onChange={(e) => setForm((prev) => ({ ...prev, service_default_valid_days: e.target.value }))} />
                </div>
                </>}
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card
            aria-labelledby="brand-settings-title"
            className="min-w-0 border-border/70 shadow-none"
          >
            <CardHeader>
              <CardTitle id="brand-settings-title">Marca visual</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  <Label>Apariencia</Label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {([
                      { id: "professional" as const, name: "Modo claro" },
                      { id: "premium-dark" as const, name: "Modo oscuro" },
                    ]).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={!canManage || saveMutation.isPending}
                        aria-pressed={themePreset === mode.id}
                        onClick={() => setThemePreset(mode.id)}
                        className={`rounded-2xl border px-4 py-4 text-left transition-colors ${
                          themePreset === mode.id
                            ? "border-primary bg-primary/5 shadow-[var(--shadow-xs)]"
                            : "border-border/80 bg-background/70 hover:bg-accent/60"
                        }`}
                      >
                        <p className="font-semibold">{mode.name}</p>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="settings-primary-color">Color principal</Label>
                    <div className="grid grid-cols-[minmax(0,1fr)_56px] gap-2">
                      <Input id="settings-primary-color" value={form.primary_color} onChange={(e) => setForm((prev) => ({ ...prev, primary_color: e.target.value }))} placeholder="#1f4f99" />
                      <Input aria-label="Elegir color principal" type="color" value={form.primary_color} onChange={(e) => setForm((prev) => ({ ...prev, primary_color: e.target.value }))} className="h-10 p-1" />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Acciones primarias, foco y elementos seleccionados.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="settings-secondary-color">Color secundario</Label>
                    <div className="grid grid-cols-[minmax(0,1fr)_56px] gap-2">
                      <Input id="settings-secondary-color" value={form.secondary_color} onChange={(e) => setForm((prev) => ({ ...prev, secondary_color: e.target.value }))} placeholder="#315a8a" />
                      <Input aria-label="Elegir color secundario" type="color" value={form.secondary_color} onChange={(e) => setForm((prev) => ({ ...prev, secondary_color: e.target.value }))} className="h-10 p-1" />
                    </div>
                  </div>
                </div>
                <div data-testid="settings-visual-preview" className="min-w-0 rounded-3xl border border-border/60 bg-[hsl(var(--panel))]/42 p-3 sm:p-4">
                  <p className="mb-3 text-sm font-medium">Vista previa del sistema</p>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:gap-4">
                    <div className="min-w-0 rounded-2xl border p-3 sm:p-4" style={{ backgroundColor: `hsl(${previewTheme.tokens.panel})` }}>
                      <div className="mb-3 flex flex-wrap items-center gap-3">
                        <div className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ backgroundColor: previewTheme.primaryColor, color: `hsl(${previewTheme.tokens["primary-foreground"]})` }}>
                          Primario
                        </div>
                        <div className="rounded-lg px-4 py-2 text-sm font-semibold" style={{ backgroundColor: `hsl(${previewTheme.tokens["primary-soft"]})`, color: `hsl(${previewTheme.tokens.primary})` }}>
                          Suave
                        </div>
                        <div className="rounded-lg border px-4 py-2 text-sm font-semibold" style={{ borderColor: `hsl(${previewTheme.tokens.border})`, backgroundColor: `hsl(${previewTheme.tokens.card})` }}>
                          Superficie
                        </div>
                      </div>
                      <div className="rounded-2xl border p-4" style={{ borderColor: `hsl(${previewTheme.tokens.border})`, backgroundColor: `hsl(${previewTheme.tokens.card})` }}>
                        <p className="text-sm font-semibold" style={{ color: `hsl(${previewTheme.tokens.primary})` }}>Panel con tono derivado</p>
                      </div>
                    </div>
                    <div className="min-w-0 rounded-xl border">
                      <div className="flex min-h-[160px] min-w-0 flex-col sm:flex-row">
                        <div className="flex w-full flex-wrap items-center gap-2 p-3 sm:block sm:w-28 sm:shrink-0 sm:p-4" style={{ backgroundColor: `hsl(${previewTheme.tokens["sidebar-background"]})`, color: `hsl(${previewTheme.tokens["sidebar-foreground"]})` }}>
                          <div className="rounded-xl border px-3 py-2 text-xs font-semibold">Navegación</div>
                          <div className="rounded-xl px-3 py-2 text-xs font-semibold sm:mt-3" style={{ backgroundColor: `hsl(${previewTheme.tokens["sidebar-primary"]})`, color: `hsl(${previewTheme.tokens["sidebar-primary-foreground"]})` }}>
                            Item activo
                          </div>
                        </div>
                        <div className="min-w-0 flex-1 p-3 sm:p-4" style={{ backgroundColor: `hsl(${previewTheme.tokens.background})` }}>
                          <div className="min-w-0 rounded-xl border p-3 shadow-sm sm:p-4" style={{ backgroundColor: `hsl(${previewTheme.tokens.card})`, borderColor: `hsl(${previewTheme.tokens.border})` }}>
                            <p className="text-xs uppercase tracking-[0.18em]" style={{ color: `hsl(${previewTheme.tokens["muted-foreground"]})` }}>Vista de interfaz</p>
                            <p className="mt-2 break-words text-lg font-bold" style={{ color: `hsl(${previewTheme.tokens.primary})` }}>{form.app_name || "Tu empresa"}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
        )}
          </fieldset>
        ) : null}

        {activeSection === "operation-settings" && canManageUsers(roles) && !isImpersonating && uxAnalyticsBuildEnabled && <UxAnalyticsPanel companyId={currentCompany.id} />}

        {activeSection === "fiscal-settings" && billingFeatureEnabled && canEditBillingSettings ? <section id="billing-fiscal-settings">
          <BillingFiscalSettingsSection
            settings={billingSettingsQuery.settings}
            pointsOfSale={billingPointsQuery.data ?? []}
            isLoading={billingSettingsQuery.isLoading || billingPointsQuery.isLoading}
            onSaveSettings={(input, callbacks) => saveBillingSettingsMutation.mutate(input, callbacks)}
            onCreatePointOfSale={(input, callbacks) => createBillingPointOfSaleMutation.mutate(input, callbacks)}
            onUpdatePointOfSale={(input, callbacks) => updateBillingPointOfSaleMutation.mutate(input, callbacks)}
            savingSettings={saveBillingSettingsMutation.isPending}
            creatingPointOfSale={createBillingPointOfSaleMutation.isPending}
            updatingPointOfSale={updateBillingPointOfSaleMutation.isPending}
            toast={toast}
            canEdit={canEditBillingSettings}
            diagnostics={billingDiagnosticsQuery.data ?? null}
            diagnosticsLoading={billingDiagnosticsQuery.isLoading}
          />
        </section> : null}
        {canManage && (activeSection !== "fiscal-settings" || dirty) && (
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t bg-background p-3 sm:gap-3 sm:px-4">
            <div role="status" className="text-sm">
              {conflict ? <p className="text-destructive">La configuración cambió en el servidor. Descartá y revisá los valores actuales antes de guardar.</p> : dirty ? "Hay cambios sin guardar" : "Sin cambios pendientes"}
              {dirty && validationError && <p role="alert" className="text-destructive">{validationError}</p>}
            </div>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
              <Button variant="outline" className="min-h-11 sm:min-h-10" aria-label="Descartar cambios" disabled={!dirty || saveMutation.isPending || !ready} onClick={() => setDiscardOpen(true)}><span className="sm:hidden">Descartar</span><span className="hidden sm:inline">Descartar cambios</span></Button>
              <Button data-ux-control="settings.save" className="min-h-11 sm:min-h-10" aria-label={saveMutation.isPending ? "Guardando configuración" : "Guardar configuración"} disabled={!dirty || saveMutation.isPending || !ready || Boolean(conflict || validationError)} onClick={() => saveMutation.mutate()}>
                {saveMutation.isPending ? "Guardando..." : <><span className="sm:hidden">Guardar</span><span className="hidden sm:inline">Guardar configuración</span></>}
              </Button>
            </div>
          </div>
        )}
        <ConfirmDeleteDialog
          open={discardOpen}
          onOpenChange={setDiscardOpen}
          title="¿Descartar cambios de configuración?"
          description="Se restaurarán los valores guardados de esta empresa."
          confirmLabel="Descartar cambios"
          cancelLabel="Seguir editando"
          onConfirm={restore}
        />
      </PageContainer>
    </AppLayout>
  );
}


