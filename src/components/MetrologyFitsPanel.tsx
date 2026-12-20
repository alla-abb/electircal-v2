import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Magnet,
  RotateCcw,
  Ruler,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  nearestIsoBolt,
  type CouplingGeometry,
  type MaterialSelection,
} from '../engineering/data';
import type { AnalysisResult } from '../engineering/solver';
import {
  FRICTION_OPTIONS,
  INSTRUMENTS,
  KEY_FITS,
  METROLOGY_DIMS,
  SHAFT_HUB_FITS,
  SURFACE_FINISHES,
  computeBoltClampingAndSlip,
  computeIsoShaftHubFit,
  computeTrialStats,
  evaluateHalfMassMatch,
  type InstrumentId,
  type KeyFitId,
  type MagnetResponse,
  type MetrologyDimKey,
  type MetrologyState,
  type ShaftHubFitId,
} from '../engineering/reverseEng';
import { sfx } from '../utils/sfxEngine';

function IsoFitDiagram({
  fit,
  dMm,
}: {
  fit: ReturnType<typeof computeIsoShaftHubFit>;
  dMm: number;
}) {
  const minVal = Math.min(0, fit.holeEI, fit.shaftei) - 10;
  const maxVal = Math.max(0, fit.holeES, fit.shaftes) + 10;
  const span = Math.max(20, maxVal - minVal);
  const svgW = 360;
  const padX = 28;
  const innerW = svgW - padX * 2;
  const toX = (um: number) => padX + ((um - minVal) / span) * innerW;
  const zeroX = toX(0);

  const holeX1 = toX(fit.holeEI);
  const holeX2 = toX(fit.holeES);
  const shaftX1 = toX(fit.shaftei);
  const shaftX2 = toX(fit.shaftes);

  const badgeCol =
    fit.classification === 'Clearance'
      ? '#34d399'
      : fit.classification === 'Transition'
        ? '#fbbf24'
        : '#f87171';

  return (
    <div className="bg-[#08130f] border border-[#284237] rounded-[2px] p-2">
      <div className="flex items-center justify-between font-mono text-[10px] mb-1">
        <span className="text-[#8fc4ae]">
          ISO 286-1 Band ({fit.bandLabel} · Nom Ø{dMm})
        </span>
        <span style={{ color: badgeCol }} className="font-bold uppercase">
          {fit.classification} Fit
        </span>
      </div>
      <svg viewBox={`0 0 ${svgW} 82`} className="w-full h-auto block" role="img" aria-label="ISO 286-1 tolerance band diagram">
        {/* Zero datum line */}
        <line
          x1={zeroX}
          y1={8}
          x2={zeroX}
          y2={66}
          stroke="rgba(233,228,211,0.45)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text x={zeroX} y={76} textAnchor="middle" fill="#b7c2ba" fontFamily="monospace" fontSize="9">
          0 µm
        </text>

        {/* Hole H7 bar */}
        <rect
          x={Math.min(holeX1, holeX2)}
          y={14}
          width={Math.max(4, Math.abs(holeX2 - holeX1))}
          height={16}
          fill="rgba(52,211,153,0.28)"
          stroke="#34d399"
          strokeWidth="1.4"
          rx="1"
        />
        <text
          x={(holeX1 + holeX2) / 2}
          y={25}
          textAnchor="middle"
          fill="#a7f3d0"
          fontFamily="monospace"
          fontSize="8.5"
          fontWeight="700"
        >
          H7
        </text>
        <text x={holeX2 + 4} y={25} fill="#6ee7b7" fontFamily="monospace" fontSize="8">
          +{fit.holeES} / {fit.holeEI >= 0 ? `+${fit.holeEI}` : fit.holeEI} µm
        </text>

        {/* Shaft bar */}
        <rect
          x={Math.min(shaftX1, shaftX2)}
          y={38}
          width={Math.max(4, Math.abs(shaftX2 - shaftX1))}
          height={16}
          fill={
            fit.classification === 'Interference'
              ? 'rgba(248,113,113,0.32)'
              : fit.classification === 'Transition'
                ? 'rgba(251,191,36,0.32)'
                : 'rgba(96,165,250,0.32)'
          }
          stroke={badgeCol}
          strokeWidth="1.4"
          rx="1"
        />
        <text
          x={(shaftX1 + shaftX2) / 2}
          y={49}
          textAnchor="middle"
          fill="#fef3c7"
          fontFamily="monospace"
          fontSize="8.5"
          fontWeight="700"
        >
          {fit.fitId.split('/')[1]}
        </text>
        <text
          x={Math.max(shaftX1, shaftX2) > svgW - 88 ? Math.min(shaftX1, shaftX2) - 4 : Math.max(shaftX1, shaftX2) + 4}
          y={49}
          textAnchor={Math.max(shaftX1, shaftX2) > svgW - 88 ? 'end' : 'start'}
          fill="#e7d79f"
          fontFamily="monospace"
          fontSize="8"
        >
          {fit.shaftes >= 0 ? `+${fit.shaftes}` : fit.shaftes} / {fit.shaftei >= 0 ? `+${fit.shaftei}` : fit.shaftei} µm
        </text>
      </svg>
    </div>
  );
}

export function MetrologyFitsPanel({
  geometry,
  materials,
  res,
  metrology,
  onChange,
  onApplyMeanToGeometry,
  onSelectHubMaterial,
}: {
  geometry: CouplingGeometry;
  materials: MaterialSelection;
  res: AnalysisResult;
  metrology: MetrologyState;
  onChange: (next: MetrologyState) => void;
  onApplyMeanToGeometry: (patch: Partial<CouplingGeometry>) => void;
  onSelectHubMaterial: (hubId: string) => void;
}) {
  const fit = useMemo(
    () => computeIsoShaftHubFit(geometry.d, metrology.shaftHubFitId),
    [geometry.d, metrology.shaftHubFitId]
  );

  const slip = useMemo(
    () =>
      computeBoltClampingAndSlip(
        geometry,
        materials,
        res.torqueDesignNm,
        0.2,
        metrology.frictionMu
      ),
    [geometry, materials, res.torqueDesignNm, metrology.frictionMu]
  );

  const theoreticalHalfKg = res.bom[0]?.unitMassKg ?? 0;
  const parsedMass = metrology.measuredHalfMassKg.trim()
    ? Number(metrology.measuredHalfMassKg)
    : null;
  const massEval = useMemo(
    () =>
      evaluateHalfMassMatch(
        parsedMass !== null && Number.isFinite(parsedMass) ? parsedMass : null,
        theoreticalHalfKg,
        materials.hubId,
        metrology.magnetResponse
      ),
    [parsedMass, theoreticalHalfKg, materials.hubId, metrology.magnetResponse]
  );

  const dimStats = useMemo(() => {
    const out = {} as Record<MetrologyDimKey, ReturnType<typeof computeTrialStats>>;
    for (const meta of METROLOGY_DIMS) {
      out[meta.key] = computeTrialStats(metrology.trials[meta.key]);
    }
    return out;
  }, [metrology.trials]);

  const populatedCount = METROLOGY_DIMS.filter((m) => dimStats[m.key].count > 0).length;

  const updateTrial = (
    key: MetrologyDimKey,
    field: 't1' | 't2' | 't3' | 'instrument',
    value: string
  ) => {
    if (field === 'instrument') sfx.playSelectChange();
    else sfx.playTypingTick();
    onChange({
      ...metrology,
      trials: {
        ...metrology.trials,
        [key]: {
          ...metrology.trials[key],
          [field]: field === 'instrument' ? (value as InstrumentId) : value,
        },
      },
    });
  };

  const handleSeedFromActive = () => {
    sfx.playSnapshotSave();
    const nextTrials = { ...metrology.trials };
    for (const meta of METROLOGY_DIMS) {
      const val = geometry[meta.key];
      const delta = meta.isIntegerIso ? 0 : 0.02;
      nextTrials[meta.key] = {
        ...nextTrials[meta.key],
        t1: val.toFixed(meta.isIntegerIso ? 0 : 2),
        t2: (val + delta).toFixed(meta.isIntegerIso ? 0 : 2),
        t3: (val - delta).toFixed(meta.isIntegerIso ? 0 : 2),
      };
    }
    onChange({ ...metrology, trials: nextTrials });
  };

  const handleClearTrials = () => {
    sfx.playUndoZip();
    const nextTrials = { ...metrology.trials };
    for (const meta of METROLOGY_DIMS) {
      nextTrials[meta.key] = { ...nextTrials[meta.key], t1: '', t2: '', t3: '' };
    }
    onChange({ ...metrology, trials: nextTrials });
  };

  const handleApplyMeans = () => {
    const patch: Partial<CouplingGeometry> = {};
    for (const meta of METROLOGY_DIMS) {
      const st = dimStats[meta.key];
      if (st.mean === null) continue;
      if (meta.key === 'db') {
        patch.db = nearestIsoBolt(st.mean);
      } else {
        patch[meta.key] = Number(st.mean.toFixed(2));
      }
    }
    if (Object.keys(patch).length === 0) return;
    sfx.playLatchLock();
    onApplyMeanToGeometry(patch);
  };

  return (
    <div className="space-y-3">
      {/* Top Action & Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1a1e20] border border-[#3a4146] rounded-[2px] px-3 py-2">
        <div>
          <h3 className="font-mono text-xs font-bold text-[#f3dc97] flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5 text-[#c8a85c]" />
            Reverse-Engineering Metrology Log (0° / 120° / 240° Caliper Trials)
          </h3>
          <p className="text-[11px] text-[#9ea69e] mt-0.5">
            Record up to 3 angular readings per dimension to compute mean, out-of-roundness spread, and combined ±uncertainty.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleSeedFromActive}
            className="px-2.5 py-1.5 text-[11px] font-mono rounded-[2px] bg-[#24292c] hover:bg-[#30363a] border border-[#4a5258] text-[#dfd9c6] cursor-pointer transition-colors"
          >
            Fill From Active Model
          </button>
          <button
            type="button"
            onClick={handleApplyMeans}
            disabled={populatedCount === 0}
            className="px-2.5 py-1.5 text-[11px] font-mono font-bold rounded-[2px] bg-[#d4a64a] hover:bg-[#e5be6b] text-[#14120c] cursor-pointer disabled:opacity-40 transition-colors"
          >
            Apply Mean to Geometry
          </button>
          <button
            type="button"
            onClick={handleClearTrials}
            className="px-2 py-1.5 text-[11px] font-mono rounded-[2px] bg-[#1e2225] hover:bg-[#2a2f33] border border-[#40474c] text-[#aeb5ad] cursor-pointer inline-flex items-center gap-1 transition-colors"
          >
            <RotateCcw className="w-3 h-3" /> Clear
          </button>
        </div>
      </div>

      {/* Multi-Trial Caliper Table */}
      <div className="overflow-x-auto border border-[#3a4146] rounded-[2px] bg-[#171b1d]">
        <table className="w-full text-left font-mono text-[11px] border-collapse">
          <thead>
            <tr className="bg-[#121618] border-b border-[#343c41] text-[#8f9b93] text-[10px] uppercase tracking-wider">
              <th className="py-1.5 px-2.5">Dimension</th>
              <th className="py-1.5 px-1.5">Instrument</th>
              <th className="py-1.5 px-1.5 text-right">0° (mm)</th>
              <th className="py-1.5 px-1.5 text-right">120° (mm)</th>
              <th className="py-1.5 px-1.5 text-right">240° (mm)</th>
              <th className="py-1.5 px-2 text-right">Mean</th>
              <th className="py-1.5 px-2 text-right">Spread</th>
              <th className="py-1.5 px-2 text-right">±Uncert.</th>
              <th className="py-1.5 px-2.5 text-right">Check</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#283034] tabular-nums">
            {METROLOGY_DIMS.map((meta) => {
              const entry = metrology.trials[meta.key];
              const st = dimStats[meta.key];
              return (
                <tr key={meta.key} className="hover:bg-white/[0.02]">
                  <td className="py-1.5 px-2.5 whitespace-nowrap">
                    <span className="text-[#f3dc97] font-bold mr-1.5">{meta.symbol}</span>
                    <span className="text-[#d6d2c4]">{meta.label}</span>
                  </td>
                  <td className="py-1 px-1.5">
                    <select
                      value={entry.instrument}
                      onChange={(e) => updateTrial(meta.key, 'instrument', e.target.value)}
                      className="scada-input px-1.5 py-0.5 text-[10.5px]"
                      aria-label={`${meta.label} instrument`}
                    >
                      {INSTRUMENTS.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.shortLabel} (±{inst.resolutionMm})
                        </option>
                      ))}
                    </select>
                  </td>
                  {(['t1', 't2', 't3'] as const).map((field) => (
                    <td key={field} className="py-1 px-1">
                      <input
                        type="number"
                        step="0.01"
                        placeholder="—"
                        value={entry[field]}
                        onChange={(e) => updateTrial(meta.key, field, e.target.value)}
                        className="scada-input w-[72px] px-1.5 py-0.5 text-right text-[11px]"
                        aria-label={`${meta.label} ${field}`}
                      />
                    </td>
                  ))}
                  <td className="py-1.5 px-2 text-right font-bold text-[#7dffb0]">
                    {st.mean !== null ? st.mean.toFixed(meta.isIntegerIso ? 1 : 2) : '—'}
                  </td>
                  <td className="py-1.5 px-2 text-right text-[#d2d7d2]">
                    {st.spread !== null ? st.spread.toFixed(2) : '—'}
                  </td>
                  <td className="py-1.5 px-2 text-right text-[#f3dc97]">
                    {st.uncertainty !== null ? `±${st.uncertainty.toFixed(3)}` : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-bold whitespace-nowrap">
                    {st.status === 'EMPTY' ? (
                      <span className="text-[#5e6862]">—</span>
                    ) : st.status === 'SAFE' ? (
                      <span className="text-emerald-400">● OK</span>
                    ) : st.status === 'WARN' ? (
                      <span className="text-amber-300">▲ OOR</span>
                    ) : (
                      <span className="text-red-400">✖ HIGH</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bottom 3-Column Engineering Verification Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* 1. ISO 286-1 Shaft–Hub & Keyway Fits + Surface Finish */}
        <div className="bg-[#1b1f21] border border-[#3f474d] rounded-[2px] p-3 flex flex-col gap-2.5">
          <div className="font-mono text-[11px] font-bold text-[#f3dc97] flex items-center gap-1.5 pb-1.5 border-b border-[#31383d]">
            <Compass className="w-3.5 h-3.5 text-[#c8a85c]" />
            ISO 286-1 Fits & Surface Finish
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] text-[#9fa79f]">Shaft–Hub Fit Class (at Ø{geometry.d} mm)</span>
            <select
              value={metrology.shaftHubFitId}
              onChange={(e) => {
                sfx.playRotaryDetent();
                onChange({ ...metrology, shaftHubFitId: e.target.value as ShaftHubFitId });
              }}
              className="scada-input px-2 py-1 text-[11px]"
            >
              {SHAFT_HUB_FITS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
          </label>

          <IsoFitDiagram fit={fit} dMm={geometry.d} />

          <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
            <div className="bg-[#121715] border border-[#2c3a33] rounded-[2px] px-2 py-1">
              <div className="text-[#809b8c] text-[9px] uppercase">Min Gap / Fit</div>
              <div className="text-[#7dffb0] font-bold tabular-nums">
                {fit.minClearanceUm >= 0 ? `+${fit.minClearanceUm}` : fit.minClearanceUm} µm
              </div>
            </div>
            <div className="bg-[#121715] border border-[#2c3a33] rounded-[2px] px-2 py-1">
              <div className="text-[#809b8c] text-[9px] uppercase">Max Gap / Fit</div>
              <div className="text-[#f3dc97] font-bold tabular-nums">
                {fit.maxClearanceUm >= 0 ? `+${fit.maxClearanceUm}` : fit.maxClearanceUm} µm
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#9fa79f]">Keyway Fit</span>
              <select
                value={metrology.keyFitId}
                onChange={(e) => {
                  sfx.playSelectChange();
                  onChange({ ...metrology, keyFitId: e.target.value as KeyFitId });
                }}
                className="scada-input px-1.5 py-1 text-[10.5px]"
              >
                {KEY_FITS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#9fa79f]">Mating Finish Ra</span>
              <select
                value={metrology.surfaceRaUm}
                onChange={(e) => {
                  sfx.playSelectChange();
                  onChange({ ...metrology, surfaceRaUm: Number(e.target.value) });
                }}
                className="scada-input px-1.5 py-1 text-[10.5px]"
              >
                {SURFACE_FINISHES.map((sf) => (
                  <option key={sf.raUm} value={sf.raUm}>
                    Ra {sf.raUm} µm
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* 2. Measured Coupling-Half Mass & Material Identification */}
        <div className="bg-[#1b1f21] border border-[#3f474d] rounded-[2px] p-3 flex flex-col gap-2.5">
          <div className="font-mono text-[11px] font-bold text-[#f3dc97] flex items-center gap-1.5 pb-1.5 border-b border-[#31383d]">
            <Scale className="w-3.5 h-3.5 text-[#c8a85c]" />
            Weighed Mass & Material Verification
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#9fa79f]">Weighed 1 Half (kg)</span>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder={theoreticalHalfKg.toFixed(2)}
                value={metrology.measuredHalfMassKg}
                onChange={(e) => {
                  sfx.playTypingTick();
                  onChange({ ...metrology, measuredHalfMassKg: e.target.value });
                }}
                className="scada-input px-2 py-1 text-xs font-mono font-bold tabular-nums"
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#9fa79f]">Calculated CAD Mass</span>
              <div className="vfd-window px-2 py-1 rounded-[2px] font-mono text-xs font-bold text-[#7dffb0] tabular-nums">
                {theoreticalHalfKg.toFixed(3)} kg
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-[#9fa79f] flex items-center gap-1">
              <Magnet className="w-3 h-3" /> Magnet Test
            </span>
            <div className="flex items-center gap-1">
              {([
                { id: 'ferromagnetic', label: 'Magnetic' },
                { id: 'non-magnetic', label: 'Non-Mag' },
                { id: 'unknown', label: 'Skip' },
              ] as { id: MagnetResponse; label: string }[]).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    sfx.playToggleSnap(opt.id === 'ferromagnetic');
                    onChange({ ...metrology, magnetResponse: opt.id });
                  }}
                  className={`px-2 py-0.5 rounded-[2px] font-mono text-[10px] border cursor-pointer transition-colors ${
                    metrology.magnetResponse === opt.id
                      ? 'bg-[#352d1d] border-[#c8a85c] text-[#f7e1a0] font-bold'
                      : 'bg-[#141719] border-[#363e44] text-[#9da39a]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {massEval.status !== 'EMPTY' ? (
            <div
              className={`rounded-[2px] px-2.5 py-1.5 font-mono text-[10.5px] border flex items-center gap-2 ${
                massEval.status === 'MATCH'
                  ? 'bg-[#14261f] border-[#2e6b4c] text-emerald-200'
                  : massEval.status === 'WARN'
                    ? 'bg-[#2a2314] border-[#8b6b28] text-amber-200'
                    : 'bg-[#2d1717] border-[#923636] text-red-200'
              }`}
            >
              {massEval.status === 'MATCH' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {massEval.status} · Δ = {massEval.deltaPct! >= 0 ? '+' : ''}
                {massEval.deltaPct!.toFixed(1)}% vs {res.hubMat.name}
              </span>
            </div>
          ) : (
            <div className="rounded-[2px] px-2.5 py-1.5 font-mono text-[10.5px] bg-[#14181a] border border-[#2d353a] text-[#8f9992]">
              Enter weighed single-half mass to verify density match ({res.hubMat.density} kg/m³).
            </div>
          )}

          <div className="space-y-1">
            <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#8f9b93]">
              Density Match Ranking
            </div>
            {massEval.bestMatches.map((m) => {
              const isSelected = m.material.id === materials.hubId;
              return (
                <div
                  key={m.material.id}
                  className={`flex items-center justify-between gap-2 px-2 py-1 rounded-[2px] font-mono text-[10px] border ${
                    isSelected
                      ? 'bg-[#1b2722] border-[#3d6b56] text-[#d5f5e5]'
                      : 'bg-[#14181a] border-[#2b3237] text-[#a7afa8]'
                  }`}
                >
                  <span className="truncate">
                    {m.material.name.split(' ').slice(0, 2).join(' ')} ({m.predictedHalfKg.toFixed(2)} kg)
                  </span>
                  {isSelected ? (
                    <span className="text-emerald-400 font-bold shrink-0">ACTIVE</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        sfx.playSelectChange();
                        onSelectHubMaterial(m.material.id);
                      }}
                      className="text-[#f3dc97] hover:underline cursor-pointer shrink-0"
                    >
                      Use
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. Preload Friction-Grip Bolt Slip Check & Inspection Notes */}
        <div className="bg-[#1b1f21] border border-[#3f474d] rounded-[2px] p-3 flex flex-col gap-2.5">
          <div className="font-mono text-[11px] font-bold text-[#f3dc97] flex items-center gap-1.5 pb-1.5 border-b border-[#31383d]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#c8a85c]" />
            Joint Friction-Grip Slip Check
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] text-[#9fa79f]">Mating Face Condition (μ)</span>
            <select
              value={metrology.frictionMu}
              onChange={(e) => {
                sfx.playRotaryDetent();
                onChange({ ...metrology, frictionMu: Number(e.target.value) });
              }}
              className="scada-input px-2 py-1 text-[11px]"
            >
              {FRICTION_OPTIONS.map((f) => (
                <option key={f.id} value={f.mu}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
            <div className="bg-[#121715] border border-[#2c3a33] rounded-[2px] px-2 py-1.5">
              <div className="text-[#809b8c] text-[9px] uppercase">T_fric Capacity</div>
              <div className="text-[#7dffb0] text-sm font-bold tabular-nums">
                {slip.frictionTorqueNm.toFixed(0)} <span className="text-[10px] font-normal">N·m</span>
              </div>
            </div>
            <div className="bg-[#121715] border border-[#2c3a33] rounded-[2px] px-2 py-1.5">
              <div className="text-[#809b8c] text-[9px] uppercase">Slip SF (T_fric/T_d)</div>
              <div
                className={`text-sm font-bold tabular-nums ${
                  slip.status === 'SAFE'
                    ? 'text-emerald-400'
                    : slip.status === 'WARN'
                      ? 'text-amber-300'
                      : 'text-red-400'
                }`}
              >
                {slip.slipSF.toFixed(2)}×
              </div>
            </div>
          </div>

          <div className="font-mono text-[10px] text-[#9fa9a2] leading-relaxed bg-[#14181a] border border-[#2d353a] rounded-[2px] px-2.5 py-1.5">
            T_fric = μ·n·F_i·(D_bc/2) = {metrology.frictionMu.toFixed(2)} × {slip.nBolts} × {slip.preloadKn.toFixed(1)} kN × {(geometry.Dbc / 2000).toFixed(3)} m.
            {slip.status === 'SAFE'
              ? ' Clamping preload carries design torque by friction without slip.'
              : ' Slip possible at peak T_d — bolts will engage in direct shear/bearing.'}
          </div>

          <label className="flex flex-col gap-1 mt-auto">
            <span className="font-mono text-[10px] text-[#9fa79f]">Surface / Spark / Disassembly Notes</span>
            <textarea
              rows={2}
              value={metrology.visualNotes}
              placeholder="e.g., Machined cast finish, chamfered pilot spigot intact, minor fretting on key flank..."
              onChange={(e) => {
                sfx.playTypingTick();
                onChange({ ...metrology, visualNotes: e.target.value });
              }}
              className="scada-input px-2 py-1 text-[11px] font-sans resize-y"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
