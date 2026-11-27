'use client'
import { useEffect, useRef, useState } from 'react'
import type { Pub } from '@/lib/game'
import { api, useClock, useNow, usePoll, useReactions } from './hooks'
import { emitFly, FlyLayer } from './fly'
import { Brand, LETTERS, ordinal, Pill, Podium } from './ui'

type Me = { token: string; n: number; pseudo: string; gid: string }
type State = Pub & { count: number }
const EMOJIS = ['👏', '🔥', '😂', '😮', '❤️', '🎉', '💡', '🚀', '🤖', '🌍', '💪', '🙌']

export function PlayClient() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const [pub, setPub] = useState<State | null>(null)
  const [choice, setChoice] = useState<{ idx: number; c: number } | null>(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const clock = useClock()
  const now = useNow(clock)
  const ticked = useRef(-1)

  useEffect(() => { try { const r = localStorage.getItem('qz_me'); setMe(r ? JSON.parse(r) : null) } catch { setMe(null) } }, [])
  usePoll<State & { error?: string }>('/api/state', 1200, (d, s) => { if (s === 200) { setPub(d); setError('') } else setError(d.error || 'Connexion au quiz impossible.') })
  useReactions((b) => emitFly(b), me?.n)

  const forget = () => { try { localStorage.removeItem('qz_me') } catch { } setMe(null); setChoice(null) }
  useEffect(() => { if (me && pub && pub.gid !== me.gid) forget() }, [me, pub])
  // retrouver sa réponse après un rechargement de page
  useEffect(() => { if (!pub || pub.phase === 'lobby') return; try { const r = JSON.parse(sessionStorage.getItem('qz_ans') || 'null'); if (r && r.gid === pub.gid && r.idx === pub.idx && !choice) setChoice({ idx: r.idx, c: r.c }) } catch { } }, [pub?.idx, pub?.gid]) // eslint-disable-line react-hooks/exhaustive-deps
  // filet de sécurité : si l'animateur n'a pas clos la question, un joueur le fait après le délai
  useEffect(() => {
    if (pub?.phase !== 'question' || !pub.q || ticked.current === pub.idx) return
    const wait = Math.max(0, pub.q.endsAt + 3000 + Math.random() * 2500 - clock())
    const id = setTimeout(() => { ticked.current = pub.idx; api('/api/tick') }, wait)
    return () => clearTimeout(id)
  }, [pub?.phase, pub?.idx]) // eslint-disable-line react-hooks/exhaustive-deps

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400) }

  async function join(pseudo: string) {
    const r = await api<{ token: string; n: number; pseudo: string; gid: string; error?: string }>('/api/join', { pseudo })
    if (!r.ok) return r.error || 'Erreur'
    const m = { token: r.token, n: r.n, pseudo: r.pseudo, gid: r.gid }
    try { localStorage.setItem('qz_me', JSON.stringify(m)) } catch { }
    setMe(m)
    return ''
  }
  async function answer(i: number) {
    if (!me || !pub) return
    setChoice({ idx: pub.idx, c: i })
    try { sessionStorage.setItem('qz_ans', JSON.stringify({ gid: pub.gid, idx: pub.idx, c: i })) } catch { }
    const r = await api<{ error?: string; reset?: boolean }>('/api/answer', { token: me.token, choice: i, idx: pub.idx })
    if (r.reset) return forget()
    if (!r.ok && r.status !== 409) { setChoice(null); say(r.error || 'Réponse refusée') }
    else if (!r.ok) say(r.error || '')
  }
  async function react(e: string) {
    if (!me) return
    emitFly([{ e, n: me.pseudo }])
    const r = await api('/api/react', { token: me.token, emoji: e })
    if (r.status === 429) say('Doucement, une réaction à la fois 😄')
  }

  if (me === undefined) return <div className="app" />
  if (!me) return <><div className="app"><JoinScreen onJoin={join} down={error} /></div><FlyLayer /></>

  const board = pub?.board
  const idxInBoard = board ? board.findIndex((b) => b[0] === me.n) : -1
  const mine = board ? (idxInBoard >= 0 ? { rank: idxInBoard + 1, score: board[idxInBoard][1], delta: board[idxInBoard][2] } : { rank: board.length + 1, score: 0, delta: 0 }) : null
  const myScore = mine?.score ?? 0

  let body: React.ReactNode = <div className="center"><p className="muted">Connexion…</p></div>
  if (pub) {
    const q = pub.q
    if (pub.phase === 'lobby') body = (
      <div className="center">
        <div className="big">🎉</div>
        <h1>Tu es dans la partie, <span className="orange">{me.pseudo}</span> !</h1>
        <p className="muted">En attente du lancement par l’animateur…</p>
        <Pill>{pub.count} joueur{pub.count > 1 ? 's' : ''} connecté{pub.count > 1 ? 's' : ''}</Pill>
        <p className="muted">Astuce : envoie des réactions avec les stickers en bas de l’écran !</p>
      </div>
    )
    else if (pub.phase === 'question' && q) {
      const t = now || clock()
      const before = t < q.startsAt
      const left = Math.max(0, q.endsAt - t)
      const done = choice && choice.idx === pub.idx
      body = before ? (
        <div className="center">
          <Pill>Question {pub.idx + 1} / {pub.total}</Pill>
          <h2>Prépare-toi… cette question vaut <span className="orange">{q.value} pts</span></h2>
          <div className="ready">{Math.max(1, Math.ceil((q.startsAt - t) / 1000))}</div>
        </div>
      ) : (
        <div>
          <div className="topbar"><Pill>Question {pub.idx + 1} / {pub.total}</Pill></div>
          <div className="timer"><i style={{ width: Math.min(100, (left / q.duration) * 100) + '%', transition: 'width .25s linear' }} /></div>
          <div className="qtext">{q.text}</div>
          <div className="opts">
            {q.options.map((o, i) => (
              <button key={i} className={`opt c${i}` + (done && choice!.c === i ? ' chosen' : '')} disabled={Boolean(done) || left <= 0} onClick={() => answer(i)}><b>{LETTERS[i]}</b><span>{o}</span></button>
            ))}
          </div>
          {done ? <p className="muted" style={{ textAlign: 'center', marginTop: 16, fontWeight: 700 }}>Réponse enregistrée</p> : left <= 0 ? <p className="muted" style={{ textAlign: 'center', marginTop: 16 }}>Temps écoulé…</p> : null}
        </div>
      )
    } else if (pub.phase === 'reveal' && q && pub.reveal) {
      const r = pub.reveal
      const answered = choice && choice.idx === pub.idx
      const ok = answered && choice!.c === r.correct
      body = (
        <div>
          <div className="topbar"><Pill>{me.pseudo}</Pill><Pill orange>{myScore} pts</Pill></div>
          <div className="card" style={{ textAlign: 'center', marginBottom: 14 }}>
            <div className={ok ? 'big good' : 'big bad'}>{ok && mine ? '+' + mine.delta : '0'}</div>
            <h2>{!answered ? 'Temps écoulé…' : ok ? 'Bonne réponse !' : 'Raté…'}</h2>
            {mine && <p className="muted">Tu es {ordinal(mine.rank)} sur {Math.max(pub.count, board!.length)}</p>}
          </div>
          <div className="opts">{q.options.map((o, i) => <div key={i} className={`opt c${i}` + (i === r.correct ? ' right' : ' wrong')}><b>{LETTERS[i]}</b><span>{o}</span></div>)}</div>
          <p className="muted" style={{ margin: '14px 4px' }}>💡 {r.explain}</p>
          <ul className="board">
            {pub.top.slice(0, 5).map((p, i) => <li key={p.n} className={p.n === me.n ? 'me' : ''}><span>{i + 1}. {p.pseudo}</span><span>{p.score}</span></li>)}
            {mine && mine.rank > 5 && <li className="me"><span>{mine.rank}. {me.pseudo}</span><span>{mine.score}</span></li>}
          </ul>
        </div>
      )
    } else if (pub.phase === 'final') body = (
      <div>
        <div className="topbar"><Pill>{me.pseudo}</Pill><Pill orange>{myScore} pts</Pill></div>
        <div className="center">
          <h1>Quiz terminé !</h1>
          {mine && <p className="big orange">{ordinal(mine.rank)}</p>}
          <p className="muted">Ton score final : {myScore} points</p>
          <Podium top={pub.top} />
          <p className="muted">Merci d’avoir joué avec ABIFA d’Agori ! 🌍</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="app"><div style={{ flex: 1 }}>{body}</div></div>
      <FlyLayer />
      <div className="reactbar">{EMOJIS.map((e) => <button key={e} type="button" aria-label={'Réaction ' + e} onClick={() => react(e)}>{e}</button>)}</div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}

function JoinScreen({ onJoin, down }: { onJoin: (p: string) => Promise<string>; down: string }) {
  const [pseudo, setPseudo] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form className="center" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(await onJoin(pseudo)); setBusy(false) }}>
      <Brand center />
      <h1>Prêt à <span className="orange">jouer</span> ?</h1>
      <p className="muted">15 questions sur les événements numériques au Bénin, 4 réponses et une seule est vraie. Gagne un maximum de points !</p>
      <input className="text" value={pseudo} onChange={(e) => setPseudo(e.target.value)} maxLength={16} placeholder="Ton pseudo" autoComplete="nickname" aria-label="Pseudo" autoFocus />
      {(err || down) && <div className="err" role="alert">{err || down}</div>}
      <button className="btn" type="submit" disabled={busy || pseudo.trim().length < 2}>{busy ? 'Connexion…' : 'Rejoindre le quiz'}</button>
    </form>
  )
}
