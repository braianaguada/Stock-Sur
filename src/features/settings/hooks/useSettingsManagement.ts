import { invalidatePricingQueries } from "@/lib/invalidate";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCompanyBrand, type CompanySettings } from "@/contexts/company-brand-context";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import type { AppRole } from "@/lib/permissions";
import { getVersionedPublicUrl, validateCompanyLogo } from "../logo";
import {
  buildCompanyThemePayload,
  getThemePreviewState,
  inferThemePreset,
  type CompanyThemePresetId,
} from "@/lib/companyTheme";

function createSettingsDraft(settings: CompanySettings) {
    const storedPreset = inferThemePreset(settings);
    const preset: CompanyThemePresetId = storedPreset === "premium-dark" ? "premium-dark" : "professional";
    const derivedTheme = buildCompanyThemePayload(
      preset,
      settings.primary_color ?? "#1f4f99",
      settings.secondary_color,
    );
    const form = {
      app_name: settings.app_name ?? "",
      legal_name: settings.legal_name ?? "",
      tax_id: settings.tax_id ?? "",
      address: settings.address ?? "",
      phone: settings.phone ?? "",
      whatsapp: settings.whatsapp ?? "",
      email: settings.email ?? "",
      primary_color: derivedTheme.primary_color,
      secondary_color: derivedTheme.secondary_color,
      accent_color: derivedTheme.accent_color,
      document_tagline: settings.document_tagline ?? "",
      document_footer: settings.document_footer ?? "",
      service_default_intro_text: settings.service_default_intro_text ?? "",
      service_default_closing_text: settings.service_default_closing_text ?? "",
      service_default_delivery_time: settings.service_default_delivery_time ?? "",
      service_default_payment_terms: settings.service_default_payment_terms ?? "",
      service_default_delivery_location: settings.service_default_delivery_location ?? "",
      service_default_valid_days: String(settings.service_default_valid_days ?? ""),
      default_point_of_sale: String(settings.default_point_of_sale ?? 1),
      allow_issue_remitos_without_stock: settings.allow_issue_remitos_without_stock ?? false,
      auto_close_cash_enabled: settings.auto_close_cash_enabled ?? false,
      auto_close_cash_time: settings.auto_close_cash_time ?? "",
      price_rounding_enabled: settings.price_rounding_enabled ?? false,
      price_rounding_increment: settings.price_rounding_increment ? String(settings.price_rounding_increment) : "",
      quick_price_floating_enabled: settings.quick_price_floating_enabled ?? true,
    };
  return { preset: preset as CompanyThemePresetId, form, logoUrl: settings.logo_url ?? "" };
}

type SettingsDraft = ReturnType<typeof createSettingsDraft>;
const draftsEqual = (a: SettingsDraft, b: SettingsDraft) => JSON.stringify(a) === JSON.stringify(b);

function validateSettingsDraft(form: SettingsDraft["form"]) {
  if (!Number.isInteger(Number(form.default_point_of_sale)) || Number(form.default_point_of_sale) < 1) {
    return "El punto de venta debe ser un entero positivo.";
  }
  if (form.service_default_valid_days !== "" && (!Number.isInteger(Number(form.service_default_valid_days)) || Number(form.service_default_valid_days) < 1)) {
    return "La vigencia debe ser un entero positivo o dejarse vacía.";
  }
  if (form.auto_close_cash_enabled && !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(form.auto_close_cash_time)) {
    return "Seleccioná la hora de cierre automático.";
  }
  if (form.price_rounding_enabled && !(Number(form.price_rounding_increment) > 0)) {
    return "Elegí un incremento válido para redondear los precios.";
  }
  if (![form.primary_color, form.secondary_color].every((value) => /^#?[0-9a-fA-F]{6}$/.test(value.trim()))) {
    return "Ingresá colores hexadecimales de seis dígitos.";
  }
  return null;
}

type UseSettingsManagementOptions = {
  companyId: string | null | undefined;
  roles: AppRole[];
  companyRoleCodes: string[];
  companyPermissionCodes: string[];
  toast: (options: { title: string; description?: string; variant?: "default" | "destructive" }) => void;
};

export function useSettingsManagement({
  companyId,
  roles,
  companyPermissionCodes,
  toast,
}: UseSettingsManagementOptions) {
  const { settings, isLoading, error, retry } = useCompanyBrand();
  const qc = useQueryClient();
  const ready = Boolean(companyId && !isLoading && !error && settings.company_id === companyId);
  const serverDraft = useMemo(() => createSettingsDraft(settings), [settings]);
  const [baseline, setBaseline] = useState(serverDraft);
  const logoUpload = useRef<{ file: File; path: string; url?: string } | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [logoObjectUrl, setLogoObjectUrl] = useState("");
  const [themePreset, setThemePreset] = useState<CompanyThemePresetId>(serverDraft.preset);
  const [form, setForm] = useState(serverDraft.form);
  const logoPreview = logoRemoved ? "" : logoObjectUrl || baseline.logoUrl;
  const dirty = !draftsEqual({ preset: themePreset, form, logoUrl: baseline.logoUrl }, baseline) || Boolean(logoFile) || logoRemoved;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const restore = () => {
    setBaseline(serverDraft);
    setForm(serverDraft.form);
    setThemePreset(serverDraft.preset);
    setLogoFile(null);
    setLogoRemoved(false);
  };

  // Revalidation must never overwrite an in-progress edit.
  useEffect(() => {
    if (!ready || dirtyRef.current) return;
    setBaseline(serverDraft);
    setForm(serverDraft.form);
    setThemePreset(serverDraft.preset);
  }, [ready, serverDraft]);

  useEffect(() => {
    if (!logoFile) {
      setLogoObjectUrl("");
      return;
    }
    const objectUrl = URL.createObjectURL(logoFile);
    setLogoObjectUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [logoFile]);

  const conflict = ready && dirty && !draftsEqual(serverDraft, baseline);
  const validationError = validateSettingsDraft(form);

  const previewTheme = useMemo(
    () => getThemePreviewState(themePreset, form.primary_color, form.secondary_color),
    [form.primary_color, form.secondary_color, themePreset],
  );

  const canManage = roles.includes("superadmin") || roles.includes("admin") || companyPermissionCodes.includes("settings.manage");

  const saveMutation = useMutation({
    meta: { uxFlow: "settings.save" },
    mutationFn: async () => {
      if (!canManage || !ready || !companyId) throw new Error("No se pudo verificar el permiso o la configuración de la empresa.");
      if (conflict) throw new Error("La configuración cambió en el servidor. Revisá los datos más recientes antes de guardar.");
      if (validationError) throw new Error(validationError);
      let logoUrl = logoRemoved ? null : settings.logo_url;
      const themePayload = buildCompanyThemePayload(themePreset, form.primary_color, form.secondary_color);

      if (logoFile) {
        if (logoUpload.current?.file !== logoFile) {
          const extension = logoFile.name.split(".").pop()?.toLowerCase() ?? "png";
          logoUpload.current = { file: logoFile, path: `${companyId}/company-logo-${crypto.randomUUID()}.${extension}` };
        }
        const upload = logoUpload.current;
        if (!upload.url) {
          // The unique path belongs only to this chosen file. A retry reuses
          // it instead of overwriting the currently active logo or leaking
          // multiple uploaded files after a settings save failure.
          const { error: uploadError } = await supabase.storage
            .from("branding-assets")
            .upload(upload.path, logoFile, { upsert: true, contentType: logoFile.type || undefined });
          if (uploadError) throw uploadError;
          const { data } = supabase.storage.from("branding-assets").getPublicUrl(upload.path);
          upload.url = getVersionedPublicUrl(data.publicUrl, Date.now());
        }
        logoUrl = upload.url;
      }

      const payload = {
        company_id: companyId!,
        app_name: form.app_name.trim() || "Stock Sur",
        legal_name: form.legal_name.trim() || null,
        tax_id: form.tax_id.trim() || null,
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        whatsapp: form.whatsapp.trim() || null,
        email: form.email.trim() || null,
        logo_url: logoUrl ?? null,
        primary_color: themePayload.primary_color,
        secondary_color: themePayload.secondary_color,
        accent_color: themePayload.accent_color,
        document_tagline: form.document_tagline.trim() || null,
        document_footer: form.document_footer.trim() || null,
        service_default_intro_text: form.service_default_intro_text.trim() || null,
        service_default_closing_text: form.service_default_closing_text.trim() || null,
        service_default_delivery_time: form.service_default_delivery_time.trim() || null,
        service_default_payment_terms: form.service_default_payment_terms.trim() || null,
        service_default_delivery_location: form.service_default_delivery_location.trim() || null,
        service_default_valid_days: form.service_default_valid_days.trim() ? Number(form.service_default_valid_days) : null,
        default_point_of_sale: Math.max(1, Number(form.default_point_of_sale) || 1),
        allow_issue_remitos_without_stock: form.allow_issue_remitos_without_stock,
        auto_close_cash_enabled: form.auto_close_cash_enabled,
        auto_close_cash_time: form.auto_close_cash_enabled ? (form.auto_close_cash_time || null) : null,
        price_rounding_enabled: form.price_rounding_enabled,
        price_rounding_increment: form.price_rounding_enabled ? Number(form.price_rounding_increment) || null : null,
        quick_price_floating_enabled: form.quick_price_floating_enabled,
      };

      const { data, error } = await supabase
        .from("company_settings")
        .upsert(payload, { onConflict: "company_id" })
        .select("*")
        .single();
      if (error) throw error;
      if (!data) throw new Error("No se pudo verificar la configuración guardada.");
      return { ...settings, ...data } as CompanySettings;
    },
    onSuccess: async (saved) => {
      if (!mounted.current) return;
      const savedDraft = createSettingsDraft(saved);
      setBaseline(savedDraft);
      setForm(savedDraft.form);
      setThemePreset(savedDraft.preset);
      setLogoFile(null);
    setLogoRemoved(false);
      logoUpload.current = null;
      if (!mounted.current) return;
      qc.setQueryData(["company-settings", companyId], saved);
      await Promise.all([qc.invalidateQueries({ queryKey: ["company-settings", companyId] }), invalidatePricingQueries(qc)]);
      toast({ title: "Configuración guardada" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo guardar",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    },
  });

  const onLogoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !canManage || !ready || saveMutation.isPending) return;
    const validationError = validateCompanyLogo(file);
    if (validationError) {
      event.target.value = "";
      toast({ title: "Logo no válido", description: validationError, variant: "destructive" });
      return;
    }
    setLogoRemoved(false);
    setLogoFile(file);
    event.target.value = "";
  };

  const removeLogo = () => {
    if (!canManage || !ready || saveMutation.isPending) return;
    setLogoFile(null);
    setLogoRemoved(true);
  };

  useNavigationRisk({ dirty: ready && dirty, busy: saveMutation.isPending, protectReload: true });
  return {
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
  };
}
