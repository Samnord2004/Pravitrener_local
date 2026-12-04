import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface IpodWheelButtonConfig {
  label: string;
  subLabel?: string;
  icon: React.ReactNode;
  title?: string;
  disabled?: boolean;
  active?: boolean;
  tone?: 'neutral' | 'primary' | 'emerald' | 'amber' | 'orange' | 'danger';
  onClick?: () => void;
  /** Dead-man hold support (e.g. Winch UP / DOWN) */
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
}

export interface IpodRotaryWheelProps {
  ariaLabel: string;
  /** Diameter in px (defaults to 192) */
  size?: number;
  /** Degrees of angular rotation per discrete step (defaults to 18) */
  stepAngleDeg?: number;
  /** Progress arc percentage 0..100 around the jog bezel */
  progressPct?: number;
  /** Accent color for the radial progress arc and active wheel glow */
  accentTone?: 'cyan' | 'emerald' | 'amber' | 'rose';
  /** Called with +N (clockwise) or -N (counter-clockwise) discrete steps */
  onStep: (steps: number) => void;
  /** Four cardinal buttons inside the circular wheel + raised center hub */
  topButton: IpodWheelButtonConfig;
  rightButton: IpodWheelButtonConfig;
  bottomButton: IpodWheelButtonConfig;
  leftButton: IpodWheelButtonConfig;
  centerButton: IpodWheelButtonConfig;
  /** Optional small status caption beneath the wheel */
  ringHint?: string;
  /** Visual style preset: classic metallic or lighter translucent Liquid Glass */
  appearance?: 'classic' | 'liquid_glass';
}

const ACCENT_STROKE: Record<NonNullable<IpodRotaryWheelProps['accentTone']>, string> = {
  cyan: '#06b6d4',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
};

function getSectorToneClasses(
  tone: IpodWheelButtonConfig['tone'] = 'neutral',
  active?: boolean,
  isGlass?: boolean
): string {
  if (active) {
    switch (tone) {
      case 'emerald':
        return isGlass
          ? 'bg-emerald-500/80 dark:bg-emerald-500/75 text-white backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]'
          : 'bg-emerald-600/95 text-white';
      case 'amber':
        return isGlass
          ? 'bg-amber-500/85 dark:bg-amber-500/80 text-white backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]'
          : 'bg-amber-500/95 text-white';
      case 'orange':
        return isGlass
          ? 'bg-orange-500/85 dark:bg-orange-500/80 text-white backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]'
          : 'bg-orange-600/95 text-white';
      case 'danger':
        return isGlass
          ? 'bg-rose-500/85 dark:bg-rose-500/80 text-white backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]'
          : 'bg-rose-600 text-white';
      case 'primary':
      default:
        return isGlass
          ? 'bg-cyan-500/80 dark:bg-cyan-500/75 text-white backdrop-blur-sm shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]'
          : 'bg-cyan-600/95 text-white';
    }
  }

  if (isGlass) {
    switch (tone) {
      case 'danger':
        return 'text-rose-600 dark:text-rose-300 hover:bg-rose-500/15 active:bg-rose-500/25';
      case 'orange':
        return 'text-orange-600 dark:text-orange-300 hover:bg-orange-500/15 active:bg-orange-500/25';
      case 'emerald':
        return 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 active:bg-emerald-500/25';
      case 'amber':
        return 'text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 active:bg-amber-500/25';
      case 'primary':
        return 'text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/15 active:bg-cyan-500/25';
      case 'neutral':
      default:
        return 'text-slate-700 dark:text-slate-100 hover:bg-white/60 dark:hover:bg-white/15 active:bg-white/80 dark:active:bg-white/25';
    }
  }

  switch (tone) {
    case 'danger':
      return 'text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 active:bg-rose-600/25';
    case 'orange':
      return 'text-orange-700 dark:text-orange-300 hover:bg-orange-500/15 active:bg-orange-600/25';
    case 'emerald':
      return 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 active:bg-emerald-600/25';
    case 'amber':
      return 'text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 active:bg-amber-600/25';
    case 'primary':
      return 'text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/15 active:bg-cyan-600/25';
    case 'neutral':
    default:
      return 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/10 dark:hover:bg-white/10 active:bg-slate-900/20 dark:active:bg-white/20';
  }
}

function getCenterToneClasses(
  tone: IpodWheelButtonConfig['tone'] = 'neutral',
  active?: boolean,
  isGlass?: boolean
): string {
  if (isGlass) {
    if (active) {
      switch (tone) {
        case 'amber':
          return 'bg-gradient-to-b from-amber-400/90 via-amber-500/85 to-amber-600/90 text-white border-white/60 dark:border-amber-300/50 backdrop-blur-md';
        case 'emerald':
          return 'bg-gradient-to-b from-emerald-400/90 via-emerald-500/85 to-emerald-600/90 text-white border-white/60 dark:border-emerald-300/50 backdrop-blur-md';
        case 'danger':
          return 'bg-gradient-to-b from-rose-400/90 via-rose-500/85 to-rose-600/90 text-white border-white/55 backdrop-blur-md';
        case 'primary':
        default:
          return 'bg-gradient-to-b from-cyan-400/90 via-cyan-500/85 to-cyan-600/90 text-white border-white/60 dark:border-cyan-300/50 backdrop-blur-md';
      }
    }

    switch (tone) {
      case 'emerald':
        return 'bg-gradient-to-b from-emerald-400/85 via-emerald-500/80 to-emerald-600/90 text-white border-white/60 dark:border-emerald-300/45 hover:from-emerald-400/95 hover:to-emerald-500/90 backdrop-blur-md';
      case 'amber':
        return 'bg-gradient-to-b from-amber-400/85 via-amber-500/80 to-amber-600/90 text-white border-white/60 dark:border-amber-300/45 hover:from-amber-400/95 hover:to-amber-500/90 backdrop-blur-md';
      case 'primary':
        return 'bg-gradient-to-b from-cyan-400/85 via-cyan-500/80 to-cyan-600/90 text-white border-white/60 dark:border-cyan-300/45 hover:from-cyan-400/95 hover:to-cyan-500/90 backdrop-blur-md';
      case 'danger':
        return 'bg-gradient-to-b from-rose-400/85 via-rose-500/80 to-rose-600/90 text-white border-white/60 hover:from-rose-400/95 hover:to-rose-500/90 backdrop-blur-md';
      case 'neutral':
      default:
        return 'bg-gradient-to-b from-white/90 via-white/65 to-sky-50/55 dark:from-white/22 dark:via-slate-800/55 dark:to-slate-900/65 text-slate-800 dark:text-slate-100 border-white/95 dark:border-white/25 hover:from-white hover:to-white/75 dark:hover:from-white/30 dark:hover:to-slate-800/70 backdrop-blur-md';
    }
  }

  if (active) {
    switch (tone) {
      case 'amber':
        return 'bg-gradient-to-b from-amber-400 via-amber-500 to-amber-600 text-white border-amber-300/80 dark:border-amber-400/70';
      case 'emerald':
        return 'bg-gradient-to-b from-emerald-400 via-emerald-500 to-emerald-600 text-white border-emerald-300/80 dark:border-emerald-400/70';
      case 'danger':
        return 'bg-gradient-to-b from-rose-500 via-rose-600 to-rose-700 text-white border-rose-300/80';
      case 'primary':
      default:
        return 'bg-gradient-to-b from-cyan-400 via-cyan-500 to-cyan-600 text-white border-cyan-300/80 dark:border-cyan-400/70';
    }
  }

  switch (tone) {
    case 'emerald':
      return 'bg-gradient-to-b from-emerald-500 via-emerald-600 to-emerald-700 text-white border-emerald-300/60 dark:border-emerald-400/40 hover:from-emerald-400 hover:to-emerald-600';
    case 'amber':
      return 'bg-gradient-to-b from-amber-500 via-amber-600 to-amber-700 text-white border-amber-300/60 dark:border-amber-400/40 hover:from-amber-400 hover:to-amber-600';
    case 'primary':
      return 'bg-gradient-to-b from-cyan-500 via-cyan-600 to-cyan-700 text-white border-cyan-300/60 dark:border-cyan-400/40 hover:from-cyan-400 hover:to-cyan-600';
    case 'danger':
      return 'bg-gradient-to-b from-rose-500 via-rose-600 to-rose-700 text-white border-rose-300/60 hover:from-rose-400 hover:to-rose-600';
    case 'neutral':
    default:
      return 'bg-gradient-to-b from-white via-slate-100 to-slate-300 dark:from-slate-600 dark:via-slate-700 dark:to-slate-900 text-slate-800 dark:text-slate-100 border-white/90 dark:border-slate-500/70 hover:from-white hover:to-slate-200 dark:hover:from-slate-500 dark:hover:to-slate-800';
  }
}

export const IpodRotaryWheel: React.FC<IpodRotaryWheelProps> = ({
  ariaLabel,
  size = 192,
  stepAngleDeg = 18,
  progressPct = 0,
  accentTone = 'cyan',
  onStep,
  topButton,
  rightButton,
  bottomButton,
  leftButton,
  centerButton,
  ringHint,
  appearance = 'classic',
}) => {
  const isGlass = appearance === 'liquid_glass';
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const onStepRef = useRef(onStep);
  useEffect(() => {
    onStepRef.current = onStep;
  }, [onStep]);

  const [visualDeg, setVisualDeg] = useState(0);
  const [isDraggingRing, setIsDraggingRing] = useState(false);
  const activeHoldPosRef = useRef<'top' | 'right' | 'bottom' | 'left' | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    lastAngleRad: number;
    accumRad: number;
  }>({
    active: false,
    pointerId: null,
    lastAngleRad: 0,
    accumRad: 0,
  });

  const stepRad = (Math.max(4, stepAngleDeg) * Math.PI) / 180;

  const getPointerAngle = useCallback((clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return Math.atan2(clientY - cy, clientX - cx);
  }, []);

  const handleRingPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic event errors
    }
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      lastAngleRad: getPointerAngle(e.clientX, e.clientY),
      accumRad: 0,
    };
    setIsDraggingRing(true);
  };

  const handleRingPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const angle = getPointerAngle(e.clientX, e.clientY);
    let delta = angle - st.lastAngleRad;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    st.lastAngleRad = angle;
    st.accumRad += delta;

    setVisualDeg((prev) => prev + (delta * 180) / Math.PI);

    if (Math.abs(st.accumRad) >= stepRad) {
      const steps = Math.trunc(st.accumRad / stepRad);
      if (steps !== 0) {
        st.accumRad -= steps * stepRad;
        onStepRef.current(steps);
      }
    }
  };

  const endRingDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
    setIsDraggingRing(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dir = e.deltaY < 0 || e.deltaX > 0 ? 1 : -1;
    setVisualDeg((prev) => prev + dir * stepAngleDeg);
    onStepRef.current(dir);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      setVisualDeg((prev) => prev + stepAngleDeg);
      onStepRef.current(1);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setVisualDeg((prev) => prev - stepAngleDeg);
      onStepRef.current(-1);
    }
  };

  // Geometry derived cleanly from `size`
  const clampedPct = Math.max(0, Math.min(100, progressPct));
  const ringInset = Math.round(size * 0.13); // ~25px on 192px wheel -> 142px inner disc
  const hubSize = Math.round(size * 0.34); // ~65px raised center button
  const arcRadius = size / 2 - ringInset + 3;
  const arcCircumference = 2 * Math.PI * arcRadius;
  const arcDashOffset = arcCircumference * (1 - clampedPct / 100);

  const renderSectorButton = (
    cfg: IpodWheelButtonConfig,
    position: 'top' | 'right' | 'bottom' | 'left'
  ) => {
    const clipPaths: Record<typeof position, string> = {
      top: 'polygon(0% 0%, 100% 0%, 50% 50%)',
      right: 'polygon(100% 0%, 100% 100%, 50% 50%)',
      bottom: 'polygon(0% 100%, 100% 100%, 50% 50%)',
      left: 'polygon(0% 0%, 50% 50%, 0% 100%)',
    };

    const contentPlacement: Record<typeof position, string> = {
      top: 'items-center justify-start pt-[6px]',
      bottom: 'items-center justify-end pb-[6px]',
      left: 'items-start justify-center pl-[5px]',
      right: 'items-end justify-center pr-[5px]',
    };

    const isHoldControl = Boolean(cfg.onHoldStart || cfg.onHoldEnd);

    const releaseHold = () => {
      if (activeHoldPosRef.current === position) {
        activeHoldPosRef.current = null;
        cfg.onHoldEnd?.();
      }
    };

    return (
      <button
        type="button"
        disabled={cfg.disabled}
        title={cfg.title || cfg.label}
        aria-label={cfg.title || cfg.label}
        style={{ clipPath: clipPaths[position] }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (cfg.disabled) return;
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          if (cfg.onHoldStart) {
            e.preventDefault();
            activeHoldPosRef.current = position;
            cfg.onHoldStart();
          }
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          releaseHold();
        }}
        onPointerLeave={(e) => {
          e.stopPropagation();
          releaseHold();
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          releaseHold();
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (cfg.disabled || isHoldControl) return;
          cfg.onClick?.();
        }}
        className={`absolute inset-0 flex flex-col select-none touch-none transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
          contentPlacement[position]
        } ${getSectorToneClasses(cfg.tone, cfg.active, isGlass)}`}
      >
        <div
          className={`flex flex-col items-center justify-center text-center leading-none pointer-events-none ${
            position === 'left' || position === 'right' ? 'w-[34px]' : 'max-w-[78px]'
          }`}
        >
          <span className="mb-0.5 shrink-0">{cfg.icon}</span>
          <span className="text-[9px] font-bold tracking-tight whitespace-nowrap">
            {cfg.label}
          </span>
          {cfg.subLabel && (
            <span className="text-[8px] font-semibold opacity-85 whitespace-nowrap leading-none mt-[1px]">
              {cfg.subLabel}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex flex-col items-center select-none">
      {/* Outer Bezel (Liquid Glass or Classic 3D Machined) */}
      <div
        ref={wheelRef}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clampedPct)}
        onPointerDown={handleRingPointerDown}
        onPointerMove={handleRingPointerMove}
        onPointerUp={endRingDrag}
        onPointerCancel={endRingDrag}
        onWheel={handleWheelScroll}
        onKeyDown={handleKeyDown}
        style={{ width: size, height: size }}
        className={`relative rounded-full p-[3px] touch-none outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
          isDraggingRing ? 'cursor-grabbing' : 'cursor-grab'
        } ${
          isGlass
            ? 'bg-gradient-to-br from-white/80 via-sky-50/45 to-cyan-100/35 dark:from-white/16 dark:via-slate-800/45 dark:to-cyan-950/30 backdrop-blur-xl border border-white/85 dark:border-white/20 shadow-[0_10px_26px_-10px_rgba(14,116,144,0.22),0_2px_6px_rgba(15,23,42,0.06),inset_0_1px_1px_rgba(255,255,255,0.95)] dark:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.55),inset_0_1px_1px_rgba(255,255,255,0.2)]'
            : 'bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 dark:from-slate-600 dark:via-slate-800 dark:to-slate-950 shadow-[0_12px_26px_-8px_rgba(15,23,42,0.38),0_2px_6px_rgba(15,23,42,0.16),inset_0_1px_1px_rgba(255,255,255,0.9)] dark:shadow-[0_14px_30px_-8px_rgba(0,0,0,0.82),inset_0_1px_1px_rgba(255,255,255,0.18)]'
        }`}
      >
        {/* Outer Rotary Track Surface */}
        <div
          className={`relative w-full h-full rounded-full overflow-hidden ${
            isGlass
              ? 'bg-[radial-gradient(circle_at_30%_22%,rgba(255,255,255,0.88)_0%,rgba(240,249,255,0.58)_52%,rgba(224,242,254,0.42)_100%)] dark:bg-[radial-gradient(circle_at_30%_22%,rgba(255,255,255,0.16)_0%,rgba(30,41,59,0.42)_55%,rgba(15,23,42,0.55)_100%)] backdrop-blur-md shadow-[inset_0_1px_4px_rgba(255,255,255,0.85),inset_0_-2px_5px_rgba(14,116,144,0.08)] dark:shadow-[inset_0_1px_3px_rgba(255,255,255,0.15),inset_0_-3px_6px_rgba(0,0,0,0.4)]'
              : 'bg-[radial-gradient(circle_at_30%_22%,#ffffff_0%,#e2e8f0_46%,#cbd5e1_78%,#94a3b8_100%)] dark:bg-[radial-gradient(circle_at_30%_22%,#475569_0%,#1e293b_52%,#0f172a_100%)] shadow-[inset_0_2px_5px_rgba(255,255,255,0.75),inset_0_-3px_6px_rgba(15,23,42,0.28)] dark:shadow-[inset_0_2px_4px_rgba(255,255,255,0.14),inset_0_-4px_8px_rgba(0,0,0,0.65)]'
          }`}
        >
          {isGlass && (
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-full pointer-events-none bg-[radial-gradient(ellipse_at_28%_16%,rgba(255,255,255,0.72)_0%,rgba(255,255,255,0.12)_45%,transparent_72%)] dark:bg-[radial-gradient(ellipse_at_28%_16%,rgba(255,255,255,0.18)_0%,rgba(255,255,255,0.03)_46%,transparent_72%)]"
            />
          )}

          {/* Rotating Knurled Ticks & Finger Dimple */}
          <div
            style={{ transform: `rotate(${visualDeg.toFixed(1)}deg)` }}
            className="absolute inset-0 pointer-events-none will-change-transform"
          >
            <svg viewBox="0 0 200 200" className="w-full h-full">
              {Array.from({ length: 24 }).map((_, idx) => {
                const deg = idx * 15;
                const isMajor = idx % 6 === 0;
                return (
                  <line
                    key={idx}
                    x1="100"
                    y1={isMajor ? '4' : '6'}
                    x2="100"
                    y2={isMajor ? '11' : '10'}
                    stroke="currentColor"
                    strokeWidth={isMajor ? '1.6' : '1'}
                    strokeLinecap="round"
                    transform={`rotate(${deg} 100 100)`}
                    className={
                      isGlass
                        ? isMajor
                          ? 'text-cyan-700/55 dark:text-cyan-200/55'
                          : 'text-slate-500/30 dark:text-white/20'
                        : isMajor
                        ? 'text-slate-600/80 dark:text-slate-300/70'
                        : 'text-slate-500/45 dark:text-slate-400/35'
                    }
                  />
                );
              })}
            </svg>
            {/* Tactile Jog Finger Dimple */}
            <div
              className={`absolute left-1/2 top-[7px] -translate-x-1/2 w-3 h-3 rounded-full ${
                isGlass
                  ? 'bg-white/85 dark:bg-white/25 border border-white/95 dark:border-white/40 shadow-[0_1px_3px_rgba(14,116,144,0.22),inset_0_1px_1px_rgba(255,255,255,0.95)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45),inset_0_1px_1px_rgba(255,255,255,0.3)]'
                  : 'bg-gradient-to-b from-slate-300 to-slate-500 dark:from-slate-800 dark:to-slate-600 shadow-[inset_0_1.5px_2.5px_rgba(15,23,42,0.55),0_1px_0_rgba(255,255,255,0.8)] dark:shadow-[inset_0_1.5px_3px_rgba(0,0,0,0.9),0_1px_0_rgba(255,255,255,0.18)]'
              }`}
            />
          </div>

          {/* Stationary Progress / Frequency Arc around the Inner Seam */}
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={arcRadius}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              className={
                isGlass
                  ? 'text-slate-400/20 dark:text-white/10'
                  : 'text-slate-400/35 dark:text-slate-700/60'
              }
            />
            {clampedPct > 0 && (
              <circle
                cx={size / 2}
                cy={size / 2}
                r={arcRadius}
                fill="none"
                stroke={ACCENT_STROKE[accentTone]}
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeDasharray={arcCircumference}
                strokeDashoffset={arcDashOffset}
                style={
                  isGlass
                    ? { filter: `drop-shadow(0 0 3px ${ACCENT_STROKE[accentTone]}66)` }
                    : undefined
                }
                className="transition-[stroke-dashoffset] duration-150"
              />
            )}
          </svg>

          {/* Inner Recessed Click-Wheel Disc (4 Cardinal Buttons + Raised Center Dome) */}
          <div
            style={{ inset: ringInset }}
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute rounded-full overflow-hidden ${
              isGlass
                ? 'bg-white/60 dark:bg-slate-900/40 backdrop-blur-lg border border-white/85 dark:border-white/18 shadow-[inset_0_2px_6px_rgba(14,116,144,0.08),0_1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_0_3px_8px_rgba(0,0,0,0.45),0_1px_1px_rgba(255,255,255,0.12)]'
                : 'bg-gradient-to-b from-slate-100 via-slate-200 to-slate-300 dark:from-slate-800 dark:via-slate-900 dark:to-slate-950 border border-slate-400/70 dark:border-slate-700/90 shadow-[inset_0_3px_8px_rgba(15,23,42,0.22),0_1px_1px_rgba(255,255,255,0.85)] dark:shadow-[inset_0_4px_10px_rgba(0,0,0,0.75),0_1px_1px_rgba(255,255,255,0.08)]'
            }`}
          >
            {/* Subtle 45-degree Machined Grooves */}
            <div className="absolute inset-0 pointer-events-none">
              <div
                className={`absolute left-1/2 top-1/2 w-[142%] h-px -translate-x-1/2 -translate-y-1/2 rotate-45 ${
                  isGlass
                    ? 'bg-slate-400/25 dark:bg-white/12'
                    : 'bg-slate-400/45 dark:bg-slate-600/45'
                }`}
              />
              <div
                className={`absolute left-1/2 top-1/2 w-[142%] h-px -translate-x-1/2 -translate-y-1/2 -rotate-45 ${
                  isGlass
                    ? 'bg-slate-400/25 dark:bg-white/12'
                    : 'bg-slate-400/45 dark:bg-slate-600/45'
                }`}
              />
            </div>

            {renderSectorButton(topButton, 'top')}
            {renderSectorButton(rightButton, 'right')}
            {renderSectorButton(bottomButton, 'bottom')}
            {renderSectorButton(leftButton, 'left')}

            {/* Raised 3D Center Hub Dome */}
            <button
              type="button"
              disabled={centerButton.disabled}
              title={centerButton.title || centerButton.label}
              aria-label={centerButton.title || centerButton.label}
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (centerButton.disabled) return;
                centerButton.onClick?.();
              }}
              style={{ width: hubSize, height: hubSize }}
              className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 rounded-full border flex flex-col items-center justify-center text-center leading-none select-none cursor-pointer transition-transform duration-150 active:scale-[0.96] disabled:opacity-45 disabled:cursor-not-allowed overflow-hidden ${
                isGlass
                  ? 'shadow-[0_6px_14px_rgba(14,116,144,0.22),inset_0_1px_1.5px_rgba(255,255,255,0.75)] dark:shadow-[0_6px_16px_rgba(0,0,0,0.55),inset_0_1px_1px_rgba(255,255,255,0.28)]'
                  : 'shadow-[0_4px_10px_rgba(15,23,42,0.32),inset_0_1.5px_1.5px_rgba(255,255,255,0.55)] dark:shadow-[0_6px_14px_rgba(0,0,0,0.75),inset_0_1px_1px_rgba(255,255,255,0.22)]'
              } ${getCenterToneClasses(centerButton.tone, centerButton.active, isGlass)}`}
            >
              {isGlass && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(ellipse_at_50%_14%,rgba(255,255,255,0.65)_0%,rgba(255,255,255,0.12)_48%,transparent_70%)]"
                />
              )}
              <span className="relative z-10 mb-0.5 shrink-0">{centerButton.icon}</span>
              <span className="relative z-10 text-[9.5px] font-bold tracking-tight whitespace-nowrap">
                {centerButton.label}
              </span>
              {centerButton.subLabel && (
                <span className="relative z-10 text-[8px] font-semibold opacity-90 whitespace-nowrap leading-none mt-[1px]">
                  {centerButton.subLabel}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {ringHint && (
        <div className="mt-1 text-[9.5px] text-slate-500 dark:text-slate-400 text-center leading-tight">
          {ringHint}
        </div>
      )}
    </div>
  );
};
