'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Reaction } from '@/lib/game'

export async function api<T = Record<string, unknown>>(path: string, body?: unknown): Promise<{ ok: boolean; status: number } & T> {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
    const j = await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, ...j }
  } catch {
    return { ok: false, status: 0, error: 'Connexion impossible. Vérifiez votre réseau.' } as never
  }
}

/** Interroge une adresse toutes les `ms` millisecondes (en pause quand l'onglet est caché). */
export function usePoll<T>(url: string | null, ms: number, onData: (d: T, status: number) => void) {
  const cb = useRef(onData)
  cb.current = onData
  useEffect(() => {
    if (!url) return
    let dead = false
    let timer: ReturnType<typeof setTimeout>
    const loop = async () => {
      if (!document.hidden) {
        try {
          const r = await fetch(url, { cache: 'no-store' })
          const d = await r.json().catch(() => null)
          if (!dead && d) cb.current(d as T, r.status)
        } catch {}
      }
      if (!dead) timer = setTimeout(loop, ms)
    }
    loop()
    const wake = () => { if (!document.hidden) { clearTimeout(timer); loop() } }
    document.addEventListener('visibilitychange', wake)
    return () => { dead = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake) }
  }, [url, ms])
}

/** Décalage entre l'horloge du téléphone et celle du serveur (échantillon au plus faible délai aller-retour). */
export function useClock() {
  const off = useRef(0)
  useEffect(() => {
    let dead = false
    const sync = async () => {
      let best: { rtt: number; o: number } | null = null
      for (let i = 0; i < 3; i++) {
        const t0 = Date.now()
        try {
          const { t } = await (await fetch('/api/time', { cache: 'no-store' })).json()
          const t1 = Date.now()
          const rtt = t1 - t0
          if (!best || rtt < best.rtt) best = { rtt, o: t + rtt / 2 - t1 }
        } catch {}
      }
      if (best && !dead) off.current = best.o
    }
    sync()
    const id = setInterval(sync, 60_000)
    return () => { dead = true; clearInterval(id) }
  }, [])
  return useCallback(() => Date.now() + off.current, [])
}

/** Horloge serveur rafraîchie toutes les `ms` ms (pour les décomptes). */
export function useNow(now: () => number, ms = 200) {
  const [t, setT] = useState(0)
  useEffect(() => { setT(now()); const id = setInterval(() => setT(now()), ms); return () => clearInterval(id) }, [now, ms])
  return t
}

/** Récupère les nouvelles réactions (stickers) et les rejoue étalées dans le temps. */
export function useReactions(onBatch: (b: { e: string; n: string; delay: number }[]) => void, skipPlayer?: number) {
  const cb = useRef(onBatch)
  cb.current = onBatch
  const last = useRef<number | null>(null)
  usePoll<{ seq: number; items: Reaction[] }>('/api/reactions', 1000, (d) => {
    if (last.current === null) { last.current = d.seq; return } // pas de rejeu de l'historique
    const fresh = d.items.filter((r) => r.s > last.current! && r.p !== skipPlayer).sort((a, b) => a.s - b.s)
    last.current = Math.max(last.current, d.seq)
    if (fresh.length) cb.current(fresh.slice(-30).map((r, i, a) => ({ e: r.e, n: r.n, delay: Math.round((i / a.length) * 900) })))
  })
}
