/** Pages and ring maths for the G.F.A.I orbit navigation (components/OrbitNav). */

export interface OrbitPage { href: string; label: string; icon: string }

export const ORBIT_PAGES: OrbitPage[] = [
  { href: '/dashboard', label: 'Dashboard', icon: '◈' },
  { href: '/chat', label: 'Chat', icon: '💬' },
  { href: '/files', label: 'Files', icon: '📁' },
  { href: '/terminal', label: 'Terminal', icon: '⌨' },
  { href: '/jobs', label: 'Jobs', icon: '💼' },
  { href: '/workflows', label: 'Workflows', icon: '⚙' },
  { href: '/agents', label: 'Agents', icon: '🤖' },
  { href: '/settings', label: 'Settings', icon: '🛠' },
]

/** Where each page sits on the ring, as x/y offsets from the centre. Starts at the top. */
export function orbitPositions(count: number, radius: number): Array<{ x: number; y: number }> {
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI / 2
    return { x: Math.round(Math.cos(angle) * radius), y: Math.round(Math.sin(angle) * radius) }
  })
}

/** Next index on the ring for an arrow key (wraps around). */
export function nextOrbitIndex(current: number, key: string, count: number): number {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1) % count
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + count) % count
  return current
}
