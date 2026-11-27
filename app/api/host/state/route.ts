import { isHost } from '@/lib/auth'
import { guard, json } from '@/lib/http'
import { hostState } from '@/lib/game'

export const dynamic = 'force-dynamic'
export const GET = (req: Request) => guard(async () => (isHost(req) ? json(await hostState()) : json({ error: 'Non autorisé.' }, 401)))
