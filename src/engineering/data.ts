/**
 * Engineering standards, materials library, DIN 6885-1 parallel key table,
 * ISO 898-1 fastener property classes, and realistic homework presets.
 */

export type InputMode = 'mech' | 'ac3';
export type PowerUnit = 'kW' | 'HP';
export type FailureCriterion = 'tresca' | 'vonMises';
export type StatusLevel = 'SAFE' | 'WARN' | 'FAULT';

export interface DinKeyRow {
  dMin: number; // exclusive lower bound (except 6 which is inclusive)
  dMax: number; // inclusive upper bound
  b: number;    // key width (mm)
  h: number;    // key height (mm)
  t1: number;   // shaft keyway depth (mm)
  t2: number;   // hub keyway depth (mm)
}

/** Verified DIN 6885-1 Form A/B parallel key dimensions (mm) for d = 6 to 150 mm */
export const DIN_6885_KEYS: DinKeyRow[] = [
  { dMin: 6, dMax: 8, b: 2, h: 2, t1: 1.2, t2: 1.0 },
  { dMin: 8, dMax: 10, b: 3, h: 3, t1: 1.8, t2: 1.4 },
  { dMin: 10, dMax: 12, b: 4, h: 4, t1: 2.5, t2: 1.8 },
  { dMin: 12, dMax: 17, b: 5, h: 5, t1: 3.0, t2: 2.3 },
  { dMin: 17, dMax: 22, b: 6, h: 6, t1: 3.5, t2: 2.8 },
  { dMin: 22, dMax: 30, b: 8, h: 7, t1: 4.0, t2: 3.3 },
  { dMin: 30, dMax: 38, b: 10, h: 8, t1: 5.0, t2: 3.3 },
  { dMin: 38, dMax: 44, b: 12, h: 8, t1: 5.0, t2: 3.3 },
  { dMin: 44, dMax: 50, b: 14, h: 9, t1: 5.5, t2: 3.8 },
  { dMin: 50, dMax: 58, b: 16, h: 10, t1: 6.0, t2: 4.3 },
  { dMin: 58, dMax: 65, b: 18, h: 11, t1: 7.0, t2: 4.4 },
  { dMin: 65, dMax: 75, b: 20, h: 12, t1: 7.5, t2: 4.9 },
  { dMin: 75, dMax: 85, b: 22, h: 14, t1: 9.0, t2: 5.4 },
  { dMin: 85, dMax: 95, b: 25, h: 14, t1: 9.0, t2: 5.4 },
  { dMin: 95, dMax: 110, b: 28, h: 16, t1: 10.0, t2: 6.4 },
  { dMin: 110, dMax: 130, b: 32, h: 18, t1: 11.0, t2: 7.4 },
  { dMin: 130, dMax: 150, b: 36, h: 20, t1: 12.0, t2: 8.4 },
];

export const ISO_METRIC_BOLTS: number[] = [
  6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 27, 30, 36,
];

/** Approximate ISO 4014/4017 hex bolt head height (mm) & standard pitch (mm) */
export const ISO_BOLT_SPECS: Record<number, { pitch: number; headH: number; acrossFlats: number; nutH: number; stressArea: number }> = {
  6:  { pitch: 1.0, headH: 4.0,  acrossFlats: 10, nutH: 5.2,  stressArea: 20.1 },
  8:  { pitch: 1.25, headH: 5.3, acrossFlats: 13, nutH: 6.8,  stressArea: 36.6 },
  10: { pitch: 1.5, headH: 6.4,  acrossFlats: 16, nutH: 8.4,  stressArea: 58.0 },
  12: { pitch: 1.75, headH: 7.5, acrossFlats: 18, nutH: 10.8, stressArea: 84.3 },
  14: { pitch: 2.0, headH: 8.8,  acrossFlats: 21, nutH: 12.8, stressArea: 115.0 },
  16: { pitch: 2.0, headH: 10.0, acrossFlats: 24, nutH: 14.8, stressArea: 157.0 },
  18: { pitch: 2.5, headH: 11.5, acrossFlats: 27, nutH: 15.8, stressArea: 192.0 },
  20: { pitch: 2.5, headH: 12.5, acrossFlats: 30, nutH: 18.0, stressArea: 245.0 },
  22: { pitch: 2.5, headH: 14.0, acrossFlats: 34, nutH: 19.4, stressArea: 303.0 },
  24: { pitch: 3.0, headH: 15.0, acrossFlats: 36, nutH: 21.5, stressArea: 353.0 },
  27: { pitch: 3.0, headH: 17.0, acrossFlats: 41, nutH: 23.8, stressArea: 459.0 },
  30: { pitch: 3.5, headH: 18.7, acrossFlats: 46, nutH: 25.6, stressArea: 561.0 },
  36: { pitch: 4.0, headH: 22.5, acrossFlats: 55, nutH: 31.0, stressArea: 817.0 },
};

export interface ShaftMaterial {
  id: string;
  name: string;
  grade: string;
  sy: number;       // Yield strength (MPa)
  sut: number;      // Ultimate tensile strength (MPa)
  G: number;        // Shear modulus (GPa)
  density: number;  // kg/m^3
  costPerKg: number;// USD/kg
}

export const SHAFT_MATERIALS: ShaftMaterial[] = [
  { id: 'c45', name: 'C45 / AISI 1045 Normalized', grade: 'EN 10083', sy: 370, sut: 620, G: 80, density: 7850, costPerKg: 2.40 },
  { id: '42crmo4', name: '42CrMo4 / AISI 4140 Q&T', grade: 'EN 10083', sy: 650, sut: 900, G: 80, density: 7850, costPerKg: 4.10 },
  { id: 's355jr', name: 'S355JR Structural Steel', grade: 'EN 10025', sy: 355, sut: 510, G: 79, density: 7850, costPerKg: 1.90 },
  { id: 'e295', name: 'E295 / Mild Steel (C20)', grade: 'EN 10025', sy: 295, sut: 490, G: 79, density: 7850, costPerKg: 1.65 },
  { id: 'ss304', name: 'AISI 304 Stainless Steel', grade: 'ASTM A276', sy: 215, sut: 505, G: 74, density: 8000, costPerKg: 6.20 },
];

export interface HubMaterial {
  id: string;
  name: string;
  grade: string;
  brittle: boolean;
  sy: number;        // Yield strength for ductile (MPa)
  sut: number;       // Ultimate tensile strength (MPa)
  density: number;   // kg/m^3
  costPerKg: number; // USD/kg
  targetSF: number;  // Recommended minimum design SF
}

export const HUB_MATERIALS: HubMaterial[] = [
  { id: 'gjl250', name: 'EN-GJL-250 Grey Cast Iron', grade: 'Brittle Cast', brittle: true, sy: 0, sut: 250, density: 7200, costPerKg: 1.80, targetSF: 4.0 },
  { id: 'gjs500', name: 'EN-GJS-500-7 Ductile Iron', grade: 'Nodular Cast', brittle: false, sy: 320, sut: 500, density: 7100, costPerKg: 2.60, targetSF: 2.0 },
  { id: 'c45cast', name: 'C45 Cast / Forged Steel', grade: 'Carbon Steel', brittle: false, sy: 340, sut: 580, density: 7850, costPerKg: 3.10, targetSF: 2.0 },
  { id: 'al6061', name: 'Al 6061-T6 Alloy', grade: 'Wrought Al', brittle: false, sy: 276, sut: 310, density: 2700, costPerKg: 5.80, targetSF: 2.0 },
];

export interface BoltMaterial {
  id: string;
  name: string;
  sy: number;          // Proof/yield (MPa)
  sut: number;         // Tensile (MPa)
  unitCostBase: number;// Approximate base cost factor per bolt
  costPerKg: number;
}

export const BOLT_MATERIALS: BoltMaterial[] = [
  { id: '4.6', name: 'ISO 898-1 Class 4.6', sy: 240, sut: 400, unitCostBase: 0.45, costPerKg: 3.2 },
  { id: '5.6', name: 'ISO 898-1 Class 5.6', sy: 300, sut: 500, unitCostBase: 0.65, costPerKg: 3.8 },
  { id: '8.8', name: 'ISO 898-1 Class 8.8', sy: 640, sut: 800, unitCostBase: 1.15, costPerKg: 5.4 },
  { id: '10.9', name: 'ISO 898-1 Class 10.9', sy: 940, sut: 1040, unitCostBase: 1.85, costPerKg: 7.2 },
  { id: '12.9', name: 'ISO 898-1 Class 12.9', sy: 1100, sut: 1220, unitCostBase: 2.75, costPerKg: 9.8 },
  { id: 'a2-70', name: 'A2-70 Stainless', sy: 450, sut: 700, unitCostBase: 2.10, costPerKg: 11.5 },
];

export interface ServiceClass {
  label: string;
  ks: number;
  desc: string;
}

export const SERVICE_CLASSES: ServiceClass[] = [
  { label: 'Uniform Load', ks: 1.0, desc: 'Steady centrifugal blower, light generator' },
  { label: 'Light Shock', ks: 1.25, desc: 'Centrifugal pump, light conveyor' },
  { label: 'Moderate Shock', ks: 1.5, desc: 'Machine tools, positive-displacement pump' },
  { label: 'Heavy Shock', ks: 1.75, desc: 'Aggregate crusher, reciprocating compressor' },
  { label: 'Severe Impact', ks: 2.25, desc: 'Stamping press, rolling mill, locked-rotor surge' },
];

export interface MotorInputs {
  mode: InputMode;
  powerValue: number;      // kW or HP (output shaft or input based on powerIsInput)
  powerUnit: PowerUnit;
  powerIsInput: boolean;   // if true, Pout = Pin * efficiency; if false, direct shaft Pout
  efficiencyPct: number;   // %
  speedRpm: number;        // rpm (mech mode)
  // 3-phase AC electrical inputs
  voltageV: number;        // Line-to-line voltage V_L (V)
  currentA: number;        // Line current I_L (A)
  powerFactor: number;     // cos(phi)
  poles: number;           // 2, 4, 6, 8, 10, 12
  frequencyHz: number;     // 50 or 60
  slipPct: number;         // %
  // Design factors
  serviceFactor: number;   // K_s
  targetSF: number;        // n_target for ductile components
  criterion: FailureCriterion;
}

export interface CouplingGeometry {
  d: number;           // Shaft diameter (mm)
  dh: number;          // Hub outer diameter (mm)
  lh: number;          // Hub length per half (mm)
  Dbc: number;         // Bolt pitch circle diameter (mm)
  Do: number;          // Flange outer diameter (mm)
  tf: number;          // Flange web thickness (mm)
  ts: number;          // Protective shroud rim thickness (mm)
  n: number;           // Number of bolts
  db: number;          // Bolt nominal diameter (mm)
  Lk: number;          // Key effective engagement length (mm)
  shaftSpanMm: number; // Shaft span for twist angle calculation (mm)
  autoKey: boolean;    // Auto-select DIN 6885-1 key from d
  keyB: number;        // Manual key width (mm)
  keyH: number;        // Manual key height (mm)
  keyT1: number;       // Manual shaft groove depth (mm)
  keyT2: number;       // Manual hub groove depth (mm)
}

export interface MaterialSelection {
  shaftId: string;
  keyId: string;
  hubId: string;
  boltId: string;
}

export interface GroupMetadata {
  university: string;
  course: string;
  assignmentTitle: string;
  groupNumber: string;
  students: string;
  instructor: string;
  labDate: string;
  sampleId: string;
  notes: string;
}

export interface AppState {
  presetId: string;
  motor: MotorInputs;
  geometry: CouplingGeometry;
  materials: MaterialSelection;
  metadata: GroupMetadata;
}

export interface SavedRunSummary {
  powerOutKw: number;
  speedRpm: number;
  torqueNomNm: number;
  torqueDesignNm: number;
  minSF: number;
  governingComponent: string;
  status: StatusLevel;
  totalMassKg: number;
  estCostUsd: number;
  twistDegPerM: number;
  collisionCount: number;
  shaftTauMpa: number;
  keyTauMpa: number;
  boltTauMpa: number;
  hubTauMpa: number;
  flangeTauMpa: number;
}

export interface SavedRun {
  id: string;
  label: string;
  timestamp: string;
  motor: MotorInputs;
  geometry: CouplingGeometry;
  materials: MaterialSelection;
  summary: SavedRunSummary;
}

export interface PresetConfig {
  id: string;
  name: string;
  shortDesc: string;
  expectedTag: StatusLevel;
  motor: MotorInputs;
  geometry: CouplingGeometry;
  materials: MaterialSelection;
}

export function lookupDinKey(d: number): DinKeyRow {
  const clamped = Math.max(6, Math.min(150, d));
  for (let i = 0; i < DIN_6885_KEYS.length; i++) {
    const row = DIN_6885_KEYS[i];
    if (i === 0 ? clamped >= row.dMin && clamped <= row.dMax : clamped > row.dMin && clamped <= row.dMax) {
      return row;
    }
  }
  return DIN_6885_KEYS[DIN_6885_KEYS.length - 1];
}

export function nearestIsoBolt(targetDb: number): number {
  let best = ISO_METRIC_BOLTS[0];
  let bestDiff = Math.abs(targetDb - best);
  for (const db of ISO_METRIC_BOLTS) {
    const diff = Math.abs(targetDb - db);
    if (diff < bestDiff) {
      best = db;
      bestDiff = diff;
    }
  }
  return best;
}

export const DEFAULT_METADATA: GroupMetadata = {
  university: 'Faculty of Engineering — Electromechanical Systems Lab',
  course: 'EECE 342 · Electromechanical Energy Conversion',
  assignmentTitle: 'Reverse Engineering of a Protected Rigid Flanged Shaft Coupling',
  groupNumber: 'Group 04',
  students: 'Student A (ID 2024-0101), Student B (ID 2024-0108)',
  instructor: 'Dr. K. Mansour',
  labDate: new Date().toISOString().slice(0, 10),
  sampleId: 'FC-DIN-040-B',
  notes: 'Caliper measurements recorded across three angular positions (0°, 120°, 240°); DIN 6885-1 Form A parallel keys assumed for both hub bores.',
};

export const PRESETS: PresetConfig[] = [
  {
    id: 'lab-rig',
    name: 'Standard Lab Rig (7.5 kW)',
    shortDesc: '3-phase 400 V / 50 Hz bench motor, nominal SAFE',
    expectedTag: 'SAFE',
    motor: {
      mode: 'ac3',
      powerValue: 7.5,
      powerUnit: 'kW',
      powerIsInput: false,
      efficiencyPct: 88,
      speedRpm: 1450,
      voltageV: 400,
      currentA: 14.5,
      powerFactor: 0.85,
      poles: 4,
      frequencyHz: 50,
      slipPct: 3.33,
      serviceFactor: 1.25,
      targetSF: 2.0,
      criterion: 'vonMises',
    },
    geometry: {
      d: 35,
      dh: 70,
      lh: 54,
      Dbc: 105,
      Do: 152,
      tf: 18,
      ts: 9,
      n: 4,
      db: 12,
      Lk: 46,
      shaftSpanMm: 500,
      autoKey: true,
      keyB: 10,
      keyH: 8,
      keyT1: 5.0,
      keyT2: 3.3,
    },
    materials: {
      shaftId: 'c45',
      keyId: 'c45',
      hubId: 'gjs500',
      boltId: '8.8',
    },
  },
  {
    id: 'centrifugal-pump',
    name: 'Centrifugal Pump Drive (22 kW)',
    shortDesc: '2940 rpm light-shock industrial pump, SAFE',
    expectedTag: 'SAFE',
    motor: {
      mode: 'mech',
      powerValue: 22,
      powerUnit: 'kW',
      powerIsInput: false,
      efficiencyPct: 92,
      speedRpm: 2940,
      voltageV: 400,
      currentA: 39.2,
      powerFactor: 0.88,
      poles: 2,
      frequencyHz: 50,
      slipPct: 2.0,
      serviceFactor: 1.25,
      targetSF: 2.0,
      criterion: 'vonMises',
    },
    geometry: {
      d: 42,
      dh: 84,
      lh: 64,
      Dbc: 128,
      Do: 186,
      tf: 22,
      ts: 11,
      n: 4,
      db: 14,
      Lk: 54,
      shaftSpanMm: 600,
      autoKey: true,
      keyB: 12,
      keyH: 8,
      keyT1: 5.0,
      keyT2: 3.3,
    },
    materials: {
      shaftId: '42crmo4',
      keyId: '42crmo4',
      hubId: 'c45cast',
      boltId: '8.8',
    },
  },
  {
    id: 'crusher-warn',
    name: 'Aggregate Crusher (110 kW)',
    shortDesc: 'Heavy shock 960 rpm grey-iron flange, WARN',
    expectedTag: 'WARN',
    motor: {
      mode: 'mech',
      powerValue: 110,
      powerUnit: 'kW',
      powerIsInput: false,
      efficiencyPct: 91,
      speedRpm: 960,
      voltageV: 400,
      currentA: 195.0,
      powerFactor: 0.84,
      poles: 6,
      frequencyHz: 50,
      slipPct: 4.0,
      serviceFactor: 1.75,
      targetSF: 2.0,
      criterion: 'tresca',
    },
    geometry: {
      d: 50,
      dh: 100,
      lh: 76,
      Dbc: 156,
      Do: 222,
      tf: 20,
      ts: 12,
      n: 4,
      db: 10,
      Lk: 60,
      shaftSpanMm: 800,
      autoKey: true,
      keyB: 14,
      keyH: 9,
      keyT1: 5.5,
      keyT2: 3.8,
    },
    materials: {
      shaftId: 's355jr',
      keyId: 's355jr',
      hubId: 'gjl250',
      boltId: '4.6',
    },
  },
  {
    id: 'overload-fault',
    name: 'Overload Fault Demo (45 kW)',
    shortDesc: 'Undersized coupling & Cl 4.6 bolts — FAULT trip',
    expectedTag: 'FAULT',
    motor: {
      mode: 'ac3',
      powerValue: 45,
      powerUnit: 'kW',
      powerIsInput: false,
      efficiencyPct: 90,
      speedRpm: 720,
      voltageV: 400,
      currentA: 88.0,
      powerFactor: 0.82,
      poles: 8,
      frequencyHz: 50,
      slipPct: 4.0,
      serviceFactor: 1.75,
      targetSF: 2.0,
      criterion: 'tresca',
    },
    geometry: {
      d: 35,
      dh: 62,
      lh: 45,
      Dbc: 88,
      Do: 118,
      tf: 11,
      ts: 7,
      n: 3,
      db: 10,
      Lk: 32,
      shaftSpanMm: 750,
      autoKey: false,
      keyB: 8,
      keyH: 7,
      keyT1: 4.0,
      keyT2: 3.3,
    },
    materials: {
      shaftId: 'e295',
      keyId: 'e295',
      hubId: 'gjl250',
      boltId: '4.6',
    },
  },
];

export function createInitialState(): AppState {
  const first = PRESETS[0];
  return {
    presetId: first.id,
    motor: { ...first.motor },
    geometry: { ...first.geometry },
    materials: { ...first.materials },
    metadata: { ...DEFAULT_METADATA },
  };
}
