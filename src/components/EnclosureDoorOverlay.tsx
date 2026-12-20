import React, { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { BrassRivet, HexBolt, VentLouvers } from './CabinetPrimitives';

export type DoorState = 'closed' | 'unlatching' | 'opening' | 'open' | 'closing';

export function EnclosureDoorOverlay({
  doorState,
  course,
  sampleId,
  groupNumber,
  university,
  onUnlatch,
}: {
  doorState: DoorState;
  course: string;
  sampleId: string;
  groupNumber: string;
  university: string;
  onUnlatch: () => void;
}) {
  const latchRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (doorState === 'closed') {
      latchRef.current?.focus({ preventScroll: true });
    }
  }, [doorState]);

  if (doorState === 'open') return null;

  const isTurned = doorState === 'unlatching' || doorState === 'opening';
  const isBusy = doorState !== 'closed';
  const panelStateClass =
    doorState === 'unlatching'
      ? 'door-panel-unlatching'
      : doorState === 'opening'
        ? 'door-panel-opening'
        : doorState === 'closing'
          ? 'door-panel-closing'
          : 'door-panel-closed';

  const backdropOpacity = doorState === 'opening' ? 0 : 1;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 lg:p-6 overflow-hidden door-stage"
      aria-label="Closed electrical enclosure door"
    >
      {/* Dimmed workshop surround behind the steel cabinet */}
      <div
        aria-hidden="true"
        className={`door-backdrop absolute inset-0 bg-[#070908]/95 ${
          doorState === 'closing' ? 'door-backdrop-closing' : ''
        }`}
        style={{ opacity: backdropOpacity }}
      />

      {/* Outer Cabinet Frame Anchor (matches main enclosure footprint) */}
      <div className="relative w-full max-w-[1520px] h-[min(92vh,880px)] min-h-[500px] flex items-stretch">
        {/* Left-Edge Heavy Steel Barrel Hinges (mounted on cabinet frame) */}
        <div
          aria-hidden="true"
          className="hidden sm:flex flex-col justify-between py-16 w-4 -mr-2 z-20 pointer-events-none select-none shrink-0"
        >
          {[0, 1, 2].map((h) => (
            <div key={h} className="flex flex-col gap-[2px]">
              <div className="door-hinge-knuckle w-4 h-7 rounded-[2px]" />
              <div className="door-hinge-knuckle w-4 h-5 rounded-[2px]" />
              <div className="door-hinge-knuckle w-4 h-7 rounded-[2px]" />
            </div>
          ))}
        </div>

        {/* Swinging Single Steel Enclosure Door */}
        <div
          className={`door-panel ${panelStateClass} cabinet-enclosure relative flex-1 rounded-[8px] p-4 sm:p-7 flex flex-col justify-between`}
        >
          {/* Corner Slotted Pan-Head Enclosure Screws */}
          <HexBolt angle={18} className="absolute top-3 left-3" />
          <HexBolt angle={-42} className="absolute top-3 right-3" />
          <HexBolt angle={68} className="absolute bottom-3 left-3" />
          <HexBolt angle={-15} className="absolute bottom-3 right-3" />

          {/* Right-Edge Door Thickness Rim */}
          <span
            aria-hidden="true"
            className="hidden sm:block absolute top-2 bottom-2 -right-[6px] w-[6px] rounded-r-[3px] bg-gradient-to-b from-[#454d52] via-[#1c2023] to-[#111416] border-r border-black/80 pointer-events-none"
          />

          {/* Recessed Stamped Door Interior Panel */}
          <div className="door-recess-frame flex-1 rounded-[5px] p-4 sm:p-8 flex flex-col justify-between relative">
            {/* Top Stamped Vent Louver Row */}
            <div className="flex items-start justify-between gap-4">
              <VentLouvers count={5} className="w-24 sm:w-36" />
              <div className="text-right font-mono text-[10px] sm:text-[11px] text-[#9ea397] leading-relaxed">
                <div>{groupNumber} · IP54 ENCLOSURE</div>
                <div className="text-[#c5a86a]">UNIT {sampleId}</div>
              </div>
              <VentLouvers count={5} className="hidden md:flex w-36" />
            </div>

            {/* Centerpiece: Engraved Riveted Brass Nameplate + Caution Placard + Right-Edge Latch */}
            <div className="flex flex-col lg:flex-row items-center justify-between gap-6 my-auto py-4">
              {/* Left spacing balance on desktop */}
              <div className="hidden xl:block w-28 shrink-0" aria-hidden="true" />

              {/* Main Riveted Brass Nameplate & Hazard Placard */}
              <div className="flex flex-col items-center gap-5 max-w-[660px] w-full">
                <div className="nameplate-metal w-full rounded-[4px] px-6 sm:px-9 py-6 sm:py-8 relative text-center">
                  <BrassRivet className="absolute top-2.5 left-2.5" />
                  <BrassRivet className="absolute top-2.5 right-2.5" />
                  <BrassRivet className="absolute bottom-2.5 left-2.5" />
                  <BrassRivet className="absolute bottom-2.5 right-2.5" />

                  <div className="font-mono text-[10.5px] sm:text-[11.5px] tracking-[0.14em] text-[#c5a86a]">
                    {course}
                  </div>
                  <h1
                    className="mt-2 text-2xl sm:text-4xl font-bold tracking-[0.06em] text-[#f3ebd1] leading-[1.12]"
                    style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                  >
                    Rigid Flanged Shaft Coupling Analyzer
                  </h1>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] sm:text-[11.5px] text-[#b4ad99]">
                    <span>DIN 6885-1 Parallel Keys</span>
                    <span aria-hidden="true">·</span>
                    <span>ISO Metric Bolts</span>
                    <span aria-hidden="true">·</span>
                    <span>P31 CRT Bench</span>
                  </div>
                </div>

                {/* High-Voltage Electrical Hazard Placard */}
                <div className="hazard-stripe p-[2px] rounded-[3px] w-full max-w-[410px] shadow-[0_6px_18px_rgba(0,0,0,0.6)]">
                  <div className="bg-[#181610] px-4 py-2.5 rounded-[1px] flex items-center justify-center gap-3">
                    <AlertTriangle className="w-5 h-5 text-[#f59e0b] shrink-0" aria-hidden="true" />
                    <div className="text-left leading-tight">
                      <div className="font-mono text-[11px] font-bold tracking-[0.1em] text-[#fbbf24]">
                        CAUTION · 230/400V 3Φ CONTROL BOX
                      </div>
                      <div className="font-mono text-[10px] text-[#d5ceb8] mt-0.5">
                        Turn the right-edge brass latch to open panel
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Interactive Quarter-Turn Brass Latch Handle (Right Edge) */}
              <div className="flex flex-col items-center gap-2.5 shrink-0 lg:pr-1">
                <button
                  ref={latchRef}
                  type="button"
                  disabled={isBusy}
                  onClick={onUnlatch}
                  aria-label="Turn quarter-turn brass latch to open electrical enclosure"
                  className="group relative flex flex-col items-center justify-center w-[108px] h-[148px] sm:w-[116px] sm:h-[164px] rounded-[6px] bg-[#131618] border-2 border-[#6e5d38] hover:border-[#f3dc97] transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3dc97] focus-visible:ring-offset-2 focus-visible:ring-offset-[#191d20]"
                  style={{
                    boxShadow:
                      'inset 0 4px 12px rgba(0,0,0,0.9), 0 8px 24px rgba(0,0,0,0.72), 0 0 0 1px rgba(212,166,74,0.22)',
                  }}
                >
                  <BrassRivet className="absolute top-1.5 left-1.5" />
                  <BrassRivet className="absolute top-1.5 right-1.5" />
                  <BrassRivet className="absolute bottom-1.5 left-1.5" />
                  <BrassRivet className="absolute bottom-1.5 right-1.5" />

                  <span className="font-mono text-[8.5px] font-bold tracking-[0.14em] text-[#c5a86a] mb-2">
                    {isTurned ? 'OPEN' : 'LOCKED'}
                  </span>

                  {/* Circular Brushed-Brass Escutcheon Bezel */}
                  <span
                    className="relative w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-full flex items-center justify-center border-2 border-[#3a2d10] transition-transform duration-150 group-hover:scale-105"
                    style={{
                      background:
                        'conic-gradient(from 135deg, #f3dc97, #7a581c, #e5be6b, #523b12, #f3dc97, #8a6420, #f3dc97)',
                      boxShadow:
                        '0 4px 10px rgba(0,0,0,0.85), inset 0 1px 2px rgba(255,248,220,0.7)',
                    }}
                  >
                    {/* Recessed Keyway Socket */}
                    <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#1b1915] border border-[#0b0a08] shadow-inner flex items-center justify-center">
                      {/* Rotating Quarter-Turn T-Bar Handle */}
                      <span
                        className="w-3.5 h-16 sm:h-[68px] rounded-[3px] border border-[#2b200a] flex flex-col items-center justify-between py-1.5 transition-transform duration-200 ease-out"
                        style={{
                          transform: isTurned ? 'rotate(90deg)' : 'rotate(0deg)',
                          background:
                            'linear-gradient(90deg, #6e521b 0%, #f3dc97 38%, #c4973c 62%, #4a3610 100%)',
                          boxShadow: '0 3px 8px rgba(0,0,0,0.85)',
                        }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#241b09]" />
                        <span className="w-2 h-[2px] bg-[#241b09]/80" />
                        <span className="w-1.5 h-1.5 rounded-full bg-[#241b09]" />
                      </span>
                    </span>
                  </span>

                  <span className="mt-2 font-mono text-[8.5px] font-bold tracking-[0.12em] text-[#ece6d5] group-hover:text-[#f3dc97]">
                    {isTurned ? 'UNLATCHED' : '1/4 TURN'}
                  </span>
                </button>

                <span className="dymo-label latch-hint-pulse px-2 py-0.5 rounded-[1px] font-mono text-[9px] font-bold text-[#f3dc97] whitespace-nowrap">
                  {doorState === 'closing'
                    ? 'CLOSING...'
                    : isTurned
                      ? 'SWINGING OPEN'
                      : 'CLICK LATCH TO OPEN'}
                </span>
              </div>
            </div>

            {/* Bottom Stamped Louver Row & Quiet University Attribution */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <VentLouvers count={5} className="w-24 sm:w-36" />
              <div className="font-mono text-[10.5px] text-[#969a8f] text-center sm:text-left">
                {university} · Offline Electromechanical Bench
              </div>
              <VentLouvers count={5} className="hidden md:flex w-36" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
