import React from 'react';
import type { AppState, SavedRun } from '../engineering/data';
import type { AnalysisResult } from '../engineering/solver';
import { CouplingCrossSectionSvg, CouplingEndViewSvg } from './CouplingSchematics';

/** Dedicated clean light-paper engineering report layout rendered only during print / PDF export */
export function PrintReport({
  state,
  res,
  savedRuns,
}: {
  state: AppState;
  res: AnalysisResult;
  savedRuns: SavedRun[];
}) {
  const { metadata, motor, geometry } = state;

  return (
    <div className="print-only-report font-sans text-slate-900">
      {/* Header Title Block */}
      <div className="border-b-2 border-slate-900 pb-3 mb-4 flex justify-between items-start gap-4">
        <div>
          <div className="text-[10pt] font-bold uppercase tracking-wider text-slate-600">
            {metadata.university}
          </div>
          <h1 className="text-[18pt] font-bold text-slate-900 mt-0.5 leading-tight">
            {metadata.assignmentTitle}
          </h1>
          <div className="text-[10pt] text-slate-700 mt-0.5">{metadata.course}</div>
        </div>
        <div className="text-right text-[9pt] font-mono border border-slate-400 px-3 py-2 shrink-0">
          <div><strong>Group:</strong> {metadata.groupNumber}</div>
          <div><strong>Sample:</strong> {metadata.sampleId}</div>
          <div><strong>Date:</strong> {metadata.labDate}</div>
          <div><strong>Verdict:</strong> {res.overallStatus} (SF {res.minSF.toFixed(2)})</div>
        </div>
      </div>

      {/* Group Metadata Strip */}
      <div className="grid grid-cols-2 gap-3 text-[9pt] border border-slate-300 bg-slate-50 p-2.5 mb-4">
        <div><strong>Students:</strong> {metadata.students}</div>
        <div><strong>Instructor:</strong> {metadata.instructor}</div>
        <div className="col-span-2"><strong>Notes:</strong> {metadata.notes}</div>
      </div>

      {/* Executive Summary KPIs */}
      <div className="grid grid-cols-4 gap-2 mb-4 font-mono text-[9pt]">
        {[
          { k: 'Output Power', v: `${res.powerOutKw.toFixed(2)} kW` },
          { k: 'Speed', v: `${res.speedRpm.toFixed(0)} rpm` },
          { k: 'Nominal / Design Torque', v: `${res.torqueNomNm.toFixed(1)} / ${res.torqueDesignNm.toFixed(1)} N·m` },
          { k: 'Twist Angle', v: `${res.twistDeg.toFixed(3)}° (${res.twistDegPerM.toFixed(2)}°/m)` },
          { k: 'Criterion / Ks', v: `${motor.criterion === 'vonMises' ? 'von Mises' : 'Tresca'} · Ks=${motor.serviceFactor.toFixed(2)}` },
          { k: 'Governing Component', v: `${res.governingCheck.component} (${res.governingCheck.mode})` },
          { k: 'Total Mass', v: `${res.totalMassKg.toFixed(2)} kg` },
          { k: 'DIN 6885-1 Key', v: `${res.activeKey.b}×${res.activeKey.h}×${geometry.Lk} mm` },
        ].map((item) => (
          <div key={item.k} className="border border-slate-300 p-2">
            <div className="text-[7.5pt] text-slate-600">{item.k}</div>
            <div className="font-bold text-slate-900 mt-0.5">{item.v}</div>
          </div>
        ))}
      </div>

      {/* Dual Vector Schematics */}
      <div className="grid grid-cols-5 gap-3 mb-4 print-avoid-break">
        <div className="col-span-3" data-pdf-svg="cross-section">
          <CouplingCrossSectionSvg geometry={geometry} res={res} powered printMode />
        </div>
        <div className="col-span-2" data-pdf-svg="end-view">
          <CouplingEndViewSvg geometry={geometry} res={res} powered printMode />
        </div>
      </div>

      {/* Stress & Safety Summary */}
      <h2 className="text-[11pt] font-bold border-b border-slate-400 pb-1 mb-2">
        1. Stress & Safety Factor Analysis
      </h2>
      <table className="w-full text-[8.5pt] font-mono border-collapse mb-4">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 p-1.5 text-left">Component / Mode</th>
            <th className="border border-slate-300 p-1.5 text-left">Formula</th>
            <th className="border border-slate-300 p-1.5 text-right">Stress (MPa)</th>
            <th className="border border-slate-300 p-1.5 text-right">SF Tresca</th>
            <th className="border border-slate-300 p-1.5 text-right">SF vM</th>
            <th className="border border-slate-300 p-1.5 text-left">Status</th>
          </tr>
        </thead>
        <tbody>
          {res.stresses.map((s) => (
            <tr key={s.id}>
              <td className="border border-slate-300 p-1.5">{s.component} · {s.mode}</td>
              <td className="border border-slate-300 p-1.5">{s.formulaLabel}</td>
              <td className="border border-slate-300 p-1.5 text-right">{s.stressMpa.toFixed(2)}</td>
              <td className="border border-slate-300 p-1.5 text-right">{s.sfTresca.toFixed(2)}</td>
              <td className="border border-slate-300 p-1.5 text-right">{s.sfVonMises.toFixed(2)}</td>
              <td className="border border-slate-300 p-1.5 font-bold">{s.status}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Geometry & Reverse Sizing */}
      <div className="print-page-break" />
      <h2 className="text-[11pt] font-bold border-b border-slate-400 pb-1 mb-2">
        2. Reverse-Sizing Comparison (Measured vs. Recommended)
      </h2>
      <table className="w-full text-[8.5pt] font-mono border-collapse mb-4">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 p-1.5 text-left">Parameter</th>
            <th className="border border-slate-300 p-1.5 text-right">Measured</th>
            <th className="border border-slate-300 p-1.5 text-right">Recommended</th>
            <th className="border border-slate-300 p-1.5 text-right">Delta %</th>
            <th className="border border-slate-300 p-1.5 text-left">Verdict</th>
          </tr>
        </thead>
        <tbody>
          {res.reverseRows.map((r) => (
            <tr key={r.symbol}>
              <td className="border border-slate-300 p-1.5">{r.param} ({r.symbol})</td>
              <td className="border border-slate-300 p-1.5 text-right">{r.measured} {r.unit}</td>
              <td className="border border-slate-300 p-1.5 text-right">{r.recommended} {r.unit}</td>
              <td className="border border-slate-300 p-1.5 text-right">{r.deltaPct >= 0 ? '+' : ''}{r.deltaPct.toFixed(1)}%</td>
              <td className="border border-slate-300 p-1.5 font-bold">{r.verdict}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="text-[11pt] font-bold border-b border-slate-400 pb-1 mb-2">
        3. Geometry & Clearance Validation Checks
      </h2>
      <table className="w-full text-[8.5pt] font-mono border-collapse mb-4">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 p-1.5 text-left">Check</th>
            <th className="border border-slate-300 p-1.5 text-right">Measured</th>
            <th className="border border-slate-300 p-1.5 text-left">Requirement</th>
            <th className="border border-slate-300 p-1.5 text-left">Status</th>
          </tr>
        </thead>
        <tbody>
          {res.geometryChecks.map((g) => (
            <tr key={g.id}>
              <td className="border border-slate-300 p-1.5">{g.name}</td>
              <td className="border border-slate-300 p-1.5 text-right">{g.measuredLabel}</td>
              <td className="border border-slate-300 p-1.5">{g.requirementLabel}</td>
              <td className="border border-slate-300 p-1.5 font-bold">{g.status}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="text-[11pt] font-bold border-b border-slate-400 pb-1 mb-2">
        4. Worked Equations (Substituted Values)
      </h2>
      <div className="grid grid-cols-1 gap-2 mb-4">
        {res.equations.map((eq, i) => (
          <div key={i} className="border border-slate-300 p-2 font-mono text-[8.5pt] print-avoid-break">
            <div className="font-bold text-slate-900">{eq.section} — {eq.title}</div>
            <div className="text-slate-600">{eq.symbolic}</div>
            <div>{eq.substituted}</div>
            <div className="font-bold mt-0.5">⇒ {eq.result}</div>
          </div>
        ))}
      </div>

      <h2 className="text-[11pt] font-bold border-b border-slate-400 pb-1 mb-2">
        5. Bill of Materials & Mass Estimate
      </h2>
      <table className="w-full text-[8.5pt] font-mono border-collapse mb-4">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 p-1.5 text-left">Item</th>
            <th className="border border-slate-300 p-1.5 text-left">Specification</th>
            <th className="border border-slate-300 p-1.5 text-right">Qty</th>
            <th className="border border-slate-300 p-1.5 text-right">Total Mass</th>
            <th className="border border-slate-300 p-1.5 text-right">Est. Cost</th>
          </tr>
        </thead>
        <tbody>
          {res.bom.map((b) => (
            <tr key={b.item}>
              <td className="border border-slate-300 p-1.5">{b.item}</td>
              <td className="border border-slate-300 p-1.5">{b.spec}</td>
              <td className="border border-slate-300 p-1.5 text-right">{b.qty}</td>
              <td className="border border-slate-300 p-1.5 text-right">{b.totalMassKg.toFixed(3)} kg</td>
              <td className="border border-slate-300 p-1.5 text-right">${b.estCostUsd.toFixed(2)}</td>
            </tr>
          ))}
          <tr className="bg-slate-100 font-bold">
            <td colSpan={3} className="border border-slate-300 p-1.5">Total Assembly Estimate</td>
            <td className="border border-slate-300 p-1.5 text-right">{res.totalMassKg.toFixed(3)} kg</td>
            <td className="border border-slate-300 p-1.5 text-right">${res.totalCostUsd.toFixed(2)}</td>
          </tr>
        </tbody>
      </table>

      {savedRuns.length > 0 && (
        <div className="print-avoid-break">
          <h2 className="text-[11pt] font-bold border-b border-slate-400 pb-1 mb-2">
            6. Saved Lab Run Comparison
          </h2>
          <table className="w-full text-[8pt] font-mono border-collapse">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 p-1.5 text-left">Run Label</th>
                <th className="border border-slate-300 p-1.5 text-right">Td (N·m)</th>
                <th className="border border-slate-300 p-1.5 text-left">Geometry</th>
                <th className="border border-slate-300 p-1.5 text-right">Min SF</th>
                <th className="border border-slate-300 p-1.5 text-right">Mass (kg)</th>
                <th className="border border-slate-300 p-1.5 text-left">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {savedRuns.map((r) => (
                <tr key={r.id}>
                  <td className="border border-slate-300 p-1.5">{r.label}</td>
                  <td className="border border-slate-300 p-1.5 text-right">{r.summary.torqueDesignNm.toFixed(1)}</td>
                  <td className="border border-slate-300 p-1.5">d={r.geometry.d}, dh={r.geometry.dh}, {r.geometry.n}×M{r.geometry.db}</td>
                  <td className="border border-slate-300 p-1.5 text-right">{r.summary.minSF.toFixed(2)}</td>
                  <td className="border border-slate-300 p-1.5 text-right">{r.summary.totalMassKg.toFixed(2)}</td>
                  <td className="border border-slate-300 p-1.5 font-bold">{r.summary.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
