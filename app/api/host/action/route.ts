import { isHost } from '@/lib/auth'
import { guard, json, readJson } from '@/lib/http'
import { hostAction } from '@/lib/game'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) => guard(async () => {
  if (!isHost(req)) return json({ error: 'Non autorisé.' }, 401)
  const b = await readJson(req)
  const r = await hostAction(String(b.action ?? ''), b)
  return 'error' in r ? json(r, 400) : json(r)
})
