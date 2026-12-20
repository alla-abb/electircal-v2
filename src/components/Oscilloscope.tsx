import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CouplingGeometry, MotorInputs } from '../engineering/data';
import {
  computeTorsionalSpectrum,
  evalInductionTorqueMul,
  getRatedSlip,
  type AnalysisResult,
} from '../engineering/solver';
import { sfx } from '../utils/sfxEngine';

export type ScopeMode = 'torque-speed' | 'stress-sweep' | 'ac-waveforms' | 'torsional-fft';

export interface DolTransientSnapshot {
  active: boolean;
  progress: number;
  speedFactor: number;
  torqueMultiplier: number;
  currentMultiplier: number;
  pfLive: number;
}

export function Oscilloscope({
  motor,
  geometry,
  res,
  powered,
  running = true,
  dolTransient = null,
}: {
  motor: MotorInputs;
  geometry: CouplingGeometry;
  res: AnalysisResult;
  powered: boolean;
  running?: boolean;
  dolTransient?: DolTransientSnapshot | null;
}) {
  const [mode, setMode] = useState<ScopeMode>('torque-speed');
  const [hoverX, setHoverX] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);
  const trailRef = useRef<{ speedRpm: number; torqueNm: number }[]>([]);
  const wasDolRef = useRef(false);

  const spectrum = useMemo(
    () => computeTorsionalSpectrum(motor, geometry, res),
    [motor, geometry, res]
  );

  // Accurate line current for both 3Φ AC and Mechanical modes
  const ratedCurrentA = useMemo(() => {
    if (motor.mode === 'ac3') return Math.max(0.1, motor.currentA);
    return (
      (res.powerInKw * 1000) /
      (Math.sqrt(3) * Math.max(100, motor.voltageV) * Math.max(0.1, motor.powerFactor))
    );
  }, [motor.mode, motor.currentA, motor.voltageV, motor.powerFactor, res.powerInKw]);

  const ratedSlip = useMemo(() => getRatedSlip(motor), [motor]);
  const syncSpeedRpm = useMemo(() => {
    if (motor.mode === 'ac3') return res.syncSpeedRpm;
    return res.speedRpm / Math.max(0.5, 1 - ratedSlip);
  }, [motor.mode, res.syncSpeedRpm, res.speedRpm, ratedSlip]);

  // Capture live DOL start trajectory on CH1 while active
  useEffect(() => {
    if (dolTransient?.active) {
      if (!wasDolRef.current) {
        trailRef.current = [];
        wasDolRef.current = true;
      }
      trailRef.current.push({
        speedRpm: res.speedRpm * dolTransient.speedFactor,
        torqueNm: res.torqueNomNm * dolTransient.torqueMultiplier,
      });
      if (trailRef.current.length > 260) trailRef.current.shift();
    } else if (wasDolRef.current) {
      wasDolRef.current = false;
    }
  }, [dolTransient, res.speedRpm, res.torqueNomNm]);

  // Clear stale DOL trajectory trail if user switches presets/motor parameters while idle
  useEffect(() => {
    if (!dolTransient?.active) {
      trailRef.current = [];
    }
  }, [res.torqueNomNm, syncSpeedRpm, motor.serviceFactor]);

  useEffect(() => {
    lastFrameRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const draw = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(220, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Frame-rate-independent time delta for smooth CH3 waveform sweep
      const dt =
        lastFrameRef.current === null
          ? 0.016
          : Math.min(0.05, Math.max(0, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      // Vintage P31 green phosphor CRT background with subtle radial bloom
      if (powered) {
        const bgGrad = ctx.createRadialGradient(
          w / 2,
          h / 2,
          10,
          w / 2,
          h / 2,
          Math.max(w, h) * 0.65
        );
        bgGrad.addColorStop(0, '#0c241b');
        bgGrad.addColorStop(0.75, '#071610');
        bgGrad.addColorStop(1, '#040d0a');
        ctx.fillStyle = bgGrad;
      } else {
        ctx.fillStyle = '#0d100f';
      }
      ctx.fillRect(0, 0, w, h);

      const padL = 60;
      const padR = mode === 'ac-waveforms' ? 54 : 24;
      const padT = 28;
      const padB = 36;
      const pw = w - padL - padR;
      const ph = h - padT - padB;

      // Etched CRT reticle grid + center axis sub-ticks
      ctx.strokeStyle = powered ? 'rgba(92, 242, 185, 0.14)' : 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1;
      const cols = 10;
      const rows = 6;
      for (let i = 0; i <= cols; i++) {
        const x = padL + (i / cols) * pw;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + ph);
        ctx.stroke();
      }
      for (let j = 0; j <= rows; j++) {
        const y = padT + (j / rows) * ph;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + pw, y);
        ctx.stroke();
      }
      if (powered) {
        ctx.strokeStyle = 'rgba(92, 242, 185, 0.25)';
        const midX = padL + pw / 2;
        const midY = padT + ph / 2;
        for (let i = 1; i < cols * 5; i++) {
          const tx = padL + (i / (cols * 5)) * pw;
          ctx.beginPath();
          ctx.moveTo(tx, midY - 3);
          ctx.lineTo(tx, midY + 3);
          ctx.stroke();
        }
        for (let j = 1; j < rows * 5; j++) {
          const ty = padT + (j / (rows * 5)) * ph;
          ctx.beginPath();
          ctx.moveTo(midX - 3, ty);
          ctx.lineTo(midX + 3, ty);
          ctx.stroke();
        }
      }

      ctx.strokeStyle = powered ? '#295746' : '#252b29';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(padL, padT, pw, ph);

      if (!powered) {
        ctx.fillStyle = '#5c6662';
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('CRT STANDBY · ENERGIZE MAIN BREAKER (I · ON)', w / 2, h / 2);
        return;
      }

      ctx.font = '10px "JetBrains Mono", monospace';

      if (mode === 'torque-speed') {
        // Full induction-motor speed range from 0 rpm (locked rotor) past synchronous speed
        const nMin = 0;
        const nMax = Math.max(syncSpeedRpm * 1.08, res.speedRpm * 1.15, 600);
        const peakDolNeed = dolTransient?.active
          ? res.torqueNomNm * Math.max(2.9, dolTransient.torqueMultiplier * 1.15)
          : res.torqueNomNm * 2.85;
        const maxT = Math.max(
          peakDolNeed,
          res.torqueDesignNm * 1.4,
          res.maxAllowableTorqueNm * 1.2,
          100
        );

        const toX = (nVal: number) => padL + Math.max(0, Math.min(1, (nVal - nMin) / (nMax - nMin))) * pw;
        const toY = (tVal: number) => padT + ph - Math.max(0, Math.min(1, tVal / maxT)) * ph;

        // Coupling allowable transmitted torque limit (matches exact target SF)
        const yAllow = toY(res.maxAllowableTorqueNm);
        if (res.maxAllowableTorqueNm <= maxT) {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
          ctx.fillRect(padL, padT, pw, Math.max(0, yAllow - padT));
        }

        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(padL, yAllow);
        ctx.lineTo(padL + pw, yAllow);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#fca5a5';
        ctx.textAlign = 'left';
        ctx.fillText(
          `Allowable T (SF=${motor.targetSF.toFixed(1)}): ${res.maxAllowableTorqueNm.toFixed(0)} N·m`,
          padL + 6,
          Math.max(padT + 12, Math.min(padT + ph - 6, yAllow - 5))
        );

        // Synchronous speed marker n_s
        const xSync = toX(syncSpeedRpm);
        ctx.save();
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = 'rgba(92, 242, 185, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xSync, padT);
        ctx.lineTo(xSync, padT + ph);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = 'rgba(130, 189, 166, 0.85)';
        ctx.textAlign = 'right';
        ctx.fillText(`n_s=${syncSpeedRpm.toFixed(0)}`, xSync - 4, padT + ph - 6);

        // Design Torque horizontal reference line (T_d = K_s * T_nom)
        const yDes = toY(res.torqueDesignNm);
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(padL, yDes);
        ctx.lineTo(padL + pw, yDes);
        ctx.stroke();
        ctx.restore();

        // Constant Power Reference Envelope (clipped smoothly above 30% speed)
        ctx.save();
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        let startedP = false;
        for (let i = 0; i <= 140; i++) {
          const nVal = nMin + (i / 140) * (nMax - nMin);
          if (nVal < res.speedRpm * 0.28) continue;
          const tVal = (res.powerOutKw * 1000) / ((2 * Math.PI * nVal) / 60);
          if (tVal > maxT * 1.05) continue;
          const x = toX(nVal);
          const y = toY(tVal);
          if (!startedP) {
            ctx.moveTo(x, y);
            startedP = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        ctx.restore();

        // Authentic Kloss 3Φ Induction Motor Torque–Speed Characteristic (0 → n_s)
        ctx.save();
        ctx.strokeStyle = '#5cf2b9';
        ctx.lineWidth = 2.3;
        ctx.shadowColor = 'rgba(92, 242, 185, 0.65)';
        ctx.shadowBlur = 7;
        ctx.beginPath();
        for (let i = 0; i <= 180; i++) {
          const fracOfSync = i / 180;
          const nVal = fracOfSync * syncSpeedRpm;
          const tVal = res.torqueNomNm * evalInductionTorqueMul(fracOfSync, ratedSlip, 2.55);
          const x = toX(nVal);
          const y = toY(tVal);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();

        // Steady-state Rated Operating Point (n_nom, T_nom) and Design Point (n_nom, T_d)
        const opX = toX(res.speedRpm);
        const opYNom = toY(res.torqueNomNm);
        const opYDes = toY(res.torqueDesignNm);

        ctx.strokeStyle = 'rgba(233,228,211,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(opX, padT);
        ctx.lineTo(opX, padT + ph);
        ctx.stroke();

        ctx.fillStyle = '#5cf2b9';
        ctx.beginPath();
        ctx.arc(opX, opYNom, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = res.overallStatus === 'FAULT' ? '#ef4444' : '#fbbf24';
        ctx.beginPath();
        ctx.arc(opX, opYDes, 4.5, 0, Math.PI * 2);
        ctx.fill();

        // Persistent phosphor trajectory trail from most recent DOL inject
        if (trailRef.current.length > 1) {
          ctx.save();
          ctx.strokeStyle = dolTransient?.active
            ? 'rgba(251, 191, 36, 0.92)'
            : 'rgba(251, 191, 36, 0.35)';
          ctx.lineWidth = dolTransient?.active ? 2.1 : 1.3;
          ctx.shadowColor = '#f59e0b';
          ctx.shadowBlur = dolTransient?.active ? 8 : 0;
          ctx.beginPath();
          trailRef.current.forEach((pt, idx) => {
            const tx = toX(pt.speedRpm);
            const ty = toY(pt.torqueNm);
            if (idx === 0) ctx.moveTo(tx, ty);
            else ctx.lineTo(tx, ty);
          });
          ctx.stroke();
          ctx.restore();
        }

        // Live racing DOL start surge operating point
        if (dolTransient?.active) {
          const dolN = res.speedRpm * dolTransient.speedFactor;
          const dolT = res.torqueNomNm * dolTransient.torqueMultiplier;
          const dx = toX(dolN);
          const dy = toY(dolT);
          const overLimit = dolT > res.maxAllowableTorqueNm;
          ctx.save();
          ctx.strokeStyle = overLimit ? 'rgba(248,113,113,0.85)' : 'rgba(245,158,11,0.75)';
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(dx, padT + ph);
          ctx.lineTo(dx, dy);
          ctx.stroke();
          ctx.fillStyle = overLimit ? '#fee2e2' : '#fef3c7';
          ctx.shadowColor = overLimit ? '#ef4444' : '#f59e0b';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(dx, dy, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.fillStyle = overLimit ? '#fca5a5' : '#fcd34d';
          ctx.textAlign = dx > padL + pw - 135 ? 'right' : 'left';
          ctx.fillText(
            `DOL ${dolTransient.torqueMultiplier.toFixed(2)}× · ${dolT.toFixed(0)} N·m${overLimit ? ' !' : ''}`,
            dx + (dx > padL + pw - 135 ? -9 : 9),
            Math.max(padT + 14, dy - 6)
          );
        }

        // Axes ticks
        ctx.fillStyle = '#82bda6';
        ctx.textAlign = 'center';
        for (let i = 0; i <= 5; i++) {
          const nVal = nMin + (i / 5) * (nMax - nMin);
          ctx.fillText(`${nVal.toFixed(0)}`, padL + (i / 5) * pw, h - 15);
        }
        ctx.fillText('Shaft Speed N (rpm)  [0 = Locked Rotor → n_s = Sync]', padL + pw / 2, h - 3);
        ctx.textAlign = 'right';
        for (let j = 0; j <= 4; j++) {
          const tVal = (j / 4) * maxT;
          ctx.fillText(`${tVal.toFixed(0)}`, padL - 7, padT + ph - (j / 4) * ph + 3);
        }

        // Channel legend
        ctx.textAlign = 'left';
        ctx.fillStyle = '#5cf2b9';
        ctx.fillText(`CH1 Motor T(n) (${res.torqueNomNm.toFixed(0)} N·m)`, padL + 6, 17);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText(`T_d=${res.torqueDesignNm.toFixed(0)}`, padL + (pw < 450 ? 155 : 196), 17);
        ctx.fillStyle = '#60a5fa';
        ctx.fillText(`P=const`, padL + (pw < 450 ? 225 : 292), 17);

        if (hoverX !== null && hoverX >= padL && hoverX <= padL + pw) {
          const frac = (hoverX - padL) / pw;
          const probeN = nMin + frac * (nMax - nMin);
          const slipPct = Math.max(0, ((syncSpeedRpm - probeN) / Math.max(1, syncSpeedRpm)) * 100);
          const probeTMot =
            probeN <= syncSpeedRpm
              ? res.torqueNomNm * evalInductionTorqueMul(probeN / Math.max(1, syncSpeedRpm), ratedSlip, 2.55)
              : 0;
          ctx.strokeStyle = 'rgba(243,220,151,0.55)';
          ctx.beginPath();
          ctx.moveTo(hoverX, padT);
          ctx.lineTo(hoverX, padT + ph);
          ctx.stroke();
          const label = `N=${probeN.toFixed(0)} rpm · s=${slipPct.toFixed(1)}% · T=${probeTMot.toFixed(0)} N·m`;
          const bw = 224;
          const bx = Math.min(padL + pw - bw - 4, Math.max(padL + 4, hoverX + 8));
          ctx.fillStyle = 'rgba(6, 19, 15, 0.94)';
          ctx.fillRect(bx, padT + 8, bw, 20);
          ctx.strokeStyle = '#d4a64a';
          ctx.strokeRect(bx, padT + 8, bw, 20);
          ctx.fillStyle = '#f3dc97';
          ctx.fillText(label, bx + 6, padT + 22);
        }
      } else if (mode === 'stress-sweep') {
        const ks = Math.max(1, motor.serviceFactor);
        const dolMultTd = dolTransient?.active
          ? (res.torqueNomNm * dolTransient.torqueMultiplier) / Math.max(1e-3, res.torqueDesignNm)
          : null;
        const allowMultTd = res.maxAllowableTorqueNm / Math.max(1e-3, res.torqueDesignNm);
        const maxMult = Math.max(2.0, dolMultTd ? Math.ceil((dolMultTd * 1.15) * 2) / 2 : 2.5);
        const peakAtMax = Math.max(res.peakUtilizationPct * 1.35, dolMultTd ? res.peakUtilizationPct * dolMultTd * 1.12 : 0);
        const maxPct = Math.max(150, Math.ceil(peakAtMax / 50) * 50);

        const series = [
          { name: 'Shaft τ', pct: res.shaftStress.utilizationPct, color: '#5cf2b9' },
          { name: 'Key τ', pct: res.keyShearStress.utilizationPct, color: '#60a5fa' },
          { name: 'Key σc', pct: res.keyCrushStress.utilizationPct, color: '#c4b5fd' },
          { name: 'Hub/Flg', pct: Math.max(res.hubStress.utilizationPct, res.flangeStress.utilizationPct), color: '#fbbf24' },
          { name: 'Bolts τ', pct: res.boltShearStress.utilizationPct, color: '#fb7185' },
        ];

        const toX = (m: number) => padL + Math.max(0, Math.min(1, m / maxMult)) * pw;
        const toY = (pct: number) => padT + ph - Math.max(0, Math.min(1, pct / maxPct)) * ph;

        // 100% Allowable Design Limit band
        const y100 = toY(100);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.13)';
        ctx.fillRect(padL, padT, pw, Math.max(0, y100 - padT));
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(padL, y100);
        ctx.lineTo(padL + pw, y100);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#fca5a5';
        ctx.textAlign = 'left';
        ctx.fillText('100% Allowable Design Limit (target SF)', padL + 6, Math.max(padT + 12, y100 - 4));

        // 1.0x Td Design Torque vertical marker
        const x1 = toX(1.0);
        ctx.strokeStyle = 'rgba(233,228,211,0.4)';
        ctx.beginPath();
        ctx.moveTo(x1, padT);
        ctx.lineTo(x1, padT + ph);
        ctx.stroke();
        ctx.fillStyle = '#e9e4d3';
        ctx.textAlign = 'center';
        ctx.fillText('1.0× Td', x1, padT + 12);

        // Exact allowable crossover marker where peak component hits 100%
        if (allowMultTd <= maxMult && allowMultTd >= 0.05) {
          const xAllow = toX(allowMultTd);
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(248, 113, 113, 0.72)';
          ctx.beginPath();
          ctx.moveTo(xAllow, padT);
          ctx.lineTo(xAllow, padT + ph);
          ctx.stroke();
          ctx.restore();
          ctx.fillStyle = '#fca5a5';
          ctx.textAlign = xAllow > padL + pw - 90 ? 'right' : 'left';
          ctx.fillText(
            `Max ${allowMultTd.toFixed(2)}×Td`,
            xAllow + (xAllow > padL + pw - 90 ? -4 : 4),
            padT + ph - 6
          );
        }

        // Stress utilization curves
        const legendStep = Math.min(108, pw / series.length);
        series.forEach((s, idx) => {
          ctx.strokeStyle = s.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(toX(0), toY(0));
          ctx.lineTo(toX(maxMult), toY(s.pct * maxMult));
          ctx.stroke();

          const livePct = dolMultTd !== null ? s.pct * dolMultTd : s.pct;
          ctx.fillStyle = s.color;
          ctx.textAlign = 'left';
          ctx.fillText(
            pw < 460 ? `${s.name.split(' ')[0]} ${livePct.toFixed(0)}%` : `${s.name}: ${livePct.toFixed(0)}%`,
            padL + 4 + idx * legendStep,
            17
          );
        });

        // Live DOL Surge vertical cursor + glowing component intersection dots
        if (dolMultTd !== null) {
          const xDol = toX(dolMultTd);
          const peakDolUtil = res.peakUtilizationPct * dolMultTd;
          const isOver = peakDolUtil > 100;
          ctx.save();
          ctx.strokeStyle = isOver ? '#ef4444' : '#fbbf24';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(xDol, padT);
          ctx.lineTo(xDol, padT + ph);
          ctx.stroke();
          ctx.restore();

          series.forEach((s) => {
            const dotPct = s.pct * dolMultTd;
            const dy = toY(dotPct);
            ctx.save();
            ctx.fillStyle = s.color;
            ctx.shadowColor = dotPct > 100 ? '#ef4444' : s.color;
            ctx.shadowBlur = dotPct > 100 ? 12 : 6;
            ctx.beginPath();
            ctx.arc(xDol, dy, dotPct > 100 ? 5.2 : 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          });

          ctx.fillStyle = isOver ? '#fca5a5' : '#fde68a';
          ctx.textAlign = xDol > padL + pw - 140 ? 'right' : 'left';
          ctx.fillText(
            `⚡ DOL ${dolMultTd.toFixed(2)}×Td (${(dolMultTd * ks).toFixed(2)}×Tn) · Peak ${peakDolUtil.toFixed(0)}%`,
            xDol + (xDol > padL + pw - 140 ? -6 : 6),
            padT + 25
          );
        }

        ctx.fillStyle = '#82bda6';
        ctx.textAlign = 'center';
        for (let i = 0; i <= 5; i++) {
          const mult = (i / 5) * maxMult;
          ctx.fillText(`${mult.toFixed(1)}×`, padL + (i / 5) * pw, h - 15);
        }
        ctx.fillText('Torque Load Multiplier (× Design Torque Td)', padL + pw / 2, h - 3);
        ctx.textAlign = 'right';
        for (let j = 0; j <= 4; j++) {
          const val = (j / 4) * maxPct;
          ctx.fillText(`${val.toFixed(0)}%`, padL - 6, padT + ph - (j / 4) * ph + 3);
        }

        // Hover load multiplier probe
        if (hoverX !== null && hoverX >= padL && hoverX <= padL + pw) {
          const mProbe = ((hoverX - padL) / pw) * maxMult;
          const peakProbe = res.peakUtilizationPct * mProbe;
          ctx.strokeStyle = 'rgba(243,220,151,0.55)';
          ctx.beginPath();
          ctx.moveTo(hoverX, padT);
          ctx.lineTo(hoverX, padT + ph);
          ctx.stroke();
          const bw = 205;
          const bx = Math.min(padL + pw - bw - 4, Math.max(padL + 4, hoverX + 8));
          ctx.fillStyle = 'rgba(6, 19, 15, 0.94)';
          ctx.fillRect(bx, padT + 14, bw, 20);
          ctx.strokeStyle = '#d4a64a';
          ctx.strokeRect(bx, padT + 14, bw, 20);
          ctx.fillStyle = '#f3dc97';
          ctx.textAlign = 'left';
          ctx.fillText(
            `${mProbe.toFixed(2)}×Td (${(mProbe * res.torqueDesignNm).toFixed(0)} N·m) · Peak ${peakProbe.toFixed(0)}%`,
            bx + 6,
            padT + 28
          );
        }
      } else if (mode === 'torsional-fft') {
        const { fnHz, fMaxHz, dampingRatio, harmonics, closest, ktNmPerRad } = spectrum;
        const maxDb = 24;
        const minDb = -18;
        const toX = (f: number) => padL + Math.max(0, Math.min(1, f / fMaxHz)) * pw;
        const toYDb = (db: number) =>
          padT + ph - Math.max(0, Math.min(1, (db - minDb) / (maxDb - minDb))) * ph;
        const magLin = (f: number) => {
          const r = f / Math.max(1e-3, fnHz);
          return 1 / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(2 * dampingRatio * r, 2));
        };
        const magDb = (f: number) => 20 * Math.log10(Math.max(1e-3, magLin(f)));

        // Shaded resonance exclusion bands around fn (±20% warn amber, ±10% critical red)
        const xWarnL = toX(fnHz * 0.8);
        const xWarnR = toX(fnHz * 1.2);
        const xFaultL = toX(fnHz * 0.9);
        const xFaultR = toX(fnHz * 1.1);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.10)';
        ctx.fillRect(xWarnL, padT, Math.max(0, xWarnR - xWarnL), ph);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.17)';
        ctx.fillRect(xFaultL, padT, Math.max(0, xFaultR - xFaultL), ph);

        // 0 dB unity reference line
        const y0 = toYDb(0);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(92, 242, 185, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y0);
        ctx.lineTo(padL + pw, y0);
        ctx.stroke();
        ctx.restore();

        // Natural frequency fn vertical marker
        const xFn = toX(fnHz);
        ctx.save();
        ctx.setLineDash([6, 3]);
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(xFn, padT);
        ctx.lineTo(xFn, padT + ph);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#fca5a5';
        ctx.textAlign = xFn > padL + pw - 96 ? 'right' : 'left';
        ctx.fillText(
          `fn=${fnHz.toFixed(1)} Hz (±10%/20%)`,
          xFn + (xFn > padL + pw - 96 ? -5 : 5),
          padT + 12
        );

        // Continuous 1-DOF damped torsional frequency response curve M(f) in dB
        ctx.save();
        ctx.strokeStyle = '#5cf2b9';
        ctx.lineWidth = 2;
        ctx.shadowColor = 'rgba(92, 242, 185, 0.55)';
        ctx.shadowBlur = 7;
        ctx.beginPath();
        for (let i = 0; i <= 180; i++) {
          const f = (i / 180) * fMaxHz;
          const x = toX(f);
          const y = toYDb(magDb(f));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();

        // Transient DOL broadband torsional impulse floor during initial closure
        if (dolTransient?.active) {
          const impulseGain = Math.exp(-3.2 * dolTransient.progress) * 9;
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.42)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          for (let i = 0; i <= 90; i++) {
            const f = (i / 90) * fMaxHz;
            const ripple = Math.sin(i * 1.9 + dolTransient.progress * 28) * 1.4;
            const y = toYDb(minDb + 3 + impulseGain * Math.exp(-f / (fMaxHz * 0.65)) + ripple);
            if (i === 0) ctx.moveTo(toX(f), y);
            else ctx.lineTo(toX(f), y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Steady-state harmonic stems (faded when live DOL speed sweep runs)
        const steadyAlpha = dolTransient?.active ? 0.3 : 1;
        let lastLabelX = -100;
        let labelTier = 0;
        for (const h of harmonics) {
          if (h.freqHz > fMaxHz) continue;
          const x = toX(h.freqHz);
          const hDb = 20 * Math.log10(Math.max(0.125, h.responseAmp));
          const yTop = toYDb(hDb);
          const stemColor =
            h.status === 'FAULT' ? '#f87171' : h.status === 'WARN' ? '#fbbf24' : '#e9e4d3';

          ctx.save();
          ctx.globalAlpha = steadyAlpha;
          ctx.strokeStyle = stemColor;
          ctx.lineWidth = h.status === 'SAFE' ? 2.2 : 3.0;
          ctx.beginPath();
          ctx.moveTo(x, padT + ph);
          ctx.lineTo(x, yTop);
          ctx.stroke();

          ctx.fillStyle = stemColor;
          ctx.beginPath();
          ctx.arc(x, yTop, h.status === 'SAFE' ? 3.5 : 4.5, 0, Math.PI * 2);
          ctx.fill();

          if (x - lastLabelX < 46) labelTier = (labelTier + 1) % 3;
          else labelTier = 0;
          lastLabelX = x;
          const ly = Math.max(padT + 22, yTop - 7 - labelTier * 11);
          ctx.textAlign = x > padL + pw - 36 ? 'right' : x < padL + 26 ? 'left' : 'center';
          ctx.fillText(h.shortLabel, x, ly);
          ctx.restore();
        }

        // Live DOL sweeping shaft-order harmonics accelerating 0 -> f_r
        if (dolTransient?.active) {
          const frLive = (res.speedRpm * dolTransient.speedFactor) / 60;
          const nBolts = Math.max(2, Math.round(geometry.n));
          const liveOrders = [
            { tag: '1×', f: frLive, amp: 1.0 },
            { tag: '2×', f: 2 * frLive, amp: 0.65 },
            { tag: '3×', f: 3 * frLive, amp: 0.35 },
            { tag: `${nBolts}×`, f: nBolts * frLive, amp: 0.45 },
          ];
          const surgeBoost = 1 + Math.exp(-3.0 * dolTransient.progress) * 0.85;
          for (const ord of liveOrders) {
            if (ord.f <= 0.2 || ord.f > fMaxHz) continue;
            const sep = (Math.abs(ord.f - fnHz) / Math.max(1e-3, fnHz)) * 100;
            const col = sep <= 10 ? '#f87171' : sep <= 20 ? '#fbbf24' : '#fde047';
            const resp = ord.amp * surgeBoost * magLin(ord.f);
            const hDb = 20 * Math.log10(Math.max(0.125, resp));
            const lx = toX(ord.f);
            const ly = toYDb(hDb);
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.6;
            ctx.shadowColor = col;
            ctx.shadowBlur = sep <= 20 ? 12 : 6;
            ctx.beginPath();
            ctx.moveTo(lx, padT + ph);
            ctx.lineTo(lx, ly);
            ctx.stroke();
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.textAlign = 'center';
            ctx.fillText(`${ord.tag}·${ord.f.toFixed(0)}`, lx, Math.max(padT + 14, ly - 7));
            ctx.restore();
          }
        }

        // Axes ticks & legends
        ctx.fillStyle = '#82bda6';
        ctx.textAlign = 'center';
        for (let i = 0; i <= 5; i++) {
          const fTick = (i / 5) * fMaxHz;
          ctx.fillText(`${fTick.toFixed(0)}`, padL + (i / 5) * pw, h - 15);
        }
        ctx.fillText(
          'Torsional Frequency f (Hz) · Curve = 1-DOF M(f) dB · Stems = Harmonic Response',
          padL + pw / 2,
          h - 3
        );

        ctx.textAlign = 'right';
        for (const dbTick of [-18, -12, -6, 0, 6, 12, 18, 24]) {
          ctx.fillText(`${dbTick > 0 ? '+' : ''}${dbTick}dB`, padL - 6, toYDb(dbTick) + 3);
        }

        // Top status summary strip
        const statusCol =
          closest.status === 'FAULT' ? '#fca5a5' : closest.status === 'WARN' ? '#fcd34d' : '#6ee7b7';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#5cf2b9';
        ctx.fillText(
          pw < 500
            ? `fn=${fnHz.toFixed(1)}Hz · kt=${(ktNmPerRad / 1000).toFixed(1)}k`
            : `fn=${fnHz.toFixed(1)} Hz · kt=${(ktNmPerRad / 1000).toFixed(1)} kN·m/rad · ζ=${dampingRatio.toFixed(2)}`,
          padL + 6,
          17
        );
        ctx.textAlign = 'right';
        ctx.fillStyle = dolTransient?.active ? '#fcd34d' : statusCol;
        ctx.fillText(
          dolTransient?.active
            ? `⚡ DOL RAMP · fr=${((res.speedRpm * dolTransient.speedFactor) / 60).toFixed(1)} Hz`
            : pw < 500
              ? `${closest.shortLabel} (${closest.sepPct.toFixed(0)}% ${closest.status})`
              : `Closest: ${closest.shortLabel} @ ${closest.freqHz.toFixed(1)} Hz · Margin ${closest.sepPct.toFixed(1)}% [${closest.status}]`,
          padL + pw,
          17
        );

        // Hover frequency probe
        if (hoverX !== null && hoverX >= padL && hoverX <= padL + pw) {
          const probeF = ((hoverX - padL) / pw) * fMaxHz;
          const ratio = probeF / Math.max(1e-3, fnHz);
          const dbVal = magDb(probeF);
          ctx.strokeStyle = 'rgba(243,220,151,0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hoverX, padT);
          ctx.lineTo(hoverX, padT + ph);
          ctx.stroke();

          let nearH = harmonics[0];
          for (const item of harmonics) {
            if (Math.abs(item.freqHz - probeF) < Math.abs(nearH.freqHz - probeF)) nearH = item;
          }
          const nearTag =
            Math.abs(nearH.freqHz - probeF) <= fMaxHz * 0.04 ? ` · ${nearH.shortLabel}` : '';
          const probeTxt = `f=${probeF.toFixed(1)} Hz · r=${ratio.toFixed(2)} · M=${dbVal >= 0 ? '+' : ''}${dbVal.toFixed(1)} dB${nearTag}`;
          const bw = Math.min(242, pw - 12);
          const bx = Math.min(padL + pw - bw - 4, Math.max(padL + 4, hoverX + 8));
          ctx.fillStyle = 'rgba(6, 19, 15, 0.94)';
          ctx.fillRect(bx, padT + 18, bw, 20);
          ctx.strokeStyle = '#d4a64a';
          ctx.strokeRect(bx, padT + 18, bw, 20);
          ctx.fillStyle = '#f3dc97';
          ctx.textAlign = 'left';
          ctx.fillText(probeTxt, bx + 6, padT + 31);
        }
      } else {
        // CH3: Technically accurate 3Φ Wye-equivalent Phase Voltage & Current Waveforms
        const livePf = dolTransient?.active
          ? Math.max(0.15, Math.min(1, dolTransient.pfLive))
          : Math.max(0.1, Math.min(1, motor.powerFactor));
        const phiLag = Math.acos(livePf);
        const vPhPeak = (motor.voltageV * Math.SQRT2) / Math.sqrt(3);
        const iPeakRated = ratedCurrentA * Math.SQRT2;
        const iScaleMax = dolTransient?.active ? iPeakRated * 6.5 : iPeakRated * 1.45;
        const vScaleMax = vPhPeak * 1.3;
        const liveIRms = dolTransient?.active
          ? ratedCurrentA * dolTransient.currentMultiplier
          : ratedCurrentA;
        const iPhPeakLive = liveIRms * Math.SQRT2;

        // Asymmetrical DC offset present in real DOL inrush (decays over initial closure)
        const dcDecay = dolTransient?.active
          ? Math.exp(-3.4 * dolTransient.progress) * 0.42
          : 0;

        const midY = padT + ph / 2;
        const halfPh = ph * 0.46;
        const cycles = 2.0;

        ctx.strokeStyle = 'rgba(233, 228, 211, 0.32)';
        ctx.beginPath();
        ctx.moveTo(padL, midY);
        ctx.lineTo(padL + pw, midY);
        ctx.stroke();

        const phaseColors = ['#5cf2b9', '#fbbf24', '#f87171'];
        const phaseLabels = ['L1 V/I', 'L2 V/I', 'L3 V/I'];

        for (let p = 0; p < 3; p++) {
          const shift = (p * 2 * Math.PI) / 3;
          // Phase Voltage (solid)
          ctx.save();
          ctx.strokeStyle = phaseColors[p];
          ctx.lineWidth = 2;
          ctx.shadowColor = phaseColors[p];
          ctx.shadowBlur = 4;
          ctx.beginPath();
          for (let i = 0; i <= 160; i++) {
            const frac = i / 160;
            const x = padL + frac * pw;
            const ang = frac * cycles * 2 * Math.PI - shift - phaseRef.current;
            const y = midY - ((Math.sin(ang) * vPhPeak) / Math.max(1, vScaleMax)) * halfPh;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();

          // Phase Current (dashed, lagging V by true φ(t) + decaying DC offset during DOL start)
          const dcOffsetNorm = dcDecay * Math.sin(shift + phiLag) * Math.min(1, iPhPeakLive / iScaleMax);
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = phaseColors[p];
          ctx.globalAlpha = dolTransient?.active ? 0.92 : 0.78;
          ctx.lineWidth = dolTransient?.active ? 1.8 : 1.5;
          ctx.beginPath();
          for (let i = 0; i <= 160; i++) {
            const frac = i / 160;
            const x = padL + frac * pw;
            const ang = frac * cycles * 2 * Math.PI - shift - phiLag - phaseRef.current;
            const envDecay = dolTransient?.active ? Math.exp(-frac * 0.45 * (1 - dolTransient.progress)) : 1;
            const iNorm = Math.max(
              -1.02,
              Math.min(1.02, (Math.sin(ang) * (iPhPeakLive / Math.max(0.01, iScaleMax))) + dcOffsetNorm * envDecay)
            );
            const y = midY - iNorm * halfPh;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = phaseColors[p];
          ctx.textAlign = 'left';
          const phaseGap = pw < 440 ? 48 : 74;
          ctx.fillText(pw < 440 ? phaseLabels[p].split(' ')[0] : phaseLabels[p], padL + 6 + p * phaseGap, 17);
        }

        // Left Y-axis: Phase Peak Voltage (V_pk)
        ctx.fillStyle = '#82bda6';
        ctx.textAlign = 'right';
        ctx.fillText(`+${vScaleMax.toFixed(0)}V`, padL - 5, padT + 9);
        ctx.fillText('0V', padL - 5, midY + 3);
        ctx.fillText(`−${vScaleMax.toFixed(0)}V`, padL - 5, padT + ph - 2);

        // Right Y-axis: Phase Peak Current (A_pk)
        ctx.fillStyle = dolTransient?.active ? '#fcd34d' : '#a7d6c3';
        ctx.textAlign = 'left';
        ctx.fillText(`+${iScaleMax.toFixed(0)}A`, padL + pw + 5, padT + 9);
        ctx.fillText('0A', padL + pw + 5, midY + 3);
        ctx.fillText(`−${iScaleMax.toFixed(0)}A`, padL + pw + 5, padT + ph - 2);

        ctx.fillStyle = dolTransient?.active ? '#fcd34d' : '#d9d4c2';
        ctx.textAlign = 'right';
        ctx.fillText(
          dolTransient?.active
            ? `⚡ DOL ${dolTransient.currentMultiplier.toFixed(1)}× (${liveIRms.toFixed(0)} A) · cosφ=${livePf.toFixed(2)} (${((phiLag * 180) / Math.PI).toFixed(0)}°)`
            : pw < 540
              ? `${motor.frequencyHz}Hz · cosφ=${livePf.toFixed(2)} · ${ratedCurrentA.toFixed(1)}A`
              : `f=${motor.frequencyHz}Hz · cosφ=${livePf.toFixed(2)} (lag ${((phiLag * 180) / Math.PI).toFixed(1)}°) · V_L=${motor.voltageV}V · I_L=${ratedCurrentA.toFixed(1)}A`,
          padL + pw,
          17
        );

        const periodMs = (1000 / Math.max(1, motor.frequencyHz)) * cycles;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#82bda6';
        for (let i = 0; i <= 4; i++) {
          ctx.fillText(`${((i / 4) * periodMs).toFixed(1)} ms`, padL + (i / 4) * pw, h - 15);
        }
        ctx.fillText(
          dolTransient?.active
            ? 'Time Base · Asymmetrical DOL Inrush (DC Offset + Inductive Lag)'
            : 'Time Base (Solid = Wye Phase V_pk, Dashed = Lagging Phase I_pk)',
          padL + pw / 2,
          h - 3
        );
      }

      if (mode === 'ac-waveforms' && powered && running) {
        // Visually readable frame-rate-independent phase progression scaled gently by DOL surge
        const radPerSec = dolTransient?.active ? 4.2 : 2.1;
        phaseRef.current += dt * radPerSec;
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [mode, motor, geometry, res, spectrum, powered, running, hoverX, dolTransient, ratedCurrentA, ratedSlip, syncSpeedRpm]);

  const tabs: { id: ScopeMode; label: string }[] = [
    { id: 'torque-speed', label: 'CH1 · Torque–Speed' },
    { id: 'stress-sweep', label: 'CH2 · Stress Sweep' },
    { id: 'ac-waveforms', label: 'CH3 · 3Φ AC Waves' },
    { id: 'torsional-fft', label: 'CH4 · Harmonic FFT' },
  ];

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                sfx.playTabSelect();
                setMode(t.id);
              }}
              className={`px-3 py-1.5 text-[11px] font-mono rounded-[2px] whitespace-nowrap transition-colors cursor-pointer border ${
                mode === t.id
                  ? 'bg-[#d4a64a]/20 text-[#f3dc97] border-[#d4a64a] shadow-[inset_0_0_12px_rgba(212,166,74,0.18)] font-bold'
                  : 'bg-[#14181b] text-[#9fa59b] hover:text-[#e9e4d3] border-[#3a4146]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <span className="font-mono text-[10.5px] text-[#a1a49a]">
          {mode === 'torque-speed'
            ? 'Kloss 3Φ curve (0 → n_s) · Hover CRT to probe (N, s%, T)'
            : mode === 'stress-sweep'
              ? 'Peak component crosses 100% at max allowable torque'
              : mode === 'torsional-fft'
                ? 'Hover spectrum to probe frequency & resonance ratio f/fn'
                : running
                  ? `Live ${motor.frequencyHz} Hz sweep (${motor.poles}-pole motor)`
                  : `Hold · ${motor.frequencyHz} Hz (Drive stopped)`}
        </span>
      </div>

      <div className="crt-bezel w-full rounded-[6px] p-1.5">
        <div className="flex items-center justify-between px-2 pb-1 text-[9px] font-mono tracking-widest text-[#7f8c86] select-none">
          <span>MODEL SC-400 · P31 PHOSPHOR CRT</span>
          <span
            className={
              !powered
                ? 'text-slate-600'
                : dolTransient?.active
                  ? 'text-amber-300'
                  : 'text-emerald-400/90'
            }
          >
            {!powered
              ? '○ STANDBY'
              : dolTransient?.active
                ? '⚡ DOL SURGE'
                : running
                  ? '● TRIG LOCK'
                  : '▲ HOLD'}
          </span>
        </div>
        <div
          key={powered ? 'crt-on' : 'crt-off'}
          className={`crt-screen-overlay w-full h-[268px] rounded-[6px] bg-[#040d0a] border border-[#233830] ${
            powered ? 'crt-screen-active' : ''
          }`}
        >
          {powered && <div className="crt-refresh-bar" aria-hidden="true" />}
          <canvas
            ref={canvasRef}
            className="w-full h-full block cursor-crosshair rounded-[5px]"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setHoverX(e.clientX - rect.left);
            }}
            onMouseLeave={() => setHoverX(null)}
          />
        </div>
      </div>
    </div>
  );
}
