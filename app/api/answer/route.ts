import { guard, json, readJson } from '@/lib/http'
import { submitAnswer } from '@/lib/game'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) => guard(async () => {
  const b = await readJson(req)
  const choice = Number(b.choice), idx = Number(b.idx)
  if (typeof b.token !== 'string' || !Number.isInteger(choice) || choice < 0 || choice > 3 || !Number.isInteger(idx)) return json({ error: 'Réponse refusée.' }, 400)
  const r = await submitAnswer(b.token, choice, idx)
  return 'error' in r ? json({ error: r.error, reset: r.reset }, r.status) : json(r)
})
