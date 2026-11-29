'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAccess } from '@/components/AccessGuard'
import { canAccessPage } from '@/lib/title-profiles'
import { SERVER_MODE, visibleNavItems } from '@/lib/server-mode'
import { signOut } from '@/lib/sign-out'

const NAV_ITEMS = [
  { href: '/chat',        icon: '💬', label: 'Chat' },
  { href: '/jobs',        icon: '🎯', label: 'Jobs' },
  { href: '/terminal',    icon: '🖥️', label: 'Terminal' },
  { href: '/maintenance', icon: '🛠️', label: 'Maintenance' },
  { href: '/dashboard',   icon: '📊', label: 'Dashboard' },
  { href: '/agents',      icon: '🤝', label: 'Agents' },
  { href: '/agent-world', icon: '🌐', label: 'Agent World' },
  { href: '/media-tools', icon: '▶️', label: 'Media' },
  { href: '/files',       icon: '🗂️', label: 'Files' },
  { href: '/features',    icon: '⚡', label: 'Features' },
  { href: '/orchestrate', icon: '🧠', label: 'Orchestrate' },
  { href: '/workflows',   icon: '🗺️', label: 'Flows' },
  { href: '/snippets',    icon: '📋', label: 'Snippets' },
  { href: '/projects',    icon: '🗂️', label: 'Projects' },
  { href: '/users',      icon: '👥', label: 'Users' },
  { href: '/security',    icon: '🛡️', label: 'Security' },
  { href: '/marketplace', icon: '🏪', label: 'Market' },
  { href: '/settings',    icon: '⚙️', label: 'Settings' },
]

// Pages that use their own full-screen layout — hide global nav
const FULLSCREEN_ROUTES = ['/terminal', '/login', '/chat', '/jarvis', '/setup']

export function Navbar() {
  const pathname = usePathname() ?? ''
  const { user } = useAccess()
  if (FULLSCREEN_ROUTES.some(r => pathname.startsWith(r))) return null
  // Only show pages the signed-in user's title (or admin role) grants
  const allowed = user ? NAV_ITEMS.filter(item => canAccessPage(user, item.href)) : NAV_ITEMS
  // Server installs have no desktop bridge: hide terminal / Mac control / remote.
  const items = visibleNavItems(allowed, SERVER_MODE)

  return (
    <nav className="sticky top-0 z-50 flex items-center justify-between gap-2 border-b border-white/[0.06] bg-gray-950/90 px-4 py-2 backdrop-blur-md">
      {/* Brand */}
      <Link href="/chat" className="flex items-center gap-2 shrink-0 group">
        <span className="text-lg group-hover:scale-110 transition-transform">👻</span>
        <span className="hidden sm:block text-xs font-bold uppercase tracking-[0.2em] text-white/70 group-hover:text-white transition-colors">
          GhostForge
        </span>
      </Link>

      {/* Nav links */}
      <div className="flex items-center gap-0.5 overflow-x-auto scrollbar-none">
        {items.map(item => {
          const active = pathname.startsWith(item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              title={item.label}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                active
                  ? 'bg-white/10 text-white shadow-sm'
                  : 'text-white/60 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="text-sm leading-none">{item.icon}</span>
              <span className="hidden sm:block">{item.label}</span>
            </Link>
          )
        })}
        {user ? (
          <button
            type="button"
            onClick={() => void signOut()}
            title="Sign out"
            aria-label="Sign out"
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-white/60 transition-all hover:bg-white/5 hover:text-white"
          >
            <span className="text-sm leading-none" aria-hidden="true">🚪</span>
            <span className="hidden sm:block">Sign out</span>
          </button>
        ) : null}
      </div>

      {/* ⌘K hint */}
      <div className="hidden md:flex items-center gap-1 shrink-0">
        <kbd className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-white/30">⌘K</kbd>
      </div>
    </nav>
  )
}
