import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Undo2 } from 'lucide-react';
import {
  BOLT_MATERIALS,
  HUB_MATERIALS,
  ISO_METRIC_BOLTS,
  SERVICE_CLASSES,
  SHAFT_MATERIALS,
  type CouplingGeometry,
  type MaterialSelection,
  type MotorInputs,
} from '../engineering/data';
import type { AnalysisResult } from '../engineering/solver';
import { ChromeToggleSwitch, RotarySelectorSwitch } from './CabinetPrimitives';
import { sfx } from '../utils/sfxEngine';

/** Controlled number input that allows clearing/typing decimals smoothly before clamping on blur */
function FieldRow({
  label,
  unit,
  value,
  min,
  max,
  step = 1,
  onChange,
  slider = false,
  disabled = false,
}: {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (val: number) => void;
  slider?: boolean;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(Number.isFinite(value) ? String(value) : '0');
    }
  }, [value, focused]);

  const commit = (raw: string) => {
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    onChange(clamped);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] text-[#ded9c8] truncate">{label}</label>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            value={focused ? draft : Number.isFinite(value) ? value : 0}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            onFocus={() => {
              setFocused(true);
              setDraft(String(value));
            }}
            onChange={(e) => {
              setDraft(e.target.value);
              const parsed = parseFloat(e.target.value);
              if (Number.isFinite(parsed) && parsed > 0) {
                onChange(Math.max(min, Math.min(max, parsed)));
              }
            }}
            onBlur={(e) => {
              setFocused(false);
              commit(e.target.value);
              sfx.playTypingTick();
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Enter') {
                sfx.playTypingTick();
              }
            }}
            className="scada-input w-[74px] px-1.5 py-0.5 text-right text-[11px]"
          />
          {unit && <span className="font-mono text-[10px] text-[#9b9e93] w-7">{unit}</span>}
        </div>
      </div>
      {slider && (
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={Math.max(min, Math.min(max, Number.isFinite(value) ? value : min))}
          onChange={(e) => {
            const next = parseFloat(e.target.value);
            onChange(next);
            const norm = max > min ? (next - min) / (max - min) : 0;
            sfx.playSliderTick(norm);
          }}
          className="scada-slider"
        />
      )}
    </div>
  );
}

function SectionGroup({
  title,
  defaultOpen = true,
  badge,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  badge?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-[#343b3f] last:border-b-0">
      <button
        type="button"
        onClick={() => {
          sfx.playLatchLock();
          setOpen((o) => !o);
        }}
        className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wide text-[#eae4d1]">
          {open ? <ChevronDown className="w-3.5 h-3.5 text-[#d4a64a]" /> : <ChevronRight className="w-3.5 h-3.5 text-[#7f8680]" />}
          {title}
        </span>
        {badge && <span className="font-mono text-[10px] text-[#d4a64a]">{badge}</span>}
      </button>
      {open && <div className="px-3 pb-3 pt-1 flex flex-col gap-2.5">{children}</div>}
    </div>
  );
}

export function ControlRack({
  motor,
  geometry,
  materials,
  res,
  canUndo,
  onMotorChange,
  onGeometryChange,
  onMaterialsChange,
  onApplyRecommended,
  onUndoGeometry,
}: {
  motor: MotorInputs;
  geometry: CouplingGeometry;
  materials: MaterialSelection;
  res: AnalysisResult;
  canUndo: boolean;
  onMotorChange: (patch: Partial<MotorInputs>) => void;
  onGeometryChange: (patch: Partial<CouplingGeometry>) => void;
  onMaterialsChange: (patch: Partial<MaterialSelection>) => void;
  onApplyRecommended: () => void;
  onUndoGeometry: () => void;
}) {
  return (
    <aside className="panel-plate rounded-[3px] flex flex-col overflow-hidden">
      <div className="px-3 py-2 bg-[#161a1c] border-b border-[#3c4347] flex items-center justify-between gap-2">
        <span className="dymo-label px-1.5 py-0.5 rounded-[1px] font-mono text-[10px] font-bold text-[#e5dec8]">
          CONTROL RACK
        </span>
        <div className="flex items-center gap-1.5">
          {canUndo && (
            <button
              type="button"
              onClick={onUndoGeometry}
              title="Undo last auto-size change"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded-[2px] bg-[#1f2528] border border-[#4a5256] text-[#e5dec8] hover:border-[#d4a64a] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-3 h-3" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={onApplyRecommended}
            title="Snap all dimensions to DIN 6885-1 / ISO recommended sizing"
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-bold rounded-[2px] bg-[#d4a64a]/20 border border-[#d4a64a]/70 text-[#f3dc97] hover:bg-[#d4a64a]/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            Auto-Size
          </button>
        </div>
      </div>

      {/* Motor & Load Inputs */}
      <SectionGroup title="01. Drive & Load" badge={motor.mode === 'ac3' ? '3Φ AC' : 'MECH'}>
        <RotarySelectorSwitch
          label="INPUT MODE"
          leftLabel="MECH"
          rightLabel="3Φ AC"
          value={motor.mode}
          leftValue="mech"
          rightValue="ac3"
          onChange={(val) => {
            sfx.playRotaryDetent();
            onMotorChange({ mode: val as 'mech' | 'ac3' });
          }}
        />

        {motor.mode === 'mech' ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#ded9c8]">Unit & Power Basis</span>
              <div className="flex items-center gap-1.5">
                <select
                  value={motor.powerUnit}
                  onChange={(e) => {
                    sfx.playSelectChange();
                    onMotorChange({ powerUnit: e.target.value as 'kW' | 'HP' });
                  }}
                  className="scada-input px-1.5 py-0.5 text-[10px]"
                >
                  <option value="kW">kW</option>
                  <option value="HP">HP</option>
                </select>
                <ChromeToggleSwitch
                  label=""
                  checked={motor.powerIsInput}
                  onLabel="P_IN"
                  offLabel="P_OUT"
                  onChange={(next) => {
                    sfx.playToggleSnap(next);
                    onMotorChange({ powerIsInput: next });
                  }}
                />
              </div>
            </div>
            <FieldRow
              label={`Motor Power (${motor.powerIsInput ? 'Input' : 'Shaft Out'})`}
              unit={motor.powerUnit}
              value={motor.powerValue}
              min={0.5}
              max={500}
              step={0.5}
              slider
              onChange={(v) => onMotorChange({ powerValue: v })}
            />
            <FieldRow
              label="Shaft Speed N"
              unit="rpm"
              value={motor.speedRpm}
              min={150}
              max={3600}
              step={10}
              slider
              onChange={(v) => onMotorChange({ speedRpm: v })}
            />
          </>
        ) : (
          <>
            <FieldRow
              label="Line Voltage V_L"
              unit="V"
              value={motor.voltageV}
              min={110}
              max={690}
              step={5}
              onChange={(v) => onMotorChange({ voltageV: v })}
            />
            <FieldRow
              label="Line Current I_L"
              unit="A"
              value={motor.currentA}
              min={1}
              max={400}
              step={0.5}
              slider
              onChange={(v) => onMotorChange({ currentA: v })}
            />
            <FieldRow
              label="Power Factor cosφ"
              unit=""
              value={motor.powerFactor}
              min={0.3}
              max={1.0}
              step={0.01}
              slider
              onChange={(v) => onMotorChange({ powerFactor: v })}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-[#a1a49a]">Freq (Hz)</span>
                <select
                  value={motor.frequencyHz}
                  onChange={(e) => {
                    sfx.playSelectChange();
                    onMotorChange({ frequencyHz: Number(e.target.value) });
                  }}
                  className="scada-input px-1.5 py-1 text-[11px]"
                >
                  <option value={50}>50 Hz</option>
                  <option value={60}>60 Hz</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-[#a1a49a]">Poles (p)</span>
                <select
                  value={motor.poles}
                  onChange={(e) => {
                    sfx.playSelectChange();
                    onMotorChange({ poles: Number(e.target.value) });
                  }}
                  className="scada-input px-1.5 py-1 text-[11px]"
                >
                  {[2, 4, 6, 8, 10, 12].map((p) => (
                    <option key={p} value={p}>{p} poles</option>
                  ))}
                </select>
              </label>
            </div>
            <FieldRow
              label="Rotor Slip s"
              unit="%"
              value={motor.slipPct}
              min={0.1}
              max={15}
              step={0.1}
              onChange={(v) => onMotorChange({ slipPct: v })}
            />
          </>
        )}

        <FieldRow
          label="Efficiency η"
          unit="%"
          value={motor.efficiencyPct}
          min={40}
          max={100}
          step={0.5}
          onChange={(v) => onMotorChange({ efficiencyPct: v })}
        />

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-[#ded9c8]">Load Shock Class (K_s)</span>
          <select
            value={
              SERVICE_CLASSES.find((sc) => Math.abs(sc.ks - motor.serviceFactor) < 0.01)?.ks ?? 'custom'
            }
            onChange={(e) => {
              sfx.playSelectChange();
              if (e.target.value !== 'custom') {
                onMotorChange({ serviceFactor: parseFloat(e.target.value) });
              }
            }}
            className="scada-input px-2 py-1 text-[11px]"
          >
            {SERVICE_CLASSES.map((sc) => (
              <option key={sc.label} value={sc.ks}>
                {sc.label} (K_s = {sc.ks.toFixed(2)})
              </option>
            ))}
            <option value="custom">Custom K_s ({motor.serviceFactor.toFixed(2)})</option>
          </select>
        </label>
        <FieldRow
          label="Service Factor K_s"
          unit="×"
          value={motor.serviceFactor}
          min={1.0}
          max={3.0}
          step={0.05}
          onChange={(v) => onMotorChange({ serviceFactor: v })}
        />
      </SectionGroup>

      {/* Failure Criterion & Target SF */}
      <SectionGroup title="02. Failure Criterion" badge={motor.criterion === 'vonMises' ? 'vM' : 'TRESCA'}>
        <RotarySelectorSwitch
          label="GOVERNING RULE"
          leftLabel="TRESCA"
          rightLabel="VON MISES"
          value={motor.criterion}
          leftValue="tresca"
          rightValue="vonMises"
          onChange={(val) => {
            sfx.playRotaryDetent();
            onMotorChange({ criterion: val as 'tresca' | 'vonMises' });
          }}
        />
        <FieldRow
          label="Target Ductile SF"
          unit=""
          value={motor.targetSF}
          min={1.2}
          max={5.0}
          step={0.1}
          onChange={(v) => onMotorChange({ targetSF: v })}
        />
      </SectionGroup>

      {/* Materials */}
      <SectionGroup title="03. Engineering Materials">
        <label className="flex flex-col gap-1">
          <span className="text-[10.5px] text-[#ded9c8]">Shaft Material</span>
          <select
            value={materials.shaftId}
            onChange={(e) => {
              sfx.playSelectChange();
              onMaterialsChange({ shaftId: e.target.value });
            }}
            className="scada-input px-2 py-1 text-[11px]"
          >
            {SHAFT_MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (Sy {m.sy} MPa)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10.5px] text-[#ded9c8]">Parallel Key Material</span>
          <select
            value={materials.keyId}
            onChange={(e) => {
              sfx.playSelectChange();
              onMaterialsChange({ keyId: e.target.value });
            }}
            className="scada-input px-2 py-1 text-[11px]"
          >
            {SHAFT_MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (Sy {m.sy} MPa)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10.5px] text-[#ded9c8]">Hub & Flange Material</span>
          <select
            value={materials.hubId}
            onChange={(e) => {
              sfx.playSelectChange();
              onMaterialsChange({ hubId: e.target.value });
            }}
            className="scada-input px-2 py-1 text-[11px]"
          >
            {HUB_MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.brittle ? `Sut ${m.sut}` : `Sy ${m.sy}`} MPa)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10.5px] text-[#ded9c8]">Bolt Property Class</span>
          <select
            value={materials.boltId}
            onChange={(e) => {
              sfx.playSelectChange();
              onMaterialsChange({ boltId: e.target.value });
            }}
            className="scada-input px-2 py-1 text-[11px]"
          >
            {BOLT_MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (Sy {m.sy} MPa)
              </option>
            ))}
          </select>
        </label>
      </SectionGroup>

      {/* Measured Coupling Geometry */}
      <SectionGroup title="04. Measured Geometry" badge="mm">
        <FieldRow
          label="Shaft Diameter d"
          unit="mm"
          value={geometry.d}
          min={10}
          max={150}
          step={1}
          slider
          onChange={(v) => onGeometryChange({ d: v })}
        />
        <FieldRow
          label="Hub Outer Dia. dh"
          unit="mm"
          value={geometry.dh}
          min={20}
          max={320}
          step={1}
          onChange={(v) => onGeometryChange({ dh: v })}
        />
        <FieldRow
          label="Hub Length (half) lh"
          unit="mm"
          value={geometry.lh}
          min={15}
          max={260}
          step={1}
          onChange={(v) => onGeometryChange({ lh: v })}
        />
        <FieldRow
          label="Bolt Circle Dia. Dbc"
          unit="mm"
          value={geometry.Dbc}
          min={30}
          max={480}
          step={1}
          onChange={(v) => onGeometryChange({ Dbc: v })}
        />
        <FieldRow
          label="Flange Outer Dia. Do"
          unit="mm"
          value={geometry.Do}
          min={45}
          max={640}
          step={1}
          onChange={(v) => onGeometryChange({ Do: v })}
        />
        <div className="grid grid-cols-2 gap-2">
          <FieldRow
            label="Web tf"
            unit="mm"
            value={geometry.tf}
            min={5}
            max={90}
            step={0.5}
            onChange={(v) => onGeometryChange({ tf: v })}
          />
          <FieldRow
            label="Shroud ts"
            unit="mm"
            value={geometry.ts}
            min={3}
            max={50}
            step={0.5}
            onChange={(v) => onGeometryChange({ ts: v })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] text-[#ded9c8]">Bolt Count n</span>
            <select
              value={geometry.n}
              onChange={(e) => {
                sfx.playSelectChange();
                onGeometryChange({ n: Number(e.target.value) });
              }}
              className="scada-input px-2 py-1 text-[11px]"
            >
              {[3, 4, 6, 8, 10, 12].map((cnt) => (
                <option key={cnt} value={cnt}>{cnt} bolts</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] text-[#ded9c8]">ISO Bolt db</span>
            <select
              value={geometry.db}
              onChange={(e) => {
                sfx.playSelectChange();
                onGeometryChange({ db: Number(e.target.value) });
              }}
              className="scada-input px-2 py-1 text-[11px]"
            >
              {ISO_METRIC_BOLTS.map((b) => (
                <option key={b} value={b}>M{b}</option>
              ))}
            </select>
          </label>
        </div>
        <FieldRow
          label="Key Engagement Lk"
          unit="mm"
          value={geometry.Lk}
          min={8}
          max={250}
          step={1}
          onChange={(v) => onGeometryChange({ Lk: v })}
        />
        <FieldRow
          label="Shaft Span (for θ)"
          unit="mm"
          value={geometry.shaftSpanMm}
          min={100}
          max={3000}
          step={50}
          onChange={(v) => onGeometryChange({ shaftSpanMm: v })}
        />

        {/* DIN 6885-1 Key Selector with Toggle Switch & Shop Inspection Callout */}
        <div className="mt-1 p-2 rounded-[2px] bg-[#14181a] border border-[#363d41] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] text-[#eae4d1]">
              Key {res.activeKey.b}×{res.activeKey.h}
            </span>
            <ChromeToggleSwitch
              label="DIN 6885"
              checked={geometry.autoKey}
              onLabel="AUTO"
              offLabel="MAN."
              onChange={(next) => {
                sfx.playToggleSnap(next);
                onGeometryChange({
                  autoKey: next,
                  keyB: res.stdKey.b,
                  keyH: res.stdKey.h,
                  keyT1: res.stdKey.t1,
                  keyT2: res.stdKey.t2,
                });
              }}
            />
          </div>
          {!geometry.autoKey ? (
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Width b" unit="mm" value={geometry.keyB} min={2} max={45} step={1} onChange={(v) => onGeometryChange({ keyB: v })} />
              <FieldRow label="Height h" unit="mm" value={geometry.keyH} min={2} max={32} step={1} onChange={(v) => onGeometryChange({ keyH: v })} />
              <FieldRow label="Shaft t₁" unit="mm" value={geometry.keyT1} min={0.5} max={20} step={0.1} onChange={(v) => onGeometryChange({ keyT1: v })} />
              <FieldRow label="Hub t₂" unit="mm" value={geometry.keyT2} min={0.5} max={18} step={0.1} onChange={(v) => onGeometryChange({ keyT2: v })} />
            </div>
          ) : (
            <div className="font-mono text-[10px] text-[#a1a49a] leading-relaxed">
              Std Ø{res.stdKey.dMin}–{res.stdKey.dMax} · t₁={res.stdKey.t1} · t₂={res.stdKey.t2} mm
            </div>
          )}
          <div className="font-mono text-[10px] text-[#6ee7b7] border-t border-[#293135] pt-1.5">
            Caliper check: d−t₁ = {(geometry.d - res.activeKey.t1).toFixed(1)} · d+t₂ = {(geometry.d + res.activeKey.t2).toFixed(1)} mm
          </div>
        </div>
      </SectionGroup>
    </aside>
  );
}
