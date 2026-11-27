import { json } from '@/lib/http'

export const dynamic = 'force-dynamic'
export const GET = () => json({ t: Date.now() }) // jamais mis en cache : sert à synchroniser les horloges
