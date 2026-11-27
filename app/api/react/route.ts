import { guard, json, readJson } from '@/lib/http'
import { addReaction } from '@/lib/game'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) => guard(async () => {
  const b = await readJson(req)
  const r = await addReaction(String(b.token ?? ''), String(b.emoji ?? ''))
  return 'ok' in r ? json(r) : json({}, r.status)
})
