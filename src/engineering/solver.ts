import {
  BOLT_MATERIALS,
  HUB_MATERIALS,
  ISO_BOLT_SPECS,
  ISO_METRIC_BOLTS,
  SHAFT_MATERIALS,
  lookupDinKey,
  nearestIsoBolt,
  type AppState,
  type BoltMaterial,
  type CouplingGeometry,
  type DinKeyRow,
  type GroupMetadata,
  type HubMaterial,
  type MaterialSelection,
  type MotorInputs,
  type SavedRun,
  type SavedRunSummary,
  type ShaftMaterial,
  type StatusLevel,
} from './data';

export interface StressCheck {
  id: string;
  component: string;
  mode: string;
  formulaLabel: string;
  stressMpa: number;
  limitTrescaMpa: number;
  limitVonMisesMpa: number;
  limitGoverningMpa: number;
  sfTresca: number;
  sfVonMises: number;
  sfGoverning: number;
  targetSF: number;
  utilizationPct: number; // (stress / (limit / targetSF)) * 100
  rawUtilizationPct: number; // (stress / limit) * 100
  status: StatusLevel;
  note: string;
}

export interface GeometryCheck {
  id: string;
  name: string;
  measuredLabel: string;
  requirementLabel: string;
  marginMm: number;
  status: StatusLevel;
  critical: boolean;
  detail: string;
}

export interface ReverseSizingRow {
  param: string;
  symbol: string;
  measured: number;
  recommended: number;
  unit: string;
  deltaPct: number;
  verdict: 'OK' | 'UNDERSIZED' | 'OVERSIZED' | 'MISMATCH';
  note: string;
}

export interface BomItem {
  item: string;
  spec: string;
  qty: number;
  unitMassKg: number;
  totalMassKg: number;
  estCostUsd: number;
}

export interface WorkedEquation {
  section: string;
  title: string;
  symbolic: string;
  substituted: string;
  result: string;
  latex: string;
}

export interface AnalysisResult {
  // Power & kinematics
  powerInKw: number;
  powerOutKw: number;
  syncSpeedRpm: number;
  speedRpm: number;
  omegaRadS: number;
  torqueNomNm: number;
  torqueDesignNm: number;
  // Materials
  shaftMat: ShaftMaterial;
  keyMat: ShaftMaterial;
  hubMat: HubMaterial;
  boltMat: BoltMaterial;
  // Keyway resolved
  stdKey: DinKeyRow;
  activeKey: { b: number; h: number; t1: number; t2: number };
  boltSpec: { pitch: number; headH: number; acrossFlats: number; nutH: number; stressArea: number };
  shroudExtMm: number;
  spigotDiaMm: number;
  spigotDepthMm: number;
  // Torsion & twist
  polarInertiaM4: number;
  twistRad: number;
  twistDeg: number;
  twistDegPerM: number;
  // Stresses
  stresses: StressCheck[];
  shaftStress: StressCheck;
  keyShearStress: StressCheck;
  keyCrushStress: StressCheck;
  hubStress: StressCheck;
  flangeStress: StressCheck;
  boltShearStress: StressCheck;
  boltCrushStress: StressCheck;
  // Derived allowable torque at target SF
  maxAllowableTorqueNm: number;
  // Overall status
  minSF: number;
  peakUtilizationPct: number;
  governingCheck: StressCheck;
  overallStatus: StatusLevel;
  geometryChecks: GeometryCheck[];
  collisionCount: number;
  warnCount: number;
  faultCount: number;
  // Reverse sizing
  recommended: CouplingGeometry;
  reverseRows: ReverseSizingRow[];
  // Mass & BOM
  bom: BomItem[];
  totalMassKg: number;
  couplingInertiaKgM2: number;
  totalCostUsd: number;
  // Worked equations
  equations: WorkedEquation[];
}

const SQRT3 = Math.sqrt(3);

export function getShaftMat(id: string): ShaftMaterial {
  return SHAFT_MATERIALS.find((m) => m.id === id) ?? SHAFT_MATERIALS[0];
}
export function getHubMat(id: string): HubMaterial {
  return HUB_MATERIALS.find((m) => m.id === id) ?? HUB_MATERIALS[1];
}
export function getBoltMat(id: string): BoltMaterial {
  return BOLT_MATERIALS.find((m) => m.id === id) ?? BOLT_MATERIALS[2];
}

function ductileStatus(sf: number, targetSF: number): StatusLevel {
  if (sf < 1.2 || !Number.isFinite(sf)) return 'FAULT';
  if (sf < targetSF) return 'WARN';
  return 'SAFE';
}

function brittleStatus(sf: number, targetSF: number): StatusLevel {
  if (sf < 2.0 || !Number.isFinite(sf)) return 'FAULT';
  if (sf < targetSF) return 'WARN';
  return 'SAFE';
}

function roundTo(val: number, step: number): number {
  return Math.round(val / step) * step;
}

/** Calculates recommended protected rigid flanged coupling dimensions (DIN 6885-1 / ISO metric) */
export function computeRecommendedGeometry(
  torqueDesignNm: number,
  motor: MotorInputs,
  materials: MaterialSelection,
  currentShaftSpanMm: number
): CouplingGeometry {
  const shaftMat = getShaftMat(materials.shaftId);
  const keyMat = getShaftMat(materials.keyId);
  const hubMat = getHubMat(materials.hubId);
  const boltMat = getBoltMat(materials.boltId);

  const tdNmm = Math.max(100, torqueDesignNm * 1000);
  const critFactor = motor.criterion === 'vonMises' ? 1 / SQRT3 : 0.5;

  const tauAllowShaft = (shaftMat.sy * critFactor) / Math.max(1.2, motor.targetSF);
  const dMinShaft = Math.cbrt((16 * tdNmm) / (Math.PI * tauAllowShaft));
  // Snap up to nearest sensible metric shaft diameter >= 12 mm
  let d = Math.max(12, Math.ceil(dMinShaft));
  // Prefer even / 5mm increments for realism
  if (d > 20 && d % 2 !== 0) d += 1;
  if (d > 60 && d % 5 !== 0) d = Math.ceil(d / 5) * 5;

  const stdKey = lookupDinKey(d);
  let dh = roundTo(2.0 * d, 2);
  let lh = roundTo(1.5 * d, 2);
  let Dbc = roundTo(3.0 * d, 2);
  let Do = roundTo(4.0 * d, 2);
  let tf = Math.max(8, Math.ceil(0.5 * d));
  let ts = Math.max(6, Math.ceil(0.25 * d));

  // Verify hub bore/shear wall
  const hubTargetSF = hubMat.brittle ? Math.max(hubMat.targetSF, motor.targetSF) : motor.targetSF;
  const tauAllowHub = hubMat.brittle
    ? (0.9 * hubMat.sut) / hubTargetSF
    : (hubMat.sy * critFactor) / hubTargetSF;

  for (let iter = 0; iter < 10; iter++) {
    const tauHub = (16 * tdNmm * dh) / (Math.PI * (Math.pow(dh, 4) - Math.pow(d, 4)));
    if (tauHub <= tauAllowHub && (dh - d) / 2 >= stdKey.t2 + 0.25 * d) break;
    dh += 4;
  }

  // Verify flange web shear thickness
  const tfMinShear = (2 * tdNmm) / (Math.PI * dh * dh * tauAllowHub);
  tf = Math.max(tf, Math.ceil(tfMinShear));

  // Bolt count stepped per textbook standard
  let n = 3;
  if (d > 180) n = 8;
  else if (d > 100) n = 6;
  else if (d > 40) n = 4;

  // Bolt sizing for shear + flange crushing
  const tauAllowBolt = (boltMat.sy * critFactor) / Math.max(1.2, motor.targetSF);
  const sigCrushAllowBolt = hubMat.brittle
    ? hubMat.sut / hubTargetSF
    : hubMat.sy / hubTargetSF;

  // Ensure Dbc accommodates hub fillet + wrench room
  Dbc = Math.max(Dbc, roundTo(dh + 2.6 * Math.max(10, d * 0.28), 2));

  let db = ISO_METRIC_BOLTS[0];
  for (const candidate of ISO_METRIC_BOLTS) {
    const tauB = (8 * tdNmm) / (n * Dbc * Math.PI * candidate * candidate);
    const sigCb = (2 * tdNmm) / (n * Dbc * candidate * tf);
    const chord = Dbc * Math.sin(Math.PI / n);
    if (tauB <= tauAllowBolt && sigCb <= sigCrushAllowBolt && chord >= 2.2 * candidate) {
      db = candidate;
      break;
    }
    db = candidate;
  }

  // Adjust Dbc and Do for guaranteed socket clearance inside protective shroud
  const minDbcForHub = dh + 2.5 * db;
  const minDbcForChord = (2.25 * db) / Math.sin(Math.PI / n);
  Dbc = Math.max(Dbc, Math.ceil(Math.max(minDbcForHub, minDbcForChord) / 2) * 2);

  // Recheck bolt shear & crushing at final Dbc; bump tf if crushing governs
  const reqTfCrush = (2 * tdNmm) / (n * Dbc * db * sigCrushAllowBolt);
  tf = Math.max(tf, Math.ceil(reqTfCrush));

  const minDoForShroud = Dbc + 2 * (1.25 * db + ts);
  const minDoForEdge = Dbc + 3.0 * db;
  Do = Math.max(Do, Math.ceil(Math.max(minDoForShroud, minDoForEdge) / 2) * 2);

  // Ensure key engagement length satisfies shear and crushing
  const tauAllowKey = (keyMat.sy * critFactor) / Math.max(1.2, motor.targetSF);
  const sigCrushAllowKey = keyMat.sy / Math.max(1.2, motor.targetSF);
  const lkShear = (2 * tdNmm) / (d * stdKey.b * tauAllowKey);
  const lkCrush = (4 * tdNmm) / (d * stdKey.h * sigCrushAllowKey);
  const lkNeeded = Math.max(lkShear, lkCrush, 0.7 * lh);
  const Lk = Math.ceil(Math.min(Math.max(lkNeeded, 12), Math.max(lh - 2, lkNeeded)));
  if (Lk > lh - 2) {
    lh = Lk + 6;
  }
  lh = Math.max(lh, roundTo(1.5 * d, 2));

  return {
    d,
    dh,
    lh,
    Dbc,
    Do,
    tf,
    ts,
    n,
    db: nearestIsoBolt(db),
    Lk: Math.min(Lk, lh - 2),
    shaftSpanMm: currentShaftSpanMm,
    autoKey: true,
    keyB: stdKey.b,
    keyH: stdKey.h,
    keyT1: stdKey.t1,
    keyT2: stdKey.t2,
  };
}

export function solveCoupling(
  motor: MotorInputs,
  geometry: CouplingGeometry,
  materials: MaterialSelection
): AnalysisResult {
  const shaftMat = getShaftMat(materials.shaftId);
  const keyMat = getShaftMat(materials.keyId);
  const hubMat = getHubMat(materials.hubId);
  const boltMat = getBoltMat(materials.boltId);

  const eta = Math.max(0.05, Math.min(1, motor.efficiencyPct / 100));
  const pf = Math.max(0.1, Math.min(1, motor.powerFactor));

  let powerInKw = 0;
  let powerOutKw = 0;
  let syncSpeedRpm = 0;
  let speedRpm = 0;

  if (motor.mode === 'ac3') {
    powerInKw = (SQRT3 * motor.voltageV * motor.currentA * pf) / 1000;
    powerOutKw = powerInKw * eta;
    syncSpeedRpm = (120 * motor.frequencyHz) / Math.max(2, motor.poles);
    speedRpm = syncSpeedRpm * Math.max(0.05, 1 - motor.slipPct / 100);
  } else {
    const pKw = motor.powerUnit === 'HP' ? motor.powerValue * 0.74569987 : motor.powerValue;
    if (motor.powerIsInput) {
      powerInKw = pKw;
      powerOutKw = pKw * eta;
    } else {
      powerOutKw = pKw;
      powerInKw = pKw / eta;
    }
    syncSpeedRpm = motor.speedRpm;
    speedRpm = Math.max(1, motor.speedRpm);
  }

  const omegaRadS = (2 * Math.PI * speedRpm) / 60;
  const torqueNomNm = (powerOutKw * 1000) / Math.max(1e-6, omegaRadS);
  const torqueDesignNm = torqueNomNm * Math.max(1.0, motor.serviceFactor);
  const tdNmm = torqueDesignNm * 1000;

  const d = Math.max(6, geometry.d);
  const dh = Math.max(d + 2, geometry.dh);
  const lh = Math.max(8, geometry.lh);
  const Dbc = Math.max(12, geometry.Dbc);
  const Do = Math.max(Dbc + 4, geometry.Do);
  const tf = Math.max(3, geometry.tf);
  const ts = Math.max(2, geometry.ts);
  const n = Math.max(2, Math.round(geometry.n));
  const db = Math.max(4, geometry.db);
  const Lk = Math.max(4, geometry.Lk);

  const stdKey = lookupDinKey(d);
  const activeKey = geometry.autoKey
    ? { b: stdKey.b, h: stdKey.h, t1: stdKey.t1, t2: stdKey.t2 }
    : { b: Math.max(1, geometry.keyB), h: Math.max(1, geometry.keyH), t1: Math.max(0.5, geometry.keyT1), t2: Math.max(0.5, geometry.keyT2) };

  const boltSpec = ISO_BOLT_SPECS[db] ?? {
    pitch: 2.0,
    headH: db * 0.65,
    acrossFlats: db * 1.5,
    nutH: db * 0.85,
    stressArea: Math.PI * Math.pow(db * 0.88, 2) / 4,
  };
  const shroudExtMm = Math.max(boltSpec.headH, boltSpec.nutH) + 3.0;
  const spigotDiaMm = roundTo(1.35 * d, 1);
  const spigotDepthMm = Math.max(2.5, Math.round(0.1 * d * 2) / 2);

  // Torsion & twist angle
  const dM = d / 1000;
  const LM = Math.max(0.01, geometry.shaftSpanMm / 1000);
  const polarInertiaM4 = (Math.PI * Math.pow(dM, 4)) / 32;
  const GPa = shaftMat.G * 1e9;
  const twistRad = (torqueDesignNm * LM) / (GPa * polarInertiaM4);
  const twistDeg = (twistRad * 180) / Math.PI;
  const twistDegPerM = twistDeg / LM;

  const isVM = motor.criterion === 'vonMises';
  const ductileTarget = Math.max(1.0, motor.targetSF);
  const hubTarget = hubMat.brittle ? Math.max(hubMat.targetSF, ductileTarget) : ductileTarget;

  const makeShearCheck = (
    id: string,
    component: string,
    mode: string,
    formulaLabel: string,
    stressMpa: number,
    matSy: number,
    matSut: number,
    brittle: boolean,
    targetSF: number,
    note: string
  ): StressCheck => {
    const limT = brittle ? 0.9 * matSut : 0.5 * matSy;
    const limVM = brittle ? 0.9 * matSut : matSy / SQRT3;
    const limGov = isVM ? limVM : limT;
    const safeStress = Math.max(1e-6, stressMpa);
    const sfT = limT / safeStress;
    const sfVM = limVM / safeStress;
    const sfGov = isVM ? sfVM : sfT;
    const status = brittle ? brittleStatus(sfGov, targetSF) : ductileStatus(sfGov, targetSF);
    return {
      id,
      component,
      mode,
      formulaLabel,
      stressMpa,
      limitTrescaMpa: limT,
      limitVonMisesMpa: limVM,
      limitGoverningMpa: limGov,
      sfTresca: sfT,
      sfVonMises: sfVM,
      sfGoverning: sfGov,
      targetSF,
      utilizationPct: (stressMpa / (limGov / targetSF)) * 100,
      rawUtilizationPct: (stressMpa / limGov) * 100,
      status,
      note,
    };
  };

  const makeBearingCheck = (
    id: string,
    component: string,
    mode: string,
    formulaLabel: string,
    stressMpa: number,
    matSy: number,
    matSut: number,
    brittle: boolean,
    targetSF: number,
    note: string
  ): StressCheck => {
    const lim = brittle ? matSut : matSy;
    const safeStress = Math.max(1e-6, stressMpa);
    const sf = lim / safeStress;
    const status = brittle ? brittleStatus(sf, targetSF) : ductileStatus(sf, targetSF);
    return {
      id,
      component,
      mode,
      formulaLabel,
      stressMpa,
      limitTrescaMpa: lim,
      limitVonMisesMpa: lim,
      limitGoverningMpa: lim,
      sfTresca: sf,
      sfVonMises: sf,
      sfGoverning: sf,
      targetSF,
      utilizationPct: (stressMpa / (lim / targetSF)) * 100,
      rawUtilizationPct: (stressMpa / lim) * 100,
      status,
      note,
    };
  };

  // 1. Shaft Torsional Shear
  const tauShaft = (16 * tdNmm) / (Math.PI * Math.pow(d, 3));
  const shaftStress = makeShearCheck(
    'shaft-shear',
    'Shaft',
    'Torsional Shear',
    '16 Td / (π d³)',
    tauShaft,
    shaftMat.sy,
    shaftMat.sut,
    false,
    ductileTarget,
    `With keyway Kts ≈ 1.3 peak τ ≈ ${(tauShaft * 1.3).toFixed(1)} MPa`
  );

  // 2. Key Shear
  const tauKey = (2 * tdNmm) / (d * activeKey.b * Lk);
  const keyShearStress = makeShearCheck(
    'key-shear',
    'Key',
    'Direct Shear',
    '2 Td / (d b Lk)',
    tauKey,
    keyMat.sy,
    keyMat.sut,
    false,
    ductileTarget,
    `DIN 6885-1 key ${activeKey.b}×${activeKey.h} mm, Lk = ${Lk} mm`
  );

  // 3. Key Crushing (Bearing)
  const sigCrushKey = (4 * tdNmm) / (d * activeKey.h * Lk);
  const keyCrushStress = makeBearingCheck(
    'key-crush',
    'Key',
    'Flank Crushing',
    '4 Td / (d h Lk)',
    sigCrushKey,
    keyMat.sy,
    keyMat.sut,
    false,
    ductileTarget,
    `Effective contact h/2 = ${(activeKey.h / 2).toFixed(1)} mm (shaft t₁ = ${activeKey.t1} mm)`
  );

  // 4. Hub Torsional Shear (hollow cylinder)
  const tauHub = (16 * tdNmm * dh) / (Math.PI * (Math.pow(dh, 4) - Math.pow(d, 4)));
  const hubStress = makeShearCheck(
    'hub-shear',
    'Hub',
    'Torsional Shear',
    '16 Td dh / [π(dh⁴ − d⁴)]',
    tauHub,
    hubMat.sy,
    hubMat.sut,
    hubMat.brittle,
    hubTarget,
    hubMat.brittle ? 'Brittle cast iron uses 0.9·Sut shear limit' : 'Hollow cylinder outer-fiber shear'
  );

  // 5. Flange Web Shear at hub root
  const tauFlange = (2 * tdNmm) / (Math.PI * dh * dh * tf);
  const flangeStress = makeShearCheck(
    'flange-shear',
    'Flange',
    'Web Shear (Root)',
    '2 Td / (π dh² tf)',
    tauFlange,
    hubMat.sy,
    hubMat.sut,
    hubMat.brittle,
    hubTarget,
    'Circumferential shear plane at r = dh/2'
  );

  // 6. Bolt Shear (nominal shank)
  const tauBolt = (8 * tdNmm) / (n * Dbc * Math.PI * db * db);
  const boltShearStress = makeShearCheck(
    'bolt-shear',
    'Bolts',
    'Single Shear (Shank)',
    '8 Td / (n Dbc π db²)',
    tauBolt,
    boltMat.sy,
    boltMat.sut,
    false,
    ductileTarget,
    `Conservative zero-friction sharing across n = ${n} × M${db}`
  );

  // 7. Flange Bolt-Hole Crushing
  const sigCrushBolt = (2 * tdNmm) / (n * Dbc * db * tf);
  const boltCrushStress = makeBearingCheck(
    'bolt-crush',
    'Flange Hole',
    'Bolt Bearing',
    '2 Td / (n Dbc db tf)',
    sigCrushBolt,
    hubMat.sy,
    hubMat.sut,
    hubMat.brittle,
    hubTarget,
    'Bearing pressure along flange web thickness tf'
  );

  const stresses = [
    shaftStress,
    keyShearStress,
    keyCrushStress,
    hubStress,
    flangeStress,
    boltShearStress,
    boltCrushStress,
  ];

  // Max allowable transmitted shaft torque before lowest component hits its targetSF
  // (sfGoverning is evaluated at torqueDesignNm, so scaling torqueDesignNm yields the exact torque limit)
  const minRatio = Math.min(...stresses.map((s) => s.sfGoverning / s.targetSF));
  const maxAllowableTorqueNm = torqueDesignNm * Math.max(0.01, minRatio);

  // Geometry & Collision Validation Checks
  const hubWall = (dh - d) / 2;
  const hubWallReq = activeKey.t2 + 0.25 * d;
  const boltToHubClear = (Dbc - dh) / 2;
  const boltToHubReq = 1.2 * db;
  const chordPitch = Dbc * Math.sin(Math.PI / n);
  const chordPitchReq = 2.2 * db;
  const boltToShroudClear = (Do - 2 * ts - Dbc) / 2;
  const boltToShroudReq = 1.15 * db;
  const flangeEdgeMargin = (Do - Dbc) / 2;
  const flangeEdgeReq = 1.5 * db;
  const keyMatch = activeKey.b === stdKey.b && activeKey.h === stdKey.h;
  const keyLenMin = 0.5 * lh;

  const geometryChecks: GeometryCheck[] = [
    {
      id: 'hub-wall',
      name: 'Hub Wall Above Keyway',
      measuredLabel: `${hubWall.toFixed(1)} mm`,
      requirementLabel: `≥ ${hubWallReq.toFixed(1)} mm (t₂ + 0.25d)`,
      marginMm: hubWall - hubWallReq,
      status: hubWall < activeKey.t2 + 2 ? 'FAULT' : hubWall < hubWallReq ? 'WARN' : 'SAFE',
      critical: hubWall < activeKey.t2 + 2,
      detail: 'Prevents radial splitting directly above the hub keyway groove.',
    },
    {
      id: 'bolt-hub',
      name: 'Bolt-to-Hub Wrench Clearance',
      measuredLabel: `${boltToHubClear.toFixed(1)} mm`,
      requirementLabel: `≥ ${boltToHubReq.toFixed(1)} mm (1.2 db)`,
      marginMm: boltToHubClear - boltToHubReq,
      status: boltToHubClear < 0.75 * db ? 'FAULT' : boltToHubClear < boltToHubReq ? 'WARN' : 'SAFE',
      critical: boltToHubClear < 0.75 * db,
      detail: 'Ensures hex socket and nut washer clear the outer hub fillet.',
    },
    {
      id: 'bolt-pitch',
      name: 'Bolt-to-Bolt Chordal Spacing',
      measuredLabel: `${chordPitch.toFixed(1)} mm`,
      requirementLabel: `≥ ${chordPitchReq.toFixed(1)} mm (2.2 db)`,
      marginMm: chordPitch - chordPitchReq,
      status: chordPitch < 1.75 * db ? 'FAULT' : chordPitch < chordPitchReq ? 'WARN' : 'SAFE',
      critical: chordPitch < 1.75 * db,
      detail: 'Prevents adjacent bolt heads/sockets from interfering around Dbc.',
    },
    {
      id: 'bolt-shroud',
      name: 'Bolt-to-Protective-Rim Clearance',
      measuredLabel: `${boltToShroudClear.toFixed(1)} mm`,
      requirementLabel: `≥ ${boltToShroudReq.toFixed(1)} mm (1.15 db)`,
      marginMm: boltToShroudClear - boltToShroudReq,
      status: boltToShroudClear < 0.7 * db ? 'FAULT' : boltToShroudClear < boltToShroudReq ? 'WARN' : 'SAFE',
      critical: boltToShroudClear < 0.7 * db,
      detail: 'Maintains socket access inside the protected flanged outer rim shroud.',
    },
    {
      id: 'edge-margin',
      name: 'Flange Outer Edge Margin',
      measuredLabel: `${flangeEdgeMargin.toFixed(1)} mm`,
      requirementLabel: `≥ ${flangeEdgeReq.toFixed(1)} mm (1.5 db)`,
      marginMm: flangeEdgeMargin - flangeEdgeReq,
      status: flangeEdgeMargin < db ? 'FAULT' : flangeEdgeMargin < flangeEdgeReq ? 'WARN' : 'SAFE',
      critical: flangeEdgeMargin < db,
      detail: 'Prevents tear-out of the outer flange perimeter under bolt bearing.',
    },
    {
      id: 'key-length',
      name: 'Key Engagement Length',
      measuredLabel: `${Lk.toFixed(1)} mm`,
      requirementLabel: `${keyLenMin.toFixed(1)} – ${lh.toFixed(1)} mm`,
      marginMm: Math.min(Lk - keyLenMin, lh - Lk),
      status: Lk > lh + 0.1 ? 'FAULT' : Lk < keyLenMin ? 'WARN' : 'SAFE',
      critical: Lk > lh + 0.1,
      detail: 'Key must engage at least half the hub length without protruding into the mating flange.',
    },
    {
      id: 'din-key-match',
      name: 'DIN 6885-1 Key Standard Match',
      measuredLabel: `${activeKey.b} × ${activeKey.h} mm`,
      requirementLabel: `${stdKey.b} × ${stdKey.h} mm (for Ø${d})`,
      marginMm: keyMatch ? 0 : -Math.abs(activeKey.b - stdKey.b) - Math.abs(activeKey.h - stdKey.h),
      status: keyMatch ? 'SAFE' : 'WARN',
      critical: false,
      detail: keyMatch ? 'Matches DIN 6885-1 Form A/B nominal key cross-section.' : 'Manual key override deviates from DIN 6885-1 standard table.',
    },
  ];

  // Overall status & governing check
  let governingCheck = stresses[0];
  let peakUtil = -1;
  for (const s of stresses) {
    if (s.utilizationPct > peakUtil) {
      peakUtil = s.utilizationPct;
      governingCheck = s;
    }
  }
  const minSF = Math.min(...stresses.map((s) => s.sfGoverning));
  const geoFaults = geometryChecks.filter((g) => g.status === 'FAULT').length;
  const geoWarns = geometryChecks.filter((g) => g.status === 'WARN').length;
  const stressFaults = stresses.filter((s) => s.status === 'FAULT').length;
  const stressWarns = stresses.filter((s) => s.status === 'WARN').length;
  const faultCount = geoFaults + stressFaults;
  const warnCount = geoWarns + stressWarns;
  const overallStatus: StatusLevel = faultCount > 0 ? 'FAULT' : warnCount > 0 ? 'WARN' : 'SAFE';

  // Reverse-Sizing Recommendation
  const recommended = computeRecommendedGeometry(torqueDesignNm, motor, materials, geometry.shaftSpanMm);
  const recRow = (param: string, symbol: string, measured: number, rec: number, unit: string, note: string): ReverseSizingRow => {
    const deltaPct = rec === 0 ? 0 : ((measured - rec) / rec) * 100;
    let verdict: ReverseSizingRow['verdict'] = 'OK';
    if (Math.abs(deltaPct) > 8) {
      verdict = measured < rec ? 'UNDERSIZED' : 'OVERSIZED';
    }
    return { param, symbol, measured, recommended: rec, unit, deltaPct, verdict, note };
  };

  const reverseRows: ReverseSizingRow[] = [
    recRow('Shaft Diameter', 'd', d, recommended.d, 'mm', 'Governs torque capacity & DIN key'),
    recRow('Hub Outer Dia.', 'dh', dh, recommended.dh, 'mm', 'Rule ≈ 2.0·d (checked vs shear)'),
    recRow('Hub Length (half)', 'lh', lh, recommended.lh, 'mm', 'Rule ≈ 1.5·d (covers key Lk)'),
    recRow('Bolt Circle Dia.', 'Dbc', Dbc, recommended.Dbc, 'mm', 'Rule ≈ 3.0·d + wrench clearance'),
    recRow('Flange Outer Dia.', 'Do', Do, recommended.Do, 'mm', 'Rule ≈ 4.0·d + protective rim'),
    recRow('Flange Web Thick.', 'tf', tf, recommended.tf, 'mm', 'Rule ≈ 0.5·d (web shear & bearing)'),
    recRow('Shroud Thickness', 'ts', ts, recommended.ts, 'mm', 'Rule ≈ 0.25·d (protective skirt)'),
    recRow('Bolt Count', 'n', n, recommended.n, 'pcs', 'Stepped by shaft size (3/4/6/8)'),
    recRow('Bolt Nominal Dia.', 'db', db, recommended.db, 'mm', `ISO metric M${recommended.db}`),
    recRow('Key Length', 'Lk', Lk, recommended.Lk, 'mm', 'Checked for shear & flank crush'),
    {
      param: 'Key Width',
      symbol: 'b',
      measured: activeKey.b,
      recommended: stdKey.b,
      unit: 'mm',
      deltaPct: stdKey.b ? ((activeKey.b - stdKey.b) / stdKey.b) * 100 : 0,
      verdict: activeKey.b === stdKey.b ? 'OK' : 'MISMATCH',
      note: 'DIN 6885-1 nominal width for measured d',
    },
    {
      param: 'Key Height',
      symbol: 'h',
      measured: activeKey.h,
      recommended: stdKey.h,
      unit: 'mm',
      deltaPct: stdKey.h ? ((activeKey.h - stdKey.h) / stdKey.h) * 100 : 0,
      verdict: activeKey.h === stdKey.h ? 'OK' : 'MISMATCH',
      note: 'DIN 6885-1 nominal height for measured d',
    },
  ];

  // BOM & Mass Breakdown (exact geometric volumes in m^3)
  const mm3ToM3 = 1e-9;
  const volHubPerHalf = (Math.PI / 4) * (dh * dh - d * d) * Math.max(0, lh - tf);
  const volWebPerHalf = (Math.PI / 4) * (Do * Do - d * d) * tf;
  const volShroudPerHalf = (Math.PI / 4) * (Do * Do - Math.pow(Math.max(Dbc, Do - 2 * ts), 2)) * shroudExtMm;
  const volBoltHoles = n * (Math.PI / 4) * db * db * tf;
  const volKeywayCut = activeKey.b * activeKey.t2 * Lk;
  const volHalfNet = Math.max(1000, volHubPerHalf + volWebPerHalf + volShroudPerHalf - volBoltHoles - volKeywayCut);
  const massHalfKg = volHalfNet * mm3ToM3 * hubMat.density;

  const volKeyPerPc = activeKey.b * activeKey.h * Lk;
  const massKeyKg = volKeyPerPc * mm3ToM3 * keyMat.density;

  const boltTotalLenMm = 2 * tf + boltSpec.nutH + 6;
  const volBoltShank = (Math.PI / 4) * db * db * boltTotalLenMm;
  const volBoltHeadNut = (boltSpec.headH + boltSpec.nutH) * (Math.PI / 4) * Math.pow(boltSpec.acrossFlats * 1.05, 2) * 0.72;
  const massBoltKg = (volBoltShank + volBoltHeadNut) * mm3ToM3 * 7850;
  const costPerBolt = boltMat.unitCostBase * Math.pow(db / 10, 1.65);

  const bom: BomItem[] = [
    {
      item: 'Flanged Coupling Half (Protected)',
      spec: `${hubMat.name}, Ø${Do}×${(lh + shroudExtMm).toFixed(0)} mm`,
      qty: 2,
      unitMassKg: massHalfKg,
      totalMassKg: massHalfKg * 2,
      estCostUsd: massHalfKg * 2 * hubMat.costPerKg + 24, // +machining allowance
    },
    {
      item: 'DIN 6885-1 Parallel Key',
      spec: `${keyMat.name}, ${activeKey.b}×${activeKey.h}×${Lk} mm`,
      qty: 2,
      unitMassKg: massKeyKg,
      totalMassKg: massKeyKg * 2,
      estCostUsd: Math.max(2.5, massKeyKg * 2 * keyMat.costPerKg + 3.2),
    },
    {
      item: `Hex Bolt + Nut + Washers (M${db})`,
      spec: `${boltMat.name}, L ≈ ${Math.ceil(boltTotalLenMm / 5) * 5} mm`,
      qty: n,
      unitMassKg: massBoltKg,
      totalMassKg: massBoltKg * n,
      estCostUsd: costPerBolt * n,
    },
  ];

  const totalMassKg = bom.reduce((sum, b) => sum + b.totalMassKg, 0);
  const totalCostUsd = bom.reduce((sum, b) => sum + b.estCostUsd, 0);

  // Approx rotational inertia of full coupling assembly (kg·m²)
  const rDoM = Do / 2000;
  const rDhM = dh / 2000;
  const rDM = d / 2000;
  const jHubs = 2 * ((volHubPerHalf * mm3ToM3 * hubMat.density) * 0.5 * (rDhM * rDhM + rDM * rDM));
  const jWebs = 2 * ((volWebPerHalf * mm3ToM3 * hubMat.density) * 0.5 * (rDoM * rDoM + rDM * rDM));
  const jBolts = n * massBoltKg * Math.pow(Dbc / 2000, 2);
  const couplingInertiaKgM2 = jHubs + jWebs + jBolts;

  // Live Worked Equations for Assignment Report
  const equations: WorkedEquation[] = [
    motor.mode === 'ac3'
      ? {
          section: '1. Electromechanical Drive',
          title: '3-Phase AC Electrical Input & Shaft Output',
          symbolic: 'P_in = √3 · V_L · I_L · cosφ,  P_out = η · P_in',
          substituted: `P_in = √3 · ${motor.voltageV} · ${motor.currentA} · ${pf.toFixed(2)} = ${powerInKw.toFixed(2)} kW;  P_out = ${eta.toFixed(2)} · ${powerInKw.toFixed(2)}`,
          result: `${powerOutKw.toFixed(2)} kW`,
          latex: `P_{in} = \\sqrt{3}\\cdot ${motor.voltageV}\\cdot ${motor.currentA}\\cdot ${pf.toFixed(2)} = ${powerInKw.toFixed(2)}\\,\\text{kW},\\quad P_{out} = ${powerOutKw.toFixed(2)}\\,\\text{kW}`,
        }
      : {
          section: '1. Electromechanical Drive',
          title: 'Mechanical Shaft Power & Motor Efficiency',
          symbolic: motor.powerIsInput ? 'P_out = η · P_in' : 'P_in = P_out / η',
          substituted: motor.powerIsInput
            ? `P_out = ${eta.toFixed(2)} · ${powerInKw.toFixed(2)} kW`
            : `P_in = ${powerOutKw.toFixed(2)} / ${eta.toFixed(2)} = ${powerInKw.toFixed(2)} kW`,
          result: `${powerOutKw.toFixed(2)} kW (out)`,
          latex: `P_{out} = ${powerOutKw.toFixed(2)}\\,\\text{kW},\\quad \\eta = ${motor.efficiencyPct.toFixed(1)}\\%`,
        },
    {
      section: '1. Electromechanical Drive',
      title: 'Nominal & Service-Factored Design Torque',
      symbolic: 'ω = 2πN/60,  T_nom = P_out/ω,  T_d = K_s · T_nom',
      substituted: `ω = ${omegaRadS.toFixed(2)} rad/s;  T_nom = ${(powerOutKw * 1000).toFixed(0)} / ${omegaRadS.toFixed(2)};  T_d = ${motor.serviceFactor.toFixed(2)} · ${torqueNomNm.toFixed(2)}`,
      result: `${torqueDesignNm.toFixed(2)} N·m (T_nom = ${torqueNomNm.toFixed(2)} N·m)`,
      latex: `T_{nom} = \\frac{${(powerOutKw * 1000).toFixed(0)}}{${omegaRadS.toFixed(2)}} = ${torqueNomNm.toFixed(2)}\\,\\text{N}\\!\\cdot\\!\\text{m},\\quad T_d = ${motor.serviceFactor.toFixed(2)}\\,T_{nom} = ${torqueDesignNm.toFixed(2)}\\,\\text{N}\\!\\cdot\\!\\text{m}`,
    },
    {
      section: '2. Shaft & Twist Analysis',
      title: 'Shaft Torsional Shear Stress',
      symbolic: 'τ_s = 16 T_d / (π d³)',
      substituted: `τ_s = 16 · ${tdNmm.toFixed(0)} / (π · ${d}³)`,
      result: `${tauShaft.toFixed(2)} MPa  |  SF_T = ${shaftStress.sfTresca.toFixed(2)}, SF_vM = ${shaftStress.sfVonMises.toFixed(2)}`,
      latex: `\\tau_s = \\frac{16(${tdNmm.toFixed(0)})}{\\pi(${d})^3} = ${tauShaft.toFixed(2)}\\,\\text{MPa}`,
    },
    {
      section: '2. Shaft & Twist Analysis',
      title: 'Polar Moment of Inertia & Angle of Twist',
      symbolic: 'J = π d⁴ / 32,  θ = T_d L / (G J)',
      substituted: `J = ${polarInertiaM4.toExponential(3)} m⁴;  θ = (${torqueDesignNm.toFixed(2)} · ${LM.toFixed(2)}) / (${shaftMat.G}e9 · J)`,
      result: `${twistDeg.toFixed(3)}° (${twistDegPerM.toFixed(3)} °/m)`,
      latex: `\\theta = \\frac{${torqueDesignNm.toFixed(2)} \\cdot ${LM.toFixed(2)}}{(${shaftMat.G}\\times 10^9)(${polarInertiaM4.toExponential(3)})} = ${twistDeg.toFixed(3)}^{\\circ}`,
    },
    {
      section: '3. DIN 6885-1 Parallel Key',
      title: 'Key Shear, Crushing & Caliper Groove Depths',
      symbolic: 'τ_k = 2 T_d / (d b L_k),  σ_ck = 4 T_d / (d h L_k),  d−t₁ / d+t₂',
      substituted: `τ_k = 2·${tdNmm.toFixed(0)} / (${d}·${activeKey.b}·${Lk});  σ_ck = 4·${tdNmm.toFixed(0)} / (${d}·${activeKey.h}·${Lk});  caliper: ${(d - activeKey.t1).toFixed(1)} / ${(d + activeKey.t2).toFixed(1)} mm`,
      result: `τ_k = ${tauKey.toFixed(2)} MPa,  σ_ck = ${sigCrushKey.toFixed(2)} MPa`,
      latex: `\\tau_k = ${tauKey.toFixed(2)}\\,\\text{MPa},\\quad \\sigma_{ck} = ${sigCrushKey.toFixed(2)}\\,\\text{MPa},\\quad d-t_1=${(d - activeKey.t1).toFixed(1)}\\,\\text{mm},\\quad d+t_2=${(d + activeKey.t2).toFixed(1)}\\,\\text{mm}`,
    },
    {
      section: '4. Hub & Flange Web',
      title: 'Hollow Hub Torsion & Flange Root Shear',
      symbolic: 'τ_h = 16 T_d d_h / [π(d_h⁴ − d⁴)],  τ_f = 2 T_d / (π d_h² t_f)',
      substituted: `τ_h = 16·${tdNmm.toFixed(0)}·${dh} / [π(${dh}⁴ − ${d}⁴)];  τ_f = 2·${tdNmm.toFixed(0)} / (π·${dh}²·${tf})`,
      result: `τ_h = ${tauHub.toFixed(2)} MPa,  τ_f = ${tauFlange.toFixed(2)} MPa`,
      latex: `\\tau_h = ${tauHub.toFixed(2)}\\,\\text{MPa},\\quad \\tau_f = ${tauFlange.toFixed(2)}\\,\\text{MPa}`,
    },
    {
      section: '5. Coupling Bolts (ISO Metric)',
      title: 'Bolt Shear & Flange Hole Bearing Stress',
      symbolic: 'τ_b = 8 T_d / (n D_bc π d_b²),  σ_cb = 2 T_d / (n D_bc d_b t_f)',
      substituted: `τ_b = 8·${tdNmm.toFixed(0)} / (${n}·${Dbc}·π·${db}²);  σ_cb = 2·${tdNmm.toFixed(0)} / (${n}·${Dbc}·${db}·${tf})`,
      result: `τ_b = ${tauBolt.toFixed(2)} MPa,  σ_cb = ${sigCrushBolt.toFixed(2)} MPa`,
      latex: `\\tau_b = ${tauBolt.toFixed(2)}\\,\\text{MPa},\\quad \\sigma_{cb} = ${sigCrushBolt.toFixed(2)}\\,\\text{MPa}`,
    },
  ];

  return {
    powerInKw,
    powerOutKw,
    syncSpeedRpm,
    speedRpm,
    omegaRadS,
    torqueNomNm,
    torqueDesignNm,
    shaftMat,
    keyMat,
    hubMat,
    boltMat,
    stdKey,
    activeKey,
    boltSpec,
    shroudExtMm,
    spigotDiaMm,
    spigotDepthMm,
    polarInertiaM4,
    twistRad,
    twistDeg,
    twistDegPerM,
    stresses,
    shaftStress,
    keyShearStress,
    keyCrushStress,
    hubStress,
    flangeStress,
    boltShearStress,
    boltCrushStress,
    maxAllowableTorqueNm,
    minSF,
    peakUtilizationPct: Math.max(0, peakUtil),
    governingCheck,
    overallStatus,
    geometryChecks,
    collisionCount: geoFaults,
    warnCount,
    faultCount,
    recommended,
    reverseRows,
    bom,
    totalMassKg,
    couplingInertiaKgM2,
    totalCostUsd,
    equations,
  };
}

export function summarizeRun(res: AnalysisResult): SavedRunSummary {
  return {
    powerOutKw: res.powerOutKw,
    speedRpm: res.speedRpm,
    torqueNomNm: res.torqueNomNm,
    torqueDesignNm: res.torqueDesignNm,
    minSF: res.minSF,
    governingComponent: `${res.governingCheck.component} (${res.governingCheck.mode})`,
    status: res.overallStatus,
    totalMassKg: res.totalMassKg,
    estCostUsd: res.totalCostUsd,
    twistDegPerM: res.twistDegPerM,
    collisionCount: res.collisionCount,
    shaftTauMpa: res.shaftStress.stressMpa,
    keyTauMpa: res.keyShearStress.stressMpa,
    boltTauMpa: res.boltShearStress.stressMpa,
    hubTauMpa: res.hubStress.stressMpa,
    flangeTauMpa: res.flangeStress.stressMpa,
  };
}

export function buildCsvExport(state: AppState, res: AnalysisResult): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows: (string | number)[][] = [
    ['Section', 'Parameter', 'Value', 'Unit / Notes'],
    ['Metadata', 'University', state.metadata.university, ''],
    ['Metadata', 'Course', state.metadata.course, ''],
    ['Metadata', 'Group', state.metadata.groupNumber, state.metadata.students],
    ['Metadata', 'Sample ID', state.metadata.sampleId, state.metadata.labDate],
    ['Drive', 'Input Mode', state.motor.mode === 'ac3' ? '3-Phase AC Electrical' : 'Mechanical', ''],
    ['Drive', 'Failure Criterion', state.motor.criterion === 'vonMises' ? 'von Mises (Distortion Energy)' : 'Tresca (Max Shear)', ''],
    ['Drive', 'Power Input', res.powerInKw.toFixed(3), 'kW'],
    ['Drive', 'Power Output', res.powerOutKw.toFixed(3), 'kW'],
    ['Drive', 'Speed', res.speedRpm.toFixed(1), 'rpm'],
    ['Drive', 'Service Factor Ks', state.motor.serviceFactor.toFixed(2), ''],
    ['Drive', 'Nominal Torque', res.torqueNomNm.toFixed(2), 'N·m'],
    ['Drive', 'Design Torque Td', res.torqueDesignNm.toFixed(2), 'N·m'],
    ['Drive', 'Shaft Twist Angle', res.twistDeg.toFixed(4), `deg (${res.twistDegPerM.toFixed(4)} deg/m)`],
    ['Status', 'Overall Verdict', res.overallStatus, `Min SF = ${res.minSF.toFixed(2)}`],
    ['Status', 'Governing Check', `${res.governingCheck.component} - ${res.governingCheck.mode}`, `${res.governingCheck.stressMpa.toFixed(2)} MPa`],
    ['Materials', 'Shaft / Key', `${res.shaftMat.name} / ${res.keyMat.name}`, ''],
    ['Materials', 'Hub / Flange', res.hubMat.name, ''],
    ['Materials', 'Bolts', `${res.boltMat.name} (M${state.geometry.db} x ${state.geometry.n})`, ''],
  ];
  for (const r of res.reverseRows) {
    rows.push(['Reverse Sizing', `${r.param} (${r.symbol})`, r.measured, `Recommended: ${r.recommended} ${r.unit} (${r.verdict})`]);
  }
  for (const s of res.stresses) {
    rows.push(['Stress', `${s.component} - ${s.mode}`, s.stressMpa.toFixed(2), `MPa | SF_T=${s.sfTresca.toFixed(2)} | SF_vM=${s.sfVonMises.toFixed(2)} | ${s.status}`]);
  }
  for (const g of res.geometryChecks) {
    rows.push(['Geometry Check', g.name, g.measuredLabel, `Req: ${g.requirementLabel} | ${g.status}`]);
  }
  for (const b of res.bom) {
    rows.push(['BOM', `${b.item} (${b.spec})`, b.qty, `Total Mass: ${b.totalMassKg.toFixed(3)} kg | Est: $${b.estCostUsd.toFixed(2)}`]);
  }
  rows.push(['Totals', 'Assembly Mass / Cost', res.totalMassKg.toFixed(3), `kg | Est: $${res.totalCostUsd.toFixed(2)}`]);
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}

export function buildComparisonCsv(runs: SavedRun[]): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    'Run Label', 'Timestamp', 'Status', 'Pout (kW)', 'Speed (rpm)', 'Tnom (N·m)', 'Td (N·m)',
    'd (mm)', 'dh (mm)', 'Dbc (mm)', 'Do (mm)', 'tf (mm)', 'Bolts',
    'Min SF', 'Governing Mode', 'Shaft τ (MPa)', 'Key τ (MPa)', 'Bolt τ (MPa)',
    'Hub τ (MPa)', 'Flange τ (MPa)', 'Collisions', 'Mass (kg)', 'Est Cost (USD)',
  ];
  const lines = [header.map(esc).join(',')];
  for (const r of runs) {
    lines.push([
      r.label, r.timestamp, r.summary.status,
      r.summary.powerOutKw.toFixed(2), r.summary.speedRpm.toFixed(0),
      r.summary.torqueNomNm.toFixed(2), r.summary.torqueDesignNm.toFixed(2),
      r.geometry.d, r.geometry.dh, r.geometry.Dbc, r.geometry.Do, r.geometry.tf,
      `${r.geometry.n}xM${r.geometry.db}`,
      r.summary.minSF.toFixed(2), r.summary.governingComponent,
      r.summary.shaftTauMpa.toFixed(2), r.summary.keyTauMpa.toFixed(2), r.summary.boltTauMpa.toFixed(2),
      r.summary.hubTauMpa.toFixed(2), r.summary.flangeTauMpa.toFixed(2),
      r.summary.collisionCount, r.summary.totalMassKg.toFixed(2), r.summary.estCostUsd.toFixed(2),
    ].map(esc).join(','));
  }
  return lines.join('\n');
}

export interface TorsionalHarmonic {
  id: string;
  label: string;
  shortLabel: string;
  freqHz: number;
  baseAmp: number;       // normalized excitation weight (0..1)
  amplification: number; // 1-DOF dynamic magnification factor M(f)
  responseAmp: number;   // baseAmp * amplification
  sepPct: number;        // |f - fn| / fn * 100
  status: StatusLevel;
}

export interface TorsionalSpectrum {
  ktNmPerRad: number;
  jEqKgM2: number;
  jShaftKgM2: number;
  dampingRatio: number;
  fnHz: number;
  shaftFreqHz: number;
  fMaxHz: number;
  harmonics: TorsionalHarmonic[];
  closest: TorsionalHarmonic;
  status: StatusLevel;
}

/** Evaluates 1-DOF shaft-coupling torsional natural frequency against motor & coupling excitation harmonics */
export function computeTorsionalSpectrum(
  motor: MotorInputs,
  geometry: CouplingGeometry,
  res: AnalysisResult
): TorsionalSpectrum {
  const L = Math.max(0.01, geometry.shaftSpanMm / 1000);
  const GPa = res.shaftMat.G * 1e9;
  const ktNmPerRad = (GPa * res.polarInertiaM4) / L;
  // Rayleigh uniform-shaft effective inertia contribution (1/3 of shaft polar mass inertia)
  const jShaftKgM2 = res.shaftMat.density * L * res.polarInertiaM4;
  const jEqKgM2 = Math.max(1e-6, res.couplingInertiaKgM2 + jShaftKgM2 / 3);
  const fnHz = Math.sqrt(ktNmPerRad / jEqKgM2) / (2 * Math.PI);
  const dampingRatio = 0.04; // typical lightly damped steel shaft/keyed coupling

  const mag = (fHz: number) => {
    const r = fHz / Math.max(1e-3, fnHz);
    return 1 / Math.sqrt(Math.pow(1 - r * r, 2) + Math.pow(2 * dampingRatio * r, 2));
  };

  const fr = res.speedRpm / 60;
  const nBolts = Math.max(2, Math.round(geometry.n));
  const fe2 = 2 * Math.max(1, motor.frequencyHz);

  const rawList: { id: string; label: string; shortLabel: string; freqHz: number; baseAmp: number }[] = [
    { id: '1x', label: '1× Running Speed', shortLabel: '1×fr', freqHz: fr, baseAmp: 1.0 },
    { id: '2x', label: '2× Misalignment', shortLabel: '2×fr', freqHz: 2 * fr, baseAmp: 0.65 },
    { id: '3x', label: '3× Looseness', shortLabel: '3×fr', freqHz: 3 * fr, baseAmp: 0.35 },
    { id: 'bolt', label: `${nBolts}× Bolt-Pass`, shortLabel: `${nBolts}×fr`, freqHz: nBolts * fr, baseAmp: 0.45 },
    { id: 'line2x', label: '2× AC Line Ripple', shortLabel: '2×fe', freqHz: fe2, baseAmp: motor.mode === 'ac3' ? 0.85 : 0.45 },
  ];

  const harmonics: TorsionalHarmonic[] = rawList.map((h) => {
    const amplification = mag(h.freqHz);
    const sepPct = (Math.abs(h.freqHz - fnHz) / Math.max(1e-3, fnHz)) * 100;
    const status: StatusLevel = sepPct <= 10 ? 'FAULT' : sepPct <= 20 ? 'WARN' : 'SAFE';
    return {
      ...h,
      amplification,
      responseAmp: h.baseAmp * amplification,
      sepPct,
      status,
    };
  });

  harmonics.sort((a, b) => a.freqHz - b.freqHz);

  let closest = harmonics[0];
  for (const h of harmonics) {
    if (h.sepPct < closest.sepPct) closest = h;
  }

  const maxHarmonicHz = Math.max(...harmonics.map((h) => h.freqHz));
  const fMaxHz = Math.max(150, Math.ceil((Math.max(fnHz * 1.45, maxHarmonicHz * 1.18)) / 50) * 50);

  return {
    ktNmPerRad,
    jEqKgM2,
    jShaftKgM2,
    dampingRatio,
    fnHz,
    shaftFreqHz: fr,
    fMaxHz,
    harmonics,
    closest,
    status: closest.status,
  };
}

/** Shared NEMA B / IEC cage induction motor torque multiplier T(n)/T_nom via Kloss relation + deep-bar locked-rotor boost */
export function getRatedSlip(motor: MotorInputs): number {
  return motor.mode === 'ac3'
    ? Math.max(0.015, Math.min(0.12, motor.slipPct / 100))
    : 0.035;
}

export function evalInductionTorqueMul(
  speedFracOfSync: number,
  ratedSlip: number,
  breakdownMul = 2.55
): number {
  const s = Math.max(0, Math.min(1, 1 - speedFracOfSync));
  if (s <= 1e-4) return 0;
  const sn = Math.max(0.015, Math.min(0.12, ratedSlip));
  const kb = Math.max(1.5, breakdownMul);
  // Solve s_n / s_m + s_m / s_n = 2 * kb so curve passes identically through (s_n, 1.0)
  const sm = sn * (kb + Math.sqrt(kb * kb - 1));
  const baseKloss = (2 * kb) / (s / sm + sm / s);
  // Smooth deep-bar rotor skin-effect factor (0 at s=sn, realistic ~1.55x T_nom at s=1.0 locked rotor)
  const deepBarProgress = Math.max(0, (s - sn) / Math.max(0.01, 1 - sn));
  const lockedRotorBoost = 1 + 0.85 * Math.pow(deepBarProgress, 2.2);
  // Keep breakdown peak capped near kb so the curve stays strictly physical
  return Math.min(kb * 1.02, baseKloss * lockedRotorBoost);
}

export function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type { GroupMetadata };
