import { guard, json } from '@/lib/http'
import { getPublic } from '@/lib/game'

export const dynamic = 'force-dynamic'

// État identique pour tous les joueurs : mis en cache 1 s par le CDN de Vercel (et 0,8 s en mémoire d'instance)
// pour que 100 ou 400 téléphones ne génèrent qu'environ 1 lecture de base par seconde.
let memo: { at: number; value: unknown } | null = null

export const GET = () => guard(async () => {
  if (!memo || Date.now() - memo.at > 800) memo = { at: Date.now(), value: await getPublic() }
  return json(memo.value, 200, { 'Cache-Control': 'public, s-maxage=1, stale-while-revalidate=2' })
})
