import React from 'react';
import type { CouplingGeometry, StatusLevel } from '../engineering/data';
import type { AnalysisResult } from '../engineering/solver';

function zoneFill(status: StatusLevel, powered: boolean, normalColor: string): string {
  if (!powered) return '#262b2e';
  if (status === 'FAULT') return '#7f1d1d';
  if (status === 'WARN') return '#78350f';
  return normalColor;
}

function zoneStroke(status: StatusLevel, powered: boolean, normalStroke: string): string {
  if (!powered) return '#565f64';
  if (status === 'FAULT') return '#f87171';
  if (status === 'WARN') return '#fbbf24';
  return normalStroke;
}

/**
 * Longitudinal Cross-Section (Section A-A) with opposing ISO 45° / -45° hatching,
 * properly seated male/female spigot register, chamfered shaft ends, bolt washers,
 * protective outer shroud rim, and DIN 6885-1 parallel keys.
 */
export function CouplingCrossSectionSvg({
  geometry,
  res,
  powered = true,
  printMode = false,
}: {
  geometry: CouplingGeometry;
  res: AnalysisResult;
  powered?: boolean;
  printMode?: boolean;
}) {
  const { d, dh, lh, Dbc, Do, tf, ts, db } = geometry;
  const { activeKey, shroudExtMm, spigotDiaMm, spigotDepthMm, boltSpec } = res;

  const maxHalfAxial = Math.max(lh + 22, tf + shroudExtMm + 22);
  const totalAxial = maxHalfAxial * 2 + 8;
  const maxDia = Math.max(Do, dh + 16, Dbc + 2 * db + 10);

  const scaleX = 360 / totalAxial;
  const scaleY = 172 / maxDia;
  const s = Math.min(scaleX, scaleY);

  const cx = 240;
  const cy = 136;

  const rShaft = (d / 2) * s;
  const rHub = (dh / 2) * s;
  const rBolt = (Dbc / 2) * s;
  const rOut = (Do / 2) * s;
  const rInnerShroud = Math.max(rBolt + (db / 2) * s + 1.5, ((Do - 2 * ts) / 2) * s);
  const rSpigot = Math.max(rShaft + 1, Math.min(Math.max(rShaft + 3, (spigotDiaMm / 2) * s), rHub - 2));

  const wTf = Math.max(6, tf * s);
  const wLh = Math.max(wTf + 10, lh * s);
  const wShaftExt = Math.max(22, 26 * s);
  const wShroud = Math.max(8, shroudExtMm * s);
  const wSpigot = Math.max(3, Math.min(wTf * 0.45, spigotDepthMm * s));
  const hBolt = Math.max(4, db * s);
  const hKey = Math.max(3, activeKey.h * s);
  const t1Px = Math.min(hKey * 0.72, Math.max(1.5, activeKey.t1 * s));
  const wLk = Math.min(wLh - 4, Math.max(8, geometry.Lk * s));
  const headPx = Math.max(4, boltSpec.headH * s);
  const nutPx = Math.max(5, boltSpec.nutH * s);
  const washerPx = Math.max(1.8, Math.min(3.2, db * 0.16 * s));

  const bg = printMode ? '#ffffff' : '#081410';
  const gridColor = printMode ? '#e2e8f0' : '#102920';
  const dimColor = printMode ? '#334155' : '#6ee7b7';
  const txtColor = printMode ? '#0f172a' : '#d9d4c2';
  const centerLineColor = printMode ? '#64748b' : '#586962';

  const shaftCol = printMode ? '#cbd5e1' : zoneFill(res.shaftStress.status, powered, '#293b35');
  const shaftStr = printMode ? '#1e293b' : zoneStroke(res.shaftStress.status, powered, '#6ee7b7');
  const hubStatus: StatusLevel =
    res.hubStress.status === 'FAULT' || res.flangeStress.status === 'FAULT' || res.boltCrushStress.status === 'FAULT'
      ? 'FAULT'
      : res.hubStress.status === 'WARN' || res.flangeStress.status === 'WARN' || res.boltCrushStress.status === 'WARN'
        ? 'WARN'
        : 'SAFE';
  const hubColL = printMode ? '#e2e8f0' : zoneFill(hubStatus, powered, '#222d29');
  const hubColR = printMode ? '#dde5ee' : zoneFill(hubStatus, powered, '#1c2623');
  const hubStr = printMode ? '#0f172a' : zoneStroke(hubStatus, powered, '#a8b5af');
  const keyStatus: StatusLevel =
    res.keyShearStress.status === 'FAULT' || res.keyCrushStress.status === 'FAULT'
      ? 'FAULT'
      : res.keyShearStress.status === 'WARN' || res.keyCrushStress.status === 'WARN'
        ? 'WARN'
        : 'SAFE';
  const keyCol = printMode ? '#fef3c7' : zoneFill(keyStatus, powered, '#5c4616');
  const keyStr = printMode ? '#92400e' : zoneStroke(keyStatus, powered, '#f3dc97');
  const boltCol = printMode ? '#94a3b8' : zoneFill(res.boltShearStress.status, powered, '#485450');
  const boltStr = printMode ? '#0f172a' : zoneStroke(res.boltShearStress.status, powered, '#e5e7eb');

  const hatchL = printMode ? 'hatch-print-l' : 'hatch-scada-l';
  const hatchR = printMode ? 'hatch-print-r' : 'hatch-scada-r';
  const markerId = printMode ? 'dim-arr-cs-p' : 'dim-arr-cs';

  // Left flange half has female spigot pocket from cx - wSpigot to cx
  const leftUpper = [
    `M ${cx - wLh} ${cy - rShaft}`,
    `L ${cx - wLh} ${cy - rHub}`,
    `L ${cx - wTf} ${cy - rHub}`,
    `L ${cx - wTf} ${cy - rInnerShroud}`,
    `L ${cx - wTf - wShroud} ${cy - rInnerShroud}`,
    `L ${cx - wTf - wShroud} ${cy - rOut}`,
    `L ${cx} ${cy - rOut}`,
    `L ${cx} ${cy - rSpigot}`,
    `L ${cx - wSpigot} ${cy - rSpigot}`,
    `L ${cx - wSpigot} ${cy - rShaft}`,
    'Z',
  ].join(' ');

  const leftLower = [
    `M ${cx - wLh} ${cy + rShaft}`,
    `L ${cx - wLh} ${cy + rHub}`,
    `L ${cx - wTf} ${cy + rHub}`,
    `L ${cx - wTf} ${cy + rInnerShroud}`,
    `L ${cx - wTf - wShroud} ${cy + rInnerShroud}`,
    `L ${cx - wTf - wShroud} ${cy + rOut}`,
    `L ${cx} ${cy + rOut}`,
    `L ${cx} ${cy + rSpigot}`,
    `L ${cx - wSpigot} ${cy + rSpigot}`,
    `L ${cx - wSpigot} ${cy + rShaft}`,
    'Z',
  ].join(' ');

  // Right flange half carries matching male spigot projection seating inside cx - wSpigot
  const rightUpper = [
    `M ${cx + wLh} ${cy - rShaft}`,
    `L ${cx + wLh} ${cy - rHub}`,
    `L ${cx + wTf} ${cy - rHub}`,
    `L ${cx + wTf} ${cy - rInnerShroud}`,
    `L ${cx + wTf + wShroud} ${cy - rInnerShroud}`,
    `L ${cx + wTf + wShroud} ${cy - rOut}`,
    `L ${cx} ${cy - rOut}`,
    `L ${cx} ${cy - rSpigot}`,
    `L ${cx - wSpigot + 0.8} ${cy - rSpigot}`,
    `L ${cx - wSpigot + 0.8} ${cy - rShaft}`,
    'Z',
  ].join(' ');

  const rightLower = [
    `M ${cx + wLh} ${cy + rShaft}`,
    `L ${cx + wLh} ${cy + rHub}`,
    `L ${cx + wTf} ${cy + rHub}`,
    `L ${cx + wTf} ${cy + rInnerShroud}`,
    `L ${cx + wTf + wShroud} ${cy + rInnerShroud}`,
    `L ${cx + wTf + wShroud} ${cy + rOut}`,
    `L ${cx} ${cy + rOut}`,
    `L ${cx} ${cy + rSpigot}`,
    `L ${cx - wSpigot + 0.8} ${cy + rSpigot}`,
    `L ${cx - wSpigot + 0.8} ${cy + rShaft}`,
    'Z',
  ].join(' ');

  const shaftGapHalf = 1.6;
  const shaftLeftEnd = cx - wSpigot - shaftGapHalf;
  const shaftRightStart = cx - wSpigot + 2.2;

  return (
    <svg
      viewBox="0 0 480 272"
      className="w-full h-auto block rounded-[2px]"
      style={{ backgroundColor: bg, border: printMode ? '1px solid #94a3b8' : '2px solid #2b3833' }}
      aria-label="Longitudinal cross-section schematic of protected rigid flanged shaft coupling"
    >
      <defs>
        <pattern id={hatchL} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke={printMode ? '#475569' : '#64748b'} strokeWidth="0.9" strokeOpacity={printMode ? 0.38 : 0.48} />
        </pattern>
        <pattern id={hatchR} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke={printMode ? '#334155' : '#94a3b8'} strokeWidth="0.9" strokeOpacity={printMode ? 0.35 : 0.42} />
        </pattern>
        <marker id={markerId} viewBox="0 0 8 8" refX="4" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M 1 2 L 6 4 L 1 6 z" fill={dimColor} />
        </marker>
      </defs>

      {/* Blueprint / phosphor grid */}
      {Array.from({ length: 16 }).map((_, i) => (
        <line key={`vx-${i}`} x1={i * 32} y1={0} x2={i * 32} y2={272} stroke={gridColor} strokeWidth="0.6" />
      ))}
      {Array.from({ length: 9 }).map((_, i) => (
        <line key={`hy-${i}`} x1={0} y1={i * 32} x2={480} y2={i * 32} stroke={gridColor} strokeWidth="0.6" />
      ))}

      {/* Title block */}
      <text x="12" y="18" fill={txtColor} fontSize="10" fontFamily="var(--font-mono)" fontWeight="700">
        SECTION A-A · PROTECTED RIGID FLANGE
      </text>
      <text x="468" y="18" textAnchor="end" fill={dimColor} fontSize="9" fontFamily="var(--font-mono)">
        {`Scale 1:${(1 / Math.max(0.2, s)).toFixed(1)} · ISO Spigot`}
      </text>

      {/* Axis centerline */}
      <line x1="14" y1={cy} x2="466" y2={cy} stroke={centerLineColor} strokeWidth="1" strokeDasharray="10,4,2,4" />

      {/* Left Flange Half (45° hatch) */}
      <path d={leftUpper} fill={hubColL} stroke={hubStr} strokeWidth="1.4" />
      <path d={leftUpper} fill={`url(#${hatchL})`} />
      <path d={leftLower} fill={hubColL} stroke={hubStr} strokeWidth="1.4" />
      <path d={leftLower} fill={`url(#${hatchL})`} />

      {/* Right Flange Half (-45° opposing hatch) */}
      <path d={rightUpper} fill={hubColR} stroke={hubStr} strokeWidth="1.4" />
      <path d={rightUpper} fill={`url(#${hatchR})`} />
      <path d={rightLower} fill={hubColR} stroke={hubStr} strokeWidth="1.4" />
      <path d={rightLower} fill={`url(#${hatchR})`} />

      {/* Mating flange parting line */}
      <line x1={cx} y1={cy - rOut} x2={cx} y2={cy + rOut} stroke={printMode ? '#0f172a' : '#e2e8f0'} strokeWidth="0.8" opacity="0.55" />

      {/* Left Driving Shaft */}
      <rect
        x={cx - wLh - wShaftExt}
        y={cy - rShaft}
        width={Math.max(12, shaftLeftEnd - (cx - wLh - wShaftExt))}
        height={rShaft * 2}
        fill={shaftCol}
        stroke={shaftStr}
        strokeWidth="1.4"
      />
      {/* Right Driven Shaft */}
      <rect
        x={shaftRightStart}
        y={cy - rShaft}
        width={Math.max(12, cx + wLh + wShaftExt - shaftRightStart)}
        height={rShaft * 2}
        fill={shaftCol}
        stroke={shaftStr}
        strokeWidth="1.4"
      />
      {/* Subtle shaft rotation direction arrows when energized & running */}
      {powered && (
        <g opacity="0.88" stroke={dimColor} strokeWidth="1.25" fill="none">
          <path
            className={!printMode ? 'shaft-spin-arrow' : undefined}
            style={!printMode ? { animationDuration: `${Math.max(0.32, Math.min(1.4, 900 / Math.max(150, res.speedRpm))).toFixed(2)}s` } : undefined}
            d={`M ${cx - wLh - wShaftExt + 8} ${cy - rShaft - 9} Q ${cx - wLh - wShaftExt + 14} ${cy - rShaft - 16} ${cx - wLh - wShaftExt + 20} ${cy - rShaft - 9}`}
          />
          <path
            className={!printMode ? 'shaft-spin-arrow' : undefined}
            style={!printMode ? { animationDuration: `${Math.max(0.32, Math.min(1.4, 900 / Math.max(150, res.speedRpm))).toFixed(2)}s` } : undefined}
            d={`M ${cx + wLh + wShaftExt - 20} ${cy - rShaft - 9} Q ${cx + wLh + wShaftExt - 14} ${cy - rShaft - 16} ${cx + wLh + wShaftExt - 8} ${cy - rShaft - 9}`}
          />
        </g>
      )}
      <text x={cx - wLh - wShaftExt + 5} y={cy + 3.5} fill={txtColor} fontSize="8" fontFamily="var(--font-mono)">
        MOTOR
      </text>
      <text x={cx + wLh + wShaftExt - 4} y={cy + 3.5} textAnchor="end" fill={txtColor} fontSize="8" fontFamily="var(--font-mono)">
        LOAD
      </text>

      {/* DIN 6885-1 Parallel Keys (Left & Right) */}
      <rect
        x={Math.max(cx - wLh + 2, shaftLeftEnd - 2 - wLk)}
        y={cy - rShaft - (hKey - t1Px)}
        width={Math.min(wLk, Math.max(6, shaftLeftEnd - (cx - wLh) - 2))}
        height={hKey}
        fill={keyCol}
        stroke={keyStr}
        strokeWidth="1.2"
      />
      <rect
        x={shaftRightStart + 2}
        y={cy - rShaft - (hKey - t1Px)}
        width={Math.min(wLk, Math.max(6, cx + wLh - shaftRightStart - 4))}
        height={hKey}
        fill={keyCol}
        stroke={keyStr}
        strokeWidth="1.2"
      />

      {/* Top & Bottom Coupling Bolts + Washers + Hex Heads + Nuts */}
      {[-1, 1].map((side) => {
        const by = cy + side * rBolt;
        return (
          <g key={side}>
            <line
              x1={cx - wTf - headPx - washerPx - 6}
              y1={by}
              x2={cx + wTf + nutPx + washerPx + 6}
              y2={by}
              stroke={dimColor}
              strokeWidth="0.6"
              strokeDasharray="4,2"
              opacity="0.7"
            />
            {/* Shank */}
            <rect
              x={cx - wTf}
              y={by - hBolt / 2}
              width={wTf * 2}
              height={hBolt}
              fill={boltCol}
              stroke={boltStr}
              strokeWidth="1.1"
            />
            {/* Washers */}
            <rect
              x={cx - wTf - washerPx}
              y={by - hBolt * 1.05}
              width={washerPx}
              height={hBolt * 2.1}
              fill="#cbd5e1"
              stroke="#0f172a"
              strokeWidth="0.5"
            />
            <rect
              x={cx + wTf}
              y={by - hBolt * 1.05}
              width={washerPx}
              height={hBolt * 2.1}
              fill="#cbd5e1"
              stroke="#0f172a"
              strokeWidth="0.5"
            />
            {/* Hex Head (left) */}
            <rect
              x={cx - wTf - washerPx - headPx}
              y={by - hBolt * 0.85}
              width={headPx}
              height={hBolt * 1.7}
              rx="1"
              fill={boltCol}
              stroke={boltStr}
              strokeWidth="1.1"
            />
            {/* Hex Nut (right) */}
            <rect
              x={cx + wTf + washerPx}
              y={by - hBolt * 0.85}
              width={nutPx}
              height={hBolt * 1.7}
              rx="1"
              fill={boltCol}
              stroke={boltStr}
              strokeWidth="1.1"
            />
          </g>
        );
      })}

      {/* Outer Flange Dia (Do) dimension line on right */}
      <line x1={cx + wLh + wShaftExt + 16} y1={cy - rOut} x2={cx + wLh + wShaftExt + 16} y2={cy + rOut} stroke={dimColor} strokeWidth="0.9" markerStart={`url(#${markerId})`} markerEnd={`url(#${markerId})`} />
      <line x1={cx + wTf + wShroud} y1={cy - rOut} x2={cx + wLh + wShaftExt + 20} y2={cy - rOut} stroke={dimColor} strokeWidth="0.5" strokeDasharray="2,2" />
      <line x1={cx + wTf + wShroud} y1={cy + rOut} x2={cx + wLh + wShaftExt + 20} y2={cy + rOut} stroke={dimColor} strokeWidth="0.5" strokeDasharray="2,2" />
      <text x={cx + wLh + wShaftExt + 22} y={cy + 3} fill={dimColor} fontSize="8.5" fontFamily="var(--font-mono)" fontWeight="600">
        {`Ø${Do}`}
      </text>

      {/* Shaft Dia (d) dimension on left */}
      <line x1={cx - wLh - wShaftExt - 14} y1={cy - rShaft} x2={cx - wLh - wShaftExt - 14} y2={cy + rShaft} stroke={dimColor} strokeWidth="0.9" markerStart={`url(#${markerId})`} markerEnd={`url(#${markerId})`} />
      <text x={cx - wLh - wShaftExt - 18} y={cy + 3} textAnchor="end" fill={dimColor} fontSize="8.5" fontFamily="var(--font-mono)" fontWeight="600">
        {`Ø${d}`}
      </text>

      {/* Bottom dimension summary strip */}
      <line x1={cx - wLh} y1={240} x2={cx} y2={240} stroke={dimColor} strokeWidth="0.9" markerStart={`url(#${markerId})`} markerEnd={`url(#${markerId})`} />
      <line x1={cx - wLh} y1={cy + rHub} x2={cx - wLh} y2={244} stroke={dimColor} strokeWidth="0.4" strokeDasharray="2,2" />
      <text x={cx - wLh / 2} y={251} textAnchor="middle" fill={dimColor} fontSize="8.5" fontFamily="var(--font-mono)">
        {`lh=${lh}`}
      </text>
      <line x1={cx} y1={240} x2={cx + wTf} y2={240} stroke={dimColor} strokeWidth="0.9" />
      <text x={cx + wTf + 18} y={251} textAnchor="middle" fill={dimColor} fontSize="8.5" fontFamily="var(--font-mono)">
        {`tf=${tf}`}
      </text>

      <text x="12" y="264" fill={txtColor} fontSize="8" fontFamily="var(--font-mono)">
        {`dh=${dh} · Dbc=${Dbc} · ts=${ts} · d−t₁=${(d - activeKey.t1).toFixed(1)} · d+t₂=${(d + activeKey.t2).toFixed(1)} mm`}
      </text>
      {res.overallStatus === 'FAULT' && powered && (
        <text x="468" y="264" textAnchor="end" fill="#f87171" fontSize="8.5" fontFamily="var(--font-mono)" fontWeight="700">
          ! OVERLOAD / CHECK RED ZONES
        </text>
      )}
    </svg>
  );
}

/** End View showing bolt circle Dbc, protective shroud rim, keyway, wrench clearance circles & collision highlights */
export function CouplingEndViewSvg({
  geometry,
  res,
  powered = true,
  printMode = false,
}: {
  geometry: CouplingGeometry;
  res: AnalysisResult;
  powered?: boolean;
  printMode?: boolean;
}) {
  const { d, dh, Dbc, Do, ts, n, db } = geometry;
  const { activeKey, boltSpec } = res;

  const s = 176 / Math.max(Do, Dbc + 2.6 * db, dh + 16);
  const cx = 148;
  const cy = 138;

  const rOut = (Do / 2) * s;
  const rShroudIn = Math.max((dh / 2) * s + 6, ((Do - 2 * ts) / 2) * s);
  const rBolt = (Dbc / 2) * s;
  const rHub = (dh / 2) * s;
  const rShaft = (d / 2) * s;
  const rBoltHole = Math.max(3.5, (db / 2) * s);
  const rWrench = Math.max(6, (boltSpec.acrossFlats * 0.72) * s);

  const bg = printMode ? '#ffffff' : '#081410';
  const gridColor = printMode ? '#e2e8f0' : '#102920';
  const txtColor = printMode ? '#0f172a' : '#d9d4c2';
  const dimColor = printMode ? '#334155' : '#6ee7b7';

  const hasHubCollision = res.geometryChecks.find((g) => g.id === 'bolt-hub')?.status === 'FAULT';
  const hasPitchCollision = res.geometryChecks.find((g) => g.id === 'bolt-pitch')?.status === 'FAULT';
  const hasShroudCollision = res.geometryChecks.find((g) => g.id === 'bolt-shroud')?.status === 'FAULT';
  const hasAnyCollision = hasHubCollision || hasPitchCollision || hasShroudCollision;

  const hubStatus: StatusLevel =
    res.hubStress.status === 'FAULT' || res.flangeStress.status === 'FAULT'
      ? 'FAULT'
      : res.hubStress.status === 'WARN' || res.flangeStress.status === 'WARN'
        ? 'WARN'
        : 'SAFE';

  return (
    <svg
      viewBox="0 0 296 272"
      className="w-full h-auto block rounded-[2px]"
      style={{ backgroundColor: bg, border: printMode ? '1px solid #94a3b8' : '2px solid #2b3833' }}
      aria-label="Bolt-circle end view schematic with clearance circles and keyway"
    >
      {Array.from({ length: 10 }).map((_, i) => (
        <line key={`vx-${i}`} x1={i * 32} y1={0} x2={i * 32} y2={272} stroke={gridColor} strokeWidth="0.6" />
      ))}
      {Array.from({ length: 9 }).map((_, i) => (
        <line key={`hy-${i}`} x1={0} y1={i * 32} x2={296} y2={i * 32} stroke={gridColor} strokeWidth="0.6" />
      ))}

      <text x="10" y="18" fill={txtColor} fontSize="10" fontFamily="var(--font-mono)" fontWeight="700">
        END VIEW · BOLT CIRCLE
      </text>
      <text x="286" y="18" textAnchor="end" fill={dimColor} fontSize="9" fontFamily="var(--font-mono)">
        {`${n}×M${db}`}
      </text>

      <line x1={cx - rOut - 14} y1={cy} x2={cx + rOut + 14} y2={cy} stroke={printMode ? '#94a3b8' : '#4a5a54'} strokeWidth="0.8" strokeDasharray="8,3,2,3" />
      <line x1={cx} y1={cy - rOut - 14} x2={cx} y2={cy + rOut + 14} stroke={printMode ? '#94a3b8' : '#4a5a54'} strokeWidth="0.8" strokeDasharray="8,3,2,3" />

      {/* Outer Flange & Protective Rim Shroud */}
      <circle
        cx={cx}
        cy={cy}
        r={rOut}
        fill={printMode ? '#e2e8f0' : zoneFill(hubStatus, powered, '#1f2a26')}
        stroke={printMode ? '#0f172a' : hasShroudCollision ? '#f87171' : zoneStroke(hubStatus, powered, '#8fa39a')}
        strokeWidth={hasShroudCollision ? 2.4 : 1.6}
      />
      <circle
        cx={cx}
        cy={cy}
        r={rShroudIn}
        fill={printMode ? '#f8fafc' : '#101815'}
        stroke={printMode ? '#475569' : hasShroudCollision ? '#f87171' : '#52635c'}
        strokeWidth="1.2"
        strokeDasharray={hasShroudCollision ? '4,2' : undefined}
      />

      {/* Bolt Pitch Circle (Dbc) */}
      <circle
        cx={cx}
        cy={cy}
        r={rBolt}
        fill="none"
        stroke={hasAnyCollision ? '#f87171' : dimColor}
        strokeWidth="1"
        strokeDasharray="6,3"
      />

      {/* Hub outer cylinder */}
      <circle
        cx={cx}
        cy={cy}
        r={rHub}
        fill={printMode ? '#cbd5e1' : zoneFill(hubStatus, powered, '#273631')}
        stroke={printMode ? '#0f172a' : hasHubCollision ? '#f87171' : zoneStroke(hubStatus, powered, '#a8b5af')}
        strokeWidth={hasHubCollision ? 2.2 : 1.4}
      />

      {/* Bore / Shaft */}
      <circle
        cx={cx}
        cy={cy}
        r={rShaft}
        fill={printMode ? '#ffffff' : zoneFill(res.shaftStress.status, powered, '#0c1613')}
        stroke={printMode ? '#0f172a' : zoneStroke(res.shaftStress.status, powered, '#6ee7b7')}
        strokeWidth="1.5"
      />

      {/* Keyway at 12 o'clock */}
      <rect
        x={cx - (activeKey.b * s) / 2}
        y={cy - rShaft - Math.max(2, activeKey.t2 * s)}
        width={Math.max(4, activeKey.b * s)}
        height={Math.max(4, activeKey.h * s)}
        fill={printMode ? '#fef3c7' : zoneFill(res.keyShearStress.status, powered, '#5c4616')}
        stroke={printMode ? '#b45309' : zoneStroke(res.keyShearStress.status, powered, '#f3dc97')}
        strokeWidth="1.2"
      />

      {/* Bolts & Hex Socket Clearance Rings */}
      {Array.from({ length: n }).map((_, i) => {
        const ang = (i * 2 * Math.PI) / n - Math.PI / 2 + Math.PI / n;
        const bx = cx + rBolt * Math.cos(ang);
        const by = cy + rBolt * Math.sin(ang);

        const hexPts = Array.from({ length: 6 })
          .map((__, k) => {
            const ha = (k * Math.PI) / 3 + ang;
            return `${(bx + rBoltHole * 1.25 * Math.cos(ha)).toFixed(1)},${(by + rBoltHole * 1.25 * Math.sin(ha)).toFixed(1)}`;
          })
          .join(' ');

        return (
          <g key={i}>
            <circle
              cx={bx}
              cy={by}
              r={rWrench}
              fill={hasAnyCollision ? 'rgba(239,68,68,0.18)' : 'rgba(110,231,183,0.06)'}
              stroke={hasAnyCollision ? '#f87171' : dimColor}
              strokeWidth="0.9"
              strokeDasharray="2.5,2"
            />
            <polygon
              points={hexPts}
              fill={printMode ? '#64748b' : zoneFill(res.boltShearStress.status, powered, '#4a5752')}
              stroke={printMode ? '#0f172a' : zoneStroke(res.boltShearStress.status, powered, '#e5e7eb')}
              strokeWidth="1.1"
            />
            <circle cx={bx} cy={by} r={rBoltHole * 0.55} fill={printMode ? '#e2e8f0' : '#0f1714'} opacity="0.55" />
          </g>
        );
      })}

      <text x="10" y="252" fill={dimColor} fontSize="8.2" fontFamily="var(--font-mono)">
        {`Dbc=${Dbc} · Do=${Do} · Pitch=${(Dbc * Math.sin(Math.PI / n)).toFixed(1)} mm`}
      </text>
      <text
        x="10"
        y="264"
        fill={hasAnyCollision ? '#f87171' : printMode ? '#047857' : '#5cf2b9'}
        fontSize="8.2"
        fontFamily="var(--font-mono)"
        fontWeight="700"
      >
        {hasAnyCollision ? '! CLEARANCE COLLISION DETECTED' : '✓ Dashed rings: wrench clearance'}
      </text>
    </svg>
  );
}
