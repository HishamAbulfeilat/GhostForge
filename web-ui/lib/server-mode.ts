/**
 * Server mode: the app runs as a plain `next start` install on a server, with
 * no desktop bridge (no PTY/terminal bridge, no Mac bridge). Pages that need
 * the bridge are hidden from the nav and show a notice instead.
 *
 * NEXT_PUBLIC_ variables are inlined at build time, so set
 * NEXT_PUBLIC_GF_SERVER_MODE=1 when building the server image.
 */
export const SERVER_MODE = process.env.NEXT_PUBLIC_GF_SERVER_MODE === '1'

/** Pages that only work with the Ghost Forge desktop bridge. */
export const BRIDGE_ONLY_ROUTES: readonly string[] = ['/terminal', '/mac-control', '/remote']

/** Nav items to show: in server mode, drop the bridge-only pages. */
export function visibleNavItems<T extends { href: string }>(items: readonly T[], serverMode: boolean): T[] {
  return serverMode ? items.filter(item => !BRIDGE_ONLY_ROUTES.includes(item.href)) : [...items]
}
