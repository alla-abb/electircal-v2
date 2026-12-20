import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AppState, SavedRun } from '../engineering/data';
import type { AnalysisResult } from '../engineering/solver';
import {
  METROLOGY_DIMS,
  computeBoltClampingAndSlip,
  computeIsoShaftHubFit,
  computeTrialStats,
  evaluateHalfMassMatch,
  type MetrologyState,
} from '../engineering/reverseEng';

/** Convert Unicode math/Greek symbols into clean WinAnsi-safe text for jsPDF Helvetica */
function pdfText(raw: string | number): string {
  return String(raw)
    .replace(/Φ/g, 'ph')
    .replace(/τ/g, 'tau')
    .replace(/σ/g, 'sigma')
    .replace(/θ/g, 'theta')
    .replace(/ω/g, 'omega')
    .replace(/η/g, 'eta')
    .replace(/π/g, 'pi')
    .replace(/φ/g, 'phi')
    .replace(/√/g, 'sqrt')
    .replace(/⇒/g, '=>')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/≈/g, '~=')
    .replace(/−/g, '-')
    .replace(/–|—/g, '-')
    .replace(/₁/g, '1')
    .replace(/₂/g, '2')
    .replace(/₄/g, '^4')
    .replace(/×/g, 'x')
    .replace(/·/g, '*')
    .replace(/Ø/g, 'D')
    .replace(/●|▲|✖|✓/g, '')
    .trim();
}

interface RasterizedSvg {
  dataUrl: string;
  aspect: number; // width / height
}

/** Serialize an inline light-paper SVG element into a crisp PNG data URL for embedding inside jsPDF */
async function svgElementToPng(svgEl: SVGSVGElement | null, scale = 3): Promise<RasterizedSvg | null> {
  if (!svgEl || typeof document === 'undefined') return null;

  try {
    const viewBox = (svgEl.getAttribute('viewBox') || '0 0 480 272')
      .trim()
      .split(/\s+/)
      .map(Number);
    const vbW = viewBox[2] > 0 ? viewBox[2] : 480;
    const vbH = viewBox[3] > 0 ? viewBox[3] : 272;

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(vbW));
    clone.setAttribute('height', String(vbH));

    // Inline CSS variable fonts so standalone SVG image rendering displays crisp monospace text
    let serialized = new XMLSerializer().serializeToString(clone);
    serialized = serialized.replace(/var\(--font-mono\)/g, "Consolas, 'Courier New', monospace");
    serialized = serialized.replace(/var\(--font-display\)/g, "Arial, Helvetica, sans-serif");

    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('SVG rasterization failed'));
        image.src = url;
      });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vbW * scale);
      canvas.height = Math.round(vbH * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return { dataUrl: canvas.toDataURL('image/png'), aspect: vbW / vbH };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const docAny = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return typeof docAny.lastAutoTable?.finalY === 'number' ? docAny.lastAutoTable.finalY : fallbackY;
}

/** Generate and download a real A4 academic PDF report directly in the browser (works offline & inside iframes) */
export async function exportCouplingPdf(
  state: AppState,
  res: AnalysisResult,
  savedRuns: SavedRun[],
  metrology?: MetrologyState
): Promise<string> {
  const { metadata, motor, geometry } = state;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = margin;

  // Attempt to rasterize the light-paper printMode schematics
  const csSvg = document.querySelector<SVGSVGElement>('[data-pdf-svg="cross-section"] svg');
  const evSvg = document.querySelector<SVGSVGElement>('[data-pdf-svg="end-view"] svg');
  const [csImg, evImg] = await Promise.all([
    svgElementToPng(csSvg, 3),
    svgElementToPng(evSvg, 3),
  ]);

  const drawSectionHeading = (title: string) => {
    if (y > pageH - 30) {
      doc.addPage();
      y = margin;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfText(title), margin, y);
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.35);
    doc.line(margin, y + 1.4, margin + contentW, y + 1.4);
    y += 5;
  };

  // --- Title Block ---
  const badgeW = 46;
  const titleW = contentW - badgeW - 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(pdfText(metadata.university).toUpperCase(), margin, y + 3.5, { maxWidth: titleW });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(pdfText(metadata.assignmentTitle), titleW);
  doc.text(titleLines, margin, y + 9.5);
  const afterTitleY = y + 9.5 + titleLines.length * 5.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(pdfText(metadata.course), margin, afterTitleY + 0.5);

  // Right status box
  const boxX = margin + contentW - badgeW;
  const boxH = 19;
  doc.setDrawColor(100, 116, 139);
  doc.setFillColor(248, 250, 252);
  doc.rect(boxX, y, badgeW, boxH, 'FD');
  doc.setFont('courier', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Group:  ${pdfText(metadata.groupNumber)}`, boxX + 2.5, y + 4.5);
  doc.text(`Sample: ${pdfText(metadata.sampleId)}`, boxX + 2.5, y + 8.5);
  doc.text(`Date:   ${pdfText(metadata.labDate)}`, boxX + 2.5, y + 12.5);
  doc.setFont('courier', 'bold');
  const verdictColor: [number, number, number] =
    res.overallStatus === 'SAFE' ? [4, 120, 87] : res.overallStatus === 'WARN' ? [180, 83, 9] : [185, 28, 28];
  doc.setTextColor(...verdictColor);
  doc.text(`Verdict: ${res.overallStatus} (SF ${res.minSF.toFixed(2)})`, boxX + 2.5, y + 16.5);

  y = Math.max(afterTitleY + 3.5, y + boxH + 2.5);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.7);
  doc.line(margin, y, margin + contentW, y);
  y += 4;

  // --- Metadata Strip ---
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  const notesLines = doc.splitTextToSize(`Notes: ${pdfText(metadata.notes)}`, contentW - 5);
  const metaH = 11 + notesLines.length * 3.6;
  doc.rect(margin, y, contentW, metaH, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(`Students: ${pdfText(metadata.students)}`, margin + 2.5, y + 4.5, { maxWidth: contentW * 0.62 });
  doc.text(`Instructor: ${pdfText(metadata.instructor)}`, margin + contentW * 0.66, y + 4.5, { maxWidth: contentW * 0.32 });
  doc.text(notesLines, margin + 2.5, y + 9.2);
  y += metaH + 4;

  // --- 8 Executive Summary KPI Cards ---
  const kpis = [
    { k: 'Output Power', v: `${res.powerOutKw.toFixed(2)} kW` },
    { k: 'Speed', v: `${res.speedRpm.toFixed(0)} rpm` },
    { k: 'Nom / Design Torque', v: `${res.torqueNomNm.toFixed(1)} / ${res.torqueDesignNm.toFixed(1)} N*m` },
    { k: 'Twist Angle', v: `${res.twistDeg.toFixed(3)} deg (${res.twistDegPerM.toFixed(2)}/m)` },
    { k: 'Criterion / Ks', v: `${motor.criterion === 'vonMises' ? 'von Mises' : 'Tresca'} | Ks=${motor.serviceFactor.toFixed(2)}` },
    { k: 'Governing Mode', v: pdfText(`${res.governingCheck.component} (${res.governingCheck.mode})`) },
    { k: 'Total Mass', v: `${res.totalMassKg.toFixed(2)} kg ($${res.totalCostUsd.toFixed(0)})` },
    { k: 'DIN 6885-1 Key', v: `${res.activeKey.b}x${res.activeKey.h}x${geometry.Lk} mm` },
  ];
  const cardGap = 2.5;
  const cardW = (contentW - cardGap * 3) / 4;
  const cardH = 12;
  kpis.forEach((item, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const cx = margin + col * (cardW + cardGap);
    const cy = y + row * (cardH + cardGap);
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(255, 255, 255);
    doc.rect(cx, cy, cardW, cardH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.k, cx + 2, cy + 4);
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(item.v, cx + 2, cy + 9, { maxWidth: cardW - 4 });
  });
  y += cardH * 2 + cardGap + 5;

  // --- Dual Light-Paper Vector Schematics ---
  if (csImg && evImg) {
    const gap = 3;
    const csW = contentW * 0.6;
    const evW = contentW - csW - gap;
    const csH = csW / csImg.aspect;
    const evH = evW / evImg.aspect;
    const imgH = Math.max(csH, evH);
    doc.addImage(csImg.dataUrl, 'PNG', margin, y, csW, csH);
    doc.addImage(evImg.dataUrl, 'PNG', margin + csW + gap, y, evW, evH);
    y += imgH + 6;
  }

  // --- 1. Stress & Safety Factor Analysis ---
  drawSectionHeading('1. Stress & Safety Factor Analysis');
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { font: 'courier', fontSize: 7.2, cellPadding: 1.6, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.2 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    head: [['Component / Mode', 'Formula', 'Stress (MPa)', 'SF Tresca', 'SF vM', 'Status']],
    body: res.stresses.map((s) => [
      pdfText(`${s.component} - ${s.mode}`),
      pdfText(s.formulaLabel),
      s.stressMpa.toFixed(2),
      s.sfTresca.toFixed(2),
      s.sfVonMises.toFixed(2),
      s.status,
    ]),
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 5) {
        const val = String(hookData.cell.raw);
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.textColor = val === 'SAFE' ? [4, 120, 87] : val === 'WARN' ? [180, 83, 9] : [185, 28, 28];
      }
    },
  });
  y = getLastTableY(doc, y) + 6;

  // --- Page Break for Reverse Sizing & Calculations ---
  doc.addPage();
  y = margin;

  // --- 2. Reverse-Sizing Comparison ---
  drawSectionHeading('2. Reverse-Sizing Comparison (Measured vs. Recommended)');
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { font: 'courier', fontSize: 7.3, cellPadding: 1.5, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.2 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    head: [['Parameter', 'Measured', 'Recommended', 'Delta %', 'Verdict']],
    body: res.reverseRows.map((r) => [
      pdfText(`${r.param} (${r.symbol})`),
      `${r.measured} ${r.unit}`,
      `${r.recommended} ${r.unit}`,
      `${r.deltaPct >= 0 ? '+' : ''}${r.deltaPct.toFixed(1)}%`,
      r.verdict,
    ]),
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 4) {
        const val = String(hookData.cell.raw);
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.textColor =
          val === 'OK' ? [4, 120, 87] : val === 'OVERSIZED' ? [180, 83, 9] : [185, 28, 28];
      }
    },
  });
  y = getLastTableY(doc, y) + 6;

  // --- 3. Geometry & Clearance Validation Checks ---
  drawSectionHeading('3. Geometry & Clearance Validation Checks');
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { font: 'courier', fontSize: 7.2, cellPadding: 1.5, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.2 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right' } },
    head: [['Check', 'Measured', 'Requirement', 'Status']],
    body: res.geometryChecks.map((g) => [
      pdfText(g.name),
      pdfText(g.measuredLabel),
      pdfText(g.requirementLabel),
      g.status,
    ]),
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 3) {
        const val = String(hookData.cell.raw);
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.textColor = val === 'SAFE' ? [4, 120, 87] : val === 'WARN' ? [180, 83, 9] : [185, 28, 28];
      }
    },
  });
  y = getLastTableY(doc, y) + 6;

  // --- 4. Worked Equations ---
  drawSectionHeading('4. Worked Equations (Substituted Values)');
  for (const eq of res.equations) {
    const symLines = doc.splitTextToSize(pdfText(eq.symbolic), contentW - 5);
    const subLines = doc.splitTextToSize(pdfText(eq.substituted), contentW - 5);
    const boxHeight = 9.5 + (symLines.length + subLines.length) * 3.3;
    if (y + boxHeight > pageH - 16) {
      doc.addPage();
      y = margin;
    }
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(252, 252, 253);
    doc.setLineWidth(0.2);
    doc.rect(margin, y, contentW, boxHeight, 'FD');

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfText(`${eq.section} - ${eq.title}`), margin + 2.5, y + 3.8);

    doc.setFont('courier', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(71, 85, 105);
    doc.text(symLines, margin + 2.5, y + 7.2);

    const subY = y + 7.2 + symLines.length * 3.3;
    doc.setTextColor(30, 41, 59);
    doc.text(subLines, margin + 2.5, subY);

    doc.setFont('courier', 'bold');
    doc.setTextColor(4, 120, 87);
    doc.text(`=> ${pdfText(eq.result)}`, margin + 2.5, subY + subLines.length * 3.3 + 0.4);
    y += boxHeight + 2;
  }
  y += 4;

  // --- 5. Bill of Materials & Mass Estimate ---
  drawSectionHeading('5. Bill of Materials & Mass Estimate');
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { font: 'courier', fontSize: 7.2, cellPadding: 1.5, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.2 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    head: [['Item', 'Specification', 'Qty', 'Total Mass', 'Est. Cost']],
    body: [
      ...res.bom.map((b) => [
        pdfText(b.item),
        pdfText(b.spec),
        String(b.qty),
        `${b.totalMassKg.toFixed(3)} kg`,
        `$${b.estCostUsd.toFixed(2)}`,
      ]),
    ],
    foot: [['Total Assembly Estimate', '', '', `${res.totalMassKg.toFixed(3)} kg`, `$${res.totalCostUsd.toFixed(2)}`]],
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
  });
  y = getLastTableY(doc, y) + 6;

  // --- 6. Saved Lab Run Comparison ---
  if (savedRuns.length > 0) {
    drawSectionHeading('6. Saved Lab Run Comparison');
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'grid',
      styles: { font: 'courier', fontSize: 7.0, cellPadding: 1.5, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      head: [['Run Label', 'Td (N*m)', 'Geometry', 'Min SF', 'Mass (kg)', 'Verdict']],
      body: savedRuns.map((r) => [
        pdfText(r.label),
        r.summary.torqueDesignNm.toFixed(1),
        `d=${r.geometry.d}, dh=${r.geometry.dh}, ${r.geometry.n}xM${r.geometry.db}`,
        r.summary.minSF.toFixed(2),
        r.summary.totalMassKg.toFixed(2),
        r.summary.status,
      ]),
    });
    y = getLastTableY(doc, y) + 6;
  }

  // --- 7. Reverse-Engineering Metrology, ISO Fits & Material Verification ---
  if (metrology) {
    drawSectionHeading('7. Metrology Log, ISO 286-1 Fits & Physical Verification');

    const trialRows = METROLOGY_DIMS.map((meta) => {
      const entry = metrology.trials[meta.key];
      const st = computeTrialStats(entry);
      return [
        `${meta.symbol} (${pdfText(meta.label)})`,
        entry.instrument,
        entry.t1 || '-',
        entry.t2 || '-',
        entry.t3 || '-',
        st.mean !== null ? st.mean.toFixed(meta.isIntegerIso ? 1 : 2) : '-',
        st.uncertainty !== null ? `+/-${st.uncertainty.toFixed(3)}` : '-',
        st.status === 'EMPTY' ? '-' : st.status,
      ];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'grid',
      styles: { font: 'courier', fontSize: 6.7, cellPadding: 1.3, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
      head: [['Dimension', 'Instr.', '0 deg', '120 deg', '240 deg', 'Mean (mm)', 'Uncert.', 'Check']],
      body: trialRows,
    });
    y = getLastTableY(doc, y) + 4;

    const fit = computeIsoShaftHubFit(geometry.d, metrology.shaftHubFitId);
    const slip = computeBoltClampingAndSlip(
      geometry,
      state.materials,
      res.torqueDesignNm,
      0.2,
      metrology.frictionMu
    );
    const halfCadKg = res.bom[0]?.unitMassKg ?? 0;
    const measuredKg = metrology.measuredHalfMassKg.trim() ? Number(metrology.measuredHalfMassKg) : null;
    const massCheck = evaluateHalfMassMatch(
      measuredKg !== null && Number.isFinite(measuredKg) ? measuredKg : null,
      halfCadKg,
      state.materials.hubId,
      metrology.magnetResponse
    );

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'grid',
      styles: { font: 'courier', fontSize: 7.0, cellPadding: 1.4, textColor: [15, 23, 42], lineColor: [203, 213, 225], lineWidth: 0.2 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      head: [['Verification Item', 'Specification / Measured', 'Computed Result / Verdict']],
      body: [
        [
          'ISO 286-1 Shaft-Hub Fit',
          pdfText(`${fit.fitId} (${fit.bandLabel}) | Key ${metrology.keyFitId} | Ra ${metrology.surfaceRaUm} um`),
          pdfText(`${fit.classification} Fit (${fit.minClearanceUm >= 0 ? '+' : ''}${fit.minClearanceUm} to ${fit.maxClearanceUm >= 0 ? '+' : ''}${fit.maxClearanceUm} um)`),
        ],
        [
          'Coupling Half Mass Check',
          pdfText(`Weighed: ${measuredKg !== null ? `${measuredKg.toFixed(3)} kg` : 'N/A'} | CAD: ${halfCadKg.toFixed(3)} kg | Magnet: ${metrology.magnetResponse}`),
          pdfText(
            massCheck.status === 'EMPTY'
              ? 'Not recorded'
              : `${massCheck.status} (delta ${massCheck.deltaPct! >= 0 ? '+' : ''}${massCheck.deltaPct!.toFixed(1)}%)`
          ),
        ],
        [
          'Bolt Preload & Friction Slip',
          pdfText(`${slip.nBolts}xM${slip.boltDiaMm} Cl ${slip.boltClassId} | K=0.20, mu=${metrology.frictionMu.toFixed(2)} | Tf=${slip.targetTorqueNm.toFixed(1)} N*m`),
          pdfText(`T_fric=${slip.frictionTorqueNm.toFixed(0)} N*m vs Td=${res.torqueDesignNm.toFixed(0)} N*m | SF=${slip.slipSF.toFixed(2)}x (${slip.status})`),
        ],
        ...(metrology.visualNotes.trim()
          ? [['Inspection / Spark Notes', pdfText(metrology.visualNotes), 'Recorded']]
          : []),
      ],
    });
    y = getLastTableY(doc, y) + 4;
  }

  // --- Consistent Page Footers ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('courier', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Rigid Flanged Coupling Analyzer | Sample ${pdfText(metadata.sampleId)} | ${pdfText(metadata.groupNumber)}`,
      margin,
      pageH - 6
    );
    doc.text(`Page ${p} of ${totalPages}`, margin + contentW, pageH - 6, { align: 'right' });
  }

  const slug = (metadata.sampleId || 'coupling').replace(/[^a-z0-9-_]/gi, '_');
  const filename = `${slug}_coupling_report.pdf`;
  doc.save(filename);
  return filename;
}
