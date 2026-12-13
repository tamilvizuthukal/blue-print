import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, X, ZoomIn, ZoomOut } from 'lucide-react';
import { BlueprintItem } from '../types';
import {
  buildQuestionFragments,
  renderQuestionBlock,
  renderStructuredQuestion,
} from '../questionPaper/questionRenderer';
import { buildQuestionPaperCss, FONT_CSS_HINT } from '../questionPaper/questionPaperStyles';
import { DEFAULT_QUESTION_PAPER_LAYOUT, resolvePageGeometry } from '../questionPaper/layoutTypes';
import { SequenceItem } from '../questionPaper/questionSequence';

interface QuestionPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: BlueprintItem | null;
  questionNumber?: string | number;
}

const A4_WIDTH_PX = 794; // 210mm at 96dpi

const HIGHLIGHT_CLASSES = [
  'tamil-grammar-highlight',
  'tamil-spelling-highlight',
  'tamil-usage-highlight',
  'tamil-alert-highlight',
];

function stripHighlightSpans(html: string): string {
  if (!html || typeof html !== 'string') return html;
  if (typeof document !== 'undefined') {
    const container = document.createElement('div');
    container.innerHTML = html;
    const selector = HIGHLIGHT_CLASSES.map(c => `span.${c}`).join(', ');
    container.querySelectorAll(selector).forEach(span => {
      const parent = span.parentNode;
      if (!parent) return;
      while (span.firstChild) parent.insertBefore(span.firstChild, span);
      parent.removeChild(span);
    });
    return container.innerHTML;
  }
  return html.replace(/<span\b[^>]*class="[^"]*(?:tamil-grammar-highlight|tamil-spelling-highlight|tamil-usage-highlight|tamil-alert-highlight)[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '$1');
}

function sanitizeItemHighlights(value: any): any {
  if (typeof value === 'string') return stripHighlightSpans(value);
  if (Array.isArray(value)) return value.map(sanitizeItemHighlights);
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeItemHighlights(v);
    }
    return out;
  }
  return value;
}

export const QuestionPreviewModal: React.FC<QuestionPreviewModalProps> = ({
  isOpen,
  onClose,
  item,
  questionNumber,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [autoScale, setAutoScale] = useState(1);
  const [zoomPercent, setZoomPercent] = useState(100);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const updateScale = () => {
      const el = containerRef.current;
      if (!el) return;
      const available = Math.max(280, el.clientWidth - 32);
      setAutoScale(Math.min(1, available / A4_WIDTH_PX));
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, [isOpen]);

  const previewHtml = useMemo(() => {
    if (!item) return '';
    const cleanItem: BlueprintItem = {
      ...item,
      questionText: item.questionText ? stripHighlightSpans(item.questionText) : item.questionText,
      questionTextB: item.questionTextB ? stripHighlightSpans(item.questionTextB) : item.questionTextB,
      questionPrompt: item.questionPrompt ? stripHighlightSpans(item.questionPrompt) : item.questionPrompt,
      questionPromptB: item.questionPromptB ? stripHighlightSpans(item.questionPromptB) : item.questionPromptB,
      questionContent: item.questionContent ? sanitizeItemHighlights(item.questionContent) : item.questionContent,
      questionContentB: item.questionContentB ? sanitizeItemHighlights(item.questionContentB) : item.questionContentB,
    };
    const rawNum = questionNumber ?? cleanItem.qNo ?? '1';
    const numericMatch = String(rawNum).match(/\d+/);
    const displayNumber = numericMatch ? Number(numericMatch[0]) : 1;

    const seqItem: SequenceItem = {
      itemId: cleanItem.id,
      item: cleanItem,
      displayNumber,
      endNumber: displayNumber,
      sectionId: cleanItem.sectionId || '',
      sectionIndex: 0,
      questionCount: cleanItem.questionCount || 1,
      hasInternalChoice: !!cleanItem.hasInternalChoice,
      storedQNo: String(rawNum),
      storedQNoValue: displayNumber,
      orderIndex: 0,
    };

    const options = {
      fontSizePt: 14,
      englishFontSizePt: 12,
      lineHeight: 1.6,
      columnWidthMm: 175,
      bodyWidthMm: 175,
      optionsPerLine: cleanItem.questionContent?.multipleChoice?.optionsPerLine,
      optionsPerLineA: cleanItem.questionContent?.multipleChoice?.optionsPerLine,
      optionsPerLineB: cleanItem.questionContentB?.multipleChoice?.optionsPerLine,
      matchLayout: 'rows' as const,
    };

    let fragments = buildQuestionFragments(seqItem, options);

    // Ensure structured internal choice (A/B) also shows the standard choice prompt + அ)/ஆ) hanging indent
    const structuredA = renderStructuredQuestion(cleanItem.questionContent, options.optionsPerLineA, { matchLayout: 'rows' });
    if (cleanItem.hasInternalChoice && structuredA && !fragments.some(f => f.key === 'choice-prompt')) {
      const structuredB = renderStructuredQuestion(cleanItem.questionContentB, options.optionsPerLineB, { matchLayout: 'rows' });
      const bHtml = structuredB || (cleanItem.questionTextB || '').trim() || 'வினா';
      fragments = [
        {
          key: 'choice-prompt',
          html: '<div class="qp-q__stem qp-q__choice-prompt">ஏதேனும் ஒன்றிற்கு மட்டும் விடையளிக்கவும்.</div>',
          text: 'ஏதேனும் ஒன்றிற்கு மட்டும் விடையளிக்கவும்.',
          splittable: false,
        },
        {
          key: 'choice-a',
          html: `<div class="qp-q__choice"><span class="qp-option-label english-font">அ)</span><span class="qp-q__choice-text">${structuredA}</span></div>`,
          text: (cleanItem.questionText || '').replace(/<[^>]+>/g, ' '),
          splittable: true,
        },
        {
          key: 'choice-or',
          html: '<div class="qp-q__choice-or">(அல்லது)</div>',
          text: '(அல்லது)',
          splittable: false,
        },
        {
          key: 'choice-b',
          html: `<div class="qp-q__choice"><span class="qp-option-label english-font">ஆ)</span><span class="qp-q__choice-text">${bHtml}</span></div>`,
          text: (cleanItem.questionTextB || '').replace(/<[^>]+>/g, ' '),
          splittable: true,
        },
      ];
    }

    return renderQuestionBlock(seqItem, fragments, false, 1.6);
  }, [item, questionNumber]);

  const scopedCss = useMemo(() => {
    const geometry = resolvePageGeometry(DEFAULT_QUESTION_PAPER_LAYOUT);
    return buildQuestionPaperCss(DEFAULT_QUESTION_PAPER_LAYOUT, geometry, { screenPreview: false });
  }, []);

  if (!isOpen || !item) return null;

  const effectiveScale = autoScale * (zoomPercent / 100);
  const qLabel = questionNumber ?? item.qNo ?? 'Q';

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`வினா ${qLabel} பிரிவியூ`}
        data-testid="qp-preview-modal"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
              <Eye size={16} />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-slate-900">
                வினா {qLabel} — A4 பிரிவியூ
              </h3>
              <p className="text-[11px] text-slate-500">
                {item.marksPerQuestion} Mark · {item.itemFormat || 'வினா வடிவம்'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoomPercent(z => Math.max(50, z - 10))}
                className="p-0.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ZoomOut size={14} />
              </button>
              <input
                type="range"
                min={50}
                max={125}
                step={5}
                value={zoomPercent}
                onChange={e => setZoomPercent(Number(e.target.value))}
                aria-label="Preview zoom"
                className="w-20 accent-indigo-600"
              />
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoomPercent(z => Math.min(125, z + 10))}
                className="p-0.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <ZoomIn size={14} />
              </button>
              <span className="w-9 text-right text-[11px] font-bold text-slate-700">
                {zoomPercent}%
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="மூடு"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          ref={containerRef}
          className="flex-1 overflow-auto bg-slate-200/80 p-3 sm:p-5"
        >
          <style>{FONT_CSS_HINT}</style>
          <style>{scopedCss}</style>
          <style>{`
            .qp-preview-a4-shell {
              width: ${A4_WIDTH_PX}px;
              min-height: 240px;
              background: #ffffff;
              color: #000000;
              padding: 15mm;
              box-sizing: border-box;
              box-shadow: 0 8px 28px rgba(15, 23, 42, 0.16);
              border: 1px solid #cbd5e1;
              transform-origin: top left;
              resize: horizontal;
              overflow: auto;
            }
            .qp-preview-a4-shell .tamil-grammar-highlight,
            .qp-preview-a4-shell .tamil-spelling-highlight,
            .qp-preview-a4-shell .tamil-usage-highlight,
            .qp-preview-a4-shell .tamil-alert-highlight {
              background: transparent !important;
              border: none !important;
              text-decoration: none !important;
              color: inherit !important;
            }
          `}</style>
          <div
            style={{
              width: `${Math.round(A4_WIDTH_PX * effectiveScale)}px`,
              margin: '0 auto',
            }}
          >
            <div
              className="qp-preview-a4-shell"
              style={{
                transform: `scale(${effectiveScale})`,
              }}
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
