import Image from 'next/image'
import type { ReactNode } from 'react'

export const LETTERS = ['A', 'B', 'C', 'D']
export const Brand = ({ sub = 'Innovation · IA · Entrepreneuriat', center = false }: { sub?: string; center?: boolean }) => (
  <div className="brand" style={center ? { justifyContent: 'center' } : undefined}>
    <Image src="/img/logo.jpeg" alt="" width={40} height={40} />
    <div>ABIFA Quiz<small>{sub}</small></div>
  </div>
)
export const Pill = ({ children, orange }: { children: ReactNode; orange?: boolean }) => <span className={'pill' + (orange ? ' orange' : '')}>{children}</span>

export function Podium({ top }: { top: { pseudo: string; score: number }[] }) {
  const slot = (i: number, cls: string) => top[i] ? <div className={cls}><strong>{['🥇', '🥈', '🥉'][i]}</strong><span>{top[i].pseudo}</span><span>{top[i].score} pts</span></div> : null
  return <div className="podium">{slot(1, 'p2')}{slot(0, 'p1')}{slot(2, 'p3')}</div>
}
export const ordinal = (r: number) => (r === 1 ? '1er' : r + 'e')
