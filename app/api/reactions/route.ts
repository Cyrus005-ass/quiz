import { guard, json } from '@/lib/http'
import { getReactions } from '@/lib/game'

export const dynamic = 'force-dynamic'
let memo: { at: number; value: unknown } | null = null

export const GET = () => guard(async () => {
  if (!memo || Date.now() - memo.at > 800) memo = { at: Date.now(), value: await getReactions() }
  return json(memo.value, 200, { 'Cache-Control': 'public, s-maxage=1, stale-while-revalidate=2' })
})
