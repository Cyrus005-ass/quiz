import { NextResponse } from 'next/server'
import { DbConfigError } from './db'

export const json = (data: unknown, status = 200, headers?: Record<string, string>) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } })

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json/i.test(req.headers.get('content-type') || '')) throw new Error('type')
  const text = await req.text()
  if (text.length > 2048) throw new Error('size')
  const body = JSON.parse(text || '{}')
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('json')
  return body as Record<string, unknown>
}

export const ipOf = (req: Request) => req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local'

/** Exécute un handler en transformant les erreurs en réponses JSON propres. */
export async function guard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof DbConfigError) return json({ error: 'Le quiz n’est pas encore configuré (base Supabase manquante).', config: true }, 503)
    if (err instanceof Error && ['type', 'size', 'json'].includes(err.message)) return json({ error: 'Requête invalide.' }, 400)
    console.error('[QUIZ]', err)
    return json({ error: 'Service momentanément indisponible. Réessayez.' }, 503)
  }
}
