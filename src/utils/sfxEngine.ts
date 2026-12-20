/**
 * Self-contained offline Web Audio API mechanical & electromechanical SFX engine.
 * Synthesizes 1970s–80s industrial control box acoustics with zero external audio files:
 * master dynamics bus, persistent user calibration (motor hum volume, relay click resonance,
 * alarm siren pitch, master output, CRT flyback warmth), layered mechanical transients,
 * and a rich continuous ambient bed (50/60 Hz transformer hum, cooling fan, CRT warmth).
 */

export interface AudioSettings {
  masterVolume: number; // 0.0 – 1.5 (default 1.0)
  humVolume: number; // 0.0 – 2.0 (default 1.0)
  relayResonance: number; // 0.2 – 2.0 (default 1.0)
  alarmPitch: number; // 0.6 – 1.8 (default 1.0)
  crtWarmth: number; // 0.0 – 1.5 (default 0.45)
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  masterVolume: 1.0,
  humVolume: 1.0,
  relayResonance: 1.0,
  alarmPitch: 1.0,
  crtWarmth: 0.45,
};

const AUDIO_STORAGE_KEY = 'rfc_analyzer_audio_v1';

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
}

function loadSettings(): AudioSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const raw = localStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const p = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      masterVolume: clamp(p.masterVolume ?? DEFAULT_AUDIO_SETTINGS.masterVolume, 0, 1.5),
      humVolume: clamp(p.humVolume ?? DEFAULT_AUDIO_SETTINGS.humVolume, 0, 2.0),
      relayResonance: clamp(p.relayResonance ?? DEFAULT_AUDIO_SETTINGS.relayResonance, 0.2, 2.0),
      alarmPitch: clamp(p.alarmPitch ?? DEFAULT_AUDIO_SETTINGS.alarmPitch, 0.6, 1.8),
      crtWarmth: clamp(p.crtWarmth ?? DEFAULT_AUDIO_SETTINGS.crtWarmth, 0, 1.5),
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

class ControlBoxSfx {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private settings: AudioSettings = loadSettings();
  private unlocked = false;
  private lastSliderTickMs = 0;
  private lastTypeTickMs = 0;
  private lastStatus: { active: boolean; freqHz: number; loadRatio: number; overloaded: boolean } = {
    active: false,
    freqHz: 50,
    loadRatio: 0.6,
    overloaded: false,
  };

  // Ambient motor/transformer/CRT bed
  private humGain: GainNode | null = null;
  private humOsc1: OscillatorNode | null = null;
  private humOsc2: OscillatorNode | null = null;
  private humOsc3: OscillatorNode | null = null;
  private humFilter: BiquadFilterNode | null = null;
  private humLfo: OscillatorNode | null = null;
  private humLfoGain: GainNode | null = null;
  private humFanGain: GainNode | null = null;
  private humFanSource: AudioBufferSourceNode | null = null;
  private crtOsc: OscillatorNode | null = null;
  private crtGain: GainNode | null = null;

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<AudioSettings>): AudioSettings {
    this.settings = {
      masterVolume: clamp(patch.masterVolume ?? this.settings.masterVolume, 0, 1.5),
      humVolume: clamp(patch.humVolume ?? this.settings.humVolume, 0, 2.0),
      relayResonance: clamp(patch.relayResonance ?? this.settings.relayResonance, 0.2, 2.0),
      alarmPitch: clamp(patch.alarmPitch ?? this.settings.alarmPitch, 0.6, 1.8),
      crtWarmth: clamp(patch.crtWarmth ?? this.settings.crtWarmth, 0, 1.5),
    };
    try {
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore quota errors
    }
    this.applyMasterGain();
    this.applyAmbientLevels();
    return this.getSettings();
  }

  resetSettings(): AudioSettings {
    return this.updateSettings({ ...DEFAULT_AUDIO_SETTINGS });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        // Master soft-limiter bus so layered mechanical clicks stay punchy without clipping
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(16, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(5, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.settings.masterVolume, this.ctx.currentTime);

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      return this.ctx;
    } catch {
      return null;
    }
  }

  private getOutput(): AudioNode | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return null;
    return this.compressor;
  }

  private applyMasterGain() {
    if (!this.ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(this.settings.masterVolume, this.ctx.currentTime, 0.03);
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private burstNoise(
    ctx: AudioContext,
    out: AudioNode,
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    peakGain: number,
    delay = 0
  ) {
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.setValueAtTime(q, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peakGain, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(t);
    src.stop(t + duration + 0.03);
  }

  /** Metallic steel-enclosure body resonance scaled by relayResonance */
  private resonantRing(
    ctx: AudioContext,
    out: AudioNode,
    freqStart: number,
    freqEnd: number,
    baseDuration: number,
    baseGain: number,
    delay = 0,
    wave: OscillatorType = 'triangle'
  ) {
    const res = this.settings.relayResonance;
    const dur = baseDuration * (0.65 + 0.55 * res);
    const t = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), t + dur);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.max(80, freqStart * 1.1), t);
    bp.Q.setValueAtTime(0.8 + res * 3.8, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(baseGain * (0.55 + 0.5 * res), t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Call once from a global pointerdown/keydown listener to unlock audio smoothly */
  unlock() {
    if (this.unlocked && this.ctx?.state === 'running') return;
    this.ensureContext();
    this.applyAmbientLevels();
  }

  /** Heavy molded-case DIN circuit breaker snap + steel cabinet resonance + CRT degauss/discharge */
  playBreakerClack(isOn: boolean) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const r = this.settings.relayResonance;

      // Primary steel housing thud
      const body = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(isOn ? 165 : 122, t);
      body.frequency.exponentialRampToValueAtTime(isOn ? 38 : 30, t + 0.13 * (0.7 + 0.35 * r));
      bodyGain.gain.setValueAtTime(0.0001, t);
      bodyGain.gain.linearRampToValueAtTime(isOn ? 0.36 : 0.28, t + 0.004);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14 * (0.7 + 0.35 * r));
      body.connect(bodyGain);
      bodyGain.connect(out);
      body.start(t);
      body.stop(t + 0.28);

      // Metallic case ring
      this.resonantRing(ctx, out, isOn ? 460 : 320, isOn ? 190 : 140, 0.14, 0.18, 0.005, 'square');
      this.resonantRing(ctx, out, isOn ? 920 : 680, 380, 0.08, 0.075, 0.012, 'sawtooth');

      // Spring snap + electrical contact crackle
      this.burstNoise(ctx, out, 0.042, 'bandpass', isOn ? 1950 : 1380, 1.3 + r * 0.9, isOn ? 0.22 : 0.16);
      this.burstNoise(ctx, out, 0.025, 'highpass', 3300, 1.1, 0.11, 0.015);
      this.burstNoise(ctx, out, 0.018, 'bandpass', 4800, 2.5, 0.06, 0.028);

      if (isOn) {
        this.playDegaussZap(0.45);
      } else {
        // Discharging capacitor fall-off sweep
        const cap = ctx.createOscillator();
        const capGain = ctx.createGain();
        cap.type = 'sine';
        cap.frequency.setValueAtTime(420, t + 0.02);
        cap.frequency.exponentialRampToValueAtTime(44, t + 0.38);
        capGain.gain.setValueAtTime(0.0001, t + 0.02);
        capGain.gain.linearRampToValueAtTime(0.065, t + 0.04);
        capGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
        cap.connect(capGain);
        capGain.connect(out);
        cap.start(t + 0.02);
        cap.stop(t + 0.44);
      }
    } catch {
      // ignore audio errors
    }
  }

  /** Classic vintage curved-glass CRT degauss coil hum & decaying shimmer */
  playDegaussZap(scale = 1) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const coil = ctx.createOscillator();
      const coilGain = ctx.createGain();
      coil.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(920, t);
      lp.frequency.exponentialRampToValueAtTime(140, t + 0.72);
      coil.frequency.setValueAtTime(120, t);
      coil.frequency.exponentialRampToValueAtTime(58, t + 0.72);

      const wob = ctx.createOscillator();
      const wobGain = ctx.createGain();
      wob.frequency.setValueAtTime(19, t);
      wobGain.gain.setValueAtTime(18, t);
      wob.connect(wobGain);
      wobGain.connect(coil.frequency);

      coilGain.gain.setValueAtTime(0.0001, t);
      coilGain.gain.linearRampToValueAtTime(0.11 * scale, t + 0.025);
      coilGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.78);

      coil.connect(lp);
      lp.connect(coilGain);
      coilGain.connect(out);
      wob.start(t);
      coil.start(t);
      wob.stop(t + 0.8);
      coil.stop(t + 0.8);

      // Subtle high-voltage static hiss rising in
      this.burstNoise(ctx, out, 0.24, 'bandpass', 5800, 0.8, 0.04 * scale, 0.04);
    } catch {
      // ignore
    }
  }

  /** Magnetic DOL contactor KM1 pull-in + contact bounce + realistic induction motor spin-up */
  playContactorStart(freqHz = 50) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const r = this.settings.relayResonance;

      // Solid iron-core solenoid pull-in thud
      const clunk = ctx.createOscillator();
      const clunkGain = ctx.createGain();
      clunk.type = 'triangle';
      clunk.frequency.setValueAtTime(215, t);
      clunk.frequency.exponentialRampToValueAtTime(42, t + 0.1 * (0.7 + 0.35 * r));
      clunkGain.gain.setValueAtTime(0.32, t);
      clunkGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12 * (0.7 + 0.35 * r));
      clunk.connect(clunkGain);
      clunkGain.connect(out);
      clunk.start(t);
      clunk.stop(t + 0.24);

      // Double brass contact bounce & steel yoke ring
      this.resonantRing(ctx, out, 540, 210, 0.12, 0.16, 0.004, 'square');
      this.resonantRing(ctx, out, 1080, 460, 0.06, 0.075, 0.022, 'triangle');
      this.burstNoise(ctx, out, 0.036, 'bandpass', 2400, 1.5 + r, 0.19);
      this.burstNoise(ctx, out, 0.022, 'bandpass', 1550, 2.0, 0.13, 0.024);
      this.burstNoise(ctx, out, 0.014, 'highpass', 3800, 1.0, 0.06, 0.048);

      // Dual-harmonic 3Φ motor acceleration ramp
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(190, t + 0.02);
      lp.frequency.exponentialRampToValueAtTime(760, t + 0.72);
      const sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.0001, t + 0.02);
      sGain.gain.linearRampToValueAtTime(0.065, t + 0.14);
      sGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);

      const s1 = ctx.createOscillator();
      s1.type = 'sawtooth';
      s1.frequency.setValueAtTime(Math.max(38, freqHz * 0.58), t + 0.02);
      s1.frequency.exponentialRampToValueAtTime(freqHz * 2.0, t + 0.78);

      const s2 = ctx.createOscillator();
      s2.type = 'triangle';
      s2.frequency.setValueAtTime(Math.max(76, freqHz * 1.15), t + 0.02);
      s2.frequency.exponentialRampToValueAtTime(freqHz * 3.0, t + 0.78);

      s1.connect(lp);
      s2.connect(lp);
      lp.connect(sGain);
      sGain.connect(out);
      s1.start(t + 0.02);
      s2.start(t + 0.02);
      s1.stop(t + 0.88);
      s2.stop(t + 0.88);
    } catch {
      // ignore
    }
  }

  /** Direct-On-Line (DOL) full-voltage start inject: heavy slam + locked-rotor groan + 2.2s acceleration sweep */
  playDolInject(freqHz = 50) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const r = this.settings.relayResonance;

      // Heavy triple-pole full-voltage contactor slam
      const slam = ctx.createOscillator();
      const slamGain = ctx.createGain();
      slam.type = 'triangle';
      slam.frequency.setValueAtTime(190, t);
      slam.frequency.exponentialRampToValueAtTime(30, t + 0.18 * (0.75 + 0.3 * r));
      slamGain.gain.setValueAtTime(0.44, t);
      slamGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2 * (0.75 + 0.3 * r));
      slam.connect(slamGain);
      slamGain.connect(out);
      slam.start(t);
      slam.stop(t + 0.32);

      // Metallic arc-chute ring & multi-contact chatter
      this.resonantRing(ctx, out, 480, 175, 0.18, 0.22, 0.004, 'square');
      this.resonantRing(ctx, out, 1020, 390, 0.09, 0.1, 0.018, 'sawtooth');
      this.burstNoise(ctx, out, 0.055, 'bandpass', 2200, 1.3 + r * 0.8, 0.26);
      this.burstNoise(ctx, out, 0.036, 'highpass', 3600, 1.1, 0.16, 0.02);
      this.burstNoise(ctx, out, 0.022, 'bandpass', 1500, 1.8, 0.12, 0.052);

      // Locked-rotor high-inrush magnetizing groan (50/60 Hz + 2nd harmonic)
      const groanLp = ctx.createBiquadFilter();
      groanLp.type = 'lowpass';
      groanLp.frequency.setValueAtTime(240, t + 0.01);
      groanLp.frequency.exponentialRampToValueAtTime(420, t + 0.55);
      groanLp.frequency.exponentialRampToValueAtTime(180, t + 2.1);
      groanLp.Q.setValueAtTime(2.4, t);

      const groanGain = ctx.createGain();
      groanGain.gain.setValueAtTime(0.0001, t);
      groanGain.gain.linearRampToValueAtTime(0.16, t + 0.06);
      groanGain.gain.setValueAtTime(0.14, t + 0.35);
      groanGain.gain.exponentialRampToValueAtTime(0.0001, t + 2.25);

      const g1 = ctx.createOscillator();
      g1.type = 'sawtooth';
      g1.frequency.setValueAtTime(freqHz, t);
      g1.frequency.linearRampToValueAtTime(freqHz * 1.03, t + 0.4);
      g1.frequency.linearRampToValueAtTime(freqHz, t + 2.2);

      const g2 = ctx.createOscillator();
      g2.type = 'square';
      g2.frequency.setValueAtTime(freqHz * 2, t);

      g1.connect(groanLp);
      g2.connect(groanLp);
      groanLp.connect(groanGain);
      groanGain.connect(out);
      g1.start(t);
      g2.start(t);
      g1.stop(t + 2.3);
      g2.stop(t + 2.3);

      // Rising induction rotor acceleration whine (S-curve up to operating speed)
      const whineLp = ctx.createBiquadFilter();
      whineLp.type = 'bandpass';
      whineLp.frequency.setValueAtTime(240, t + 0.08);
      whineLp.frequency.exponentialRampToValueAtTime(980, t + 2.05);
      whineLp.Q.setValueAtTime(2.0, t);

      const whineGain = ctx.createGain();
      whineGain.gain.setValueAtTime(0.0001, t + 0.08);
      whineGain.gain.linearRampToValueAtTime(0.09, t + 0.32);
      whineGain.gain.exponentialRampToValueAtTime(0.0001, t + 2.28);

      const w = ctx.createOscillator();
      w.type = 'sawtooth';
      w.frequency.setValueAtTime(Math.max(40, freqHz * 0.7), t + 0.08);
      w.frequency.exponentialRampToValueAtTime(freqHz * 3.8, t + 2.15);
      w.connect(whineLp);
      whineLp.connect(whineGain);
      whineGain.connect(out);
      w.start(t + 0.08);
      w.stop(t + 2.32);
    } catch {
      // ignore
    }
  }

  /** Contactor drop-out + spring return + decelerating rotor coast-down */
  playContactorStop(freqHz = 50) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const r = this.settings.relayResonance;

      const clunk = ctx.createOscillator();
      const clunkGain = ctx.createGain();
      clunk.type = 'triangle';
      clunk.frequency.setValueAtTime(145, t);
      clunk.frequency.exponentialRampToValueAtTime(34, t + 0.085);
      clunkGain.gain.setValueAtTime(0.24, t);
      clunkGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      clunk.connect(clunkGain);
      clunkGain.connect(out);
      clunk.start(t);
      clunk.stop(t + 0.12);

      this.resonantRing(ctx, out, 380, 165, 0.09, 0.12, 0.004, 'triangle');
      this.burstNoise(ctx, out, 0.032, 'bandpass', 1150, 1.3 + r, 0.15);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(560, t);
      lp.frequency.exponentialRampToValueAtTime(110, t + 0.58);
      const down = ctx.createOscillator();
      const downGain = ctx.createGain();
      down.type = 'triangle';
      down.frequency.setValueAtTime(freqHz * 2.0, t);
      down.frequency.exponentialRampToValueAtTime(28, t + 0.62);
      downGain.gain.setValueAtTime(0.065, t);
      downGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.64);
      down.connect(lp);
      lp.connect(downGain);
      downGain.connect(out);
      down.start(t);
      down.stop(t + 0.66);
    } catch {
      // ignore
    }
  }

  /** Oil-tight momentary pushbutton dual press/release micro-click */
  playPushbuttonClick() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const r = this.settings.relayResonance;
      this.resonantRing(ctx, out, 580, 160, 0.032, 0.11, 0, 'square');
      this.burstNoise(ctx, out, 0.016, 'bandpass', 2700, 1.8 + r, 0.09);
      // Subtle spring rebound click
      const rebound = ctx.createOscillator();
      const rg = ctx.createGain();
      rebound.type = 'triangle';
      rebound.frequency.setValueAtTime(840, t + 0.032);
      rebound.frequency.exponentialRampToValueAtTime(290, t + 0.052);
      rg.gain.setValueAtTime(0.045, t + 0.032);
      rg.gain.exponentialRampToValueAtTime(0.0001, t + 0.056);
      rebound.connect(rg);
      rg.connect(out);
      rebound.start(t + 0.032);
      rebound.stop(t + 0.06);
    } catch {
      // ignore
    }
  }

  /** Heavy bakelite rotary selector detent clack + spring ball snap */
  playRotaryDetent() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const r = this.settings.relayResonance;
      this.resonantRing(ctx, out, 460, 98, 0.055, 0.22, 0, 'triangle');
      this.resonantRing(ctx, out, 1180, 440, 0.032, 0.09, 0.008, 'square');
      this.burstNoise(ctx, out, 0.02, 'bandpass', 3100, 2.0 + r, 0.14);
      this.burstNoise(ctx, out, 0.014, 'bandpass', 1750, 2.0, 0.09, 0.017);
    } catch {
      // ignore
    }
  }

  /** Sharp chrome bat-handle toggle snap */
  playToggleSnap(on: boolean) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const r = this.settings.relayResonance;
      this.resonantRing(ctx, out, on ? 960 : 680, on ? 220 : 155, 0.038, 0.14, 0, 'square');
      this.burstNoise(ctx, out, 0.018, 'highpass', on ? 4200 : 2900, 1.0 + r * 0.6, 0.12);
      this.burstNoise(ctx, out, 0.01, 'bandpass', on ? 2100 : 1500, 2.2, 0.06, 0.019);
    } catch {
      // ignore
    }
  }

  /** Crisp detented dropdown selector switch click */
  playSelectChange() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      this.resonantRing(ctx, out, 720, 240, 0.035, 0.11, 0, 'triangle');
      this.burstNoise(ctx, out, 0.014, 'bandpass', 2500, 2.4, 0.08);
    } catch {
      // ignore
    }
  }

  /** Brass quarter-turn cabinet latch click for popovers & accordion sections */
  playLatchLock() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      this.resonantRing(ctx, out, 620, 290, 0.045, 0.09, 0, 'triangle');
      this.burstNoise(ctx, out, 0.016, 'bandpass', 3600, 2.8, 0.075);
      this.burstNoise(ctx, out, 0.012, 'bandpass', 1900, 2.2, 0.045, 0.022);
    } catch {
      // ignore
    }
  }

  /** Throttled analog potentiometer / rheostat detent tick while dragging sliders */
  playSliderTick(normValue = 0.5) {
    const now = performance.now();
    if (now - this.lastSliderTickMs < 42) return;
    this.lastSliderTickMs = now;
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const clamped = clamp(normValue, 0, 1);
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 520 + clamped * 440;
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.55, t + 0.016);
      gain.gain.setValueAtTime(0.038 * (0.65 + 0.35 * this.settings.relayResonance), t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.022);
      this.burstNoise(ctx, out, 0.009, 'bandpass', 2400 + clamped * 1600, 3.0, 0.028);
    } catch {
      // ignore
    }
  }

  /** Subtle mechanical key-switch tap when stepping/committing numeric inputs */
  playTypingTick() {
    const now = performance.now();
    if (now - this.lastTypeTickMs < 55) return;
    this.lastTypeTickMs = now;
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      this.burstNoise(ctx, out, 0.011, 'bandpass', 2100 + Math.random() * 500, 2.2, 0.04);
      this.resonantRing(ctx, out, 380, 180, 0.018, 0.035, 0, 'triangle');
    } catch {
      // ignore
    }
  }

  /** Soft CRT channel / instrument bank switch tick */
  playTabSelect() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1120, t);
      osc.frequency.exponentialRampToValueAtTime(600, t + 0.025);
      gain.gain.setValueAtTime(0.055, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.034);
      this.burstNoise(ctx, out, 0.012, 'bandpass', 3000, 2.5, 0.04);
    } catch {
      // ignore
    }
  }

  /** Chart-recorder capture clack + dual confirmation pip when saving a run snapshot */
  playSnapshotSave() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      this.playLatchLock();
      const t = ctx.currentTime;
      [660, 990].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t + 0.035 + i * 0.06);
        gain.gain.setValueAtTime(0.0001, t + 0.035 + i * 0.06);
        gain.gain.linearRampToValueAtTime(0.06, t + 0.042 + i * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12 + i * 0.06);
        osc.connect(gain);
        gain.connect(out);
        osc.start(t + 0.035 + i * 0.06);
        osc.stop(t + 0.14 + i * 0.06);
      });
    } catch {
      // ignore
    }
  }

  /** Brief mechanical printer/plotter servo feed chirp when downloading PDF/CSV/JSON */
  playPrintPaper() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      this.playPushbuttonClick();
      // Servo carriage sweep
      const servo = ctx.createOscillator();
      const sGain = ctx.createGain();
      servo.type = 'sawtooth';
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, t + 0.05);
      bp.Q.setValueAtTime(3.2, t + 0.05);
      servo.frequency.setValueAtTime(320, t + 0.05);
      servo.frequency.linearRampToValueAtTime(510, t + 0.19);
      servo.frequency.linearRampToValueAtTime(280, t + 0.34);
      sGain.gain.setValueAtTime(0.0001, t + 0.05);
      sGain.gain.linearRampToValueAtTime(0.045, t + 0.08);
      sGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      servo.connect(bp);
      bp.connect(sGain);
      sGain.connect(out);
      servo.start(t + 0.05);
      servo.stop(t + 0.38);

      // Paper feed hiss
      this.burstNoise(ctx, out, 0.22, 'bandpass', 4200, 1.4, 0.038, 0.07);
    } catch {
      // ignore
    }
  }

  /** Reverse mechanical ratchet zip when undoing geometry */
  playUndoZip() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      [0, 0.035, 0.07].forEach((delay, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(780 - idx * 140, t + delay);
        osc.frequency.exponentialRampToValueAtTime(280 - idx * 45, t + delay + 0.032);
        g.gain.setValueAtTime(0.07, t + delay);
        g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.035);
        osc.connect(g);
        g.connect(out);
        osc.start(t + delay);
        osc.stop(t + delay + 0.04);
      });
    } catch {
      // ignore
    }
  }

  /** Muted brass release clunk when removing a saved run */
  playDeleteClunk() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      this.resonantRing(ctx, out, 260, 92, 0.075, 0.14, 0, 'triangle');
      this.burstNoise(ctx, out, 0.025, 'lowpass', 900, 1.2, 0.09);
    } catch {
      // ignore
    }
  }

  /** Single amber caution buzzer chirp when entering WARN state */
  playWarningChirp() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const p = this.settings.alarmPitch;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600 * p, t);
      osc.frequency.setValueAtTime(460 * p, t);
      osc.frequency.exponentialRampToValueAtTime(420 * p, t + 0.14);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(lp);
      lp.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.18);
    } catch {
      // ignore
    }
  }

  /** Multi-cycle retro industrial Klaxon annunciator siren scaled by alarmPitch */
  playFaultAlarm(cycles = 2) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const p = this.settings.alarmPitch;
      for (let i = 0; i < cycles; i++) {
        const start = t + i * 0.24;
        const osc = ctx.createOscillator();
        const sub = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        sub.type = 'square';
        osc.frequency.setValueAtTime(520 * p, start);
        osc.frequency.exponentialRampToValueAtTime(380 * p, start + 0.18);
        sub.frequency.setValueAtTime(260 * p, start);
        sub.frequency.exponentialRampToValueAtTime(190 * p, start + 0.18);

        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2200 * p, start);
        lp.frequency.exponentialRampToValueAtTime(1100 * p, start + 0.19);
        lp.Q.setValueAtTime(2.6, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.088, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);

        osc.connect(lp);
        sub.connect(lp);
        lp.connect(gain);
        gain.connect(out);
        osc.start(start);
        sub.start(start);
        osc.stop(start + 0.22);
        sub.stop(start + 0.22);
      }
    } catch {
      // ignore
    }
  }

  /** Warm vintage electromechanical bell arpeggio when Auto-Size restores a safe spec */
  playSafeChime() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const start = t + i * 0.065;
        const osc = ctx.createOscillator();
        const over = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        over.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        over.frequency.setValueAtTime(freq * 2.0, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.065, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.26);
        osc.connect(gain);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.22, start);
        over.connect(og);
        og.connect(gain);
        gain.connect(out);
        osc.start(start);
        over.start(start);
        osc.stop(start + 0.28);
        over.stop(start + 0.28);
      });
    } catch {
      // ignore
    }
  }

  /** Heavy quarter-turn brass cabinet door latch release */
  playDoorLatch() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const r = this.settings.relayResonance;
      this.resonantRing(ctx, out, 310, 88, 0.085, 0.28, 0, 'triangle');
      this.resonantRing(ctx, out, 780, 290, 0.065, 0.16, 0.014, 'square');
      this.resonantRing(ctx, out, 1280, 560, 0.048, 0.1, 0.062, 'triangle');
      this.burstNoise(ctx, out, 0.036, 'bandpass', 1850, 1.8 + r, 0.2);
      this.burstNoise(ctx, out, 0.028, 'highpass', 3200, 1.1, 0.12, 0.058);
      this.burstNoise(ctx, out, 0.04, 'bandpass', 920, 2.2, 0.14, 0.085);
    } catch {
      // ignore
    }
  }

  /** Subtle realistic steel barrel-hinge creak as heavy enclosure door swings open */
  playHingeCreak() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const t = ctx.currentTime;
      const segments = [
        { start: 0.0, dur: 0.38, f0: 295, f1: 355, gain: 0.028 },
        { start: 0.34, dur: 0.42, f0: 365, f1: 270, gain: 0.024 },
      ];
      segments.forEach((seg) => {
        const osc = ctx.createOscillator();
        const bp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        const vib = ctx.createOscillator();
        const vibG = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(seg.f0, t + seg.start);
        osc.frequency.exponentialRampToValueAtTime(seg.f1, t + seg.start + seg.dur);

        vib.type = 'triangle';
        vib.frequency.setValueAtTime(28, t + seg.start);
        vibG.gain.setValueAtTime(14, t + seg.start);
        vib.connect(vibG);
        vibG.connect(osc.frequency);

        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(980, t + seg.start);
        bp.frequency.linearRampToValueAtTime(1320, t + seg.start + seg.dur * 0.5);
        bp.frequency.linearRampToValueAtTime(840, t + seg.start + seg.dur);
        bp.Q.setValueAtTime(4.8, t + seg.start);

        g.gain.setValueAtTime(0.0001, t + seg.start);
        g.gain.linearRampToValueAtTime(
          seg.gain * (0.7 + 0.35 * this.settings.relayResonance),
          t + seg.start + 0.06
        );
        g.gain.exponentialRampToValueAtTime(0.0001, t + seg.start + seg.dur);

        osc.connect(bp);
        bp.connect(g);
        g.connect(out);
        vib.start(t + seg.start);
        osc.start(t + seg.start);
        vib.stop(t + seg.start + seg.dur + 0.02);
        osc.stop(t + seg.start + seg.dur + 0.02);
      });

      this.burstNoise(ctx, out, 0.32, 'lowpass', 520, 0.8, 0.032, 0.04);
    } catch {
      // ignore
    }
  }

  /** Heavy gasketed steel enclosure door closing thud + latch re-engage */
  playDoorClose() {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const r = this.settings.relayResonance;
      this.burstNoise(ctx, out, 0.24, 'lowpass', 480, 0.7, 0.045, 0);
      this.resonantRing(ctx, out, 140, 34, 0.16, 0.36, 0.26, 'triangle');
      this.resonantRing(ctx, out, 380, 145, 0.12, 0.15, 0.265, 'square');
      this.burstNoise(ctx, out, 0.045, 'bandpass', 1100, 1.4 + r * 0.7, 0.18, 0.26);
      this.resonantRing(ctx, out, 860, 340, 0.048, 0.12, 0.42, 'triangle');
      this.burstNoise(ctx, out, 0.025, 'bandpass', 2400, 2.2, 0.11, 0.42);
    } catch {
      // ignore
    }
  }

  /** Calibrated click-type torque wrench ratchet tick + spring-break snap rising with preload progress */
  playTorqueClick(progress = 0.5) {
    const ctx = this.ensureContext();
    const out = this.getOutput();
    if (!ctx || !out) return;
    try {
      const p = Math.max(0, Math.min(1, progress));
      const r = this.settings.relayResonance;
      // Subtle dual ratchet ticks leading into the breakaway click
      this.burstNoise(ctx, out, 0.012, 'bandpass', 1800 + p * 700, 2.6 + r, 0.09, 0);
      this.burstNoise(ctx, out, 0.012, 'bandpass', 2100 + p * 750, 2.8 + r, 0.10, 0.036);
      // Heavy calibrated spring break snap
      const baseHz = 920 + p * 540;
      this.resonantRing(ctx, out, baseHz, baseHz * 0.36, 0.055, 0.28, 0.072, 'triangle');
      this.resonantRing(ctx, out, baseHz * 2.15, baseHz * 0.85, 0.032, 0.16, 0.072, 'square');
      this.burstNoise(ctx, out, 0.024, 'bandpass', 2400 + p * 1200, 1.9 + r * 0.8, 0.24, 0.071);
      // Low socket/flange metallic thump
      this.resonantRing(ctx, out, 210 + p * 90, 72, 0.068, 0.16, 0.074, 'sine');
    } catch {
      // ignore
    }
  }

  /** Smoothly manage subtle continuous 50/60 Hz transformer/motor hum, fan air rush & CRT warmth */
  syncMotorHum(active: boolean, freqHz: number, loadRatio: number, overloaded = false) {
    this.lastStatus = { active, freqHz, loadRatio, overloaded };
    if (!this.ctx || this.ctx.state !== 'running' || !this.compressor) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      if (!this.humGain) {
        this.humFilter = ctx.createBiquadFilter();
        this.humFilter.type = 'lowpass';
        this.humFilter.frequency.setValueAtTime(195, t);
        this.humFilter.Q.setValueAtTime(1.4, t);

        this.humGain = ctx.createGain();
        this.humGain.gain.setValueAtTime(0.0001, t);

        this.humOsc1 = ctx.createOscillator();
        this.humOsc1.type = 'sawtooth';
        this.humOsc1.frequency.setValueAtTime(freqHz, t);

        this.humOsc2 = ctx.createOscillator();
        this.humOsc2.type = 'triangle';
        this.humOsc2.frequency.setValueAtTime(freqHz * 2, t);

        this.humOsc3 = ctx.createOscillator();
        this.humOsc3.type = 'sine';
        this.humOsc3.frequency.setValueAtTime(freqHz * 3, t);

        // Gentle mechanical load wobble LFO
        this.humLfo = ctx.createOscillator();
        this.humLfoGain = ctx.createGain();
        this.humLfo.frequency.setValueAtTime(3.2, t);
        this.humLfoGain.gain.setValueAtTime(0.35, t);
        this.humLfo.connect(this.humLfoGain);
        this.humLfoGain.connect(this.humOsc1.frequency);

        const o3Gain = ctx.createGain();
        o3Gain.gain.setValueAtTime(0.28, t);

        this.humFanGain = ctx.createGain();
        this.humFanGain.gain.setValueAtTime(0.0001, t);
        const fanFilter = ctx.createBiquadFilter();
        fanFilter.type = 'bandpass';
        fanFilter.frequency.setValueAtTime(440, t);
        fanFilter.Q.setValueAtTime(0.65, t);

        this.humFanSource = ctx.createBufferSource();
        this.humFanSource.buffer = this.getNoiseBuffer(ctx);
        this.humFanSource.loop = true;

        // Subtle vintage CRT flyback filament warmth (audible yet gentle ~4.2 kHz harmonic substitute, not harsh 15kHz shriek)
        this.crtOsc = ctx.createOscillator();
        this.crtOsc.type = 'sine';
        this.crtOsc.frequency.setValueAtTime(4200, t);
        this.crtGain = ctx.createGain();
        this.crtGain.gain.setValueAtTime(0.0001, t);

        this.humOsc1.connect(this.humFilter);
        this.humOsc2.connect(this.humFilter);
        this.humOsc3.connect(o3Gain);
        o3Gain.connect(this.humFilter);
        this.humFilter.connect(this.humGain);
        this.humGain.connect(this.compressor);

        this.humFanSource.connect(fanFilter);
        fanFilter.connect(this.humFanGain);
        this.humFanGain.connect(this.compressor);

        this.crtOsc.connect(this.crtGain);
        this.crtGain.connect(this.compressor);

        this.humOsc1.start(t);
        this.humOsc2.start(t);
        this.humOsc3.start(t);
        this.humLfo.start(t);
        this.humFanSource.start(t);
        this.crtOsc.start(t);
      }

      this.applyAmbientLevels();
    } catch {
      // ignore
    }
  }

  private applyAmbientLevels() {
    if (!this.ctx || !this.humGain) return;
    const t = this.ctx.currentTime;
    const { active, freqHz, loadRatio, overloaded } = this.lastStatus;
    const clampedLoad = clamp(loadRatio, 0.2, 1.8);
    const hv = this.settings.humVolume;

    const targetHum = active ? (0.015 + 0.012 * clampedLoad + (overloaded ? 0.006 : 0)) * hv : 0.0001;
    const targetFan = active ? (0.009 + 0.005 * clampedLoad) * hv : 0.0001;
    const targetCrt = active ? 0.0022 * this.settings.crtWarmth : 0.0001;

    this.humOsc1?.frequency.setTargetAtTime(freqHz, t, 0.08);
    this.humOsc2?.frequency.setTargetAtTime(freqHz * 2, t, 0.08);
    this.humOsc3?.frequency.setTargetAtTime(freqHz * 3, t, 0.08);
    this.humLfo?.frequency.setTargetAtTime(overloaded ? 7.5 : 3.2, t, 0.12);
    this.humLfoGain?.gain.setTargetAtTime(overloaded ? 1.4 : 0.35, t, 0.12);
    this.humFilter?.frequency.setTargetAtTime(165 + clampedLoad * 85 + (overloaded ? 45 : 0), t, 0.12);
    this.humGain.gain.setTargetAtTime(targetHum, t, active ? 0.14 : 0.1);
    this.humFanGain?.gain.setTargetAtTime(targetFan, t, active ? 0.18 : 0.12);
    this.crtGain?.gain.setTargetAtTime(targetCrt, t, active ? 0.22 : 0.1);
  }
}

export const sfx = new ControlBoxSfx();
