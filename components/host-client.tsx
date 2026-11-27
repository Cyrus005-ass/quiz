'use client'
import { useEffect, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import type { Pub } from '@/lib/game'
import { api, useClock, useNow, usePoll, useReactions } from './hooks'
import { emitFly, FlyLayer } from './fly'
import { Brand, LETTERS, Pill, Podium } from './ui'

type HostState = Pub & { count: number; answered?: number; lobby?: { n: number; pseudo: string }[] }

export function HostClient() {
  const [auth, setAuth] = useState<boolean | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [s, setS] = useState<HostState | null>(null)
  const [toast, setToast] = useState('')
  const [qr, setQr] = useState('')
  const clock = useClock()
  const now = useNow(clock, 250)
  const revealed = useRef('')

  useEffect(() => { document.body.classList.add('host'); return () => document.body.classList.remove('host') }, [])
  useEffect(() => { fetch('/api/host/login').then((r) => r.json()).then((c) => { setEnabled(c.enabled); setAuth(Boolean(c.ok)) }).catch(() => setAuth(false)) }, [])
  useEffect(() => {
    try { const q = qrcode(0, 'M'); q.addData(location.origin + '/play'); q.make(); setQr(q.createDataURL(8, 2)) } catch {}
  }, [])
  usePoll<HostState & { error?: string }>(auth ? '/api/host/state' : null, 1000, (d, st) => { if (st === 401) setAuth(false); else if (st === 200) setS(d) })
  useReactions((b) => emitFly(b))

  // La fin de question est déclenchée par l'écran animateur (pas de minuteur côté serveur sur Vercel).
  useEffect(() => {
    if (!s || s.phase !== 'question' || !s.q || !now) return
    const key = `${s.gid}:${s.idx}`
    const allIn = s.count > 0 && (s.answered ?? 0) >= s.count && now > s.q.startsAt + 800
    if ((now >= s.q.endsAt + 300 || allIn) && revealed.current !== key + ':' + Math.floor(now / 3000)) {
      revealed.current = key + ':' + Math.floor(now / 3000)
      api('/api/host/action', { action: 'reveal' })
    }
  }, [s, now])

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2500) }
  async function act(action: string, extra?: object) {
    if (action === 'reset' && !confirm('Réinitialiser le quiz ? Tous les joueurs et scores seront effacés.')) return
    const r = await api<{ error?: string }>('/api/host/action', { action, ...extra })
    if (!r.ok) say(r.error || 'Erreur')
  }

  if (auth === null) return <div className="app" />
  if (!enabled) return <div className="app"><div className="center"><h1>Espace animateur désactivé</h1><p className="muted">Définissez la variable HOST_KEY sur le serveur.</p></div></div>
  if (!auth) return <div className="app"><Login onOk={() => setAuth(true)} /></div>
  if (!s) return <div className="app"><div className="center"><p className="muted">Connexion au quiz…</p></div></div>

  const q = s.q
  const t = now || clock()
  let body: React.ReactNode, btns: React.ReactNode[] = []
  const B = (label: string, action: string, ghost = false) => <button key={label} className={'btn small' + (ghost ? ' ghost' : '')} onClick={() => act(action)}>{label}</button>

  if (s.phase === 'lobby') {
    body = (
      <div className="hgrid">
        <div style={{ textAlign: 'center' }}>
          <Pill orange>Scanne pour jouer</Pill><div style={{ height: 14 }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img className="qr" src={qr} alt="QR code pour rejoindre le quiz" />}
          <p className="joinurl">{typeof location !== 'undefined' ? location.host + '/play' : ''}</p>
        </div>
        <div>
          <h1>Quiz <span className="orange">Innovation, IA &amp; Entrepreneuriat</span></h1>
          <h2>{s.count} joueur{s.count > 1 ? 's' : ''} connecté{s.count > 1 ? 's' : ''}</h2>
          <div className="chips" style={{ marginTop: 12, justifyContent: 'flex-start' }}>
            {(s.lobby ?? []).map((p) => <span className="chip" key={p.n}>{p.pseudo}<button type="button" title="Exclure" aria-label={'Exclure ' + p.pseudo} onClick={() => act('kick', { n: p.n })}>×</button></span>)}
          </div>
        </div>
      </div>
    )
    btns = [B('▶ Lancer le quiz', 'start'), B('Réinitialiser', 'reset', true)]
  } else if (s.phase === 'question' && q) {
    const before = t < q.startsAt
    const left = Math.max(0, q.endsAt - t)
    body = (
      <div>
        <div className="topbar"><Pill>Question {s.idx + 1} / {s.total}</Pill><Pill>{s.answered ?? 0} / {s.count} ont répondu</Pill><div className="bigtimer">{before ? '…' : Math.ceil(left / 1000)}</div></div>
        <div className="timer"><i style={{ width: before ? '100%' : Math.min(100, (left / q.duration) * 100) + '%', transition: 'width .25s linear' }} /></div>
        <div className="hq">{before ? <>Prépare-toi… <span className="orange">{Math.max(1, Math.ceil((q.startsAt - t) / 1000))}</span></> : q.text}</div>
        {!before && <div className="hopts">{q.options.map((o, i) => <div key={i} className={'opt c' + i}><b>{LETTERS[i]}</b><span>{o}</span></div>)}</div>}
      </div>
    )
    btns = [B('Passer le chrono ', 'reveal', true), B('Réinitialiser', 'reset', true)]
  } else if (s.phase === 'reveal' && q && s.reveal) {
    const r = s.reveal, max = Math.max(1, ...r.counts)
    body = (
      <div>
        <div className="topbar"><Pill>Question {s.idx + 1} / {s.total}</Pill></div>
        <div className="hq">{q.text}</div>
        <div className="hopts">{q.options.map((o, i) => <div key={i} className={'opt c' + i + (i === r.correct ? ' right' : ' wrong')}><b>{LETTERS[i]}</b><span>{o} — {r.counts[i]}</span><i className="bar" style={{ width: (r.counts[i] / max) * 100 + '%' }} /></div>)}</div>
        <p className="muted" style={{ fontSize: 'clamp(16px,2vw,24px)', textAlign: 'center', margin: '20px 0' }}>💡 {r.explain}</p>
        <ul className="board" style={{ maxWidth: 640, margin: 'auto' }}>{s.top.slice(0, 5).map((p, i) => <li key={p.n}><span>{i + 1}. {p.pseudo}</span><span>{p.score} pts</span></li>)}</ul>
      </div>
    )
    btns = [B(s.idx + 1 >= s.total ? '🏆 Voir le podium' : 'Question suivante ▶', 'next'), B('Réinitialiser', 'reset', true)]
  } else {
    body = (
      <div style={{ textAlign: 'center' }}>
        <h1>🏆 Classement final</h1><Podium top={s.top} />
        <ul className="board" style={{ maxWidth: 640, margin: 'auto' }}>{s.top.map((p, i) => <li key={p.n}><span>{i + 1}. {p.pseudo}</span><span>{p.score} pts</span></li>)}</ul>
      </div>
    )
    btns = [B('Nouvelle partie', 'reset')]
  }

  return (
    <>
      <div className="app"><div className="topbar"><Brand sub="Espace animateur" /></div>{body}</div>
      <FlyLayer />
      <div className="hcontrols">{btns}</div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}

function Login({ onOk }: { onOk: () => void }) {
  const [key, setKey] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form className="center" style={{ maxWidth: 420, margin: 'auto' }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true)
      const r = await api<{ error?: string }>('/api/host/login', { key })
      setBusy(false)
      if (r.ok) onOk(); else setErr(r.error || 'Erreur')
    }}>
      <Brand sub="Espace animateur" center />
      <h1>Animateur</h1>
      <input className="text" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Code animateur" aria-label="Code animateur" autoComplete="current-password" autoFocus />
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn" type="submit" disabled={busy || !key}>Ouvrir l’espace animateur</button>
    </form>
  )
}
