import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FastForward,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Wrench,
} from 'lucide-react';
import {
  BOLT_MATERIALS,
  ISO_BOLT_SPECS,
  type CouplingGeometry,
  type MaterialSelection,
} from '../engineering/data';
import {
  computeBoltClampingAndSlip,
  formatBoltClockLabel,
  generateStarOrder,
} from '../engineering/reverseEng';
import { sfx } from '../utils/sfxEngine';

const STORAGE_KEY = 'rfc_analyzer_torque_v2';

type NutFactorId = 'dry' | 'oiled' | 'moly';

interface NutFactorOption {
  id: NutFactorId;
  label: string;
  desc: string;
  k: number;
}

const NUT_FACTORS: NutFactorOption[] = [
  { id: 'dry', label: 'Dry Steel', desc: 'Unlubricated as-received', k: 0.2 },
  { id: 'oiled', label: 'Lightly Oiled', desc: 'Machine oil on threads', k: 0.15 },
  { id: 'moly', label: 'Anti-Seize / Moly', desc: 'MoS₂ paste lubricated', k: 0.12 },
];

interface BoltNode {
  index: number;
  clock: string;
  angleDeg: number;
}

interface PassConfig {
  id: number;
  label: string;
  shortLabel: string;
  fraction: number;
  pattern: 'star' | 'circular';
  order: number[];
  purpose: string;
}

type ValidationState = 'pass' | 'warn' | 'under' | 'over';

interface RecordedStep {
  boltIndex: number;
  measuredNm: number;
  targetNm: number;
  deviationPct: number;
  status: ValidationState;
  outOfOrder: boolean;
}

interface PersistedTorqueState {
  specKey: string;
  nutFactorId: NutFactorId;
  activePass: number;
  seqErrors: number;
  records: Record<number, RecordedStep[]>;
}

function defaultState(specKey: string, nutFactorId: NutFactorId = 'dry'): PersistedTorqueState {
  return {
    specKey,
    nutFactorId,
    activePass: 0,
    seqErrors: 0,
    records: { 0: [], 1: [], 2: [], 3: [] },
  };
}

function loadPersistedState(specKey: string): PersistedTorqueState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState(specKey);
    const parsed = JSON.parse(raw) as Partial<PersistedTorqueState>;
    const nutFactorId: NutFactorId =
      parsed.nutFactorId === 'oiled' || parsed.nutFactorId === 'moly' ? parsed.nutFactorId : 'dry';
    if (parsed.specKey !== specKey) {
      return defaultState(specKey, nutFactorId);
    }
    return {
      specKey,
      nutFactorId,
      activePass:
        typeof parsed.activePass === 'number' && parsed.activePass >= 0 && parsed.activePass <= 3
          ? parsed.activePass
          : 0,
      seqErrors: typeof parsed.seqErrors === 'number' && parsed.seqErrors >= 0 ? parsed.seqErrors : 0,
      records: {
        0: Array.isArray(parsed.records?.[0]) ? parsed.records[0] : [],
        1: Array.isArray(parsed.records?.[1]) ? parsed.records[1] : [],
        2: Array.isArray(parsed.records?.[2]) ? parsed.records[2] : [],
        3: Array.isArray(parsed.records?.[3]) ? parsed.records[3] : [],
      },
    };
  } catch {
    return defaultState(specKey);
  }
}

function evaluateTorque(
  measuredNm: number,
  targetNm: number
): { deviationPct: number; status: ValidationState } {
  const safeTarget = Math.max(0.01, targetNm);
  const deviationPct = ((measuredNm - safeTarget) / safeTarget) * 100;
  const absDev = Math.abs(deviationPct);
  if (absDev <= 5) return { deviationPct, status: 'pass' };
  if (absDev <= 10) return { deviationPct, status: 'warn' };
  return { deviationPct, status: deviationPct < 0 ? 'under' : 'over' };
}

function hexPoints(cx: number, cy: number, radius: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = ((i * 60 - 30) * Math.PI) / 180;
    pts.push(`${(cx + radius * Math.cos(a)).toFixed(2)},${(cy + radius * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function boltCoords(angleDeg: number, radius: number, cx = 200, cy = 200) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
}

function formatNm(value: number): string {
  return value >= 100 ? value.toFixed(1) : value.toFixed(2);
}

export function TorqueSequencePanel({
  geometry,
  materials,
  torqueDesignNm,
  frictionMu = 0.15,
  powered,
}: {
  geometry: CouplingGeometry;
  materials: MaterialSelection;
  torqueDesignNm: number;
  frictionMu?: number;
  powered: boolean;
}) {
  const nBolts = Math.max(3, Math.min(12, Math.round(geometry.n)));
  const boltSpec = ISO_BOLT_SPECS[geometry.db] ?? ISO_BOLT_SPECS[12];
  const boltMat = BOLT_MATERIALS.find((b) => b.id === materials.boltId) ?? BOLT_MATERIALS[2];

  const bolts: BoltNode[] = useMemo(
    () =>
      Array.from({ length: nBolts }, (_, idx) => ({
        index: idx,
        clock: formatBoltClockLabel(idx, nBolts),
        angleDeg: (idx * 360) / nBolts,
      })),
    [nBolts]
  );

  const passes: PassConfig[] = useMemo(() => {
    const starOrder = generateStarOrder(nBolts);
    const clockwiseOrder = Array.from({ length: nBolts }, (_, i) => i);
    return [
      {
        id: 0,
        label: 'Pass 1 · 30% Snug',
        shortLabel: 'P1 · 30%',
        fraction: 0.3,
        pattern: 'star',
        order: starOrder,
        purpose: 'Seat mating faces flat and pull pilot spigot concentric without cocking.',
      },
      {
        id: 1,
        label: 'Pass 2 · 70% Intermediate',
        shortLabel: 'P2 · 70%',
        fraction: 0.7,
        pattern: 'star',
        order: starOrder,
        purpose: 'Build symmetric clamping preload across opposing axes before full stretch.',
      },
      {
        id: 2,
        label: 'Pass 3 · 100% Final Torque',
        shortLabel: 'P3 · 100%',
        fraction: 1.0,
        pattern: 'star',
        order: starOrder,
        purpose: 'Achieve target bolt tension (70% proof load) evenly around the flange circle.',
      },
      {
        id: 3,
        label: 'Pass 4 · 100% Verify',
        shortLabel: 'P4 · Verify',
        fraction: 1.0,
        pattern: 'circular',
        order: clockwiseOrder,
        purpose: 'Clockwise check sweep to catch elastic relaxation in previously tightened bolts.',
      },
    ];
  }, [nBolts]);

  const baseSpecKey = `${nBolts}|${geometry.db}|${boltMat.id}`;
  const [state, setState] = useState<PersistedTorqueState>(() => loadPersistedState(baseSpecKey));
  const [specChangedNotice, setSpecChangedNotice] = useState<string | null>(null);
  const [wrenchInput, setWrenchInput] = useState<string>('');
  const [errorFlashBolt, setErrorFlashBolt] = useState<number | null>(null);
  const [distortionMsg, setDistortionMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  const nutFactor = NUT_FACTORS.find((f) => f.id === state.nutFactorId) ?? NUT_FACTORS[0];

  const calc = useMemo(
    () =>
      computeBoltClampingAndSlip(
        geometry,
        materials,
        torqueDesignNm,
        nutFactor.k,
        frictionMu
      ),
    [geometry, materials, torqueDesignNm, nutFactor.k, frictionMu]
  );

  // Reset checklist cleanly if user changes bolt count, diameter, or property class
  useEffect(() => {
    if (state.specKey !== baseSpecKey) {
      setState((prev) => defaultState(baseSpecKey, prev.nutFactorId));
      setSpecChangedNotice(
        `Fastener config changed to ${nBolts}×M${geometry.db} Class ${boltMat.id} — checklist reset for updated preload target.`
      );
      setDistortionMsg(null);
      setFeedback(null);
    }
  }, [baseSpecKey, boltMat.id, geometry.db, nBolts, state.specKey]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  const activePassCfg = passes[state.activePass] ?? passes[0];
  const passTargetNm = calc.targetTorqueNm * activePassCfg.fraction;
  const passRecords = state.records[activePassCfg.id] ?? [];
  const completedBoltMap = useMemo(() => {
    const map = new Map<number, RecordedStep>();
    for (const r of passRecords) map.set(r.boltIndex, r);
    return map;
  }, [passRecords]);

  const nextStepIdx = passRecords.length;
  const passComplete = nextStepIdx >= nBolts;
  const expectedBoltIndex = passComplete ? null : activePassCfg.order[nextStepIdx];
  const expectedBolt = expectedBoltIndex !== null ? bolts[expectedBoltIndex] : null;

  useEffect(() => {
    setWrenchInput(passTargetNm >= 100 ? passTargetNm.toFixed(1) : passTargetNm.toFixed(2));
  }, [passTargetNm, activePassCfg.id, nextStepIdx]);

  const totalStepsTarget = nBolts * 4;
  const totalCompletedSteps =
    (state.records[0]?.length ?? 0) +
    (state.records[1]?.length ?? 0) +
    (state.records[2]?.length ?? 0) +
    (state.records[3]?.length ?? 0);
  const allComplete = totalCompletedSteps >= totalStepsTarget;

  const tiltRisk: { label: 'LOW' | 'MODERATE' | 'HIGH'; color: string } =
    state.seqErrors === 0
      ? { label: 'LOW', color: 'text-emerald-400' }
      : state.seqErrors <= 2
        ? { label: 'MODERATE', color: 'text-amber-300' }
        : { label: 'HIGH', color: 'text-red-400' };

  const triggerErrorFlash = (boltIdx: number) => {
    setErrorFlashBolt(boltIdx);
    window.setTimeout(() => {
      setErrorFlashBolt((prev) => (prev === boltIdx ? null : prev));
    }, 680);
  };

  const boltMaxFraction = (boltIdx: number): { frac: number; hasIssue: boolean } => {
    let frac = 0;
    let hasIssue = false;
    for (const p of passes) {
      const rec = (state.records[p.id] ?? []).find((r) => r.boltIndex === boltIdx);
      if (rec) {
        frac = Math.max(frac, p.fraction);
        if (rec.status === 'over' || rec.status === 'under') hasIssue = true;
      }
    }
    return { frac, hasIssue };
  };

  const commitBoltStep = (clickedBoltIdx: number, rawMeasured?: number) => {
    if (passComplete || expectedBoltIndex === null) {
      setFeedback({
        tone: 'ok',
        text: `${activePassCfg.label} is complete. Select the next pass or Reset Sequence.`,
      });
      return;
    }

    if (clickedBoltIdx !== expectedBoltIndex) {
      const wrongBolt = bolts[clickedBoltIdx];
      const rightBolt = bolts[expectedBoltIndex];
      const wrongStep = activePassCfg.order.indexOf(clickedBoltIdx) + 1;
      sfx.playWarningChirp();
      triggerErrorFlash(clickedBoltIdx);
      setState((prev) => ({ ...prev, seqErrors: prev.seqErrors + 1 }));
      setDistortionMsg(
        `Out-of-sequence click: Bolt #${wrongStep} (${wrongBolt.clock}) clicked instead of Step #${nextStepIdx + 1} (${rightBolt.clock}). Tightening adjacent bolts early causes asymmetric flange cocking, bolt-hole binding, and face tilt/runout.`
      );
      setFeedback({
        tone: 'err',
        text: `Sequence violation — target ${rightBolt.clock} (Step ${nextStepIdx + 1}) next to keep preload symmetric.`,
      });
      return;
    }

    const parsed = rawMeasured ?? Number(wrenchInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      sfx.playWarningChirp();
      setFeedback({ tone: 'err', text: 'Enter a valid positive torque wrench reading in N·m.' });
      return;
    }

    const { deviationPct, status } = evaluateTorque(parsed, passTargetNm);
    const newRec: RecordedStep = {
      boltIndex: clickedBoltIdx,
      measuredNm: parsed,
      targetNm: passTargetNm,
      deviationPct,
      status,
      outOfOrder: false,
    };

    const nextRecords = [...passRecords, newRec];
    const isNowPassDone = nextRecords.length >= nBolts;
    const nextTotalDone = totalCompletedSteps + 1;
    const overallProgress = nextTotalDone / totalStepsTarget;

    setState((prev) => ({
      ...prev,
      records: { ...prev.records, [activePassCfg.id]: nextRecords },
    }));
    setDistortionMsg(null);
    setSpecChangedNotice(null);

    const boltClock = bolts[clickedBoltIdx].clock;
    const sign = deviationPct >= 0 ? '+' : '';

    if (status === 'pass') {
      sfx.playTorqueClick(overallProgress);
      setFeedback({
        tone: 'ok',
        text: `Step ${nextStepIdx + 1} (${boltClock}) PASS · ${formatNm(parsed)} N·m (${sign}${deviationPct.toFixed(1)}% vs ${formatNm(passTargetNm)} N·m).`,
      });
    } else if (status === 'warn') {
      sfx.playTorqueClick(overallProgress * 0.85);
      setFeedback({
        tone: 'warn',
        text: `Step ${nextStepIdx + 1} (${boltClock}) WARN · ${formatNm(parsed)} N·m (${sign}${deviationPct.toFixed(1)}%). Within ±10% margin; check wrench calibration.`,
      });
    } else {
      sfx.playWarningChirp();
      triggerErrorFlash(clickedBoltIdx);
      setFeedback({
        tone: 'err',
        text:
          status === 'under'
            ? `Step ${nextStepIdx + 1} (${boltClock}) UNDER-TORQUED · ${formatNm(parsed)} N·m (${deviationPct.toFixed(1)}%). Risk of joint separation / fretting.`
            : `Step ${nextStepIdx + 1} (${boltClock}) OVER-TORQUED · ${formatNm(parsed)} N·m (${sign}${deviationPct.toFixed(1)}%). Risk of bolt yielding or flange dishing.`,
      });
    }

    if (nextTotalDone >= totalStepsTarget) {
      window.setTimeout(() => sfx.playSafeChime(), 180);
    } else if (isNowPassDone && activePassCfg.id < 3) {
      window.setTimeout(() => sfx.playLatchLock(), 160);
    }
  };

  const handleAdvanceNext = () => {
    if (expectedBoltIndex === null) {
      if (state.activePass < 3) {
        sfx.playTabSelect();
        setState((prev) => ({ ...prev, activePass: prev.activePass + 1 }));
        setFeedback(null);
        setDistortionMsg(null);
      }
      return;
    }
    commitBoltStep(expectedBoltIndex);
  };

  const handleAutoCompletePass = () => {
    if (passComplete) return;
    const remaining = activePassCfg.order.slice(nextStepIdx);
    const additions: RecordedStep[] = remaining.map((bIdx) => ({
      boltIndex: bIdx,
      measuredNm: passTargetNm,
      targetNm: passTargetNm,
      deviationPct: 0,
      status: 'pass',
      outOfOrder: false,
    }));
    const updated = [...passRecords, ...additions];
    const nextTotal = totalCompletedSteps + additions.length;
    setState((prev) => ({
      ...prev,
      records: { ...prev.records, [activePassCfg.id]: updated },
    }));
    setDistortionMsg(null);
    setSpecChangedNotice(null);
    sfx.playTorqueClick(nextTotal / totalStepsTarget);
    if (nextTotal >= totalStepsTarget) {
      window.setTimeout(() => sfx.playSafeChime(), 180);
    } else if (activePassCfg.id < 3) {
      window.setTimeout(() => sfx.playLatchLock(), 140);
    }
    setFeedback({
      tone: 'ok',
      text: `Completed remaining ${additions.length} step${additions.length === 1 ? '' : 's'} of ${activePassCfg.label} at ${formatNm(passTargetNm)} N·m.`,
    });
  };

  const handleReset = () => {
    sfx.playUndoZip();
    setState((prev) => defaultState(baseSpecKey, prev.nutFactorId));
    setDistortionMsg(null);
    setSpecChangedNotice(null);
    setFeedback({
      tone: 'ok',
      text: `Sequence reset to Pass 1 · 30% Snug. Begin at ${bolts[0].clock} (Step #1).`,
    });
  };

  const handleNutFactorChange = (id: NutFactorId) => {
    if (id === state.nutFactorId) return;
    const nextOpt = NUT_FACTORS.find((f) => f.id === id) ?? NUT_FACTORS[0];
    sfx.playRotaryDetent();
    setState({ ...defaultState(baseSpecKey, id) });
    setDistortionMsg(null);
    setSpecChangedNotice(
      `Lubrication changed to ${nextOpt.label} (K = ${nextOpt.k.toFixed(2)}) — target torque updated and checklist reset.`
    );
    setFeedback(null);
  };

  const handlePassSelect = (passId: number) => {
    sfx.playTabSelect();
    setState((prev) => ({ ...prev, activePass: passId }));
    setDistortionMsg(null);
    setFeedback(null);
  };

  // Adaptive SVG geometry sized cleanly for 3–12 bolts
  const cx = 200;
  const cy = 200;
  const outerR = 148;
  const shroudInnerR = 136;
  const boltCircleR = 104;
  const hubR = 54;
  const boreR = 26;
  const boltHexR = nBolts >= 10 ? 11.5 : 13.5;
  const ringR = boltHexR + 6.5;
  const ringCirc = 2 * Math.PI * ringR;

  const currentPassClampKn = calc.totalClampKn * activePassCfg.fraction;

  const sequenceEdges = useMemo(() => {
    const edges: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      done: boolean;
      active: boolean;
      idx: number;
    }[] = [];
    for (let i = 0; i < activePassCfg.order.length - 1; i++) {
      const from = boltCoords(bolts[activePassCfg.order[i]].angleDeg, boltCircleR, cx, cy);
      const to = boltCoords(bolts[activePassCfg.order[i + 1]].angleDeg, boltCircleR, cx, cy);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const pad = ringR + 1;
      edges.push({
        x1: from.x + (dx / len) * pad,
        y1: from.y + (dy / len) * pad,
        x2: to.x - (dx / len) * pad,
        y2: to.y - (dy / len) * pad,
        done: i < nextStepIdx - 1,
        active: i === nextStepIdx - 1,
        idx: i,
      });
    }
    return edges;
  }, [activePassCfg.order, bolts, nextStepIdx, ringR]);

  return (
    <div className="space-y-3">
      {/* Top VFD Readout Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div className="bg-[#111916] border border-[#2c3a32] rounded-[2px] px-2.5 py-1.5">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#809b8c]">
            Final Torque T_f
          </div>
          <div className="vfd-window px-1.5 py-0.5 mt-0.5 rounded-[2px] font-mono text-sm font-bold text-[#7dffb0] tabular-nums">
            {formatNm(calc.targetTorqueNm)} <span className="text-[10px] font-normal">N·m</span>
          </div>
        </div>
        <div className="bg-[#111916] border border-[#2c3a32] rounded-[2px] px-2.5 py-1.5">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#809b8c]">
            {activePassCfg.shortLabel} Target
          </div>
          <div className="vfd-window px-1.5 py-0.5 mt-0.5 rounded-[2px] font-mono text-sm font-bold text-[#f3dc97] tabular-nums">
            {formatNm(passTargetNm)} <span className="text-[10px] font-normal">N·m</span>
          </div>
        </div>
        <div className="bg-[#111916] border border-[#2c3a32] rounded-[2px] px-2.5 py-1.5">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#809b8c]">
            Total Clamp ({nBolts}×)
          </div>
          <div className="vfd-window px-1.5 py-0.5 mt-0.5 rounded-[2px] font-mono text-sm font-bold text-[#7dffb0] tabular-nums">
            {calc.totalClampKn.toFixed(1)} <span className="text-[10px] font-normal">kN</span>
          </div>
        </div>
        <div className="bg-[#111916] border border-[#2c3a32] rounded-[2px] px-2.5 py-1.5">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#809b8c]">
            Friction Slip (μ={frictionMu.toFixed(2)})
          </div>
          <div
            className={`vfd-window px-1.5 py-0.5 mt-0.5 rounded-[2px] font-mono text-sm font-bold tabular-nums ${
              calc.status === 'SAFE'
                ? 'text-emerald-400'
                : calc.status === 'WARN'
                  ? 'text-amber-300'
                  : 'text-red-400'
            }`}
          >
            {calc.slipSF.toFixed(2)}× <span className="text-[10px] font-normal">{calc.frictionTorqueNm.toFixed(0)}</span>
          </div>
        </div>
        <div className="bg-[#111916] border border-[#2c3a32] rounded-[2px] px-2.5 py-1.5">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#809b8c]">
            Active Fastener
          </div>
          <div className="vfd-window px-1.5 py-0.5 mt-0.5 rounded-[2px] font-mono text-sm font-bold text-[#b8f7cf] tabular-nums">
            {nBolts}×M{geometry.db} · {boltMat.id}
          </div>
        </div>
        <div className="bg-[#111916] border border-[#2c3a32] rounded-[2px] px-2.5 py-1.5">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#809b8c]">
            Tilt Risk ({state.seqErrors} err)
          </div>
          <div className={`vfd-window px-1.5 py-0.5 mt-0.5 rounded-[2px] font-mono text-sm font-bold ${tiltRisk.color}`}>
            {tiltRisk.label}
          </div>
        </div>
      </div>

      {specChangedNotice && (
        <div className="bg-[#1c2320] border border-[#456352] rounded-[2px] px-3 py-1.5 text-[11px] font-mono text-[#a7dfc0]">
          {specChangedNotice}
        </div>
      )}

      {/* Pass Selector & Lubrication Factor Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1a1e20] border border-[#3a4146] rounded-[2px] px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {passes.map((p) => {
            const count = (state.records[p.id] ?? []).length;
            const done = count >= nBolts;
            const active = state.activePass === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePassSelect(p.id)}
                className={`px-2.5 py-1.5 rounded-[2px] font-mono text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#2c3430] border-[#c8a85c] text-[#f3dc97] font-bold'
                    : done
                      ? 'bg-[#17261f] border-[#2e6b4c] text-emerald-300 hover:bg-[#1d3127]'
                      : 'bg-[#141719] border-[#384046] text-[#9ea69e] hover:text-[#eae4d1]'
                }`}
              >
                {done ? '✓ ' : ''}
                {p.label} <span className="opacity-75">[{count}/{nBolts}]</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#909992] mr-1">
            Nut Factor K:
          </span>
          {NUT_FACTORS.map((f) => {
            const active = state.nutFactorId === f.id;
            return (
              <button
                key={f.id}
                type="button"
                title={f.desc}
                onClick={() => handleNutFactorChange(f.id)}
                className={`px-2 py-1 rounded-[2px] font-mono text-[10.5px] border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#352d1d] border-[#c8a85c] text-[#f7e1a0] font-bold'
                    : 'bg-[#141719] border-[#363e44] text-[#9da39a] hover:text-[#eae4d1]'
                }`}
              >
                {f.label} ({f.k.toFixed(2)})
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: CRT Flange Diagram + Step-by-Step Checklist Validator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <div className="lg:col-span-5 crt-bezel p-2 rounded-sm">
          <div className="flex items-center justify-between px-1.5 pb-1.5 font-mono text-[10px] tracking-wider text-[#a9c2b2]">
            <span className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  powered ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-emerald-900'
                }`}
              />
              PCC-1 · {nBolts}-BOLT FLANGE CRT
            </span>
            <span className="text-[#f3dc97]">
              {activePassCfg.pattern === 'star' ? 'STAR PATTERN' : 'CLOCKWISE CHECK'}
            </span>
          </div>

          <div
            className={`crt-screen-overlay rounded-[5px] bg-[#040d0a] relative ${
              powered ? 'crt-screen-active' : ''
            }`}
          >
            {powered && <div className="crt-refresh-bar" aria-hidden="true" />}
            <svg
              viewBox="0 0 400 400"
              className="w-full h-auto max-h-[390px] select-none block"
              role="img"
              aria-label={`Interactive ${nBolts}-bolt tightening sequence diagram`}
            >
              <defs>
                <pattern
                  id="torque-crt-grid"
                  width="20"
                  height="20"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 20 0 L 0 0 0 20"
                    fill="none"
                    stroke="rgba(52,211,153,0.08)"
                    strokeWidth="0.7"
                  />
                </pattern>
                <marker
                  id="seq-arrow-amber"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="rgba(245,197,99,0.75)" />
                </marker>
                <marker
                  id="seq-arrow-green"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="rgba(52,211,153,0.85)" />
                </marker>
              </defs>

              <rect width="400" height="400" fill="url(#torque-crt-grid)" />
              <line x1="200" y1="18" x2="200" y2="382" stroke="rgba(52,211,153,0.18)" strokeDasharray="6 4" strokeWidth="1" />
              <line x1="18" y1="200" x2="382" y2="200" stroke="rgba(52,211,153,0.18)" strokeDasharray="6 4" strokeWidth="1" />

              <circle cx={cx} cy={cy} r={outerR} fill="rgba(16,44,34,0.38)" stroke="#34d399" strokeWidth="2" strokeOpacity="0.65" />
              <circle cx={cx} cy={cy} r={shroudInnerR} fill="none" stroke="#34d399" strokeWidth="1" strokeOpacity="0.35" />
              <circle cx={cx} cy={cy} r={boltCircleR} fill="none" stroke="#f5c563" strokeWidth="1" strokeOpacity="0.45" strokeDasharray="5 5" />

              <circle cx={cx} cy={cy} r={hubR} fill="rgba(8,26,19,0.85)" stroke="#34d399" strokeWidth="1.5" strokeOpacity="0.7" />
              <circle cx={cx} cy={cy} r={boreR} fill="#030a07" stroke="#6ee7b7" strokeWidth="1.5" strokeOpacity="0.8" />
              <rect x={cx - 5} y={cy - boreR - 5} width="10" height="8" fill="#030a07" stroke="#6ee7b7" strokeWidth="1.2" />

              <text x={cx} y={cy + 3} textAnchor="middle" fill="#7dffb0" fontFamily="monospace" fontSize="9.5" fontWeight="700">
                {allComplete ? 'TORQUED' : `M${geometry.db}`}
              </text>
              <text x={cx} y={cy + 40} textAnchor="middle" fill="rgba(167,243,208,0.65)" fontFamily="monospace" fontSize="8.5">
                {passRecords.length}/{nBolts} DONE
              </text>

              {sequenceEdges.map((e) => (
                <line
                  key={`edge-${nBolts}-${activePassCfg.id}-${e.idx}`}
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                  stroke={
                    e.done
                      ? 'rgba(52,211,153,0.72)'
                      : e.active
                        ? 'rgba(245,197,99,0.85)'
                        : 'rgba(245,197,99,0.22)'
                  }
                  strokeWidth={e.active ? 2 : e.done ? 1.5 : 1}
                  strokeDasharray={e.done ? undefined : '4 4'}
                  markerEnd={e.done ? 'url(#seq-arrow-green)' : 'url(#seq-arrow-amber)'}
                />
              ))}

              {bolts.map((b) => {
                const pos = boltCoords(b.angleDeg, boltCircleR, cx, cy);
                const labelPos = boltCoords(b.angleDeg, outerR + 18, cx, cy);
                const stepNum = activePassCfg.order.indexOf(b.index) + 1;
                const rec = completedBoltMap.get(b.index);
                const isNext = expectedBoltIndex === b.index;
                const isErrFlash = errorFlashBolt === b.index;
                const maxFill = boltMaxFraction(b.index);

                let strokeColor = 'rgba(110,231,183,0.45)';
                let fillColor = 'rgba(8,28,21,0.92)';
                let textColor = '#a7f3d0';
                let ringStroke = '#34d399';

                if (isErrFlash) {
                  strokeColor = '#f87171';
                  fillColor = 'rgba(127,29,29,0.85)';
                  textColor = '#fecaca';
                  ringStroke = '#ef4444';
                } else if (rec) {
                  if (rec.status === 'pass') {
                    strokeColor = '#34d399';
                    fillColor = 'rgba(6,78,59,0.85)';
                    textColor = '#a7f3d0';
                    ringStroke = '#34d399';
                  } else if (rec.status === 'warn') {
                    strokeColor = '#fbbf24';
                    fillColor = 'rgba(120,53,15,0.8)';
                    textColor = '#fde68a';
                    ringStroke = '#fbbf24';
                  } else {
                    strokeColor = '#f87171';
                    fillColor = 'rgba(127,29,29,0.82)';
                    textColor = '#fecaca';
                    ringStroke = '#f87171';
                  }
                } else if (isNext) {
                  strokeColor = '#fbbf24';
                  fillColor = 'rgba(120,76,18,0.55)';
                  textColor = '#fef08a';
                  ringStroke = '#fbbf24';
                }

                const dashOffset = ringCirc * (1 - maxFill.frac);

                return (
                  <g
                    key={b.index}
                    onClick={() => commitBoltStep(b.index)}
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    aria-label={`Step ${stepNum} bolt at ${b.clock}`}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        commitBoltStep(b.index);
                      }
                    }}
                  >
                    {isNext && !isErrFlash && (
                      <circle cx={pos.x} cy={pos.y} r={ringR + 5} fill="none" stroke="#fbbf24" strokeWidth="1.8" strokeOpacity="0.8">
                        <animate attributeName="r" values={`${ringR + 2};${ringR + 8};${ringR + 2}`} dur="1.4s" repeatCount="indefinite" />
                        <animate attributeName="stroke-opacity" values="0.9;0.2;0.9" dur="1.4s" repeatCount="indefinite" />
                      </circle>
                    )}

                    {isErrFlash && (
                      <circle cx={pos.x} cy={pos.y} r={ringR + 7} fill="none" stroke="#ef4444" strokeWidth="2.5" />
                    )}

                    <circle cx={pos.x} cy={pos.y} r={ringR} fill="none" stroke="rgba(52,211,153,0.16)" strokeWidth="3.5" />

                    {maxFill.frac > 0 && (
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={ringR}
                        fill="none"
                        stroke={maxFill.hasIssue && rec && rec.status !== 'pass' ? ringStroke : '#34d399'}
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeDasharray={ringCirc}
                        strokeDashoffset={dashOffset}
                        transform={`rotate(-90 ${pos.x} ${pos.y})`}
                      />
                    )}

                    <polygon
                      points={hexPoints(pos.x, pos.y, boltHexR)}
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth={isNext || isErrFlash ? 2 : 1.5}
                    />

                    <text x={pos.x} y={pos.y + 4} textAnchor="middle" fill={textColor} fontFamily="monospace" fontSize={nBolts >= 10 ? '10.5' : '11.5'} fontWeight="700">
                      {stepNum}
                    </text>

                    <text
                      x={labelPos.x}
                      y={labelPos.y + 3.5}
                      textAnchor="middle"
                      fill={isNext ? '#fde68a' : 'rgba(167,243,208,0.68)'}
                      fontFamily="monospace"
                      fontSize="9.5"
                      fontWeight={isNext ? '700' : '400'}
                    >
                      {b.clock}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="mt-1.5 flex items-center justify-between px-1 font-mono text-[10px] text-[#9eb4a6]">
            <span>Click bolts 1 → {nBolts} in order</span>
            <span>
              Clamp @ pass: <strong className="text-[#7dffb0]">{currentPassClampKn.toFixed(1)} kN</strong>
            </span>
          </div>
        </div>

        {/* Right: Step-by-Step Torque Checklist Validator */}
        <div className="lg:col-span-7 flex flex-col gap-2.5">
          <div className="bg-[#1b1f21] border border-[#3f474d] rounded-[2px] p-3">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-[#31383d]">
              <div>
                <div className="font-mono text-[11px] font-bold text-[#f3dc97] flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-[#c8a85c]" />
                  {activePassCfg.label}
                </div>
                <p className="text-[11px] text-[#aeb5ad] mt-0.5 leading-snug">
                  {activePassCfg.purpose}
                </p>
              </div>
              <div className="font-mono text-[10.5px] text-right shrink-0">
                <div className="text-[#8e9890]">Tolerance Band</div>
                <div className="text-emerald-400 font-bold">PASS ±5% · WARN ±10%</div>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[165px]">
                <label className="block font-mono text-[10px] uppercase tracking-wider text-[#9ea69e] mb-1">
                  {expectedBolt
                    ? `Step #${nextStepIdx + 1} (${expectedBolt.clock}) Wrench Reading (N·m)`
                    : allComplete
                      ? `All 4 Passes Verified (${totalStepsTarget} / ${totalStepsTarget})`
                      : `${activePassCfg.shortLabel} Complete (${nBolts} / ${nBolts})`}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={wrenchInput}
                    disabled={passComplete}
                    onChange={(e) => {
                      sfx.playTypingTick();
                      setWrenchInput(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !passComplete && expectedBoltIndex !== null) {
                        commitBoltStep(expectedBoltIndex);
                      }
                    }}
                    className="scada-input w-full px-2.5 py-1.5 text-sm font-mono font-bold tabular-nums disabled:opacity-50"
                    aria-label="Measured torque wrench reading in newton meters"
                  />
                  <span className="font-mono text-[11px] text-[#9aa39c] shrink-0">
                    / {formatNm(passTargetNm)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleAdvanceNext}
                disabled={allComplete && state.activePass === 3}
                className="px-3 py-1.5 rounded-[2px] font-mono text-[11px] font-bold bg-[#2c4a3c] hover:bg-[#365c4a] border border-[#4f8b6d] text-[#d5ffe7] flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {passComplete && state.activePass < 3 ? (
                  <>
                    <FastForward className="w-3.5 h-3.5" /> Next Pass
                  </>
                ) : (
                  <>
                    <SkipForward className="w-3.5 h-3.5" /> Advance Next Step
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleAutoCompletePass}
                disabled={passComplete}
                className="px-2.5 py-1.5 rounded-[2px] font-mono text-[11px] bg-[#2a271c] hover:bg-[#3a3423] border border-[#7c6637] text-[#f3dc97] flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Auto-Complete Pass
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="px-2.5 py-1.5 rounded-[2px] font-mono text-[11px] bg-[#24282b] hover:bg-[#30353a] border border-[#4e565c] text-[#d7d2c2] flex items-center gap-1 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Sequence
              </button>
            </div>

            {distortionMsg && (
              <div className="mt-2.5 bg-[#2d1717] border border-[#923636] rounded-[2px] px-2.5 py-2 text-[11px] font-mono text-red-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{distortionMsg}</span>
              </div>
            )}

            {!distortionMsg && feedback && (
              <div
                className={`mt-2.5 rounded-[2px] px-2.5 py-1.5 text-[11px] font-mono border flex items-center gap-2 ${
                  feedback.tone === 'ok'
                    ? 'bg-[#14261f] border-[#2e6b4c] text-emerald-200'
                    : feedback.tone === 'warn'
                      ? 'bg-[#2a2314] border-[#8b6b28] text-amber-200'
                      : 'bg-[#2d1717] border-[#923636] text-red-200'
                }`}
              >
                {feedback.tone === 'ok' ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${feedback.tone === 'warn' ? 'text-amber-400' : 'text-red-400'}`} />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {allComplete && !distortionMsg && (
              <div className="mt-2 bg-[#132920] border border-[#38a169] rounded-[2px] px-2.5 py-2 text-[11px] font-mono text-emerald-200 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-bold">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Flange assembly verified — {calc.totalClampKn.toFixed(1)} kN total clamp preload achieved.
                </span>
                <span className="text-[10px] text-emerald-300/80 whitespace-nowrap">
                  {state.seqErrors === 0 ? '0 sequence faults' : `${state.seqErrors} recovered fault(s)`}
                </span>
              </div>
            )}
          </div>

          {/* N-Step Checklist Table */}
          <div className="bg-[#181c1e] border border-[#394146] rounded-[2px] overflow-x-auto max-h-[290px] overflow-y-auto">
            <table className="w-full text-left font-mono text-[11px] border-collapse">
              <thead className="sticky top-0 bg-[#121618] z-10">
                <tr className="border-b border-[#343c41] text-[#8f9b93] text-[10px] uppercase tracking-wider">
                  <th className="py-1.5 px-2.5">Step</th>
                  <th className="py-1.5 px-2">Pos</th>
                  <th className="py-1.5 px-2 text-right">Target (N·m)</th>
                  <th className="py-1.5 px-2 text-right">Measured (N·m)</th>
                  <th className="py-1.5 px-2 text-right">Dev %</th>
                  <th className="py-1.5 px-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {activePassCfg.order.map((bIdx, sIdx) => {
                  const bolt = bolts[bIdx];
                  const rec = passRecords[sIdx];
                  const isCurrent = sIdx === nextStepIdx && !passComplete;
                  return (
                    <tr
                      key={`${nBolts}-${activePassCfg.id}-${sIdx}`}
                      onClick={() => {
                        if (!rec) commitBoltStep(bIdx);
                      }}
                      className={`border-b border-[#262d31] last:border-b-0 transition-colors ${
                        isCurrent
                          ? 'bg-[#2a261a] text-[#f7e7b3] cursor-pointer hover:bg-[#332e1e]'
                          : rec
                            ? 'bg-[#141a18] text-[#cdd4cc]'
                            : 'text-[#89918b] hover:bg-[#1e2326] cursor-pointer'
                      }`}
                    >
                      <td className="py-1.5 px-2.5 font-bold whitespace-nowrap">
                        {isCurrent ? '▸ ' : ''}#{sIdx + 1}
                      </td>
                      <td className="py-1.5 px-2 whitespace-nowrap">{bolt.clock}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{formatNm(passTargetNm)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{rec ? formatNm(rec.measuredNm) : '—'}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">
                        {rec ? `${rec.deviationPct >= 0 ? '+' : ''}${rec.deviationPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-bold whitespace-nowrap">
                        {rec ? (
                          rec.status === 'pass' ? (
                            <span className="text-emerald-400">● PASS</span>
                          ) : rec.status === 'warn' ? (
                            <span className="text-amber-300">▲ WARN</span>
                          ) : rec.status === 'under' ? (
                            <span className="text-red-400">✖ UNDER</span>
                          ) : (
                            <span className="text-red-400">✖ OVER</span>
                          )
                        ) : isCurrent ? (
                          <span className="text-amber-300">NEXT</span>
                        ) : (
                          <span className="text-[#5e6862]">PENDING</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-2.5 py-1.5 bg-[#15181a] border border-[#2d3439] rounded-[2px] font-mono text-[10px] text-[#909b93] flex flex-wrap items-center justify-between gap-2">
            <span>
              T_f = K·F_i·d = {nutFactor.k.toFixed(2)}×{calc.preloadKn.toFixed(1)} kN×{(geometry.db / 1000).toFixed(3)} m ={' '}
              <strong className="text-[#d4e8dc]">{formatNm(calc.targetTorqueNm)} N·m</strong>
            </span>
            <span>
              A_s={boltSpec.stressArea.toFixed(1)} mm² · T_fric={calc.frictionTorqueNm.toFixed(0)} N·m (SF {calc.slipSF.toFixed(2)}×) · {totalCompletedSteps}/{totalStepsTarget}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
