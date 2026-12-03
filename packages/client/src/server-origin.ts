/** The game server's origin: same host in dev (Vite proxies /ws and /api), `?server=`, or VITE_SERVER_URL in production. */
export function serverOrigin(): string {
  const override = new URLSearchParams(location.search).get('server');
  const base = override ?? (import.meta.env.VITE_SERVER_URL as string | undefined) ?? location.origin;
  return new URL(base.includes('://') ? base : `https://${base}`).origin;
}
