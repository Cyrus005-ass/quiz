// Accès aux données : Upstash Redis (production, Vercel) ou mémoire du processus (tests locaux uniquement).
// Vercel n'a ni mémoire partagée ni processus permanent : l'état du quiz DOIT vivre dans une base externe.
import { Redis } from '@upstash/redis'

export interface Db {
  get<T>(k: string): Promise<T | null>
  set(k: string, v: unknown, o?: { nx?: boolean; px?: number }): Promise<boolean>
  del(...k: string[]): Promise<void>
  hget<T>(k: string, f: string): Promise<T | null>
  hgetall<T>(k: string): Promise<Record<string, T>>
  hset(k: string, o: Record<string, unknown>): Promise<void>
  hsetnx(k: string, f: string, v: unknown): Promise<boolean>
  hdel(k: string, f: string): Promise<void>
  hlen(k: string): Promise<number>
  sadd(k: string, m: string): Promise<boolean>
  srem(k: string, m: string): Promise<void>
  incr(k: string, ttlSec?: number): Promise<number>
  lpushTrim(k: string, v: unknown, max: number): Promise<void>
  lrange<T>(k: string, n: number): Promise<T[]>
}

export class DbConfigError extends Error {}

function upstash(url: string, token: string): Db {
  const r = new Redis({ url, token })
  return {
    get: async (k) => (await r.get(k)) as never,
    set: async (k, v, o) => {
      const res = await r.set(k, v as never, { ...(o?.nx ? { nx: true as const } : {}), ...(o?.px ? { px: o.px } : {}) } as never)
      return res === 'OK'
    },
    del: async (...k) => { if (k.length) await r.del(...k) },
    hget: async (k, f) => (await r.hget(k, f)) as never,
    hgetall: async (k) => ((await r.hgetall(k)) ?? {}) as never,
    hset: async (k, o) => { if (Object.keys(o).length) await r.hset(k, o as never) },
    hsetnx: async (k, f, v) => (await r.hsetnx(k, f, v as never)) === 1,
    hdel: async (k, f) => { await r.hdel(k, f) },
    hlen: async (k) => await r.hlen(k),
    sadd: async (k, m) => (await r.sadd(k, m)) === 1,
    srem: async (k, m) => { await r.srem(k, m) },
    incr: async (k, ttl) => {
      const p = r.pipeline().incr(k)
      if (ttl) p.expire(k, ttl, 'NX')
      return (await p.exec<[number]>())[0]
    },
    lpushTrim: async (k, v, max) => { await r.pipeline().lpush(k, v as never).ltrim(k, 0, max - 1).exec() },
    lrange: async (k, n) => (await r.lrange(k, 0, n - 1)) as never,
  }
}

type Mem = { kv: Map<string, { v: unknown; exp?: number }>; hash: Map<string, Map<string, unknown>>; set: Map<string, Set<string>>; list: Map<string, unknown[]> }
const clone = <T,>(v: T): T => (v === undefined ? v : structuredClone(v))

function memory(): Db {
  const g = globalThis as unknown as { __quizMem?: Mem }
  const m = (g.__quizMem ??= { kv: new Map(), hash: new Map(), set: new Map(), list: new Map() })
  const live = (k: string) => { const e = m.kv.get(k); if (e && e.exp && e.exp < Date.now()) { m.kv.delete(k); return undefined } return e }
  const h = (k: string) => m.hash.get(k) ?? m.hash.set(k, new Map()).get(k)!
  return {
    get: async (k) => (clone(live(k)?.v) ?? null) as never,
    set: async (k, v, o) => { if (o?.nx && live(k)) return false; m.kv.set(k, { v: clone(v), exp: o?.px ? Date.now() + o.px : undefined }); return true },
    del: async (...ks) => { for (const k of ks) { m.kv.delete(k); m.hash.delete(k); m.set.delete(k); m.list.delete(k) } },
    hget: async (k, f) => (clone(m.hash.get(k)?.get(f)) ?? null) as never,
    hgetall: async (k) => Object.fromEntries([...(m.hash.get(k) ?? [])].map(([f, v]) => [f, clone(v)])) as never,
    hset: async (k, o) => { for (const [f, v] of Object.entries(o)) h(k).set(f, clone(v)) },
    hsetnx: async (k, f, v) => { if (h(k).has(f)) return false; h(k).set(f, clone(v)); return true },
    hdel: async (k, f) => { m.hash.get(k)?.delete(f) },
    hlen: async (k) => m.hash.get(k)?.size ?? 0,
    sadd: async (k, x) => { const s = m.set.get(k) ?? m.set.set(k, new Set()).get(k)!; if (s.has(x)) return false; s.add(x); return true },
    srem: async (k, x) => { m.set.get(k)?.delete(x) },
    incr: async (k, ttl) => {
      const e = live(k)
      const n = ((e?.v as number) ?? 0) + 1
      m.kv.set(k, { v: n, exp: e?.exp ?? (ttl ? Date.now() + ttl * 1000 : undefined) })
      return n
    },
    lpushTrim: async (k, v, max) => { const l = m.list.get(k) ?? m.list.set(k, []).get(k)!; l.unshift(clone(v)); l.length = Math.min(l.length, max) },
    lrange: async (k, n) => clone((m.list.get(k) ?? []).slice(0, n)) as never,
  }
}

let db: Db | undefined
export function getDb(): Db {
  if (db) return db
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN
  if (url && token) return (db = upstash(url, token))
  if (!process.env.VERCEL && (process.env.NODE_ENV !== 'production' || process.env.QUIZ_ALLOW_MEMORY === '1')) {
    console.warn('[QUIZ] Mode MÉMOIRE (tests locaux uniquement) : aucune base Upstash configurée.')
    return (db = memory())
  }
  throw new DbConfigError('Base de données non configurée (Upstash Redis).')
}
