import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  DoorClosed,
  Download,
  FileDown,
  FileJson,
  FileSpreadsheet,
  Printer,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  PRESETS,
  createInitialState,
  type AppState,
  type CouplingGeometry,
  type GroupMetadata,
  type MaterialSelection,
  type MotorInputs,
  type SavedRun,
} from './engineering/data';
import {
  buildCsvExport,
  evalInductionTorqueMul,
  getRatedSlip,
  solveCoupling,
  summarizeRun,
  triggerDownload,
} from './engineering/solver';
import {
  AnalogDialGauge,
  BrassRivet,
  CabinetLatch,
  HexBolt,
  LcdReadout,
  MainBreakerSwitch,
  StartStopStation,
  StatusLed,
  VentLouvers,
} from './components/CabinetPrimitives';
import {
  CouplingCrossSectionSvg,
  CouplingEndViewSvg,
} from './components/CouplingSchematics';
import { ControlRack } from './components/ControlRack';
import {
  DiagnosticDrawer,
  type DrawerTab,
} from './components/DiagnosticDrawer';
import { PrintReport } from './components/PrintReport';
import { exportCouplingPdf } from './utils/pdfReport';
import { sfx, type AudioSettings } from './utils/sfxEngine';
import { AudioSettingsOverlay } from './components/AudioSettingsOverlay';
import {
  EnclosureDoorOverlay,
  type DoorState,
} from './components/EnclosureDoorOverlay';
import {
  METROLOGY_STORAGE_KEY,
  loadMetrologyState,
  type MetrologyState,
} from './engineering/reverseEng';
import type { DolTransientSnapshot } from './components/Oscilloscope';

const STATE_STORAGE_KEY = 'rfc_analyzer_state_v1';
const RUNS_STORAGE_KEY = 'rfc_analyzer_runs_v1';

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed.motor && parsed.geometry && parsed.materials && parsed.metadata) {
        return parsed;
      }
    }
  } catch {
    // ignore storage parse error
  }
  return createInitialState();
}

function loadSavedRuns(): SavedRun[] {
  try {
    const raw = localStorage.getItem(RUNS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedRun[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage parse error
  }
  return [];
}

export default function App() {
  const [state, setState] = useState<AppState>(loadInitialState);
  const [savedRuns, setSavedRuns] = useState<SavedRun[]>(loadSavedRuns);
  const [metrology, setMetrology] = useState<MetrologyState>(() =>
    loadMetrologyState(loadInitialState().geometry)
  );
  const [powered, setPowered] = useState(true);
  const [running, setRunning] = useState(true);
  const [activeTab, setActiveTab] = useState<DrawerTab>('scope');
  const [exportOpen, setExportOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => sfx.getSettings());
  const [undoGeometry, setUndoGeometry] = useState<CouplingGeometry | null>(null);
  const [runDraftLabel, setRunDraftLabel] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [dolTransient, setDolTransient] = useState<DolTransientSnapshot | null>(null);
  const [doorState, setDoorState] = useState<DoorState>('closed');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const saveMenuRef = useRef<HTMLDivElement | null>(null);
  const audioMenuRef = useRef<HTMLDivElement | null>(null);
  const prevStatusRef = useRef<string | null>(null);
  const lastAlertMsRef = useRef(0);
  const dolRafRef = useRef<number | null>(null);
  const doorTimersRef = useRef<number[]>([]);

  const res = useMemo(
    () => solveCoupling(state.motor, state.geometry, state.materials),
    [state.motor, state.geometry, state.materials]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  useEffect(() => {
    try {
      localStorage.setItem(RUNS_STORAGE_KEY, JSON.stringify(savedRuns));
    } catch {
      // ignore quota errors
    }
  }, [savedRuns]);

  useEffect(() => {
    try {
      localStorage.setItem(METROLOGY_STORAGE_KEY, JSON.stringify(metrology));
    } catch {
      // ignore quota errors
    }
  }, [metrology]);

  const motorActive = powered && running;
  const overloaded = res.overallStatus === 'FAULT' || res.overallStatus === 'WARN';
  const dolActive = Boolean(dolTransient?.active);
  const cabinetAudible = doorState === 'open' || doorState === 'opening';

  const clearDoorTimers = () => {
    doorTimersRef.current.forEach((id) => window.clearTimeout(id));
    doorTimersRef.current = [];
  };

  const stopDolTransient = () => {
    if (dolRafRef.current !== null) {
      cancelAnimationFrame(dolRafRef.current);
      dolRafRef.current = null;
    }
    setDolTransient(null);
  };

  const handleUnlatchDoor = () => {
    if (doorState !== 'closed') return;
    clearDoorTimers();
    sfx.unlock();
    sfx.playDoorLatch();
    setDoorState('unlatching');

    const t1 = window.setTimeout(() => {
      setDoorState('opening');
      sfx.playHingeCreak();
    }, 220);

    const t2 = window.setTimeout(() => {
      if (powered) sfx.playDegaussZap(0.8);
    }, 640);

    const t3 = window.setTimeout(() => {
      setDoorState('open');
    }, 1220);

    doorTimersRef.current = [t1, t2, t3];
  };

  const handleCloseDoor = () => {
    if (doorState !== 'open') return;
    clearDoorTimers();
    stopDolTransient();
    setAudioOpen(false);
    setSaveOpen(false);
    setExportOpen(false);
    sfx.playDoorClose();
    setDoorState('closing');

    const t1 = window.setTimeout(() => {
      setDoorState('closed');
    }, 700);
    doorTimersRef.current = [t1];
  };

  // Unlock offline Web Audio SFX engine cleanly on the first user gesture
  useEffect(() => {
    const unlockOnce = () => {
      sfx.unlock();
      if (cabinetAudible) {
        sfx.syncMotorHum(motorActive, state.motor.frequencyHz, res.peakUtilizationPct / 100, overloaded);
      }
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    window.addEventListener('keydown', unlockOnce, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subtle load-responsive 50/60 Hz transformer & motor ambient hum (quiet while door is closed)
  useEffect(() => {
    const surgeLoad = dolActive ? 1.55 : 1.0;
    sfx.syncMotorHum(
      cabinetAudible && motorActive,
      state.motor.frequencyHz,
      (res.peakUtilizationPct / 100) * surgeLoad,
      overloaded || dolActive
    );
  }, [cabinetAudible, motorActive, state.motor.frequencyHz, res.peakUtilizationPct, overloaded, dolActive]);

  // Audible annunciator alert on transitions into WARN or FAULT (throttled)
  useEffect(() => {
    if (!powered || doorState !== 'open') {
      prevStatusRef.current = res.overallStatus;
      return;
    }
    const prev = prevStatusRef.current;
    prevStatusRef.current = res.overallStatus;
    if (prev === null || prev === res.overallStatus) return;
    const now = performance.now();
    if (now - lastAlertMsRef.current < 450) return;
    lastAlertMsRef.current = now;
    if (res.overallStatus === 'FAULT') {
      sfx.playFaultAlarm(2);
    } else if (res.overallStatus === 'WARN' && prev === 'SAFE') {
      sfx.playWarningChirp();
    }
  }, [powered, doorState, res.overallStatus]);

  useEffect(() => {
    return () => {
      clearDoorTimers();
      if (dolRafRef.current !== null) cancelAnimationFrame(dolRafRef.current);
      sfx.syncMotorHum(false, 50, 0, false);
    };
  }, []);

  const handleAudioSettingsChange = (patch: Partial<AudioSettings>) => {
    const updated = sfx.updateSettings(patch);
    setAudioSettings(updated);
  };

  // Close Audio / Save / Export popovers on outside click or Escape key
  useEffect(() => {
    if (!exportOpen && !saveOpen && !audioOpen) return;
    const onDown = (e: MouseEvent) => {
      if (exportOpen && exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
      if (saveOpen && saveMenuRef.current && !saveMenuRef.current.contains(e.target as Node)) {
        setSaveOpen(false);
      }
      if (audioOpen && audioMenuRef.current && !audioMenuRef.current.contains(e.target as Node)) {
        setAudioOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportOpen(false);
        setSaveOpen(false);
        setAudioOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [exportOpen, saveOpen, audioOpen]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  };

  const handleMotorChange = (patch: Partial<MotorInputs>) => {
    setState((prev) => ({ ...prev, presetId: 'custom', motor: { ...prev.motor, ...patch } }));
  };

  const handleGeometryChange = (patch: Partial<CouplingGeometry>) => {
    setState((prev) => ({ ...prev, presetId: 'custom', geometry: { ...prev.geometry, ...patch } }));
  };

  const handleMaterialsChange = (patch: Partial<MaterialSelection>) => {
    setState((prev) => ({ ...prev, presetId: 'custom', materials: { ...prev.materials, ...patch } }));
  };

  const handleMetadataChange = (patch: Partial<GroupMetadata>) => {
    setState((prev) => ({ ...prev, metadata: { ...prev.metadata, ...patch } }));
  };

  const handlePresetSelect = (id: string) => {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    sfx.playSelectChange();
    setUndoGeometry(null);
    setState((prev) => ({
      ...prev,
      presetId: preset.id,
      motor: { ...preset.motor },
      geometry: { ...preset.geometry },
      materials: { ...preset.materials },
    }));
    showToast(`Loaded preset: ${preset.name}`);
  };

  const handleApplyRecommended = () => {
    sfx.playSafeChime();
    setUndoGeometry({ ...state.geometry });
    setState((prev) => ({
      ...prev,
      presetId: 'custom',
      geometry: { ...res.recommended },
    }));
    showToast(`Auto-sized to Ø${res.recommended.d} shaft, ${res.recommended.n}×M${res.recommended.db} (Undo available)`);
  };

  const handleUndoGeometry = () => {
    if (!undoGeometry) return;
    sfx.playUndoZip();
    setState((prev) => ({ ...prev, geometry: { ...undoGeometry } }));
    setUndoGeometry(null);
    showToast('Restored previous measured geometry');
  };

  const handleSaveRun = (label: string) => {
    sfx.playSnapshotSave();
    const clean = label.trim() || `Lab Run #${savedRuns.length + 1}`;
    const newRun: SavedRun = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: clean,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      motor: { ...state.motor },
      geometry: { ...state.geometry },
      materials: { ...state.materials },
      summary: summarizeRun(res),
    };
    setSavedRuns((prev) => [...prev, newRun]);
    setSaveOpen(false);
    setRunDraftLabel('');
    showToast(`Saved run "${clean}" to comparison table`);
  };

  const handleLoadRun = (run: SavedRun) => {
    sfx.playRotaryDetent();
    setUndoGeometry({ ...state.geometry });
    setState((prev) => ({
      ...prev,
      presetId: 'custom',
      motor: { ...run.motor },
      geometry: { ...run.geometry },
      materials: { ...run.materials },
    }));
    showToast(`Loaded "${run.label}"`);
  };

  const handleDeleteRun = (id: string) => {
    sfx.playDeleteClunk();
    setSavedRuns((prev) => prev.filter((r) => r.id !== id));
    showToast('Removed saved run');
  };

  const handleDownloadPdf = async () => {
    if (pdfBusy) return;
    sfx.playPrintPaper();
    setPdfBusy(true);
    try {
      const filename = await exportCouplingPdf(state, res, savedRuns, metrology);
      showToast(`Downloaded PDF report: ${filename}`);
    } catch {
      showToast('Could not generate PDF — try Browser Print from Export menu');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportCsv = () => {
    sfx.playPrintPaper();
    const csv = buildCsvExport(state, res);
    const slug = (state.metadata.sampleId || 'coupling').replace(/[^a-z0-9-_]/gi, '_');
    triggerDownload(csv, `${slug}_analysis.csv`, 'text/csv;charset=utf-8');
    setExportOpen(false);
    showToast('Exported CSV analysis sheet');
  };

  const handleExportJson = () => {
    sfx.playPrintPaper();
    const slug = (state.metadata.sampleId || 'coupling').replace(/[^a-z0-9-_]/gi, '_');
    triggerDownload(JSON.stringify({ state, savedRuns }, null, 2), `${slug}_backup.json`, 'application/json');
    setExportOpen(false);
    showToast('Exported JSON state & saved runs');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed.state?.motor && parsed.state?.geometry && parsed.state?.materials) {
          setState(parsed.state);
          if (Array.isArray(parsed.savedRuns)) setSavedRuns(parsed.savedRuns);
          showToast('Imported JSON backup');
        } else {
          showToast('Invalid JSON format — missing coupling state');
        }
      } catch {
        showToast('Could not parse JSON file');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  // Rated line current derived accurately for both 3Φ AC and Mechanical modes
  const ratedCurrentA =
    state.motor.mode === 'ac3'
      ? state.motor.currentA
      : (res.powerInKw * 1000) /
        (Math.sqrt(3) * Math.max(100, state.motor.voltageV) * Math.max(0.1, state.motor.powerFactor));

  const handleDolInject = () => {
    if (!powered) {
      showToast('Close Main Breaker (I · ON) before injecting DOL start');
      return;
    }
    stopDolTransient();
    setRunning(true);
    sfx.playDolInject(state.motor.frequencyHz);

    const durationMs = 2600;
    const startTs = performance.now();
    const baseTorqueNm = res.torqueNomNm;
    const ks = Math.max(1, state.motor.serviceFactor);
    const sn = getRatedSlip(state.motor);
    const ratedPf = Math.max(0.15, Math.min(0.99, state.motor.powerFactor));
    const lockedRotorPf = Math.min(ratedPf, 0.30);
    let peakTorqueMul = 1;
    let trippedFault = false;

    showToast('DOL Inject: full-voltage locked-rotor start surge (~6.2× I_n)');

    const tick = (now: number) => {
      const u = Math.min(1, (now - startTs) / durationMs);
      // Realistic induction-motor S-curve acceleration from standstill (0 rpm) to rated speed (1 - sn) * n_s
      const speedFactor =
        u < 0.08
          ? 0.03 * (u / 0.08)
          : u < 0.72
            ? 0.03 + 0.87 * Math.pow((u - 0.08) / 0.64, 1.55)
            : Math.min(1, 0.90 + 0.10 * (1 - Math.pow(1 - (u - 0.72) / 0.28, 2.2)));

      const speedFracOfSync = speedFactor * (1 - sn);

      // Exact Kloss induction motor steady characteristic + decaying switching air-gap ripple
      const klossTorque = evalInductionTorqueMul(speedFracOfSync, sn, 2.55);
      const airGapRipple = Math.exp(-5.0 * u) * Math.sin(u * Math.PI * 10) * 0.42;
      const settleBlend = u > 0.82 ? (u - 0.82) / 0.18 : 0;
      const torqueMultiplier = Math.max(
        0.92,
        (klossTorque + airGapRipple) * (1 - settleBlend) + 1.0 * settleBlend
      );
      if (torqueMultiplier > peakTorqueMul) peakTorqueMul = torqueMultiplier;

      // High locked-rotor inrush (~6.2× I_n) decaying smoothly along rotor acceleration
      const currentMultiplier = Math.max(1, 1 + 5.2 * Math.pow(1 - speedFactor, 1.45));

      // Real power factor dips heavily at locked rotor (~0.30 lagging) and recovers to rated cosφ
      const pfLive = lockedRotorPf + (ratedPf - lockedRotorPf) * Math.pow(speedFactor, 1.8);

      const liveUtil = res.peakUtilizationPct * (torqueMultiplier / ks);
      if (liveUtil > 100 && !trippedFault) {
        trippedFault = true;
        sfx.playFaultAlarm(1);
      }

      if (u < 1) {
        setDolTransient({
          active: true,
          progress: u,
          speedFactor,
          torqueMultiplier,
          currentMultiplier,
          pfLive,
        });
        dolRafRef.current = requestAnimationFrame(tick);
      } else {
        dolRafRef.current = null;
        setDolTransient(null);
        showToast(
          `DOL settled · Peak ${peakTorqueMul.toFixed(2)}× Tnom (${(baseTorqueNm * peakTorqueMul).toFixed(0)} N·m) · ${
            trippedFault ? 'TRANSIENT OVERLOAD' : 'SAFE'
          }`
        );
      }
    };

    dolRafRef.current = requestAnimationFrame(tick);
  };

  // Live transient display metrics (falls back identically to steady-state when idle)
  const dolTorqueFactor = dolTransient?.active ? dolTransient.torqueMultiplier : 1;
  const dolStressScale = dolTransient?.active
    ? dolTorqueFactor / Math.max(1, state.motor.serviceFactor)
    : 1;
  const liveTorqueDisplayNm = dolTransient?.active
    ? res.torqueNomNm * dolTorqueFactor
    : res.torqueDesignNm;
  const liveUtilPct = res.peakUtilizationPct * dolStressScale;
  const liveMinSF = res.minSF / Math.max(0.01, dolStressScale);
  const liveTwistDegPerM = res.twistDegPerM * dolStressScale;
  const liveTwistDeg = res.twistDeg * dolStressScale;
  const liveSpeedRpm = dolTransient?.active ? res.speedRpm * dolTransient.speedFactor : res.speedRpm;
  const liveOmegaRadS = (2 * Math.PI * liveSpeedRpm) / 60;
  const liveStatus = !motorActive
    ? res.overallStatus
    : dolTransient?.active
      ? liveUtilPct > 100
        ? 'FAULT'
        : liveUtilPct > 75
          ? 'WARN'
          : 'SAFE'
      : res.overallStatus;
  const blueprintRes = useMemo(
    () =>
      dolTransient?.active
        ? {
            ...res,
            speedRpm: Math.max(40, liveSpeedRpm),
            overallStatus: liveStatus,
          }
        : res,
    [dolTransient, res, liveSpeedRpm, liveStatus]
  );

  const torqueGaugeMax = Math.max(200, Math.ceil((res.torqueDesignNm * 1.55) / 50) * 50);
  const sfGaugeMax = Math.max(5, Math.ceil(Math.max(res.minSF, state.motor.targetSF * 2)));

  return (
    <>
      <div className="no-print min-h-screen p-2.5 sm:p-5 lg:p-6">
        {/* Outer Vintage Hammered Steel Electrical Box */}
        <div className="cabinet-enclosure max-w-[1520px] mx-auto rounded-[8px] p-3.5 sm:p-5 relative">
          {/* Enclosure Corner Slotted Pan-Head Screws */}
          <HexBolt angle={22} className="absolute top-2.5 left-2.5" />
          <HexBolt angle={-38} className="absolute top-2.5 right-2.5" />
          <HexBolt angle={64} className="absolute bottom-2.5 left-2.5" />
          <HexBolt angle={12} className="absolute bottom-2.5 right-2.5" />

          {/* Heavy-Duty Quarter-Turn Cabinet Door Latches (Right edge, desktop) */}
          <CabinetLatch className="hidden xl:flex absolute -right-[9px] top-1/4" />
          <CabinetLatch className="hidden xl:flex absolute -right-[9px] bottom-1/4" />

          {/* Inner Rubber Gasket Door Panel */}
          <div className="cabinet-gasket rounded-[4px] p-3 sm:p-4 mx-1.5 my-1">
            {/* Stamped Louver Vents + Engraved Riveted Brass Nameplate Header */}
            <header className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <VentLouvers count={4} className="hidden lg:flex shrink-0" />

              <div className="nameplate-metal flex-1 min-w-[280px] rounded-[3px] px-5 py-3 relative flex flex-wrap items-center justify-between gap-4">
                <BrassRivet className="absolute top-1.5 left-1.5" />
                <BrassRivet className="absolute top-1.5 right-1.5" />
                <BrassRivet className="absolute bottom-1.5 left-1.5" />
                <BrassRivet className="absolute bottom-1.5 right-1.5" />

                <div className="min-w-0 pl-2">
                  <div className="flex items-center gap-2 text-[10px] font-mono text-[#c5a86a]">
                    <span>{state.metadata.course}</span>
                    <span aria-hidden="true">·</span>
                    <span>UNIT {state.metadata.sampleId}</span>
                  </div>
                  <h1
                    className="text-lg sm:text-[22px] font-bold tracking-wider text-[#f3ebd1] leading-tight mt-0.5"
                    style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                  >
                    RIGID FLANGED SHAFT COUPLING ANALYZER
                  </h1>
                  <div className="font-mono text-[10px] text-[#b4ad99] mt-0.5">
                    Protected Shroud · DIN 6885-1 Parallel Keys · ISO Metric Bolts · 230/400V 3Φ Control Box
                  </div>
                </div>

                {/* Cabinet Header Controls: Close Door + Audio Console Trigger + Faceted Jewel Pilot Lamps */}
                <div className="flex flex-wrap items-center gap-2.5 mr-1">
                  <button
                    type="button"
                    onClick={handleCloseDoor}
                    title="Swing steel enclosure door shut"
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-[3px] border font-mono text-[10px] font-bold tracking-wider transition-colors cursor-pointer whitespace-nowrap bg-[#131618] border-[#495156] text-[#ded9c8] hover:border-[#d4a64a] hover:text-[#f3dc97]"
                  >
                    <DoorClosed className="w-3.5 h-3.5 text-[#c5a86a]" />
                    <span>CLOSE DOOR</span>
                  </button>

                  <div className="relative" ref={audioMenuRef}>
                    <button
                      type="button"
                      onClick={() => {
                        sfx.playLatchLock();
                        setAudioOpen((o) => !o);
                        setExportOpen(false);
                        setSaveOpen(false);
                      }}
                      aria-expanded={audioOpen}
                      aria-haspopup="dialog"
                      title="Audio Console — tune motor hum, relay resonance & siren pitch"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-[3px] border font-mono text-[10px] font-bold tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                        audioOpen
                          ? 'bg-[#2a2518] border-[#d4a64a] text-[#f3dc97] shadow-[0_0_12px_rgba(212,166,74,0.28)]'
                          : 'bg-[#131618] border-[#495156] text-[#ded9c8] hover:border-[#d4a64a] hover:text-[#f3dc97]'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[#d4a64a]" />
                      <span>AUDIO</span>
                      <span className="text-[9px] text-[#5cf2b9] tabular-nums">
                        {Math.round(audioSettings.masterVolume * 100)}%
                      </span>
                    </button>
                    {audioOpen && (
                      <AudioSettingsOverlay
                        settings={audioSettings}
                        motorFreqHz={state.motor.frequencyHz}
                        onChange={handleAudioSettingsChange}
                        onClose={() => {
                          sfx.playLatchLock();
                          setAudioOpen(false);
                        }}
                      />
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 sm:gap-3.5 px-3 py-2 rounded-[3px] bg-[#131618] border border-[#3a4044] shadow-inner">
                    <StatusLed label="PWR" symbol="●" active={powered} tone="amber" />
                    <StatusLed label="SAFE" symbol="●" active={powered && liveStatus === 'SAFE'} tone="safe" />
                    <StatusLed label="WARN" symbol="▲" active={powered && liveStatus === 'WARN'} tone="warn" />
                    <StatusLed label="FAULT" symbol="✖" active={powered && liveStatus === 'FAULT'} tone="fault" />
                  </div>
                </div>
              </div>

              <VentLouvers count={4} className="hidden lg:flex shrink-0" />
            </header>

            {/* Switchgear & Action Bar */}
            <div className="panel-plate rounded-[3px] px-3 py-2.5 mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <MainBreakerSwitch
                  isOn={powered}
                  trippedFault={liveStatus === 'FAULT'}
                  onToggle={() => {
                    const next = !powered;
                    sfx.playBreakerClack(next);
                    if (!next) {
                      stopDolTransient();
                      setRunning(false);
                    }
                    setPowered(next);
                  }}
                />

                <StartStopStation
                  powered={powered}
                  running={running}
                  dolActive={dolActive}
                  onStart={() => {
                    if (!powered) return;
                    stopDolTransient();
                    sfx.playContactorStart(state.motor.frequencyHz);
                    if (res.overallStatus === 'FAULT') {
                      setTimeout(() => sfx.playFaultAlarm(), 260);
                    }
                    setRunning(true);
                    showToast('Motor contactor KM1 energized — drive running');
                  }}
                  onStop={() => {
                    if (!powered) return;
                    stopDolTransient();
                    sfx.playContactorStop(state.motor.frequencyHz);
                    setRunning(false);
                    showToast('Motor stopped — contactor KM1 dropped out');
                  }}
                  onDolInject={handleDolInject}
                />

                <div className="h-10 w-[1px] bg-[#3f464b] hidden sm:block" />

                <label className="flex flex-col gap-1">
                  <span className="dymo-label self-start px-1.5 py-0.5 rounded-[1px] font-mono text-[8.5px] text-[#d4cdba]">
                    PRESET BENCH
                  </span>
                  <select
                    value={state.presetId === 'custom' ? '' : state.presetId}
                    onChange={(e) => handlePresetSelect(e.target.value)}
                    className="scada-input px-2.5 py-1.5 text-[11px] max-w-[270px]"
                  >
                    {state.presetId === 'custom' && <option value="">Custom Configuration</option>}
                    {PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.expectedTag}] {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Save Run Inline Popover */}
                <div className="relative" ref={saveMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      sfx.playLatchLock();
                      setSaveOpen((o) => !o);
                      setExportOpen(false);
                      setAudioOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono rounded-[2px] bg-[#161a1d] border border-[#495156] text-[#ece6d5] hover:border-[#d4a64a] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 text-[#d4a64a]" />
                    Save Run
                  </button>
                  {saveOpen && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveRun(runDraftLabel);
                      }}
                      className="absolute right-0 mt-1.5 z-30 w-64 p-2.5 rounded-[3px] bg-[#191e20] border border-[#6e5d38] shadow-2xl flex flex-col gap-2"
                    >
                      <label className="font-mono text-[10px] text-[#e5dec8]">Run Label for Comparison</label>
                      <input
                        type="text"
                        autoFocus
                        value={runDraftLabel}
                        onChange={(e) => setRunDraftLabel(e.target.value)}
                        placeholder={`Lab Run #${savedRuns.length + 1}`}
                        className="scada-input px-2 py-1 text-xs font-sans"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSaveOpen(false)}
                          className="px-2 py-1 text-[10.5px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-2.5 py-1 text-[10.5px] font-mono font-bold rounded-[2px] bg-[#d4a64a] text-[#14120c] hover:bg-[#e5be6b] cursor-pointer"
                        >
                          Save Snapshot
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Export Dropdown */}
                <div className="relative" ref={exportMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      sfx.playLatchLock();
                      setExportOpen((o) => !o);
                      setSaveOpen(false);
                      setAudioOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono rounded-[2px] bg-[#161a1d] border border-[#495156] text-[#f3dc97] hover:border-[#d4a64a] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export
                  </button>
                  {exportOpen && (
                    <div className="absolute right-0 mt-1.5 z-30 w-60 p-1.5 rounded-[3px] bg-[#191e20] border border-[#6e5d38] shadow-2xl flex flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="flex items-center gap-2 px-2.5 py-2 text-left text-[11px] font-mono text-[#e9e4d3] hover:bg-white/[0.06] rounded-[2px] cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                        Export CSV Report
                      </button>
                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="flex items-center gap-2 px-2.5 py-2 text-left text-[11px] font-mono text-[#e9e4d3] hover:bg-white/[0.06] rounded-[2px] cursor-pointer"
                      >
                        <FileJson className="w-3.5 h-3.5 shrink-0" />
                        Export JSON Backup
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExportOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex items-center gap-2 px-2.5 py-2 text-left text-[11px] font-mono text-[#c4beb0] hover:bg-white/[0.06] rounded-[2px] cursor-pointer border-t border-[#32383c] mt-0.5 pt-2"
                      >
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        Import JSON Backup
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExportOpen(false);
                          window.print();
                        }}
                        className="flex items-center gap-2 px-2.5 py-2 text-left text-[11px] font-mono text-[#a9a598] hover:bg-white/[0.06] rounded-[2px] cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 shrink-0" />
                        Browser Print Dialog
                      </button>
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportJson}
                    className="hidden"
                  />
                </div>

                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => void handleDownloadPdf()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono font-bold rounded-[2px] bg-[#d4a64a] text-[#14120c] hover:bg-[#e5be6b] disabled:opacity-60 disabled:cursor-wait transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  {pdfBusy ? 'Generating PDF…' : 'Print PDF'}
                </button>
              </div>
            </div>

            {/* Overload Fault Interlock Strip */}
            {powered && res.overallStatus === 'FAULT' && (
              <div className="mb-3 hazard-stripe hazard-stripe-active p-[2px] rounded-[3px]">
                <div className="px-3.5 py-2 rounded-[1px] bg-[#2a0c0c] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-red-100 text-xs font-mono">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>
                      <strong>FAULT INTERLOCK:</strong> {res.faultCount} critical check(s) failed — governing mode:{' '}
                      {res.governingCheck.component} {res.governingCheck.mode} (SF {res.governingCheck.sfGoverning.toFixed(2)}).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyRecommended}
                    className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-[2px] bg-red-600 text-white hover:bg-red-500 cursor-pointer whitespace-nowrap"
                  >
                    Auto-Size to Safe Spec
                  </button>
                </div>
              </div>
            )}

            {/* Main Console Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-[324px_1fr] gap-3 items-start">
              <ControlRack
                motor={state.motor}
                geometry={state.geometry}
                materials={state.materials}
                res={res}
                canUndo={undoGeometry !== null}
                onMotorChange={handleMotorChange}
                onGeometryChange={handleGeometryChange}
                onMaterialsChange={handleMaterialsChange}
                onApplyRecommended={handleApplyRecommended}
                onUndoGeometry={handleUndoGeometry}
              />

              <main className="flex flex-col gap-3 min-w-0">
                {/* Vintage Cream-Face Weston Analog Panel Meters */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <AnalogDialGauge
                    label={dolActive ? 'DOL SURGE TORQUE' : 'DESIGN TORQUE (Ks·Tnom)'}
                    value={motorActive ? Math.min(liveTorqueDisplayNm, torqueGaugeMax) : 0}
                    min={0}
                    max={torqueGaugeMax}
                    unit="N·m"
                    powered={powered}
                    fastResponse={dolActive}
                    warnZoneStart={Math.min(0.85, (res.maxAllowableTorqueNm / torqueGaugeMax) * 0.85)}
                    dangerZoneStart={Math.min(0.96, res.maxAllowableTorqueNm / torqueGaugeMax)}
                    formatVal={() => (motorActive ? liveTorqueDisplayNm.toFixed(1) : '0.0')}
                    status={motorActive ? liveStatus : undefined}
                  />
                  <AnalogDialGauge
                    label="MIN SAFETY FACTOR"
                    value={motorActive ? Math.min(liveMinSF, sfGaugeMax) : 0}
                    min={0}
                    max={sfGaugeMax}
                    unit={`target ${state.motor.targetSF.toFixed(1)}`}
                    powered={powered}
                    fastResponse={dolActive}
                    invertedZones
                    dangerZoneStart={1.2 / sfGaugeMax}
                    warnZoneStart={state.motor.targetSF / sfGaugeMax}
                    formatVal={() => (!motorActive ? 'STOP' : liveMinSF > 99 ? '>99' : liveMinSF.toFixed(2))}
                    status={motorActive ? liveStatus : undefined}
                  />
                  <AnalogDialGauge
                    label="PEAK UTILIZATION"
                    value={motorActive ? Math.min(liveUtilPct, 160) : 0}
                    min={0}
                    max={160}
                    unit="% of allow."
                    powered={powered}
                    fastResponse={dolActive}
                    warnZoneStart={75 / 160}
                    dangerZoneStart={100 / 160}
                    formatVal={() => (motorActive ? `${liveUtilPct.toFixed(0)}%` : '0%')}
                    status={motorActive ? liveStatus : undefined}
                  />
                </div>

                {/* Recessed Green-Phosphor VFD Digital Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5">
                  <LcdReadout
                    label={dolActive ? 'DOL INRUSH CURRENT' : 'SHAFT POWER P_OUT'}
                    value={
                      motorActive
                        ? dolActive
                          ? `${dolTransient!.currentMultiplier.toFixed(1)}×`
                          : res.powerOutKw.toFixed(2)
                        : '0.00'
                    }
                    unit={dolActive ? 'I_n' : 'kW'}
                    subtext={
                      !motorActive
                        ? 'DRIVE STOPPED'
                        : dolActive
                          ? `Surge ${(ratedCurrentA * dolTransient!.currentMultiplier).toFixed(0)} A`
                          : `Pin ${res.powerInKw.toFixed(2)} kW · η ${state.motor.efficiencyPct}%`
                    }
                    powered={powered}
                    status={dolActive ? 'WARN' : undefined}
                  />
                  <LcdReadout
                    label="SHAFT SPEED N"
                    value={motorActive ? liveSpeedRpm.toFixed(0) : '0'}
                    unit="rpm"
                    subtext={
                      !motorActive
                        ? 'PRESS START (I)'
                        : dolActive
                          ? `Accel ${(dolTransient!.speedFactor * 100).toFixed(0)}% · ω ${liveOmegaRadS.toFixed(1)}`
                          : `ω ${res.omegaRadS.toFixed(1)} rad/s`
                    }
                    powered={powered}
                  />
                  <LcdReadout
                    label={dolActive ? 'SURGE TORQUE T' : 'NOMINAL TORQUE'}
                    value={
                      motorActive
                        ? (dolActive ? liveTorqueDisplayNm : res.torqueNomNm).toFixed(1)
                        : '0.0'
                    }
                    unit="N·m"
                    subtext={
                      dolActive
                        ? `DOL ${dolTorqueFactor.toFixed(2)}× Tnom`
                        : `Ks=${state.motor.serviceFactor.toFixed(2)} → Td=${(motorActive ? res.torqueDesignNm : 0).toFixed(1)}`
                    }
                    powered={powered}
                    status={dolActive ? liveStatus : undefined}
                  />
                  <LcdReadout
                    label="TWIST ANGLE θ"
                    value={motorActive ? liveTwistDegPerM.toFixed(2) : '0.00'}
                    unit="°/m"
                    subtext={`Total ${(motorActive ? liveTwistDeg : 0).toFixed(3)}° / ${state.geometry.shaftSpanMm}mm`}
                    powered={powered}
                  />
                  <LcdReadout
                    label="GOVERNING CHECK"
                    value={res.governingCheck.component}
                    subtext={`${res.governingCheck.mode} · ${liveStatus}`}
                    powered={powered}
                    status={liveStatus}
                  />
                </div>

                {/* Dual Live CRT Blueprint Monitors */}
                <div className="grid grid-cols-1 xl:grid-cols-[1.58fr_1fr] gap-3">
                  <div className="crt-bezel rounded-[6px] p-1.5 flex flex-col gap-1">
                    <div className="flex items-center justify-between px-2 py-0.5 font-mono text-[9px] tracking-[0.14em] text-[#8f9b93] border-b border-[#252c2b]">
                      <span>CAD-400 · SECTION A-A CRT</span>
                      <span className={dolActive ? 'text-amber-300' : motorActive ? 'text-[#5cf2b9]' : powered ? 'text-[#f59e0b]' : 'text-[#56605a]'}>
                        {dolActive ? '⚡ DOL' : motorActive ? '● LIVE' : powered ? '▲ HOLD' : '○ OFF'}
                      </span>
                    </div>
                    <div
                      key={powered ? 'sec-crt-on' : 'sec-crt-off'}
                      className={`crt-screen-overlay rounded-[5px] bg-[#040d0a] ${powered ? 'crt-screen-active' : ''}`}
                    >
                      {motorActive && <div className="crt-refresh-bar" aria-hidden="true" />}
                      <CouplingCrossSectionSvg
                        geometry={state.geometry}
                        res={blueprintRes}
                        powered={motorActive}
                      />
                    </div>
                  </div>
                  <div className="crt-bezel rounded-[6px] p-1.5 flex flex-col gap-1">
                    <div className="flex items-center justify-between px-2 py-0.5 font-mono text-[9px] tracking-[0.14em] text-[#8f9b93] border-b border-[#252c2b]">
                      <span>CAD-400 · END VIEW CRT</span>
                      <span className={dolActive ? 'text-amber-300' : motorActive ? 'text-[#5cf2b9]' : powered ? 'text-[#f59e0b]' : 'text-[#56605a]'}>
                        {dolActive ? '⚡ DOL' : motorActive ? '● LIVE' : powered ? '▲ HOLD' : '○ OFF'}
                      </span>
                    </div>
                    <div
                      key={powered ? 'end-crt-on' : 'end-crt-off'}
                      className={`crt-screen-overlay rounded-[5px] bg-[#040d0a] ${powered ? 'crt-screen-active' : ''}`}
                    >
                      {motorActive && <div className="crt-refresh-bar" aria-hidden="true" />}
                      <CouplingEndViewSvg
                        geometry={state.geometry}
                        res={blueprintRes}
                        powered={motorActive}
                      />
                    </div>
                  </div>
                </div>
              </main>
            </div>

            {/* Lower CRT Oscilloscope & Diagnostic Drawer */}
            <div className="mt-3">
              <DiagnosticDrawer
                activeTab={activeTab}
                onTabChange={(t) => {
                  sfx.playTabSelect();
                  setActiveTab(t);
                }}
                motor={state.motor}
                geometry={state.geometry}
                materials={state.materials}
                res={res}
                powered={powered}
                running={running}
                dolTransient={dolTransient}
                savedRuns={savedRuns}
                metadata={state.metadata}
                metrology={metrology}
                onMetrologyChange={setMetrology}
                onApplyMeanToGeometry={(patch) => {
                  setUndoGeometry(state.geometry);
                  setState((prev) => ({
                    ...prev,
                    geometry: { ...prev.geometry, ...patch },
                  }));
                  showToast('Applied mean caliper measurements to active coupling model');
                }}
                onSelectHubMaterial={(hubId) => {
                  setState((prev) => ({
                    ...prev,
                    materials: { ...prev.materials, hubId },
                  }));
                  showToast('Updated hub & flange material from mass verification');
                }}
                onApplyRecommended={handleApplyRecommended}
                onMetadataChange={handleMetadataChange}
                onLoadRun={handleLoadRun}
                onDeleteRun={handleDeleteRun}
                onSaveRunQuick={handleSaveRun}
              />
            </div>

            {/* Bottom Enclosure Vent & Group Footer */}
            <footer className="mt-3 px-2 flex flex-wrap items-center justify-between gap-3 text-[10.5px] font-mono text-[#8d9187]">
              <div className="flex items-center gap-3">
                <span className="dymo-label px-2 py-0.5 rounded-[1px] text-[#c7c0ac]">
                  {state.metadata.groupNumber}
                </span>
                <span>{state.metadata.university}</span>
              </div>
              <div className="flex items-center gap-4">
                <span>Offline-ready · Local browser storage</span>
                <VentLouvers count={2} className="hidden sm:flex w-16" />
              </div>
            </footer>
          </div>

          {toast && (
            <div
              role="status"
              className="fixed bottom-5 right-5 z-50 px-3.5 py-2 rounded-[2px] bg-[#141918] border border-[#d4a64a] text-[#f3dc97] font-mono text-xs shadow-2xl"
            >
              {toast}
            </div>
          )}
        </div>
      </div>

      {/* Full-Screen 3D Closed Electrical Enclosure Door Intro */}
      <EnclosureDoorOverlay
        doorState={doorState}
        course={state.metadata.course}
        sampleId={state.metadata.sampleId}
        groupNumber={state.metadata.groupNumber}
        university={state.metadata.university}
        onUnlatch={handleUnlatchDoor}
      />

      {/* Clean Light-Paper Academic Print-to-PDF Report */}
      <PrintReport state={state} res={res} savedRuns={savedRuns} />
    </>
  );
}
