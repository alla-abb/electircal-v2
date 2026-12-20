import React from 'react';
import type { StatusLevel } from '../engineering/data';

/** Slotted vintage pan-head enclosure screw */
export function HexBolt({ className = '', angle = 32 }: { className?: string; angle?: number }) {
  const gradId = React.useId();
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 22 22"
      aria-hidden="true"
      className={`select-none pointer-events-none shrink-0 ${className}`}
    >
      <circle cx="11" cy="11" r="9.5" fill="#0d0f10" stroke="#4f585d" strokeWidth="1" />
      <circle cx="11" cy="11" r="7.5" fill={`url(#${gradId})`} stroke="#1b1f21" strokeWidth="0.9" />
      <defs>
        <radialGradient id={gradId} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#9aa3a8" />
          <stop offset="55%" stopColor="#525a5f" />
          <stop offset="100%" stopColor="#262b2e" />
        </radialGradient>
      </defs>
      <g transform={`rotate(${angle} 11 11)`}>
        <rect x="4.2" y="9.8" width="13.6" height="2.4" rx="0.6" fill="#141718" />
        <line x1="4.5" y1="10.0" x2="17.5" y2="10.0" stroke="#000" strokeWidth="0.6" />
        <line x1="4.5" y1="12.2" x2="17.5" y2="12.2" stroke="#7d868b" strokeWidth="0.5" opacity="0.6" />
      </g>
    </svg>
  );
}

/** Small brass rivet for engraved nameplate corners */
export function BrassRivet({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-2.5 h-2.5 rounded-full border border-[#3a2d10] ${className}`}
      style={{
        background: 'radial-gradient(circle at 35% 30%, #f3dc97 0%, #c4973c 55%, #5c4314 100%)',
        boxShadow: '0 1px 2px rgba(0,0,0,0.8)',
      }}
    />
  );
}

/** Heavy-duty quarter-turn cabinet door latch handle */
export function CabinetLatch({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`w-4 h-12 rounded-sm border border-[#4a5256] flex flex-col items-center justify-center gap-1 select-none pointer-events-none ${className}`}
      style={{
        background: 'linear-gradient(90deg, #1b1f21 0%, #5a6368 45%, #2b3134 100%)',
        boxShadow: '2px 3px 6px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.2)',
      }}
    >
      <div className="w-2.5 h-5 rounded-full bg-[#131618] border border-[#6e777d] flex items-center justify-center">
        <div className="w-0.5 h-3 bg-[#9aa3a8]" />
      </div>
    </div>
  );
}

/** Stamped ventilation louvers strip */
export function VentLouvers({ count = 4, className = '' }: { count?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`flex flex-col gap-1 w-20 ${className}`}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="vent-louver" />
      ))}
    </div>
  );
}

/** Vintage chrome-bezel faceted jewel pilot lamp with embossed Dymo label */
export function StatusLed({
  label,
  symbol,
  active,
  tone,
}: {
  label: string;
  symbol: string;
  active: boolean;
  tone: 'amber' | 'safe' | 'warn' | 'fault';
}) {
  const palette = {
    amber: {
      on: 'radial-gradient(circle at 35% 32%, #fff3c4 0%, #f59e0b 45%, #92400e 100%)',
      glow: '0 0 16px rgba(245,158,11,0.9), 0 0 6px rgba(254,240,138,0.8)',
      off: 'radial-gradient(circle at 35% 32%, #4a3a18 0%, #241b0a 70%, #120d05 100%)',
      text: '#fcd34d',
    },
    safe: {
      on: 'radial-gradient(circle at 35% 32%, #d1fae5 0%, #10b981 48%, #065f46 100%)',
      glow: '0 0 16px rgba(16,185,129,0.9), 0 0 6px rgba(167,243,208,0.8)',
      off: 'radial-gradient(circle at 35% 32%, #183d2e 0%, #0b1f17 70%, #050f0b 100%)',
      text: '#6ee7b7',
    },
    warn: {
      on: 'radial-gradient(circle at 35% 32%, #fef3c7 0%, #f59e0b 48%, #92400e 100%)',
      glow: '0 0 16px rgba(245,158,11,0.92), 0 0 6px rgba(253,230,138,0.8)',
      off: 'radial-gradient(circle at 35% 32%, #47320d 0%, #211605 70%, #100b03 100%)',
      text: '#fcd34d',
    },
    fault: {
      on: 'radial-gradient(circle at 35% 32%, #fee2e2 0%, #ef4444 45%, #7f1d1d 100%)',
      glow: '0 0 18px rgba(239,68,68,0.95), 0 0 8px rgba(252,165,165,0.85)',
      off: 'radial-gradient(circle at 35% 32%, #451616 0%, #1f0909 70%, #0f0505 100%)',
      text: '#fca5a5',
    },
  }[tone];

  return (
    <div className="flex flex-col items-center gap-1.5 select-none min-w-[54px]">
      <div className="pilot-chrome w-8 h-8 rounded-full p-[3px] flex items-center justify-center">
        <div
          className={`w-full h-full rounded-full border border-black/80 relative overflow-hidden transition-all duration-200 ${
            active ? (tone === 'fault' ? 'lamp-fault-pulse' : 'lamp-breathe') : ''
          }`}
          style={{
            background: active ? palette.on : palette.off,
            boxShadow: active
              ? `${palette.glow}, inset 0 -2px 4px rgba(0,0,0,0.45)`
              : 'inset 0 2px 5px rgba(0,0,0,0.85)',
          }}
          aria-label={`${label}: ${active ? 'active' : 'off'}`}
        >
          {/* Faceted jewel specular highlight */}
          <span
            aria-hidden="true"
            className="absolute top-[2px] left-[3px] w-2.5 h-1.5 rounded-full bg-white/55 rotate-[-25deg]"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'repeating-linear-gradient(45deg, transparent, transparent 2px, rgba(0,0,0,0.6) 2px, rgba(0,0,0,0.6) 3px)',
            }}
          />
        </div>
      </div>
      <span
        className="dymo-label px-1.5 py-0.5 rounded-[1px] font-mono text-[9.5px] font-bold whitespace-nowrap transition-colors duration-150"
        style={{ color: active ? palette.text : '#7c827b' }}
      >
        {symbol} {label}
      </span>
    </div>
  );
}

/**
 * Fixed & authentic vertical molded-case DIN-rail Main Breaker switch.
 * Uses pure CSS top/bottom lever positioning (no colliding Tailwind/inline transforms).
 */
export function MainBreakerSwitch({
  isOn,
  trippedFault,
  onToggle,
}: {
  isOn: boolean;
  trippedFault: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={isOn}
      title="Toggle main cabinet power breaker (I = ON / 0 = OFF)"
      className="group flex items-center gap-2.5 p-1 pr-3 rounded-[3px] bg-[#161a1c] border border-[#495156] hover:border-[#d4a64a] transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4a64a]"
      style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 2px 6px rgba(0,0,0,0.6)' }}
    >
      {/* Subtle hazard collar around breaker body */}
      <div className="hazard-stripe p-[2px] rounded-[2px]">
        <div className="w-[46px] h-[54px] bg-[#1b1f22] border border-[#0b0d0e] rounded-[1px] flex flex-col items-center justify-between py-1 relative">
          {/* Engraved I / 0 legends */}
          <span className={`font-mono text-[8.5px] font-bold leading-none ${isOn ? 'text-emerald-400' : 'text-slate-500'}`}>
            I · ON
          </span>

          {/* Vertical recessed breaker slot */}
          <div className="relative w-7 h-7 rounded-[2px] bg-[#090b0c] border border-[#3d4549] shadow-inner overflow-hidden">
            {/* Mechanical breaker handle sliding cleanly inside fixed pixel track */}
            <div
              className="absolute left-0.5 right-0.5 h-3.5 rounded-[1px] border flex items-center justify-center transition-all duration-200 ease-out"
              style={{
                top: isOn ? '2px' : '12px',
                background: isOn
                  ? trippedFault
                    ? 'linear-gradient(180deg, #f87171 0%, #b91c1c 65%, #7f1d1d 100%)'
                    : 'linear-gradient(180deg, #ef4444 0%, #b91c1c 65%, #7f1d1d 100%)'
                  : 'linear-gradient(180deg, #94a3b8 0%, #475569 65%, #1e293b 100%)',
                borderColor: isOn ? '#fca5a5' : '#cbd5e1',
                boxShadow: '0 2px 3px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.45)',
              }}
            >
              <span className="w-3.5 h-[2px] bg-white/60 rounded-full" />
            </div>
          </div>

          <span className={`font-mono text-[8.5px] font-bold leading-none ${!isOn ? 'text-slate-200' : 'text-slate-500'}`}>
            0 · OFF
          </span>
        </div>
      </div>

      <div className="flex flex-col items-start leading-tight text-left">
        <span className="dymo-label px-1.5 py-0.5 rounded-[1px] font-mono text-[9px] text-[#d9d2bc] whitespace-nowrap mb-1">
          MAIN BREAKER
        </span>
        <span
          className={`font-mono text-[11px] font-bold whitespace-nowrap ${
            !isOn ? 'text-slate-400' : trippedFault ? 'text-red-400' : 'text-emerald-400'
          }`}
        >
          {!isOn ? 'ISOLATED (OFF)' : trippedFault ? 'OVERLOAD · ON' : 'ENERGIZED (ON)'}
        </span>
        <span className="font-mono text-[9px] text-slate-400 mt-0.5">
          {!isOn ? 'Click to energize' : trippedFault ? 'Click to isolate' : '230/400V · 3Φ'}
        </span>
      </div>
    </button>
  );
}

/** Authentic oil-tight chrome-bezel industrial START / STOP / DOL INJECT motor contactor station */
export function StartStopStation({
  powered,
  running,
  dolActive = false,
  onStart,
  onStop,
  onDolInject,
}: {
  powered: boolean;
  running: boolean;
  dolActive?: boolean;
  onStart: () => void;
  onStop: () => void;
  onDolInject?: () => void;
}) {
  const isLatched = powered && running;

  return (
    <div
      className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-[3px] bg-[#161a1c] border border-[#495156] shrink-0"
      style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 2px 6px rgba(0,0,0,0.6)' }}
    >
      <div className="flex items-center gap-2">
        {/* Green Illuminated START Pushbutton (I) */}
        <button
          type="button"
          onClick={onStart}
          disabled={!powered}
          aria-pressed={isLatched}
          aria-label="Start motor drive"
          title={powered ? 'Start motor drive (energize contactor)' : 'Energize Main Breaker first'}
          className={`flex flex-col items-center gap-0.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-[2px] ${
            !isLatched && powered ? 'hover:brightness-110' : ''
          }`}
        >
          <span
            className={`pilot-chrome w-9 h-9 rounded-full p-[3px] flex items-center justify-center ${
              !isLatched && powered ? 'start-ready-pulse' : ''
            }`}
            style={
              isLatched
                ? { boxShadow: '0 0 12px rgba(16,185,129,0.75), 0 2px 4px rgba(0,0,0,0.8)' }
                : undefined
            }
          >
            <span
              className="w-full h-full rounded-full border border-black/80 flex items-center justify-center font-mono text-[10px] font-extrabold transition-all duration-150"
              style={{
                background: isLatched
                  ? 'radial-gradient(circle at 38% 35%, #a7f3d0 0%, #10b981 52%, #065f46 100%)'
                  : 'radial-gradient(circle at 35% 30%, #34d399 0%, #059669 58%, #064e3b 100%)',
                color: isLatched ? '#022c22' : '#d1fae5',
                transform: isLatched ? 'scale(0.93)' : 'scale(1)',
                boxShadow: isLatched
                  ? 'inset 0 2px 4px rgba(0,0,0,0.45)'
                  : 'inset 0 1px 2px rgba(255,255,255,0.4), 0 2px 3px rgba(0,0,0,0.7)',
              }}
            >
              I
            </span>
          </span>
          <span className="font-mono text-[8.5px] font-bold tracking-wider text-emerald-400">
            START
          </span>
        </button>

        {/* Red Recessed STOP Pushbutton (0) */}
        <button
          type="button"
          onClick={onStop}
          disabled={!powered}
          aria-pressed={powered && !running}
          aria-label="Stop motor drive"
          title={powered ? 'Stop motor drive (drop out contactor)' : 'Cabinet isolated'}
          className="flex flex-col items-center gap-0.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 rounded-[2px]"
        >
          <span className="pilot-chrome w-9 h-9 rounded-full p-[3px] flex items-center justify-center">
            <span
              className="w-full h-full rounded-full border border-black/80 flex items-center justify-center font-mono text-[10px] font-extrabold transition-all duration-150"
              style={{
                background:
                  powered && !running
                    ? 'radial-gradient(circle at 38% 35%, #fecaca 0%, #dc2626 55%, #7f1d1d 100%)'
                    : 'radial-gradient(circle at 35% 30%, #f87171 0%, #b91c1c 58%, #7f1d1d 100%)',
                color: '#fee2e2',
                transform: powered && !running ? 'scale(0.93)' : 'scale(1)',
                boxShadow:
                  powered && !running
                    ? 'inset 0 2px 4px rgba(0,0,0,0.5)'
                    : 'inset 0 1px 2px rgba(255,255,255,0.35), 0 2px 3px rgba(0,0,0,0.7)',
              }}
            >
              0
            </span>
          </span>
          <span className="font-mono text-[8.5px] font-bold tracking-wider text-red-400">
            STOP
          </span>
        </button>

        {/* Amber Direct-On-Line (DOL) Start Inject Pushbutton */}
        {onDolInject && (
          <button
            type="button"
            onClick={onDolInject}
            disabled={!powered || dolActive}
            aria-pressed={dolActive}
            aria-label="Inject Direct-On-Line start surge"
            title={
              !powered
                ? 'Energize Main Breaker first'
                : dolActive
                  ? 'DOL start transient in progress'
                  : 'Simulate full-voltage Direct-On-Line (DOL) start inrush & torque surge'
            }
            className="flex flex-col items-center gap-0.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-[2px]"
          >
            <span
              className="pilot-chrome w-9 h-9 rounded-full p-[3px] flex items-center justify-center"
              style={
                dolActive
                  ? { boxShadow: '0 0 16px rgba(245,158,11,0.92), 0 0 6px rgba(254,240,138,0.85)' }
                  : undefined
              }
            >
              <span
                className={`w-full h-full rounded-full border border-black/80 flex items-center justify-center font-mono text-[12px] font-extrabold transition-all duration-150 ${
                  dolActive ? 'lamp-breathe' : ''
                }`}
                style={{
                  background: dolActive
                    ? 'radial-gradient(circle at 38% 35%, #fef3c7 0%, #f59e0b 52%, #92400e 100%)'
                    : 'radial-gradient(circle at 35% 30%, #fbbf24 0%, #b45309 58%, #78350f 100%)',
                  color: dolActive ? '#291502' : '#fef3c7',
                  transform: dolActive ? 'scale(0.93)' : 'scale(1)',
                  boxShadow: dolActive
                    ? 'inset 0 2px 4px rgba(0,0,0,0.45)'
                    : 'inset 0 1px 2px rgba(255,255,255,0.4), 0 2px 3px rgba(0,0,0,0.7)',
                }}
              >
                ⚡
              </span>
            </span>
            <span className="font-mono text-[8.5px] font-bold tracking-wider text-amber-300 whitespace-nowrap">
              {dolActive ? 'DOL...' : 'INJECT'}
            </span>
          </button>
        )}
      </div>

      <div className="hidden sm:flex flex-col items-start leading-tight text-left min-w-[82px]">
        <span className="dymo-label px-1.5 py-0.5 rounded-[1px] font-mono text-[8.5px] text-[#d9d2bc] whitespace-nowrap mb-1">
          MOTOR CTRL
        </span>
        <span
          className={`font-mono text-[10.5px] font-bold whitespace-nowrap ${
            !powered
              ? 'text-slate-500'
              : dolActive
                ? 'text-amber-300'
                : isLatched
                  ? 'text-emerald-400'
                  : 'text-amber-300'
          }`}
        >
          {!powered ? 'LOCKED OUT' : dolActive ? 'DOL SURGE' : isLatched ? 'RUN · LATCH' : 'STANDBY'}
        </span>
        <span className="font-mono text-[8.5px] text-slate-400 mt-0.5">
          {!powered ? 'Breaker open' : dolActive ? '6× I_inrush' : isLatched ? 'Contactor KM1' : 'Press START'}
        </span>
      </div>
    </div>
  );
}

/** Tactile bakelite rotary selector knob (two-position detent switch) */
export function RotarySelectorSwitch({
  label,
  leftLabel,
  rightLabel,
  value,
  leftValue,
  rightValue,
  onChange,
}: {
  label: string;
  leftLabel: string;
  rightLabel: string;
  value: string;
  leftValue: string;
  rightValue: string;
  onChange: (val: string) => void;
}) {
  const isRight = value === rightValue;
  const toggle = () => onChange(isRight ? leftValue : rightValue);

  return (
    <div className="flex flex-col gap-1.5 p-2 rounded-[2px] bg-[#14181a] border border-[#363d41]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] text-[#bfb9a4]">{label}</span>
        <span className="font-mono text-[9.5px] text-[#d4a64a]">
          {isRight ? rightLabel : leftLabel}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onChange(leftValue)}
          className={`text-left font-mono text-[10.5px] cursor-pointer transition-colors whitespace-nowrap px-1 py-0.5 rounded-[2px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d4a64a] ${
            !isRight ? 'text-[#f3dc97] font-bold bg-[#d4a64a]/15' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {leftLabel}
        </button>

        {/* Knurled rotary knob */}
        <button
          type="button"
          role="switch"
          aria-checked={isRight}
          aria-label={`${label}: ${isRight ? rightLabel : leftLabel}`}
          onClick={toggle}
          className="relative w-10 h-10 rounded-full shrink-0 cursor-pointer flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4a64a]"
          style={{
            background: 'radial-gradient(circle at 35% 30%, #3b4145 0%, #16191b 70%, #0b0d0e 100%)',
            border: '2px solid #596166',
            boxShadow: '0 3px 6px rgba(0,0,0,0.8), inset 0 1px 1px rgba(255,255,255,0.2)',
          }}
        >
          <span
            className="w-2 h-7 rounded-[2px] bg-gradient-to-b from-[#e5e7eb] via-[#94a3b8] to-[#334155] border border-black/80 transition-transform duration-200 ease-out flex justify-center pt-0.5"
            style={{ transform: `rotate(${isRight ? 40 : -40}deg)` }}
          >
            <span className="w-1 h-2 bg-[#f59e0b] rounded-[1px]" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChange(rightValue)}
          className={`text-right font-mono text-[10.5px] cursor-pointer transition-colors whitespace-nowrap px-1 py-0.5 rounded-[2px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#d4a64a] ${
            isRight ? 'text-[#f3dc97] font-bold bg-[#d4a64a]/15' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {rightLabel}
        </button>
      </div>
    </div>
  );
}

/** Authentic chrome bat-handle toggle switch */
export function ChromeToggleSwitch({
  label,
  checked,
  onLabel = 'ON',
  offLabel = 'OFF',
  onChange,
}: {
  label: string;
  checked: boolean;
  onLabel?: string;
  offLabel?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[#161a1d] border border-[#3b4247] hover:border-[#d4a64a] transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4a64a]"
    >
      {label && (
        <span className="font-mono text-[10px] text-[#c7c2b0] whitespace-nowrap">{label}</span>
      )}
      {/* Hex nut + bat handle */}
      <span className="relative w-7 h-4 rounded-full bg-[#0b0d0e] border border-[#5a6267] flex items-center shrink-0">
        <span
          className="absolute w-3.5 h-3.5 rounded-full border border-[#1a1d1f] transition-all duration-150 ease-out"
          style={{
            left: checked ? '12px' : '1px',
            background: checked
              ? 'radial-gradient(circle at 35% 30%, #fef3c7 0%, #d4a64a 60%, #7a581c 100%)'
              : 'radial-gradient(circle at 35% 30%, #e2e8f0 0%, #94a3b8 60%, #334155 100%)',
            boxShadow: '0 1px 3px rgba(0,0,0,0.85)',
          }}
        />
      </span>
      <span className={`font-mono text-[9.5px] font-bold w-8 text-left whitespace-nowrap ${checked ? 'text-[#f3dc97]' : 'text-slate-400'}`}>
        {checked ? onLabel : offLabel}
      </span>
    </button>
  );
}

/** Recessed vintage green-phosphor VFD digital meter window */
export function LcdReadout({
  label,
  value,
  unit,
  subtext,
  powered,
  status,
}: {
  label: string;
  value: string;
  unit?: string;
  subtext?: string;
  powered: boolean;
  status?: StatusLevel;
}) {
  const valueColor = !powered
    ? 'text-[#1c2924]'
    : status === 'FAULT'
      ? 'text-[#ff6b6b]'
      : status === 'WARN'
        ? 'text-[#fbbf24]'
        : status === 'SAFE'
          ? 'text-[#5cf2b9]'
          : 'text-[#6bf5be]';

  return (
    <div
      className={`rounded-[3px] px-3 py-2 flex flex-col justify-between min-w-0 transition-colors duration-200 ${
        powered ? 'lcd-screen lcd-power-in' : 'lcd-screen-off'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9.5px] tracking-wider text-[#6ca892] truncate">
          {label}
        </span>
      </div>
      <div className="flex items-baseline gap-1 mt-1 min-w-0">
        <span
          className={`font-mono text-xl xl:text-[22px] font-bold tabular-nums tracking-tight truncate ${valueColor}`}
          style={
            powered
              ? {
                  textShadow:
                    status === 'FAULT'
                      ? '0 0 10px rgba(239,68,68,0.5)'
                      : status === 'WARN'
                        ? '0 0 10px rgba(245,158,11,0.4)'
                        : '0 0 10px rgba(92,242,185,0.42)',
                }
              : undefined
          }
        >
          {powered ? value : '888.8'}
        </span>
        {unit && (
          <span className={`font-mono text-[10.5px] shrink-0 ${powered ? 'text-[#75b59e]' : 'text-[#202d28]'}`}>
            {unit}
          </span>
        )}
      </div>
      {subtext && (
        <span className={`font-mono text-[10px] mt-0.5 truncate ${powered ? 'text-[#5f9682]' : 'text-[#1c2622]'}`}>
          {powered ? subtext : 'NO POWER'}
        </span>
      )}
    </div>
  );
}

/**
 * Vintage Simpson/Weston-style bakelite analog panel meter with warm aged-ivory dial face,
 * crisp dark ink calibration ticks, red/amber/green zones, brass pivot jewel & glass sheen.
 */
export function AnalogDialGauge({
  label,
  value,
  min,
  max,
  unit,
  powered,
  dangerZoneStart = 0.8,
  warnZoneStart = 0.6,
  invertedZones = false,
  formatVal = (v: number) => v.toFixed(1),
  status,
  fastResponse = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  powered: boolean;
  dangerZoneStart?: number;
  warnZoneStart?: number;
  invertedZones?: boolean;
  formatVal?: (v: number) => string;
  status?: StatusLevel;
  fastResponse?: boolean;
}) {
  const faceGradId = React.useId();
  const cx = 100;
  const cy = 98;
  const r = 68;
  const startAngle = -148;
  const sweepAngle = 116;

  const polar = (deg: number, radius: number) => {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };

  const arcPath = (fStart: number, fEnd: number, radius: number) => {
    const a1 = startAngle + Math.max(0, Math.min(1, fStart)) * sweepAngle;
    const a2 = startAngle + Math.max(0, Math.min(1, fEnd)) * sweepAngle;
    const p1 = polar(a1, radius);
    const p2 = polar(a2, radius);
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  };

  const safeMax = Math.max(min + 1e-6, max);
  const clampedFrac = Math.max(0, Math.min(1, (value - min) / (safeMax - min)));
  const activeFrac = powered ? clampedFrac : 0;
  const needleAngle = startAngle + activeFrac * sweepAngle;

  const ticks: React.ReactNode[] = [];
  for (let i = 0; i <= 20; i++) {
    const f = i / 20;
    const ang = startAngle + f * sweepAngle;
    const isMajor = i % 5 === 0;
    const pIn = polar(ang, isMajor ? r - 9 : r - 5);
    const pOut = polar(ang, r + 1.5);
    ticks.push(
      <line
        key={i}
        x1={pIn.x}
        y1={pIn.y}
        x2={pOut.x}
        y2={pOut.y}
        stroke="#1b1915"
        strokeWidth={isMajor ? 1.8 : 0.9}
      />
    );
    if (isMajor) {
      const pTxt = polar(ang, r - 18.5);
      const tVal = min + f * (safeMax - min);
      ticks.push(
        <text
          key={`t-${i}`}
          x={pTxt.x}
          y={pTxt.y + 3}
          textAnchor="middle"
          fill="#1b1915"
          fontSize="8.5"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          {tVal >= 100 ? tVal.toFixed(0) : tVal.toFixed(1).replace(/\.0$/, '')}
        </text>
      );
    }
  }

  const zones = invertedZones
    ? [
        { a: 0, b: dangerZoneStart, color: '#b91c1c' },
        { a: dangerZoneStart, b: warnZoneStart, color: '#b45309' },
        { a: warnZoneStart, b: 1, color: '#047857' },
      ]
    : [
        { a: 0, b: warnZoneStart, color: '#047857' },
        { a: warnZoneStart, b: dangerZoneStart, color: '#b45309' },
        { a: dangerZoneStart, b: 1, color: '#b91c1c' },
      ];

  const badgeText = !powered ? 'OFF' : status ?? '';
  const badgeColor = !powered
    ? '#7f8680'
    : status === 'FAULT'
      ? '#fca5a5'
      : status === 'WARN'
        ? '#fcd34d'
        : '#6ee7b7';

  return (
    <div
      className="rounded-[4px] p-2 flex flex-col justify-between relative"
      style={{
        background: 'linear-gradient(180deg, #1b1e20 0%, #101214 100%)',
        border: '2px solid #40474b',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), 0 4px 10px rgba(0,0,0,0.55)',
      }}
    >
      {/* Top Bakelite meter frame strip */}
      <div className="flex items-center justify-between px-1 mb-1">
        <span className="dymo-label px-1.5 py-0.5 rounded-[1px] font-mono text-[9px] text-[#e3dcc7] truncate">
          {label}
        </span>
        {badgeText && (
          <span
            className="font-mono text-[9.5px] font-bold whitespace-nowrap ml-1"
            style={{ color: badgeColor }}
          >
            {badgeText}
          </span>
        )}
      </div>

      {/* Cream parchment vintage meter window */}
      <svg
        viewBox="0 0 200 112"
        className="w-full block rounded-[2px]"
        aria-label={`${label}: ${formatVal(value)} ${unit}`}
      >
        <defs>
          <linearGradient id={faceGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={powered ? '#f2ebd4' : '#a9a494'} />
            <stop offset="70%" stopColor={powered ? '#e5dbc0' : '#948f80'} />
            <stop offset="100%" stopColor={powered ? '#cfc29f' : '#7b776b'} />
          </linearGradient>
        </defs>
        <rect
          x="3"
          y="2"
          width="194"
          height="108"
          rx="3"
          fill={`url(#${faceGradId})`}
          stroke="#1b1915"
          strokeWidth="2"
        />

        {/* Mirror anti-parallax arc */}
        <path d={arcPath(0, 1, r - 2)} fill="none" stroke="#9ca3af" strokeWidth="3.5" opacity="0.45" />

        {/* Colored scale bands */}
        {zones.map((z, idx) => (
          <path
            key={idx}
            d={arcPath(z.a, z.b, r + 4.5)}
            fill="none"
            stroke={z.color}
            strokeWidth="4.2"
            strokeOpacity={powered ? 0.9 : 0.4}
          />
        ))}

        {/* Ticks and numbers */}
        {ticks}

        {/* Center unit legend */}
        <text
          x={cx}
          y="64"
          textAnchor="middle"
          fill="#2d2922"
          fontSize="8.5"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          {unit.toUpperCase()}
        </text>
        <text
          x={cx}
          y="78"
          textAnchor="middle"
          fill="#11100d"
          fontSize="12"
          fontWeight="800"
          fontFamily="var(--font-mono)"
        >
          {powered ? formatVal(value) : '0.0'}
        </text>

        {/* Knife-edge pointer needle */}
        <g
          style={{
            transform: `rotate(${needleAngle + 90}deg)`,
            transformOrigin: `${cx}px ${cy}px`,
            transition: fastResponse
              ? 'transform 45ms linear'
              : 'transform 560ms cubic-bezier(0.34, 1.32, 0.45, 1)',
          }}
        >
          <polygon
            points={`${cx - 2},${cy + 8} ${cx},${cy - 68} ${cx + 2},${cy + 8}`}
            fill="#b91c1c"
            stroke="#1f1612"
            strokeWidth="0.5"
          />
        </g>

        {/* Lower bakelite pivot shroud */}
        <path d="M 52 110 A 48 24 0 0 1 148 110 Z" fill="#1b1d1e" stroke="#0d0e0f" strokeWidth="1.2" />
        <circle cx={cx} cy={cy} r="7" fill="#c4973c" stroke="#3a2d10" strokeWidth="1.2" />
        <circle cx={cx} cy={cy} r="2.6" fill="#3a2d10" />

        {/* Subtle angled glass glare */}
        <path d="M 10 8 L 88 8 L 28 70 L 10 70 Z" fill="#ffffff" opacity={powered ? 0.14 : 0.08} />
        <rect x="3" y="2" width="194" height="108" rx="3" fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="2.5" />
      </svg>
    </div>
  );
}
