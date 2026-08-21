// lib/client-runtime.ts

/**
 * Origin the browser should call for `/api/*`.
 *
 * The web app is served by the same deployment that hosts the route handlers,
 * so an empty base (same origin) is correct. The Capacitor bundle is a static
 * export with no server of its own and must point at the deployed web origin.
 */
export function apiUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, '') ?? '';
  return `${base}${path}`;
}

/**
 * `crypto.randomUUID` only exists in secure contexts, which excludes plain-HTTP
 * origins such as a phone hitting a dev server over the LAN.
 */
export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
