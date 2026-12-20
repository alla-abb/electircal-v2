import React from 'react';
import { Bell, RotateCcw, SlidersHorizontal, Volume2, X, Zap } from 'lucide-react';
import {
  DEFAULT_AUDIO_SETTINGS,
  sfx,
  type AudioSettings,
} from '../utils/sfxEngine';
import { BrassRivet } from './CabinetPrimitives';

interface AudioSliderProps {
  label: string;
  valueLabel: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}

function AudioFader({
  label,
  valueLabel,
  hint,
  value,
  min,
  max,
  step,
  onChange,
}: AudioSliderProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10.5px] font-bold tracking-wide text-[#ece6d5]">
          {label}
        </span>
        <span className="lcd-screen px-1.5 py-0.5 rounded-[2px] font-mono text-[10.5px] font-bold text-[#5cf2b9] tabular-nums min-w-[68px] text-right">
          {valueLabel}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const next = parseFloat(e.target.value);
          onChange(next);
          const nextNorm = max > min ? (next - min) / (max - min) : 0;
          sfx.playSliderTick(nextNorm);
        }}
        className="scada-slider"
        aria-label={label}
      />
      <span className="text-[10px] text-[#9b9f95] leading-snug">{hint}</span>
    </div>
  );
}

export function AudioSettingsOverlay({
  settings,
  motorFreqHz,
  onChange,
  onClose,
}: {
  settings: AudioSettings;
  motorFreqHz: number;
  onChange: (patch: Partial<AudioSettings>) => void;
  onClose: () => void;
}) {
  const isDefault =
    Math.abs(settings.masterVolume - DEFAULT_AUDIO_SETTINGS.masterVolume) < 0.01 &&
    Math.abs(settings.humVolume - DEFAULT_AUDIO_SETTINGS.humVolume) < 0.01 &&
    Math.abs(settings.relayResonance - DEFAULT_AUDIO_SETTINGS.relayResonance) < 0.01 &&
    Math.abs(settings.alarmPitch - DEFAULT_AUDIO_SETTINGS.alarmPitch) < 0.01 &&
    Math.abs(settings.crtWarmth - DEFAULT_AUDIO_SETTINGS.crtWarmth) < 0.01;

  const sirenBaseHz = Math.round(520 * settings.alarmPitch);

  return (
    <div
      role="dialog"
      aria-label="Audio Console Settings"
      className="absolute right-0 top-full mt-2 z-50 w-[min(92vw,372px)] rounded-[4px] bg-[#1b2022] border-2 border-[#8a7340] shadow-[0_24px_56px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(244,219,152,0.3)] p-4"
    >
      <BrassRivet className="absolute top-1.5 left-1.5" />
      <BrassRivet className="absolute top-1.5 right-1.5" />
      <BrassRivet className="absolute bottom-1.5 left-1.5" />
      <BrassRivet className="absolute bottom-1.5 right-1.5" />

      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-2.5 mb-3 border-b border-[#3a4146]">
        <div>
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#d4a64a]" />
            <span className="dymo-label px-1.5 py-0.5 rounded-[1px] font-mono text-[9px] font-bold text-[#f3dc97]">
              AUDIO CONSOLE · SFX-400
            </span>
          </div>
          <p className="text-[10.5px] text-[#b4ad99] mt-1">
            Fine-tune Web Audio synthesizer acoustics (auto-saved locally)
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close audio settings"
          className="p-1 rounded-[2px] bg-[#121618] border border-[#3f464b] text-[#b4ad99] hover:text-[#f3dc97] hover:border-[#d4a64a] transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Faders */}
      <div className="flex flex-col gap-3.5">
        <AudioFader
          label="MASTER OUTPUT"
          valueLabel={`${Math.round(settings.masterVolume * 100)}%`}
          hint="Overall cabinet loudness through soft-limiting compressor bus."
          value={settings.masterVolume}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => onChange({ masterVolume: v })}
        />

        <AudioFader
          label="MOTOR HUM VOLUME"
          valueLabel={`${Math.round(settings.humVolume * 100)}%`}
          hint={`Continuous ${motorFreqHz} Hz transformer hum, iron harmonics & cooling fan rush.`}
          value={settings.humVolume}
          min={0}
          max={2.0}
          step={0.05}
          onChange={(v) => onChange({ humVolume: v })}
        />

        <AudioFader
          label="RELAY CLICK RESONANCE"
          valueLabel={`${settings.relayResonance.toFixed(2)}×`}
          hint="Steel-enclosure body ring and spring decay on breakers, contactors & rotary knobs."
          value={settings.relayResonance}
          min={0.2}
          max={2.0}
          step={0.05}
          onChange={(v) => onChange({ relayResonance: v })}
        />

        <AudioFader
          label="ALARM SIREN PITCH"
          valueLabel={`${sirenBaseHz} Hz`}
          hint={`Scales fault klaxon siren & warning chirp tone (${settings.alarmPitch.toFixed(2)}×).`}
          value={settings.alarmPitch}
          min={0.6}
          max={1.8}
          step={0.05}
          onChange={(v) => onChange({ alarmPitch: v })}
        />

        <AudioFader
          label="CRT FLYBACK WARMTH"
          valueLabel={`${Math.round(settings.crtWarmth * 100)}%`}
          hint="Subtle background phosphor tube filament shimmer while powered."
          value={settings.crtWarmth}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => onChange({ crtWarmth: v })}
        />
      </div>

      {/* Audition Test Bench */}
      <div className="mt-4 pt-3 border-t border-[#3a4146]">
        <div className="flex items-center gap-1.5 mb-2">
          <Volume2 className="w-3 h-3 text-[#d4a64a]" />
          <span className="font-mono text-[9.5px] tracking-[0.12em] text-[#b4ad99]">
            AUDITION TEST BENCH
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => sfx.playBreakerClack(true)}
            className="px-2 py-1.5 text-[10px] font-mono rounded-[2px] bg-[#131719] border border-[#454d52] text-[#ece6d5] hover:border-[#d4a64a] transition-colors cursor-pointer"
          >
            Breaker
          </button>
          <button
            type="button"
            onClick={() => sfx.playContactorStart(motorFreqHz)}
            className="px-2 py-1.5 text-[10px] font-mono rounded-[2px] bg-[#131719] border border-[#454d52] text-[#ece6d5] hover:border-[#d4a64a] transition-colors cursor-pointer"
          >
            Contactor
          </button>
          <button
            type="button"
            onClick={() => sfx.playRotaryDetent()}
            className="px-2 py-1.5 text-[10px] font-mono rounded-[2px] bg-[#131719] border border-[#454d52] text-[#ece6d5] hover:border-[#d4a64a] transition-colors cursor-pointer"
          >
            Rotary
          </button>
          <button
            type="button"
            onClick={() => sfx.playFaultAlarm(2)}
            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[10px] font-mono rounded-[2px] bg-[#2a1010] border border-red-800/70 text-red-200 hover:border-red-400 transition-colors cursor-pointer"
          >
            <Bell className="w-3 h-3" />
            Siren
          </button>
          <button
            type="button"
            onClick={() => sfx.playSafeChime()}
            className="px-2 py-1.5 text-[10px] font-mono rounded-[2px] bg-[#0e221b] border border-emerald-800/70 text-emerald-200 hover:border-emerald-400 transition-colors cursor-pointer"
          >
            Chime
          </button>
          <button
            type="button"
            onClick={() => sfx.playDegaussZap(1)}
            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[10px] font-mono rounded-[2px] bg-[#1c1a10] border border-[#6e5d38] text-[#f3dc97] hover:border-[#d4a64a] transition-colors cursor-pointer"
          >
            <Zap className="w-3 h-3" />
            Degauss
          </button>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="mt-3 pt-2.5 border-t border-[#32383c] flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={isDefault}
          onClick={() => {
            sfx.playUndoZip();
            onChange({ ...DEFAULT_AUDIO_SETTINGS });
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-mono rounded-[2px] bg-[#131719] border border-[#3f464b] text-[#c7c0ac] hover:border-[#d4a64a] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          Reset Defaults
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1 text-[10.5px] font-mono font-bold rounded-[2px] bg-[#d4a64a] text-[#14120c] hover:bg-[#e5be6b] transition-colors cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  );
}
