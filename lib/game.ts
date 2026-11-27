// Logique du quiz. Aucune mémoire partagée (Vercel) : tout l'état est dans la base, chaque fonction est « sans état ».
// Les transitions (lancer, révéler, suivante, réinitialiser) sont protégées par un verrou et sont idempotentes.
import { randomBytes, randomInt } from 'node:crypto'
import { getDb, type Db } from './db'
import { QUESTIONS } from './questions'

export const QSEC = Number(process.env.QUESTION_SECONDS) || 20
export const READY_MS = Number(process.env.READY_SECONDS ?? 3) * 1000 // décompte « Prépare-toi » avant chaque question
export const MAX_PLAYERS = Number(process.env.MAX_PLAYERS) || 400
export const EMOJIS = ['👏', '🔥', '😂', '😮', '❤️', '🎉', '💡', '🚀', '🤖', '🌍', '💪', '🙌']
const VALUES = [100, 200, 300, 400, 500]

export type Phase = 'lobby' | 'question' | 'reveal' | 'final'
export type Cur = { gid: string; phase: Phase; idx: number; startsAt: number; endsAt: number }
type QItem = { q: string; e: string; o: string[]; c: number; v: number }
type Player = { n: number; pseudo: string; score: number; delta: number }
type Answer = { c: number; t: number }
export type Pub = {
  gid: string; phase: Phase; idx: number; total: number
  q?: { text: string; options: string[]; value: number; startsAt: number; endsAt: number; duration: number }
  reveal?: { correct: number; explain: string; counts: number[] }
  top: { n: number; pseudo: string; score: number }[]
  board?: [number, number, number][] // [n, score, delta] pour tous les joueurs, triés
  v: number
}
export type Reaction = { s: number; e: string; n: string; p: number }

const K = { cur: 'qz:cur', order: 'qz:order', pub: 'qz:pub', players: 'qz:players', pseudos: 'qz:pseudos', pn: 'qz:pn', react: 'qz:react', rseq: 'qz:rseq', lock: 'qz:lock', ans: (i: number) => `qz:ans:${i}` }

const shuffle = <T,>(a: T[]): T[] => {
  const r = a.slice()
  for (let i = r.length - 1; i > 0; i--) { const j = randomInt(i + 1); [r[i], r[j]] = [r[j], r[i]] }
  return r
}

// ---------- Création / lecture ----------
async function ensureGame(db: Db): Promise<Cur> {
  let cur = await db.get<Cur>(K.cur)
  if (!cur) {
    await db.set(K.cur, { gid: randomBytes(6).toString('hex'), phase: 'lobby', idx: -1, startsAt: 0, endsAt: 0 } satisfies Cur, { nx: true })
    cur = (await db.get<Cur>(K.cur))!
  }
  await db.set(K.pub, { gid: cur.gid, phase: cur.phase, idx: cur.idx, total: QUESTIONS.length, top: [], v: Date.now() } satisfies Pub, { nx: true })
  return cur
}

/** État public (identique pour tous les joueurs → mis en cache par le CDN de Vercel). */
export async function getPublic(): Promise<Pub & { count: number }> {
  const db = getDb()
  let [pub, count] = await Promise.all([db.get<Pub>(K.pub), db.hlen(K.players)])
  if (!pub) { await ensureGame(db); pub = await db.get<Pub>(K.pub) }
  return { ...pub!, count }
}

export async function hostState() {
  const db = getDb()
  const pub = await getPublic()
  const out: Record<string, unknown> = { ...pub, serverNow: Date.now() }
  if (pub.phase === 'question') out.answered = await db.hlen(K.ans(pub.idx))
  if (pub.phase === 'lobby') {
    const players = Object.values(await db.hgetall<Player>(K.players))
    out.lobby = players.sort((a, b) => a.n - b.n).slice(0, 300).map((p) => ({ n: p.n, pseudo: p.pseudo }))
  }
  return out
}

// ---------- Joueurs ----------
const PSEUDO = /^[\p{L}\p{N} _.\-']{2,16}$/u
export type JoinResult = { token: string; n: number; pseudo: string; gid: string } | { error: string; status: number }

export async function join(pseudoRaw: string, token?: string): Promise<JoinResult> {
  const db = getDb()
  const cur = await ensureGame(db)
  if (token) {
    const p = await db.hget<Player>(K.players, token)
    if (p) return { token, n: p.n, pseudo: p.pseudo, gid: cur.gid }
  }
  const pseudo = pseudoRaw.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (!PSEUDO.test(pseudo)) return { error: 'Pseudo de 2 à 16 caractères (lettres, chiffres, espace, - _ .).', status: 400 }
  if ((await db.hlen(K.players)) >= MAX_PLAYERS) return { error: 'La partie est complète.', status: 403 }
  if (!(await db.sadd(K.pseudos, pseudo.toLowerCase()))) return { error: 'Ce pseudo est déjà pris, choisissez-en un autre.', status: 409 }
  const n = await db.incr(K.pn)
  const t = randomBytes(16).toString('hex')
  await db.hset(K.players, { [t]: { n, pseudo, score: 0, delta: 0 } satisfies Player })
  return { token: t, n, pseudo, gid: cur.gid }
}

export async function submitAnswer(token: string, choice: number, idx: number): Promise<{ ok: true } | { error: string; status: number; reset?: boolean }> {
  const db = getDb()
  const [cur, p] = await Promise.all([db.get<Cur>(K.cur), db.hget<Player>(K.players, token)])
  if (!p) return { error: 'Joueur inconnu.', status: 401, reset: true }
  if (!cur || cur.phase !== 'question' || cur.idx !== idx) return { error: 'Cette question est terminée.', status: 409 }
  const now = Date.now()
  if (now < cur.startsAt - 300) return { error: 'La question n’a pas encore commencé.', status: 409 }
  if (now > cur.endsAt + 1000) return { error: 'Temps écoulé.', status: 409 }
  if (!(await db.hsetnx(K.ans(cur.idx), String(p.n), { c: choice, t: Math.min(now, cur.endsAt) } satisfies Answer))) return { error: 'Déjà répondu.', status: 409 }
  return { ok: true }
}

// ---------- Transitions (verrouillées) ----------
async function withLock<T>(fn: () => Promise<T>): Promise<T | 'busy'> {
  const db = getDb()
  if (!(await db.set(K.lock, 1, { nx: true, px: 8000 }))) return 'busy'
  try { return await fn() } finally { await db.del(K.lock) }
}

async function openQuestion(db: Db, cur: Cur, order: QItem[], idx: number) {
  const startsAt = Date.now() + READY_MS
  const endsAt = startsAt + QSEC * 1000
  const it = order[idx]
  await Promise.all([
    db.set(K.cur, { ...cur, phase: 'question', idx, startsAt, endsAt } satisfies Cur),
    db.set(K.pub, { gid: cur.gid, phase: 'question', idx, total: order.length, q: { text: it.q, options: it.o, value: it.v, startsAt, endsAt, duration: QSEC * 1000 }, top: [], v: Date.now() } satisfies Pub),
  ])
}

async function reveal(db: Db) {
  const cur = await db.get<Cur>(K.cur)
  if (!cur || cur.phase !== 'question') return
  const order = (await db.get<QItem[]>(K.order))!
  const it = order[cur.idx]
  const [answers, players] = await Promise.all([db.hgetall<Answer>(K.ans(cur.idx)), db.hgetall<Player>(K.players)])
  const counts = [0, 0, 0, 0]
  const total = QSEC * 1000
  const updates: Record<string, Player> = {}
  for (const [token, p] of Object.entries(players)) {
    const a = answers[String(p.n)]
    let delta = 0
    if (a) {
      counts[a.c] += 1
      if (a.c === it.c) delta = it.v + Math.round(it.v * 0.5 * (Math.max(0, Math.min(total, cur.endsAt - a.t)) / total)) // valeur + bonus de rapidité (jusqu'à +50 %)
    }
    updates[token] = { ...p, delta, score: p.score + delta }
  }
  const ranked = Object.values(updates).sort((a, b) => b.score - a.score || a.n - b.n)
  const pub: Pub = {
    gid: cur.gid, phase: 'reveal', idx: cur.idx, total: order.length,
    q: { text: it.q, options: it.o, value: it.v, startsAt: cur.startsAt, endsAt: cur.endsAt, duration: total },
    reveal: { correct: it.c, explain: it.e, counts },
    top: ranked.slice(0, 10).map((p) => ({ n: p.n, pseudo: p.pseudo, score: p.score })),
    board: ranked.map((p) => [p.n, p.score, p.delta]),
    v: Date.now(),
  }
  await db.hset(K.players, updates)
  await Promise.all([db.set(K.cur, { ...cur, phase: 'reveal' } satisfies Cur), db.set(K.pub, pub)])
}

/** Filet de sécurité : n'importe quel client peut demander la fin d'une question dont le temps est écoulé. */
export async function tick(): Promise<void> {
  const db = getDb()
  const cur = await db.get<Cur>(K.cur)
  if (cur && cur.phase === 'question' && Date.now() >= cur.endsAt + 1500) await withLock(() => reveal(db))
}

export async function hostAction(action: string, body: Record<string, unknown>): Promise<{ ok: true } | { error: string }> {
  const db = getDb()
  const run = async (fn: () => Promise<{ ok: true } | { error: string }>) => { const r = await withLock(fn); return r === 'busy' ? { error: 'Action en cours, réessayez.' } : r }
  if (action === 'start') return run(async () => {
    const cur = await ensureGame(db)
    if (cur.phase !== 'lobby') return { error: 'Le quiz a déjà commencé.' }
    if ((await db.hlen(K.players)) < 1) return { error: 'Aucun joueur inscrit.' }
    const order: QItem[] = shuffle(QUESTIONS).map((x) => {
      const opts = shuffle(x.a.map((text, i) => ({ text, ok: i === 0 })))
      return { q: x.q, e: x.e, o: opts.map((o) => o.text), c: opts.findIndex((o) => o.ok), v: VALUES[randomInt(VALUES.length)] }
    })
    await db.set(K.order, order)
    await openQuestion(db, cur, order, 0)
    return { ok: true }
  })
  if (action === 'reveal') return run(async () => { await reveal(db); return { ok: true } })
  if (action === 'next') return run(async () => {
    const cur = await db.get<Cur>(K.cur)
    if (!cur || cur.phase !== 'reveal') return { error: 'Pas maintenant.' }
    const order = (await db.get<QItem[]>(K.order))!
    if (cur.idx + 1 >= order.length) {
      const pub = (await db.get<Pub>(K.pub))!
      await Promise.all([db.set(K.cur, { ...cur, phase: 'final' } satisfies Cur), db.set(K.pub, { ...pub, phase: 'final', q: undefined, reveal: undefined, v: Date.now() })])
    } else await openQuestion(db, cur, order, cur.idx + 1)
    return { ok: true }
  })
  if (action === 'kick') return run(async () => {
    const n = Number(body.n)
    const entry = Object.entries(await db.hgetall<Player>(K.players)).find(([, p]) => p.n === n)
    if (!entry) return { error: 'Joueur introuvable.' }
    await Promise.all([db.hdel(K.players, entry[0]), db.srem(K.pseudos, entry[1].pseudo.toLowerCase())])
    return { ok: true }
  })
  if (action === 'reset') {
    await db.del(K.cur, K.order, K.pub, K.players, K.pseudos, K.pn, K.react, K.rseq, K.lock, ...QUESTIONS.map((_, i) => K.ans(i)))
    await ensureGame(db)
    return { ok: true }
  }
  return { error: 'Action inconnue.' }
}

// ---------- Réactions ----------
export async function addReaction(token: string, emoji: string): Promise<{ ok: true } | { status: number }> {
  const db = getDb()
  if (!EMOJIS.includes(emoji)) return { status: 400 }
  const p = await db.hget<Player>(K.players, token)
  if (!p) return { status: 401 }
  if ((await db.incr(`qz:rl:r:${p.n}`, 1)) > 4) return { status: 429 } // 4 réactions par seconde et par joueur
  const s = await db.incr(K.rseq)
  await db.lpushTrim(K.react, { s, e: emoji, n: p.pseudo, p: p.n } satisfies Reaction, 80)
  return { ok: true }
}

export async function getReactions(): Promise<{ seq: number; items: Reaction[] }> {
  const items = await getDb().lrange<Reaction>(K.react, 60)
  return { seq: items.reduce((m, r) => Math.max(m, r.s), 0), items }
}

export async function rateLimit(key: string, max: number, windowSec: number): Promise<boolean> {
  return (await getDb().incr(`qz:rl:${key}`, windowSec)) > max
}
