/**
 * Offline vanilla JS frontend for the Rigid Flanged Shaft Coupling Analyzer (Python).
 * Replicates the complete React SCADA control cabinet UI, 3D enclosure door, Web Audio
 * SFX console, 4-channel P31 CRT oscilloscope, metrology & ISO fits bench, interactive
 * PCC-1 star-pattern bolt tightening simulator, and print report using the Python API.
 */
(function () {
  'use strict';

  const NUT_FACTORS = [
    { id: 'dry',   label: 'Dry Steel (K = 0.20)',        k: 0.20 },
    { id: 'oiled', label: 'Lightly Oiled (K = 0.15)',    k: 0.15 },
    { id: 'moly',  label: 'Moly Lubricated (K = 0.12)',  k: 0.12 },
  ];

  const PASS_FRACS = [
    { idx: 0, label: 'Pass 1 · Snug (30%)',    frac: 0.30, short: '30%' },
    { idx: 1, label: 'Pass 2 · Stage (60%)',   frac: 0.60, short: '60%' },
    { idx: 2, label: 'Pass 3 · Final (100%)',  frac: 1.00, short: '100%' },
    { idx: 3, label: 'Pass 4 · Check (CW)',    frac: 1.00, short: 'CHK' },
  ];

  const DRAWER_TABS = [
    { id: 'scope',      label: 'Oscilloscope' },
    { id: 'metrology',  label: 'Metrology & Fits' },
    { id: 'torque',     label: 'Torque Sequence' },
    { id: 'reverse',    label: 'Reverse Sizing' },
    { id: 'validation', label: 'Validation' },
    { id: 'equations',  label: 'Equations' },
    { id: 'bom',        label: 'BOM & Mass' },
    { id: 'compare',    label: 'Compare Runs' },
    { id: 'metadata',   label: 'Metadata' },
  ];

  const AUDIO_FADERS = [
    { key: 'masterVolume',   label: 'Master Output',    min: 0,   max: 1.5, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'humVolume',      label: 'Motor & Fan Hum',  min: 0,   max: 2.0, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
    { key: 'relayResonance', label: 'Relay Resonance',  min: 0.2, max: 2.0, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'alarmPitch',     label: 'Alarm Pitch',      min: 0.6, max: 1.8, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    { key: 'crtWarmth',      label: 'CRT Whine Warmth', min: 0,   max: 1.5, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  ];

  const app = {
    state: null,
    savedRuns: [],
    metrology: null,
    torque: { specKey: '', nutFactorId: 'dry', activePass: 0, seqErrors: 0, records: { '0': [], '1': [], '2': [], '3': [] } },
    audio: window.DEFAULT_AUDIO_SETTINGS ? { ...window.DEFAULT_AUDIO_SETTINGS } : {
      masterVolume: 1.0, humVolume: 1.0, relayResonance: 1.0, alarmPitch: 1.0, crtWarmth: 0.45,
    },
    catalog: null,
    solved: null,

    // UI state
    powered: true,
    running: true,
    activeTab: 'scope',
    scopeMode: 'torque-speed',
    hoverX: null,
    doorState: 'closed',
    undoGeometry: null,
    baselineId: '',
    runDraftLabel: '',
    pdfBusy: false,
    exportOpen: false,
    saveOpen: false,
    audioOpen: false,
    openSections: { drive: true, crit: true, mat: true, geo: true },

    // Torque simulator ephemeral UI
    wrenchReading: '',
    torqueBanner: null,

    // DOL transient & timers
    dolTransient: null,
    dolRafId: null,
    dolTrail: [],
    wasDolActive: false,
    lastTrailKey: '',
    scopeRafId: null,
    scopePhase: 0,
    scopeLastFrame: null,
    doorTimers: [],
    toastTimer: null,
    prevStatus: null,
    lastAlertMs: 0,
    saveStateTimer: null,
    saveMetrologyTimer: null,
    saveTorqueTimer: null,
    saveAudioTimer: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmt(val, dec = 2) {
    const n = Number(val);
    return Number.isFinite(n) ? n.toFixed(dec) : '0.00';
  }

  function fmtSigned(val, dec = 1) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0';
    return (n >= 0 ? '+' : '') + n.toFixed(dec);
  }

  function statusColorClass(status) {
    if (status === 'FAULT' || status === 'UNDERSIZED' || status === 'MISMATCH') return 'c-fault';
    if (status === 'WARN' || status === 'OVERSIZED') return 'c-warn';
    if (status === 'SAFE' || status === 'OK' || status === 'MATCH') return 'c-safe';
    return 'c-muted';
  }

  function statusBadgeHtml(status) {
    const cls = statusColorClass(status);
    return `<span class="font-mono ${cls}" style="font-weight:700">${esc(status)}</span>`;
  }

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    if (app.toastTimer) window.clearTimeout(app.toastTimer);
    app.toastTimer = window.setTimeout(() => el.classList.add('hidden'), 2800);
  }

  function copyText(text, label) {
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(`${label} copied to clipboard`);
      } catch {
        showToast('Clipboard unavailable');
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(`${label} copied to clipboard`)).catch(fallback);
    } else {
      fallback();
    }
  }

  async function apiJson(url, options) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const err = await res.json();
        if (err && err.error) msg = err.error;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    return res.json();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Exact match to solver.py / Oscilloscope.tsx
  function getRatedSlipLocal(motor) {
    if (motor.mode === 'ac3') return Math.max(0.015, Math.min(0.12, Number(motor.slipPct) / 100));
    return 0.035;
  }

  function evalInductionTorqueMul(speedFracOfSync, ratedSlip, breakdownMul = 2.55) {
    const s = Math.max(0, Math.min(1, 1 - speedFracOfSync));
    if (s <= 1e-4) return 0;
    const sn = Math.max(0.015, Math.min(0.12, ratedSlip));
    const kb = Math.max(1.5, breakdownMul);
    const sm = sn * (kb + Math.sqrt(kb * kb - 1));
    const baseKloss = (2 * kb) / (s / sm + sm / s);
    const deepBarProgress = Math.max(0, (s - sn) / Math.max(0.01, 1 - sn));
    const lockedRotorBoost = 1 + 0.85 * Math.pow(deepBarProgress, 2.2);
    return Math.min(kb * 1.02, baseKloss * lockedRotorBoost);
  }

  function generateStarOrder(n) {
    const count = Math.max(3, Math.min(12, Math.floor(Number(n) + 0.5)));
    if (count === 3) return [0, 1, 2];
    if (count === 4) return [0, 2, 1, 3];
    if (count === 6) return [0, 3, 1, 4, 2, 5];
    if (count === 8) return [0, 4, 2, 6, 1, 5, 3, 7];
    if (count === 10) return [0, 5, 2, 7, 4, 9, 1, 6, 3, 8];
    if (count === 12) return [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11];
    const order = [];
    const used = new Set();
    const half = Math.floor(count / 2);
    let cur = 0;
    for (let i = 0; i < count; i++) {
      while (used.has(cur)) cur = (cur + 1) % count;
      order.push(cur);
      used.add(cur);
      const opp = (cur + half) % count;
      if (!used.has(opp) && order.length < count) {
        order.push(opp);
        used.add(opp);
      }
      cur = (cur + Math.max(1, Math.floor(count / 4))) % count;
      if (order.length >= count) break;
    }
    return order.slice(0, count);
  }

  function formatBoltClock(idx, count) {
    if (count === 8) return ['12:00', '1:30', '3:00', '4:30', '6:00', '7:30', '9:00', '10:30'][idx];
    if (count === 4) return ['12:00', '3:00', '6:00', '9:00'][idx];
    if (count === 6) return ['12:00', '2:00', '4:00', '6:00', '8:00', '10:00'][idx];
    if (count === 12) return `${idx === 0 ? 12 : idx}:00`;
    return `${Math.floor((idx * 360) / count + 0.5)}°`;
  }

  function cabinetAudible() {
    return app.doorState === 'open' || app.doorState === 'opening';
  }

  function syncAudioHum() {
    if (!window.sfx || !app.state || !app.solved) return;
    const res = app.solved.res;
    const motorActive = app.powered && app.running && cabinetAudible();
    const overloaded = res.overallStatus === 'FAULT' || res.overallStatus === 'WARN';
    const loadRatio = Math.max(0.25, Math.min(1.6, res.peakUtilizationPct / 100));
    window.sfx.syncMotorHum(motorActive, Number(app.state.motor.frequencyHz) || 50, loadRatio, overloaded);
  }

  function checkStatusAlarm(newStatus) {
    if (app.prevStatus === null) {
      app.prevStatus = newStatus;
      return;
    }
    if (newStatus === app.prevStatus) return;
    const now = performance.now();
    if (app.powered && cabinetAudible() && now - app.lastAlertMs > 550) {
      app.lastAlertMs = now;
      if (newStatus === 'FAULT') window.sfx.playFaultAlarm(2);
      else if (newStatus === 'WARN') window.sfx.playWarningChirp();
      else if (newStatus === 'SAFE') window.sfx.playSafeChime();
    }
    app.prevStatus = newStatus;
  }

  // Persistence helpers
  function scheduleStateSave() {
    if (app.saveStateTimer) window.clearTimeout(app.saveStateTimer);
    app.saveStateTimer = window.setTimeout(async () => {
      try {
        const out = await apiJson('/api/state', {
          method: 'POST',
          body: JSON.stringify({ state: app.state, powered: app.powered }),
        });
        if (out && out.solved) {
          app.solved = out.solved;
          checkStatusAlarm(out.solved.res.overallStatus);
          renderAllDynamic();
        }
      } catch (err) {
        showToast(`Save failed: ${err.message}`);
      }
    }, 90);
  }

  function scheduleMetrologySave(immediate = false) {
    const run = async () => {
      try {
        const out = await apiJson('/api/metrology', {
          method: 'POST',
          body: JSON.stringify({ metrology: app.metrology }),
        });
        if (out && out.solved) {
          app.solved = out.solved;
          renderAllDynamic();
        }
      } catch (err) {
        showToast(`Metrology save failed: ${err.message}`);
      }
    };
    if (app.saveMetrologyTimer) window.clearTimeout(app.saveMetrologyTimer);
    if (immediate) run();
    else app.saveMetrologyTimer = window.setTimeout(run, 140);
  }

  function scheduleTorqueSave() {
    if (app.saveTorqueTimer) window.clearTimeout(app.saveTorqueTimer);
    app.saveTorqueTimer = window.setTimeout(async () => {
      try {
        await apiJson('/api/torque', {
          method: 'POST',
          body: JSON.stringify({ torque: app.torque }),
        });
      } catch { /* ignore */ }
    }, 140);
  }

  function scheduleAudioSave() {
    if (app.saveAudioTimer) window.clearTimeout(app.saveAudioTimer);
    app.saveAudioTimer = window.setTimeout(async () => {
      try {
        await apiJson('/api/audio', {
          method: 'POST',
          body: JSON.stringify({ audio: app.audio }),
        });
      } catch { /* ignore */ }
    }, 160);
  }

  async function applyStateChange(mutator, rerenderRack = true) {
    mutator(app.state);
    try {
      const out = await apiJson('/api/state', {
        method: 'POST',
        body: JSON.stringify({ state: app.state, powered: app.powered }),
      });
      if (out && out.solved) {
        app.solved = out.solved;
        checkStatusAlarm(out.solved.res.overallStatus);
        syncTorqueSpecKey();
        if (rerenderRack) renderControlRack();
        renderHeaderAndMetadata();
        renderSwitchgear();
        renderFaultBanner();
        renderGauges();
        renderLcds();
        renderSchematics();
        renderDrawerContent();
        renderPrintReport();
        syncAudioHum();
      }
    } catch (err) {
      showToast(`Calculation error: ${err.message}`);
    }
  }

  function ensureTorqueRecords() {
    if (!app.torque || typeof app.torque !== 'object') {
      app.torque = { specKey: '', nutFactorId: 'dry', activePass: 0, seqErrors: 0, records: { '0': [], '1': [], '2': [], '3': [] } };
    }
    if (!app.torque.records) app.torque.records = { '0': [], '1': [], '2': [], '3': [] };
    for (let i = 0; i < 4; i++) {
      const k = String(i);
      if (!Array.isArray(app.torque.records[k])) app.torque.records[k] = [];
    }
    if (typeof app.torque.activePass !== 'number') app.torque.activePass = 0;
    if (typeof app.torque.seqErrors !== 'number') app.torque.seqErrors = 0;
    if (!app.torque.nutFactorId) app.torque.nutFactorId = 'dry';
  }

  function currentTorqueSpecKey() {
    const g = app.state.geometry;
    const m = app.state.materials;
    return `${g.n}xM${g.db}-${m.boltId}-${g.Dbc}`;
  }

  function syncTorqueSpecKey() {
    ensureTorqueRecords();
    const key = currentTorqueSpecKey();
    if (app.torque.specKey && app.torque.specKey !== key) {
      app.torque = {
        specKey: key,
        nutFactorId: app.torque.nutFactorId || 'dry',
        activePass: 0,
        seqErrors: 0,
        records: { '0': [], '1': [], '2': [], '3': [] },
      };
      app.torqueBanner = null;
      scheduleTorqueSave();
    } else if (!app.torque.specKey) {
      app.torque.specKey = key;
    }
  }

  function getActiveBoltTargetTorque() {
    const g = app.state.geometry;
    const boltMat = app.catalog.boltMaterials.find((b) => b.id === app.state.materials.boltId) || app.catalog.boltMaterials[2];
    const spec = app.catalog.isoBoltSpecs[String(g.db)] || app.catalog.isoBoltSpecs['12'];
    const nf = NUT_FACTORS.find((x) => x.id === app.torque.nutFactorId) || NUT_FACTORS[0];
    const proofStress = 0.9 * boltMat.sy;
    const preloadN = 0.7 * proofStress * spec.stressArea;
    const targetNm = nf.k * preloadN * (Number(g.db) / 1000);
    return {
      nBolts: Math.max(2, Math.floor(Number(g.n) + 0.5)),
      db: Number(g.db),
      boltMat,
      spec,
      nutFactor: nf,
      preloadKn: preloadN / 1000,
      targetNm,
      totalClampKn: (preloadN / 1000) * Math.max(2, Math.floor(Number(g.n) + 0.5)),
    };
  }

  function getPassOrder(passIdx, nBolts) {
    return passIdx === 3 ? Array.from({ length: nBolts }, (_, i) => i) : generateStarOrder(nBolts);
  }

  // ==================== DOOR CHOREOGRAPHY ====================
  function clearDoorTimers() {
    app.doorTimers.forEach((id) => window.clearTimeout(id));
    app.doorTimers = [];
  }

  function applyDoorDom() {
    const overlay = $('door-overlay');
    const backdrop = $('door-backdrop');
    const panel = $('door-panel');
    const topLbl = $('latch-top-lbl');
    const bar = $('latch-bar');
    const botLbl = $('latch-bot-lbl');
    const hint = $('latch-hint');
    if (!overlay || !panel) return;

    const ds = app.doorState;
    if (ds === 'open') {
      overlay.classList.add('hidden');
      return;
    }
    overlay.classList.remove('hidden');
    panel.classList.remove('door-panel-closed', 'door-panel-unlatching', 'door-panel-opening', 'door-panel-closing');
    panel.classList.add(`door-panel-${ds}`);
    if (backdrop) backdrop.style.opacity = ds === 'opening' ? '0' : '1';
    if (topLbl) topLbl.textContent = ds === 'unlatching' || ds === 'opening' ? 'OPEN' : 'LOCKED';
    if (bar) bar.classList.toggle('turned', ds === 'unlatching' || ds === 'opening');
    if (botLbl) botLbl.textContent = ds === 'closing' ? 'SEALING' : '1/4 TURN';
    if (hint) {
      hint.textContent = ds === 'closed' ? 'CLICK LATCH TO OPEN' : ds === 'closing' ? 'LATCHING DOOR...' : 'OPENING PANEL...';
      hint.classList.toggle('latch-hint-pulse', ds === 'closed');
    }
  }

  function handleUnlatchDoor() {
    if (app.doorState !== 'closed') return;
    clearDoorTimers();
    window.sfx.unlock();
    window.sfx.playDoorLatch();
    app.doorState = 'unlatching';
    applyDoorDom();

    const t1 = window.setTimeout(() => {
      app.doorState = 'opening';
      applyDoorDom();
      window.sfx.playHingeCreak();
      syncAudioHum();
    }, 220);

    const t2 = window.setTimeout(() => {
      if (app.powered) window.sfx.playDegaussZap(0.8);
    }, 640);

    const t3 = window.setTimeout(() => {
      app.doorState = 'open';
      applyDoorDom();
      syncAudioHum();
      scheduleScopeDraw();
    }, 1220);

    app.doorTimers = [t1, t2, t3];
  }

  function handleCloseDoor() {
    if (app.doorState !== 'open') return;
    clearDoorTimers();
    stopDolTransient();
    app.audioOpen = false;
    $('audio-popover').classList.add('hidden');
    $('btn-audio-toggle').classList.remove('active');
    $('btn-audio-toggle').setAttribute('aria-expanded', 'false');
    window.sfx.unlock();
    window.sfx.playDoorClose();
    app.doorState = 'closing';
    applyDoorDom();
    syncAudioHum();

    const t = window.setTimeout(() => {
      app.doorState = 'closed';
      applyDoorDom();
    }, 700);
    app.doorTimers = [t];
  }

  // ==================== DOL TRANSIENT ====================
  function stopDolTransient() {
    if (app.dolRafId !== null) {
      cancelAnimationFrame(app.dolRafId);
      app.dolRafId = null;
    }
    app.dolTransient = null;
    renderSwitchgear();
    renderGauges();
    renderLcds();
    renderScopeHeader();
    scheduleScopeDraw();
  }

  function handleDolInject() {
    if (!app.powered) return;
    window.sfx.unlock();
    if (app.dolRafId !== null) cancelAnimationFrame(app.dolRafId);
    app.running = true;
    app.activeTab = 'scope';
    renderDrawerTabs();
    renderDrawerContent();

    const freqHz = Number(app.state.motor.frequencyHz) || 50;
    window.sfx.playDolInject(freqHz);

    const ratedSlip = getRatedSlipLocal(app.state.motor);
    const startMs = performance.now();
    const durationMs = 2600;
    app.dolTrail = [];
    app.wasDolActive = true;

    const tick = (now) => {
      const p = Math.min(1, (now - startMs) / durationMs);
      const easeSpeed = p < 0.85 ? Math.pow(p / 0.85, 2) * (3 - 2 * (p / 0.85)) : 1;
      const speedFracOfSync = Math.min(1 - ratedSlip, easeSpeed * (1 - ratedSlip));
      const speedFactor = speedFracOfSync / Math.max(0.5, 1 - ratedSlip);
      const baseMul = evalInductionTorqueMul(speedFracOfSync, ratedSlip, 2.55);
      const ripple = Math.exp(-3.6 * p) * Math.sin(p * 42) * 0.28;
      const torqueMul = p > 0.9 ? baseMul + (1 - baseMul) * ((p - 0.9) / 0.1) : Math.max(0.85, baseMul + ripple);
      const inrush = 1 + 5.2 * (1 - Math.pow(speedFactor, 1.85));
      const ratedPf = Math.max(0.55, Math.min(0.96, Number(app.state.motor.powerFactor) || 0.85));
      const pfLive = 0.24 + (ratedPf - 0.24) * Math.pow(speedFactor, 1.35);

      app.dolTransient = {
        active: true,
        progress: p,
        speedFactor,
        torqueMultiplier: torqueMul,
        currentMultiplier: inrush,
        pfLive,
      };
      const res = app.solved.res;
      app.dolTrail.push({
        speedRpm: res.speedRpm * speedFactor,
        torqueNm: res.torqueNomNm * torqueMul,
      });
      if (app.dolTrail.length > 260) app.dolTrail.shift();

      renderSwitchgear();
      renderGauges();
      renderLcds();
      renderScopeHeader();
      scheduleScopeDraw();

      if (p < 1) {
        app.dolRafId = requestAnimationFrame(tick);
      } else {
        app.dolRafId = null;
        app.dolTransient = null;
        app.wasDolActive = false;
        renderSwitchgear();
        renderGauges();
        renderLcds();
        renderScopeHeader();
        scheduleScopeDraw();
      }
    };
    app.dolRafId = requestAnimationFrame(tick);
  }

  // ==================== HEADER, SWITCHGEAR, GAUGES, LCDS, SCHEMATICS ====================
  function renderHeaderAndMetadata() {
    const md = app.state.metadata;
    const status = app.solved.res.overallStatus;
    $('hdr-course').textContent = md.course || 'MECH 304';
    $('hdr-sample').textContent = md.sampleId || 'RFC-01';
    $('ftr-group').textContent = md.groupNumber || 'Group 01';
    $('ftr-univ').textContent = md.university || 'University';
    $('door-group').textContent = md.groupNumber || 'Group 01';
    $('door-sample').textContent = md.sampleId || 'RFC-01';
    $('door-course').textContent = md.course || 'MECH 304';
    $('door-univ').textContent = md.university || 'University';
    $('hdr-audio-pct').textContent = `${Math.round(app.audio.masterVolume * 100)}%`;

    const setLed = (id, lblId, on, cls, colorOn) => {
      const el = $(id);
      const lb = $(lblId);
      if (!el || !lb) return;
      el.classList.toggle('on', on);
      el.classList.toggle('off', !on);
      el.classList.remove('lamp-breathe', 'lamp-fault-pulse');
      if (on) el.classList.add(cls);
      lb.style.color = on ? colorOn : '#7c827b';
    };
    setLed('led-pwr', 'lbl-pwr', app.powered, 'lamp-breathe', '#fcd34d');
    setLed('led-safe', 'lbl-safe', app.powered && status === 'SAFE', 'lamp-breathe', '#6ee7b7');
    setLed('led-warn', 'lbl-warn', app.powered && status === 'WARN', 'lamp-breathe', '#fcd34d');
    setLed('led-fault', 'lbl-fault', app.powered && status === 'FAULT', 'lamp-fault-pulse', '#fca5a5');
  }

  function renderAudioFaders() {
    const wrap = $('audio-faders');
    if (!wrap) return;
    wrap.innerHTML = AUDIO_FADERS.map((f) => {
      const val = Number(app.audio[f.key] ?? 1);
      return `
        <div class="field-row">
          <div class="field-row-top font-mono" style="font-size:10.5px">
            <span style="color:#ded9c8">${esc(f.label)}</span>
            <span class="c-brass tabular-nums" id="aud-val-${esc(f.key)}">${esc(f.fmt(val))}</span>
          </div>
          <input type="range" class="scada-slider" data-audio-key="${esc(f.key)}" min="${f.min}" max="${f.max}" step="${f.step}" value="${val}" />
        </div>`;
    }).join('');
    wrap.querySelectorAll('[data-audio-key]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const key = e.target.getAttribute('data-audio-key');
        const val = Number(e.target.value);
        app.audio = window.sfx.updateSettings({ [key]: val });
        const meta = AUDIO_FADERS.find((x) => x.key === key);
        const valEl = $(`aud-val-${key}`);
        if (valEl && meta) valEl.textContent = meta.fmt(val);
        $('hdr-audio-pct').textContent = `${Math.round(app.audio.masterVolume * 100)}%`;
        scheduleAudioSave();
      });
    });
  }

  function renderSwitchgear() {
    const res = app.solved.res;
    const isOn = app.powered;
    const faulted = res.overallStatus === 'FAULT';
    const dolActive = Boolean(app.dolTransient && app.dolTransient.active);
    const latched = isOn && app.running;

    $('btn-breaker').setAttribute('aria-pressed', String(isOn));
    $('brk-i').className = `font-mono ${isOn ? 'c-safe' : 'c-slate'}`;
    $('brk-0').className = `font-mono ${!isOn ? '' : 'c-slate'}`;
    $('brk-handle').className = `breaker-handle ${isOn ? 'on' : 'off'}`;
    $('brk-status').textContent = !isOn ? 'ISOLATED (OFF)' : faulted ? 'OVERLOAD · ON' : 'ENERGIZED (ON)';
    $('brk-status').className = `font-mono ${!isOn ? 'c-slate' : faulted ? 'c-fault' : 'c-safe'}`;
    $('brk-sub').textContent = !isOn ? 'Click to energize' : faulted ? 'Click to isolate' : '230/400V · 3Φ';

    $('btn-start').disabled = !isOn;
    $('btn-stop').disabled = !isOn;
    $('btn-dol').disabled = !isOn || dolActive;
    $('cap-start').className = `pb-cap start ${latched ? 'latched' : ''}`;
    $('cap-stop').className = `pb-cap stop ${isOn && !app.running ? 'latched' : ''}`;
    $('cap-dol').className = `pb-cap dol ${dolActive ? 'active' : ''}`;
    $('lbl-dol').textContent = dolActive ? 'DOL...' : 'INJECT';
    $('motor-ctrl-status').textContent = !isOn ? 'LOCKED OUT' : dolActive ? 'DOL SURGE' : latched ? 'RUN · LATCH' : 'STANDBY';
    $('motor-ctrl-status').className = `font-mono ${!isOn ? 'c-slate' : dolActive ? 'c-warn' : latched ? 'c-safe' : 'c-warn'}`;
    $('motor-ctrl-sub').textContent = !isOn ? 'Breaker open' : dolActive ? '6× I_inrush' : latched ? 'Contactor KM1' : 'Press START';

    const sel = $('preset-select');
    if (sel) {
      if (sel.options.length === 0) {
        sel.innerHTML = app.catalog.presets
          .map((p) => `<option value="${esc(p.id)}">${esc(p.name)} [${esc(p.expectedTag)}]</option>`)
          .join('') + '<option value="custom">Custom Configuration</option>';
      }
      sel.value = app.state.presetId || 'custom';
    }
  }

  function renderFaultBanner() {
    const res = app.solved.res;
    const banner = $('fault-banner');
    if (!banner) return;
    if (app.powered && res.overallStatus === 'FAULT') {
      banner.classList.remove('hidden');
      $('fault-banner-text').innerHTML = `<strong>FAULT INTERLOCK:</strong> ${esc(res.faultCount)} critical check(s) failed — governing mode: ${esc(res.governingCheck.component)} (${esc(res.governingCheck.mode)}) at SF = ${fmt(res.governingCheck.sfGoverning, 2)} (target ${fmt(res.governingCheck.targetSF, 1)}).`;
    } else {
      banner.classList.add('hidden');
    }
  }

  function buildAnalogGaugeHtml(opts) {
    const { id, label, value, min, max, unit, powered, warnZoneStart = 0.6, dangerZoneStart = 0.8, invertedZones = false, formatVal, status, fastResponse = false } = opts;
    const cx = 100;
    const cy = 98;
    const r = 68;
    const startAngle = -148;
    const sweepAngle = 116;
    const polar = (deg, radius) => {
      const rad = (deg * Math.PI) / 180;
      return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
    };
    const arcPath = (fStart, fEnd, radius) => {
      const a1 = startAngle + Math.max(0, Math.min(1, fStart)) * sweepAngle;
      const a2 = startAngle + Math.max(0, Math.min(1, fEnd)) * sweepAngle;
      const p1 = polar(a1, radius);
      const p2 = polar(a2, radius);
      return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    };
    const safeMax = Math.max(min + 1e-6, max);
    const frac = powered ? Math.max(0, Math.min(1, (value - min) / (safeMax - min))) : 0;
    const needleAngle = startAngle + frac * sweepAngle;

    let ticks = '';
    for (let i = 0; i <= 20; i++) {
      const f = i / 20;
      const ang = startAngle + f * sweepAngle;
      const isMajor = i % 5 === 0;
      const pIn = polar(ang, isMajor ? r - 9 : r - 5);
      const pOut = polar(ang, r + 1.5);
      ticks += `<line x1="${pIn.x.toFixed(2)}" y1="${pIn.y.toFixed(2)}" x2="${pOut.x.toFixed(2)}" y2="${pOut.y.toFixed(2)}" stroke="#1b1915" stroke-width="${isMajor ? 1.8 : 0.9}" />`;
      if (isMajor) {
        const pTxt = polar(ang, r - 18.5);
        const tVal = min + f * (safeMax - min);
        const tStr = tVal >= 100 ? tVal.toFixed(0) : tVal.toFixed(1).replace(/\.0$/, '');
        ticks += `<text x="${pTxt.x.toFixed(2)}" y="${(pTxt.y + 3).toFixed(2)}" text-anchor="middle" fill="#1b1915" font-size="8.5" font-weight="700" font-family="var(--font-mono)">${tStr}</text>`;
      }
    }

    const zones = invertedZones
      ? [
          { a: 0, b: dangerZoneStart, color: '#b91c1c' },
          { a: dangerZoneStart, b: warnZoneStart, color: '#b45309' },
          { a: warnZoneStart, b: 1, color: '#047857' },
        ]
      : [
          { a: 0, b: warnZoneStart, color: '#047857' },
          { a: warnZoneStart, b: dangerZoneStart, color: '#b45309' },
          { a: dangerZoneStart, b: 1, color: '#b91c1c' },
        ];

    const zonePaths = zones.map((z) => `<path d="${arcPath(z.a, z.b, r + 4.5)}" fill="none" stroke="${z.color}" stroke-width="4.2" stroke-opacity="${powered ? 0.9 : 0.4}" />`).join('');
    const badgeText = !powered ? 'OFF' : (status || '');
    const badgeColor = !powered ? '#7f8680' : status === 'FAULT' ? '#fca5a5' : status === 'WARN' ? '#fcd34d' : '#6ee7b7';
    const faceId = `gface-${id}`;
    const trans = fastResponse ? 'transform 45ms linear' : 'transform 560ms cubic-bezier(0.34, 1.32, 0.45, 1)';

    return `
      <div class="gauge-card">
        <div class="gauge-head">
          <span class="dymo-label">${esc(label)}</span>
          ${badgeText ? `<span class="font-mono" style="font-size:9.5px;font-weight:700;color:${badgeColor}">${esc(badgeText)}</span>` : ''}
        </div>
        <svg viewBox="0 0 200 112" class="gauge-svg" aria-label="${esc(label)}: ${esc(formatVal(value))} ${esc(unit)}">
          <defs>
            <linearGradient id="${faceId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${powered ? '#f2ebd4' : '#a9a494'}" />
              <stop offset="70%" stop-color="${powered ? '#e5dbc0' : '#948f80'}" />
              <stop offset="100%" stop-color="${powered ? '#cfc29f' : '#7b776b'}" />
            </linearGradient>
          </defs>
          <rect x="3" y="2" width="194" height="108" rx="3" fill="url(#${faceId})" stroke="#1b1915" stroke-width="2" />
          <path d="${arcPath(0, 1, r - 2)}" fill="none" stroke="#9ca3af" stroke-width="3.5" opacity="0.45" />
          ${zonePaths}
          ${ticks}
          <text x="${cx}" y="64" text-anchor="middle" fill="#2d2922" font-size="8.5" font-weight="700" font-family="var(--font-mono)">${esc(unit.toUpperCase())}</text>
          <text x="${cx}" y="78" text-anchor="middle" fill="#11100d" font-size="12" font-weight="800" font-family="var(--font-mono)">${powered ? esc(formatVal(value)) : '0.0'}</text>
          <g style="transform:rotate(${(needleAngle + 90).toFixed(2)}deg);transform-origin:${cx}px ${cy}px;transition:${trans}">
            <polygon points="${cx - 2},${cy + 8} ${cx},${cy - 68} ${cx + 2},${cy + 8}" fill="#b91c1c" stroke="#1f1612" stroke-width="0.5" />
          </g>
          <path d="M 52 110 A 48 24 0 0 1 148 110 Z" fill="#1b1d1e" stroke="#0d0e0f" stroke-width="1.2" />
          <circle cx="${cx}" cy="${cy}" r="7" fill="#c4973c" stroke="#3a2d10" stroke-width="1.2" />
          <circle cx="${cx}" cy="${cy}" r="2.6" fill="#3a2d10" />
          <path d="M 10 8 L 88 8 L 28 70 L 10 70 Z" fill="#ffffff" opacity="${powered ? 0.14 : 0.08}" />
          <rect x="3" y="2" width="194" height="108" rx="3" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="2.5" />
        </svg>
      </div>`;
  }

  function renderGauges() {
    const res = app.solved.res;
    const targetSf = Number(app.state.motor.targetSF) || 2.0;
    const dol = app.dolTransient && app.dolTransient.active ? app.dolTransient : null;
    const torqueVal = dol ? res.torqueNomNm * dol.torqueMultiplier : res.torqueDesignNm;
    const torqueRatio = dol ? (res.torqueNomNm * dol.torqueMultiplier) / Math.max(1, res.torqueDesignNm) : 1.0;
    const liveSf = res.minSF / Math.max(0.25, torqueRatio);
    const liveUtil = res.peakUtilizationPct * torqueRatio;
    const torqueMax = Math.max(100, Math.ceil((Math.max(res.torqueDesignNm * 1.45, res.torqueNomNm * 2.8, res.maxAllowableTorqueNm * 1.15)) / 50) * 50);
    const sfMax = Math.max(4, Math.ceil(targetSf * 2.4));
    const liveStatus = liveSf < 1.2 ? 'FAULT' : liveSf < targetSf ? 'WARN' : 'SAFE';

    $('analog-gauges').innerHTML = [
      buildAnalogGaugeHtml({
        id: 'torque',
        label: dol ? 'DOL SURGE TORQUE' : 'DESIGN TORQUE Td',
        value: torqueVal,
        min: 0,
        max: torqueMax,
        unit: 'N·m',
        powered: app.powered,
        warnZoneStart: Math.min(0.95, Math.max(0.2, (res.maxAllowableTorqueNm * 0.75) / torqueMax)),
        dangerZoneStart: Math.min(0.99, Math.max(0.3, res.maxAllowableTorqueNm / torqueMax)),
        formatVal: (v) => v.toFixed(0),
        status: dol ? (torqueVal > res.maxAllowableTorqueNm ? 'FAULT' : 'WARN') : res.overallStatus,
        fastResponse: Boolean(dol),
      }),
      buildAnalogGaugeHtml({
        id: 'sf',
        label: 'MIN SAFETY FACTOR',
        value: liveSf,
        min: 0,
        max: sfMax,
        unit: 'SF',
        powered: app.powered,
        dangerZoneStart: Math.min(0.85, 1.2 / sfMax),
        warnZoneStart: Math.min(0.95, targetSf / sfMax),
        invertedZones: true,
        formatVal: (v) => v.toFixed(2),
        status: liveStatus,
        fastResponse: Boolean(dol),
      }),
      buildAnalogGaugeHtml({
        id: 'util',
        label: 'PEAK UTILIZATION',
        value: liveUtil,
        min: 0,
        max: 160,
        unit: '%',
        powered: app.powered,
        warnZoneStart: 0.48,
        dangerZoneStart: 0.625,
        formatVal: (v) => v.toFixed(0),
        status: liveUtil > 100 ? 'FAULT' : liveUtil > 78 ? 'WARN' : 'SAFE',
        fastResponse: Boolean(dol),
      }),
    ].join('');
  }

  function lcdHtml(label, value, unit, subtext, status) {
    const p = app.powered;
    const sCls = !p ? 'off' : status === 'FAULT' ? 'fault' : status === 'WARN' ? 'warn' : status === 'SAFE' ? 'safe' : '';
    return `
      <div class="${p ? 'lcd-screen' : 'lcd-screen-off'}">
        <div class="lcd-label truncate">${esc(label)}</div>
        <div class="lcd-val-row">
          <span class="lcd-val ${sCls} truncate">${p ? esc(value) : '888.8'}</span>
          ${unit ? `<span class="lcd-unit" style="opacity:${p ? 1 : 0.25}">${esc(unit)}</span>` : ''}
        </div>
        <div class="lcd-sub truncate" style="opacity:${p ? 1 : 0.25}">${p ? esc(subtext) : 'NO POWER'}</div>
      </div>`;
  }

  function renderLcds() {
    const res = app.solved.res;
    const dol = app.dolTransient && app.dolTransient.active ? app.dolTransient : null;
    const speedLive = dol ? res.speedRpm * dol.speedFactor : res.speedRpm;
    const tLive = dol ? res.torqueNomNm * dol.torqueMultiplier : res.torqueDesignNm;
    const statusLive = dol && tLive > res.maxAllowableTorqueNm ? 'FAULT' : res.overallStatus;
    $('lcd-strip').innerHTML = [
      lcdHtml('SHAFT OUTPUT', fmt(res.powerOutKw, 2), 'kW', `Pin ${fmt(res.powerInKw, 2)} kW`),
      lcdHtml('DRIVE SPEED', speedLive.toFixed(0), 'rpm', `ω ${fmt(res.omegaRadS, 1)} rad/s`),
      lcdHtml('GOVERNING STRESS', fmt(res.governingCheck.stressMpa, 1), 'MPa', `${res.governingCheck.component}`, statusLive),
      lcdHtml('TWIST ANGLE', fmt(res.twistDeg, 3), '°', `${fmt(res.twistDegPerM, 3)} °/m`),
      lcdHtml('ALLOWABLE T', res.maxAllowableTorqueNm.toFixed(0), 'N·m', `${res.overallStatus} · ${fmt(res.totalMassKg, 2)} kg`, res.overallStatus),
    ].join('');
  }

  function renderSchematics() {
    const s = app.solved;
    const secScreen = $('crt-sec-screen');
    const endScreen = $('crt-end-screen');
    $('crt-sec-state').textContent = app.powered ? '● LIVE' : '○ OFF';
    $('crt-sec-state').className = app.powered ? 'c-mint' : 'c-slate';
    $('crt-end-state').textContent = app.powered ? '● LIVE' : '○ OFF';
    $('crt-end-state').className = app.powered ? 'c-mint' : 'c-slate';
    $('crt-sec-bar').classList.toggle('hidden', !app.powered);
    $('crt-end-bar').classList.toggle('hidden', !app.powered);
    secScreen.classList.toggle('crt-screen-active', app.powered);
    endScreen.classList.toggle('crt-screen-active', app.powered);

    let cross = s.crossSectionSvg;
    let end = s.endViewSvg;
    if (!app.powered) {
      cross = cross.replace(/stroke="#5cf2b9"/g, 'stroke="#384440"').replace(/fill="#5cf2b9"/g, 'fill="#384440"');
      end = end.replace(/stroke="#5cf2b9"/g, 'stroke="#384440"').replace(/fill="#5cf2b9"/g, 'fill="#384440"');
    }
    $('svg-cross-section').innerHTML = cross;
    $('svg-end-view').innerHTML = end;
  }

  // ==================== CONTROL RACK ====================
  function rackSection(id, title, bodyHtml) {
    const isOpen = Boolean(app.openSections[id]);
    return `
      <div class="rack-section">
        <button type="button" class="rack-sec-btn" data-toggle-sec="${esc(id)}">
          <span>${esc(title)}</span>
          <span class="c-muted">${isOpen ? '▾' : '▸'}</span>
        </button>
        <div class="rack-sec-body ${isOpen ? '' : 'collapsed'}">${bodyHtml}</div>
      </div>`;
  }

  function sliderField(scope, key, label, value, min, max, step, unit, disabled = false) {
    return `
      <div class="field-row">
        <div class="field-row-top">
          <span class="field-label">${esc(label)}</span>
          <div class="field-ctrl">
            <input type="number" class="scada-input scada-input-num" data-scope="${esc(scope)}" data-key="${esc(key)}" min="${min}" max="${max}" step="${step}" value="${esc(value)}" ${disabled ? 'disabled' : ''} />
            <span class="field-unit">${esc(unit)}</span>
          </div>
        </div>
        <input type="range" class="scada-slider" data-scope="${esc(scope)}" data-key="${esc(key)}" data-is-range="1" min="${min}" max="${max}" step="${step}" value="${esc(Math.max(min, Math.min(max, Number(value) || min)))}" ${disabled ? 'disabled' : ''} />
      </div>`;
  }

  function rotaryHtml(id, label, leftLabel, rightLabel, value, leftValue, rightValue) {
    const isRight = value === rightValue;
    return `
      <div class="rotary-box">
        <div class="field-row-top font-mono" style="font-size:10px">
          <span style="color:#bfb9a4">${esc(label)}</span>
          <span class="c-brass">${esc(isRight ? rightLabel : leftLabel)}</span>
        </div>
        <div class="rotary-row">
          <button type="button" class="rotary-opt ${!isRight ? 'active' : ''}" data-rotary="${esc(id)}" data-val="${esc(leftValue)}">${esc(leftLabel)}</button>
          <button type="button" class="rotary-knob" data-rotary-toggle="${esc(id)}" aria-label="${esc(label)}">
            <span class="rotary-pointer" style="transform:rotate(${isRight ? 40 : -40}deg)"></span>
          </button>
          <button type="button" class="rotary-opt ${isRight ? 'active' : ''}" data-rotary="${esc(id)}" data-val="${esc(rightValue)}">${esc(rightLabel)}</button>
        </div>
      </div>`;
  }

  function renderControlRack() {
    const m = app.state.motor;
    const g = app.state.geometry;
    const mat = app.state.materials;
    const res = app.solved.res;
    const cat = app.catalog;

    const driveBody = `
      ${rotaryHtml('mode', 'Input Mode', 'MECH', '3Φ AC', m.mode, 'mech', 'ac3')}
      ${m.mode === 'mech' ? `
        <div class="row-between">
          <button type="button" class="toggle-btn" id="btn-power-unit">
            <span class="font-mono" style="font-size:10px;color:#c7c2b0">Unit</span>
            <span class="toggle-track"><span class="toggle-thumb ${m.powerUnit === 'HP' ? 'on' : ''}"></span></span>
            <span class="font-mono c-brass" style="font-size:9.5px;font-weight:700;width:20px">${esc(m.powerUnit)}</span>
          </button>
          <button type="button" class="toggle-btn" id="btn-power-inout">
            <span class="font-mono" style="font-size:10px;color:#c7c2b0">Ref</span>
            <span class="toggle-track"><span class="toggle-thumb ${m.powerIsInput ? 'on' : ''}"></span></span>
            <span class="font-mono c-brass" style="font-size:9.5px;font-weight:700;width:30px">${m.powerIsInput ? 'P_IN' : 'P_OUT'}</span>
          </button>
        </div>
        ${sliderField('motor', 'powerValue', 'Rated Power', m.powerValue, 0.5, 500, 0.5, m.powerUnit)}
        ${sliderField('motor', 'speedRpm', 'Shaft Speed N', m.speedRpm, 100, 6000, 10, 'rpm')}
      ` : `
        ${sliderField('motor', 'voltageV', 'Line Voltage V_L', m.voltageV, 110, 690, 5, 'V')}
        ${sliderField('motor', 'currentA', 'Line Current I_L', m.currentA, 1, 500, 0.5, 'A')}
        ${sliderField('motor', 'powerFactor', 'Power Factor cosφ', m.powerFactor, 0.3, 1.0, 0.01, '')}
        <div class="grid-2">
          <label class="field-row">
            <span class="font-mono" style="font-size:10px;color:#bfb9a4">Poles</span>
            <select class="scada-input" data-motor-sel="poles">
              ${[2, 4, 6, 8, 10, 12].map((p) => `<option value="${p}" ${Number(m.poles) === p ? 'selected' : ''}>${p}-pole</option>`).join('')}
            </select>
          </label>
          <label class="field-row">
            <span class="font-mono" style="font-size:10px;color:#bfb9a4">Freq</span>
            <select class="scada-input" data-motor-sel="frequencyHz">
              ${[50, 60].map((hz) => `<option value="${hz}" ${Number(m.frequencyHz) === hz ? 'selected' : ''}>${hz} Hz</option>`).join('')}
            </select>
          </label>
        </div>
        ${sliderField('motor', 'slipPct', 'Rated Slip s', m.slipPct, 0.5, 12, 0.1, '%')}
      `}
      ${sliderField('motor', 'efficiencyPct', 'Motor Efficiency η', m.efficiencyPct, 30, 99, 0.5, '%')}
      <label class="field-row">
        <span class="font-mono" style="font-size:10px;color:#bfb9a4">Service Class (K_s)</span>
        <select class="scada-input" id="sel-service-class">
          ${cat.serviceClasses.map((sc) => `<option value="${sc.ks}" ${Math.abs(Number(m.serviceFactor) - sc.ks) < 0.01 ? 'selected' : ''}>${esc(sc.label)} (${sc.ks.toFixed(2)}×)</option>`).join('')}
          <option value="custom" ${!cat.serviceClasses.some((sc) => Math.abs(Number(m.serviceFactor) - sc.ks) < 0.01) ? 'selected' : ''}>Custom K_s (${fmt(m.serviceFactor, 2)}×)</option>
        </select>
      </label>
      ${sliderField('motor', 'serviceFactor', 'Service Factor K_s', m.serviceFactor, 1.0, 3.0, 0.05, '×')}
    `;

    const critBody = `
      ${rotaryHtml('criterion', 'Yield Criterion', 'TRESCA', 'V. MISES', m.criterion, 'tresca', 'vonMises')}
      ${sliderField('motor', 'targetSF', 'Target Safety Factor', m.targetSF, 1.2, 5.0, 0.1, 'SF')}
    `;

    const matSelect = (key, label, list, cur) => `
      <label class="field-row">
        <span class="font-mono" style="font-size:10px;color:#bfb9a4">${esc(label)}</span>
        <select class="scada-input" data-mat-sel="${esc(key)}">
          ${list.map((x) => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
        </select>
      </label>`;

    const matBody = `
      ${matSelect('shaftId', 'Shaft Material', cat.shaftMaterials, mat.shaftId)}
      ${matSelect('keyId', 'Parallel Key Material', cat.shaftMaterials, mat.keyId)}
      ${matSelect('hubId', 'Hub / Flange Material', cat.hubMaterials, mat.hubId)}
      ${matSelect('boltId', 'ISO 898-1 Bolt Class', cat.boltMaterials, mat.boltId)}
    `;

    const geoBody = `
      ${sliderField('geometry', 'd', 'Shaft Dia. (d)', g.d, 10, 140, 1, 'mm')}
      ${sliderField('geometry', 'dh', 'Hub OD (dh)', g.dh, 20, 280, 1, 'mm')}
      ${sliderField('geometry', 'lh', 'Hub Length (lh)', g.lh, 16, 220, 1, 'mm')}
      ${sliderField('geometry', 'Dbc', 'Bolt Circle (Dbc)', g.Dbc, 30, 420, 1, 'mm')}
      ${sliderField('geometry', 'Do', 'Flange OD (Do)', g.Do, 40, 560, 1, 'mm')}
      ${sliderField('geometry', 'tf', 'Flange Thick. (tf)', g.tf, 5, 80, 1, 'mm')}
      ${sliderField('geometry', 'ts', 'Shroud Thick. (ts)', g.ts, 3, 45, 1, 'mm')}
      <div class="grid-2">
        <label class="field-row">
          <span class="font-mono" style="font-size:10px;color:#bfb9a4">Bolts (n)</span>
          <select class="scada-input" data-geo-sel="n">
            ${[3, 4, 6, 8, 10, 12].map((n) => `<option value="${n}" ${Number(g.n) === n ? 'selected' : ''}>${n} bolts</option>`).join('')}
          </select>
        </label>
        <label class="field-row">
          <span class="font-mono" style="font-size:10px;color:#bfb9a4">ISO Bolt (db)</span>
          <select class="scada-input" data-geo-sel="db">
            ${cat.isoBolts.map((db) => `<option value="${db}" ${Number(g.db) === db ? 'selected' : ''}>M${db}</option>`).join('')}
          </select>
        </label>
      </div>
      ${sliderField('geometry', 'Lk', 'Key Length (Lk)', g.Lk, 8, 210, 1, 'mm')}
      ${sliderField('geometry', 'shaftSpanMm', 'Shaft Span (L)', g.shaftSpanMm, 100, 3000, 10, 'mm')}
      <div class="rotary-box" style="margin-top:4px">
        <div class="row-between">
          <span class="font-mono c-brass" style="font-size:10px;font-weight:700">DIN 6885-1 KEY</span>
          <button type="button" class="toggle-btn" id="btn-autokey">
            <span class="toggle-track"><span class="toggle-thumb ${g.autoKey ? 'on' : ''}"></span></span>
            <span class="font-mono c-brass" style="font-size:9px;font-weight:700">${g.autoKey ? 'AUTO' : 'MAN'}</span>
          </button>
        </div>
        <div class="font-mono c-muted" style="font-size:9.5px">
          Active: ${res.activeKey.b}×${res.activeKey.h} mm · t₁=${res.activeKey.t1} / t₂=${res.activeKey.t2}
        </div>
        ${!g.autoKey ? `
          <div class="grid-2">
            ${sliderField('geometry', 'keyB', 'Width b', g.keyB, 2, 40, 0.5, 'mm')}
            ${sliderField('geometry', 'keyH', 'Height h', g.keyH, 2, 24, 0.5, 'mm')}
            ${sliderField('geometry', 'keyT1', 'Depth t₁', g.keyT1, 0.5, 16, 0.1, 'mm')}
            ${sliderField('geometry', 'keyT2', 'Depth t₂', g.keyT2, 0.5, 12, 0.1, 'mm')}
          </div>
        ` : `<div class="font-mono" style="font-size:9.5px;color:#7fb9a1">Caliper ref: d−t₁ = ${(g.d - res.activeKey.t1).toFixed(1)} · d+t₂ = ${(g.d + res.activeKey.t2).toFixed(1)} mm</div>`}
      </div>
    `;

    $('control-rack').innerHTML = `
      <div class="rack-head">
        <span class="dymo-label">CONTROL RACK · INPUTS</span>
        <div class="row-wrap">
          ${app.undoGeometry ? `<button type="button" id="btn-rack-undo" class="btn-scada btn-scada-sm" title="Undo auto-size">↩ Undo</button>` : ''}
          <button type="button" id="btn-rack-autosize" class="btn-scada btn-brass-soft btn-scada-sm">Auto-Size</button>
        </div>
      </div>
      ${rackSection('drive', '01. DRIVE & LOAD', driveBody)}
      ${rackSection('crit', '02. FAILURE CRITERION', critBody)}
      ${rackSection('mat', '03. ENGINEERING MATERIALS', matBody)}
      ${rackSection('geo', '04. MEASURED GEOMETRY', geoBody)}
    `;

    bindControlRackEvents();
  }

  function bindControlRackEvents() {
    const rack = $('control-rack');
    rack.querySelectorAll('[data-toggle-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-toggle-sec');
        app.openSections[id] = !app.openSections[id];
        window.sfx.playToggleSnap(app.openSections[id]);
        renderControlRack();
      });
    });

    rack.querySelectorAll('[data-rotary]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-rotary');
        const val = btn.getAttribute('data-val');
        window.sfx.playRotaryDetent();
        applyStateChange((st) => {
          st.motor[id] = val;
          st.presetId = 'custom';
        });
      });
    });

    rack.querySelectorAll('[data-rotary-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-rotary-toggle');
        window.sfx.playRotaryDetent();
        applyStateChange((st) => {
          if (id === 'mode') st.motor.mode = st.motor.mode === 'ac3' ? 'mech' : 'ac3';
          else st.motor.criterion = st.motor.criterion === 'vonMises' ? 'tresca' : 'vonMises';
          st.presetId = 'custom';
        });
      });
    });

    const pUnit = $('btn-power-unit');
    if (pUnit) {
      pUnit.addEventListener('click', () => {
        window.sfx.playToggleSnap(app.state.motor.powerUnit !== 'HP');
        applyStateChange((st) => {
          st.motor.powerUnit = st.motor.powerUnit === 'HP' ? 'kW' : 'HP';
          st.presetId = 'custom';
        });
      });
    }

    const pInOut = $('btn-power-inout');
    if (pInOut) {
      pInOut.addEventListener('click', () => {
        window.sfx.playToggleSnap(!app.state.motor.powerIsInput);
        applyStateChange((st) => {
          st.motor.powerIsInput = !st.motor.powerIsInput;
          st.presetId = 'custom';
        });
      });
    }

    const autoKeyBtn = $('btn-autokey');
    if (autoKeyBtn) {
      autoKeyBtn.addEventListener('click', () => {
        window.sfx.playToggleSnap(!app.state.geometry.autoKey);
        applyStateChange((st) => {
          st.geometry.autoKey = !st.geometry.autoKey;
          if (!st.geometry.autoKey) {
            const ak = app.solved.res.activeKey;
            st.geometry.keyB = ak.b;
            st.geometry.keyH = ak.h;
            st.geometry.keyT1 = ak.t1;
            st.geometry.keyT2 = ak.t2;
          }
          st.presetId = 'custom';
        });
      });
    }

    const scSel = $('sel-service-class');
    if (scSel) {
      scSel.addEventListener('change', (e) => {
        if (e.target.value === 'custom') return;
        window.sfx.playSelectChange();
        applyStateChange((st) => {
          st.motor.serviceFactor = Number(e.target.value);
          st.presetId = 'custom';
        });
      });
    }

    rack.querySelectorAll('[data-motor-sel]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const key = sel.getAttribute('data-motor-sel');
        window.sfx.playSelectChange();
        applyStateChange((st) => {
          st.motor[key] = Number(e.target.value);
          st.presetId = 'custom';
        });
      });
    });

    rack.querySelectorAll('[data-mat-sel]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const key = sel.getAttribute('data-mat-sel');
        window.sfx.playSelectChange();
        applyStateChange((st) => {
          st.materials[key] = e.target.value;
          st.presetId = 'custom';
        });
      });
    });

    rack.querySelectorAll('[data-geo-sel]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const key = sel.getAttribute('data-geo-sel');
        window.sfx.playSelectChange();
        applyStateChange((st) => {
          st.geometry[key] = Number(e.target.value);
          st.presetId = 'custom';
        });
      });
    });

    rack.querySelectorAll('input[data-scope][data-key]').forEach((inp) => {
      const handler = (e) => {
        const scope = inp.getAttribute('data-scope');
        const key = inp.getAttribute('data-key');
        const isRange = inp.getAttribute('data-is-range') === '1';
        const val = Number(e.target.value);
        if (!Number.isFinite(val)) return;
        if (isRange) {
          const min = Number(inp.min);
          const max = Number(inp.max);
          window.sfx.playSliderTick((val - min) / Math.max(1e-6, max - min));
        }
        // Keep sibling input/slider synced without rebuilding the focused element
        rack.querySelectorAll(`input[data-scope="${scope}"][data-key="${key}"]`).forEach((sib) => {
          if (sib !== e.target) sib.value = String(val);
        });
        app.state[scope][key] = val;
        app.state.presetId = 'custom';
        scheduleStateSave();
      };
      inp.addEventListener('input', handler);
    });

    const autoBtn = $('btn-rack-autosize');
    if (autoBtn) autoBtn.addEventListener('click', handleAutoSize);
    const undoBtn = $('btn-rack-undo');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        if (!app.undoGeometry) return;
        window.sfx.playUndoZip();
        const prev = app.undoGeometry;
        app.undoGeometry = null;
        applyStateChange((st) => {
          st.geometry = prev;
        });
        showToast('Reverted to previous measured geometry');
      });
    }
  }

  async function handleAutoSize() {
    window.sfx.playLatchLock();
    app.undoGeometry = { ...app.state.geometry };
    try {
      const out = await apiJson('/api/recommend', {
        method: 'POST',
        body: JSON.stringify({ state: app.state }),
      });
      await applyStateChange((st) => {
        st.geometry = { ...out.recommended };
        st.presetId = 'custom';
      });
      showToast('Auto-sized coupling to safe DIN 6885-1 / ISO metric spec');
    } catch (err) {
      showToast(`Auto-size failed: ${err.message}`);
    }
  }

  // ==================== DIAGNOSTIC DRAWER ====================
  function renderDrawerTabs() {
    $('drawer-tabs').innerHTML = DRAWER_TABS.map((t) => {
      let badge = '';
      if (t.id === 'compare' && app.savedRuns.length) badge = ` (${app.savedRuns.length})`;
      if (t.id === 'validation' && app.solved.res.faultCount) badge = ` [${app.solved.res.faultCount}!]`;
      return `<button type="button" class="drawer-tab ${app.activeTab === t.id ? 'active' : ''}" data-drawer-tab="${esc(t.id)}">${esc(t.label)}${badge}</button>`;
    }).join('');
    $('drawer-tabs').querySelectorAll('[data-drawer-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.sfx.playTabSelect();
        app.activeTab = btn.getAttribute('data-drawer-tab');
        renderDrawerTabs();
        renderDrawerContent();
      });
    });
  }

  function renderDrawerContent() {
    const body = $('drawer-body');
    if (!body) return;
    if (app.scopeRafId !== null && app.activeTab !== 'scope') {
      cancelAnimationFrame(app.scopeRafId);
      app.scopeRafId = null;
    }
    switch (app.activeTab) {
      case 'scope':      renderScopeTab(body); break;
      case 'metrology':  renderMetrologyTab(body); break;
      case 'torque':     renderTorqueTab(body); break;
      case 'reverse':    renderReverseTab(body); break;
      case 'validation': renderValidationTab(body); break;
      case 'equations':  renderEquationsTab(body); break;
      case 'bom':        renderBomTab(body); break;
      case 'compare':    renderCompareTab(body); break;
      case 'metadata':   renderMetadataTab(body); break;
      default:           renderScopeTab(body);
    }
  }

  // --- TAB 1: OSCILLOSCOPE ---
  function renderScopeHeader() {
    const stEl = $('scope-trig-status');
    const descEl = $('scope-mode-desc');
    const m = app.state.motor;
    const dolActive = Boolean(app.dolTransient && app.dolTransient.active);
    if (stEl) {
      stEl.textContent = !app.powered ? '○ STANDBY' : dolActive ? '⚡ DOL SURGE' : app.running ? '● TRIG LOCK' : '▲ HOLD';
      stEl.className = !app.powered ? 'c-slate' : dolActive ? 'c-warn' : 'c-safe';
    }
    if (descEl) {
      descEl.textContent =
        app.scopeMode === 'torque-speed'
          ? 'Kloss 3Φ curve (0 → n_s) · Hover CRT to probe (N, s%, T)'
          : app.scopeMode === 'stress-sweep'
            ? 'Peak component crosses 100% at max allowable torque'
            : app.scopeMode === 'torsional-fft'
              ? 'Hover spectrum to probe frequency & resonance ratio f/fn'
              : app.running
                ? `Live ${m.frequencyHz} Hz sweep (${m.poles}-pole motor)`
                : `Hold · ${m.frequencyHz} Hz (Drive stopped)`;
    }
  }

  function renderScopeTab(body) {
    const modes = [
      { id: 'torque-speed',  label: 'CH1 · Torque–Speed' },
      { id: 'stress-sweep',  label: 'CH2 · Stress Sweep' },
      { id: 'ac-waveforms',  label: 'CH3 · 3Φ AC Waves' },
      { id: 'torsional-fft', label: 'CH4 · Harmonic FFT' },
    ];
    body.innerHTML = `
      <div class="stack-sm">
        <div class="row-between">
          <div class="row-wrap">
            ${modes.map((mt) => `<button type="button" class="chip-btn ${app.scopeMode === mt.id ? 'active' : ''}" data-scope-mode="${esc(mt.id)}">${esc(mt.label)}</button>`).join('')}
          </div>
          <span id="scope-mode-desc" class="font-mono c-muted" style="font-size:10.5px"></span>
        </div>
        <div class="crt-bezel">
          <div class="crt-head">
            <span>MODEL SC-400 · P31 PHOSPHOR CRT</span>
            <span id="scope-trig-status" class="c-safe">● TRIG LOCK</span>
          </div>
          <div class="crt-screen-overlay scope-canvas-wrap ${app.powered ? 'crt-screen-active' : ''}">
            ${app.powered ? '<div class="crt-refresh-bar" aria-hidden="true"></div>' : ''}
            <canvas id="scope-canvas" class="scope-canvas"></canvas>
          </div>
        </div>
      </div>`;
    renderScopeHeader();
    body.querySelectorAll('[data-scope-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.sfx.playTabSelect();
        app.scopeMode = btn.getAttribute('data-scope-mode');
        renderScopeTab(body);
      });
    });
    const canvas = $('scope-canvas');
    if (canvas) {
      canvas.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        app.hoverX = e.clientX - rect.left;
        scheduleScopeDraw();
      });
      canvas.addEventListener('mouseleave', () => {
        app.hoverX = null;
        scheduleScopeDraw();
      });
    }
    app.scopeLastFrame = null;
    scheduleScopeDraw();
  }

  function scheduleScopeDraw() {
    if (app.activeTab !== 'scope') return;
    if (app.scopeRafId !== null) return;
    app.scopeRafId = requestAnimationFrame((now) => {
      app.scopeRafId = null;
      drawScopeCanvas(now);
    });
  }

  function drawScopeCanvas(now) {
    const canvas = $('scope-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(220, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dt = app.scopeLastFrame === null ? 0.016 : Math.min(0.05, Math.max(0, (now - app.scopeLastFrame) / 1000));
    app.scopeLastFrame = now;

    const mode = app.scopeMode;
    const powered = app.powered;
    const motor = app.state.motor;
    const geometry = app.state.geometry;
    const res = app.solved.res;
    const spectrum = app.solved.spectrum;
    const dolTransient = app.dolTransient;
    const hoverX = app.hoverX;

    const trailKey = `${res.torqueNomNm.toFixed(1)}-${motor.serviceFactor}-${res.syncSpeedRpm.toFixed(0)}`;
    if (!dolTransient?.active && app.lastTrailKey && app.lastTrailKey !== trailKey) {
      app.dolTrail = [];
    }
    app.lastTrailKey = trailKey;

    if (powered) {
      const bg = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, Math.max(w, h) * 0.65);
      bg.addColorStop(0, '#0c241b');
      bg.addColorStop(0.75, '#071610');
      bg.addColorStop(1, '#040d0a');
      ctx.fillStyle = bg;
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

    // Reticle grid
    ctx.strokeStyle = powered ? 'rgba(92, 242, 185, 0.14)' : 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      const x = padL + (i / 10) * pw;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + ph); ctx.stroke();
    }
    for (let j = 0; j <= 6; j++) {
      const y = padT + (j / 6) * ph;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
    }
    if (powered) {
      ctx.strokeStyle = 'rgba(92, 242, 185, 0.25)';
      const midX = padL + pw / 2;
      const midY = padT + ph / 2;
      for (let i = 1; i < 50; i++) {
        const tx = padL + (i / 50) * pw;
        ctx.beginPath(); ctx.moveTo(tx, midY - 3); ctx.lineTo(tx, midY + 3); ctx.stroke();
      }
      for (let j = 1; j < 30; j++) {
        const ty = padT + (j / 30) * ph;
        ctx.beginPath(); ctx.moveTo(midX - 3, ty); ctx.lineTo(midX + 3, ty); ctx.stroke();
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
    const ratedSlip = getRatedSlipLocal(motor);
    const syncSpeedRpm = motor.mode === 'ac3' ? res.syncSpeedRpm : res.speedRpm / Math.max(0.5, 1 - ratedSlip);

    if (mode === 'torque-speed') {
      const nMin = 0;
      const nMax = Math.max(syncSpeedRpm * 1.08, res.speedRpm * 1.15, 600);
      const peakDol = dolTransient?.active ? res.torqueNomNm * Math.max(2.9, dolTransient.torqueMultiplier * 1.15) : res.torqueNomNm * 2.85;
      const maxT = Math.max(peakDol, res.torqueDesignNm * 1.4, res.maxAllowableTorqueNm * 1.2, 100);
      const toX = (n) => padL + Math.max(0, Math.min(1, (n - nMin) / (nMax - nMin))) * pw;
      const toY = (t) => padT + ph - Math.max(0, Math.min(1, t / maxT)) * ph;

      const yAllow = toY(res.maxAllowableTorqueNm);
      if (res.maxAllowableTorqueNm <= maxT) {
        ctx.fillStyle = 'rgba(239,68,68,0.14)';
        ctx.fillRect(padL, padT, pw, Math.max(0, yAllow - padT));
      }
      ctx.save(); ctx.setLineDash([6, 4]); ctx.strokeStyle = '#f87171'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(padL, yAllow); ctx.lineTo(padL + pw, yAllow); ctx.stroke(); ctx.restore();
      ctx.fillStyle = '#fca5a5'; ctx.textAlign = 'left';
      ctx.fillText(`Allowable T (SF=${Number(motor.targetSF).toFixed(1)}): ${res.maxAllowableTorqueNm.toFixed(0)} N·m`, padL + 6, Math.max(padT + 12, Math.min(padT + ph - 6, yAllow - 5)));

      const xSync = toX(syncSpeedRpm);
      ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(92,242,185,0.35)';
      ctx.beginPath(); ctx.moveTo(xSync, padT); ctx.lineTo(xSync, padT + ph); ctx.stroke(); ctx.restore();
      ctx.fillStyle = 'rgba(130,189,166,0.85)'; ctx.textAlign = 'right';
      ctx.fillText(`n_s=${syncSpeedRpm.toFixed(0)}`, xSync - 4, padT + ph - 6);

      const yDes = toY(res.torqueDesignNm);
      ctx.save(); ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(251,191,36,0.45)';
      ctx.beginPath(); ctx.moveTo(padL, yDes); ctx.lineTo(padL + pw, yDes); ctx.stroke(); ctx.restore();

      ctx.save(); ctx.strokeStyle = 'rgba(96,165,250,0.55)'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 3]);
      ctx.beginPath();
      let startedP = false;
      for (let i = 0; i <= 140; i++) {
        const nVal = nMin + (i / 140) * (nMax - nMin);
        if (nVal < res.speedRpm * 0.28) continue;
        const tVal = (res.powerOutKw * 1000) / ((2 * Math.PI * nVal) / 60);
        if (tVal > maxT * 1.05) continue;
        if (!startedP) { ctx.moveTo(toX(nVal), toY(tVal)); startedP = true; }
        else ctx.lineTo(toX(nVal), toY(tVal));
      }
      ctx.stroke(); ctx.restore();

      ctx.save(); ctx.strokeStyle = '#5cf2b9'; ctx.lineWidth = 2.3; ctx.shadowColor = 'rgba(92,242,185,0.65)'; ctx.shadowBlur = 7;
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const f = i / 180;
        const x = toX(f * syncSpeedRpm);
        const y = toY(res.torqueNomNm * evalInductionTorqueMul(f, ratedSlip, 2.55));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke(); ctx.restore();

      const opX = toX(res.speedRpm);
      ctx.strokeStyle = 'rgba(233,228,211,0.28)';
      ctx.beginPath(); ctx.moveTo(opX, padT); ctx.lineTo(opX, padT + ph); ctx.stroke();
      ctx.fillStyle = '#5cf2b9'; ctx.beginPath(); ctx.arc(opX, toY(res.torqueNomNm), 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = res.overallStatus === 'FAULT' ? '#ef4444' : '#fbbf24';
      ctx.beginPath(); ctx.arc(opX, toY(res.torqueDesignNm), 4.5, 0, Math.PI * 2); ctx.fill();

      if (app.dolTrail.length > 1) {
        ctx.save();
        ctx.strokeStyle = dolTransient?.active ? 'rgba(251,191,36,0.92)' : 'rgba(251,191,36,0.35)';
        ctx.lineWidth = dolTransient?.active ? 2.1 : 1.3;
        ctx.beginPath();
        app.dolTrail.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(toX(pt.speedRpm), toY(pt.torqueNm));
          else ctx.lineTo(toX(pt.speedRpm), toY(pt.torqueNm));
        });
        ctx.stroke(); ctx.restore();
      }
      if (dolTransient?.active) {
        const dx = toX(res.speedRpm * dolTransient.speedFactor);
        const dolT = res.torqueNomNm * dolTransient.torqueMultiplier;
        const dy = toY(dolT);
        const over = dolT > res.maxAllowableTorqueNm;
        ctx.save(); ctx.fillStyle = over ? '#fee2e2' : '#fef3c7'; ctx.shadowColor = over ? '#ef4444' : '#f59e0b'; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(dx, dy, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        ctx.fillStyle = over ? '#fca5a5' : '#fcd34d'; ctx.textAlign = dx > padL + pw - 135 ? 'right' : 'left';
        ctx.fillText(`DOL ${dolTransient.torqueMultiplier.toFixed(2)}× · ${dolT.toFixed(0)} N·m${over ? ' !' : ''}`, dx + (dx > padL + pw - 135 ? -9 : 9), Math.max(padT + 14, dy - 6));
      }

      ctx.fillStyle = '#82bda6'; ctx.textAlign = 'center';
      for (let i = 0; i <= 5; i++) ctx.fillText(`${(nMin + (i / 5) * (nMax - nMin)).toFixed(0)}`, padL + (i / 5) * pw, h - 15);
      ctx.fillText('Shaft Speed N (rpm)  [0 = Locked Rotor → n_s = Sync]', padL + pw / 2, h - 3);
      ctx.textAlign = 'right';
      for (let j = 0; j <= 4; j++) ctx.fillText(`${((j / 4) * maxT).toFixed(0)}`, padL - 7, padT + ph - (j / 4) * ph + 3);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#5cf2b9'; ctx.fillText(`CH1 Motor T(n) (${res.torqueNomNm.toFixed(0)} N·m)`, padL + 6, 17);
      ctx.fillStyle = '#fbbf24'; ctx.fillText(`T_d=${res.torqueDesignNm.toFixed(0)}`, padL + (pw < 450 ? 155 : 196), 17);
      ctx.fillStyle = '#60a5fa'; ctx.fillText('P=const', padL + (pw < 450 ? 225 : 292), 17);

      if (hoverX !== null && hoverX >= padL && hoverX <= padL + pw) {
        const probeN = nMin + ((hoverX - padL) / pw) * (nMax - nMin);
        const slipPct = Math.max(0, ((syncSpeedRpm - probeN) / Math.max(1, syncSpeedRpm)) * 100);
        const probeT = probeN <= syncSpeedRpm ? res.torqueNomNm * evalInductionTorqueMul(probeN / Math.max(1, syncSpeedRpm), ratedSlip, 2.55) : 0;
        ctx.strokeStyle = 'rgba(243,220,151,0.55)'; ctx.beginPath(); ctx.moveTo(hoverX, padT); ctx.lineTo(hoverX, padT + ph); ctx.stroke();
        const bx = Math.min(padL + pw - 228, Math.max(padL + 4, hoverX + 8));
        ctx.fillStyle = 'rgba(6,19,15,0.94)'; ctx.fillRect(bx, padT + 8, 224, 20);
        ctx.strokeStyle = '#d4a64a'; ctx.strokeRect(bx, padT + 8, 224, 20);
        ctx.fillStyle = '#f3dc97'; ctx.fillText(`N=${probeN.toFixed(0)} rpm · s=${slipPct.toFixed(1)}% · T=${probeT.toFixed(0)} N·m`, bx + 6, padT + 22);
      }
    } else if (mode === 'stress-sweep') {
      const ks = Math.max(1, Number(motor.serviceFactor));
      const dolMultTd = dolTransient?.active ? (res.torqueNomNm * dolTransient.torqueMultiplier) / Math.max(1e-3, res.torqueDesignNm) : null;
      const allowMultTd = res.maxAllowableTorqueNm / Math.max(1e-3, res.torqueDesignNm);
      const maxMult = Math.max(2.0, dolMultTd ? Math.ceil((dolMultTd * 1.15) * 2) / 2 : 2.5);
      const maxPct = Math.max(150, Math.ceil(Math.max(res.peakUtilizationPct * 1.35, dolMultTd ? res.peakUtilizationPct * dolMultTd * 1.12 : 0) / 50) * 50);
      const series = [
        { name: 'Shaft τ', pct: res.shaftStress.utilizationPct, color: '#5cf2b9' },
        { name: 'Key τ',   pct: res.keyShearStress.utilizationPct, color: '#60a5fa' },
        { name: 'Key σc',  pct: res.keyCrushStress.utilizationPct, color: '#c4b5fd' },
        { name: 'Hub/Flg', pct: Math.max(res.hubStress.utilizationPct, res.flangeStress.utilizationPct), color: '#fbbf24' },
        { name: 'Bolts τ', pct: res.boltShearStress.utilizationPct, color: '#fb7185' },
      ];
      const toX = (m) => padL + Math.max(0, Math.min(1, m / maxMult)) * pw;
      const toY = (pct) => padT + ph - Math.max(0, Math.min(1, pct / maxPct)) * ph;

      const y100 = toY(100);
      ctx.fillStyle = 'rgba(239,68,68,0.13)'; ctx.fillRect(padL, padT, pw, Math.max(0, y100 - padT));
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = '#f87171'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(padL, y100); ctx.lineTo(padL + pw, y100); ctx.stroke(); ctx.restore();
      ctx.fillStyle = '#fca5a5'; ctx.textAlign = 'left'; ctx.fillText('100% Allowable Design Limit (target SF)', padL + 6, Math.max(padT + 12, y100 - 4));

      const x1 = toX(1.0);
      ctx.strokeStyle = 'rgba(233,228,211,0.4)'; ctx.beginPath(); ctx.moveTo(x1, padT); ctx.lineTo(x1, padT + ph); ctx.stroke();
      ctx.fillStyle = '#e9e4d3'; ctx.textAlign = 'center'; ctx.fillText('1.0× Td', x1, padT + 12);

      if (allowMultTd <= maxMult && allowMultTd >= 0.05) {
        const xAllow = toX(allowMultTd);
        ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(248,113,113,0.72)';
        ctx.beginPath(); ctx.moveTo(xAllow, padT); ctx.lineTo(xAllow, padT + ph); ctx.stroke(); ctx.restore();
        ctx.fillStyle = '#fca5a5'; ctx.textAlign = xAllow > padL + pw - 90 ? 'right' : 'left';
        ctx.fillText(`Max ${allowMultTd.toFixed(2)}×Td`, xAllow + (xAllow > padL + pw - 90 ? -4 : 4), padT + ph - 6);
      }

      const legendStep = Math.min(108, pw / series.length);
      series.forEach((s, idx) => {
        ctx.strokeStyle = s.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(toX(0), toY(0)); ctx.lineTo(toX(maxMult), toY(s.pct * maxMult)); ctx.stroke();
        const livePct = dolMultTd !== null ? s.pct * dolMultTd : s.pct;
        ctx.fillStyle = s.color; ctx.textAlign = 'left';
        ctx.fillText(pw < 460 ? `${s.name.split(' ')[0]} ${livePct.toFixed(0)}%` : `${s.name}: ${livePct.toFixed(0)}%`, padL + 4 + idx * legendStep, 17);
      });

      if (dolMultTd !== null) {
        const xDol = toX(dolMultTd);
        const peakDol = res.peakUtilizationPct * dolMultTd;
        ctx.save(); ctx.strokeStyle = peakDol > 100 ? '#ef4444' : '#fbbf24'; ctx.lineWidth = 2; ctx.setLineDash([5, 3]);
        ctx.beginPath(); ctx.moveTo(xDol, padT); ctx.lineTo(xDol, padT + ph); ctx.stroke(); ctx.restore();
        series.forEach((s) => {
          const dPct = s.pct * dolMultTd;
          ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(xDol, toY(dPct), dPct > 100 ? 5.2 : 4.2, 0, Math.PI * 2); ctx.fill();
        });
        ctx.fillStyle = peakDol > 100 ? '#fca5a5' : '#fde68a'; ctx.textAlign = xDol > padL + pw - 140 ? 'right' : 'left';
        ctx.fillText(`⚡ DOL ${dolMultTd.toFixed(2)}×Td (${(dolMultTd * ks).toFixed(2)}×Tn) · Peak ${peakDol.toFixed(0)}%`, xDol + (xDol > padL + pw - 140 ? -6 : 6), padT + 25);
      }

      ctx.fillStyle = '#82bda6'; ctx.textAlign = 'center';
      for (let i = 0; i <= 5; i++) ctx.fillText(`${((i / 5) * maxMult).toFixed(1)}×`, padL + (i / 5) * pw, h - 15);
      ctx.fillText('Torque Load Multiplier (× Design Torque Td)', padL + pw / 2, h - 3);
      ctx.textAlign = 'right';
      for (let j = 0; j <= 4; j++) ctx.fillText(`${((j / 4) * maxPct).toFixed(0)}%`, padL - 6, padT + ph - (j / 4) * ph + 3);

      if (hoverX !== null && hoverX >= padL && hoverX <= padL + pw) {
        const mProbe = ((hoverX - padL) / pw) * maxMult;
        ctx.strokeStyle = 'rgba(243,220,151,0.55)'; ctx.beginPath(); ctx.moveTo(hoverX, padT); ctx.lineTo(hoverX, padT + ph); ctx.stroke();
        const bx = Math.min(padL + pw - 210, Math.max(padL + 4, hoverX + 8));
        ctx.fillStyle = 'rgba(6,19,15,0.94)'; ctx.fillRect(bx, padT + 14, 206, 20);
        ctx.strokeStyle = '#d4a64a'; ctx.strokeRect(bx, padT + 14, 206, 20);
        ctx.fillStyle = '#f3dc97'; ctx.textAlign = 'left';
        ctx.fillText(`${mProbe.toFixed(2)}×Td (${(mProbe * res.torqueDesignNm).toFixed(0)} N·m) · Peak ${(res.peakUtilizationPct * mProbe).toFixed(0)}%`, bx + 6, padT + 28);
      }
    } else if (mode === 'torsional-fft') {
      const { fnHz, fMaxHz, dampingRatio, harmonics, closest, ktNmPerRad } = spectrum;
      const toX = (f) => padL + Math.max(0, Math.min(1, f / fMaxHz)) * pw;
      const toYDb = (db) => padT + ph - Math.max(0, Math.min(1, (db + 18) / 42)) * ph;
      const magLin = (f) => {
        const r = f / Math.max(1e-3, fnHz);
        return 1 / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(2 * dampingRatio * r, 2));
      };
      const magDb = (f) => 20 * Math.log10(Math.max(1e-3, magLin(f)));

      ctx.fillStyle = 'rgba(245,158,11,0.10)'; ctx.fillRect(toX(fnHz * 0.8), padT, Math.max(0, toX(fnHz * 1.2) - toX(fnHz * 0.8)), ph);
      ctx.fillStyle = 'rgba(239,68,68,0.17)'; ctx.fillRect(toX(fnHz * 0.9), padT, Math.max(0, toX(fnHz * 1.1) - toX(fnHz * 0.9)), ph);
      ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(92,242,185,0.35)';
      ctx.beginPath(); ctx.moveTo(padL, toYDb(0)); ctx.lineTo(padL + pw, toYDb(0)); ctx.stroke(); ctx.restore();

      const xFn = toX(fnHz);
      ctx.save(); ctx.setLineDash([6, 3]); ctx.strokeStyle = '#f87171'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(xFn, padT); ctx.lineTo(xFn, padT + ph); ctx.stroke(); ctx.restore();
      ctx.fillStyle = '#fca5a5'; ctx.textAlign = xFn > padL + pw - 96 ? 'right' : 'left';
      ctx.fillText(`fn=${fnHz.toFixed(1)} Hz (±10%/20%)`, xFn + (xFn > padL + pw - 96 ? -5 : 5), padT + 12);

      ctx.save(); ctx.strokeStyle = '#5cf2b9'; ctx.lineWidth = 2; ctx.shadowColor = 'rgba(92,242,185,0.55)'; ctx.shadowBlur = 7;
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const f = (i / 180) * fMaxHz;
        if (i === 0) ctx.moveTo(toX(f), toYDb(magDb(f)));
        else ctx.lineTo(toX(f), toYDb(magDb(f)));
      }
      ctx.stroke(); ctx.restore();

      const steadyAlpha = dolTransient?.active ? 0.3 : 1;
      let lastLX = -100;
      let tier = 0;
      for (const item of harmonics) {
        if (item.freqHz > fMaxHz) continue;
        const x = toX(item.freqHz);
        const yTop = toYDb(20 * Math.log10(Math.max(0.125, item.responseAmp)));
        const col = item.status === 'FAULT' ? '#f87171' : item.status === 'WARN' ? '#fbbf24' : '#e9e4d3';
        ctx.save(); ctx.globalAlpha = steadyAlpha; ctx.strokeStyle = col; ctx.lineWidth = item.status === 'SAFE' ? 2.2 : 3;
        ctx.beginPath(); ctx.moveTo(x, padT + ph); ctx.lineTo(x, yTop); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, yTop, item.status === 'SAFE' ? 3.5 : 4.5, 0, Math.PI * 2); ctx.fill();
        if (x - lastLX < 46) tier = (tier + 1) % 3; else tier = 0;
        lastLX = x;
        ctx.textAlign = x > padL + pw - 36 ? 'right' : x < padL + 26 ? 'left' : 'center';
        ctx.fillText(item.shortLabel, x, Math.max(padT + 22, yTop - 7 - tier * 11));
        ctx.restore();
      }

      if (dolTransient?.active) {
        const frLive = (res.speedRpm * dolTransient.speedFactor) / 60;
        const nBolts = Math.max(2, Math.floor(Number(geometry.n) + 0.5));
        const liveOrders = [
          { tag: '1×', f: frLive, amp: 1.0 },
          { tag: '2×', f: 2 * frLive, amp: 0.65 },
          { tag: '3×', f: 3 * frLive, amp: 0.35 },
          { tag: `${nBolts}×`, f: nBolts * frLive, amp: 0.45 },
        ];
        const boost = 1 + Math.exp(-3.0 * dolTransient.progress) * 0.85;
        liveOrders.forEach((ord) => {
          if (ord.f <= 0.2 || ord.f > fMaxHz) return;
          const sep = (Math.abs(ord.f - fnHz) / Math.max(1e-3, fnHz)) * 100;
          const col = sep <= 10 ? '#f87171' : sep <= 20 ? '#fbbf24' : '#fde047';
          const yTop = toYDb(20 * Math.log10(Math.max(0.125, ord.amp * boost * magLin(ord.f))));
          ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.moveTo(toX(ord.f), padT + ph); ctx.lineTo(toX(ord.f), yTop); ctx.stroke();
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(toX(ord.f), yTop, 4.5, 0, Math.PI * 2); ctx.fill();
          ctx.textAlign = 'center'; ctx.fillText(`${ord.tag}·${ord.f.toFixed(0)}`, toX(ord.f), Math.max(padT + 14, yTop - 7));
          ctx.restore();
        });
      }

      ctx.fillStyle = '#82bda6'; ctx.textAlign = 'center';
      for (let i = 0; i <= 5; i++) ctx.fillText(`${((i / 5) * fMaxHz).toFixed(0)}`, padL + (i / 5) * pw, h - 15);
      ctx.fillText('Torsional Frequency f (Hz) · Curve = 1-DOF M(f) dB · Stems = Harmonic Response', padL + pw / 2, h - 3);
      ctx.textAlign = 'right';
      for (const db of [-18, -12, -6, 0, 6, 12, 18, 24]) ctx.fillText(`${db > 0 ? '+' : ''}${db}dB`, padL - 6, toYDb(db) + 3);
      ctx.textAlign = 'left'; ctx.fillStyle = '#5cf2b9';
      ctx.fillText(`fn=${fnHz.toFixed(1)} Hz · kt=${(ktNmPerRad / 1000).toFixed(1)} kN·m/rad · ζ=${dampingRatio.toFixed(2)}`, padL + 6, 17);
      ctx.textAlign = 'right';
      ctx.fillStyle = closest.status === 'FAULT' ? '#fca5a5' : closest.status === 'WARN' ? '#fcd34d' : '#6ee7b7';
      ctx.fillText(`Closest: ${closest.shortLabel} @ ${closest.freqHz.toFixed(1)} Hz · Margin ${closest.sepPct.toFixed(1)}% [${closest.status}]`, padL + pw, 17);

      if (hoverX !== null && hoverX >= padL && hoverX <= padL + pw) {
        const probeF = ((hoverX - padL) / pw) * fMaxHz;
        const dbVal = magDb(probeF);
        ctx.strokeStyle = 'rgba(243,220,151,0.55)'; ctx.beginPath(); ctx.moveTo(hoverX, padT); ctx.lineTo(hoverX, padT + ph); ctx.stroke();
        const bx = Math.min(padL + pw - 230, Math.max(padL + 4, hoverX + 8));
        ctx.fillStyle = 'rgba(6,19,15,0.94)'; ctx.fillRect(bx, padT + 18, 226, 20);
        ctx.strokeStyle = '#d4a64a'; ctx.strokeRect(bx, padT + 18, 226, 20);
        ctx.fillStyle = '#f3dc97'; ctx.textAlign = 'left';
        ctx.fillText(`f=${probeF.toFixed(1)} Hz · r=${(probeF / Math.max(1e-3, fnHz)).toFixed(2)} · M=${dbVal >= 0 ? '+' : ''}${dbVal.toFixed(1)} dB`, bx + 6, padT + 31);
      }
    } else {
      // CH3: 3Φ AC Waveforms
      const ratedCurrentA = motor.mode === 'ac3'
        ? Math.max(0.1, Number(motor.currentA))
        : (res.powerInKw * 1000) / (Math.sqrt(3) * Math.max(100, Number(motor.voltageV)) * Math.max(0.1, Number(motor.powerFactor)));
      const livePf = dolTransient?.active ? Math.max(0.15, Math.min(1, dolTransient.pfLive)) : Math.max(0.1, Math.min(1, Number(motor.powerFactor)));
      const phiLag = Math.acos(livePf);
      const vPhPeak = (Number(motor.voltageV) * Math.SQRT2) / Math.sqrt(3);
      const iPeakRated = ratedCurrentA * Math.SQRT2;
      const iScaleMax = dolTransient?.active ? iPeakRated * 6.5 : iPeakRated * 1.45;
      const vScaleMax = vPhPeak * 1.3;
      const liveIRms = dolTransient?.active ? ratedCurrentA * dolTransient.currentMultiplier : ratedCurrentA;
      const iPhPeakLive = liveIRms * Math.SQRT2;
      const dcDecay = dolTransient?.active ? Math.exp(-3.4 * dolTransient.progress) * 0.42 : 0;

      const midY = padT + ph / 2;
      const halfPh = ph * 0.46;
      const cycles = 2.0;
      ctx.strokeStyle = 'rgba(233,228,211,0.32)';
      ctx.beginPath(); ctx.moveTo(padL, midY); ctx.lineTo(padL + pw, midY); ctx.stroke();

      const phaseColors = ['#5cf2b9', '#fbbf24', '#f87171'];
      for (let p = 0; p < 3; p++) {
        const shift = (p * 2 * Math.PI) / 3;
        ctx.save(); ctx.strokeStyle = phaseColors[p]; ctx.lineWidth = 2; ctx.beginPath();
        for (let i = 0; i <= 160; i++) {
          const frac = i / 160;
          const x = padL + frac * pw;
          const y = midY - ((Math.sin(frac * cycles * 2 * Math.PI - shift - app.scopePhase) * vPhPeak) / Math.max(1, vScaleMax)) * halfPh;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke(); ctx.restore();

        const dcOff = dcDecay * Math.sin(shift + phiLag) * Math.min(1, iPhPeakLive / iScaleMax);
        ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = phaseColors[p]; ctx.globalAlpha = dolTransient?.active ? 0.92 : 0.78; ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= 160; i++) {
          const frac = i / 160;
          const x = padL + frac * pw;
          const ang = frac * cycles * 2 * Math.PI - shift - phiLag - app.scopePhase;
          const envDecay = dolTransient?.active ? Math.exp(-frac * 0.45 * (1 - dolTransient.progress)) : 1;
          const iNorm = Math.max(-1.02, Math.min(1.02, Math.sin(ang) * (iPhPeakLive / Math.max(0.01, iScaleMax)) + dcOff * envDecay));
          const y = midY - iNorm * halfPh;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke(); ctx.restore();

        ctx.fillStyle = phaseColors[p]; ctx.textAlign = 'left';
        ctx.fillText(`L${p + 1} V/I`, padL + 6 + p * (pw < 440 ? 48 : 74), 17);
      }
      ctx.fillStyle = '#82bda6'; ctx.textAlign = 'right';
      ctx.fillText(`+${vScaleMax.toFixed(0)}V`, padL - 5, padT + 9);
      ctx.fillText('0V', padL - 5, midY + 3);
      ctx.fillText(`−${vScaleMax.toFixed(0)}V`, padL - 5, padT + ph - 2);
      ctx.fillStyle = dolTransient?.active ? '#fcd34d' : '#a7d6c3'; ctx.textAlign = 'left';
      ctx.fillText(`+${iScaleMax.toFixed(0)}A`, padL + pw + 5, padT + 9);
      ctx.fillText('0A', padL + pw + 5, midY + 3);
      ctx.fillText(`−${iScaleMax.toFixed(0)}A`, padL + pw + 5, padT + ph - 2);

      ctx.fillStyle = dolTransient?.active ? '#fcd34d' : '#d9d4c2'; ctx.textAlign = 'right';
      ctx.fillText(
        dolTransient?.active
          ? `⚡ DOL ${dolTransient.currentMultiplier.toFixed(1)}× (${liveIRms.toFixed(0)} A) · cosφ=${livePf.toFixed(2)}`
          : `f=${motor.frequencyHz}Hz · cosφ=${livePf.toFixed(2)} (lag ${((phiLag * 180) / Math.PI).toFixed(1)}°) · I_L=${ratedCurrentA.toFixed(1)}A`,
        padL + pw,
        17
      );
      const periodMs = (1000 / Math.max(1, Number(motor.frequencyHz))) * cycles;
      ctx.textAlign = 'center'; ctx.fillStyle = '#82bda6';
      for (let i = 0; i <= 4; i++) ctx.fillText(`${((i / 4) * periodMs).toFixed(1)} ms`, padL + (i / 4) * pw, h - 15);
      ctx.fillText(dolTransient?.active ? 'Time Base · Asymmetrical DOL Inrush (DC Offset + Inductive Lag)' : 'Time Base (Solid = Wye Phase V_pk, Dashed = Lagging Phase I_pk)', padL + pw / 2, h - 3);
    }

    if (mode === 'ac-waveforms' && powered && app.running) {
      app.scopePhase += dt * (dolTransient?.active ? 4.2 : 2.1);
      scheduleScopeDraw();
    }
  }

  // --- TAB 2: METROLOGY & FITS ---
  function renderMetrologyTab(body) {
    const met = app.metrology;
    const cat = app.catalog;
    const stats = app.solved.trialStats;
    const fit = app.solved.isoFit;
    const slip = app.solved.slip;
    const massEval = app.solved.massEval;
    const halfCadKg = app.solved.res.bom[0] ? app.solved.res.bom[0].unitMassKg : 0;

    const rowsHtml = cat.metrologyDims.map((dim) => {
      const tr = met.trials[dim.key] || { t1: '', t2: '', t3: '', instrument: dim.defaultInstrument };
      const st = stats[dim.key] || { count: 0, mean: null, spread: null, uncertainty: null, status: 'EMPTY' };
      return `
        <tr>
          <td><strong>${esc(dim.label)}</strong> <span class="c-brass">(${esc(dim.symbol)})</span></td>
          <td><input type="text" class="scada-input" style="width:64px;text-align:right" data-met-dim="${esc(dim.key)}" data-met-col="t1" value="${esc(tr.t1)}" /></td>
          <td><input type="text" class="scada-input" style="width:64px;text-align:right" data-met-dim="${esc(dim.key)}" data-met-col="t2" value="${esc(tr.t2)}" /></td>
          <td><input type="text" class="scada-input" style="width:64px;text-align:right" data-met-dim="${esc(dim.key)}" data-met-col="t3" value="${esc(tr.t3)}" /></td>
          <td>
            <select class="scada-input" data-met-dim="${esc(dim.key)}" data-met-col="instrument">
              ${cat.instruments.map((inst) => `<option value="${esc(inst.id)}" ${inst.id === tr.instrument ? 'selected' : ''}>${esc(inst.shortLabel)}</option>`).join('')}
            </select>
          </td>
          <td class="num">${st.mean !== null ? fmt(st.mean, 2) : '—'}</td>
          <td class="num">${st.spread !== null ? fmt(st.spread, 3) : '—'}</td>
          <td class="num">${st.uncertainty !== null ? '±' + fmt(st.uncertainty, 3) : '—'}</td>
          <td>${statusBadgeHtml(st.status)}</td>
        </tr>`;
    }).join('');

    const bestMatchRows = (massEval.bestMatches || []).map((bm) => `
      <tr class="${bm.material.id === app.state.materials.hubId ? 'row-current' : ''}">
        <td>${esc(bm.material.name)}</td>
        <td class="num">${bm.material.density}</td>
        <td class="num">${fmt(bm.predictedHalfKg, 3)} kg</td>
        <td class="num">${massEval.status !== 'EMPTY' ? fmtSigned(bm.deltaPct, 1) + '%' : '—'}</td>
        <td><button type="button" class="btn-scada btn-scada-sm" data-use-hub="${esc(bm.material.id)}">Use</button></td>
      </tr>`).join('');

    body.innerHTML = `
      <div class="stack-md">
        <div class="row-between">
          <div>
            <div class="font-mono c-brass" style="font-size:11px;font-weight:700">3-POINT CALIPER & MICROMETER METROLOGY LOG (0° / 120° / 240°)</div>
            <div class="font-mono c-muted" style="font-size:10px">Record repeated readings to quantify spread, repeatability, and combined instrument uncertainty.</div>
          </div>
          <div class="row-wrap">
            <button type="button" id="btn-met-fill" class="btn-scada btn-scada-sm">Fill From Active Model</button>
            <button type="button" id="btn-met-apply" class="btn-brass btn-scada-sm">Apply Mean to Geometry</button>
            <button type="button" id="btn-met-clear" class="btn-scada btn-scada-sm">Clear Trials</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="scada-table">
            <thead><tr><th>Dimension</th><th>0° (t1)</th><th>120° (t2)</th><th>240° (t3)</th><th>Tool</th><th class="num">Mean</th><th class="num">Spread</th><th class="num">Uncert.</th><th>QA</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>

        <div class="metrology-grid">
          <div class="sub-card">
            <div class="sub-card-head">ISO 286-1 SHAFT–HUB FIT & KEYWAY</div>
            <label class="field-row">
              <span class="font-mono c-muted" style="font-size:10px">Shaft / Bore Fit (Basis H7)</span>
              <select class="scada-input" id="met-fit-sel">
                ${cat.shaftHubFits.map((f) => `<option value="${esc(f.id)}" ${f.id === met.shaftHubFitId ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
              </select>
            </label>
            <div>${app.solved.isoFitSvg}</div>
            <div class="font-mono" style="font-size:10.5px;color:#ded9c8">
              ${esc(fit.classification)} · ${esc(fit.bandLabel)} · Min ${fit.minClearanceUm} µm / Max +${fit.maxClearanceUm} µm
            </div>
            <label class="field-row">
              <span class="font-mono c-muted" style="font-size:10px">DIN 6885-1 Key Side Fit</span>
              <select class="scada-input" id="met-keyfit-sel">
                ${cat.keyFits.map((k) => `<option value="${esc(k.id)}" ${k.id === met.keyFitId ? 'selected' : ''}>${esc(k.label)}</option>`).join('')}
              </select>
            </label>
            <label class="field-row">
              <span class="font-mono c-muted" style="font-size:10px">Surface Finish Ra (µm)</span>
              <select class="scada-input" id="met-ra-sel">
                ${cat.surfaceFinishes.map((sf) => `<option value="${sf.raUm}" ${Number(met.surfaceRaUm) === sf.raUm ? 'selected' : ''}>${esc(sf.label)}</option>`).join('')}
              </select>
            </label>
          </div>

          <div class="sub-card">
            <div class="sub-card-head">MATERIAL DENSITY & HALF-MASS MATCHER</div>
            <div class="grid-2">
              <label class="field-row">
                <span class="font-mono c-muted" style="font-size:10px">Weighed Half (kg)</span>
                <input type="text" id="met-mass-in" class="scada-input" placeholder="${fmt(halfCadKg, 3)}" value="${esc(met.measuredHalfMassKg)}" />
              </label>
              <label class="field-row">
                <span class="font-mono c-muted" style="font-size:10px">Magnet Test</span>
                <select class="scada-input" id="met-magnet-sel">
                  <option value="ferromagnetic" ${met.magnetResponse === 'ferromagnetic' ? 'selected' : ''}>Ferromagnetic</option>
                  <option value="non-magnetic" ${met.magnetResponse === 'non-magnetic' ? 'selected' : ''}>Non-Magnetic</option>
                  <option value="unknown" ${met.magnetResponse === 'unknown' ? 'selected' : ''}>Unknown</option>
                </select>
              </label>
            </div>
            <div class="alert-box ${massEval.status === 'MATCH' ? 'ok' : massEval.status === 'WARN' ? 'warn' : massEval.status === 'MISMATCH' ? 'err' : ''}">
              CAD Half Mass: <strong>${fmt(halfCadKg, 3)} kg</strong> · Status: <strong>${esc(massEval.status)}</strong>${massEval.deltaPct !== null ? ` (${fmtSigned(massEval.deltaPct, 1)}%)` : ''}
            </div>
            <div class="table-wrap">
              <table class="scada-table" style="font-size:10.5px">
                <thead><tr><th>Candidate</th><th class="num">ρ</th><th class="num">Pred.</th><th class="num">Δ%</th><th></th></tr></thead>
                <tbody>${bestMatchRows}</tbody>
              </table>
            </div>
          </div>

          <div class="sub-card">
            <div class="sub-card-head">FRICTION-GRIP SLIP CHECK & NOTES</div>
            <label class="field-row">
              <span class="font-mono c-muted" style="font-size:10px">Flange Faying Surface Friction μ</span>
              <select class="scada-input" id="met-mu-sel">
                ${cat.frictionOptions.map((o) => `<option value="${o.mu}" ${Math.abs(Number(met.frictionMu) - o.mu) < 0.005 ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
              </select>
            </label>
            <div class="alert-box ${slip.status === 'SAFE' ? 'ok' : slip.status === 'WARN' ? 'warn' : 'err'}">
              <div><strong>Preload F_i:</strong> ${fmt(slip.preloadKn, 2)} kN / bolt · Total Clamp: ${fmt(slip.totalClampKn, 1)} kN</div>
              <div><strong>T_fric:</strong> ${fmt(slip.frictionTorqueNm, 1)} N·m vs T_d ${fmt(app.solved.res.torqueDesignNm, 1)} N·m</div>
              <div><strong>Slip SF:</strong> ${fmt(slip.slipSF, 2)} [${esc(slip.status)}] · Target Torque: ${fmt(slip.targetTorqueNm, 1)} N·m (K=0.20)</div>
            </div>
            <label class="field-row">
              <span class="font-mono c-muted" style="font-size:10px">Visual Inspection & Spark-Test Notes</span>
              <textarea id="met-notes" class="scada-input" rows="4" style="font-family:var(--font-body);resize:vertical">${esc(met.visualNotes)}</textarea>
            </label>
          </div>
        </div>
      </div>`;

    body.querySelectorAll('[data-met-dim][data-met-col]').forEach((el) => {
      const ev = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        const dKey = el.getAttribute('data-met-dim');
        const col = el.getAttribute('data-met-col');
        if (!met.trials[dKey]) met.trials[dKey] = { t1: '', t2: '', t3: '', instrument: 'caliper' };
        met.trials[dKey][col] = el.value;
        scheduleMetrologySave(ev === 'change');
      });
    });

    $('btn-met-fill').addEventListener('click', () => {
      window.sfx.playPushbuttonClick();
      cat.metrologyDims.forEach((dim) => {
        const v = String(app.state.geometry[dim.key]);
        met.trials[dim.key] = { ...(met.trials[dim.key] || { instrument: dim.defaultInstrument }), t1: v, t2: v, t3: v };
      });
      scheduleMetrologySave(true);
      showToast('Populated 0°/120°/240° trials from active geometry');
    });

    $('btn-met-apply').addEventListener('click', async () => {
      window.sfx.playLatchLock();
      const next = { ...app.state.geometry };
      let count = 0;
      cat.metrologyDims.forEach((dim) => {
        const st = stats[dim.key];
        if (st && st.mean !== null) {
          next[dim.key] = dim.isIntegerIso ? Math.round(st.mean) : Number(st.mean.toFixed(2));
          count++;
        }
      });
      if (!count) { showToast('Enter at least one measurement first'); return; }
      app.undoGeometry = { ...app.state.geometry };
      await applyStateChange((st) => { st.geometry = next; st.presetId = 'custom'; });
      showToast(`Applied ${count} mean measured dimension(s) to model`);
    });

    $('btn-met-clear').addEventListener('click', () => {
      window.sfx.playDeleteClunk();
      cat.metrologyDims.forEach((dim) => {
        met.trials[dim.key] = { t1: '', t2: '', t3: '', instrument: dim.defaultInstrument };
      });
      scheduleMetrologySave(true);
      showToast('Cleared metrology trial readings');
    });

    $('met-fit-sel').addEventListener('change', (e) => { met.shaftHubFitId = e.target.value; window.sfx.playSelectChange(); scheduleMetrologySave(true); });
    $('met-keyfit-sel').addEventListener('change', (e) => { met.keyFitId = e.target.value; window.sfx.playSelectChange(); scheduleMetrologySave(true); });
    $('met-ra-sel').addEventListener('change', (e) => { met.surfaceRaUm = Number(e.target.value); window.sfx.playSelectChange(); scheduleMetrologySave(true); });
    $('met-mu-sel').addEventListener('change', (e) => { met.frictionMu = Number(e.target.value); window.sfx.playSelectChange(); scheduleMetrologySave(true); });
    $('met-magnet-sel').addEventListener('change', (e) => { met.magnetResponse = e.target.value; window.sfx.playSelectChange(); scheduleMetrologySave(true); });
    $('met-mass-in').addEventListener('input', (e) => { met.measuredHalfMassKg = e.target.value; scheduleMetrologySave(false); });
    $('met-notes').addEventListener('input', (e) => { met.visualNotes = e.target.value; scheduleMetrologySave(false); });
    body.querySelectorAll('[data-use-hub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hubId = btn.getAttribute('data-use-hub');
        window.sfx.playSelectChange();
        applyStateChange((st) => { st.materials.hubId = hubId; st.presetId = 'custom'; });
        showToast(`Switched hub material to ${hubId.toUpperCase()}`);
      });
    });
  }

  // --- TAB 3: TORQUE SEQUENCE SIMULATOR ---
  function renderTorqueTab(body) {
    syncTorqueSpecKey();
    const info = getActiveBoltTargetTorque();
    const { nBolts, db, boltMat, nutFactor, preloadKn, targetNm, totalClampKn } = info;
    const tq = app.torque;
    const activePass = Math.max(0, Math.min(3, tq.activePass));
    const passMeta = PASS_FRACS[activePass];
    const passTarget = targetNm * passMeta.frac;
    const order = getPassOrder(activePass, nBolts);
    const doneRecs = tq.records[String(activePass)] || [];
    const doneSet = new Set(doneRecs.map((r) => r.boltIdx));
    const nextIdx = doneRecs.length < order.length ? order[doneRecs.length] : null;
    const totalSteps = nBolts * 4;
    const completedSteps = [0, 1, 2, 3].reduce((acc, p) => acc + (tq.records[String(p)] || []).length, 0);

    // Interactive SVG flange bolts
    const cx = 160;
    const cy = 148;
    const rBolt = 94;
    let boltSvgs = '';
    for (let i = 0; i < nBolts; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / nBolts;
      const bx = cx + rBolt * Math.cos(ang);
      const by = cy + rBolt * Math.sin(ang);
      const isDone = doneSet.has(i);
      const isNext = nextIdx === i;
      const fill = isDone ? '#059669' : isNext ? '#d4a64a' : '#2f363a';
      const stroke = isDone ? '#6ee7b7' : isNext ? '#fef3c7' : '#647077';
      const hexPts = Array.from({ length: 6 }, (_, k) => {
        const a = ang + (k * Math.PI) / 3;
        return `${(bx + 16 * Math.cos(a)).toFixed(1)},${(by + 16 * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      const stepNum = order.indexOf(i) + 1;
      boltSvgs += `
        <g data-bolt-idx="${i}" style="cursor:pointer">
          ${isNext ? `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="22" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="4 3" />` : ''}
          <polygon points="${hexPts}" fill="${fill}" stroke="${stroke}" stroke-width="2" />
          <text x="${bx.toFixed(1)}" y="${(by + 3.5).toFixed(1)}" text-anchor="middle" fill="${isNext ? '#11100d' : '#f3ebd1'}" font-size="10" font-weight="800" font-family="var(--font-mono)">#${i + 1}</text>
          <text x="${(cx + (rBolt + 31) * Math.cos(ang)).toFixed(1)}" y="${(cy + (rBolt + 31) * Math.sin(ang) + 3).toFixed(1)}" text-anchor="middle" fill="${isNext ? '#fcd34d' : '#94a3b8'}" font-size="8.5" font-family="var(--font-mono)">${esc(formatBoltClock(i, nBolts))} (${stepNum})</text>
        </g>`;
    }

    const checklistRows = order.map((bIdx, seqIdx) => {
      const rec = doneRecs.find((r) => r.boltIdx === bIdx);
      const isCur = nextIdx === bIdx;
      return `
        <tr class="${isCur ? 'row-current' : ''}">
          <td>${seqIdx + 1}</td>
          <td>Bolt #${bIdx + 1} (${esc(formatBoltClock(bIdx, nBolts))})</td>
          <td class="num">${fmt(passTarget, 1)} N·m</td>
          <td class="num">${rec ? fmt(rec.appliedNm, 1) + ' N·m' : '—'}</td>
          <td>${rec ? statusBadgeHtml(rec.status) : isCur ? '<span class="c-brass font-mono">NEXT</span>' : '<span class="c-slate font-mono">WAIT</span>'}</td>
        </tr>`;
    }).join('');

    body.innerHTML = `
      <div class="stack-md">
        <div class="torque-kpi-grid">
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9px">FASTENERS</span><strong class="font-mono c-brass">${nBolts} × M${db}</strong></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9px">CLASS</span><strong class="font-mono">${esc(boltMat.id)}</strong></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9px">PRELOAD F_i</span><strong class="font-mono">${fmt(preloadKn, 1)} kN</strong></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9px">TOTAL CLAMP</span><strong class="font-mono">${fmt(totalClampKn, 1)} kN</strong></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9px">FINAL TORQUE</span><strong class="font-mono c-mint">${fmt(targetNm, 1)} N·m</strong></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9px">PROGRESS</span><strong class="font-mono">${completedSteps}/${totalSteps}</strong></div>
        </div>

        <div class="row-between">
          <div class="row-wrap">
            ${PASS_FRACS.map((pf) => `<button type="button" class="chip-btn ${activePass === pf.idx ? 'active' : (tq.records[String(pf.idx)].length >= nBolts ? 'done' : '')}" data-tq-pass="${pf.idx}">${esc(pf.label)}</button>`).join('')}
          </div>
          <select class="scada-input" id="tq-k-sel">
            ${NUT_FACTORS.map((nf) => `<option value="${esc(nf.id)}" ${nf.id === nutFactor.id ? 'selected' : ''}>${esc(nf.label)}</option>`).join('')}
          </select>
        </div>

        ${app.torqueBanner ? `<div class="alert-box ${app.torqueBanner.tone}">${esc(app.torqueBanner.text)}</div>` : ''}

        <div class="torque-split">
          <div class="sub-card" style="align-items:center">
            <div class="sub-card-head" style="width:100%">CLICK FLANGE BOLT IN ${activePass === 3 ? 'CLOCKWISE' : 'STAR'} ORDER</div>
            <svg viewBox="0 0 320 296" style="width:100%;max-width:320px;background:#0a1512;border:1px solid #2b453c;border-radius:4px">
              <circle cx="${cx}" cy="${cy}" r="118" fill="#1b2224" stroke="#4f5b61" stroke-width="2" />
              <circle cx="${cx}" cy="${cy}" r="${rBolt}" fill="none" stroke="#5cf2b9" stroke-opacity="0.35" stroke-dasharray="5 4" />
              <circle cx="${cx}" cy="${cy}" r="42" fill="#101516" stroke="#4a555a" stroke-width="1.5" />
              <circle cx="${cx}" cy="${cy}" r="22" fill="#060c0a" stroke="#5cf2b9" stroke-width="1.2" />
              ${boltSvgs}
            </svg>
            <div class="row-wrap" style="width:100%;justify-content:center">
              <input type="number" id="tq-wrench-in" class="scada-input scada-input-num" step="0.5" placeholder="${fmt(passTarget, 1)}" value="${esc(app.wrenchReading)}" />
              <span class="font-mono c-muted" style="font-size:10px">N·m</span>
              <button type="button" id="btn-tq-next" class="btn-brass btn-scada-sm" ${nextIdx === null ? 'disabled' : ''}>Advance Next Step</button>
              <button type="button" id="btn-tq-auto" class="btn-scada btn-scada-sm" ${nextIdx === null ? 'disabled' : ''}>Auto-Complete Pass</button>
              <button type="button" id="btn-tq-reset" class="btn-scada btn-scada-sm">Reset Sequence</button>
            </div>
          </div>

          <div class="sub-card">
            <div class="sub-card-head">ASME PCC-1 CHECKLIST · ${esc(passMeta.label)} · Errors: ${tq.seqErrors}</div>
            <div class="table-wrap">
              <table class="scada-table">
                <thead><tr><th>Step</th><th>Bolt</th><th class="num">Target</th><th class="num">Applied</th><th>Status</th></tr></thead>
                <tbody>${checklistRows}</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>`;

    const applyBoltClick = (bIdx) => {
      if (nextIdx === null) return;
      if (bIdx !== nextIdx) {
        tq.seqErrors += 1;
        window.sfx.playWarningChirp();
        app.torqueBanner = {
          tone: 'warn',
          text: `Distortion Warning: Clicked Bolt #${bIdx + 1} out of sequence. Next required bolt is #${nextIdx + 1} (${formatBoltClock(nextIdx, nBolts)}).`,
        };
        scheduleTorqueSave();
        renderTorqueTab(body);
        return;
      }
      const raw = $('tq-wrench-in') ? $('tq-wrench-in').value.trim() : '';
      const applied = raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : passTarget;
      const errPct = (Math.abs(applied - passTarget) / Math.max(0.1, passTarget)) * 100;
      const status = errPct <= 5 ? 'SAFE' : errPct <= 10 ? 'WARN' : 'FAULT';
      tq.records[String(activePass)].push({ boltIdx: bIdx, appliedNm: applied, status });
      app.wrenchReading = '';
      window.sfx.playTorqueClick((doneRecs.length + 1) / nBolts);
      app.torqueBanner = {
        tone: status === 'SAFE' ? 'ok' : status === 'WARN' ? 'warn' : 'err',
        text: `Clicked Bolt #${bIdx + 1} at ${applied.toFixed(1)} N·m (Δ ${errPct.toFixed(1)}% vs target ${passTarget.toFixed(1)} N·m) [${status}].`,
      };
      if (tq.records[String(activePass)].length >= nBolts && activePass < 3) {
        tq.activePass = activePass + 1;
        window.sfx.playSafeChime();
      }
      scheduleTorqueSave();
      renderTorqueTab(body);
    };

    body.querySelectorAll('[data-bolt-idx]').forEach((el) => {
      el.addEventListener('click', () => applyBoltClick(Number(el.getAttribute('data-bolt-idx'))));
    });
    body.querySelectorAll('[data-tq-pass]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.sfx.playTabSelect();
        tq.activePass = Number(btn.getAttribute('data-tq-pass'));
        app.torqueBanner = null;
        scheduleTorqueSave();
        renderTorqueTab(body);
      });
    });
    $('tq-k-sel').addEventListener('change', (e) => {
      tq.nutFactorId = e.target.value;
      window.sfx.playSelectChange();
      scheduleTorqueSave();
      renderTorqueTab(body);
    });
    $('tq-wrench-in').addEventListener('input', (e) => { app.wrenchReading = e.target.value; });
    $('btn-tq-next').addEventListener('click', () => { if (nextIdx !== null) applyBoltClick(nextIdx); });
    $('btn-tq-auto').addEventListener('click', () => {
      if (nextIdx === null) return;
      const curDone = tq.records[String(activePass)].length;
      for (let i = curDone; i < order.length; i++) {
        tq.records[String(activePass)].push({ boltIdx: order[i], appliedNm: passTarget, status: 'SAFE' });
      }
      window.sfx.playSafeChime();
      if (activePass < 3) tq.activePass = activePass + 1;
      app.torqueBanner = { tone: 'ok', text: `Auto-completed ${passMeta.label} at ${passTarget.toFixed(1)} N·m.` };
      scheduleTorqueSave();
      renderTorqueTab(body);
    });
    $('btn-tq-reset').addEventListener('click', () => {
      window.sfx.playDeleteClunk();
      app.torque = { specKey: currentTorqueSpecKey(), nutFactorId: tq.nutFactorId, activePass: 0, seqErrors: 0, records: { '0': [], '1': [], '2': [], '3': [] } };
      app.torqueBanner = null;
      app.wrenchReading = '';
      scheduleTorqueSave();
      renderTorqueTab(body);
    });
  }

  // --- TAB 4: REVERSE SIZING ---
  function renderReverseTab(body) {
    const res = app.solved.res;
    const rows = res.reverseRows.map((r) => `
      <tr>
        <td>${esc(r.param)}</td>
        <td class="c-brass">${esc(r.symbol)}</td>
        <td class="num">${esc(r.measured)} ${esc(r.unit)}</td>
        <td class="num">${esc(r.recommended)} ${esc(r.unit)}</td>
        <td class="num">${fmtSigned(r.deltaPct, 1)}%</td>
        <td>${statusBadgeHtml(r.verdict)}</td>
        <td class="c-muted" style="font-size:10.5px">${esc(r.note)}</td>
      </tr>`).join('');
    body.innerHTML = `
      <div class="stack-sm">
        <div class="row-between">
          <span class="font-mono c-muted" style="font-size:11px">Measured coupling geometry compared against safe DIN 6885-1 / ISO metric sizing for T_d = ${fmt(res.torqueDesignNm, 1)} N·m</span>
          <button type="button" id="btn-rev-apply" class="btn-brass btn-scada-sm">Apply Recommended Sizing</button>
        </div>
        <div class="table-wrap">
          <table class="scada-table">
            <thead><tr><th>Parameter</th><th>Sym</th><th class="num">Measured</th><th class="num">Recommended</th><th class="num">Delta</th><th>Verdict</th><th>Basis</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
    $('btn-rev-apply').addEventListener('click', handleAutoSize);
  }

  // --- TAB 5: VALIDATION ---
  function renderValidationTab(body) {
    const res = app.solved.res;
    const slip = app.solved.slip;
    const sRows = res.stresses.map((s) => `
      <tr class="${s.status === 'FAULT' ? 'row-fault' : ''}">
        <td><strong>${esc(s.component)}</strong> — ${esc(s.mode)}</td>
        <td class="c-muted">${esc(s.formulaLabel)}</td>
        <td class="num">${fmt(s.stressMpa, 2)}</td>
        <td class="num">${fmt(s.limitGoverningMpa, 1)}</td>
        <td class="num">${fmt(s.sfTresca, 2)}</td>
        <td class="num">${fmt(s.sfVonMises, 2)}</td>
        <td class="num">${fmt(s.utilizationPct, 0)}%</td>
        <td>${statusBadgeHtml(s.status)}</td>
      </tr>`).join('');
    const gRows = res.geometryChecks.map((g) => `
      <tr class="${g.status === 'FAULT' ? 'row-fault' : ''}">
        <td><strong>${esc(g.name)}</strong></td>
        <td class="num">${esc(g.measuredLabel)}</td>
        <td class="num">${esc(g.requirementLabel)}</td>
        <td class="num">${fmtSigned(g.marginMm, 1)} mm</td>
        <td>${statusBadgeHtml(g.status)}</td>
        <td class="c-muted" style="font-size:10.5px">${esc(g.detail)}</td>
      </tr>`).join('');

    body.innerHTML = `
      <div class="stack-md">
        <div class="font-mono c-brass" style="font-size:11px;font-weight:700">1. STRESS & SAFETY FACTOR CHECKS (Active: ${app.state.motor.criterion === 'vonMises' ? 'von Mises' : 'Tresca'})</div>
        <div class="table-wrap">
          <table class="scada-table">
            <thead><tr><th>Check</th><th>Equation</th><th class="num">σ/τ (MPa)</th><th class="num">Limit</th><th class="num">SF_T</th><th class="num">SF_vM</th><th class="num">Util%</th><th>Status</th></tr></thead>
            <tbody>${sRows}</tbody>
          </table>
        </div>
        <div class="font-mono c-brass" style="font-size:11px;font-weight:700">2. GEOMETRY, CLEARANCE & COLLISION CHECKS</div>
        <div class="table-wrap">
          <table class="scada-table">
            <thead><tr><th>Check</th><th class="num">Measured</th><th class="num">Requirement</th><th class="num">Margin</th><th>Status</th><th>Engineering Rationale</th></tr></thead>
            <tbody>${gRows}</tbody>
          </table>
        </div>
        <div class="alert-box ${slip.status === 'SAFE' ? 'ok' : slip.status === 'WARN' ? 'warn' : 'err'}">
          <strong>3. Advisory Friction-Grip Slip Check (μ = ${fmt(slip.frictionMu, 2)}):</strong>
          Total clamp ${fmt(slip.totalClampKn, 1)} kN across ${slip.nBolts}×M${slip.boltDiaMm} · T_fric = ${fmt(slip.frictionTorqueNm, 1)} N·m vs T_d = ${fmt(res.torqueDesignNm, 1)} N·m · Slip SF = ${fmt(slip.slipSF, 2)} [${esc(slip.status)}].
        </div>
      </div>`;
  }

  // --- TAB 6: EQUATIONS ---
  function renderEquationsTab(body) {
    const eqs = app.solved.res.equations;
    body.innerHTML = `
      <div class="stack-sm">
        <div class="row-between">
          <span class="font-mono c-muted" style="font-size:11px">Live step-by-step derivations substituted from active inputs.</span>
          <div class="row-wrap">
            <button type="button" id="btn-eq-plain" class="btn-scada btn-scada-sm">Copy Plain Text</button>
            <button type="button" id="btn-eq-latex" class="btn-brass btn-scada-sm">Copy LaTeX</button>
          </div>
        </div>
        <div class="eq-grid">
          ${eqs.map((eq) => `
            <div class="sub-card">
              <div class="row-between">
                <span class="font-mono c-brass" style="font-size:9.5px">${esc(eq.section)}</span>
                <span class="font-mono c-mint" style="font-size:10px;font-weight:700">${esc(eq.result)}</span>
              </div>
              <div style="font-size:12px;font-weight:700;color:#efe9d6">${esc(eq.title)}</div>
              <div class="font-mono" style="font-size:11px;color:#cbd5e1;background:#121618;padding:6px 8px;border:1px solid #2e363a;border-radius:2px">${esc(eq.symbolic)}</div>
              <div class="font-mono c-muted" style="font-size:10.5px">${esc(eq.substituted)}</div>
            </div>`).join('')}
        </div>
      </div>`;
    $('btn-eq-plain').addEventListener('click', () => {
      copyText(eqs.map((e) => `${e.section} — ${e.title}\n  ${e.symbolic}\n  ${e.substituted}\n  => ${e.result}`).join('\n\n'), 'Plain-text equations');
    });
    $('btn-eq-latex').addEventListener('click', () => {
      copyText(eqs.map((e) => `% ${e.title}\n$$${e.latex}$$`).join('\n\n'), 'LaTeX equations');
    });
  }

  // --- TAB 7: BOM & MASS ---
  function renderBomTab(body) {
    const res = app.solved.res;
    const rows = res.bom.map((b) => `
      <tr>
        <td><strong>${esc(b.item)}</strong></td>
        <td class="c-muted">${esc(b.spec)}</td>
        <td class="num">${b.qty}</td>
        <td class="num">${fmt(b.unitMassKg, 3)} kg</td>
        <td class="num">${fmt(b.totalMassKg, 3)} kg</td>
        <td class="num">$${fmt(b.estCostUsd, 2)}</td>
      </tr>`).join('');
    body.innerHTML = `
      <div class="stack-md">
        <div class="bom-kpi-grid">
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9.5px">TOTAL ASSEMBLY MASS</span><strong class="font-mono c-mint" style="font-size:18px">${fmt(res.totalMassKg, 2)} kg</strong></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9.5px">ROTATIONAL INERTIA J</span><strong class="font-mono c-brass" style="font-size:18px">${res.couplingInertiaKgM2.toExponential(2)}</strong><span class="font-mono c-muted" style="font-size:9px">kg·m²</span></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9.5px">EST. UNIT COST</span><strong class="font-mono" style="font-size:18px">$${fmt(res.totalCostUsd, 2)}</strong></div>
          <div class="sub-card"><span class="font-mono c-muted" style="font-size:9.5px">COMPONENT LINES</span><strong class="font-mono" style="font-size:18px">${res.bom.length}</strong></div>
        </div>
        <div class="table-wrap">
          <table class="scada-table">
            <thead><tr><th>Component</th><th>Material & Spec</th><th class="num">Qty</th><th class="num">Unit Mass</th><th class="num">Total Mass</th><th class="num">Est. Cost</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
  }

  // --- TAB 8: COMPARE RUNS ---
  function renderCompareTab(body) {
    const runs = app.savedRuns;
    const base = runs.find((r) => r.id === app.baselineId) || runs[0] || null;
    const deltaStr = (val, bVal, dec = 2) => {
      if (!base) return '';
      const d = Number(val) - Number(bVal);
      if (Math.abs(d) < 1e-4) return '<span class="c-muted"> (0)</span>';
      return `<span class="${d > 0 ? 'c-warn' : 'c-safe'}"> (${d > 0 ? '+' : ''}${d.toFixed(dec)})</span>`;
    };

    body.innerHTML = `
      <div class="stack-md">
        <div class="row-between">
          <form id="cmp-add-form" class="row-wrap">
            <input type="text" id="cmp-label-in" class="scada-input" placeholder="Snapshot label..." style="width:200px;font-family:var(--font-body)" />
            <button type="submit" class="btn-brass btn-scada-sm">+ Save Current Run</button>
          </form>
          <div class="row-wrap">
            ${runs.length ? `
              <select id="cmp-base-sel" class="scada-input">
                ${runs.map((r) => `<option value="${esc(r.id)}" ${base && r.id === base.id ? 'selected' : ''}>Baseline: ${esc(r.label)}</option>`).join('')}
              </select>
              <button type="button" id="btn-cmp-csv" class="btn-scada btn-scada-sm">Export Comparison CSV</button>
            ` : ''}
          </div>
        </div>
        ${!runs.length ? `<div class="alert-box">No saved runs yet. Save snapshots from the toolbar or form above to compare designs side-by-side.</div>` : `
          <div class="table-wrap">
            <table class="scada-table">
              <thead><tr><th class="sticky-col">Run Label</th><th>Status</th><th class="num">P_out</th><th class="num">T_d</th><th class="num">d/Do/Bolts</th><th class="num">Min SF</th><th class="num">Mass</th><th class="num">Cost</th><th>Actions</th></tr></thead>
              <tbody>
                ${runs.map((r) => `
                  <tr class="${base && r.id === base.id ? 'row-current' : ''}">
                    <td class="sticky-col"><strong>${esc(r.label)}</strong> <span class="c-muted" style="font-size:9.5px">${esc(r.timestamp)}</span></td>
                    <td>${statusBadgeHtml(r.summary.status)}</td>
                    <td class="num">${fmt(r.summary.powerOutKw, 1)} kW</td>
                    <td class="num">${fmt(r.summary.torqueDesignNm, 0)} N·m${base && r.id !== base.id ? deltaStr(r.summary.torqueDesignNm, base.summary.torqueDesignNm, 0) : ''}</td>
                    <td class="num">${r.geometry.d}/${r.geometry.Do}/${r.geometry.n}×M${r.geometry.db}</td>
                    <td class="num">${fmt(r.summary.minSF, 2)}${base && r.id !== base.id ? deltaStr(r.summary.minSF, base.summary.minSF, 2) : ''}</td>
                    <td class="num">${fmt(r.summary.totalMassKg, 2)} kg${base && r.id !== base.id ? deltaStr(r.summary.totalMassKg, base.summary.totalMassKg, 2) : ''}</td>
                    <td class="num">$${fmt(r.summary.estCostUsd, 2)}</td>
                    <td class="whitespace-nowrap">
                      <button type="button" class="btn-scada btn-scada-sm" data-run-load="${esc(r.id)}">Load</button>
                      <button type="button" class="btn-scada btn-scada-sm" data-run-del="${esc(r.id)}">Remove</button>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>`;

    $('cmp-add-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const lbl = $('cmp-label-in').value.trim();
      await handleSaveRun(lbl);
      renderCompareTab(body);
    });
    const baseSel = $('cmp-base-sel');
    if (baseSel) {
      baseSel.addEventListener('change', (e) => { app.baselineId = e.target.value; renderCompareTab(body); });
    }
    const csvBtn = $('btn-cmp-csv');
    if (csvBtn) {
      csvBtn.addEventListener('click', async () => {
        const res = await fetch('/api/export/comparison-csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ savedRuns: app.savedRuns }),
        });
        if (res.ok) {
          downloadBlob(await res.blob(), 'coupling_run_comparison.csv');
          showToast('Exported comparison CSV');
        }
      });
    }
    body.querySelectorAll('[data-run-load]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const run = app.savedRuns.find((r) => r.id === btn.getAttribute('data-run-load'));
        if (!run) return;
        window.sfx.playPushbuttonClick();
        applyStateChange((st) => {
          st.motor = JSON.parse(JSON.stringify(run.motor));
          st.geometry = JSON.parse(JSON.stringify(run.geometry));
          st.materials = JSON.parse(JSON.stringify(run.materials));
          st.presetId = 'custom';
        });
        showToast(`Loaded "${run.label}"`);
      });
    });
    body.querySelectorAll('[data-run-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-run-del');
        window.sfx.playDeleteClunk();
        try {
          const out = await apiJson(`/api/runs/${encodeURIComponent(id)}`, { method: 'DELETE' });
          app.savedRuns = out.savedRuns || [];
          renderDrawerTabs();
          renderCompareTab(body);
          showToast('Snapshot removed');
        } catch (err) {
          showToast(`Delete failed: ${err.message}`);
        }
      });
    });
  }

  // --- TAB 9: METADATA ---
  function renderMetadataTab(body) {
    const md = app.state.metadata;
    const fields = [
      { key: 'university',      label: 'University / Faculty' },
      { key: 'course',          label: 'Course Code & Title' },
      { key: 'assignmentTitle', label: 'Assignment Title' },
      { key: 'groupNumber',     label: 'Lab Group Number' },
      { key: 'students',        label: 'Student Name(s) & IDs' },
      { key: 'instructor',      label: 'Instructor / Evaluator' },
      { key: 'labDate',         label: 'Lab Date', type: 'date' },
      { key: 'sampleId',        label: 'Coupling Specimen ID' },
    ];
    body.innerHTML = `
      <div class="meta-grid">
        ${fields.map((f) => `
          <label class="field-row">
            <span class="font-mono c-muted" style="font-size:10px">${esc(f.label)}</span>
            <input type="${f.type || 'text'}" class="scada-input" style="font-family:var(--font-body);padding:6px 8px" data-meta-key="${esc(f.key)}" value="${esc(md[f.key] || '')}" />
          </label>`).join('')}
        <label class="field-row meta-span-all">
          <span class="font-mono c-muted" style="font-size:10px">Engineering Lab Notes & Assumptions</span>
          <textarea class="scada-input" style="font-family:var(--font-body);padding:8px;resize:vertical" rows="3" data-meta-key="notes">${esc(md.notes || '')}</textarea>
        </label>
      </div>`;
    body.querySelectorAll('[data-meta-key]').forEach((el) => {
      el.addEventListener('input', () => {
        app.state.metadata[el.getAttribute('data-meta-key')] = el.value;
        window.sfx.playTypingTick();
        renderHeaderAndMetadata();
        renderPrintReport();
        scheduleStateSave();
      });
    });
  }

  // ==================== PRINT REPORT ====================
  function renderPrintReport() {
    const el = $('print-report');
    if (!el) return;
    const md = app.state.metadata;
    const res = app.solved.res;
    const g = app.state.geometry;
    el.innerHTML = `
      <div style="border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:10px">
        <div style="font-size:9pt;color:#475569">${esc(md.university)} · ${esc(md.course)}</div>
        <h1 style="margin:2px 0;font-size:15pt">${esc(md.assignmentTitle)}</h1>
        <div style="font-size:8.5pt;color:#334155">${esc(md.groupNumber)} · ${esc(md.students)} · Evaluator: ${esc(md.instructor)} · Sample: ${esc(md.sampleId)} · Date: ${esc(md.labDate)}</div>
      </div>
      <div class="print-kpi-grid">
        <div class="print-kpi"><div><strong>Design Torque T_d</strong></div><div>${fmt(res.torqueDesignNm, 2)} N·m</div></div>
        <div class="print-kpi"><div><strong>Overall Status</strong></div><div>${esc(res.overallStatus)} (Min SF ${fmt(res.minSF, 2)})</div></div>
        <div class="print-kpi"><div><strong>Shaft Twist Angle</strong></div><div>${fmt(res.twistDeg, 3)}° (${fmt(res.twistDegPerM, 3)} °/m)</div></div>
        <div class="print-kpi"><div><strong>Total Mass / Cost</strong></div><div>${fmt(res.totalMassKg, 2)} kg / $${fmt(res.totalCostUsd, 2)}</div></div>
      </div>
      <h2>1. Orthographic Coupling Blueprints (d=${g.d}, dh=${g.dh}, Dbc=${g.Dbc}, Do=${g.Do} mm, ${g.n}×M${g.db})</h2>
      <div class="print-svgs">${app.solved.crossSectionPrintSvg}${app.solved.endViewPrintSvg}</div>
      <h2>2. Stress & Safety Factor Summary</h2>
      <table>
        <thead><tr><th>Component</th><th>Mode</th><th>Equation</th><th>Stress (MPa)</th><th>Limit (MPa)</th><th>SF_T</th><th>SF_vM</th><th>Status</th></tr></thead>
        <tbody>${res.stresses.map((s) => `<tr><td>${esc(s.component)}</td><td>${esc(s.mode)}</td><td>${esc(s.formulaLabel)}</td><td>${fmt(s.stressMpa, 2)}</td><td>${fmt(s.limitGoverningMpa, 1)}</td><td>${fmt(s.sfTresca, 2)}</td><td>${fmt(s.sfVonMises, 2)}</td><td>${esc(s.status)}</td></tr>`).join('')}</tbody>
      </table>
      <h2>3. Geometry & Clearance Validation</h2>
      <table>
        <thead><tr><th>Check</th><th>Measured</th><th>Requirement</th><th>Margin (mm)</th><th>Status</th></tr></thead>
        <tbody>${res.geometryChecks.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.measuredLabel)}</td><td>${esc(c.requirementLabel)}</td><td>${fmtSigned(c.marginMm, 1)}</td><td>${esc(c.status)}</td></tr>`).join('')}</tbody>
      </table>
      <div class="print-page-break"></div>
      <h2>4. Reverse Sizing Comparison (Measured vs. Recommended)</h2>
      <table>
        <thead><tr><th>Parameter</th><th>Sym</th><th>Measured</th><th>Recommended</th><th>Delta%</th><th>Verdict</th></tr></thead>
        <tbody>${res.reverseRows.map((r) => `<tr><td>${esc(r.param)}</td><td>${esc(r.symbol)}</td><td>${esc(r.measured)} ${esc(r.unit)}</td><td>${esc(r.recommended)} ${esc(r.unit)}</td><td>${fmtSigned(r.deltaPct, 1)}%</td><td>${esc(r.verdict)}</td></tr>`).join('')}</tbody>
      </table>
      <h2>5. Bill of Materials & Mass Breakdown</h2>
      <table>
        <thead><tr><th>Component</th><th>Specification</th><th>Qty</th><th>Unit Mass (kg)</th><th>Total Mass (kg)</th><th>Est. Cost (USD)</th></tr></thead>
        <tbody>${res.bom.map((b) => `<tr><td>${esc(b.item)}</td><td>${esc(b.spec)}</td><td>${b.qty}</td><td>${fmt(b.unitMassKg, 3)}</td><td>${fmt(b.totalMassKg, 3)}</td><td>$${fmt(b.estCostUsd, 2)}</td></tr>`).join('')}</tbody>
      </table>
      <h2>6. Lab Notes</h2>
      <p style="font-size:8.5pt">${esc(md.notes)}</p>
    `;
  }

  // ==================== ACTIONS ====================
  async function handleSaveRun(label) {
    try {
      const out = await apiJson('/api/runs', {
        method: 'POST',
        body: JSON.stringify({ state: app.state, label: label || `Lab Run #${app.savedRuns.length + 1}` }),
      });
      app.savedRuns = out.savedRuns || [];
      window.sfx.playSnapshotSave();
      renderDrawerTabs();
      showToast(`Saved "${out.run.label}" for comparison`);
    } catch (err) {
      showToast(`Save run failed: ${err.message}`);
    }
  }

  async function handleExportPdf() {
    if (app.pdfBusy) return;
    app.pdfBusy = true;
    const btn = $('btn-export-pdf');
    if (btn) { btn.disabled = true; btn.textContent = 'Generating...'; }
    window.sfx.playPrintPaper();
    try {
      const res = await fetch('/api/export/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: app.state, savedRuns: app.savedRuns, metrology: app.metrology }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const fname = res.headers.get('X-Report-Filename') || 'coupling_report.pdf';
      downloadBlob(await res.blob(), fname);
      showToast(`Generated ${fname}`);
    } catch (err) {
      showToast(`PDF export failed: ${err.message}`);
    } finally {
      app.pdfBusy = false;
      if (btn) { btn.disabled = false; btn.innerHTML = '&#128195; Print PDF'; }
    }
  }

  function renderAllDynamic() {
    renderHeaderAndMetadata();
    renderSwitchgear();
    renderFaultBanner();
    renderGauges();
    renderLcds();
    renderSchematics();
    renderDrawerTabs();
    renderDrawerContent();
    renderPrintReport();
    syncAudioHum();
  }

  function bindGlobalEvents() {
    // Unlock Web Audio on first pointer interaction
    window.addEventListener('pointerdown', () => {
      window.sfx.unlock();
      syncAudioHum();
    }, { once: true });

    // Door
    $('btn-unlatch-door').addEventListener('click', handleUnlatchDoor);
    $('btn-close-door').addEventListener('click', handleCloseDoor);

    // Audio popover
    $('btn-audio-toggle').addEventListener('click', (e) => {
      e.stopPropagation();
      app.audioOpen = !app.audioOpen;
      $('audio-popover').classList.toggle('hidden', !app.audioOpen);
      $('btn-audio-toggle').classList.toggle('active', app.audioOpen);
      $('btn-audio-toggle').setAttribute('aria-expanded', String(app.audioOpen));
      window.sfx.playPushbuttonClick();
      if (app.audioOpen) renderAudioFaders();
    });
    const closeAudio = () => {
      app.audioOpen = false;
      $('audio-popover').classList.add('hidden');
      $('btn-audio-toggle').classList.remove('active');
      $('btn-audio-toggle').setAttribute('aria-expanded', 'false');
    };
    $('btn-audio-close').addEventListener('click', closeAudio);
    $('btn-audio-done').addEventListener('click', closeAudio);
    $('btn-audio-reset').addEventListener('click', () => {
      app.audio = window.sfx.resetSettings();
      renderAudioFaders();
      $('hdr-audio-pct').textContent = `${Math.round(app.audio.masterVolume * 100)}%`;
      scheduleAudioSave();
      window.sfx.playToggleSnap(true);
    });
    $('audio-popover').querySelectorAll('[data-audition]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.getAttribute('data-audition');
        window.sfx.unlock();
        if (k === 'breaker') window.sfx.playBreakerClack(true);
        else if (k === 'contactor') window.sfx.playContactorStart(Number(app.state.motor.frequencyHz) || 50);
        else if (k === 'rotary') window.sfx.playRotaryDetent();
        else if (k === 'siren') window.sfx.playFaultAlarm(1);
        else if (k === 'chime') window.sfx.playSafeChime();
        else if (k === 'degauss') window.sfx.playDegaussZap(0.9);
      });
    });

    // Switchgear
    $('btn-breaker').addEventListener('click', () => {
      app.powered = !app.powered;
      if (!app.powered) {
        stopDolTransient();
        app.running = false;
      } else {
        app.running = true;
      }
      window.sfx.unlock();
      window.sfx.playBreakerClack(app.powered);
      renderAllDynamic();
    });
    $('btn-start').addEventListener('click', () => {
      if (!app.powered || app.running) return;
      app.running = true;
      window.sfx.unlock();
      window.sfx.playContactorStart(Number(app.state.motor.frequencyHz) || 50);
      renderSwitchgear();
      renderScopeHeader();
      scheduleScopeDraw();
      syncAudioHum();
    });
    $('btn-stop').addEventListener('click', () => {
      if (!app.powered) return;
      stopDolTransient();
      if (!app.running) return;
      app.running = false;
      window.sfx.unlock();
      window.sfx.playContactorStop(Number(app.state.motor.frequencyHz) || 50);
      renderSwitchgear();
      renderScopeHeader();
      syncAudioHum();
    });
    $('btn-dol').addEventListener('click', handleDolInject);

    // Preset selector
    $('preset-select').addEventListener('change', (e) => {
      const preset = app.catalog.presets.find((p) => p.id === e.target.value);
      if (!preset) return;
      window.sfx.playSelectChange();
      applyStateChange((st) => {
        st.presetId = preset.id;
        st.motor = JSON.parse(JSON.stringify(preset.motor));
        st.geometry = JSON.parse(JSON.stringify(preset.geometry));
        st.materials = JSON.parse(JSON.stringify(preset.materials));
      });
      showToast(`Loaded preset: ${preset.name}`);
    });

    // Save Run popover
    $('btn-save-toggle').addEventListener('click', (e) => {
      e.stopPropagation();
      app.saveOpen = !app.saveOpen;
      $('save-popover').classList.toggle('hidden', !app.saveOpen);
      if (app.saveOpen) $('save-label-input').focus();
    });
    $('btn-save-cancel').addEventListener('click', () => {
      app.saveOpen = false;
      $('save-popover').classList.add('hidden');
    });
    $('save-popover').addEventListener('submit', async (e) => {
      e.preventDefault();
      const lbl = $('save-label-input').value.trim();
      $('save-label-input').value = '';
      app.saveOpen = false;
      $('save-popover').classList.add('hidden');
      await handleSaveRun(lbl);
      if (app.activeTab === 'compare') renderCompareTab($('drawer-body'));
    });

    // Export popover
    $('btn-export-toggle').addEventListener('click', (e) => {
      e.stopPropagation();
      app.exportOpen = !app.exportOpen;
      $('export-popover').classList.toggle('hidden', !app.exportOpen);
    });
    $('btn-export-csv').addEventListener('click', async () => {
      app.exportOpen = false; $('export-popover').classList.add('hidden');
      window.sfx.playPrintPaper();
      const res = await fetch('/api/export/csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: app.state }),
      });
      if (res.ok) {
        downloadBlob(await res.blob(), `${(app.state.metadata.sampleId || 'coupling').replace(/[^a-zA-Z0-9_-]/g, '_')}_analysis.csv`);
        showToast('Exported CSV report');
      }
    });
    $('btn-export-json').addEventListener('click', () => {
      app.exportOpen = false; $('export-popover').classList.add('hidden');
      const payload = JSON.stringify({ state: app.state, savedRuns: app.savedRuns, metrology: app.metrology }, null, 2);
      downloadBlob(new Blob([payload], { type: 'application/json' }), `${(app.state.metadata.sampleId || 'coupling').replace(/[^a-zA-Z0-9_-]/g, '_')}_backup.json`);
      showToast('Exported JSON backup');
    });
    $('btn-import-json').addEventListener('click', () => {
      app.exportOpen = false; $('export-popover').classList.add('hidden');
      $('json-file-input').click();
    });
    $('json-file-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const out = await apiJson('/api/import', { method: 'POST', body: JSON.stringify(parsed) });
        app.state = out.state;
        app.savedRuns = out.savedRuns || [];
        app.metrology = out.metrology;
        app.solved = out.solved;
        renderControlRack();
        renderAllDynamic();
        showToast('Imported JSON backup');
      } catch (err) {
        showToast(`Import failed: ${err.message}`);
      }
    });
    $('btn-browser-print').addEventListener('click', () => {
      app.exportOpen = false; $('export-popover').classList.add('hidden');
      window.sfx.playPrintPaper();
      window.print();
    });
    $('btn-export-pdf').addEventListener('click', handleExportPdf);
    $('btn-fault-autosize').addEventListener('click', handleAutoSize);

    // Close popovers on outside click
    document.addEventListener('click', (e) => {
      if (app.audioOpen && !$('audio-wrap').contains(e.target)) closeAudio();
      if (app.saveOpen && !$('save-wrap').contains(e.target)) { app.saveOpen = false; $('save-popover').classList.add('hidden'); }
      if (app.exportOpen && !$('export-wrap').contains(e.target)) { app.exportOpen = false; $('export-popover').classList.add('hidden'); }
    });

    window.addEventListener('resize', () => {
      if (app.activeTab === 'scope') scheduleScopeDraw();
    });
  }

  async function init() {
    try {
      const data = await apiJson('/api/bootstrap', { method: 'GET' });
      app.state = data.state;
      app.savedRuns = data.savedRuns || [];
      app.metrology = data.metrology;
      app.torque = data.torque || app.torque;
      ensureTorqueRecords();
      app.audio = window.sfx.updateSettings(data.audio || {});
      app.catalog = data.catalog;
      app.solved = data.solved;
      app.prevStatus = data.solved.res.overallStatus;
      syncTorqueSpecKey();
      bindGlobalEvents();
      renderControlRack();
      renderAllDynamic();
      applyDoorDom();
    } catch (err) {
      document.body.innerHTML = `<div style="padding:32px;font-family:monospace;color:#f87171">Failed to bootstrap Python server: ${esc(err.message)}</div>`;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
