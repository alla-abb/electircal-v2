import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CouplingGeometry,
  GroupMetadata,
  MaterialSelection,
  MotorInputs,
  SavedRun,
  StatusLevel,
} from '../engineering/data';
import {
  buildComparisonCsv,
  triggerDownload,
  type AnalysisResult,
} from '../engineering/solver';
import { Oscilloscope, type DolTransientSnapshot } from './Oscilloscope';
import { TorqueSequencePanel } from './TorqueSequencePanel';
import { MetrologyFitsPanel } from './MetrologyFitsPanel';
import {
  computeBoltClampingAndSlip,
  type MetrologyState,
} from '../engineering/reverseEng';
import { sfx } from '../utils/sfxEngine';

export type DrawerTab =
  | 'scope'
  | 'metrology'
  | 'torque'
  | 'reverse'
  | 'validation'
  | 'equations'
  | 'bom'
  | 'compare'
  | 'metadata';

function StatusTag({ status }: { status: StatusLevel }) {
  const styles = {
    SAFE: 'text-emerald-400',
    WARN: 'text-amber-400',
    FAULT: 'text-red-400',
  }[status];
  const glyph = status === 'SAFE' ? '●' : status === 'WARN' ? '▲' : '✖';
  return (
    <span className={`font-mono text-[11px] font-bold whitespace-nowrap ${styles}`}>
      {glyph} {status}
    </span>
  );
}

export function DiagnosticDrawer({
  activeTab,
  onTabChange,
  motor,
  geometry,
  materials,
  res,
  powered,
  running = true,
  dolTransient = null,
  savedRuns,
  metadata,
  metrology,
  onMetrologyChange,
  onApplyMeanToGeometry,
  onSelectHubMaterial,
  onApplyRecommended,
  onMetadataChange,
  onLoadRun,
  onDeleteRun,
  onSaveRunQuick,
}: {
  activeTab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  motor: MotorInputs;
  geometry: CouplingGeometry;
  materials: MaterialSelection;
  res: AnalysisResult;
  powered: boolean;
  running?: boolean;
  dolTransient?: DolTransientSnapshot | null;
  savedRuns: SavedRun[];
  metadata: GroupMetadata;
  metrology: MetrologyState;
  onMetrologyChange: (next: MetrologyState) => void;
  onApplyMeanToGeometry: (patch: Partial<CouplingGeometry>) => void;
  onSelectHubMaterial: (hubId: string) => void;
  onApplyRecommended: () => void;
  onMetadataChange: (patch: Partial<GroupMetadata>) => void;
  onLoadRun: (run: SavedRun) => void;
  onDeleteRun: (id: string) => void;
  onSaveRunQuick: (label: string) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [quickLabel, setQuickLabel] = useState('');
  const [baselineId, setBaselineId] = useState<string>('');

  const handleCopy = (text: string, key: string) => {
    sfx.playSnapshotSave();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const frictionSlip = computeBoltClampingAndSlip(
    geometry,
    materials,
    res.torqueDesignNm,
    0.2,
    metrology.frictionMu
  );

  const tabs: { id: DrawerTab; label: string; count?: string }[] = [
    { id: 'scope', label: 'Oscilloscope' },
    { id: 'metrology', label: 'Metrology & Fits' },
    { id: 'torque', label: 'Torque Sequence' },
    { id: 'reverse', label: 'Reverse Sizing' },
    {
      id: 'validation',
      label: 'Stress & Checks',
      count: res.faultCount > 0 ? `${res.faultCount}F` : res.warnCount > 0 ? `${res.warnCount}W` : 'OK',
    },
    { id: 'equations', label: 'Worked Equations' },
    { id: 'bom', label: 'BOM & Mass' },
    { id: 'compare', label: 'Saved Runs', count: String(savedRuns.length) },
    { id: 'metadata', label: 'Group Info' },
  ];

  const baseRun =
    savedRuns.find((r) => r.id === baselineId) ?? savedRuns[0] ?? null;

  return (
    <section className="panel-plate rounded-sm overflow-hidden">
      {/* Tab Bar */}
      <div className="flex items-center overflow-x-auto bg-[#161a1c] border-b border-[#3a4146] px-2 pt-1.5 gap-1">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`px-3 py-2 text-[11px] font-mono whitespace-nowrap shrink-0 rounded-t-[2px] border-t border-x transition-colors cursor-pointer ${
                active
                  ? 'bg-[#22272a] border-[#596064] text-[#f3dc97] font-bold -mb-[1px]'
                  : 'bg-transparent border-transparent text-[#9da39a] hover:text-[#eae4d1]'
              }`}
            >
              {t.label}
              {t.count && (
                <span
                  className={`ml-1.5 text-[10px] ${
                    t.count.endsWith('F')
                      ? 'text-red-400'
                      : t.count.endsWith('W')
                        ? 'text-amber-300'
                        : 'text-[#8b9188]'
                  }`}
                >
                  [{t.count}]
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="p-4">
        {activeTab === 'scope' && (
          <Oscilloscope
            motor={motor}
            geometry={geometry}
            res={res}
            powered={powered}
            running={running}
            dolTransient={dolTransient}
          />
        )}

        {activeTab === 'reverse' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-mono text-xs font-bold text-slate-200">
                  Measured vs. Recommended Dimensions (DIN 6885-1 / ISO Protected Flange)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Recommendations solve for T_d = {res.torqueDesignNm.toFixed(1)} N·m using {motor.criterion === 'vonMises' ? 'von Mises' : 'Tresca'} criterion at target SF = {motor.targetSF.toFixed(1)}.
                </p>
              </div>
              <button
                type="button"
                onClick={onApplyRecommended}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold rounded-sm bg-[#d4a64a] text-[#14120c] hover:bg-[#e5be6b] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Apply Recommended Sizing
              </button>
            </div>
            <div className="overflow-x-auto border border-[#3a4146] rounded-sm">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-[#161a1c] text-slate-400 border-b border-[#3a4146]">
                  <tr>
                    <th className="py-2 px-3">Parameter</th>
                    <th className="py-2 px-2">Sym.</th>
                    <th className="py-2 px-3 text-right">Measured</th>
                    <th className="py-2 px-3 text-right">Recommended</th>
                    <th className="py-2 px-3 text-right">Delta %</th>
                    <th className="py-2 px-3">Verdict</th>
                    <th className="py-2 px-3">Standard Basis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2e3438] tabular-nums">
                  {res.reverseRows.map((row) => (
                    <tr key={row.symbol} className="hover:bg-white/[0.02]">
                      <td className="py-1.5 px-3 text-slate-200">{row.param}</td>
                      <td className="py-1.5 px-2 text-[#f3dc97]">{row.symbol}</td>
                      <td className="py-1.5 px-3 text-right text-slate-100">
                        {row.measured} {row.unit}
                      </td>
                      <td className="py-1.5 px-3 text-right text-emerald-300">
                        {row.recommended} {row.unit}
                      </td>
                      <td
                        className={`py-1.5 px-3 text-right ${
                          row.verdict === 'UNDERSIZED' || row.verdict === 'MISMATCH'
                            ? 'text-red-400'
                            : row.verdict === 'OVERSIZED'
                              ? 'text-amber-300'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.deltaPct >= 0 ? '+' : ''}
                        {row.deltaPct.toFixed(1)}%
                      </td>
                      <td className="py-1.5 px-3">
                        <span
                          className={`text-[10.5px] font-bold ${
                            row.verdict === 'OK'
                              ? 'text-emerald-400'
                              : row.verdict === 'OVERSIZED'
                                ? 'text-amber-300'
                                : 'text-red-400'
                          }`}
                        >
                          {row.verdict}
                        </span>
                      </td>
                      <td className="py-1.5 px-3 text-slate-400 font-sans text-[11.5px]">
                        {row.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'validation' && (
          <div className="flex flex-col gap-4">
            {/* Stress Checks Table */}
            <div>
              <h3 className="font-mono text-xs font-bold text-slate-200 mb-2">
                Component Stress & Safety Factor Summary ({motor.criterion === 'vonMises' ? 'Governing: von Mises' : 'Governing: Tresca / Max Shear'})
              </h3>
              <div className="overflow-x-auto border border-[#3a4146] rounded-sm">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="bg-[#161a1c] text-slate-400 border-b border-[#3a4146]">
                    <tr>
                      <th className="py-2 px-3">Component / Mode</th>
                      <th className="py-2 px-2">Formula</th>
                      <th className="py-2 px-3 text-right">Stress (MPa)</th>
                      <th className="py-2 px-3 text-right">SF Tresca</th>
                      <th className="py-2 px-3 text-right">SF von Mises</th>
                      <th className="py-2 px-3 text-right">Target SF</th>
                      <th className="py-2 px-3 text-right">Util. %</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2e3438] tabular-nums">
                    {res.stresses.map((s) => (
                      <tr key={s.id} className={s.status === 'FAULT' ? 'bg-red-950/20' : 'hover:bg-white/[0.02]'}>
                        <td className="py-2 px-3">
                          <div className="text-slate-100 font-semibold">{s.component} · {s.mode}</div>
                          <div className="text-[10.5px] font-sans text-slate-400">{s.note}</div>
                        </td>
                        <td className="py-2 px-2 text-[#f3dc97] text-[10.5px] whitespace-nowrap">{s.formulaLabel}</td>
                        <td className="py-2 px-3 text-right text-slate-100 font-semibold">{s.stressMpa.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right text-slate-300">{s.sfTresca.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right text-slate-300">{s.sfVonMises.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right text-slate-400">{s.targetSF.toFixed(1)}</td>
                        <td
                          className={`py-2 px-3 text-right font-semibold ${
                            s.utilizationPct > 100
                              ? 'text-red-400'
                              : s.utilizationPct > 75
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }`}
                        >
                          {s.utilizationPct.toFixed(0)}%
                        </td>
                        <td className="py-2 px-3"><StatusTag status={s.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Geometry & Collision Checks */}
            <div>
              <h3 className="font-mono text-xs font-bold text-slate-200 mb-2">
                Geometry, Wrench Clearance & Collision Checks
              </h3>
              <div className="overflow-x-auto border border-[#3a4146] rounded-sm">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="bg-[#161a1c] text-slate-400 border-b border-[#3a4146]">
                    <tr>
                      <th className="py-2 px-3">Check</th>
                      <th className="py-2 px-3 text-right">Measured</th>
                      <th className="py-2 px-3">Requirement</th>
                      <th className="py-2 px-3 text-right">Margin</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2e3438] tabular-nums">
                    {res.geometryChecks.map((g) => (
                      <tr key={g.id} className={g.status === 'FAULT' ? 'bg-red-950/20' : 'hover:bg-white/[0.02]'}>
                        <td className="py-2 px-3 text-slate-100 font-semibold">{g.name}</td>
                        <td className="py-2 px-3 text-right text-slate-200">{g.measuredLabel}</td>
                        <td className="py-2 px-3 text-[#f3dc97]">{g.requirementLabel}</td>
                        <td className={`py-2 px-3 text-right ${g.marginMm < 0 ? 'text-red-400' : 'text-emerald-300'}`}>
                          {g.marginMm >= 0 ? '+' : ''}{g.marginMm.toFixed(1)} mm
                        </td>
                        <td className="py-2 px-3"><StatusTag status={g.status} /></td>
                        <td className="py-2 px-3 text-slate-400 font-sans text-[11.5px]">{g.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Advisory Preload Friction-Grip Slip Verification */}
            <div>
              <h3 className="font-mono text-xs font-bold text-slate-200 mb-2">
                Joint Friction-Grip Slip Check (Advisory · μ = {metrology.frictionMu.toFixed(2)})
              </h3>
              <div className="overflow-x-auto border border-[#3a4146] rounded-sm">
                <table className="w-full text-left font-mono text-xs">
                  <tbody className="tabular-nums">
                    <tr className="hover:bg-white/[0.02]">
                      <td className="py-2 px-3 text-slate-100 font-semibold">
                        Flange Face Friction Grip ({frictionSlip.nBolts}×M{frictionSlip.boltDiaMm} Cl {frictionSlip.boltClassId})
                      </td>
                      <td className="py-2 px-2 text-[#f3dc97] text-[10.5px] whitespace-nowrap">
                        T_fric = μ · n · F_i · (D_bc / 2)
                      </td>
                      <td className="py-2 px-3 text-right text-emerald-300 font-semibold whitespace-nowrap">
                        {frictionSlip.frictionTorqueNm.toFixed(0)} N·m
                      </td>
                      <td className="py-2 px-3 text-right text-slate-300 whitespace-nowrap">
                        vs T_d {res.torqueDesignNm.toFixed(0)} N·m
                      </td>
                      <td className="py-2 px-3 text-right font-semibold whitespace-nowrap">
                        SF {frictionSlip.slipSF.toFixed(2)}×
                      </td>
                      <td className="py-2 px-3 text-right">
                        <StatusTag status={frictionSlip.status} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'equations' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Live substituted step-by-step equations ready to paste into your lab report or LaTeX document.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      res.equations.map((e) => `${e.title}\n  ${e.symbolic}\n  ${e.substituted}\n  = ${e.result}`).join('\n\n'),
                      'plain'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded-sm bg-[#161a1c] border border-[#495156] text-slate-200 hover:border-[#d4a64a] cursor-pointer"
                >
                  {copiedKey === 'plain' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'plain' ? 'Copied Text' : 'Copy Plain Text'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      res.equations.map((e) => `% ${e.title}\n\\[\n${e.latex}\n\\]`).join('\n\n'),
                      'latex'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded-sm bg-[#161a1c] border border-[#495156] text-[#f3dc97] hover:border-[#d4a64a] cursor-pointer"
                >
                  {copiedKey === 'latex' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'latex' ? 'Copied LaTeX' : 'Copy LaTeX'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {res.equations.map((eq, idx) => (
                <div key={idx} className="panel-recess rounded-sm p-3 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-[#d4a64a]">{eq.section}</span>
                    <span className="text-xs font-semibold text-slate-200">{eq.title}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 mt-1">{eq.symbolic}</div>
                  <div className="font-mono text-[11px] text-slate-200">{eq.substituted}</div>
                  <div className="font-mono text-xs font-bold text-emerald-300 mt-0.5 tabular-nums">
                    ⇒ {eq.result}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'bom' && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="panel-recess rounded-sm p-3">
                <div className="font-mono text-[10px] text-slate-400">Total Assembly Mass</div>
                <div className="font-mono text-xl font-bold text-[#f3dc97] tabular-nums mt-0.5">
                  {res.totalMassKg.toFixed(2)} <span className="text-xs text-slate-400">kg</span>
                </div>
              </div>
              <div className="panel-recess rounded-sm p-3">
                <div className="font-mono text-[10px] text-slate-400">Rotational Inertia J</div>
                <div className="font-mono text-xl font-bold text-slate-100 tabular-nums mt-0.5">
                  {(res.couplingInertiaKgM2 * 1000).toFixed(2)} <span className="text-xs text-slate-400">g·m²</span>
                </div>
              </div>
              <div className="panel-recess rounded-sm p-3">
                <div className="font-mono text-[10px] text-slate-400">Shroud Rim Ext.</div>
                <div className="font-mono text-xl font-bold text-slate-100 tabular-nums mt-0.5">
                  {res.shroudExtMm.toFixed(1)} <span className="text-xs text-slate-400">mm</span>
                </div>
              </div>
              <div className="panel-recess rounded-sm p-3">
                <div className="font-mono text-[10px] text-slate-400">Est. Material + Mfg.</div>
                <div className="font-mono text-xl font-bold text-emerald-300 tabular-nums mt-0.5">
                  ${res.totalCostUsd.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#3a4146] rounded-sm">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-[#161a1c] text-slate-400 border-b border-[#3a4146]">
                  <tr>
                    <th className="py-2 px-3">BOM Item</th>
                    <th className="py-2 px-3">Specification</th>
                    <th className="py-2 px-3 text-right">Qty</th>
                    <th className="py-2 px-3 text-right">Unit Mass</th>
                    <th className="py-2 px-3 text-right">Total Mass</th>
                    <th className="py-2 px-3 text-right">Est. Cost (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2e3438] tabular-nums">
                  {res.bom.map((b) => (
                    <tr key={b.item} className="hover:bg-white/[0.02]">
                      <td className="py-2 px-3 text-slate-100 font-semibold">{b.item}</td>
                      <td className="py-2 px-3 text-slate-300 font-sans text-[11.5px]">{b.spec}</td>
                      <td className="py-2 px-3 text-right text-[#f3dc97]">{b.qty}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{b.unitMassKg.toFixed(3)} kg</td>
                      <td className="py-2 px-3 text-right text-slate-100 font-semibold">{b.totalMassKg.toFixed(3)} kg</td>
                      <td className="py-2 px-3 text-right text-emerald-300">${b.estCostUsd.toFixed(2)}</td>
                    </tr>
                  ))}
                  <tr className="bg-[#161a1c] font-bold">
                    <td colSpan={4} className="py-2 px-3 text-slate-200">Total Coupling Assembly Estimate</td>
                    <td className="py-2 px-3 text-right text-[#f3dc97]">{res.totalMassKg.toFixed(3)} kg</td>
                    <td className="py-2 px-3 text-right text-emerald-300">${res.totalCostUsd.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500">
              Volumes computed analytically from hollow cylinder hub, solid flange web, protective outer rim shroud, bolt holes, and keyway cutouts using material densities. Costs are indicative educational estimates including basic CNC turning/drilling allowance.
            </p>
          </div>
        )}

        {activeTab === 'compare' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const lbl = quickLabel.trim() || `Lab Run #${savedRuns.length + 1}`;
                  onSaveRunQuick(lbl);
                  setQuickLabel('');
                }}
              >
                <input
                  type="text"
                  value={quickLabel}
                  onChange={(e) => setQuickLabel(e.target.value)}
                  placeholder="Label e.g. Bench Meas. #1"
                  className="scada-input px-2.5 py-1 text-xs w-52 font-sans"
                />
                <button
                  type="submit"
                  className="px-3 py-1 text-xs font-mono font-semibold rounded-sm bg-[#d4a64a] text-[#14120c] hover:bg-[#e5be6b] cursor-pointer whitespace-nowrap"
                >
                  + Snapshot Current Run
                </button>
              </form>
              {savedRuns.length > 0 && (
                <div className="flex items-center gap-2">
                  <label className="font-mono text-[10.5px] text-slate-400 flex items-center gap-1.5">
                    Baseline:
                    <select
                      value={baseRun?.id ?? ''}
                      onChange={(e) => {
                        sfx.playSelectChange();
                        setBaselineId(e.target.value);
                      }}
                      className="scada-input px-2 py-1 text-[11px]"
                    >
                      {savedRuns.map((r) => (
                        <option key={r.id} value={r.id}>{r.label}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      sfx.playPrintPaper();
                      triggerDownload(buildComparisonCsv(savedRuns), 'coupling_run_comparison.csv', 'text/csv;charset=utf-8');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono rounded-sm bg-[#161a1c] border border-[#495156] text-slate-200 hover:border-[#d4a64a] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Comparison CSV
                  </button>
                </div>
              )}
            </div>

            {savedRuns.length === 0 ? (
              <div className="panel-recess rounded-sm py-8 text-center text-slate-400 text-xs">
                No saved lab runs yet. Snapshot your current measured configuration, then modify or auto-size to compare runs side by side (persisted locally in your browser).
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#3a4146] rounded-sm">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead className="bg-[#161a1c] text-slate-400 border-b border-[#3a4146]">
                    <tr>
                      <th className="py-2 px-3 sticky left-0 bg-[#161a1c]">Metric</th>
                      {savedRuns.map((run) => (
                        <th key={run.id} className="py-2 px-3 min-w-[165px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-100 truncate max-w-[130px]" title={run.label}>
                              {run.label}
                            </span>
                            {baseRun?.id === run.id && (
                              <span className="text-[9px] text-[#f3dc97]">BASE</span>
                            )}
                          </div>
                          <div className="text-[10px] font-normal text-slate-500 mt-0.5">{run.timestamp}</div>
                          <div className="flex items-center gap-2 mt-1.5">
                            <button
                              type="button"
                              onClick={() => onLoadRun(run)}
                              className="inline-flex items-center gap-1 text-[10px] text-[#f3dc97] hover:text-[#fef3c7] cursor-pointer"
                            >
                              <Upload className="w-3 h-3" /> Load
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRun(run.id)}
                              className="inline-flex items-center gap-1 text-[10px] text-red-400 hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" /> Remove
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2e3438]">
                    {[
                      { label: 'Overall Verdict', render: (r: SavedRun) => <StatusTag status={r.summary.status} /> },
                      { label: 'Output Power (kW)', val: (r: SavedRun) => r.summary.powerOutKw, fmt: (v: number) => v.toFixed(2) },
                      { label: 'Speed (rpm)', val: (r: SavedRun) => r.summary.speedRpm, fmt: (v: number) => v.toFixed(0) },
                      { label: 'Design Torque Td (N·m)', val: (r: SavedRun) => r.summary.torqueDesignNm, fmt: (v: number) => v.toFixed(1) },
                      { label: 'Shaft Ød / Hub Ødh (mm)', render: (r: SavedRun) => `${r.geometry.d} / ${r.geometry.dh}` },
                      { label: 'Dbc / Do / tf (mm)', render: (r: SavedRun) => `${r.geometry.Dbc} / ${r.geometry.Do} / ${r.geometry.tf}` },
                      { label: 'Bolts', render: (r: SavedRun) => `${r.geometry.n}×M${r.geometry.db}` },
                      { label: 'Min Safety Factor', val: (r: SavedRun) => r.summary.minSF, fmt: (v: number) => v.toFixed(2) },
                      { label: 'Governing Mode', render: (r: SavedRun) => <span className="text-[10.5px] text-slate-300">{r.summary.governingComponent}</span> },
                      { label: 'Shaft Shear τ (MPa)', val: (r: SavedRun) => r.summary.shaftTauMpa, fmt: (v: number) => v.toFixed(1) },
                      { label: 'Key Shear τ (MPa)', val: (r: SavedRun) => r.summary.keyTauMpa, fmt: (v: number) => v.toFixed(1) },
                      { label: 'Bolt Shear τ (MPa)', val: (r: SavedRun) => r.summary.boltTauMpa, fmt: (v: number) => v.toFixed(1) },
                      { label: 'Collisions', render: (r: SavedRun) => <span className={r.summary.collisionCount > 0 ? 'text-red-400 font-bold' : 'text-emerald-400'}>{r.summary.collisionCount}</span> },
                      { label: 'Assembly Mass (kg)', val: (r: SavedRun) => r.summary.totalMassKg, fmt: (v: number) => v.toFixed(2) },
                      { label: 'Est. Cost (USD)', val: (r: SavedRun) => r.summary.estCostUsd, fmt: (v: number) => `$${v.toFixed(2)}` },
                    ].map((row) => (
                      <tr key={row.label} className="hover:bg-white/[0.02]">
                        <td className="py-1.5 px-3 text-[#ded9c8] sticky left-0 bg-[#1f2427]">{row.label}</td>
                        {savedRuns.map((run) => {
                          if (row.render) {
                            return <td key={run.id} className="py-1.5 px-3 text-slate-100">{row.render(run)}</td>;
                          }
                          const v = row.val!(run);
                          const bv = baseRun ? row.val!(baseRun) : v;
                          const showDelta = baseRun && baseRun.id !== run.id && bv !== 0;
                          const pct = showDelta ? ((v - bv) / bv) * 100 : 0;
                          return (
                            <td key={run.id} className="py-1.5 px-3 text-slate-100">
                              <span>{row.fmt!(v)}</span>
                              {showDelta && (
                                <span className="ml-1.5 text-[10px] text-slate-400">
                                  ({pct >= 0 ? '+' : ''}{pct.toFixed(1)}%)
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'metrology' && (
          <MetrologyFitsPanel
            geometry={geometry}
            materials={materials}
            res={res}
            metrology={metrology}
            onChange={onMetrologyChange}
            onApplyMeanToGeometry={onApplyMeanToGeometry}
            onSelectHubMaterial={onSelectHubMaterial}
          />
        )}

        {activeTab === 'torque' && (
          <TorqueSequencePanel
            geometry={geometry}
            materials={materials}
            torqueDesignNm={res.torqueDesignNm}
            frictionMu={metrology.frictionMu}
            powered={powered}
          />
        )}

        {activeTab === 'metadata' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { key: 'university', label: 'University / Faculty' },
              { key: 'course', label: 'Course Code & Title' },
              { key: 'assignmentTitle', label: 'Assignment Title' },
              { key: 'groupNumber', label: 'Group Number' },
              { key: 'students', label: 'Student Names & IDs' },
              { key: 'instructor', label: 'Instructor / TA' },
              { key: 'labDate', label: 'Lab Date', type: 'date' },
              { key: 'sampleId', label: 'Coupling Sample ID' },
            ].map((f) => (
              <label key={f.key} className="flex flex-col gap-1">
                <span className="font-mono text-[10.5px] text-slate-400">{f.label}</span>
                <input
                  type={f.type ?? 'text'}
                  value={metadata[f.key as keyof GroupMetadata]}
                  onChange={(e) => {
                    sfx.playTypingTick();
                    onMetadataChange({ [f.key]: e.target.value });
                  }}
                  className="scada-input px-2.5 py-1.5 text-xs font-sans"
                />
              </label>
            ))}
            <label className="flex flex-col gap-1 md:col-span-2 lg:col-span-3">
              <span className="font-mono text-[10.5px] text-slate-400">Measurement Notes & Assumptions</span>
              <textarea
                rows={3}
                value={metadata.notes}
                onChange={(e) => {
                  sfx.playTypingTick();
                  onMetadataChange({ notes: e.target.value });
                }}
                className="scada-input px-2.5 py-1.5 text-xs font-sans resize-y"
              />
            </label>
          </div>
        )}
      </div>
    </section>
  );
}
