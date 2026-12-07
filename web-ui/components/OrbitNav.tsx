'use client'
/**
 * Orbit navigation (Jarvis Desktop parity): a ring of GhostForge pages around
 * a centre button. Escape or the centre closes it; arrow keys move between
 * pages in ring order.
 */
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { nextOrbitIndex, ORBIT_PAGES, orbitPositions, type OrbitPage } from '@/lib/orbit'

export default function OrbitNav({ ringColor, pages = ORBIT_PAGES }: { ringColor: string; pages?: OrbitPage[] }) {
  const [open, setOpen] = useState(false)
  const links = useRef<Array<HTMLAnchorElement | null>>([])
  const toggle = useRef<HTMLButtonElement | null>(null)
  const radius = 120
  const positions = orbitPositions(pages.length, radius)

  useEffect(() => {
    if (open) links.current[0]?.focus()
  }, [open])

  const close = () => { setOpen(false); toggle.current?.focus() }

  return (
    <>
      <button type="button" ref={toggle} onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls="gfai-orbit"
        className="font-mono text-[10px] rounded px-2 py-1 border transition"
        style={{ borderColor: `${ringColor}44`, color: `${ringColor}99`, background: open ? `${ringColor}18` : 'transparent' }}
        title="Orbit: jump to another page">
        ◎ ORBIT
      </button>
      {open && (
        <div id="gfai-orbit" role="dialog" aria-modal="true" aria-label="Orbit navigation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 gfai-fade"
          onClick={e => { if (e.target === e.currentTarget) close() }}
          onKeyDown={e => {
            if (e.key === 'Escape') { e.preventDefault(); close(); return }
            const at = links.current.findIndex(el => el === document.activeElement)
            if (at >= 0 && e.key.startsWith('Arrow')) {
              e.preventDefault()
              links.current[nextOrbitIndex(at, e.key, pages.length)]?.focus()
            }
          }}>
          <nav aria-label="Pages" className="relative" style={{ width: radius * 2 + 80, height: radius * 2 + 80 }}>
            <div className="absolute inset-0 m-auto rounded-full border" style={{ width: radius * 2, height: radius * 2, borderColor: `${ringColor}33` }} />
            <button type="button" onClick={close} aria-label="Close orbit"
              className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center rounded-full border font-mono text-[10px]"
              style={{ borderColor: ringColor, color: ringColor, boxShadow: `0 0 24px ${ringColor}55` }}>G.F.A.I</button>
            <ul>
              {pages.map((p, i) => (
                <li key={p.href} className="absolute inset-0 m-auto h-16 w-16" style={{ transform: `translate(${positions[i].x}px, ${positions[i].y}px)` }}>
                  <Link href={p.href} ref={el => { links.current[i] = el }} onClick={() => setOpen(false)}
                    className="flex h-16 w-16 flex-col items-center justify-center rounded-full border text-center transition hover:scale-110 focus:scale-110 focus:outline-none"
                    style={{ borderColor: `${ringColor}66`, background: 'rgba(0,10,30,0.92)', color: ringColor }}>
                    <span aria-hidden="true" className="text-lg leading-none">{p.icon}</span>
                    <span className="mt-0.5 font-mono text-[8px]">{p.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      )}
    </>
  )
}
