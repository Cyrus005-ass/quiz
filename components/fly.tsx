'use client'
import { useEffect, useState, type CSSProperties } from 'react'

type In = { e: string; n: string; delay?: number }
type Item = { id: number; e: string; n: string; x: number; size: number; d: number; dx: number; delay: number }
const listeners = new Set<(b: In[]) => void>()
export const emitFly = (b: In[]) => listeners.forEach((l) => l(b))
let uid = 0

/** Stickers qui montent et remplissent l'écran. */
export function FlyLayer() {
  const [items, setItems] = useState<Item[]>([])
  useEffect(() => {
    const l = (b: In[]) => setItems((cur) => [...cur, ...b.slice(0, Math.max(0, 90 - cur.length)).map((r): Item => ({
      id: ++uid, e: r.e, n: r.n, x: 3 + Math.random() * 88, size: 38 + Math.random() * 56, d: 3 + Math.random() * 2.5, dx: Math.random() * 90 - 45, delay: r.delay ?? 0,
    }))])
    listeners.add(l)
    return () => { listeners.delete(l) }
  }, [])
  return (
    <div id="layer" aria-hidden>
      {items.map((i) => (
        <div key={i.id} className="fly" style={{ left: i.x + '%', animationDelay: i.delay + 'ms', '--d': i.d + 's', '--x': i.dx + 'px' } as CSSProperties}
          onAnimationEnd={() => setItems((c) => c.filter((x) => x.id !== i.id))}>
          <em style={{ fontSize: i.size }}>{i.e}</em><small>{i.n}</small>
        </div>
      ))}
    </div>
  )
}
