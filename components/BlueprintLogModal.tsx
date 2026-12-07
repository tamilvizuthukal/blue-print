import React, { useMemo, useRef, useState } from 'react';
import { X, Download, FileText, RefreshCw } from 'lucide-react';
import {
  Blueprint,
  BlueprintItem,
  Curriculum,
  Discourse,
  KnowledgeLevel,
  PaperType,
} from '../types';
import { getDB } from '../services/db';

export interface BlueprintLogEntry {
  key: string;
  qNo: string;
  marks: number;
  questionCount: number;
  isOptionB?: boolean;
  unitLabel: string;
  subUnitLabel: string;
  discourseName: string;
  knowledgeLevel: string;
  cognitiveProcess: string;
  itemFormat: string;
}

interface BlueprintLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  blueprint: Blueprint;
  curriculum: Curriculum;
  paperType?: PaperType;
  discourses: Discourse[];
  sortedItems: BlueprintItem[];
  questionNumbersMap: Map<string, string>;
}

function formatKnowledgeLevel(kl?: string): string {
  if (!kl) return '—';
  return kl;
}

function normalizeCognitiveProcess(cp?: string): string {
  if (!cp) return '—';
  const subMap: Record<string, string> = {
    '₀': '0',
    '₁': '1',
    '₂': '2',
    '₃': '3',
    '₄': '4',
    '₅': '5',
    '₆': '6',
    '₇': '7',
    '₈': '8',
    '₉': '9',
  };
  return cp.replace(/[₀-₉]/g, ch => subMap[ch] || ch);
}

function sanitizeFilePart(value: string): string {
  return String(value || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_');
}

export const BlueprintLogModal: React.FC<BlueprintLogModalProps> = ({
  isOpen,
  onClose,
  blueprint,
  curriculum,
  discourses,
  sortedItems,
  questionNumbersMap,
}) => {
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const pdfContainerRef = useRef<HTMLDivElement | null>(null);

  const ownerName = useMemo(() => {
    try {
      const db = getDB() as any;
      if (blueprint.ownerId && Array.isArray(db?.users)) {
        const found = db.users.find((u: any) => u.id === blueprint.ownerId);
        if (found?.name) return String(found.name);
      }
      if (typeof window !== 'undefined') {
        const raw = window.localStorage.getItem('currentUser') || window.localStorage.getItem('user');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.name) return String(parsed.name);
        }
      }
    } catch {
      // Ignore lookup errors
    }
    return '—';
  }, [blueprint.ownerId]);

  const unitMap = useMemo(() => {
    const map = new Map<string, { unitNumber: number; name: string; subUnits: Map<string, string> }>();
    for (const u of curriculum?.units || []) {
      const subMap = new Map<string, string>();
      for (const su of u.subUnits || []) {
        subMap.set(su.id, su.name);
      }
      map.set(u.id, { unitNumber: u.unitNumber, name: u.name, subUnits: subMap });
    }
    return map;
  }, [curriculum]);

  const discourseMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of discourses || []) {
      map.set(d.id, d.name);
    }
    return map;
  }, [discourses]);

  const logEntries = useMemo<BlueprintLogEntry[]>(() => {
    const entries: BlueprintLogEntry[] = [];
    const resolveUnitAndSub = (unitId?: string, subUnitId?: string) => {
      const u = unitId ? unitMap.get(unitId) : undefined;
      const unitLabel = u ? `அலகு ${u.unitNumber}: ${u.name}` : (unitId || '—');
      const subUnitLabel = (u && subUnitId ? u.subUnits.get(subUnitId) : undefined) || subUnitId || '—';
      return { unitLabel, subUnitLabel };
    };

    for (const item of sortedItems) {
      const baseQNo = questionNumbersMap.get(item.id) || item.qNo || '—';
      const marks = Number(item.marksPerQuestion) || 0;
      const count = Number(item.questionCount) || 1;
      const mainLoc = resolveUnitAndSub(item.unitId, item.subUnitId);

      entries.push({
        key: `${item.id}-A`,
        qNo: item.hasInternalChoice ? `${baseQNo} (அ)` : baseQNo,
        marks,
        questionCount: count,
        isOptionB: false,
        unitLabel: mainLoc.unitLabel,
        subUnitLabel: mainLoc.subUnitLabel,
        discourseName: (item.discourseId && discourseMap.get(item.discourseId)) || '—',
        knowledgeLevel: formatKnowledgeLevel(item.knowledgeLevel),
        cognitiveProcess: normalizeCognitiveProcess(item.cognitiveProcess),
        itemFormat: item.itemFormat || '—',
      });

      if (item.hasInternalChoice) {
        const bUnitId = item.unitIdB || item.unitId;
        const bSubUnitId = item.subUnitIdB || item.subUnitId;
        const bLoc = resolveUnitAndSub(bUnitId, bSubUnitId);
        entries.push({
          key: `${item.id}-B`,
          qNo: `${baseQNo} (ஆ)`,
          marks: Number(item.marksPerQuestionB) || marks,
          questionCount: count,
          isOptionB: true,
          unitLabel: bLoc.unitLabel,
          subUnitLabel: bLoc.subUnitLabel,
          discourseName: (item.discourseIdB && discourseMap.get(item.discourseIdB)) || '—',
          knowledgeLevel: formatKnowledgeLevel(item.knowledgeLevelB || item.knowledgeLevel),
          cognitiveProcess: normalizeCognitiveProcess(item.cognitiveProcessB || item.cognitiveProcess),
          itemFormat: item.itemFormatB || item.itemFormat || '—',
        });
      }
    }
    return entries;
  }, [sortedItems, questionNumbersMap, unitMap, discourseMap]);

  const klSummary = useMemo(() => {
    const totals: Record<KnowledgeLevel, { count: number; marks: number }> = {
      [KnowledgeLevel.BASIC]: { count: 0, marks: 0 },
      [KnowledgeLevel.AVERAGE]: { count: 0, marks: 0 },
      [KnowledgeLevel.PROFOUND]: { count: 0, marks: 0 },
    };
    for (const item of sortedItems) {
      const kl = item.knowledgeLevel;
      if (kl && totals[kl]) {
        totals[kl].count += Number(item.questionCount) || 1;
        totals[kl].marks += Number(item.totalMarks) || (Number(item.marksPerQuestion) || 0) * (Number(item.questionCount) || 1);
      }
    }
    return totals;
  }, [sortedItems]);

  if (!isOpen) return null;

  const baseFileName = sanitizeFilePart(
    `Blueprint_Log_${blueprint.classLevel}_${blueprint.subject}_${blueprint.setId || 'SetA'}`
  );

  const handleDownloadText = () => {
    const lines: string[] = [];
    lines.push('============================================================');
    lines.push('              BLUEPRINT LOG (வினாத்தாள் திட்டப் பதிவு)');
    lines.push('============================================================');
    lines.push(`பெயர் (Name)         : ${ownerName}`);
    lines.push(`வகுப்பு (Class)      : ${blueprint.classLevel}`);
    lines.push(`சப்ஜக்ட் (Subject)   : ${blueprint.subject}`);
    lines.push(`டைப் (Type)          : ${blueprint.questionPaperTypeName}`);
    lines.push(`தேர்வு (Exam Term)   : ${blueprint.examTerm}`);
    lines.push(`தொகுப்பு (Set)        : ${blueprint.setId || 'Set A'}`);
    lines.push(`மொத்த மதிப்பெண்கள்   : ${blueprint.totalMarks} M`);
    lines.push('------------------------------------------------------------');
    lines.push('Knowledge Level Summary:');
    lines.push(`  • Basic    : ${klSummary[KnowledgeLevel.BASIC].count} Qns (${klSummary[KnowledgeLevel.BASIC].marks} M)`);
    lines.push(`  • Average  : ${klSummary[KnowledgeLevel.AVERAGE].count} Qns (${klSummary[KnowledgeLevel.AVERAGE].marks} M)`);
    lines.push(`  • Profound : ${klSummary[KnowledgeLevel.PROFOUND].count} Qns (${klSummary[KnowledgeLevel.PROFOUND].marks} M)`);
    lines.push('============================================================');
    lines.push('');

    logEntries.forEach((entry, index) => {
      lines.push(`${index + 1}. ${entry.qNo} (${entry.marks} M${entry.questionCount > 1 ? ` × ${entry.questionCount}` : ''})`);
      lines.push(`   Unit      : ${entry.unitLabel}`);
      lines.push(`   Sub Unit  : ${entry.subUnitLabel}`);
      lines.push(`   Discourse : ${entry.discourseName}`);
      lines.push(`   Level     : ${entry.knowledgeLevel}`);
      lines.push(`   Cognitive : ${entry.cognitiveProcess}`);
      lines.push(`   Format    : ${entry.itemFormat}`);
      lines.push('------------------------------------------------------------');
    });

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseFileName}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadA5Pdf = async () => {
    if (!pdfContainerRef.current || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 60));
      // @ts-ignore
      const html2canvasModule: any = await import('html2canvas-pro');
      const html2canvas = html2canvasModule?.default || html2canvasModule;
      // @ts-ignore
      const jspdfModule: any = await import('jspdf');
      const JsPDFCtor = jspdfModule?.jsPDF || jspdfModule?.default?.jsPDF || jspdfModule?.default;
      if (!html2canvas || !JsPDFCtor) {
        throw new Error('PDF libraries failed to load');
      }

      const container = pdfContainerRef.current.querySelector('[data-a5-continuous-log]') as HTMLElement | null;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();
      const rowBottomsDom = Array.from(container.querySelectorAll('tbody tr')).map(tr => {
        const r = tr.getBoundingClientRect();
        return r.bottom - containerRect.top;
      });

      const canvas = await html2canvas(container, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
        scrollX: 0,
        scrollY: 0,
      });

      const pdf = new JsPDFCtor({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a5',
        compress: true,
      });

      const pageWmm = 148;
      const pageHmm = 210;
      const marginYmm = 7;
      const printableHmm = pageHmm - marginYmm * 2;
      const domW = container.offsetWidth || 1;
      const domH = container.scrollHeight || container.offsetHeight || 1;
      const scaleFactor = canvas.width / domW;
      const printableHdom = (domW * printableHmm) / pageWmm;

      let cursorDomY = 0;
      let pageIndex = 0;
      while (cursorDomY < domH - 1) {
        const limitDomY = cursorDomY + printableHdom;
        let cutDomY = limitDomY;

        if (limitDomY >= domH) {
          cutDomY = domH;
        } else {
          // Snap slice boundary to the bottom of the last row that fits completely on this page
          const fittingBottoms = rowBottomsDom.filter(b => b > cursorDomY + 4 && b <= limitDomY);
          if (fittingBottoms.length > 0) {
            cutDomY = fittingBottoms[fittingBottoms.length - 1];
          }
        }

        const srcY = Math.max(0, Math.round(cursorDomY * scaleFactor));
        const srcEndY = Math.min(canvas.height, Math.round(cutDomY * scaleFactor));
        const sliceHpx = Math.max(1, srcEndY - srcY);

        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = sliceHpx;
        const ctx = sliceCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          ctx.drawImage(canvas, 0, srcY, canvas.width, sliceHpx, 0, 0, canvas.width, sliceHpx);
        }

        if (pageIndex > 0) pdf.addPage('a5', 'portrait');
        const sliceHmm = (sliceHpx * pageWmm) / canvas.width;
        pdf.addImage(sliceCanvas.toDataURL('image/png'), 'PNG', 0, marginYmm, pageWmm, sliceHmm, undefined, 'FAST');

        cursorDomY = cutDomY;
        pageIndex += 1;
        if (pageIndex > 50) break;
      }

      pdf.save(`${baseFileName}_A5.pdf`);
    } catch (err) {
      console.error('Failed to generate A5 Portrait PDF:', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-4xl max-h-[90vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
              <FileText size={16} className="text-indigo-600 shrink-0" />
              <span>Blueprint Log — வினாத்தாள் திட்டப் பதிவு</span>
            </h3>
            <p className="text-[11px] font-semibold text-slate-600 truncate mt-0.5">
              பெயர்: <strong className="text-slate-800">{ownerName}</strong> · வகுப்பு: <strong className="text-slate-800">{blueprint.classLevel}</strong> · சப்ஜக்ட்: <strong className="text-slate-800">{blueprint.subject}</strong> · டைப்: <strong className="text-slate-800">{blueprint.questionPaperTypeName}</strong> ({blueprint.setId || 'Set A'} · {blueprint.totalMarks}M)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadText}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              <Download size={13} />
              <span>Download (.txt)</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadA5Pdf}
              disabled={isGeneratingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs disabled:opacity-60"
            >
              {isGeneratingPdf ? <RefreshCw size={13} className="animate-spin" /> : <FileText size={13} />}
              <span>{isGeneratingPdf ? 'Generating...' : 'PDF'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="px-3 sm:px-5 py-1.5 bg-indigo-50/50 border-b border-slate-200/80 flex items-center gap-1.5 text-[10px] font-bold overflow-x-auto whitespace-nowrap">
          <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-800 border border-green-200 shrink-0">
            Basic: {klSummary[KnowledgeLevel.BASIC].count}Q·{klSummary[KnowledgeLevel.BASIC].marks}M
          </span>
          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
            Average: {klSummary[KnowledgeLevel.AVERAGE].count}Q·{klSummary[KnowledgeLevel.AVERAGE].marks}M
          </span>
          <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-200 shrink-0">
            Profound: {klSummary[KnowledgeLevel.PROFOUND].count}Q·{klSummary[KnowledgeLevel.PROFOUND].marks}M
          </span>
          <span className="ml-auto text-slate-600 shrink-0 pl-2">
            Total: {logEntries.length}
          </span>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50/40">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <th className="py-2.5 px-3 font-extrabold">Q.No</th>
                  <th className="py-2.5 px-3 font-extrabold">Unit</th>
                  <th className="py-2.5 px-3 font-extrabold">Sub Unit</th>
                  <th className="py-2.5 px-3 font-extrabold">Discourse</th>
                  <th className="py-2.5 px-3 font-extrabold">Level</th>
                  <th className="py-2.5 px-3 font-extrabold">Cognitive (CP)</th>
                  <th className="py-2.5 px-3 font-extrabold">Format</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logEntries.map((entry) => (
                  <tr key={entry.key} className={entry.isOptionB ? 'bg-amber-50/40' : 'hover:bg-slate-50/80'}>
                    <td className="py-2 px-3 font-extrabold text-indigo-700 whitespace-nowrap">
                      {entry.qNo}
                      <span className="ml-1.5 text-[10px] font-bold text-slate-500">({entry.marks}M)</span>
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-800">{entry.unitLabel}</td>
                    <td className="py-2 px-3 text-slate-700">{entry.subUnitLabel}</td>
                    <td className="py-2 px-3 font-semibold text-slate-800">{entry.discourseName}</td>
                    <td className="py-2 px-3 font-semibold text-slate-700 whitespace-nowrap">{entry.knowledgeLevel}</td>
                    <td className="py-2 px-3 text-slate-700">{entry.cognitiveProcess}</td>
                    <td className="py-2 px-3 font-bold text-slate-800 whitespace-nowrap">{entry.itemFormat}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Hidden Off-screen Continuous A5 Portrait Table for PDF Export (148mm width) */}
      <div
        ref={pdfContainerRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-99999px',
          top: 0,
          pointerEvents: 'none',
          zIndex: -1,
        }}
      >
        <div
          data-a5-continuous-log="true"
          style={{
            width: '148mm',
            padding: '0 7mm',
            backgroundColor: '#ffffff',
            color: '#0f172a',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ marginBottom: '3.5mm', borderBottom: '1.5px solid #334155', paddingBottom: '2.5mm' }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#1e293b' }}>
              BLUEPRINT LOG — வினாத்தாள் திட்டப் பதிவு
            </div>
            <div style={{ fontSize: '8.5px', fontWeight: 600, color: '#334155', marginTop: '1.2mm', lineHeight: 1.4 }}>
              <div><strong>பெயர் (Name):</strong> {ownerName} &nbsp;|&nbsp; <strong>வகுப்பு (Class):</strong> {blueprint.classLevel}</div>
              <div><strong>சப்ஜக்ட் (Subject):</strong> {blueprint.subject} &nbsp;|&nbsp; <strong>டைப் (Type):</strong> {blueprint.questionPaperTypeName}</div>
              <div><strong>தேர்வு:</strong> {blueprint.examTerm} &nbsp;|&nbsp; <strong>Set:</strong> {blueprint.setId || 'Set A'} &nbsp;|&nbsp; <strong>மதிப்பெண்:</strong> {blueprint.totalMarks}M</div>
            </div>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '2mm', fontSize: '8px', fontWeight: 700 }}>
              <span style={{ background: '#dcfce7', color: '#166534', padding: '1.5px 5px', borderRadius: '4px' }}>
                Basic: {klSummary[KnowledgeLevel.BASIC].count}Q ({klSummary[KnowledgeLevel.BASIC].marks}M)
              </span>
              <span style={{ background: '#fef3c7', color: '#92400e', padding: '1.5px 5px', borderRadius: '4px' }}>
                Average: {klSummary[KnowledgeLevel.AVERAGE].count}Q ({klSummary[KnowledgeLevel.AVERAGE].marks}M)
              </span>
              <span style={{ background: '#fee2e2', color: '#991b1b', padding: '1.5px 5px', borderRadius: '4px' }}>
                Profound: {klSummary[KnowledgeLevel.PROFOUND].count}Q ({klSummary[KnowledgeLevel.PROFOUND].marks}M)
              </span>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8px', lineHeight: 1.3 }}>
            <thead>
              <tr style={{ backgroundColor: '#f1f5f9', color: '#1e293b' }}>
                <th style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', textAlign: 'left', fontWeight: 800 }}>Q.No</th>
                <th style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', textAlign: 'left', fontWeight: 800 }}>Unit / Sub Unit</th>
                <th style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', textAlign: 'left', fontWeight: 800 }}>Discourse</th>
                <th style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', textAlign: 'left', fontWeight: 800 }}>Level &amp; CP</th>
                <th style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', textAlign: 'left', fontWeight: 800 }}>Format</th>
              </tr>
            </thead>
            <tbody>
              {logEntries.map((entry) => (
                <tr key={entry.key} style={{ backgroundColor: entry.isOptionB ? '#fffbeb' : '#ffffff' }}>
                  <td style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', fontWeight: 800, color: '#3730a3', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                    {entry.qNo}
                    <div style={{ fontSize: '7px', color: '#64748b', fontWeight: 600 }}>{entry.marks}M</div>
                  </td>
                  <td style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', verticalAlign: 'top' }}>
                    <div style={{ fontWeight: 700, color: '#0f172a' }}>{entry.unitLabel}</div>
                    <div style={{ color: '#475569', fontSize: '7.5px' }}>{entry.subUnitLabel}</div>
                  </td>
                  <td style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', fontWeight: 600, verticalAlign: 'top' }}>
                    {entry.discourseName}
                  </td>
                  <td style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', verticalAlign: 'top' }}>
                    <div style={{ fontWeight: 700 }}>{entry.knowledgeLevel}</div>
                    <div style={{ color: '#475569', fontSize: '7px' }}>{entry.cognitiveProcess}</div>
                  </td>
                  <td style={{ border: '0.5px solid #cbd5e1', padding: '2.5px 3px', fontWeight: 700, verticalAlign: 'top' }}>
                    {entry.itemFormat}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
