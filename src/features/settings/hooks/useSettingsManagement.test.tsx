import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { CompanyBrandContext, DEFAULT_COMPANY_SETTINGS, type CompanySettings } from "@/contexts/company-brand-context";
import { useSettingsManagement } from "./useSettingsManagement";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: vi.fn() },
}));

describe("settings draft management", () => {
  const setup = (logo_url: string | null = null) => {
    let serverSettings: CompanySettings = { ...DEFAULT_COMPANY_SETTINGS, company_id: "company-x", app_name: "Original", logo_url };
    const queryClient = new QueryClient();
    const Wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <CompanyBrandContext.Provider value={{ settings: serverSettings, isLoading: false }}>{children}</CompanyBrandContext.Provider>
      </QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useSettingsManagement({
      companyId: "company-x",
      roles: ["admin"],
      companyRoleCodes: [],
      companyPermissionCodes: [],
      toast: vi.fn(),
    }), { wrapper: Wrapper });
    return { result, refresh: (appName: string) => { serverSettings = { ...serverSettings, app_name: appName }; rerender(); } };
  };

  it("protects unsaved edits from server refresh and detects a conflicting revision", async () => {
    const { result, refresh } = setup();
    expect(result.current.dirty).toBe(false);
    act(() => result.current.setForm((old) => ({ ...old, app_name: "My draft" })));
    expect(result.current.dirty).toBe(true);
    act(() => refresh("Another change"));
    expect(result.current.form.app_name).toBe("My draft");
    expect(result.current.conflict).toBe(true);
    act(() => result.current.restore());
    expect(result.current.form.app_name).toBe("Another change");
    expect(result.current.dirty).toBe(false);
    expect(result.current.conflict).toBe(false);
  });

  it("adopts a refresh when no local edits exist", async () => {
    const { result, refresh } = setup();
    act(() => refresh("Updated"));
    await waitFor(() => expect(result.current.form.app_name).toBe("Updated"));
    expect(result.current.dirty).toBe(false);
  });
  it("makes removing an existing logo a reversible draft without deleting stored files", () => {
    const { result } = setup("https://example.invalid/logo.png");
    expect(result.current.logoPreview).toContain("logo.png");
    act(() => result.current.removeLogo());
    expect(result.current.logoPreview).toBe("");
    expect(result.current.dirty).toBe(true);
    act(() => result.current.restore());
    expect(result.current.logoPreview).toContain("logo.png");
    expect(result.current.dirty).toBe(false);
  });
});
