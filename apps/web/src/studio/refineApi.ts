/**
 * Where Refine's API is (ADR 0016), from the build's `VITE_API_URL`:
 * - unset: /api on this origin, which the dev and preview servers send to apps/api;
 * - empty: nowhere. The site was built without Refine, so the studio sends nothing and says so;
 * - anything else: that address, for an API deployed apart from the site.
 */
export function refineApiUrl(configured: string | undefined, base: string): string | null {
  if (configured === undefined) return `${base}api`;
  const url = configured.trim().replace(/\/+$/, '');
  return url === '' ? null : url;
}
