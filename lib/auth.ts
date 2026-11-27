import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const TTL = 60 * 60 * 12
export const HOST_COOKIE = 'qh'
const hostKey = () => process.env.HOST_KEY || (process.env.NODE_ENV === 'production' ? '' : 'abifa')
export const hostEnabled = () => Boolean(hostKey())

const digest = (s: string) => createHash('sha256').update(s).digest()
const sign = (v: string) => createHmac('sha256', 'qz|' + hostKey()).update(v).digest('base64url')

export function keyOk(input: string): boolean {
  const k = hostKey()
  return Boolean(k) && timingSafeEqual(digest(input), digest(k))
}
export function makeHostToken(): string {
  const exp = String(Math.floor(Date.now() / 1000) + TTL)
  return `${exp}.${sign(exp)}`
}
export function isHost(req: Request): boolean {
  if (!hostEnabled()) return false
  const raw = (req.headers.get('cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(HOST_COOKIE + '='))
  const token = raw?.slice(HOST_COOKIE.length + 1)
  if (!token) return false
  const [exp, sig] = token.split('.')
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false
  return timingSafeEqual(digest(sig), digest(sign(exp)))
}
/** Cookie « Secure » dès que la connexion est en HTTPS (toujours le cas sur Vercel) ; permet les tests en http:// sur le réseau local. */
export const hostCookieOptions = (req: Request) => ({
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: req.headers.get('x-forwarded-proto') === 'https' || new URL(req.url).protocol === 'https:',
  path: '/',
  maxAge: TTL,
})
