// Accès aux données : Supabase (production, Vercel) ou mémoire du processus (tests locaux uniquement).
// Vercel n'a ni mémoire partagée ni processus permanent : l'état du quiz DOIT vivre dans une base externe.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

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

function supabaseClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new DbConfigError('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis')
  return createClient(url, key, { auth: { persistSession: false } })
}

function supabaseDb(): Db {
  const sb = supabaseClient()

  // Map de correspondance clés Redis → tables/colonnes Supabase
  const tableFor = (key: string) => {
    if (key === 'qz:cur') return 'game'
    if (key === 'qz:pub') return 'game_pub'
    if (key === 'qz:order') return 'game_order'
    if (key === 'qz:players') return 'players'
    if (key === 'qz:pseudos') return 'players'
    if (key === 'qz:pn') return 'seq'
    if (key === 'qz:lock') return 'locks'
    if (key.startsWith('qz:ans:')) return 'answers'
    if (key === 'qz:react') return 'reactions'
    if (key === 'qz:rseq') return 'seq'
    if (key.startsWith('qz:rl:')) return 'rate_limits'
    throw new Error(`Clé inconnue: ${key}`)
  }

  return {
    // KV simple (game, game_pub, game_order, seq, locks)
    async get<T>(k: string) {
      const table = tableFor(k)
      if (table === 'game') {
        const { data } = await sb.from('game').select('*').eq('id', 1).single()
        if (!data) return null
        // Convert snake_case to camelCase for Cur type
        return {
          gid: data.gid,
          phase: data.phase,
          idx: data.idx,
          startsAt: Number(data.starts_at),
          endsAt: Number(data.ends_at)
        } as T
      }
      if (table === 'game_pub') {
        const { data } = await sb.from('game_pub').select('*').eq('id', 1).single()
        if (!data) return null
        return {
          gid: data.gid,
          phase: data.phase,
          idx: data.idx,
          total: data.total,
          q: data.q,
          reveal: data.reveal,
          top: data.top,
          board: data.board,
          v: Number(data.v)
        } as T
      }
      if (table === 'game_order') {
        const { data } = await sb.from('game_order').select('*').eq('id', 1).single()
        return (data?.questions as T) ?? null
      }
      if (table === 'seq') {
        const { data } = await sb.from('sequences').select('value').eq('name', k).single()
        return (data?.value as T) ?? null
      }
      if (table === 'locks') {
        const { data } = await sb.from('locks').select('expires_at').eq('name', k).single()
        if (!data) return null
        return (Date.now() < new Date(data.expires_at).getTime()) as T
      }
      throw new Error(`get non supporté pour ${k}`)
    },

    async set(k: string, v: unknown, o?: { nx?: boolean; px?: number }) {
      const table = tableFor(k)
      if (table === 'game') {
        const obj = v as { gid?: string; phase: string; idx: number; startsAt: number; endsAt: number }
        const { error } = await sb.from('game').upsert({
          id: 1,
          gid: obj.gid,
          phase: obj.phase,
          idx: obj.idx,
          starts_at: obj.startsAt,
          ends_at: obj.endsAt
        }, { onConflict: 'id' })
        if (error) throw error
        return !o?.nx
      }
      if (table === 'game_pub') {
        const obj = v as { gid?: string; phase: string; idx: number; total: number; q?: unknown; reveal?: unknown; top: unknown; board?: unknown; v: number }
        const { error } = await sb.from('game_pub').upsert({
          id: 1,
          gid: obj.gid,
          phase: obj.phase,
          idx: obj.idx,
          total: obj.total,
          q: obj.q,
          reveal: obj.reveal,
          top: obj.top,
          board: obj.board,
          v: obj.v
        }, { onConflict: 'id' })
        if (error) throw error
        return !o?.nx
      }
      if (table === 'game_order') {
        const { error } = await sb.from('game_order').upsert({ id: 1, questions: v }, { onConflict: 'id' })
        if (error) throw error
        return !o?.nx
      }
      if (table === 'seq') {
        const { error } = await sb.from('sequences').upsert({ name: k, value: v }, { onConflict: 'name' })
        if (error) throw error
        return !o?.nx
      }
      if (table === 'locks') {
        const expiresAt = o?.px ? new Date(Date.now() + o.px).toISOString() : new Date(Date.now() + 86400000).toISOString()
        const { error } = await sb.from('locks').upsert({ name: k, expires_at: expiresAt }, { onConflict: 'name' })
        if (error) throw error
        return !o?.nx
      }
      throw new Error(`set non supporté pour ${k}`)
    },

    async del(...ks: string[]) {
      for (const k of ks) {
        const table = tableFor(k)
        if (table === 'game' || table === 'game_pub' || table === 'game_order') {
          await sb.from(table).delete().eq('id', 1)
        } else if (table === 'seq') {
          await sb.from('sequences').delete().eq('name', k)
        } else if (table === 'locks') {
          await sb.from('locks').delete().eq('name', k)
        } else if (table === 'players') {
          await sb.from('players').delete().neq('id', '00000000-0000-0000-0000-000000000000')
        } else if (table === 'answers') {
          await sb.from('answers').delete().neq('question_index', -1)
        } else if (table === 'reactions') {
          await sb.from('reactions').delete().neq('id', '00000000-0000-0000-0000-000000000000')
        } else if (table === 'rate_limits') {
          await sb.from('rate_limits').delete().neq('key', '')
        }
      }
    },

    // Hash (players, pseudos)
    async hget<T>(k: string, f: string) {
      if (tableFor(k) === 'players') {
        const { data } = await sb.from('players').select('nickname, score, player_number, delta').eq('token', f).single()
        if (!data) return null
        return { n: data.player_number, pseudo: data.nickname, score: data.score, delta: data.delta } as T
      }
      throw new Error(`hget non supporté pour ${k}`)
    },

    async hgetall<T>(k: string) {
      if (tableFor(k) === 'players') {
        const { data } = await sb.from('players').select('token, nickname, score, player_number, delta')
        return Object.fromEntries((data ?? []).map(p => [p.token, { n: p.player_number, pseudo: p.nickname, score: p.score, delta: p.delta }])) as Record<string, T>
      }
      if (tableFor(k) === 'answers') {
        const questionIndex = parseInt(k.replace('qz:ans:', ''))
        const { data } = await sb
          .from('answers')
          .select('player_id, choice, answered_at_ms')
          .eq('question_index', questionIndex)
        if (!data) return {} as Record<string, T>
        // Map player_id -> player_number pour correspondre à l'interface Redis
        const playerIds = data.map(a => a.player_id)
        const { data: players } = await sb.from('players').select('id, player_number').in('id', playerIds)
        const idToNumber = Object.fromEntries((players ?? []).map(p => [p.id, p.player_number]))
        const result: Record<string, T> = {}
        for (const a of data) {
          const n = idToNumber[a.player_id]
          if (n !== undefined) result[String(n)] = { c: a.choice, t: a.answered_at_ms } as T
        }
        return result
      }
      throw new Error(`hgetall non supporté pour ${k}`)
    },

    async hset(k: string, o: Record<string, unknown>) {
      if (tableFor(k) === 'players') {
        for (const [token, val] of Object.entries(o)) {
          const p = val as { n: number; pseudo: string; score: number; delta: number }
          const { error } = await sb.from('players').upsert({
            token,
            player_number: p.n,
            nickname: p.pseudo,
            score: p.score,
            delta: p.delta
          }, { onConflict: 'token' })
          if (error) throw error
        }
        return
      }
      throw new Error(`hset non supporté pour ${k}`)
    },

    async hsetnx(k: string, f: string, v: unknown) {
      if (tableFor(k) === 'players') {
        const { error } = await sb.from('players').insert({ token: f, ...(v as object) })
        return !error
      }
      if (tableFor(k) === 'answers') {
        const questionIndex = parseInt(k.replace('qz:ans:', ''))
        const { data: player } = await sb.from('players').select('id').eq('player_number', parseInt(f)).single()
        if (!player) return false
        const answer = v as { c: number; t: number }
        const { error } = await sb.from('answers').insert({
          question_index: questionIndex,
          player_id: player.id,
          choice: answer.c,
          answered_at_ms: answer.t,
          answered_at: new Date(answer.t).toISOString()
        })
        return !error
      }
      throw new Error(`hsetnx non supporté pour ${k}`)
    },

    async hdel(k: string, f: string) {
      if (tableFor(k) === 'players') {
        await sb.from('players').delete().eq('token', f)
        return
      }
      throw new Error(`hdel non supporté pour ${k}`)
    },

    async hlen(k: string) {
      if (tableFor(k) === 'players') {
        const { count } = await sb.from('players').select('*', { count: 'exact', head: true })
        return count ?? 0
      }
      throw new Error(`hlen non supporté pour ${k}`)
    },

    // Set (pseudos)
    async sadd(k: string, m: string) {
      if (tableFor(k) === 'players') {
        const { data, error } = await sb.from('players').select('id').ilike('nickname', m).limit(1)
        if (error) throw error
        return data.length === 0 // true si pseudo libre
      }
      throw new Error(`sadd non supporté pour ${k}`)
    },

    async srem(k: string, m: string) {
      if (tableFor(k) === 'players') {
        await sb.from('players').delete().ilike('nickname', m)
        return
      }
      throw new Error(`srem non supporté pour ${k}`)
    },

    // Incr (sequences, rate_limits)
    async incr(k: string, ttlSec?: number) {
      const table = tableFor(k)
      if (table === 'seq') {
        const { data } = await sb.rpc('increment_sequence', { seq_name: k })
        return (data as number) ?? 1
      }
      if (table === 'rate_limits') {
        const windowStart = new Date(Date.now() - (ttlSec ?? 60) * 1000).toISOString()
        const { data } = await sb.rpc('increment_rate_limit', { rl_key: k, window_start: windowStart })
        return (data as number) ?? 1
      }
      throw new Error(`incr non supporté pour ${k}`)
    },

    // Lists (reactions)
    async lpushTrim(k: string, v: unknown, max: number) {
      if (tableFor(k) === 'reactions') {
        const r = v as { s: number; e: string; n: string; p: number }
        await sb.from('reactions').insert({ seq: r.s, emoji: r.e, nickname: r.n, player_number: r.p })
        // Trim: garder seulement les derniers max
        await sb.rpc('trim_reactions', { max_count: max })
        return
      }
      throw new Error(`lpushTrim non supporté pour ${k}`)
    },

    async lrange<T>(k: string, n: number) {
      if (tableFor(k) === 'reactions') {
        const { data } = await sb.from('reactions').select('seq, emoji, nickname, player_number').order('seq', { ascending: false }).limit(n)
        return (data ?? []).reverse() as T[]
      }
      throw new Error(`lrange non supporté pour ${k}`)
    }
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
  const hasSupabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  if (hasSupabase) return (db = supabaseDb())
  if (!process.env.VERCEL && (process.env.NODE_ENV !== 'production' || process.env.QUIZ_ALLOW_MEMORY === '1')) {
    console.warn('[QUIZ] Mode MÉMOIRE (tests locaux uniquement) : aucune base Supabase configurée.')
    return (db = memory())
  }
  throw new DbConfigError('Base de données non configurée (Supabase).')
}