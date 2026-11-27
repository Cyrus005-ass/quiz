import { NextResponse } from 'next/server'
import { HOST_COOKIE, hostCookieOptions, hostEnabled, keyOk, makeHostToken } from '@/lib/auth'
import { guard, ipOf, json, readJson } from '@/lib/http'
import { rateLimit } from '@/lib/game'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) => guard(async () => {
  const b = await readJson(req)
  if (!hostEnabled()) return json({ error: 'Espace animateur désactivé (variable HOST_KEY manquante).' }, 403)
  if (await rateLimit('login:' + ipOf(req), 8, 60)) return json({ error: 'Trop de tentatives, patientez une minute.' }, 429)
  if (!keyOk(String(b.key ?? ''))) { await new Promise((r) => setTimeout(r, 600)); return json({ error: 'Code animateur incorrect.' }, 401) }
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  res.cookies.set(HOST_COOKIE, makeHostToken(), hostCookieOptions(req))
  return res
})

export const GET = (req: Request) => guard(async () => {
  const { isHost } = await import('@/lib/auth')
  return json({ ok: isHost(req), enabled: hostEnabled() })
})
