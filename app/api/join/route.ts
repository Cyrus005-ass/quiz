import { guard, ipOf, json, readJson } from '@/lib/http'
import { join, rateLimit } from '@/lib/game'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) => guard(async () => {
  const body = await readJson(req)
  if (await rateLimit('join:' + ipOf(req), 300, 60)) return json({ error: 'Trop de tentatives, patientez une minute.' }, 429)
  const r = await join(String(body.pseudo ?? ''), typeof body.token === 'string' ? body.token : undefined)
  return 'error' in r ? json({ error: r.error }, r.status) : json(r)
})
