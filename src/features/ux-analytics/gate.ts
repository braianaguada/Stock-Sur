/** Panel available by default only for exact staging; explicit false (or invalid flag) disables it. */
export function isUxAnalyticsBuildEnabled(flag: unknown, url: unknown): boolean {
  if ((flag != null && flag !== "" && flag !== "true") || typeof url !== "string") return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.host === "tihjnbfdjnjobxxecuaz.supabase.co" &&
      parsed.pathname === "/" && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}
export const uxAnalyticsBuildEnabled = isUxAnalyticsBuildEnabled(
  import.meta.env.VITE_ENABLE_UX_ANALYTICS,
  import.meta.env.VITE_SUPABASE_URL,
);
