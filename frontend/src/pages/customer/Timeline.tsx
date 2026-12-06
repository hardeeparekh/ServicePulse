import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { CustomerStep, Stage, TimelineStep } from '../../api/types'
import { formatTime } from '../../lib/format'
import { currentStepIndex, progressPercent } from '../../lib/stages'

const DRIVE_MS = 1400

/** Horizontal position (percent) of step i on the road. */
const stepX = (i: number, count: number) => (count <= 1 ? 50 : 10 + (i * 80) / (count - 1))

export function Panel({ title, icon, actions, children, className = '', id }: {
  title?: string; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string
}) {
  return (
    <section id={id} className={`rounded-2xl border border-line/70 bg-surface-raised p-4 shadow-card sm:p-5 ${className}`}>
      {(title || actions) && (
        <header className="mb-4 flex items-center justify-between gap-2">
          {title && (
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              {icon && <span className="text-brand-600">{icon}</span>}
              {title}
            </h2>
          )}
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Live service journey                                               */
/* ------------------------------------------------------------------ */

/** Lets staff drag the car. `pendingIndex` holds the car at a dropped step until the parent confirms or cancels. */
export interface JourneyEditing {
  pendingIndex: number | null
  busy: boolean
  /** Called with the step the car was dropped on; an index at or before the current step means "cancel". */
  onPick: (index: number) => void
}

export function JourneyCard({ steps, stage, editing, overlay }: {
  steps: TimelineStep[]
  stage: Stage
  editing?: JourneyEditing
  /** Staff-only content pinned to the top-right of the scene (the empty sky). */
  overlay?: ReactNode
}) {
  const { t } = useTranslation()
  const currentIndex = currentStepIndex(steps)
  const targetIndex = editing?.pendingIndex ?? currentIndex
  const pct = progressPercent(steps)
  const roadRef = useRef<HTMLDivElement>(null)
  const [dragX, setDragX] = useState<number | null>(null)

  // Start at the first step and drive to the current one, so the car visibly moves on load and on every stage change.
  const [shownIndex, setShownIndex] = useState(0)
  const [moving, setMoving] = useState(false)
  useEffect(() => {
    if (targetIndex === shownIndex) return
    const raf = requestAnimationFrame(() => {
      setMoving(true)
      setShownIndex(targetIndex)
    })
    const done = setTimeout(() => setMoving(false), DRIVE_MS + 100)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(done)
    }
  }, [targetIndex, shownIndex])

  const current = steps[targetIndex]
  const carX = dragX ?? stepX(shownIndex, steps.length)
  const canEdit = !!editing && !editing.busy

  // Drag: the car follows the pointer along the road (never behind the current step) and snaps to the nearest step on release.
  const pointerX = (e: PointerEvent) => {
    const box = roadRef.current?.getBoundingClientRect()
    if (!box) return stepX(currentIndex, steps.length)
    const x = ((e.clientX - box.left) / box.width) * 100
    return Math.min(stepX(steps.length - 1, steps.length), Math.max(stepX(currentIndex, steps.length), x))
  }
  const nearestStep = (x: number) =>
    Math.max(0, Math.min(steps.length - 1, Math.round(((x - 10) / 80) * (steps.length - 1))))
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!canEdit) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragX(pointerX(e))
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragX !== null) setDragX(pointerX(e))
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (dragX === null) return
    const idx = nearestStep(pointerX(e))
    setDragX(null)
    setShownIndex(idx)
    editing?.onPick(idx)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!canEdit) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') editing.onPick(Math.min(targetIndex + 1, steps.length - 1))
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') editing.onPick(targetIndex - 1)
    else return
    e.preventDefault()
  }
  const bubbleShift = shownIndex <= 1 ? '-18%' : shownIndex >= steps.length - 2 ? '-82%' : '-50%'
  const bubbleText = current
    ? stage === 'parts_hold' && current.step === 'repair'
      ? t('timeline.partsHold')
      : t(`track.bubble.${current.step}`)
    : ''

  return (
    <Panel
      id="journey"
      title={t('track.journey')}
      icon={<PinIcon />}
      actions={
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          {t('track.stepOf', { n: currentIndex + 1, total: steps.length })}
        </span>
      }
    >
      <div ref={roadRef} className="relative aspect-[600/190] w-full overflow-hidden rounded-xl">
        <JourneyScene />
        {overlay && <div className="absolute right-[2%] top-[4%] z-10 w-[42%] max-w-xs">{overlay}</div>}

        {steps.map((s, i) => {
          const reached = i <= shownIndex
          const pickable = canEdit && i > currentIndex
          const Tag = pickable ? 'button' : 'span'
          return (
            <Tag
              key={s.step}
              {...(pickable
                ? { type: 'button' as const, onClick: () => editing.onPick(i), 'aria-label': t('advisor.stage.moveTo', { step: t(`timeline.${s.step}`) }) }
                : { 'aria-hidden': true })}
              className={`absolute top-[73.5%] flex h-[9%] min-h-3 w-auto -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 transition-colors duration-500 aspect-square ${
                reached ? 'border-white bg-brand-500 shadow' : 'border-tk-300 bg-white'
              } ${pickable ? 'cursor-pointer hover:scale-125 hover:border-brand-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500' : ''}`}
              style={{ left: `${stepX(i, steps.length)}%` }}
            >
              {reached && (
                <svg viewBox="0 0 12 12" className="h-[60%] w-[60%] text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M2.5 6.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </Tag>
          )
        })}

        <div
          {...(editing
            ? {
                role: 'slider',
                tabIndex: 0,
                'aria-label': t('advisor.stage.carLabel'),
                'aria-valuemin': 1,
                'aria-valuemax': steps.length,
                'aria-valuenow': targetIndex + 1,
                'aria-valuetext': current ? t(`timeline.${current.step}`) : undefined,
                'aria-disabled': editing.busy || undefined,
                onPointerDown,
                onPointerMove,
                onPointerUp,
                onPointerCancel: () => setDragX(null),
                onKeyDown,
              }
            : { 'aria-hidden': true })}
          className={`absolute bottom-[27.5%] w-[12%] -translate-x-1/2 motion-reduce:transition-none ${moving && dragX === null ? 'sp-moving' : ''} ${
            editing ? `touch-none select-none rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500 ${canEdit ? (dragX !== null ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-wait'}` : ''
          }`}
          style={{ left: `${carX}%`, transition: dragX !== null ? 'none' : `left ${DRIVE_MS}ms ease-in-out` }}
        >
          <div
            className="absolute bottom-[115%] left-1/2 hidden whitespace-nowrap rounded-full bg-brand-600 px-3 py-1 text-[11px] font-semibold text-white shadow-md sm:block"
            style={{ transform: `translateX(${bubbleShift})` }}
          >
            {bubbleText}
          </div>
          <Car />
        </div>
      </div>

      {/* step labels, aligned with the markers */}
      <div className="relative mt-2 h-12 sm:h-14" aria-hidden>
        {steps.map((s, i) => {
          const reached = i <= shownIndex
          const isCurrent = i === targetIndex
          return (
            <div
              key={s.step}
              className={`absolute top-0 flex w-[12%] -translate-x-1/2 flex-col items-center gap-1 text-center ${
                isCurrent ? 'text-brand-700' : reached ? 'text-ink-secondary' : 'text-muted'
              }`}
              style={{ left: `${stepX(i, steps.length)}%` }}
            >
              <StepIcon step={s.step} className="h-4 w-4" />
              <span className={`hidden text-[11px] leading-tight sm:block ${isCurrent ? 'font-semibold' : ''}`}>{t(`timeline.${s.step}`)}</span>
            </div>
          )
        })}
      </div>

      <p className="mb-2 text-sm font-semibold text-brand-700 sm:hidden">{current && t(`timeline.${current.step}`)}</p>

      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-tk-100">
          <div className="h-full rounded-full bg-brand-500 transition-[width] duration-1000" style={{ width: `${pct}%` }} />
        </div>
        <span className="shrink-0 text-sm font-semibold text-brand-700">{t('track.completed', { pct })}</span>
      </div>
    </Panel>
  )
}

/* ------------------------------------------------------------------ */
/* Service timeline (accessible list of steps)                        */
/* ------------------------------------------------------------------ */

export function ServiceTimeline({ steps, stage }: { steps: TimelineStep[]; stage: Stage }) {
  const { t, i18n } = useTranslation()

  return (
    <Panel title={t('track.serviceTimeline')} icon={<ListIcon />}>
      <ol aria-live="polite">
        {steps.map((s, i) => {
          const reached = s.reached_at !== null && !s.current
          const last = i === steps.length - 1
          const description =
            s.current && s.step === 'repair' && stage === 'parts_hold'
              ? t('timeline.partsHold')
              : s.current || reached
                ? t(`track.desc.${s.step}`)
                : t('track.waiting')
          return (
            <li
              key={s.step}
              aria-current={s.current ? 'step' : undefined}
              className={`relative flex gap-3 rounded-xl px-3 py-2.5 ${s.current ? 'bg-brand-50 ring-1 ring-brand-200' : reached ? 'bg-[#f2fbf7]' : ''}`}
            >
              {!last && (
                <span aria-hidden className={`absolute left-[23px] top-9 h-[calc(100%-18px)] w-0.5 ${reached ? 'bg-brand-400' : 'bg-tk-200'}`} />
              )}
              {s.current ? (
                <span aria-hidden className="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-500 ring-4 ring-brand-500/20">
                  <MiniCar />
                </span>
              ) : (
                <span
                  aria-hidden
                  className={`relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                    reached ? 'border-brand-500 bg-brand-500' : 'border-tk-300 bg-surface-raised'
                  }`}
                >
                  {reached && (
                    <svg viewBox="0 0 12 12" className="h-3 w-3 text-white" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M2.5 6.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className={`text-sm ${s.current ? 'font-semibold text-ink' : reached ? 'font-medium text-ink' : 'text-ink-secondary'}`}>
                  {t(`timeline.${s.step}`)}
                  <span className="sr-only">
                    {' '}
                    {s.current ? t('timeline.srCurrent') : reached ? t('timeline.srDone') : t('timeline.srUpcoming')}
                  </span>
                </p>
                <p className={`text-xs ${s.current && stage === 'parts_hold' && s.step === 'repair' ? 'text-warn-fg' : 'text-muted'}`}>{description}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                {s.reached_at && <span className="text-xs text-muted">{formatTime(s.reached_at, i18n.language)}</span>}
                {reached && <span className="rounded-full bg-ok-bg px-2.5 py-0.5 text-[11px] font-semibold text-ok-fg">{t('track.badgeDone')}</span>}
                {s.current && <span className="rounded-full bg-brand-500 px-2.5 py-0.5 text-[11px] font-semibold text-white">{t('track.badgeCurrent')}</span>}
              </div>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

/* ------------------------------------------------------------------ */
/* Illustrations                                                      */
/* ------------------------------------------------------------------ */

/** Side-view car, facing right. Wheels spin and the body bobs while `.sp-moving` is on a parent. */
export function Car({ className = '', body = '#009b8e', outline }: { className?: string; body?: string; outline?: string }) {
  return (
    <svg viewBox="0 0 64 30" className={`block w-full drop-shadow-sm ${className}`}>
      <ellipse cx="32" cy="28.5" rx="27" ry="1.5" fill="#000" opacity="0.18" />
      <g className="sp-car-body">
        <path
          d="M4 21 Q4 15.5 10 14.5 L20 13.5 L26.5 6.5 Q28.5 4.5 31.5 4.5 L44 4.5 Q47 4.5 49 7.5 L54 13.5 Q60 14.5 61 18.5 L61 21.5 Q61 23.5 59 23.5 L6 23.5 Q4 23.5 4 21.5 Z"
          fill={body}
          stroke={outline}
          strokeWidth={outline ? 0.6 : undefined}
        />
        <path d="M22 13.5 L27.5 7.5 Q28.5 6.5 30.5 6.5 L37 6.5 L37 13.5 Z" fill="#e5fafb" />
        <path d="M39 6.5 L44 6.5 Q46 6.5 47.2 8.5 L51 13.5 L39 13.5 Z" fill="#e5fafb" />
        <rect x="36.5" y="15.5" width="4" height="1.2" rx="0.6" fill="#007468" />
        <rect x="57.5" y="16" width="3.5" height="2.5" rx="1" fill="#fde68a" />
        <rect x="4" y="16" width="2.5" height="2.5" rx="1" fill="#f87171" />
      </g>
      {[16, 49].map((cx) => (
        <g key={cx} className="sp-wheel">
          <circle cx={cx} cy="23.5" r="5" fill="#222630" />
          <circle cx={cx} cy="23.5" r="2.2" fill="#bbc0cc" />
          <rect x={cx - 0.5} y="19" width="1" height="9" fill="#bbc0cc" />
        </g>
      ))}
    </svg>
  )
}

function MiniCar() {
  return (
    <svg viewBox="0 0 24 24" className="sp-mini-car h-4 w-4 text-white" fill="currentColor">
      <path d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11a2 2 0 0 1 2 2v3a1 1 0 0 1-1 1h-1a2 2 0 0 1-4 0H9a2 2 0 0 1-4 0H4a1 1 0 0 1-1-1v-3a2 2 0 0 1 2-2zm1.6 0h10.8l-1.2-3.6a.5.5 0 0 0-.5-.4H8.3a.5.5 0 0 0-.5.4z" />
    </svg>
  )
}

function Tree({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-1.5" y="0" width="3" height="12" fill="#8b6b4a" />
      <ellipse cx="0" cy="-6" rx="9" ry="11" fill="#5fb878" />
      <ellipse cx="-3" cy="-9" rx="4" ry="5" fill="#7cc98f" opacity="0.8" />
    </g>
  )
}

/** Small dealership building, used in the journey scene and the sidebar. */
export function ServiceBuilding({ className = '', width, height }: { className?: string; width?: number; height?: number }) {
  return (
    <svg viewBox="0 0 120 70" width={width} height={height} className={className} aria-hidden>
      <rect x="6" y="18" width="108" height="50" fill="#ffffff" stroke="#dadce1" />
      <rect x="2" y="12" width="116" height="8" rx="2" fill="#007468" />
      <rect x="22" y="23" width="76" height="10" rx="2" fill="#00c3b4" />
      <text x="60" y="30.5" textAnchor="middle" fontSize="5.5" fontWeight="700" letterSpacing="0.6" fill="#fff" fontFamily="Inter, system-ui, sans-serif">
        SERVICE CENTER
      </text>
      <rect x="12" y="38" width="40" height="30" fill="#cdeff2" stroke="#9fd8de" />
      <line x1="25" y1="38" x2="25" y2="68" stroke="#9fd8de" />
      <line x1="38" y1="38" x2="38" y2="68" stroke="#9fd8de" />
      <rect x="60" y="38" width="48" height="30" fill="#454b56" />
      {[0, 1, 2, 3, 4].map((k) => (
        <rect key={k} x="62" y={41 + k * 5.5} width="44" height="1" fill="#6b7280" />
      ))}
    </svg>
  )
}

/** Backdrop for the journey: skyline, trees, service centre and a road. */
function JourneyScene() {
  const skyline = [
    [130, 70, 26, 50], [160, 52, 18, 68], [182, 80, 30, 40], [220, 45, 16, 75], [240, 66, 28, 54],
    [300, 58, 22, 62], [326, 74, 34, 46], [368, 40, 18, 80], [392, 62, 26, 58], [440, 70, 30, 50],
    [476, 50, 20, 70], [500, 78, 32, 42], [540, 60, 22, 60], [566, 72, 30, 48],
  ]
  return (
    <svg viewBox="0 0 600 190" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <linearGradient id="sp-sky2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9f8f4" />
          <stop offset="1" stopColor="#f7fcfb" />
        </linearGradient>
      </defs>
      <rect width="600" height="190" fill="url(#sp-sky2)" />

      {skyline.map(([x, y, w, h]) => (
        <rect key={x} x={x} y={y} width={w} height={h} rx="1.5" fill="#d3ebe6" />
      ))}

      <path d="M0 112 Q90 96 190 108 T400 104 T600 106 L600 124 L0 124 Z" fill="#c9ecd3" />
      <rect x="0" y="118" width="600" height="8" fill="#9fd9ae" />

      {[150, 205, 262, 345, 418, 462, 520, 578].map((x, i) => (
        <Tree key={x} x={x} y={106} s={i % 2 ? 0.85 : 1.05} />
      ))}

      <svg x="6" y="58" width="112" height="66" viewBox="0 0 120 70">
        <ServiceBuilding width={120} height={70} />
      </svg>

      <rect x="0" y="124" width="600" height="4" fill="#e5e7eb" />
      <rect x="0" y="128" width="600" height="34" fill="#5b6270" />
      <line x1="0" y1="140" x2="600" y2="140" stroke="#ffffff" strokeWidth="1.5" strokeDasharray="14 12" opacity="0.5" />
      <rect x="0" y="162" width="600" height="4" fill="#e5e7eb" />
      <rect x="0" y="166" width="600" height="24" fill="#c9ecd3" />
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Icons                                                              */
/* ------------------------------------------------------------------ */

function Icon({ children, className = 'h-5 w-5' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {children}
    </svg>
  )
}

export const PinIcon = () => (
  <Icon>
    <path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </Icon>
)
export const ListIcon = () => (
  <Icon>
    <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
  </Icon>
)
export const ClockIcon = ({ className }: { className?: string }) => (
  <Icon className={className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icon>
)
export const CalendarIcon = ({ className }: { className?: string }) => (
  <Icon className={className}>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18" />
  </Icon>
)
export const InfoIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </Icon>
)
export const FlagIcon = ({ className }: { className?: string }) => (
  <Icon className={className}>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </Icon>
)
export const BuildingIcon = () => (
  <Icon className="h-4 w-4">
    <path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-6h6v6" />
  </Icon>
)
export const PhoneIcon = () => (
  <Icon className="h-4 w-4">
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
  </Icon>
)
export const UserIcon = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <Icon className={className}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Icon>
)
export const HashIcon = () => (
  <Icon className="h-4 w-4">
    <path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" />
  </Icon>
)
export const HelpIcon = () => (
  <Icon className="h-4 w-4">
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01" />
  </Icon>
)
export const HomeIcon = () => (
  <Icon className="h-4 w-4">
    <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
  </Icon>
)
export const ChatIcon = () => (
  <Icon className="h-4 w-4">
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
  </Icon>
)

export function StepIcon({ step, className }: { step: CustomerStep; className?: string }) {
  const paths: Record<CustomerStep, ReactNode> = {
    check_in: <path d="M9 4h6v3H9zM7 5H5v16h14V5h-2M9 14l2 2 4-4" />,
    in_bay: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" />,
    inspection: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="M21 21l-4.3-4.3" />
      </>
    ),
    decision: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />,
    repair: <path d="M15 12l-8.5 8.5a2.1 2.1 0 0 1-3-3L12 9M17.6 15 22 10.6 13.4 2 9 6.4" />,
    qc: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" />,
    ready: <path d="M5 17H3v-5l2-5h14l2 5v5h-2M7 17a2 2 0 1 0 4 0M13 17a2 2 0 1 0 4 0M3 12h18" />,
    done: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  }
  return <Icon className={className}>{paths[step]}</Icon>
}
