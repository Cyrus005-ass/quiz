import { guard, json } from '@/lib/http'
import { tick } from '@/lib/game'

export const dynamic = 'force-dynamic'
export const POST = () => guard(async () => { await tick(); return json({ ok: true }) })
