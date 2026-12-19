import React, { useEffect, useMemo, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import {
  ArrowLeft, BookOpen, Check, CheckCircle2, ChevronRight, Clipboard, Copy, Eye, Image as ImageIcon, List, ListOrdered,
  Info, LockKeyhole, Columns2, RefreshCw, Sparkles, SpellCheck2, Table2, Plus, Trash2, X, Save, CircleHelp, Undo2, Redo2,
  AlignLeft, AlignCenter, AlignRight
} from 'lucide-react';
import { useUndoRedoHistory } from '../hooks/useUndoRedoHistory';
import {
  Blueprint, BlueprintItem, CognitiveProcess, Curriculum,
  Discourse, ItemFormat, KnowledgeLevel, QuestionPaperType, StructuredQuestionContent
} from '../types';
import { reviewQuestionWithGemini, QuestionReviewSuggestion } from '../services/db';
import { applyLocalAutoDetection, buildWordSunAnswerPatch, distributeAutoMarks, executeQpAutoFill, parseQuestionOptionsFromText, stripHtmlPlain } from '../utils/qpAutoFill';
import { cleanBlueprintItemQuestionsOnSave, findDoubleSpaceHighlights, findQuestionTextErrorHighlights, getQuestionTextValidationErrorsForSide, syncQuestionEditorCssHighlights } from '../utils/questionTextValidation';
import { matchLabelText } from '../questionPaper/matchLabels';
import { sortBlueprintItems } from '../utils/reportCalculations';
import StructuredQuestionEditor from './StructuredQuestionEditor';
import { QuestionPreviewModal } from './QuestionPreviewModal';
import { convertAnswerBlocksToHtml, parseDisplayMark } from './UniversalAnswerBuilder';
import { GrammarHighlightEditor } from './GrammarHighlightEditor';
import {
  createHtmlTable, createImageElement, ImageToolbarPanel, insertNodeAtEditorCursor, insertTableOnNextLine,
  TableContextMenu, TableInsertModal, TablePropertiesModal, uploadQuestionImage
} from './QuestionRichTableTools';
import './TeacherMobileApp.css';
import { scheduleTextareaFit, scheduleAllTextareasFit } from '../utils/textareaAutoFit';

type SpellTarget = 'question' | 'answer';
let lastRichEditorSelection: { element: HTMLDivElement; range: Range; target?: SpellTarget } | null = null;

function insertTextAtSavedCursor(target: SpellTarget, text: string): boolean {
  const saved = lastRichEditorSelection;
  if (!saved || saved.target !== target || !saved.element.isConnected || !saved.element.contains(saved.range.startContainer)) return false;
  const range = saved.range.cloneRange();
  range.deleteContents();
  const fragment = document.createDocumentFragment();
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((line, index) => {
    if (index) fragment.appendChild(document.createElement('br'));
    if (line) fragment.appendChild(document.createTextNode(line));
  });
  const lastNode = fragment.lastChild;
  range.insertNode(fragment);
  const caret = document.createRange();
  if (lastNode?.parentNode) {
    caret.setStartAfter(lastNode);
    caret.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(caret);
    saved.range = caret.cloneRange();
  }
  saved.element.dispatchEvent(new Event('input', { bubbles: true }));
  saved.element.focus();
  return true;
}

type MatchData = NonNullable<StructuredQuestionContent['matchPairs']>;
type MCData = NonNullable<StructuredQuestionContent['multipleChoice']>;
type ContentMode = 'paragraph' | 'table' | 'list' | 'split_list';
type ListStyle = 'ta' | '1' | 'a' | 'i' | 'bullet' | 'none';

const idOf = () => globalThis.crypto?.randomUUID?.() || `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const fitTextareaToContent = (textarea: HTMLTextAreaElement) => {
  scheduleTextareaFit(textarea);
};
const htmlEscape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const stripHtml = (value?: string) => (value || '').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').trim();
const replaceFirstHtmlText = (html: string, original: string, replacement: string): string | null => {
  if (!original) return null;
  const container = document.createElement('div');
  container.innerHTML = html || '';
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number; end: number }[] = [];
  let combined = '';
  let current: Node | null;
  while ((current = walker.nextNode())) {
    const node = current as Text;
    const start = combined.length;
    combined += node.data;
    nodes.push({ node, start, end: combined.length });
  }
  const matchAt = combined.indexOf(original);
  if (matchAt < 0) return null;
  const matchEnd = matchAt + original.length;
  const startEntry = nodes.find(entry => matchAt >= entry.start && matchAt < entry.end);
  const endEntry = nodes.find(entry => matchEnd > entry.start && matchEnd <= entry.end);
  if (!startEntry || !endEntry) return null;
  try {
    const range = document.createRange();
    range.setStart(startEntry.node, matchAt - startEntry.start);
    range.setEnd(endEntry.node, matchEnd - endEntry.start);
    range.deleteContents();
    range.insertNode(document.createTextNode(replacement));
    return container.innerHTML;
  } catch {
    return null;
  }
};
const isNonEmpty = (value?: string) => !!stripHtml(value).trim();
const formatLetter = (index: number) => ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ'][index] || String(index + 1);
const formatRoman = (value: number) => {
  const numerals: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let remaining = Math.max(1, value);
  return numerals.reduce((result, [amount, numeral]) => {
    while (remaining >= amount) { result += numeral; remaining -= amount; }
    return result;
  }, '');
};
const listMarker = (style: ListStyle, index: number) => style === 'ta' ? `${formatLetter(index)})` : style === '1' ? `${index + 1})` : style === 'a' ? `${String.fromCharCode(97 + index % 26)})` : style === 'i' ? `${formatRoman(index + 1)})` : style === 'bullet' ? '•' : '';
const normalizeItemFormat = (format?: string | ItemFormat): ItemFormat | '' => {
  const raw = String(format || '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (upper.startsWith('SR1') || upper.includes('SELECTED RESPONSE 1') || upper.includes('MULTIPLE CHOICE') || upper.includes('MCI')) return ItemFormat.SR1;
  if (upper.startsWith('SR2') || upper.includes('SELECTED RESPONSE 2') || upper.includes('MATCH') || upper.includes('(MI)')) return ItemFormat.SR2;
  if (upper.startsWith('CRS1') || upper.startsWith('CSR1') || upper.includes('SHORT ANSWER') || upper.includes('VSA')) return ItemFormat.CRS1;
  if (upper.startsWith('CRS2') || upper.startsWith('CSR2') || upper.includes('MEDIUM ANSWER') || /\bSA\b/.test(upper)) return ItemFormat.CRS2;
  if (upper.startsWith('CRL1') || upper.includes('(SE)') || upper.includes('SHORT ESSAY') || upper.startsWith('CRS3')) return ItemFormat.CRL1;
  if (upper.startsWith('CRL2') || upper.startsWith('CRL') || upper.includes('ESSAY') || upper === 'E') return ItemFormat.CRL2;
  return raw as ItemFormat;
};
const isSR1 = (format: ItemFormat | string) => normalizeItemFormat(format) === ItemFormat.SR1;
const isSR2 = (format: ItemFormat | string) => normalizeItemFormat(format) === ItemFormat.SR2;
const isFormatAllowedForMarks = (format: ItemFormat | string, marks: number | string | undefined) => {
  const value = String(normalizeItemFormat(format)).toUpperCase();
  const mark = Number(marks) || 0;
  if (mark <= 2) return ['SR1', 'SR2', 'CRS1'].some(code => value.startsWith(code));
  if (mark <= 4) return ['SR1', 'SR2', 'CRS1', 'CRS2'].some(code => value.startsWith(code));
  return !['SR1', 'SR2', 'CRS1', 'CRS2'].some(code => value.startsWith(code));
};

function getMC(item: BlueprintItem, optionB = false): MCData {
  const source = optionB ? item.questionContentB : item.questionContent;
  const existing = source?.multipleChoice;
  const options = existing?.options && existing.options.length > 0
    ? (existing.options.length >= 2
        ? existing.options
        : [...existing.options, { id: `${item.id}-${optionB ? 'b' : 'a'}-mc-2`, text: '' }])
    : Array.from({ length: 4 }, (_, i) => ({ id: `${item.id}-${optionB ? 'b' : 'a'}-mc-${i + 1}`, text: '' }));
  const ids = existing?.correctOptionIds;
  const mode = optionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
  const selectionMode = existing?.selectionMode || (ids && ids.length > 1 ? 'multiple' : 'single');
  const optionsPerLine = existing?.optionsPerLine === 1 || existing?.optionsPerLine === 2
    ? existing.optionsPerLine
    : (mode === 'choose_statements' || selectionMode === 'multiple' ? 1 : 2);
  return {
    prompt: existing?.prompt || (optionB ? item.questionTextB : item.questionText) || '',
    options,
    correctOptionId: existing?.correctOptionId || ids?.[0] || '',
    correctOptionIds: ids || (existing?.correctOptionId ? [existing.correctOptionId] : []),
    selectionMode,
    optionsPerLine
  };
}

function getMatch(item: BlueprintItem, optionB = false): MatchData {
  const source = optionB ? item.questionContentB : item.questionContent;
  const m = source?.matchPairs;
  const leftItems = m?.leftItems?.length ? m.leftItems : [1, 2].map(i => ({ id: `${item.id}-${optionB ? 'b' : 'a'}-match-left-${i}`, text: '' }));
  const rightItems = m?.rightItems?.length ? m.rightItems : [1, 2].map(i => ({ id: `${item.id}-${optionB ? 'b' : 'a'}-match-right-${i}`, text: '' }));
  return {
    prompt: m?.prompt || (optionB ? item.questionTextB : item.questionText) || 'இணைத்து எழுதுக.', leftTitle: m?.leftTitle || '', rightTitle: m?.rightTitle || '',
    leftLabelStyle: m?.leftLabelStyle || '1', rightLabelStyle: m?.rightLabelStyle || 'ta',
    leftItems, rightItems, answerMappings: m?.answerMappings || []
  };
}

const discourseRequired = (marks: number | string | undefined) => Number(marks) >= 3 && Number(marks) <= 6;

function structuredQuestionText(content?: StructuredQuestionContent): string {
  if (!content || content.type === 'text') return '';
  if (content.type === 'multiple_choice') return content.multipleChoice?.prompt || '';
  if (content.type === 'match_pairs') return [content.matchPairs?.prompt, ...(content.matchPairs?.leftItems || []).map(row => row.text), ...(content.matchPairs?.rightItems || []).map(row => row.text)].filter(Boolean).join('\n');
  if (content.type === 'profile_table') return [content.profileTable?.prompt, ...(content.profileTable?.rows || []).map(row => `${row.label}: ${row.value}`)].filter(Boolean).join('\n');
  if (content.type === 'word_sun') return [content.wordSun?.prompt, content.wordSun?.centerText, ...(content.wordSun?.nodes || []).map(node => node.isBlank ? '____________' : node.text)].filter(Boolean).join('\n');
  if (content.type === 'passage_qa') return [content.passageQA?.prompt, content.passageQA?.passage, ...(content.passageQA?.questions || []).map(q => `${q.qNo} ${q.text} (${q.marks})`)].filter(Boolean).join('\n');
  return '';
}

function emptyContentBlock(mode: ContentMode) {
  if (mode === 'table') return { id: idOf(), type: mode, tableRows: [['', '']], rowMarks: [''], bordered: true, columnWidths: [100] };
  if (mode === 'list') return { id: idOf(), type: mode, listStyle: 'ta', items: [{ id: idOf(), text: '', marks: '' }] };
  if (mode === 'split_list') return { id: idOf(), type: mode, listStyle: 'ta', items: [{ id: idOf(), left: '', right: '', marks: '' }] };
  return { id: idOf(), type: mode, content: '', marks: '' };
}

function defaultAnswerMode(item: BlueprintItem, optionB = false): ContentMode {
  const saved = optionB ? item.mobileAnswerModeB : item.mobileAnswerMode;
  if (saved) return saved;
  const content = optionB ? item.questionContentB : item.questionContent;
  const format = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
  if (content?.type === 'word_sun' || isSR2(format)) return 'list';
  return 'paragraph';
}

function formatBlockMark(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  const str = String(value).trim();
  if (!str || str === '0') return '';
  if (str === '0.5' || str === '.5' || str === '1/2' || str === '½') return '½';
  const match = str.match(/^([1-9]\d*)(?:\.5|1\/2)$/);
  if (match) return `${match[1]}½`;
  return str;
}

function blockHTML(block: any, mode: ContentMode, includeMarks = true): string {
  const markSpan = (value: unknown) => {
    if (!includeMarks) return '';
    const m = formatBlockMark(value);
    return m ? `<div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;padding-right:4px;white-space:nowrap;">${htmlEscape(m)}</div>` : '';
  };
  if (mode === 'table') {
    const rows = (block?.tableRows || [['']]) as string[][];
    const widths = block?.columnWidths || [];
    const columns = Math.max(1, ...rows.map(row => row.length));
    const sep = block?.tableSeparator === undefined ? ':' : String(block.tableSeparator || '');
    return `<table style="width:100%;border-collapse:collapse"><tbody>${rows.map((row, ri) => `<tr>${Array.from({ length: columns }, (_, ci) => `${ci === 1 && columns === 2 && sep ? `<td style="${block?.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:14px;text-align:center;font-weight:bold;padding:4px 2px;">${htmlEscape(sep)}</td>` : ''}<td style="${block?.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:${widths[ci] || Math.floor(100 / columns)}%;padding:4px">${htmlEscape(row[ci] || '').replace(/\n/g, '<br/>')}</td>`).join('')}${includeMarks ? `<td class="english-font rubric-mark" style="${block?.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:10%;padding:4px;text-align:right;white-space:nowrap;font-weight:bold;">${htmlEscape(formatBlockMark(block?.rowMarks?.[ri]))}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  }
  if (mode === 'list') {
    const style: ListStyle = block?.listStyle || 'ta';
    const entries = block?.items || [];
    if (style === 'bullet' || style === '1' || style === 'a' || style === 'i') {
      const listRows = entries.map((item: any) => `<li style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;width:100%;"><span style="flex:1;min-width:0;">${htmlEscape(item.text || '')}</span>${markSpan(item.marks)}</li>`).join('');
      if (style === 'bullet') return `<ul>${listRows}</ul>`;
      return `<ol type="${style}">${listRows}</ol>`;
    }
    return `<div>${entries.map((item: any, index: number) => `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;margin:3px 0;width:100%;"><div style="display:flex;align-items:flex-start;gap:6px;flex:1;min-width:0;">${style === 'ta' ? `<span style="min-width:10mm;flex-shrink:0;">${listMarker(style, index)}</span> ` : ''}<span style="flex:1;min-width:0;">${htmlEscape(item.text || '')}</span></div>${markSpan(item.marks)}</div>`).join('')}</div>`;
  }
  if (mode === 'split_list') {
    const style: ListStyle = block?.listStyle || 'ta';
    const sep = String(block?.splitSeparator || '');
    return `<table style="width:100%;border-collapse:collapse"><tbody>${(block?.items || []).map((item: any, index: number) => `<tr><td style="padding:3px;white-space:nowrap">${listMarker(style, index)}</td><td style="padding:3px">${htmlEscape(item.left || '')}</td>${sep ? `<td style="padding:3px;text-align:center;white-space:nowrap;font-weight:bold;">${htmlEscape(sep)}</td>` : ''}<td style="padding:3px">${htmlEscape(item.right || '')}</td>${includeMarks ? `<td class="english-font rubric-mark" style="padding:3px;text-align:right;white-space:nowrap;font-weight:bold;">${htmlEscape(formatBlockMark(item.marks))}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  }
  const body = block?.content || '';
  const m = markSpan(block?.marks);
  return m
    ? `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;width:100%;"><div style="flex-grow:1;text-align:left;min-width:0;">${body}</div>${m}</div>`
    : body;
}

function formatMobileMark(value: number | string | undefined): string {
  const mark = Number(value);
  if (!Number.isFinite(mark)) return String(value ?? '');
  if (mark === 0.5) return '½';
  if (Number.isInteger(mark)) return String(mark);
  if (mark % 1 === 0.5) return `${Math.floor(mark)}½`;
  return String(mark);
}

function MarkInput({ value, onChange, disabled, placeholder, ariaLabel, isError }: { value: number | string; onChange: (value: string) => void; disabled?: boolean; placeholder?: string; ariaLabel?: string; isError?: boolean }) {
  const normalize = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '.5' || trimmed === '0.5' || trimmed === '1/2') return '½';
    const match = trimmed.match(/^([1-9]\d*)(?:\.5|1\/2)$/);
    return match ? `${match[1]}½` : raw;
  };
  return <input type="text" inputMode="decimal" className="tm-mark-input" style={isError ? { border: '2px solid #dc2626', background: '#fef2f2' } : undefined} aria-label={ariaLabel} placeholder={placeholder} disabled={disabled} value={value ?? ''} onChange={event => onChange(normalize(event.target.value))} />;
}

function RubricsPreview({ discourse }: { discourse?: Discourse }) {
  if (!discourse?.rubrics?.length) return null;
  return (
    <div className="tm-rubric-section">
      <strong className="tm-rubric-heading">மதிப்பீட்டுக் குறிப்புகள்</strong>
      <div className="tm-rubric-preview">
        <div style={{ borderTop: 'none', paddingTop: 0, fontWeight: 700, color: '#0f5132' }}><span>{discourse.name}</span></div>
        {discourse.rubrics.map((rubric, index) => <div key={`${rubric.point}-${index}`}><span>{rubric.point}</span><b>{formatMobileMark(rubric.marks)}{[1, 2].includes(Number(rubric.marks)) ? '' : ' Mark'}</b></div>)}
      </div>
    </div>
  );
}

function ContentModeSelector({ value, onChange, disabled = false, title }: { value: ContentMode; onChange: (mode: ContentMode) => void; disabled?: boolean; title: string }) {
  const modes: [ContentMode, string, React.ReactNode][] = [['paragraph', 'பத்தி', 'பத்தி'], ['table', 'டேபிள்', <Table2 size={15}/>], ['list', 'லிஸ்ட்', <List size={15}/>], ['split_list', 'ஸ்பிளிட் லிஸ்ட்', <Columns2 size={15}/>]];
  return <div className="tm-answer-mode-row"><span>{title}</span><div>{modes.map(([mode, label, content]) => <button key={mode} title={label} aria-label={label} disabled={disabled} className={value === mode ? 'active' : ''} onClick={() => onChange(mode)}>{content}</button>)}</div></div>;
}

function ColumnWidthInput({ value, defaultValue, disabled, onCommit }: { value?: number; defaultValue: number; disabled?: boolean; onCommit: (val: number) => void }) {
  const effective = value || defaultValue;
  const [draft, setDraft] = useState(String(effective));
  useEffect(() => {
    setDraft(String(effective));
  }, [effective]);
  return (
    <input
      disabled={disabled}
      type="text"
      inputMode="numeric"
      value={draft}
      onChange={e => {
        const raw = e.target.value.replace(/[^0-9]/g, '');
        setDraft(raw);
        if (raw !== '') {
          const num = Number(raw);
          if (num >= 5 && num <= 95) onCommit(num);
        }
      }}
      onBlur={() => {
        const num = draft === '' ? defaultValue : Math.max(5, Math.min(95, Number(draft) || defaultValue));
        setDraft(String(num));
        if (num !== effective) onCommit(num);
      }}
    />
  );
}

function AnswerTableEditor({ rows: sourceRows, rowMarks = [], disabled = false, bordered = true, widths = [], missingMarkKeys, keyPrefix = 'a', hideMarks = false, separator = ':', onChange, onRowMarksChange, onBorderChange, onWidthChange, onSeparatorChange }: { rows: string[][]; rowMarks?: (string | number)[]; disabled?: boolean; bordered?: boolean; widths?: number[]; missingMarkKeys?: Set<string>; keyPrefix?: string; hideMarks?: boolean; separator?: string; onChange: (rows: string[][]) => void; onRowMarksChange?: (marks: (string | number)[]) => void; onBorderChange?: (bordered: boolean) => void; onWidthChange?: (widths: number[]) => void; onSeparatorChange?: (sep: string) => void }) {
  const editorRef = useRef<HTMLDivElement>(null);
  const rows = (sourceRows.length ? sourceRows : [['', ''], ['', '']]).map(row => [...row]);
  const columns = Math.max(2, ...rows.map(row => row.length));
  const normalizedRows = rows.map(row => Array.from({ length: columns }, (_, i) => row[i] || ''));
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      editorRef.current?.querySelectorAll('textarea').forEach(ta => fitTextareaToContent(ta as HTMLTextAreaElement));
    });
    return () => cancelAnimationFrame(raf);
  }, [normalizedRows, widths]);
  const updateCell = (r: number, c: number, value: string) => onChange(normalizedRows.map((row, ri) => row.map((cell, ci) => ri === r && ci === c ? value : cell)));
  return <div ref={editorRef} className="tm-answer-table-editor"><div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between' }}><label className="tm-table-border-toggle"><input type="checkbox" disabled={disabled} checked={bordered} onChange={e => onBorderChange?.(e.target.checked)}/> எல்லை கோடுகளைக் காட்டு</label>{columns === 2 && onSeparatorChange && <label className="tm-list-style-control"><span>இடைக் குறியீடு</span><select value={separator} disabled={disabled} onChange={e => onSeparatorChange(e.target.value)}><option value="">மறை (None)</option><option value=":">:</option><option value="-">-</option><option value="=">=</option><option value="→">→</option></select></label>}</div><div className={`tm-table-scroll ${bordered ? 'has-borders' : 'no-borders'}`}><table><tbody>{normalizedRows.map((row, ri) => <tr key={ri}>{row.map((cell, ci) => <React.Fragment key={ci}>{ci === 1 && columns === 2 && separator && <td className="tm-table-colon-cell" style={{ width: '16px', textAlign: 'center', fontWeight: 700, padding: '2px', userSelect: 'none' }}>{separator}</td>}<td style={{ width: `${widths[ci] || Math.floor(100 / columns)}%` }}><textarea disabled={disabled} rows={1} value={cell} placeholder={ri === 0 ? `தலைப்பு ${ci + 1}` : 'உள்ளீடு'} onChange={e => { fitTextareaToContent(e.target); updateCell(ri, ci, e.target.value); }}/></td></React.Fragment>)}{!hideMarks && <td className="tm-table-score-cell"><MarkInput disabled={disabled} isError={missingMarkKeys?.has(`${keyPrefix}:table:${ri}`)} value={rowMarks[ri] ?? ''} placeholder="Mark" aria-label={`வரிசை ${ri + 1} Mark`} onChange={mark => { const marks = Array.from({ length: normalizedRows.length }, (_, index) => rowMarks[index] ?? ''); marks[ri] = mark; onRowMarksChange?.(marks); }}/></td>}</tr>)}</tbody></table></div><div className="tm-column-widths">{Array.from({ length: columns }, (_, i) => <label key={i}><span>காலம் {i + 1} (%)</span><ColumnWidthInput disabled={disabled} value={widths[i]} defaultValue={Math.floor(100 / columns)} onCommit={val => { const next = Array.from({ length: columns }, (_, j) => widths[j] || Math.floor(100 / columns)); next[i] = val; onWidthChange?.(next); }}/></label>)}</div><div className="tm-table-actions"><button disabled={disabled} onClick={() => onChange([...normalizedRows, Array.from({ length: columns }, () => '')])}><Plus size={14}/> வரிசை</button><button disabled={disabled} onClick={() => { onChange(normalizedRows.map(row => [...row, ''])); onWidthChange?.([...widths, Math.floor(100 / (columns + 1))]); }}><Plus size={14}/> நெடுவரிசை</button><button disabled={disabled} onClick={() => onChange(normalizedRows.length > 1 ? normalizedRows.slice(0, -1) : normalizedRows)}><Trash2 size={14}/> கடைசி வரிசை</button></div></div>;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <div className="tm-info-row"><span>{label}</span><strong>{value || '—'}</strong></div>;
}

function RichTextEditor({ value, disabled, placeholder, onChange, listIconsOnly = true, pasteTarget, onCheck, checkBusy, onCopy, onPaste, compactSingleLine = false, enableTableAndImage = false }: { value: string; disabled?: boolean; placeholder: string; onChange: (value: string) => void; listIconsOnly?: boolean; pasteTarget?: SpellTarget; onCheck?: () => void; checkBusy?: boolean; onCopy?: () => void; onPaste?: () => void; compactSingleLine?: boolean; enableTableAndImage?: boolean }) {
  const editor = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const [activeFormats, setActiveFormats] = useState<Record<string, boolean>>({});
  const [showTableInsert, setShowTableInsert] = useState(false);
  const [activeTableCell, setActiveTableCell] = useState<{ table: HTMLTableElement; cell: HTMLTableCellElement } | null>(null);
  const [tableMenu, setTableMenu] = useState<{ x: number; y: number; table: HTMLTableElement; cell: HTMLTableCellElement } | null>(null);
  const [tablePropertiesTarget, setTablePropertiesTarget] = useState<{ table: HTMLTableElement; cell: HTMLTableCellElement } | null>(null);
  const [selectedImage, setSelectedImage] = useState<HTMLImageElement | null>(null);
  const { push: pushHistory, syncExternal: syncHistory, undo: undoHistory, redo: redoHistory, canUndo, canRedo } = useUndoRedoHistory(value || '');
  const questionHighlights = useMemo(
    () => (
      pasteTarget === 'question'
        ? findQuestionTextErrorHighlights(value || '')
        : pasteTarget === 'answer'
        ? findDoubleSpaceHighlights(value || '')
        : []
    ),
    [pasteTarget, value]
  );
  useEffect(() => {
    if (pasteTarget !== 'question' && pasteTarget !== 'answer') return;
    syncQuestionEditorCssHighlights(editor.current, questionHighlights.map(h => h.snippet));
    return () => syncQuestionEditorCssHighlights(editor.current, []);
  }, [pasteTarget, questionHighlights, value]);
  const emitChange = (nextHtml: string) => {
    pushHistory(nextHtml);
    onChange(nextHtml);
  };
  const applyRestoredHtml = (restored: string | null) => {
    if (restored === null || !editor.current) return;
    editor.current.innerHTML = restored;
    onChange(restored);
    editor.current.focus();
    const range = document.createRange();
    range.selectNodeContents(editor.current);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    window.requestAnimationFrame(refreshFormats);
  };
  useEffect(() => {
    const root = editor.current;
    if (root && document.activeElement !== root) {
      syncHistory(value || '');
    }
  }, [value, syncHistory]);
  const refreshFormats = () => {
    const root = editor.current;
    const selection = window.getSelection();
    if (!root) return;
    if (!selection?.anchorNode || !root.contains(selection.anchorNode)) {
      setActiveFormats({});
      return;
    }
    const currentRange = selection.getRangeAt(0).cloneRange();
    savedRangeRef.current = currentRange;
    lastRichEditorSelection = { element: root, range: currentRange, target: pasteTarget };
    const parent = selection.anchorNode.nodeType === Node.ELEMENT_NODE ? selection.anchorNode as Element : selection.anchorNode.parentElement;
    if (enableTableAndImage) {
      const cell = parent?.closest('td, th') as HTMLTableCellElement | null;
      const table = cell?.closest('table') as HTMLTableElement | null;
      if (cell && table && root.contains(table)) {
        setActiveTableCell({ table, cell });
      } else {
        setActiveTableCell(null);
      }
    }
    const formatState = (command: 'bold' | 'italic' | 'underline', selector: string, property: 'fontWeight' | 'fontStyle' | 'textDecorationLine') => {
      if (!selection.isCollapsed) return document.queryCommandState(command);
      const ancestor = parent?.closest(selector);
      if (!ancestor || !root.contains(ancestor)) return false;
      const value = getComputedStyle(ancestor)[property];
      return property === 'fontWeight' ? value === 'bold' || Number(value) >= 600 : property === 'fontStyle' ? value === 'italic' : value.includes('underline');
    };
    const alignVal = parent ? getComputedStyle(parent).textAlign : '';
    setActiveFormats({
      bold: formatState('bold', 'b, strong, span[style]', 'fontWeight'),
      italic: formatState('italic', 'i, em, span[style]', 'fontStyle'),
      underline: formatState('underline', 'u, span[style]', 'textDecorationLine'),
      unordered: !!parent?.closest('ul'),
      ordered: !!parent?.closest('ol'),
      alignLeft: alignVal === 'left' || alignVal === 'start',
      alignCenter: alignVal === 'center',
      alignRight: alignVal === 'right' || alignVal === 'end'
    });
  };
  const handleEditorFocus = () => {
    const root = editor.current;
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const anchorElement = anchor?.nodeType === Node.ELEMENT_NODE ? anchor as Element : anchor?.parentElement;
    const selectionIsInEditor = !!root && !!anchor && root.contains(anchor);
    if (root) {
      const formattedAncestors = selectionIsInEditor ? anchorElement?.closest('b, strong, i, em, u, span[style]') : null;
      const computedWeight = formattedAncestors ? getComputedStyle(formattedAncestors).fontWeight : '400';
      const hasBoldAncestor = !!formattedAncestors?.closest('b, strong') || computedWeight === 'bold' || Number(computedWeight) >= 600;
      const hasItalicAncestor = !!formattedAncestors?.closest('i, em') || (!!formattedAncestors && getComputedStyle(formattedAncestors).fontStyle === 'italic');
      const hasUnderlineAncestor = !!formattedAncestors?.closest('u') || (!!formattedAncestors && getComputedStyle(formattedAncestors).textDecorationLine.includes('underline'));
      ( [['bold', hasBoldAncestor], ['italic', hasItalicAncestor], ['underline', hasUnderlineAncestor]] as const).forEach(([commandName, hasAncestor]) => {
        if (!hasAncestor && document.queryCommandState(commandName)) document.execCommand(commandName, false);
      });
    }
    refreshFormats();
  };
  useEffect(() => {
    document.addEventListener('selectionchange', refreshFormats);
    return () => document.removeEventListener('selectionchange', refreshFormats);
  });
  const command = (name: string, value?: string) => {
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (['bold', 'italic', 'underline'].includes(name) && (!range || range.collapsed || !editor.current?.contains(range.commonAncestorContainer))) {
      refreshFormats();
      return;
    }
    editor.current?.focus();
    document.execCommand(name, false, value);
    emitChange(editor.current?.innerHTML || '');
    window.requestAnimationFrame(refreshFormats);
  };
  return <div className={`tm-rich-editor ${disabled ? 'is-disabled' : ''}`}>
    <div className="tm-rich-toolbar" aria-label="உரை வடிவமைப்பு">
      <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={disabled || !canUndo} onMouseDown={e => e.preventDefault()} onClick={() => applyRestoredHtml(undoHistory())}><Undo2 size={15}/></button>
      <button type="button" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={disabled || !canRedo} onMouseDown={e => e.preventDefault()} onClick={() => applyRestoredHtml(redoHistory())}><Redo2 size={15}/></button>
      <button type="button" className={activeFormats.bold ? 'is-active' : ''} aria-pressed={!!activeFormats.bold} title="Bold" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('bold')}><b>B</b></button>
      <button type="button" className={activeFormats.italic ? 'is-active' : ''} aria-pressed={!!activeFormats.italic} title="Italic" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('italic')}><i>I</i></button>
      <button type="button" className={activeFormats.underline ? 'is-active' : ''} aria-pressed={!!activeFormats.underline} title="Underline" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('underline')}><u>U</u></button>
      <button type="button" className={activeFormats.unordered ? 'is-active' : ''} aria-pressed={!!activeFormats.unordered} title="Unordered list" aria-label="Unordered list" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('insertUnorderedList')}><List size={15}/>{!listIconsOnly && ' பட்டியல்'}</button>
      <button type="button" className={activeFormats.ordered ? 'is-active' : ''} aria-pressed={!!activeFormats.ordered} title="Ordered list" aria-label="Ordered list" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('insertOrderedList')}><ListOrdered size={15}/>{!listIconsOnly && ' பட்டியல்'}</button>
      <button type="button" className={activeFormats.alignLeft ? 'is-active' : ''} aria-pressed={!!activeFormats.alignLeft} title="Align Left" aria-label="Align Left" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('justifyLeft')}><AlignLeft size={15}/></button>
      <button type="button" className={activeFormats.alignCenter ? 'is-active' : ''} aria-pressed={!!activeFormats.alignCenter} title="Align Center" aria-label="Align Center" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('justifyCenter')}><AlignCenter size={15}/></button>
      <button type="button" className={activeFormats.alignRight ? 'is-active' : ''} aria-pressed={!!activeFormats.alignRight} title="Align Right" aria-label="Align Right" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => command('justifyRight')}><AlignRight size={15}/></button>
      {enableTableAndImage && (
        <>
          <button
            type="button"
            className={showTableInsert || activeTableCell ? 'is-active' : ''}
            title="Insert Table"
            aria-label="Insert Table"
            disabled={disabled}
            onMouseDown={e => { e.preventDefault(); refreshFormats(); }}
            onClick={() => { setShowTableInsert(prev => !prev); setSelectedImage(null); }}
          >
            <Table2 size={15} />
          </button>
          <button
            type="button"
            title="படம் சேர்"
            aria-label="படம் சேர்"
            disabled={disabled}
            onMouseDown={e => { e.preventDefault(); refreshFormats(); }}
            onClick={() => imageInputRef.current?.click()}
          >
            <ImageIcon size={15} />
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file || !editor.current) return;
              const imgUrl = await uploadQuestionImage(file, file.name);
              const img = createImageElement(imgUrl, file.name);
              insertNodeAtEditorCursor(editor.current, img, savedRangeRef.current);
              setSelectedImage(img);
              setActiveTableCell(null);
              onChange(editor.current.innerHTML || '');
            }}
          />
        </>
      )}
      {(onCheck || onCopy || onPaste) && (
        <div className="tm-rich-toolbar-right">
          {onCheck && (
            <button type="button" className="tm-check-btn" title="Check" disabled={disabled || checkBusy} onMouseDown={e => e.preventDefault()} onClick={onCheck}>
              <SpellCheck2 size={13}/>{checkBusy ? '…' : 'Check'}
            </button>
          )}
          {onCopy && (
            <button type="button" title="Copy" aria-label="Copy" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onCopy}>
              <Copy size={14}/>
            </button>
          )}
          {onPaste && (
            <button type="button" title="Paste" aria-label="Paste" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onPaste}>
              <Clipboard size={14}/>
            </button>
          )}
        </div>
      )}
    </div>
    {enableTableAndImage && selectedImage && (
      <ImageToolbarPanel
        img={selectedImage}
        onSync={() => onChange(editor.current?.innerHTML || '')}
        onCloseImage={() => setSelectedImage(null)}
      />
    )}
    {enableTableAndImage && showTableInsert && (
      <TableInsertModal
        onInsert={(rows, cols) => {
          if (!editor.current) return;
          const table = createHtmlTable(rows, cols);
          insertTableOnNextLine(editor.current, table, savedRangeRef.current);
          if (!table.nextSibling) {
            const after = document.createElement('div');
            after.innerHTML = '<br>';
            table.parentNode?.insertBefore(after, table.nextSibling);
          }
          const firstCell = table.querySelector('td, th') as HTMLTableCellElement | null;
          if (firstCell) {
            setActiveTableCell({ table, cell: firstCell });
            const range = document.createRange();
            range.setStart(firstCell, 0);
            range.collapse(true);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
          }
          setShowTableInsert(false);
          onChange(editor.current.innerHTML || '');
        }}
        onClose={() => setShowTableInsert(false)}
      />
    )}
    {enableTableAndImage && tableMenu && (
      <TableContextMenu
        x={tableMenu.x}
        y={tableMenu.y}
        table={tableMenu.table}
        cell={tableMenu.cell}
        onSync={() => onChange(editor.current?.innerHTML || '')}
        onClose={() => setTableMenu(null)}
        onOpenProperties={() => setTablePropertiesTarget({ table: tableMenu.table, cell: tableMenu.cell })}
      />
    )}
    {enableTableAndImage && tablePropertiesTarget && (
      <TablePropertiesModal
        table={tablePropertiesTarget.table}
        cell={tablePropertiesTarget.cell}
        onSync={() => onChange(editor.current?.innerHTML || '')}
        onClose={() => setTablePropertiesTarget(null)}
      />
    )}
    <GrammarHighlightEditor
      ref={editor}
      mobileMode
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      className="tm-rich-content"
      style={{ minHeight: enableTableAndImage ? 84 : (compactSingleLine ? 36 : 64), height: 'auto', padding: enableTableAndImage ? '9px 12px' : (compactSingleLine ? '8px 12px' : '10px 12px'), outline: 0, color: '#242a37', fontFamily: "'TAU-Paalai', sans-serif", fontSize: 14, fontWeight: 400, fontStyle: 'normal', textDecoration: 'none', lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
      onChange={html => emitChange(html)}
      onInput={refreshFormats}
      onKeyUp={refreshFormats}
      onMouseUp={refreshFormats}
      onFocus={handleEditorFocus}
      onKeyDown={e => {
        const isMod = e.ctrlKey || e.metaKey;
        if (isMod && !e.altKey) {
          const key = e.key.toLowerCase();
          if (key === 'z' && !e.shiftKey) {
            e.preventDefault();
            applyRestoredHtml(undoHistory());
            return;
          }
          if (key === 'y' || (key === 'z' && e.shiftKey)) {
            e.preventDefault();
            applyRestoredHtml(redoHistory());
            return;
          }
        }
        if (!enableTableAndImage || !editor.current) return;
        if (e.key === 'ArrowUp' && activeTableCell) {
          const tr = activeTableCell.cell.parentElement as HTMLTableRowElement | null;
          if (tr && tr.rowIndex === 0 && !activeTableCell.table.previousSibling) {
            e.preventDefault();
            const lead = document.createElement('div');
            lead.innerHTML = '<br>';
            editor.current.insertBefore(lead, activeTableCell.table);
            const range = document.createRange();
            range.setStart(lead, 0);
            range.collapse(true);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
            setActiveTableCell(null);
            onChange(editor.current.innerHTML || '');
          }
        }
      }}
      onClick={e => {
        if (!enableTableAndImage) return;
        const target = e.target as HTMLElement;
        if (target.tagName === 'IMG') {
          setSelectedImage(target as HTMLImageElement);
          setActiveTableCell(null);
        } else {
          setSelectedImage(null);
          refreshFormats();
        }
      }}
      onContextMenu={e => {
        if (!enableTableAndImage || !editor.current) return;
        const target = e.target as HTMLElement;
        const cell = target.closest('td, th') as HTMLTableCellElement | null;
        const table = cell?.closest('table') as HTMLTableElement | null;
        if (cell && table && editor.current.contains(table)) {
          e.preventDefault();
          setActiveTableCell({ table, cell });
          setTableMenu({ x: e.clientX, y: e.clientY, table, cell });
        }
      }}
      onPaste={async e => {
        if (!enableTableAndImage || !editor.current) return;
        const items = Array.from(e.clipboardData?.items || []);
        const imgItem = items.find(it => it.type.startsWith('image/'));
        const imgFile = imgItem?.getAsFile() || Array.from(e.clipboardData?.files || []).find(f => f.type.startsWith('image/'));
        if (imgFile) {
          e.preventDefault();
          const imgUrl = await uploadQuestionImage(imgFile, imgFile.name || 'pasted-image.png');
          const img = createImageElement(imgUrl, imgFile.name || 'pasted-image');
          insertNodeAtEditorCursor(editor.current, img, savedRangeRef.current);
          setSelectedImage(img);
          onChange(editor.current.innerHTML || '');
        }
      }}
      data-paste-target={pasteTarget}
    />
    {(pasteTarget === 'question' || pasteTarget === 'answer') && questionHighlights.length > 0 && (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', padding: '5px 8px', borderTop: '1px solid #fecaca', background: '#fff5f5', fontSize: '11px', lineHeight: 1.35 }}>
        {questionHighlights.map((item, idx) => (
          <span key={`${item.snippet}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '1px 6px', borderRadius: '6px', background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5', fontWeight: 700 }} title={item.reason}>
            <span>“{item.snippet}”</span>
            <span style={{ fontWeight: 500, color: '#b91c1c' }}>— {item.reason}</span>
          </span>
        ))}
      </div>
    )}
  </div>;
}

function StructuredItemsEditor({ mode, block, disabled, onChange, value, onTextChange, pasteTarget, onCheck, checkBusy, onCopy, onPaste, missingMarkKeys, keyPrefix = 'a', compactSingleLine = false, hideListStyle = false, hideMarks = false }: { mode: ContentMode; block: any; disabled?: boolean; onChange: (block: any) => void; value?: string; onTextChange?: (value: string) => void; pasteTarget?: SpellTarget; onCheck?: () => void; checkBusy?: boolean; onCopy?: () => void; onPaste?: () => void; missingMarkKeys?: Set<string>; keyPrefix?: string; compactSingleLine?: boolean; hideListStyle?: boolean; hideMarks?: boolean }) {
  const items = block?.items || [];
  const listStyle = (block?.listStyle || 'ta') as ListStyle;
  const listStyleControl = <label className="tm-list-style-control"><span>லிஸ்ட் வகை</span><select value={listStyle} disabled={disabled} onChange={event => onChange({ ...block, listStyle: event.target.value as ListStyle })}><option value="ta">அ)</option><option value="1">1)</option><option value="a">a)</option><option value="i">i)</option><option value="bullet">• Bullet</option><option value="none">None</option></select></label>;
  if (mode === 'paragraph') return <div className="tm-paragraph-block">
    {onTextChange && <div className="tm-paragraph-editor-row">
      <div className="tm-field-label" style={{ flex: '1 1 0%', minWidth: 0, margin: 0 }} role="group" aria-label="விடை உரை"><RichTextEditor pasteTarget={pasteTarget} value={value || ''} disabled={disabled} placeholder="விடையை இங்கே எழுதவும்…" onChange={onTextChange} onCheck={onCheck} checkBusy={checkBusy} onCopy={onCopy} onPaste={onPaste} compactSingleLine={compactSingleLine}/></div>
      {!hideMarks && <label className="tm-row-mark tm-row-mark-stacked"><span>Mark</span><MarkInput disabled={disabled} isError={missingMarkKeys?.has(`${keyPrefix}:para:0`)} value={block?.marks ?? ''} onChange={marks => onChange({ ...block, marks, content: value ?? block?.content })}/></label>}
    </div>}
  </div>;
  if (mode === 'table') {
    const rows = block?.tableRows || [['', '']];
    return <AnswerTableEditor rows={rows} rowMarks={block?.rowMarks || rows.map(() => '')} disabled={disabled} bordered={block?.bordered ?? true} widths={block?.columnWidths || []} missingMarkKeys={missingMarkKeys} keyPrefix={keyPrefix} hideMarks={hideMarks} separator={block?.tableSeparator === undefined ? ':' : String(block.tableSeparator)} onChange={tableRows => onChange({ ...block, tableRows, rowMarks: Array.from({ length: tableRows.length }, (_, index) => block?.rowMarks?.[index] ?? ''), bordered: block?.bordered ?? true, columnWidths: block?.columnWidths || [] })} onRowMarksChange={rowMarks => onChange({ ...block, tableRows: rows, rowMarks })} onBorderChange={bordered => onChange({ ...block, tableRows: rows, bordered })} onWidthChange={columnWidths => onChange({ ...block, tableRows: rows, columnWidths })} onSeparatorChange={tableSeparator => onChange({ ...block, tableRows: rows, tableSeparator })}/>;
  }
  if (mode === 'list') return <div className="tm-structured-list">
    {!hideListStyle && listStyleControl}
    {items.map((item: any, index: number) => <div className={`tm-structured-item ${hideMarks ? 'no-marks' : ''}`} key={item.id || index}>
      <span className="tm-option-letter" aria-hidden="true">{listMarker(listStyle, index)}</span>
      <textarea rows={1} className="tm-plain-list-input" value={item.text || ''} disabled={disabled} placeholder={`லிஸ்ட் உருப்படி ${index + 1}`} onChange={e => { fitTextareaToContent(e.target); onChange({ ...block, items: items.map((entry: any, i: number) => i === index ? { ...entry, text: e.target.value } : entry) }); }}/>
      {!hideMarks && <label className="tm-row-mark"><span>Mark</span><MarkInput disabled={disabled} isError={missingMarkKeys?.has(`${keyPrefix}:list:${index}`)} value={item.marks ?? ''} onChange={marks => onChange({ ...block, items: items.map((entry: any, i: number) => i === index ? { ...entry, marks } : entry) })}/></label>}
      <button className="tm-remove-item" aria-label="லிஸ்ட் உருப்படியை நீக்கு" title="லிஸ்ட் உருப்படியை நீக்கு" disabled={disabled || items.length <= 1} onClick={() => onChange({ ...block, items: items.filter((_: any, i: number) => i !== index) })}><Trash2 size={14}/></button>
    </div>)}
    <button className="tm-add-item" disabled={disabled} onClick={() => onChange({ ...block, items: [...items, { id: idOf(), text: '', marks: '' }] })}><Plus size={15}/> லிஸ்ட் உருப்படி சேர்</button>
  </div>;
  const splitSep = String(block?.splitSeparator || '');
  const splitSeparatorControl = <label className="tm-list-style-control"><span>இடைக் குறியீடு</span><select value={splitSep} disabled={disabled} onChange={event => onChange({ ...block, splitSeparator: event.target.value })}><option value="">None</option><option value=":">:</option><option value="-">-</option><option value="=">=</option><option value="→">→</option></select></label>;
  return <div className="tm-structured-list">
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>{listStyleControl}{splitSeparatorControl}</div>
    <div className={`tm-split-list-heading ${hideMarks ? 'no-marks' : ''}`}><span>ஸ்பிளிட் லிஸ்ட்</span>{!hideMarks && <span>ஒவ்வொரு வரிக்கும் Mark</span>}</div>
    {items.map((item: any, index: number) => <div className="tm-split-entry" key={item.id || index}>
      <div className="tm-split-entry-heading"><span className="tm-option-letter" aria-hidden="true">{listMarker(listStyle, index)}</span><button className="tm-remove-item" aria-label="ஸ்பிளிட் லிஸ்ட் உருப்படியை நீக்கு" title="ஸ்பிளிட் லிஸ்ட் உருப்படியை நீக்கு" disabled={disabled || items.length <= 1} onClick={() => onChange({ ...block, items: items.filter((_: any, i: number) => i !== index) })}><Trash2 size={14}/></button></div>
      <div className={`tm-split-item ${splitSep ? 'has-sep' : ''} ${hideMarks ? 'no-marks' : ''}`}><textarea rows={1} className="tm-plain-list-input" value={item.left || ''} disabled={disabled} placeholder="இடது உரை" onChange={e => { fitTextareaToContent(e.target); onChange({ ...block, items: items.map((entry: any, i: number) => i === index ? { ...entry, left: e.target.value } : entry) }); }}/>{splitSep && <span className="tm-split-sep" aria-hidden="true">{splitSep}</span>}<textarea rows={1} className="tm-plain-list-input" value={item.right || ''} disabled={disabled} placeholder="வலது உரை" onChange={e => { fitTextareaToContent(e.target); onChange({ ...block, items: items.map((entry: any, i: number) => i === index ? { ...entry, right: e.target.value } : entry) }); }}/>{!hideMarks && <MarkInput ariaLabel={`வரிசை ${index + 1} Mark`} disabled={disabled} isError={missingMarkKeys?.has(`${keyPrefix}:split:${index}`)} value={item.marks ?? ''} onChange={marks => onChange({ ...block, items: items.map((entry: any, i: number) => i === index ? { ...entry, marks } : entry) })}/> }</div>
    </div>)}
    <button className="tm-add-item" disabled={disabled} onClick={() => onChange({ ...block, items: [...items, { id: idOf(), left: '', right: '', marks: '' }] })}><Plus size={15}/> ஸ்பிளிட் லிஸ்ட் உருப்படி சேர்</button>
  </div>;
}

function MCQEditor({ item, optionB = false, kind, disabled = false, onChange, onCopy, onPaste }: { item: BlueprintItem; optionB?: boolean; kind: 'single' | 'multi'; disabled?: boolean; onChange: (mc: MCData) => void; onCopy?: (text: string) => void; onPaste?: () => void }) {
  const mc = getMC(item, optionB);
  const selectedIds = mc.correctOptionIds || (mc.correctOptionId ? [mc.correctOptionId] : []);
  return <div className="tm-mcq-editor">
    <div className="tm-field-label" role="group" aria-label="வினா உரை"><RichTextEditor key={`${item.id}-${optionB ? 'b' : 'a'}-mcq-prompt`} pasteTarget="question" listIconsOnly enableTableAndImage value={mc.prompt || ''} disabled={disabled} placeholder="வினாவை எழுதவும்…" onChange={prompt => onChange({ ...mc, prompt })} onCopy={onCopy ? () => onCopy(mc.prompt || '') : undefined} onPaste={onPaste}/></div>
    <div className="tm-mcq-heading"><strong>{kind === 'single' ? 'பல்தேர்வு · ஒரே விடை' : 'சரியான கூற்றுகள் · பல விடைகள்'}</strong><span>{selectedIds.length} தேர்வு</span></div>
    {mc.options.map((option, index) => <div className={`tm-option-row ${selectedIds.includes(option.id) ? 'selected' : ''}`} key={option.id}>
      <span className="tm-option-letter">{formatLetter(index)}</span>
      <textarea rows={1} disabled={disabled} value={option.text} placeholder={`தேர்வு ${index + 1}`} onChange={e => { fitTextareaToContent(e.target); onChange({ ...mc, options: mc.options.map(o => o.id === option.id ? { ...o, text: e.target.value } : o) }); }}/>
      <label className="tm-option-correct" aria-label="சரியான விடை"><input type={kind === 'single' ? 'radio' : 'checkbox'} name={`correct-${item.id}-${optionB ? 'b' : 'a'}`} disabled={disabled} checked={kind === 'single' ? mc.correctOptionId === option.id : selectedIds.includes(option.id)} onChange={e => {
        if (kind === 'single') onChange({ ...mc, correctOptionId: e.target.checked ? option.id : '', correctOptionIds: e.target.checked ? [option.id] : [], selectionMode: 'single' });
        else {
          const ids = e.target.checked ? [...selectedIds, option.id] : selectedIds.filter(id => id !== option.id);
          onChange({ ...mc, correctOptionIds: ids, correctOptionId: ids[0] || '', selectionMode: 'multiple' });
        }
      }}/><span/></label>
    </div>)}
    <div className="tm-mcq-actions"><button className="tm-add-item" disabled={disabled} onClick={() => onChange({ ...mc, options: [...mc.options, { id: idOf(), text: '' }] })}><Plus size={15}/> தேர்வு சேர்</button>{mc.options.length > 2 && <button className="tm-remove-option" disabled={disabled} onClick={() => { const removed = mc.options[mc.options.length - 1]; const options = mc.options.slice(0, -1); const ids = selectedIds.filter(id => id !== removed.id); onChange({ ...mc, options, correctOptionId: mc.correctOptionId === removed.id ? (ids[0] || '') : mc.correctOptionId, correctOptionIds: ids }); }}>கடைசி தேர்வை நீக்கு</button>}</div>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginTop: '6px' }}>
      <div style={{ display: 'inline-flex', gap: '3px', background: '#e2e8f0', padding: '2px', borderRadius: '8px' }}>
        <button type="button" disabled={disabled} onClick={() => onChange({ ...mc, optionsPerLine: 1 })} style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '10px', fontWeight: 700, background: mc.optionsPerLine === 1 ? '#4f46e5' : 'transparent', color: mc.optionsPerLine === 1 ? '#ffffff' : '#475569', border: 'none', cursor: 'pointer', transition: 'background-color .15s, color .15s' }}>வரிக்கு 1 வீதம்</button>
        <button type="button" disabled={disabled} onClick={() => onChange({ ...mc, optionsPerLine: 2 })} style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '10px', fontWeight: 700, background: (mc.optionsPerLine || 2) === 2 ? '#4f46e5' : 'transparent', color: (mc.optionsPerLine || 2) === 2 ? '#ffffff' : '#475569', border: 'none', cursor: 'pointer', transition: 'background-color .15s, color .15s' }}>வரிக்கு 2 வீதம்</button>
      </div>
    </div>
  </div>;
}

function MatchEditor({ item, optionB = false, disabled = false, onChange, onCopy, onPaste }: { item: BlueprintItem; optionB?: boolean; disabled?: boolean; onChange: (m: MatchData) => void; onCopy?: (text: string) => void; onPaste?: () => void }) {
  const data = getMatch(item, optionB);
  const patchLeft = (id: string, text: string) => onChange({ ...data, leftItems: data.leftItems.map(row => row.id === id ? { ...row, text } : row) });
  const patchRight = (id: string, text: string) => onChange({ ...data, rightItems: data.rightItems.map(row => row.id === id ? { ...row, text } : row) });
  return <div className="tm-match-editor">
    <div className="tm-field-label" role="group" aria-label="வினா உரை"><span>வினா / வழிமுறை</span><RichTextEditor key={`${item.id}-${optionB ? 'b' : 'a'}-match-prompt`} pasteTarget="question" listIconsOnly enableTableAndImage value={data.prompt || ''} disabled={disabled} placeholder="பொருத்துக என்று வினாவை எழுதவும்…" onChange={prompt => onChange({ ...data, prompt })} onCopy={onCopy ? () => onCopy(data.prompt || '') : undefined} onPaste={onPaste}/></div>
    <div className="tm-match-labels"><span>பொருத்த வேண்டியவை</span><span>பொருத்தங்கள்</span></div>
    {Array.from({ length: Math.max(data.leftItems.length, data.rightItems.length) }, (_, i) => <div className="tm-match-row" key={data.leftItems[i]?.id || data.rightItems[i]?.id || i}>
      <div>{data.leftItems[i] && <textarea rows={1} disabled={disabled} value={data.leftItems[i].text} placeholder={`உருப்படி ${i + 1}`} onChange={e => patchLeft(data.leftItems[i].id, e.target.value)}/>}</div>
      <div>{data.rightItems[i] && <textarea rows={1} disabled={disabled} value={data.rightItems[i].text} placeholder={`பொருத்தம் ${i + 1}`} onChange={e => patchRight(data.rightItems[i].id, e.target.value)}/>}</div>
    </div>)}
    <div className="tm-match-actions"><button disabled={disabled} onClick={() => onChange({ ...data, leftItems: [...data.leftItems, { id: idOf(), text: '' }] })}><Plus size={14}/> இடது உரை சேர்</button><button disabled={disabled} onClick={() => onChange({ ...data, rightItems: [...data.rightItems, { id: idOf(), text: '' }] })}><Plus size={14}/> வலது உரை சேர்</button></div>
    <div className="tm-mapping-panel">
      <strong>விடை பொருத்தம்</strong>
      <p>ஒவ்வொரு உரைக்கும் சரியான பொருத்தத்தைத் தேர்வு செய்யவும்.</p>
      {(() => {
        const unmappedCount = data.leftItems.filter(left => !data.answerMappings.find(m => m.leftId === left.id && data.rightItems.some(r => r.id === m.rightId))).length;
        return unmappedCount > 0 ? (
          <div style={{ marginBottom: '8px', padding: '6px 10px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '11px', fontWeight: 700 }}>
            ⚠️ {unmappedCount} வரிசைக்கு பொருத்தம் தேர்வு செய்யப்படவில்லை.
          </div>
        ) : null;
      })()}
      {data.leftItems.map((left, index) => {
        const mappedRightId = data.answerMappings.find(m => m.leftId === left.id)?.rightId || '';
        const isMissing = !mappedRightId || !data.rightItems.some(r => r.id === mappedRightId);
        return (
          <label className="tm-mapping-row" key={left.id}>
            <span>{index + 1}. {left.text || 'வினா உரை'}</span>
            <select
              disabled={disabled}
              value={mappedRightId}
              style={isMissing ? { borderColor: '#ef4444', backgroundColor: '#fef2f2' } : undefined}
              onChange={e => onChange({ ...data, answerMappings: [...data.answerMappings.filter(m => m.leftId !== left.id), ...(e.target.value ? [{ leftId: left.id, rightId: e.target.value }] : [])] })}
            >
              <option value="">பொருத்தம் தேர்வு செய்க</option>
              {data.rightItems.map((right, i) => <option key={right.id} value={right.id}>{formatLetter(i)}) {right.text || `பொருத்தம் ${i + 1}`}</option>)}
            </select>
          </label>
        );
      })}
    </div>
  </div>;
}

function isQuestionMetaComplete(item: BlueprintItem, optionB = false): boolean {
  const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
  const time = optionB ? item.timeB : item.time;
  const type = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
  const cognitive = optionB ? (item.cognitiveProcessB || item.cognitiveProcess) : item.cognitiveProcess;
  const discourse = optionB ? item.discourseIdB : item.discourseId;
  return !!type && isFormatAllowedForMarks(type, marks) && Number(marks) > 0 && Number(time) > 0 && !!cognitive && (!discourseRequired(marks) || !!discourse);
}

function isItemComplete(item: BlueprintItem, discourses?: Discourse[], subject?: string): boolean {
  if (!isQuestionMetaComplete(item) || (item.hasInternalChoice && !isQuestionMetaComplete(item, true))) return false;
  const validateDiscourse = (optionB: boolean) => {
    const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
    const id = optionB ? item.discourseIdB : item.discourseId;
    return !discourseRequired(marks) || (!!id && (!discourses || !subject || discourses.some(d => d.id === id && d.subject === subject && Number(d.marks) === Number(marks))));
  };
  if (!validateDiscourse(false) || (item.hasInternalChoice && !validateDiscourse(true))) return false;

  const validateOption = (optionB: boolean) => {
    if (getQuestionTextValidationErrorsForSide(item, optionB).length > 0) return false;
    const format = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
    const text = optionB ? item.questionTextB : item.questionText;
    const answer = optionB ? item.answerTextB : item.answerText;
    const discourseId = optionB ? item.discourseIdB : item.discourseId;
    const prompt = optionB ? item.answerPromptB : item.answerPrompt;
    const mode = optionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
    const questionContent = optionB ? item.questionContentB : item.questionContent;
    if (!isNonEmpty(text)) return false;

    if (isSR1(format)) {
      const mc = getMC(item, optionB);
      const isMulti = mode === 'choose_statements' || mc.selectionMode === 'multiple';
      if (isMulti) {
        const correctIds = (mc.correctOptionIds || []).filter(id => mc.options.some(option => option.id === id));
        return isNonEmpty(mc.prompt) && mc.options.length >= 2 && mc.options.every(o => isNonEmpty(o.text)) && correctIds.length >= 2;
      }
      return isNonEmpty(mc.prompt) && mc.options.length >= 2 && mc.options.every(o => isNonEmpty(o.text)) && !!mc.correctOptionId;
    }
    if (isSR2(format)) {
      const questionMode = mode || (questionContent?.type === 'match_pairs' ? 'match_pairs' : 'choose_statements');
      if (questionMode === 'match_pairs') {
        const match = getMatch(item, optionB);
        return isNonEmpty(match.prompt) && match.leftItems.length >= 2 && match.rightItems.length >= 2 && match.leftItems.every(r => isNonEmpty(r.text)) && match.rightItems.every(r => isNonEmpty(r.text)) && match.leftItems.every(r => !!match.answerMappings.find(a => a.leftId === r.id)?.rightId);
      }
      const mc = getMC(item, optionB);
      const correctIds = (mc.correctOptionIds || []).filter(id => mc.options.some(option => option.id === id));
      return isNonEmpty(mc.prompt) && mc.options.length >= 2 && mc.options.every(o => isNonEmpty(o.text)) && correctIds.length >= 2;
    }
    if (questionContent?.type === 'word_sun') {
      const sun = questionContent.wordSun;
      if (!sun || !isNonEmpty(sun.prompt) || !isNonEmpty(sun.centerText) || sun.nodes.length < 3 || !sun.nodes.every(node => node.isBlank || isNonEmpty(node.text))) return false;
      const blankCount = sun.nodes.filter(node => node.isBlank).length;
      const answerBlocks = optionB ? item.answerBlocksB : item.answerBlocks;
      const answerMode = optionB ? item.mobileAnswerModeB : item.mobileAnswerMode;
      const listBlock = answerBlocks?.find((block: any) => block.type === 'list');
      if (blankCount > 0 && (answerMode || 'list') === 'list' && listBlock) {
        return (listBlock.items || []).length >= blankCount && listBlock.items.slice(0, blankCount).every((entry: any) => isNonEmpty(entry.text));
      }
      return isNonEmpty(answer) || !!discourseId;
    }
    if (questionContent?.type === 'profile_table') {
      const table = questionContent.profileTable;
      if (!table || table.rows.length === 0 || !table.rows.every(row => isNonEmpty(row.label) && isNonEmpty(row.value))) return false;
      const answerBlocks = optionB ? item.answerBlocksB : item.answerBlocks;
      const answerMode = optionB ? item.mobileAnswerModeB : item.mobileAnswerMode;
      const answerTable = answerBlocks?.find((block: any) => block.type === 'table');
      if ((answerMode || 'table') === 'table' && answerTable) {
        return (answerTable.tableRows || []).length >= table.rows.length && answerTable.tableRows.slice(0, table.rows.length).every((row: string[]) => isNonEmpty(row[1]));
      }
      return isNonEmpty(answer) || !!discourseId;
    }
    const marks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 0;
    const isThreeToSix = marks >= 3 && marks <= 6;
    const answerInputEnabled = !isThreeToSix || !!(optionB ? (item.enableWriteContentB || item.enableInputAnswerB) : (item.enableWriteContent || item.enableInputAnswer));
    if (!answerInputEnabled) return true;
    const answerBlocks = optionB ? item.answerBlocksB : item.answerBlocks;
    const hasBlockAnswer = !!answerBlocks?.some((b: any) =>
      isNonEmpty(b?.content) ||
      !!b?.imageUrl ||
      !!b?.items?.some((entry: any) => isNonEmpty(entry?.text) || isNonEmpty(entry?.left) || isNonEmpty(entry?.right)) ||
      !!b?.tableRows?.some((row: any[]) => row.some(cell => isNonEmpty(cell)))
    );
    const answerEntered = isThreeToSix
      ? (isNonEmpty(answer) || hasBlockAnswer)
      : (isNonEmpty(answer) || hasBlockAnswer || !!discourseId);
    const titleOk = marks < 2 || !!discourseId || isNonEmpty(prompt);
    return answerEntered && titleOk;
  };

  return validateOption(false) && (!item.hasInternalChoice || validateOption(true));
}

export interface AdminNativeQuestionEditorProps {
  blueprint: Blueprint;
  curriculum: Curriculum;
  paperType?: QuestionPaperType;
  discourses: Discourse[];
  onUpdateItemField: (id: string, field: keyof BlueprintItem | Partial<BlueprintItem>, value?: any) => void;
  onSave?: () => Promise<void> | void;
  onConfirmAnswerKey?: () => Promise<void> | void;
  onBack?: () => void;
  isSaving?: boolean;
}

export const AdminNativeQuestionEditor: React.FC<AdminNativeQuestionEditorProps> = ({
  blueprint,
  curriculum,
  paperType: currentPaperType,
  discourses,
  onUpdateItemField,
  onSave,
  onConfirmAnswerKey,
  onBack,
  isSaving = false,
}) => {
  const mobileRootRef = useRef<HTMLDivElement>(null);
  const questionPickerRef = useRef<HTMLDivElement>(null);
  const sortedItems = useMemo(
    () => sortBlueprintItems(blueprint.items, curriculum, currentPaperType),
    [blueprint.items, curriculum, currentPaperType]
  );
  const [activeQuestionId, setActiveQuestionId] = useState<string>(() => sortedItems[0]?.id || '');
  const [showInfo, setShowInfo] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [spellBusy, setSpellBusy] = useState(false);
  const [spellTarget, setSpellTarget] = useState<SpellTarget>('question');
  const [spellIssues, setSpellIssues] = useState<QuestionReviewSuggestion[]>([]);
  const [highlightMissingMarkKeys, setHighlightMissingMarkKeys] = useState<Set<string>>(new Set());
  const formatDraftCacheRef = useRef<Record<string, Partial<BlueprintItem>>>({});
  const [hasPendingEdits, setHasPendingEdits] = useState(false);
  const [autoFillEnabledByKey, setAutoFillEnabledByKey] = useState<Record<string, boolean>>({});
  const [autoFillBusyKey, setAutoFillBusyKey] = useState<string | null>(null);
  const autoFillTimerRef = useRef<number | null>(null);

  const getAutoKey = (itemId: string, optionB: boolean) => `${itemId}:${optionB ? 'b' : 'a'}`;
  const isAutoEnabled = (itemId: string, optionB: boolean) => !!autoFillEnabledByKey[getAutoKey(itemId, optionB)];

  useEffect(() => {
    return () => {
      if (autoFillTimerRef.current) window.clearTimeout(autoFillTimerRef.current);
    };
  }, []);

  const runAutoFillForSide = async (
    item: BlueprintItem,
    optionB: boolean,
    overrides?: { questionText?: string; layout?: string }
  ) => {
    const key = getAutoKey(item.id, optionB);
    const dId = optionB ? item.discourseIdB : item.discourseId;
    const dName = discourses.find(d => d.id === dId)?.name;
    await executeQpAutoFill({
      item,
      optionB,
      blueprint,
      questionTextOverride: overrides?.questionText,
      layoutOverride: overrides?.layout,
      discourseId: dId,
      discourseName: dName,
      updateItem,
      setBusy: busy => setAutoFillBusyKey(busy ? key : null)
    });
  };

  const runAutoAnswerForSide = async (item: BlueprintItem, optionB: boolean) => {
    const key = `ans:${getAutoKey(item.id, optionB)}`;
    const dId = optionB ? item.discourseIdB : item.discourseId;
    const dName = discourses.find(d => d.id === dId)?.name;
    await executeQpAutoFill({
      item,
      optionB,
      blueprint,
      discourseId: dId,
      discourseName: dName,
      mode: 'answer-only',
      updateItem,
      setBusy: busy => setAutoFillBusyKey(busy ? key : null)
    });
  };

  const scheduleAutoFill = (item: BlueprintItem, optionB: boolean, questionText: string) => {
    if (autoFillTimerRef.current) window.clearTimeout(autoFillTimerRef.current);
    const plain = stripHtmlPlain(questionText);
    if (plain.length < 8) return;
    autoFillTimerRef.current = window.setTimeout(() => {
      void runAutoFillForSide(item, optionB, { questionText });
    }, 1200);
  };

  const toggleAutoMode = (item: BlueprintItem, optionB: boolean) => {
    const key = getAutoKey(item.id, optionB);
    const next = !autoFillEnabledByKey[key];
    setAutoFillEnabledByKey(prev => ({ ...prev, [key]: next }));
    if (next) {
      const text = optionB
        ? (item.questionPromptB || stripHtmlPlain(item.questionTextB))
        : (item.questionPrompt || stripHtmlPlain(item.questionText));
      if (text.trim()) {
        void runAutoFillForSide(item, optionB, { questionText: text });
      }
    } else if (autoFillTimerRef.current) {
      window.clearTimeout(autoFillTimerRef.current);
      autoFillTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (sortedItems.length > 0 && !sortedItems.some(i => i.id === activeQuestionId)) {
      setActiveQuestionId(sortedItems[0].id);
    }
  }, [sortedItems, activeQuestionId]);

  const activeItem = useMemo(
    () => sortedItems.find(i => i.id === activeQuestionId) || sortedItems[0] || null,
    [sortedItems, activeQuestionId]
  );
  const activeIndex = activeItem ? sortedItems.findIndex(i => i.id === activeItem.id) : -1;
  const previousQuestion = activeIndex > 0 ? sortedItems[activeIndex - 1] : null;
  const nextQuestion = activeIndex >= 0 && activeIndex < sortedItems.length - 1 ? sortedItems[activeIndex + 1] : null;

  useEffect(() => {
    scheduleAllTextareasFit(mobileRootRef.current);
  }, [activeQuestionId]);

  useEffect(() => {
    if (!activeItem) return;
    const centerActive = () => {
      const picker = questionPickerRef.current;
      const card = picker?.querySelector<HTMLButtonElement>('button.active');
      if (!picker || !card) return;
      const pickerRect = picker.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const centeredLeft = picker.scrollLeft + cardRect.left - pickerRect.left - (picker.clientWidth - card.clientWidth) / 2;
      picker.scrollTo({ left: Math.max(0, centeredLeft), behavior: 'smooth' });
    };
    const frame = window.requestAnimationFrame(centerActive);
    const timer = window.setTimeout(centerActive, 80);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [activeItem?.id]);

  const completedCount = blueprint.items.filter(item => isItemComplete(item, discourses, blueprint.subject)).length;
  const questionMetaReady = activeItem ? isQuestionMetaComplete(activeItem) : false;
  const questionMetaBReady = activeItem ? isQuestionMetaComplete(activeItem, true) : false;
  const activeQuestionComplete = useMemo(
    () => (activeItem ? isItemComplete(activeItem, discourses, blueprint.subject) : false),
    [activeItem, discourses, blueprint.subject]
  );

  const getMissingAnswerMarkKeys = (item: BlueprintItem): Set<string> => {
    const missing = new Set<string>();
    const hasText = (v: unknown) => stripHtml(String(v ?? '')).trim().length > 0;
    const isEmptyMark = (v: unknown) => v === undefined || v === null || String(v).trim() === '';
    const options = item.hasInternalChoice ? [false, true] : [false];
    for (const optionB of options) {
      const keyPrefix = optionB ? 'b' : 'a';
      const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
      const isThreeToSix = Number(marks) >= 3 && Number(marks) <= 6;
      const answerFormatEnabled = !isThreeToSix || !!(optionB ? item.enableWriteContentB : item.enableWriteContent);
      if (!answerFormatEnabled) continue;
      const mode = defaultAnswerMode(item, optionB);
      const blocks = optionB ? item.answerBlocksB : item.answerBlocks;
      const block = blocks?.find((entry: any) => entry.type === mode);
      if (mode === 'paragraph') {
        const pBlocks = (blocks || []).filter((entry: any) => entry.type === 'paragraph');
        if (pBlocks.length > 1) {
          pBlocks.forEach((pBlock: any, pIdx: number) => {
            if (hasText(pBlock.content) && isEmptyMark(pBlock.marksInput ?? pBlock.marks)) {
              missing.add(`${keyPrefix}:para:${pIdx}`);
            }
          });
        } else {
          const textVal = block?.content || (optionB ? item.answerTextB : item.answerText) || '';
          if (hasText(textVal) && isEmptyMark(block?.marksInput ?? block?.marks)) {
            missing.add(`${keyPrefix}:para:0`);
          }
        }
      } else if (mode === 'list') {
        (block?.items || []).forEach((entry: any, idx: number) => {
          if (hasText(entry.text) && isEmptyMark(entry.marks)) missing.add(`${keyPrefix}:list:${idx}`);
        });
      } else if (mode === 'split_list') {
        (block?.items || []).forEach((entry: any, idx: number) => {
          if ((hasText(entry.left) || hasText(entry.right)) && isEmptyMark(entry.marks)) missing.add(`${keyPrefix}:split:${idx}`);
        });
      } else if (mode === 'table') {
        const rows = block?.tableRows || [];
        const rowMarks = block?.rowMarks || [];
        rows.forEach((row: string[], ri: number) => {
          if (row.some(cell => hasText(cell)) && isEmptyMark(rowMarks[ri])) missing.add(`${keyPrefix}:table:${ri}`);
        });
      }
    }
    return missing;
  };

  const updateItem = (id: string, patch: Partial<BlueprintItem>) => {
    setHasPendingEdits(true);
    onUpdateItemField(id, patch);
  };

  const syncMC = (item: BlueprintItem, mc: MCData, type: 'single' | 'multi', optionB = false) => {
    const ids = (mc.correctOptionIds || []).filter(id => mc.options.some(o => o.id === id));
    const correctId = type === 'single' ? (mc.correctOptionId || ids[0] || '') : (ids[0] || '');
    const selectedIds = type === 'single' ? (correctId ? [correctId] : []) : ids;
    const correctOptions = mc.options.filter(option => selectedIds.includes(option.id));
    const existingBlocks = (optionB ? item.answerBlocksB : item.answerBlocks) || [];
    const existingListBlock = existingBlocks.find((b: any) => b.type === 'list');
    const itemTotalMarks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 1;
    const formatSplitMark = (total: number, count: number): string => {
      if (count <= 0) return '1';
      const per = total / count;
      const whole = Math.floor(per);
      const frac = per - whole;
      if (Math.abs(frac - 0.5) < 0.01) return whole > 0 ? `${whole}½` : '½';
      return Number.isInteger(per) ? String(per) : String(Number(per.toFixed(2)));
    };
    const splitMarkStr = formatSplitMark(itemTotalMarks, correctOptions.length);
    const answerBlocks = type === 'multi'
      ? [{
          id: `mcq-answer-${optionB ? 'b-' : ''}list`,
          type: 'list' as const,
          listStyle: existingListBlock?.listStyle || ('none' as const),
          items: correctOptions.map((o, index) => {
            const line = `${formatLetter(mc.options.findIndex(v => v.id === o.id))}) ${o.text}`;
            return {
              id: o.id || `mcq-opt-${index}`,
              text: line,
              marks: splitMarkStr,
            };
          }),
        }]
      : undefined;
    const answer = type === 'multi' && answerBlocks
      ? (answerBlocks[0].items.length > 0 ? convertAnswerBlocksToHtml(answerBlocks) : '')
      : correctOptions.map(o => `${formatLetter(mc.options.findIndex(v => v.id === o.id))}) ${o.text}`).join('\n');
    const resolvedAnswerBlocks = type === 'single'
      ? (correctOptions.length > 0
          ? [{
              id: `mcq-answer-${optionB ? 'b-' : ''}single`,
              type: 'paragraph' as const,
              content: answer,
              textAlign: 'left' as const,
              marks: itemTotalMarks,
              marksInput: String(itemTotalMarks),
            }]
          : undefined)
      : answerBlocks;
    const content: StructuredQuestionContent = { type: 'multiple_choice', multipleChoice: { ...mc, correctOptionId: correctId, correctOptionIds: selectedIds, selectionMode: type === 'single' ? 'single' : 'multiple' } };
    const textField = optionB ? 'questionTextB' : 'questionText';
    const contentField = optionB ? 'questionContentB' : 'questionContent';
    const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
    const answerField = optionB ? 'answerTextB' : 'answerText';
    const answerPromptField = optionB ? 'answerPromptB' : 'answerPrompt';
    const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
    const enableField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
    const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
    const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
    const oldQuestionText = optionB ? item.questionTextB : item.questionText;
    const oldAnswerPrompt = optionB ? item.answerPromptB : item.answerPrompt;
    const nextAnswerPrompt = isSR1(optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat)
      ? ''
      : type === 'multi'
        ? 'சரியான கூற்று'
        : (!oldAnswerPrompt || oldAnswerPrompt === oldQuestionText ? mc.prompt : oldAnswerPrompt);
    const singleAnswerHtml = correctOptions.length > 0
      ? `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;width:100%;"><div style="flex-grow:1;text-align:left;min-width:0;">${htmlEscape(answer)}</div><div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;padding-right:4px;white-space:nowrap;">${formatSplitMark(itemTotalMarks, 1)}</div></div>`
      : '';
    const finalAnswerHtml = type === 'single' ? singleAnswerHtml : answer;
    const patch: Partial<BlueprintItem> = {
      [textField]: mc.prompt,
      [contentField]: content,
      [answerField]: finalAnswerHtml,
      [answerPromptField]: nextAnswerPrompt,
      [enableField]: true,
      [enableWriteField]: true,
      [modeField]: type === 'single' ? 'multiple_choice' : 'choose_statements',
      [answerModeField]: type === 'multi' ? 'list' : 'paragraph',
      [answerBlocksField]: resolvedAnswerBlocks
    };
    updateItem(item.id, patch);
  };

  const syncMatch = (item: BlueprintItem, match: MatchData, optionB = false) => {
    const lines = match.leftItems.map((left, i) => {
      const mapping = match.answerMappings.find(m => m.leftId === left.id);
      const rightIdx = match.rightItems.findIndex(right => right.id === mapping?.rightId);
      if (rightIdx < 0) return '';
      const leftLabel = matchLabelText(match.leftLabelStyle || '1', i);
      const rightLabel = matchLabelText(match.rightLabelStyle || 'ta', rightIdx);
      return `${leftLabel} ${left.text} - ${rightLabel} ${match.rightItems[rightIdx].text}`;
    }).filter(Boolean);
    const content: StructuredQuestionContent = { type: 'match_pairs', matchPairs: match };
    const nextAnswerPrompt = 'பொருத்துக';
    updateItem(item.id, optionB
      ? { questionTextB: match.prompt, questionContentB: content, answerTextB: lines.join('\n'), answerPromptB: nextAnswerPrompt, answerBlocksB: undefined, mobileAnswerModeB: 'list', mobileQuestionModeB: 'match_pairs', enableInputAnswerB: true }
      : { questionText: match.prompt, questionContent: content, answerText: lines.join('\n'), answerPrompt: nextAnswerPrompt, answerBlocks: undefined, mobileAnswerMode: 'list', mobileQuestionMode: 'match_pairs', enableInputAnswer: true });
  };

  const structuredQuestionAnswerPatch = (content: StructuredQuestionContent, optionB = false): Partial<BlueprintItem> => {
    if (!activeItem) return {};
    if (content.type === 'word_sun' && content.wordSun) {
      const wordSunPatch = buildWordSunAnswerPatch(
        { ...activeItem, ...(optionB ? { questionContentB: content } : { questionContent: content }) },
        optionB
      );
      if (!wordSunPatch) return {};
      const manualTitle = ((optionB ? activeItem.answerPromptB : activeItem.answerPrompt) || '').trim();
      if (manualTitle) delete (wordSunPatch as any)[optionB ? 'answerPromptB' : 'answerPrompt'];
      return wordSunPatch;
    }
    if (content.type === 'profile_table' && content.profileTable) {
      const existingBlocks = (optionB ? activeItem?.answerBlocksB : activeItem?.answerBlocks) || [];
      const prevParagraph = existingBlocks.find((b: any) => b.type === 'paragraph');
      const filledRows = (content.profileTable.rows || [])
        .map(row => [String(row.label || '').trim(), String(row.value || '').trim()])
        .filter(([, value]) => value.length > 0);
      const nameRow = filledRows.find(([label]) => /பெயர்/i.test(label));
      const personName = nameRow?.[1] || '';
      const currentPrompt = ((optionB ? activeItem.answerPromptB : activeItem.answerPrompt) || '').trim();
      const shouldUpdateTitle = !currentPrompt || currentPrompt.endsWith('- வாழ்க்கைக் குறிப்பு');
      const nextTitle = personName ? `${personName} - வாழ்க்கைக் குறிப்பு` : '';
      const answerContent = prevParagraph?.content || '';
      const answerBlock = {
        id: prevParagraph?.id || `profile-answer-${optionB ? 'b-' : ''}${activeItem?.id || 'new'}`,
        type: 'paragraph' as const,
        content: answerContent,
        textAlign: 'left' as const,
        ...(prevParagraph?.marks !== undefined ? { marks: prevParagraph.marks } : {}),
        ...(prevParagraph?.marksInput !== undefined ? { marksInput: prevParagraph.marksInput } : {}),
      };
      return optionB
        ? { answerTextB: answerContent, answerBlocksB: [answerBlock], mobileAnswerModeB: 'paragraph', enableInputAnswerB: true, enableWriteContentB: true, ...(shouldUpdateTitle ? { answerPromptB: nextTitle } : {}) }
        : { answerText: answerContent, answerBlocks: [answerBlock], mobileAnswerMode: 'paragraph', enableInputAnswer: true, enableWriteContent: true, ...(shouldUpdateTitle ? { answerPrompt: nextTitle } : {}) };
    }
    return {};
  };

  const currentAnswerText = activeItem ? (activeItem.mobileAnswerMode === 'table'
    ? (((activeItem.answerBlocks?.find((block: any) => block.type === 'table')?.tableRows as string[][] | undefined) || []).map(row => row.join('\t')).join('\n'))
    : stripHtml(activeItem.answerText)) : '';
  const currentAnswerTextB = activeItem ? (activeItem.mobileAnswerModeB === 'table'
    ? (((activeItem.answerBlocksB?.find((block: any) => block.type === 'table')?.tableRows as string[][] | undefined) || []).map(row => row.join('\t')).join('\n'))
    : stripHtml(activeItem.answerTextB)) : '';

  const setAnswerMode = (optionB: boolean, mode: ContentMode) => {
    if (!activeItem) return;
    const currentBlocks = optionB ? activeItem.answerBlocksB : activeItem.answerBlocks;
    const currentMode = defaultAnswerMode(activeItem, optionB);
    if (currentMode === mode) return;
    let block = currentBlocks?.find((entry: any) => entry.type === mode);
    if (!block) {
      block = emptyContentBlock(mode);
      const rawText = optionB ? currentAnswerTextB : currentAnswerText;
      if (mode === 'paragraph') block.content = rawText;
      if (mode === 'table') {
        const questionContent = optionB ? activeItem.questionContentB : activeItem.questionContent;
        const rows = questionContent?.type === 'profile_table'
          ? questionContent.profileTable?.rows.map(row => [row.label, '']) || [['', ''], ['', '']]
          : rawText.trim() ? rawText.split('\n').map(line => line.includes('\t') ? line.split('\t') : [line, '']) : [['', ''], ['', '']];
        block.tableRows = rows;
        block.rowMarks = rows.map(() => '');
        block.columnWidths = Array(Math.max(1, ...rows.map(row => row.length))).fill(Math.floor(100 / Math.max(1, ...rows.map(row => row.length))));
      }
      if (mode === 'list' && rawText.trim()) {
        block.items = rawText.split('\n').map((line: string) => ({ id: idOf(), text: line.replace(/^\s*(?:\d+|[அஆஇஈஉஊஎஏஐஒஓஔ]|[A-H])[).]\s*/, ''), marks: '' }));
        block.listStyle = 'none';
      }
      if (mode === 'split_list' && rawText.trim()) {
        block.items = rawText.split('\n').map((line: string) => {
          const divider = line.includes('\t') ? '\t' : (line.includes(' — ') ? ' — ' : null);
          const parts = divider ? line.split(divider) : [line, ''];
          return { id: idOf(), left: parts[0] || '', right: parts.slice(1).join(divider || '') || '', marks: '' };
        });
      }
    }
    const html = blockHTML(block, mode);
    if (optionB) updateItem(activeItem.id, { mobileAnswerModeB: mode, answerBlocksB: [block], answerTextB: html, enableInputAnswerB: true });
    else updateItem(activeItem.id, { mobileAnswerMode: mode, answerBlocks: [block], answerText: html, enableInputAnswer: true });
  };

  const updateAnswerBlock = (optionB: boolean, block: any) => {
    if (!activeItem) return;
    const mode = defaultAnswerMode(activeItem, optionB);
    const html = blockHTML(block, mode);
    if (optionB) updateItem(activeItem.id, { mobileAnswerModeB: mode, answerBlocksB: [block], answerTextB: html, enableInputAnswerB: true });
    else updateItem(activeItem.id, { mobileAnswerMode: mode, answerBlocks: [block], answerText: html, enableInputAnswer: true });
  };

  const setQuestionTextMode = (optionB: boolean, mode: ContentMode) => {
    if (!activeItem) return;
    const text = optionB ? (activeItem.questionPromptB ?? stripHtml(activeItem.questionTextB)) : (activeItem.questionPrompt ?? stripHtml(activeItem.questionText));
    const oldMode = optionB ? activeItem.mobileQuestionTextModeB : activeItem.mobileQuestionTextMode;
    if (oldMode === mode) return;
    const currentBlocks = optionB ? activeItem.questionBlocksB : activeItem.questionBlocks;
    const block = currentBlocks?.find((entry: any) => entry.type === mode) || emptyContentBlock(mode);
    const prompt = text || '';
    const html = `${prompt ? `<p>${prompt}</p>` : ''}${blockHTML(block, mode, false)}`;
    updateItem(activeItem.id, optionB ? { mobileQuestionTextModeB: mode, questionPromptB: prompt, questionBlocksB: [block], questionTextB: html } : { mobileQuestionTextMode: mode, questionPrompt: prompt, questionBlocks: [block], questionText: html });
  };

  const updateQuestionBlock = (optionB: boolean, block: any) => {
    if (!activeItem) return;
    const mode = (optionB ? activeItem.mobileQuestionTextModeB : activeItem.mobileQuestionTextMode) || 'paragraph';
    const prompt = optionB ? activeItem.questionPromptB || '' : activeItem.questionPrompt || '';
    const html = mode === 'paragraph' ? blockHTML(block, mode, false) : `${prompt ? `<p>${prompt}</p>` : ''}${blockHTML(block, mode, false)}`;
    updateItem(activeItem.id, optionB ? { questionBlocksB: [block], questionTextB: html } : { questionBlocks: [block], questionText: html });
  };

  const setQuestionText = (optionB: boolean, value: string) => {
    if (!activeItem) return;
    const mode = optionB ? activeItem.mobileQuestionTextModeB || 'paragraph' : activeItem.mobileQuestionTextMode || 'paragraph';
    const blocks = optionB ? activeItem.questionBlocksB : activeItem.questionBlocks;
    const block = blocks?.find((entry: any) => entry.type === mode) || emptyContentBlock(mode);
    if (mode === 'paragraph') block.content = value;
    const html = mode === 'paragraph' ? blockHTML(block, mode, false) : `${value ? `<p>${value}</p>` : ''}${blockHTML(block, mode, false)}`;
    if (optionB) {
      const basePatch: Partial<BlueprintItem> = { questionPromptB: value, questionTextB: html, questionBlocksB: [block] };
      if (isAutoEnabled(activeItem.id, true)) {
        const local = applyLocalAutoDetection({ ...activeItem, ...basePatch }, value, true);
        if (local) Object.assign(basePatch, local);
        scheduleAutoFill({ ...activeItem, ...basePatch }, true, value);
      }
      updateItem(activeItem.id, basePatch);
      return;
    }
    const patch: Partial<BlueprintItem> = { questionPrompt: value, questionText: html, questionBlocks: [block] };
    if (activeItem.questionContent?.type === 'multiple_choice') patch.questionContent = { ...activeItem.questionContent, multipleChoice: { ...activeItem.questionContent.multipleChoice!, prompt: value } };
    if (activeItem.questionContent?.type === 'match_pairs') patch.questionContent = { ...activeItem.questionContent, matchPairs: { ...activeItem.questionContent.matchPairs!, prompt: value } };
    if (isSR2(activeItem.itemFormat) && activeItem.mobileQuestionMode === 'choose_statements' && (!activeItem.answerPrompt || activeItem.answerPrompt === activeItem.questionText)) patch.answerPrompt = stripHtml(value);
    if (isAutoEnabled(activeItem.id, false)) {
      const local = applyLocalAutoDetection({ ...activeItem, ...patch }, value, false);
      if (local) Object.assign(patch, local);
      scheduleAutoFill({ ...activeItem, ...patch }, false, value);
    }
    updateItem(activeItem.id, patch);
  };

  const updateMC = (item: BlueprintItem, patch: Partial<MCData>, kind: 'single' | 'multi', optionB = false) => {
    const current = getMC(item, optionB);
    const next: MCData = { ...current, ...patch };
    if (patch.prompt !== undefined && isAutoEnabled(item.id, optionB)) {
      const parsed = parseQuestionOptionsFromText(stripHtmlPlain(patch.prompt));
      if (parsed && parsed.options.length >= 2) {
        const mcOpts = parsed.options.map(text => ({ id: idOf(), text }));
        const correctOpt = parsed.correctIndex >= 0 && parsed.correctIndex < mcOpts.length ? mcOpts[parsed.correctIndex] : undefined;
        next.prompt = parsed.prompt;
        next.options = mcOpts;
        if (correctOpt) {
          next.correctOptionId = correctOpt.id;
          next.correctOptionIds = [correctOpt.id];
        }
      }
    }
    syncMC(item, next, kind, optionB);
  };

  const runSpelling = async (target: SpellTarget) => {
    if (!activeItem) return;
    const source = target === 'question'
      ? stripHtml(activeItem.questionPrompt ?? activeItem.questionText)
      : currentAnswerText;
    if (!source.trim()) {
      await Swal.fire({ title: 'உரை இல்லை', text: target === 'question' ? 'முதலில் வினாவை உள்ளிடவும்.' : 'முதலில் விடையை உள்ளிடவும்.', icon: 'info', confirmButtonText: 'சரி' });
      return;
    }
    setSpellTarget(target);
    setSpellBusy(true);
    try {
      const review = await reviewQuestionWithGemini(target === 'question'
        ? { questionText: source, marks: activeItem.marksPerQuestion, time: activeItem.time }
        : { answerText: source, marks: activeItem.marksPerQuestion, time: activeItem.time });
      const issues = review.suggestions.filter(issue => issue.type === 'spelling');
      setSpellIssues(issues);
      if (!issues.length) {
        await Swal.fire({ title: 'பிழைகள் இல்லை', text: 'Gemini ஆய்வில் எழுத்துப்பிழை காணப்படவில்லை.', icon: 'success', timer: 1500, showConfirmButton: false });
      }
    } catch (error) {
      await Swal.fire({ title: 'சொல் சரிபார்ப்பு தோல்வி', text: error instanceof Error ? error.message : 'Gemini அமைப்பில் API key-ஐச் சேர்த்து மீண்டும் முயற்சிக்கவும்.', icon: 'error', confirmButtonText: 'சரி' });
    } finally { setSpellBusy(false); }
  };

  const applyReviewSuggestion = (suggestion: QuestionReviewSuggestion) => {
    if (!activeItem) return;
    const replacePlain = (source: string) => {
      const index = source.indexOf(suggestion.original);
      return index < 0 ? null : `${source.slice(0, index)}${suggestion.suggestion}${source.slice(index + suggestion.original.length)}`;
    };
    const field = suggestion.field;
    if (field === 'questionText' || field === 'questionTextB') {
      const optionB = field === 'questionTextB';
      const source = optionB
        ? (activeItem.questionPromptB ?? stripHtml(activeItem.questionTextB))
        : (activeItem.questionPrompt ?? stripHtml(activeItem.questionText));
      const value = replaceFirstHtmlText(source, suggestion.original, suggestion.suggestion);
      if (value === null) {
        void Swal.fire({ title: 'உரை மாறியுள்ளது', text: 'இந்த பரிந்துரைக்கான சொல் உரையில் இல்லை. மீண்டும் Gemini ஆய்வு செய்யவும்.', icon: 'info', confirmButtonText: 'சரி' });
        return;
      }
      setQuestionText(optionB, value);
    } else if (field === 'answerText' || field === 'answerTextB') {
      const optionB = field === 'answerTextB';
      const mode = (optionB ? activeItem.mobileAnswerModeB : activeItem.mobileAnswerMode) || 'paragraph';
      const sourceBlocks = optionB ? activeItem.answerBlocksB : activeItem.answerBlocks;
      const block = sourceBlocks?.find((entry: any) => entry.type === mode) || emptyContentBlock(mode);
      let applied = false;
      if (mode === 'paragraph') {
        const source = optionB ? activeItem.answerTextB || '' : activeItem.answerText || '';
        const content = replaceFirstHtmlText(source, suggestion.original, suggestion.suggestion);
        if (content !== null) {
          updateAnswerBlock(optionB, { ...block, content });
          applied = true;
        }
      } else if (mode === 'table') {
        const tableRows = ((block.tableRows as string[][] | undefined) || []).map(row => [...row]);
        outer: for (let rowIndex = 0; rowIndex < tableRows.length; rowIndex++) {
          for (let cellIndex = 0; cellIndex < tableRows[rowIndex].length; cellIndex++) {
            const next = replacePlain(tableRows[rowIndex][cellIndex]);
            if (next !== null) { tableRows[rowIndex][cellIndex] = next; applied = true; break outer; }
          }
        }
        if (applied) updateAnswerBlock(optionB, { ...block, tableRows });
      } else {
        const items = (block.items || []).map((item: any) => ({ ...item }));
        outer: for (const item of items) {
          for (const key of (mode === 'split_list' ? ['left', 'right'] : ['text'])) {
            const next = replacePlain(String(item[key] || ''));
            if (next !== null) { item[key] = next; applied = true; break outer; }
          }
        }
        if (applied) updateAnswerBlock(optionB, { ...block, items });
      }
      if (!applied) {
        void Swal.fire({ title: 'உரை மாறியுள்ளது', text: 'இந்த பரிந்துரைக்கான சொல் விடையில் இல்லை. மீண்டும் Gemini ஆய்வு செய்யவும்.', icon: 'info', confirmButtonText: 'சரி' });
        return;
      }
    } else {
      const fieldB = suggestion.field === 'optionB';
      const current = fieldB ? (activeItem.questionContentB?.multipleChoice || getMC({ ...activeItem, questionContent: activeItem.questionContentB })) : getMC(activeItem);
      const options = current.options.map((option, index) => index === suggestion.index ? { ...option, text: replacePlain(option.text) ?? option.text } : option);
      const content: StructuredQuestionContent = { type: 'multiple_choice', multipleChoice: { ...current, options } };
      updateItem(activeItem.id, fieldB ? { questionContentB: content } : { questionContent: content });
    }
    setSpellIssues(old => old.filter(issue => issue !== suggestion));
  };

  const renderReviewSuggestions = (field: QuestionReviewSuggestion['field']) => {
    const issues = spellIssues.filter(issue => issue.field === field);
    if (!issues.length) return null;
    return <div className="tm-inline-review-list" aria-label="Gemini திருத்தப் பரிந்துரைகள்">
      {issues.map((issue, index) => <div className={`tm-inline-review-item tm-review-${issue.type}`} key={`${field}-${issue.index ?? ''}-${index}`}>
        <div className="tm-inline-review-copy"><span>{issue.type === 'spelling' ? 'எழுத்துப்பிழை' : issue.type === 'sentence' ? 'வாக்கியத் திருத்தம்' : 'கருத்துத் திருத்தம்'}</span><p><del>{issue.original}</del><ChevronRight size={13}/><strong>{issue.suggestion}</strong></p><small>{issue.explanation}</small></div>
        <button type="button" className="tm-inline-review-apply" onClick={() => applyReviewSuggestion(issue)} aria-label={`${issue.original} என்பதை ${issue.suggestion} என மாற்றவும்`}><Check size={14}/> மாற்று</button>
      </div>)}
    </div>;
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      await Swal.fire({ toast: true, position: 'top', title: 'நகலெடுக்கப்பட்டது', icon: 'success', timer: 1000, showConfirmButton: false });
    } catch {
      await Swal.fire({ title: 'Copy அனுமதி இல்லை', text: 'உரைப்பெட்டியில் long-press செய்து Copy தேர்வு செய்யவும்.', icon: 'info', confirmButtonText: 'சரி' });
    }
  };
  const pasteText = async (target: SpellTarget) => {
    if (!activeItem) return;
    try {
      if (target === 'question' && navigator.clipboard?.read) {
        try {
          const clipItems = await navigator.clipboard.read();
          for (const item of clipItems) {
            const imgType = item.types.find(t => t.startsWith('image/'));
            if (imgType) {
              const blob = await item.getType(imgType);
              const imgUrl = await uploadQuestionImage(blob, 'pasted-image.png');
              const saved = lastRichEditorSelection;
              if (saved && saved.target === 'question' && saved.element.isConnected) {
                const img = createImageElement(imgUrl, 'pasted-image');
                insertNodeAtEditorCursor(saved.element, img, saved.range);
                saved.element.dispatchEvent(new Event('input', { bubbles: true }));
                return;
              }
            }
          }
        } catch {
          // Fallback to plain text clipboard read below
        }
      }
      const text = await navigator.clipboard.readText();
      if (!insertTextAtSavedCursor(target, text)) {
        await Swal.fire({ toast: true, position: 'top', title: 'முதலில் உரை இன்புட்டில் கர்சரை வைக்கவும்', icon: 'info', timer: 1800, showConfirmButton: false });
      }
    } catch {
      await Swal.fire({ title: 'Paste அனுமதி இல்லை', text: 'உரைப்பெட்டியைத் தொட்டு long-press செய்து Paste தேர்வு செய்யவும்.', icon: 'info', confirmButtonText: 'சரி' });
    }
  };

  const toggleInternalChoice = (enabled: boolean) => {
    if (!activeItem) return;
    if (enabled && (Number(activeItem.marksPerQuestion) <= 2 || Number(activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) <= 2)) return;
    const marksB = activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion;
    const canReuseDiscourseA = activeItem.discourseId && discourses.some(d => d.id === activeItem.discourseId && Number(d.marks) === Number(marksB));
    updateItem(activeItem.id, {
      hasInternalChoice: enabled,
      ...(enabled ? {
        itemFormatB: activeItem.itemFormatB || activeItem.itemFormat,
        marksPerQuestionB: activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion,
        timeB: activeItem.timeB ?? activeItem.time,
        discourseIdB: activeItem.discourseIdB || (canReuseDiscourseA && discourses.some(d => d.id === activeItem.discourseId && Number(d.marks) === Number(marksB)) ? activeItem.discourseId : undefined),
        cognitiveProcessB: activeItem.cognitiveProcessB || activeItem.cognitiveProcess,
        unitIdB: activeItem.unitIdB || activeItem.unitId,
        subUnitIdB: activeItem.subUnitIdB || activeItem.subUnitId,
        knowledgeLevelB: activeItem.knowledgeLevelB || activeItem.knowledgeLevel
      } : {})
    });
  };

  const showQuestionStatusReason = (item: BlueprintItem, index: number) => {
    const qLabel = item.qNo || `Q${index + 1}`;
    const reasons: string[] = [];

    const checkSide = (optionB: boolean) => {
      const sideLabel = item.hasInternalChoice ? (optionB ? ' (ஆ - Option B)' : ' (அ - Option A)') : '';
      const marks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 0;
      const format = normalizeItemFormat(optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat);
      const time = optionB ? item.timeB : item.time;
      const cog = optionB ? (item.cognitiveProcessB || item.cognitiveProcess) : item.cognitiveProcess;
      const dId = optionB ? item.discourseIdB : item.discourseId;
      const qText = optionB ? item.questionTextB : item.questionText;
      const aText = optionB ? item.answerTextB : item.answerText;

      if (!format || !isFormatAllowedForMarks(format, marks)) reasons.push(`Type தேர்வு செய்யப்படவில்லை / மதிப்பெண்ணுக்குப் பொருந்தவில்லை${sideLabel}`);
      if (marks <= 0) reasons.push(`Mark அமைக்கப்படவில்லை${sideLabel}`);
      if (!time || Number(time) <= 0) reasons.push(`Answering Time (நிமி.) அமைக்கப்படவில்லை${sideLabel}`);
      if (!cog) reasons.push(`Cognitive Process தேர்வு செய்யப்படவில்லை${sideLabel}`);
      if (discourseRequired(marks)) {
        const hasValidD = !!dId && discourses.some(d => d.id === dId && d.subject === blueprint.subject && Number(d.marks) === marks);
        if (!hasValidD) reasons.push(`Discourse தேர்வு செய்யப்படவில்லை${sideLabel}`);
      }
      if (isSR1(format)) {
        const mc = getMC(item, optionB);
        if (!isNonEmpty(mc.prompt)) reasons.push(`வினா உரை உள்ளிடப்படவில்லை${sideLabel}`);
        const validOpts = mc.options.filter(o => isNonEmpty(o.text));
        if (validOpts.length < 2) reasons.push(`குறைந்தது 2 MCQ விருப்பங்கள் உள்ளிடப்பட வேண்டும்${sideLabel}`);
        if (!mc.correctOptionId && (!mc.correctOptionIds || mc.correctOptionIds.length === 0)) {
          reasons.push(`சரியான விடை (Radio/Checkbox) தேர்வு செய்யப்படவில்லை${sideLabel}`);
        }
      } else if (!isNonEmpty(qText)) {
        reasons.push(`வினா உரை உள்ளிடப்படவில்லை${sideLabel}`);
      }

      const qTextErrors = getQuestionTextValidationErrorsForSide(
        item,
        optionB,
        item.id === activeItem?.id && spellIssues.some(s => s.type === 'spelling')
      );
      qTextErrors.forEach(err => reasons.push(`${err}${sideLabel}`));

      const isThreeToSix = marks >= 3 && marks <= 6;
      const answerInputEnabled = !isThreeToSix || !!(optionB ? (item.enableWriteContentB || item.enableInputAnswerB) : (item.enableWriteContent || item.enableInputAnswer));
      if (answerInputEnabled) {
        const blocks = optionB ? item.answerBlocksB : item.answerBlocks;
        const hasBlockText = Array.isArray(blocks) && blocks.some((b: any) =>
          isNonEmpty(b?.content) ||
          (Array.isArray(b?.items) && b.items.some((x: any) => isNonEmpty(x?.text) || isNonEmpty(x?.left) || isNonEmpty(x?.right))) ||
          (Array.isArray(b?.tableRows) && b.tableRows.some((r: any[]) => Array.isArray(r) && r.some(c => isNonEmpty(String(c || '')))))
        );
        if (!isNonEmpty(aText) && !hasBlockText) {
          reasons.push(`விடை உள்ளிடப்படவில்லை${sideLabel}`);
        }
      }
    };

    checkSide(false);
    if (item.hasInternalChoice) checkSide(true);
    if (getMissingAnswerMarkKeys(item).size > 0) {
      reasons.push('விடைக்கு அருகிலுள்ள Mark இன்புட் காலியாக உள்ளது');
    }

    if (reasons.length === 0) {
      void Swal.fire({
        title: `வினா ${qLabel} — முடிந்தது`,
        text: 'இந்த வினாவின் அனைத்து விவரங்களும் (வினா, விடை, Mark, Time, Discourse) முழுமையாகப் பூர்த்தி செய்யப்பட்டுள்ளன.',
        icon: 'success',
        confirmButtonText: 'சரி'
      });
    } else {
      void Swal.fire({
        title: `வினா ${qLabel} — சேமிக்கப்பட்டது (முழுமையடையாதது)`,
        html: `<div style="text-align:left;font-size:13px;line-height:1.6;"><p style="margin-bottom:8px;">இந்த வினா முழுமையாகப் பூர்த்தி ஆகாததற்கான காரணங்கள்:</p><ul style="margin:0;padding-left:18px;color:#b91c1c;font-weight:600;">${reasons.map(r => `<li>${r}</li>`).join('')}</ul></div>`,
        icon: 'warning',
        confirmButtonText: 'சரி'
      });
    }
  };

  const renderQuestionMetadata = (optionB: boolean) => {
    if (!activeItem) return null;
    const marks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
    const rawFormatVal = optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat;
    const parsedFormat = normalizeItemFormat(rawFormatVal);
    const defaultFmt = Number(marks) === 1 ? ItemFormat.SR1 : Number(marks) === 2 ? ItemFormat.CRS1 : Number(marks) <= 4 ? ItemFormat.CRS2 : ItemFormat.CRL2;
    const format = (parsedFormat && isFormatAllowedForMarks(parsedFormat, marks) ? parsedFormat : '') || defaultFmt;
    const time = optionB ? activeItem.timeB : activeItem.time;
    const cognitive = optionB ? (activeItem.cognitiveProcessB || activeItem.cognitiveProcess) : activeItem.cognitiveProcess;
    const discourseId = optionB ? activeItem.discourseIdB : activeItem.discourseId;
    const matchingDiscourses = discourses.filter(d => d.subject === blueprint.subject && Number(d.marks) === Number(marks));
    const markValues = [...new Set([
      marks,
      ...(currentPaperType?.sections || []).map(section => section.marks),
      ...discourses.filter(d => d.subject === blueprint.subject).map(d => d.marks)
    ].filter(value => Number(value) > 0))].sort((a, b) => a - b);
    const formatOptions: [ItemFormat, string][] = ([
      [ItemFormat.SR1, 'SR1 - Multiple Choice'], [ItemFormat.SR2, 'SR2 - Matching'], [ItemFormat.CRS1, 'CRS1 - VSA'],
      [ItemFormat.CRS2, 'CRS2 - SA'], [ItemFormat.CRL1, 'CRL1 - Essay (SE)'], [ItemFormat.CRL2, 'CRL2 - Essay (E)']
    ] as [ItemFormat, string][]).filter(([value]) => isFormatAllowedForMarks(value, marks));
    const chooseDiscourse = (id: string) => {
      const selected = matchingDiscourses.find(d => d.id === id);
      const isAkaraVarisai = !!selected && /அகர\s*வரிசை/.test(selected.name || '');
      const isThanvivaram = !!selected && /தன்விவர/.test(selected.name || '');
      const existingBlocks = optionB ? activeItem.answerBlocksB : activeItem.answerBlocks;
      const existingListBlock = existingBlocks?.find((b: any) => b.type === 'list');
      const hasNonEmptyList = !!existingListBlock?.items?.some((x: any) => isNonEmpty(x?.text));
      const existingSplitBlock = existingBlocks?.find((b: any) => b.type === 'split_list');
      const hasNonEmptySplit = !!existingSplitBlock?.items?.some((x: any) => isNonEmpty(x?.left) || isNonEmpty(x?.right));
      const akaraListBlock = {
        id: idOf(),
        type: 'list' as const,
        listStyle: '1' as const,
        items: Array.from({ length: 4 }, () => ({ id: idOf(), text: '', marks: '½' })),
      };
      const thanvivaramSplitBlock = {
        id: idOf(),
        type: 'split_list' as const,
        listStyle: 'ta' as const,
        items: Array.from({ length: 6 }, () => ({ id: idOf(), left: '', right: '', marks: '½' })),
      };
      if (optionB) updateItem(activeItem.id, {
        discourseIdB: selected?.id, enableDiscourseB: !!selected,
        enableInputAnswerB: isAkaraVarisai ? true : isThanvivaram ? false : (!!selected || activeItem.enableInputAnswerB),
        ...(isAkaraVarisai ? {
          enableWriteContentB: true,
          mobileAnswerModeB: 'list',
          answerPromptB: 'அகரவரிசை - பொருள் : ',
          ...(!hasNonEmptyList ? { answerBlocksB: [akaraListBlock] } : {}),
        } : isThanvivaram ? {
          enableWriteContentB: false,
          mobileQuestionModeB: 'paragraph',
          mobileQuestionTextModeB: 'paragraph',
          questionContentB: { type: 'text' },
          mobileAnswerModeB: 'split_list',
          answerPromptB: 'தன்விவரப் பட்டியல் :',
          ...(!hasNonEmptySplit ? { answerBlocksB: [thanvivaramSplitBlock] } : {}),
        } : (activeItem.answerPromptB === discourses.find(d => d.id === activeItem.discourseIdB)?.name ? { answerPromptB: '' } : {})),
      });
      else updateItem(activeItem.id, {
        discourseId: selected?.id, enableDiscourse: !!selected,
        ...(isAkaraVarisai ? {
          enableWriteContent: true,
          enableInputAnswer: true,
          mobileAnswerMode: 'list',
          answerPrompt: 'அகரவரிசை - பொருள் : ',
          ...(!hasNonEmptyList ? { answerBlocks: [akaraListBlock] } : {}),
        } : isThanvivaram ? {
          enableWriteContent: false,
          enableInputAnswer: false,
          mobileQuestionMode: 'paragraph',
          mobileQuestionTextMode: 'paragraph',
          questionContent: { type: 'text' },
          mobileAnswerMode: 'split_list',
          answerPrompt: 'தன்விவரப் பட்டியல் :',
          ...(!hasNonEmptySplit ? { answerBlocks: [thanvivaramSplitBlock] } : {}),
        } : (activeItem.answerPrompt === discourses.find(d => d.id === activeItem.discourseId)?.name ? { answerPrompt: '' } : {})),
      });
    };
    const extractSideFields = (sourceItem: BlueprintItem, isB: boolean): Partial<BlueprintItem> => {
      const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
      return isB ? {
        questionTextB: sourceItem.questionTextB, questionPromptB: sourceItem.questionPromptB, questionContentB: clone(sourceItem.questionContentB),
        questionBlocksB: clone(sourceItem.questionBlocksB), mobileQuestionModeB: sourceItem.mobileQuestionModeB, mobileQuestionTextModeB: sourceItem.mobileQuestionTextModeB,
        structuredQuestionsB: clone(sourceItem.structuredQuestionsB), answerTextB: sourceItem.answerTextB, answerPromptB: sourceItem.answerPromptB,
        answerBlocksB: clone(sourceItem.answerBlocksB), mobileAnswerModeB: sourceItem.mobileAnswerModeB, structuredAnswersB: clone(sourceItem.structuredAnswersB),
        enableInputAnswerB: sourceItem.enableInputAnswerB, enableWriteContentB: sourceItem.enableWriteContentB,
      } : {
        questionText: sourceItem.questionText, questionPrompt: sourceItem.questionPrompt, questionContent: clone(sourceItem.questionContent),
        questionBlocks: clone(sourceItem.questionBlocks), mobileQuestionMode: sourceItem.mobileQuestionMode, mobileQuestionTextMode: sourceItem.mobileQuestionTextMode,
        structuredQuestions: clone(sourceItem.structuredQuestions), answerText: sourceItem.answerText, answerPrompt: sourceItem.answerPrompt,
        answerBlocks: clone(sourceItem.answerBlocks), mobileAnswerMode: sourceItem.mobileAnswerMode, structuredAnswers: clone(sourceItem.structuredAnswers),
        enableInputAnswer: sourceItem.enableInputAnswer, enableWriteContent: sourceItem.enableWriteContent,
      };
    };
    const changeItemFormat = (value: string) => {
      const formatValue = value as ItemFormat;
      const sideKey = optionB ? 'B' : 'A';
      const currentFmt = normalizeItemFormat(optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat);
      const targetFmt = normalizeItemFormat(formatValue);
      if (currentFmt && targetFmt && currentFmt !== targetFmt) {
        formatDraftCacheRef.current[`${activeItem.id}:${sideKey}:${currentFmt}`] = extractSideFields(activeItem, optionB);
      }
      const cachedTarget = targetFmt ? formatDraftCacheRef.current[`${activeItem.id}:${sideKey}:${targetFmt}`] : undefined;
      const patch: Partial<BlueprintItem> = optionB
        ? { itemFormatB: formatValue }
        : { itemFormat: formatValue, ...(activeItem.hasInternalChoice ? { itemFormatB: formatValue } : {}) };
      if (cachedTarget) {
        Object.assign(patch, cachedTarget);
        updateItem(activeItem.id, patch);
        return;
      }
      const source = optionB ? { ...activeItem, questionContent: activeItem.questionContentB, questionText: activeItem.questionTextB } : activeItem;
      const normalized = value.toUpperCase();
      if (normalized.includes('SR1') || normalized.includes('MCI')) {
        const mc = getMC(source);
        patch[optionB ? 'questionContentB' : 'questionContent'] = { type: 'multiple_choice', multipleChoice: mc };
        patch[optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode'] = 'multiple_choice';
      } else if (normalized.includes('SR2') || normalized.includes('MI')) {
        const match = getMatch(source);
        patch[optionB ? 'questionContentB' : 'questionContent'] = { type: 'match_pairs', matchPairs: match };
        patch[optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode'] = 'match_pairs';
      } else {
        const currentContent = optionB ? activeItem.questionContentB : activeItem.questionContent;
        if (currentContent?.type === 'multiple_choice' || currentContent?.type === 'match_pairs' || ((normalized.includes('CRS1') || normalized.includes('VSA')) && currentContent?.type !== 'word_sun' && currentContent?.type !== 'profile_table')) {
          patch[optionB ? 'questionContentB' : 'questionContent'] = { type: 'text' };
          if (optionB) patch.mobileQuestionTextModeB = activeItem.mobileQuestionTextModeB || 'paragraph';
          else patch.mobileQuestionTextMode = activeItem.mobileQuestionTextMode || 'paragraph';
        }
      }
      updateItem(activeItem.id, patch);
    };
    const content = (optionB ? activeItem.questionContentB : activeItem.questionContent) || { type: 'text' as const };
    const allowStructuredLayouts = Number(marks) < 5;
    const isTamilBT = String(blueprint?.subject || '').toLowerCase().includes('bt');
    const isFiveMarkCRL1 = isTamilBT && Number(marks) === 5 && normalizeItemFormat(format) === ItemFormat.CRL1;
    const activeQuestionMode = optionB ? activeItem.mobileQuestionModeB : activeItem.mobileQuestionMode;
    const layout = (allowStructuredLayouts && (content.type === 'word_sun' || (isTamilBT && content.type === 'profile_table'))) || (isFiveMarkCRL1 && content.type === 'passage_qa')
      ? content.type
      : (allowStructuredLayouts && activeQuestionMode === 'biography_to_profile')
        ? 'biography_to_profile'
        : 'text';
    const ready = optionB ? questionMetaBReady : questionMetaReady;
    const contentField = optionB ? 'questionContentB' : 'questionContent';
    const textField = optionB ? 'questionTextB' : 'questionText';
    const promptField = optionB ? 'questionPromptB' : 'questionPrompt';
    const questionText = optionB ? activeItem.questionTextB : activeItem.questionText;
    const prompt = optionB ? activeItem.questionPromptB ?? stripHtml(questionText) : activeItem.questionPrompt ?? stripHtml(questionText);
    const chooseLayout = (next: 'text' | 'word_sun' | 'profile_table' | 'passage_qa' | 'biography_to_profile') => {
      if (activeItem.hasInternalChoice) {
        const otherContent = optionB ? activeItem.questionContent : activeItem.questionContentB;
        const otherMode = optionB ? activeItem.mobileQuestionMode : activeItem.mobileQuestionModeB;
        const otherLayout = otherContent?.type && otherContent.type !== 'text'
          ? otherContent.type
          : (otherMode && otherMode !== 'paragraph' ? otherMode : 'text');
        if (otherLayout === next) {
          void Swal.fire({
            title: 'ஒரே வினா வடிவம்!',
            text: 'உள்-விருப்பம் (Internal Choice) A மற்றும் B இரண்டிற்கும் ஒரே வினா வடிவத்தை அமைக்க வேண்டாம். வேறு வடிவத்தைத் தேர்வு செய்யவும்.',
            icon: 'warning',
            confirmButtonColor: '#4f46e5',
            confirmButtonText: 'சரி'
          });
          return;
        }
      }
      const autoOn = isAutoEnabled(activeItem.id, optionB);
      const answerPromptField = optionB ? 'answerPromptB' : 'answerPrompt';
      if (next === 'text') {
        const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
        const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
        updateItem(activeItem.id, { [contentField]: { type: 'text' }, [textField]: questionText || '', [promptField]: prompt || '', [answerPromptField]: '', [answerModeField]: 'paragraph', [answerBlocksField]: undefined } as Partial<BlueprintItem>);
      } else if (next === 'word_sun') {
        const nextContent: StructuredQuestionContent = { type: 'word_sun', wordSun: { prompt: '', centerText: '', nodes: Array.from({ length: 4 }, (_, index) => ({ id: idOf(), text: '', position: index, isBlank: index < 2 })) } };
        const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
        const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
        const enableInputField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
        const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
        const extraPatch: Partial<BlueprintItem> = {
          [answerModeField]: 'list',
          [answerBlocksField]: undefined,
          [enableInputField]: true,
          [enableWriteField]: true
        };
        updateItem(activeItem.id, { [contentField]: nextContent, [textField]: structuredQuestionText(nextContent), [answerPromptField]: 'சொற்சூரியன்', ...extraPatch } as Partial<BlueprintItem>);
        if (autoOn && (prompt || questionText)) {
          void runAutoFillForSide({ ...activeItem, [contentField]: nextContent, ...extraPatch }, optionB, { questionText: prompt || questionText, layout: 'word_sun' });
        }
      } else if (next === 'passage_qa') {
        const defaultQuestions = [
          { id: idOf(), qNo: '1.', text: '', marks: '1' },
          { id: idOf(), qNo: '2.', text: '', marks: '2' },
          { id: idOf(), qNo: '3.', text: '', marks: '2' }
        ];
        const nextContent: StructuredQuestionContent = {
          type: 'passage_qa',
          passageQA: {
            prompt: 'பின்வரும் பத்தியை வாசித்து, அதற்கான வினாக்களுக்கு விடை எழுதுக.',
            passage: '',
            questions: defaultQuestions
          }
        };
        const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
        const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
        const enableInputField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
        const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
        const answerPromptField = optionB ? 'answerPromptB' : 'answerPrompt';
        const listBlock = {
          id: idOf(),
          type: 'list',
          listStyle: '1',
          items: defaultQuestions.map(q => ({ id: idOf(), text: '', marks: q.marks }))
        };
        const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
        const discourseField = optionB ? 'discourseIdB' : 'discourseId';
        const enableDiscourseField = optionB ? 'enableDiscourseB' : 'enableDiscourse';
        const matchedPassageDiscourse = matchingDiscourses.find(d => /பத்தி\s*வாசி|பத்தி\s*படி|passage|comprehension/i.test(d.name)) || matchingDiscourses.find(d => /பத்தி/i.test(d.name));
        updateItem(activeItem.id, {
          [contentField]: nextContent,
          [modeField]: 'passage_qa',
          [textField]: structuredQuestionText(nextContent),
          [answerPromptField]: 'பத்திவாசித்து விடை',
          [answerModeField]: 'list',
          [answerBlocksField]: [listBlock],
          [enableInputField]: true,
          [enableWriteField]: true,
          ...(matchedPassageDiscourse ? { [discourseField]: matchedPassageDiscourse.id, [enableDiscourseField]: true } : {})
        } as Partial<BlueprintItem>);
      } else if (next === 'biography_to_profile') {
        const discourseField = optionB ? 'discourseIdB' : 'discourseId';
        const enableDiscourseField = optionB ? 'enableDiscourseB' : 'enableDiscourse';
        const matchedBioDiscourse = matchingDiscourses.find(d => /தன்விவர|வாழ்க்கை|bio/i.test(d.name));
        const defaultRows = ['பெயர்', 'பிறப்பு', 'பெற்றோர்', 'கல்வி', 'பணி', 'விருது', 'இறப்பு'].map(label => [label, '']);
        const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
        const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
        const enableInputField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
        const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
        const answerPromptField = optionB ? 'answerPromptB' : 'answerPrompt';
        const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
        const tableBlock = {
          id: idOf(),
          type: 'table' as const,
          tableRows: defaultRows,
          rowMarks: defaultRows.map(() => ''),
          bordered: true,
          columnWidths: [35, 65]
        };
        updateItem(activeItem.id, {
          [contentField]: { type: 'text' },
          [modeField]: 'biography_to_profile',
          [textField]: questionText || '',
          [promptField]: prompt || '',
          [answerPromptField]: 'தன்விவரப் பட்டியல்',
          [answerModeField]: 'table',
          [answerBlocksField]: [tableBlock],
          [enableInputField]: true,
          [enableWriteField]: true,
          ...(matchedBioDiscourse ? { [discourseField]: matchedBioDiscourse.id, [enableDiscourseField]: true } : {})
        } as Partial<BlueprintItem>);
      } else {
        const nextContent: StructuredQuestionContent = {
          type: 'profile_table',
          profileTable: {
            prompt: 'கீழ்வரும் தன்விவரப்பட்டியலை வாழ்க்கைக் குறிப்பாக மாற்றி எழுதுக.',
            rows: ['பெயர்', 'பிறப்பு', 'பெற்றோர்', 'கல்வி', 'பணி', 'விருது', 'இறப்பு'].map(label => ({ id: idOf(), label, value: '' })),
            bordered: true
          }
        };
        const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
        const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
        const answerTextField = optionB ? 'answerTextB' : 'answerText';
        const enableInputField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
        const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
        const formatField = optionB ? 'itemFormatB' : 'itemFormat';
        const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
        const discourseField = optionB ? 'discourseIdB' : 'discourseId';
        const enableDiscourseField = optionB ? 'enableDiscourseB' : 'enableDiscourse';
        const matchedProfileDiscourse = matchingDiscourses.find(d => /தன்விவர|வாழ்க்கை|bio/i.test(d.name));
        const extraPatch: Partial<BlueprintItem> = {
          ...(autoOn ? { [formatField]: ItemFormat.CRS2 } : {}),
          [answerModeField]: 'paragraph',
          [answerBlocksField]: undefined,
          [answerTextField]: '',
          [answerPromptField]: '',
          [enableInputField]: true,
          [enableWriteField]: true,
          ...(matchedProfileDiscourse ? { [discourseField]: matchedProfileDiscourse.id, [enableDiscourseField]: true } : {})
        };
        updateItem(activeItem.id, { [contentField]: nextContent, [textField]: structuredQuestionText(nextContent), ...extraPatch } as Partial<BlueprintItem>);
        if (autoOn && (prompt || questionText)) {
          void runAutoFillForSide({ ...activeItem, [contentField]: nextContent, ...extraPatch }, optionB, { questionText: prompt || questionText, layout: 'profile_table' });
        }
      }
    };
    const sr1Mode: 'single' | 'multi' =
      (optionB ? activeItem.mobileQuestionModeB : activeItem.mobileQuestionMode) === 'choose_statements' ||
      content.multipleChoice?.selectionMode === 'multiple'
        ? 'multi'
        : 'single';
    return <>
      <div className="tm-form-grid tm-question-meta-grid tm-question-meta-row-triple">
        <label><span>Level <em>*</em></span><select disabled={optionB && activeItem.hasInternalChoice} value={optionB ? (activeItem.knowledgeLevelB || activeItem.knowledgeLevel) : activeItem.knowledgeLevel} onChange={e => updateItem(activeItem.id, optionB ? { knowledgeLevelB: e.target.value as KnowledgeLevel } : { knowledgeLevel: e.target.value as KnowledgeLevel, ...(activeItem.hasInternalChoice ? { knowledgeLevelB: e.target.value as KnowledgeLevel } : {}) })}>{Object.values(KnowledgeLevel).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <label><span>Cognitive <em>*</em></span><select value={cognitive} onChange={e => updateItem(activeItem.id, optionB ? { cognitiveProcessB: e.target.value as CognitiveProcess } : { cognitiveProcess: e.target.value as CognitiveProcess })}>{Object.values(CognitiveProcess).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <label><span>Time (நிமி.) <em>*</em></span><input type="number" min={1} max={180} value={time || ''} placeholder="நிமிடம்" disabled={optionB && activeItem.hasInternalChoice} title={optionB && activeItem.hasInternalChoice ? 'A வினாவிற்கு கொடுக்கும் நேரம் தானாகப் பயன்படுத்தப்படும்' : undefined} onChange={e => { const val = e.target.value ? Math.max(1, Number(e.target.value)) : undefined; updateItem(activeItem.id, optionB ? { timeB: val } : { time: val, ...(activeItem.hasInternalChoice ? { timeB: val } : {}) }); }}/></label>
        <label style={{ display: 'none' }} aria-hidden="true"><span>Mark 🔒</span><select value={String(marks)} disabled title="Blueprint-ல் அமைக்கப்பட்ட Mark பூட்டப்பட்டுள்ளது">{markValues.map(mark => <option key={mark} value={mark}>{formatMobileMark(mark)}</option>)}</select></label>
      </div>
      <div className="tm-form-grid tm-question-meta-grid tm-question-meta-row-pair">
        <label><span>Type <em>*</em></span><select disabled={optionB && activeItem.hasInternalChoice} value={format || ''} onChange={e => changeItemFormat(e.target.value)}><option value="">Type தேர்வு</option>{formatOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {isSR1(format) && (
          <label><span>வினா வடிவம் <em>*</em></span><select value={sr1Mode} onChange={event => {
            const nextMode = event.target.value as 'single' | 'multi';
            const current = getMC(activeItem, optionB);
            if (nextMode === 'single') {
              const firstId = current.correctOptionId || current.correctOptionIds?.[0] || '';
              syncMC(activeItem, { ...current, selectionMode: 'single', correctOptionId: firstId, correctOptionIds: firstId ? [firstId] : [], optionsPerLine: current.optionsPerLine === 1 ? 2 : current.optionsPerLine }, 'single', optionB);
            } else {
              syncMC(activeItem, { ...current, selectionMode: 'multiple', optionsPerLine: 1 }, 'multi', optionB);
            }
          }}><option value="single">சிங்கிள் ஆப்ஷன் (ஒரு சரியான தேர்வு)</option><option value="multi">மல்டி ஆப்ஷன் (ஒன்றிற்கு மேற்பட்ட தேர்வு)</option></select></label>
        )}
        {isSR2(format) && (
          <label><span>வினா வடிவம் <em>*</em></span><select value={(optionB ? activeItem.mobileQuestionModeB : activeItem.mobileQuestionMode) === 'choose_statements' && content.type !== 'match_pairs' ? 'choose_statements' : 'match_pairs'} onChange={event => {
            if (event.target.value === 'match_pairs') {
              syncMatch(activeItem, getMatch(activeItem, optionB), optionB);
            } else {
              const current = getMC(activeItem, optionB);
              syncMC(activeItem, { ...current, selectionMode: 'multiple', optionsPerLine: 1 }, 'multi', optionB);
            }
          }}><option value="choose_statements">சரியான கூற்று</option><option value="match_pairs">பொருத்துக (Matching)</option></select></label>
        )}
        {!isSR1(format) && !isSR2(format) && (
          <label><span>வினா வடிவம் <em>*</em></span><select value={layout} onChange={event => chooseLayout(event.target.value as 'text' | 'word_sun' | 'profile_table' | 'passage_qa' | 'biography_to_profile')}><option value="text">சாதாரண வினா</option>{isFiveMarkCRL1 && <option value="passage_qa">பத்தி வாசித்து வினா விடை</option>}{allowStructuredLayouts && <option value="word_sun">சொற்சூரியன்</option>}{isTamilBT && allowStructuredLayouts && <option value="profile_table">தன்விவர அட்டவணை</option>}{allowStructuredLayouts && <option value="biography_to_profile">வாழ்க்கைக் குறிப்பு</option>}</select></label>
        )}
      </div>
      {discourseRequired(marks) && (
        <div className="tm-form-grid tm-question-meta-grid tm-question-meta-secondary">
          <label><span>Discourse & Rubrics <em>*</em></span><select value={discourseId || ''} disabled={matchingDiscourses.length === 0} onChange={e => chooseDiscourse(e.target.value)}>
            <option value="">Discourse தேர்வு</option>{matchingDiscourses.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select></label>
        </div>
      )}
      {discourseRequired(marks) && matchingDiscourses.length === 0 && <p className="tm-meta-hint">{marks} Markணுக்கான Discourse / Rubrics-ஐ Admin Manager-ல் சேர்க்கவும்.</p>}
    </>;
  };

  const renderQuestionBody = (optionB: boolean) => {
    if (!activeItem) return null;
    const marks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
    const rawFormat = optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat;
    const format = normalizeItemFormat(rawFormat) || (Number(marks) === 1 ? ItemFormat.SR1 : Number(marks) === 2 ? ItemFormat.CRS1 : '');
    const mode = (optionB ? activeItem.mobileQuestionTextModeB : activeItem.mobileQuestionTextMode) || 'paragraph';
    const blocks = optionB ? activeItem.questionBlocksB : activeItem.questionBlocks;
    const block = blocks?.find((entry: any) => entry.type === mode) || emptyContentBlock(mode);
    const questionText = optionB ? activeItem.questionTextB : activeItem.questionText;
    const prompt = optionB ? activeItem.questionPromptB ?? stripHtml(questionText) : activeItem.questionPrompt ?? stripHtml(questionText);
    const ready = optionB ? questionMetaBReady : questionMetaReady;
    const time = optionB ? activeItem.timeB : activeItem.time;
    const discourseId = optionB ? activeItem.discourseIdB : activeItem.discourseId;
    const cognitive = optionB ? activeItem.cognitiveProcessB || activeItem.cognitiveProcess : activeItem.cognitiveProcess;
    const content = (optionB ? activeItem.questionContentB : activeItem.questionContent) || { type: 'text' as const };
    const questionMode = optionB ? activeItem.mobileQuestionModeB : activeItem.mobileQuestionMode;
    const hasMatchingDiscourse = discourses.some(d => d.id === discourseId && d.subject === blueprint.subject && Number(d.marks) === Number(marks));
    const missingFields = [
      !((optionB && activeItem.itemFormatB) || activeItem.itemFormat) ? 'Type' : '',
      Number(marks) <= 0 ? 'Mark' : '',
      Number(time) <= 0 ? 'Time' : '',
      !cognitive ? 'Cognitive' : '',
      discourseRequired(marks) && !hasMatchingDiscourse ? 'Discourse' : ''
    ].filter(Boolean).join(' · ');

    if (isSR1(format) || questionMode === 'choose_statements' || content.type === 'multiple_choice') {
      const sr1Kind: 'single' | 'multi' =
        questionMode === 'choose_statements' || content.multipleChoice?.selectionMode === 'multiple'
          ? 'multi'
          : 'single';
      return <div className="tm-question-pattern-content">
        <MCQEditor item={activeItem} optionB={optionB} kind={sr1Kind} disabled={!ready} onChange={mc => updateMC(activeItem, mc, sr1Kind, optionB)} onCopy={text => void copyText(text)} onPaste={() => void pasteText('question')}/>
      </div>;
    }
    if (isSR2(format)) {
      return <div className="tm-question-pattern-content">
        <MatchEditor item={activeItem} optionB={optionB} disabled={!ready} onChange={match => syncMatch(activeItem, match, optionB)} onCopy={text => void copyText(text)} onPaste={() => void pasteText('question')}/>
      </div>;
    }

    const isTamilBT = String(blueprint?.subject || '').toLowerCase().includes('bt');
    const layout = (Number(marks) < 5 && (content.type === 'word_sun' || content.type === 'profile_table')) || (isTamilBT && Number(marks) === 5 && content.type === 'passage_qa') ? content.type : 'text';
    const contentField = optionB ? 'questionContentB' : 'questionContent';
    const textField = optionB ? 'questionTextB' : 'questionText';

    return <>
      {layout === 'text' ? <>
        <ContentModeSelector title="வினா அமைப்பு" value={mode} disabled={!ready} onChange={next => setQuestionTextMode(optionB, next)}/>
        <div className="tm-field-label" role="group" aria-label="வினா உரை"><RichTextEditor key={`${activeItem.id}-${optionB ? 'b' : 'a'}-question`} pasteTarget="question" listIconsOnly enableTableAndImage value={prompt || ''} disabled={!ready} placeholder={optionB ? 'வினா B-ஐ எழுதவும்…' : 'வினாவை இங்கே உள்ளிடவும்…'} onChange={value => setQuestionText(optionB, value)} onCheck={Number(marks) > 2 ? () => void runSpelling('question') : undefined} checkBusy={spellBusy && spellTarget === 'question'} onCopy={() => void copyText(questionText || '')} onPaste={() => void pasteText('question')}/></div>
        {renderReviewSuggestions(optionB ? 'questionTextB' : 'questionText')}
        {!ready && <p className="tm-meta-hint">வினா உரையைத் திறக்க முதலில் {missingFields || 'தேவையான விவரங்களை'} நிரப்பவும்.</p>}
        <StructuredItemsEditor hideMarks mode={mode} block={block} disabled={!ready} onChange={next => updateQuestionBlock(optionB, next)}/>
      </> : <>
        {!ready && <p className="tm-meta-hint">முதலில் {missingFields || 'தேவையான விவரங்களை'} நிரப்பவும்.</p>}
        <StructuredQuestionEditor
          key={`${activeItem.id}-${optionB ? 'b' : 'a'}-${layout}`}
          item={optionB ? { ...activeItem, questionContent: activeItem.questionContentB, questionText: activeItem.questionTextB } : activeItem}
          contentValue={content}
          lockType
          onChange={nextContent => updateItem(activeItem.id, { [contentField]: nextContent, [textField]: structuredQuestionText(nextContent), ...structuredQuestionAnswerPatch(nextContent, optionB) } as Partial<BlueprintItem>)}
        />
      </>}
    </>;
  };

  const renderAnswerBody = (optionB: boolean) => {
    if (!activeItem) return null;
    const mode = defaultAnswerMode(activeItem, optionB);
    const questionContent = optionB ? activeItem.questionContentB : activeItem.questionContent;
    const blocks = optionB ? activeItem.answerBlocksB : activeItem.answerBlocks;
    let block = blocks?.find((entry: any) => entry.type === mode);
    if (!block) {
      block = emptyContentBlock(mode);
      const answerText = optionB ? activeItem.answerTextB : activeItem.answerText;
      const plainAnswer = stripHtml(answerText);
      if (mode === 'list' && questionContent?.type === 'word_sun') {
        const blanks = questionContent.wordSun?.nodes.filter(node => node.isBlank) || [];
        if (blanks.length) {
          const totalMarks = Number(optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion) || 0;
          const marksArr = distributeAutoMarks(totalMarks > 0 ? totalMarks : blanks.length, blanks.length);
          block.items = blanks.map((node, index) => ({ id: node.id, text: node.text || '', marks: marksArr[index] || '' }));
          block.listStyle = 'ta';
        }
      } else if (mode === 'table' && questionContent?.type === 'profile_table') {
        const rows = questionContent.profileTable?.rows.map(row => [row.label, '']) || [];
        if (rows.length) { block.tableRows = rows; block.rowMarks = rows.map(() => ''); }
      } else if (mode === 'list' && plainAnswer) {
        if (questionContent?.type === 'match_pairs') {
          block.items = plainAnswer.split('\n').map(line => ({ id: idOf(), text: line.trim(), marks: '' }));
          block.listStyle = 'none';
        } else {
          block.items = plainAnswer.split('\n').map(line => ({ id: idOf(), text: line.replace(/^\s*(?:\d+|[அஆஇஈஉஊஎஏஐஒஓஔ]|[A-H])[).]\s*/, ''), marks: '' }));
          block.listStyle = 'none';
        }
      }
    }
    const ready = optionB ? questionMetaBReady : questionMetaReady;
    const answerMarks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
    const format = optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat;
    const discourseId = optionB ? activeItem.discourseIdB : activeItem.discourseId;
    const answerTitleText = (optionB ? activeItem.answerPromptB : activeItem.answerPrompt) || '';
    const requiresAnswerTitle = !isSR1(format) && !discourseId;
    const answerInputReady = ready && (!requiresAnswerTitle || answerTitleText.trim().length > 0);
    const answerCopyText = optionB ? currentAnswerTextB : currentAnswerText;
    const onAnswerCheck = Number(answerMarks) > 2 ? () => void runSpelling('answer') : undefined;
    const answerCheckBusy = spellBusy && spellTarget === 'answer';
    const onAnswerCopy = () => void copyText(answerCopyText);
    const onAnswerPaste = () => void pasteText('answer');
    const paragraphBlocks = mode === 'paragraph' ? (blocks || []).filter((entry: any) => entry.type === 'paragraph') : [];
    const saveMultiParagraph = (nextBlocks: any[]) => {
      const html = convertAnswerBlocksToHtml(nextBlocks);
      if (optionB) updateItem(activeItem.id, { mobileAnswerModeB: 'paragraph', answerBlocksB: nextBlocks, answerTextB: html, enableInputAnswerB: true });
      else updateItem(activeItem.id, { mobileAnswerMode: 'paragraph', answerBlocks: nextBlocks, answerText: html, enableInputAnswer: true });
    };
    return <>
      <ContentModeSelector title="விடை வடிவம்" value={mode} disabled={!answerInputReady} onChange={next => setAnswerMode(optionB, next)}/>
      {mode === 'paragraph' && paragraphBlocks.length > 1 ? (
        <div className="tm-paragraph-multi" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {paragraphBlocks.map((pBlock: any, pIdx: number) => (
            <div key={pBlock.id || pIdx} className="tm-paragraph-block" style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '8px' }}>
              <div className="tm-paragraph-editor-row">
                <div className="tm-field-label" style={{ flex: '1 1 0%', minWidth: 0, margin: 0 }} role="group" aria-label={`விடை ${pIdx + 1}`}>
                  <RichTextEditor pasteTarget="answer" value={pBlock.content || ''} disabled={!answerInputReady} placeholder={`விடை ${pIdx + 1} இங்கே எழுதவும்…`} onChange={value => saveMultiParagraph(paragraphBlocks.map((entry: any, i: number) => i === pIdx ? { ...entry, content: value } : entry))} onCheck={onAnswerCheck} checkBusy={answerCheckBusy} onCopy={onAnswerCopy} onPaste={onAnswerPaste} compactSingleLine={Number(answerMarks) === 1}/>
                </div>
                <label className="tm-row-mark tm-row-mark-stacked">
                  <span>Mark ({pIdx + 1})</span>
                  <MarkInput disabled={!answerInputReady} isError={liveMissingMarkKeys.has(`${optionB ? 'b' : 'a'}:para:${pIdx}`) || highlightMissingMarkKeys.has(`${optionB ? 'b' : 'a'}:para:${pIdx}`)} value={pBlock.marksInput ?? (pBlock.marks !== undefined ? String(pBlock.marks) : '')} onChange={raw => saveMultiParagraph(paragraphBlocks.map((entry: any, i: number) => i === pIdx ? { ...entry, marksInput: raw, marks: parseDisplayMark(raw) } : entry))}/>
                </label>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <StructuredItemsEditor mode={mode} block={block} disabled={!answerInputReady} hideListStyle={questionContent?.type === 'match_pairs'} missingMarkKeys={liveMissingMarkKeys.size > 0 ? liveMissingMarkKeys : highlightMissingMarkKeys} keyPrefix={optionB ? 'b' : 'a'} value={block?.content || (optionB ? activeItem.answerTextB : activeItem.answerText) || ''} onTextChange={value => updateAnswerBlock(optionB, { ...block, content: value })} onChange={next => updateAnswerBlock(optionB, next)} pasteTarget="answer" onCheck={onAnswerCheck} checkBusy={answerCheckBusy} onCopy={onAnswerCopy} onPaste={onAnswerPaste} compactSingleLine={Number(answerMarks) === 1}/>
      )}
      {renderReviewSuggestions(optionB ? 'answerTextB' : 'answerText')}
    </>;
  };

  const liveMissingMarkKeys = useMemo(
    () => (activeItem ? getMissingAnswerMarkKeys(activeItem) : new Set<string>()),
    [activeItem]
  );

  const handleSaveQuestions = async () => {
    const missingItem = sortedItems.find(it => getMissingAnswerMarkKeys(it).size > 0);
    if (missingItem) {
      const missing = getMissingAnswerMarkKeys(missingItem);
      setHighlightMissingMarkKeys(missing);
      if (activeItem?.id !== missingItem.id) {
        setActiveQuestionId(missingItem.id);
      }
      await Swal.fire({
        title: 'சேமிக்க முடியவில்லை — Mark தேவை',
        text: `${missingItem.qNo ? `வினா ${missingItem.qNo}: ` : ''}விடை உள்ளீடு செய்யப்பட்ட இடத்திற்கு அருகில் உள்ள Mark இன்புட் காலியாக உள்ளது. சிவப்பு பார்டரில் காட்டப்பட்டுள்ள Mark-ஐ நிரப்பிய பின் சேமிக்கவும்.`,
        icon: 'error',
        confirmButtonText: 'சரி'
      });
      return;
    }
    setHighlightMissingMarkKeys(new Set());
    const unmappedMatchItem = sortedItems.find(it => {
      const sides = it.hasInternalChoice ? [it.questionContent, it.questionContentB] : [it.questionContent];
      return sides.some(content => {
        if (content?.type !== 'match_pairs' || !content.matchPairs) return false;
        const { leftItems = [], rightItems = [], answerMappings = [] } = content.matchPairs;
        const hasAnyText = leftItems.some(l => isNonEmpty(l.text)) || rightItems.some(r => isNonEmpty(r.text));
        if (!hasAnyText || leftItems.length === 0) return false;
        return leftItems.some(l => !answerMappings.find(m => m.leftId === l.id && rightItems.some(r => r.id === m.rightId)));
      });
    });
    if (unmappedMatchItem) {
      if (activeItem?.id !== unmappedMatchItem.id) {
        setActiveQuestionId(unmappedMatchItem.id);
      }
      await Swal.fire({
        title: 'சேமிக்க முடியவில்லை — பொருத்தம் தேவை',
        text: `${unmappedMatchItem.qNo ? `வினா ${unmappedMatchItem.qNo}: ` : ''}பொருத்துக வினாவில் "பொருத்தம் தேர்வு செய்க" என்பதைத் தேர்வு செய்யவும்.`,
        icon: 'error',
        confirmButtonText: 'சரி'
      });
      return;
    }
    sortedItems.forEach(it => {
      const cleaned = cleanBlueprintItemQuestionsOnSave(it);
      const diff: Partial<BlueprintItem> = {};
      if (cleaned.questionText !== it.questionText) diff.questionText = cleaned.questionText;
      if (cleaned.questionPrompt !== it.questionPrompt) diff.questionPrompt = cleaned.questionPrompt;
      if (cleaned.questionContent !== it.questionContent) diff.questionContent = cleaned.questionContent;
      if (cleaned.questionTextB !== it.questionTextB) diff.questionTextB = cleaned.questionTextB;
      if (cleaned.questionPromptB !== it.questionPromptB) diff.questionPromptB = cleaned.questionPromptB;
      if (cleaned.questionContentB !== it.questionContentB) diff.questionContentB = cleaned.questionContentB;
      if (Object.keys(diff).length > 0) updateItem(it.id, diff);
    });
    if (onSave) {
      await onSave();
      setHasPendingEdits(false);
    }
  };

  return (
    <div ref={mobileRootRef} className="tm-mobile-root admin-native-editor" style={{ minHeight: 'auto', background: 'transparent' }} onInput={event => {
      if (event.target instanceof HTMLTextAreaElement) fitTextareaToContent(event.target);
    }}>
      <style>{`
        .tm-mobile-root.admin-native-editor {
          position: relative !important;
          inset: auto !important;
          z-index: 1 !important;
          width: 100% !important;
          height: auto !important;
          min-height: auto !important;
          overflow: visible !important;
          display: flex !important;
          justify-content: center !important;
          padding: 20px 16px 32px !important;
          background: transparent !important;
        }
        .admin-native-editor .tm-app-shell {
          width: 100% !important;
          max-width: 760px !important;
          height: auto !important;
          margin: 0 auto !important;
          overflow: visible !important;
          border-radius: 18px !important;
          border: 1px solid #dce5f4 !important;
          box-shadow: 0 4px 20px rgba(15, 23, 42, 0.05) !important;
        }
        .admin-native-editor .tm-question-screen {
          height: auto !important;
          max-height: none !important;
          overflow: visible !important;
        }
        @media (max-width: 640px) {
          .tm-mobile-root.admin-native-editor {
            padding: 12px 8px 24px !important;
          }
        }
        .admin-native-editor .tm-rich-content,
        .admin-native-editor .tm-rich-content *,
        .admin-native-editor textarea,
        .admin-native-editor input[type="text"],
        .admin-native-editor input:not([type]),
        .admin-native-editor .tm-plain-list-input {
          font-family: 'TAU-Paalai', sans-serif !important;
          font-size: 14px !important;
        }
        .admin-native-editor select,
        .admin-native-editor select option {
          font-family: 'Times New Roman', 'TAU-Paalai', sans-serif !important;
        }
        .admin-native-editor .tm-rich-content table {
          border-collapse: collapse;
          max-width: 100%;
        }
        .admin-native-editor .tm-rich-content td,
        .admin-native-editor .tm-rich-content th {
          min-width: 28px;
        }
        .admin-native-editor .tm-rich-content img {
          max-width: 100%;
          height: auto;
        }
        .admin-native-editor .tm-rich-content::after {
          content: '';
          display: table;
          clear: both;
        }
      `}</style>
      <div className="tm-app-shell">
        <div className="tm-question-screen tm-screen-content">
          <div className="tm-question-progress">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    className="tm-info-button"
                    title="வினாத்தாள் முகப்புக்குத் திரும்பு"
                  >
                    <ArrowLeft size={14} /> Back
                  </button>
                )}
                <span>வினாக்கள்</span>
              </div>
              <span className="tm-question-progress-pct">{Math.round(completedCount / Math.max(1, blueprint.items.length) * 100)}%</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'flex-end' }}>
                <strong>{completedCount}/{blueprint.items.length} முடிந்தது</strong>
                {onSave && (
                  <button
                    type="button"
                    onClick={() => void handleSaveQuestions()}
                    disabled={isSaving}
                    className="tm-info-button"
                    style={
                      hasPendingEdits
                        ? { background: '#059669', color: '#fff', borderColor: '#059669', cursor: isSaving ? 'wait' : 'pointer' }
                        : { background: '#e2e8f0', color: '#475569', borderColor: '#cbd5e1', cursor: isSaving ? 'wait' : 'pointer' }
                    }
                  >
                    <Save size={14} /> {isSaving ? 'சேமிக்கிறது…' : 'சேமி'}
                  </button>
                )}
              </div>
            </div>
            <div className="tm-progress-track"><span style={{ width: `${completedCount / Math.max(1, blueprint.items.length) * 100}%` }}/></div>
          </div>

          {completedCount === blueprint.items.length && onConfirmAnswerKey && (
            <button className={`tm-confirm-answers ${(blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed) ? 'confirmed' : ''}`} onClick={() => void onConfirmAnswerKey()} disabled={isSaving}>
              <CheckCircle2 size={16}/>{(blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed) ? 'வினா / விடை உறுதி செய்யப்பட்டது' : 'வினா / விடையை உறுதி செய்'}
            </button>
          )}

          <div ref={questionPickerRef} className="tm-question-picker" aria-label="வினா தேர்வு">
            {sortedItems.map((item, index) => {
              const isDone = isItemComplete(item, discourses, blueprint.subject);
              const isSaved = isNonEmpty(item.questionText);
              const markVal = Number(item.marksPerQuestion);
              const markClass = markVal === 1 ? 'tm-mark-1' : markVal === 2 ? 'tm-mark-2' : markVal === 3 ? 'tm-mark-3' : markVal === 5 ? 'tm-mark-5' : markVal === 6 ? 'tm-mark-6' : 'tm-mark-other';
              return (
                <button
                  key={item.id}
                  className={`${item.id === activeItem?.id ? 'active' : ''} ${item.hasInternalChoice ? 'has-internal-choice' : ''} ${markClass} ${isDone ? 'done' : isSaved ? 'saved' : ''}`}
                  title={item.hasInternalChoice ? 'Internal choice (A/B) வினா' : undefined}
                  onClick={() => { setActiveQuestionId(item.id); setSpellIssues([]); }}
                >
                  {item.hasInternalChoice && (
                    <span className="tm-q-or-badge" aria-label="Internal Choice OR">OR</span>
                  )}
                  {(isDone || isSaved) && (
                    <span
                      className="tm-q-tick"
                      role="button"
                      tabIndex={0}
                      title={isDone ? 'முடிந்தது — விவரம் காண கிளிக் செய்க' : 'சேமிக்கப்பட்டது — காரணம் காண கிளிக் செய்க'}
                      aria-label={isDone ? 'முடிந்தது' : 'சேமிக்கப்பட்டது'}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveQuestionId(item.id);
                        setSpellIssues([]);
                        showQuestionStatusReason(item, index);
                      }}
                    >
                      <Check size={9} strokeWidth={3} />
                    </span>
                  )}
                  <strong>{item.qNo || `Q${index + 1}`}</strong>
                  <small className="tm-q-mark-pill">{item.hasInternalChoice && item.marksPerQuestionB && item.marksPerQuestionB !== item.marksPerQuestion ? `${formatMobileMark(item.marksPerQuestion)}/${formatMobileMark(item.marksPerQuestionB)}M` : `${formatMobileMark(item.marksPerQuestion)}M`}</small>
                </button>
              );
            })}
          </div>

          {activeItem ? <>
            <section className="tm-editor-card tm-question-card">
              <div className="tm-card-heading" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}><span className="tm-step-chip">01</span><h2 style={{ whiteSpace: 'nowrap' }}>{formatMobileMark(activeItem.marksPerQuestion)} Mark</h2></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                  {!blueprint.isLocked && (
                    <>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isAutoEnabled(activeItem.id, false)}
                        data-testid="qp-auto-toggle"
                        onClick={() => toggleAutoMode(activeItem, false)}
                        className="tm-info-button"
                        style={isAutoEnabled(activeItem.id, false)
                          ? { background: '#4f46e5', color: '#fff', borderColor: '#4f46e5', whiteSpace: 'nowrap' }
                          : { background: '#f1f5f9', color: '#475569', borderColor: '#cbd5e1', whiteSpace: 'nowrap' }}
                        title="ஆட்டோ (Auto) முறையை இயக்க / நிறுத்த"
                      >
                        <Sparkles size={14} /> AI: {isAutoEnabled(activeItem.id, false) ? 'ON' : 'OFF'}
                      </button>
                      {isAutoEnabled(activeItem.id, false) && (
                        <button
                          type="button"
                          data-testid="qp-auto-run"
                          disabled={autoFillBusyKey === getAutoKey(activeItem.id, false)}
                          onClick={() => void runAutoFillForSide(activeItem, false)}
                          className="tm-info-button"
                          style={{ background: '#059669', color: '#fff', borderColor: '#059669', whiteSpace: 'nowrap' }}
                        >
                          {autoFillBusyKey === getAutoKey(activeItem.id, false) ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />} AI நிரப்பு
                        </button>
                      )}
                    </>
                  )}
                  <button className="tm-info-button" style={{ whiteSpace: 'nowrap' }} onClick={() => setShowInfo(true)}><Info size={16}/> தகவல்</button>
                </div>
              </div>
              {autoFillBusyKey === getAutoKey(activeItem.id, false) && (
                <div
                  data-testid="qp-auto-loading"
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 12px', marginBottom: '10px', borderRadius: '8px', background: '#eef2ff', border: '1px solid #c7d2fe', color: '#4338ca', fontSize: '12px', fontWeight: 700 }}
                >
                  <RefreshCw size={14} className="animate-spin" />
                  <span>AI வினா-விடை தயாராகிறது...</span>
                </div>
              )}
              {blueprint.isLocked ? <p className="tm-lock-note"><LockKeyhole size={15}/> இந்தத் தேர்வு பூட்டப்பட்டுள்ளது.</p> : <>
                <div className={activeItem.hasInternalChoice ? 'tm-choice-side tm-choice-side-a' : ''}>{activeItem.hasInternalChoice && <strong>வினா A</strong>}{renderQuestionMetadata(false)}{renderQuestionBody(false)}</div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px', marginBottom: '4px' }}>
                  <button type="button" data-testid="qp-preview-btn" className="tm-info-button" style={{ background: '#eef2ff', color: '#4338ca', borderColor: '#c7d2fe', whiteSpace: 'nowrap' }} onClick={() => setShowPreviewModal(true)}><Eye size={15}/> பிரிவியூ</button>
                </div>
                {activeItem.marksPerQuestion > 2 && (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) > 2 && (() => {
                  const otherChoiceExists = !activeItem.hasInternalChoice && blueprint.items.some(
                    other => other.id !== activeItem.id && Number(other.marksPerQuestion) === Number(activeItem.marksPerQuestion) && other.hasInternalChoice
                  );
                  return (
                    <label className="tm-choice-toggle" style={otherChoiceExists ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>
                      <input type="checkbox" disabled={otherChoiceExists} checked={!!activeItem.hasInternalChoice} onChange={e => toggleInternalChoice(e.target.checked)}/>
                      <span>Internal choice (A அல்லது B)</span>
                    </label>
                  );
                })()}
                {activeItem.hasInternalChoice && <div className="tm-choice-side tm-choice-side-b"><strong>வினா B</strong>{renderQuestionMetadata(true)}{renderQuestionBody(true)}</div>}
                {renderReviewSuggestions('option')}{renderReviewSuggestions('optionB')}
              </>}
            </section>

            <section className="tm-editor-card tm-answer-card">
              <div className="tm-card-heading">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {!blueprint.isLocked && (
                    <button
                      type="button"
                      title="விடையை மட்டும் நீக்குக"
                      aria-label="விடையை மட்டும் நீக்குக"
                      style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                      onClick={async () => {
                        const res = await Swal.fire({
                          title: 'விடையை மட்டும் நீக்கவா?',
                          text: 'இந்த வினாவுக்கான விடைப் பகுதி மட்டுமே நீக்கப்படும். வினா மாற்றப்படாது.',
                          icon: 'warning',
                          showCancelButton: true,
                          confirmButtonText: 'ஆம், நீக்கு',
                          cancelButtonText: 'ரத்து',
                          confirmButtonColor: '#dc2626',
                        });
                        if (!res.isConfirmed || !activeItem) return;
                        const clearAnswerPatch: Partial<BlueprintItem> = {
                          answerText: '',
                          answerPrompt: '',
                          answerBlocks: undefined,
                          mobileAnswerMode: 'paragraph',
                          structuredAnswers: [],
                          enableInputAnswer: false,
                          enableWriteContent: false,
                          enableFurtherInfo: false,
                          furtherInfo: '',
                          discourseId: undefined,
                          enableDiscourse: false,
                          ...(activeItem.hasInternalChoice ? {
                            answerTextB: '',
                            answerPromptB: '',
                            answerBlocksB: undefined,
                            mobileAnswerModeB: 'paragraph',
                            structuredAnswersB: [],
                            enableInputAnswerB: false,
                            enableWriteContentB: false,
                            enableFurtherInfoB: false,
                            furtherInfoB: '',
                            discourseIdB: undefined,
                            enableDiscourseB: false,
                          } : {}),
                        };
                        updateItem(activeItem.id, clearAnswerPatch);
                        await Swal.fire({ toast: true, position: 'top', title: 'விடை நீக்கப்பட்டது', icon: 'success', timer: 1600, showConfirmButton: false });
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                  <h2>விடை பகுதி</h2>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap' }}>
                  {!activeItem.hasInternalChoice && !(Number(activeItem.marksPerQuestion) >= 3 && Number(activeItem.marksPerQuestion) <= 6) && !blueprint.isLocked && (
                    <button
                      type="button"
                      data-testid="qp-auto-answer"
                      disabled={autoFillBusyKey === `ans:${getAutoKey(activeItem.id, false)}`}
                      onClick={() => void runAutoAnswerForSide(activeItem, false)}
                      className="tm-info-button"
                      style={{ background: '#059669', color: '#fff', borderColor: '#059669', whiteSpace: 'nowrap' }}
                    >
                      {autoFillBusyKey === `ans:${getAutoKey(activeItem.id, false)}` ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />} Auto Answer
                    </button>
                  )}
                  <span className={`tm-answer-state ${activeQuestionComplete ? 'ready' : ''}`}>{activeQuestionComplete ? <CheckCircle2 size={14}/> : <CircleHelp size={14}/>} {activeQuestionComplete ? 'முடிந்தது' : 'நிரப்பவும்'}</span>
                </div>
              </div>
              {[false, ...(activeItem.hasInternalChoice ? [true] : [])].map((optionB) => {
                const marks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
                const ready = optionB ? questionMetaBReady : questionMetaReady;
                const format = optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat;
                const discourseId = optionB ? activeItem.discourseIdB : activeItem.discourseId;
                const isThreeToSix = Number(marks) >= 3 && Number(marks) <= 6;
                const answerFormatEnabled = !isThreeToSix || !!(optionB ? activeItem.enableWriteContentB : activeItem.enableWriteContent);
                const furtherEnabled = !!(optionB ? activeItem.enableFurtherInfoB : activeItem.enableFurtherInfo);
                const furtherText = (optionB ? activeItem.furtherInfoB : activeItem.furtherInfo) || '';
                const promptVal = (optionB ? activeItem.answerPromptB : activeItem.answerPrompt) || '';
                const furtherReady = optionB ? isQuestionMetaComplete(activeItem, true) : questionMetaReady;
                const answerBusy = autoFillBusyKey === `ans:${getAutoKey(activeItem.id, optionB)}`;
                return (
                  <div key={optionB ? 'ans-b' : 'ans-a'} className={activeItem.hasInternalChoice ? (optionB ? 'tm-choice-side tm-choice-answer-b' : 'tm-choice-side tm-choice-answer-a') : ''}>
                    {activeItem.hasInternalChoice && !isThreeToSix && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                        <strong>{optionB ? 'விடை B' : 'விடை A'}</strong>
                        {!blueprint.isLocked && (
                          <button
                            type="button"
                            data-testid="qp-auto-answer"
                            disabled={answerBusy}
                            onClick={() => void runAutoAnswerForSide(activeItem, optionB)}
                            className="tm-info-button"
                            style={{ background: '#059669', color: '#fff', borderColor: '#059669', whiteSpace: 'nowrap' }}
                          >
                            {answerBusy ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />} Auto Answer
                          </button>
                        )}
                      </div>
                    )}
                    {isThreeToSix ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                          <label className="tm-further-info-toggle" style={{ margin: 0 }}>
                            <input
                              type="checkbox"
                              checked={answerFormatEnabled}
                              disabled={!ready}
                              onChange={e => updateItem(activeItem.id, optionB ? { enableWriteContentB: e.target.checked, enableInputAnswerB: e.target.checked } : { enableWriteContent: e.target.checked, enableInputAnswer: e.target.checked })}
                            />
                            <span>விடை வடிவம்</span>
                          </label>
                          {answerFormatEnabled && !blueprint.isLocked && (
                            <button
                              type="button"
                              data-testid="qp-auto-answer"
                              disabled={answerBusy}
                              onClick={() => void runAutoAnswerForSide(activeItem, optionB)}
                              className="tm-info-button"
                              style={{ background: '#059669', color: '#fff', borderColor: '#059669', whiteSpace: 'nowrap' }}
                            >
                              {answerBusy ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />} Auto Answer
                            </button>
                          )}
                        </div>
                        {answerFormatEnabled && answerBusy && (
                          <div
                            data-testid="qp-auto-answer-loading"
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 12px', marginBottom: '8px', borderRadius: '8px', background: '#eef2ff', border: '1px solid #c7d2fe', color: '#4338ca', fontSize: '12px', fontWeight: 700 }}
                          >
                            <RefreshCw size={14} className="animate-spin" />
                            <span>AI வினா-விடை தயாராகிறது...</span>
                          </div>
                        )}
                        {answerFormatEnabled && (
                          <div className="tm-answer-format-box">
                            <label className="tm-field-label" style={{ marginTop: 0 }}>
                              <span>விடைத் தலைப்பு <em>*</em></span>
                              <input
                                disabled={!ready}
                                value={promptVal}
                                placeholder="விடைத் தலைப்பு"
                                onChange={e => updateItem(activeItem.id, optionB
                                  ? { answerPromptB: e.target.value, mobileAnswerModeB: activeItem.mobileAnswerModeB || 'paragraph' }
                                  : { answerPrompt: e.target.value, mobileAnswerMode: activeItem.mobileAnswerMode || 'paragraph' }
                                )}
                              />
                            </label>
                            {renderAnswerBody(optionB)}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {!isSR1(format) && !discourseId && (
                          <label className="tm-field-label">
                            <span>விடைத் தலைப்பு <em>*</em></span>
                            <input
                              disabled={!ready}
                              required
                              value={promptVal}
                              placeholder="விடைத் தலைப்பு (கட்டாயம்)"
                              onChange={e => updateItem(activeItem.id, optionB
                                ? { answerPromptB: e.target.value, mobileAnswerModeB: activeItem.mobileAnswerModeB || 'paragraph' }
                                : { answerPrompt: e.target.value, mobileAnswerMode: activeItem.mobileAnswerMode || 'paragraph' }
                              )}
                            />
                          </label>
                        )}
                        {renderAnswerBody(optionB)}
                      </>
                    )}
                    {discourseId && discourseRequired(marks) && <RubricsPreview discourse={discourses.find(d => d.id === discourseId)} />}
                    <label className="tm-further-info-toggle">
                      <input
                        type="checkbox"
                        checked={furtherEnabled}
                        disabled={!furtherReady}
                        onChange={e => updateItem(activeItem.id, optionB ? { enableFurtherInfoB: e.target.checked } : { enableFurtherInfo: e.target.checked })}
                      />
                      <span>Further Information</span>
                    </label>
                    {furtherEnabled && (
                      <label className="tm-field-label">
                        <textarea
                          disabled={!furtherReady}
                          rows={3}
                          value={furtherText}
                          placeholder="Further Information..."
                          onChange={e => updateItem(activeItem.id, optionB ? { furtherInfoB: e.target.value } : { furtherInfo: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </section>

            <div className="tm-question-stepper">
              <button disabled={!previousQuestion} onClick={() => {
                if (!previousQuestion) return;
                setHighlightMissingMarkKeys(new Set());
                setActiveQuestionId(previousQuestion.id);
                setSpellIssues([]);
                window.setTimeout(() => {
                  const card = mobileRootRef.current?.querySelector('.tm-question-card') as HTMLElement | null;
                  card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  const target = card?.querySelector('[data-paste-target="question"][contenteditable="true"], .tm-question-pattern-content textarea, .tm-question-pattern-content input:not([type="checkbox"]):not([type="radio"]), .tm-question-card textarea') as HTMLElement | null;
                  target?.focus();
                }, 60);
              }}>
                <ArrowLeft size={16}/> முந்தைய வினா {previousQuestion?.qNo || ''}
              </button>
              <button disabled={!nextQuestion} onClick={() => {
                if (!nextQuestion) return;
                const missingMarks = getMissingAnswerMarkKeys(activeItem);
                if (missingMarks.size > 0) {
                  setHighlightMissingMarkKeys(missingMarks);
                  void Swal.fire({
                    title: 'மதிப்பெண் (Mark) தேவை',
                    text: 'விடை உள்ளீடு செய்யப்பட்ட இடத்திற்கு அருகில் உள்ள Mark இன்புட் காலியாக உள்ளது. சிவப்பு நிறத்தில் காட்டப்பட்டுள்ள Mark இன்புட்டை நிரப்பிய பின் அடுத்த வினாவிற்குச் செல்லவும்.',
                    icon: 'warning',
                    confirmButtonText: 'சரி'
                  });
                  return;
                }
                setHighlightMissingMarkKeys(new Set());
                setActiveQuestionId(nextQuestion.id);
                setSpellIssues([]);
                window.setTimeout(() => {
                  const card = mobileRootRef.current?.querySelector('.tm-question-card') as HTMLElement | null;
                  card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  const target = card?.querySelector('[data-paste-target="question"][contenteditable="true"], .tm-question-pattern-content textarea, .tm-question-pattern-content input:not([type="checkbox"]):not([type="radio"]), .tm-question-card textarea') as HTMLElement | null;
                  if (target) {
                    target.focus();
                    if (target.isContentEditable) {
                      const range = document.createRange();
                      range.selectNodeContents(target);
                      range.collapse(false);
                      const sel = window.getSelection();
                      sel?.removeAllRanges();
                      sel?.addRange(range);
                    }
                  }
                }, 60);
              }}>
                அடுத்த வினா {nextQuestion?.qNo || ''} <ChevronRight size={16}/>
              </button>
            </div>
          </> : <div className="tm-empty-state"><BookOpen size={28}/><span>வினா தரவு இல்லை.</span></div>}
        </div>
      </div>

      {showInfo && activeItem && <div className="tm-drawer-backdrop" role="presentation" onClick={() => setShowInfo(false)}><aside className="tm-info-drawer" role="dialog" aria-modal="true" aria-label="வினா தகவல்" onClick={e => e.stopPropagation()}><div className="tm-drawer-head"><div><span>QUESTION DETAILS</span><h2>வினா விவரங்கள்</h2></div><button className="tm-icon-button" onClick={() => setShowInfo(false)} aria-label="மூடு"><X size={21}/></button></div><div className="tm-drawer-scroll"><div className="tm-info-qno"><span>{activeItem.qNo || 'வினா'}</span><b>{formatMobileMark(activeItem.marksPerQuestion)} Markகள்</b></div><InfoRow label="தேர்வு" value={blueprint.questionPaperTypeName}/><InfoRow label="பாடம்" value={blueprint.subject}/><InfoRow label="வகுப்பு" value={String(blueprint.classLevel)}/><InfoRow label="Term" value={blueprint.examTerm}/><InfoRow label="Unit" value={curriculum.units.find(u => u.id === activeItem.unitId)?.name || '—'}/><InfoRow label="பாடப்பகுதி" value={curriculum.units.flatMap(u => u.subUnits).find(s => s.id === activeItem.subUnitId)?.name || '—'}/><InfoRow label="Knowledge Level" value={activeItem.knowledgeLevel}/><InfoRow label="Cognitive Process" value={activeItem.cognitiveProcess}/><InfoRow label="வினா Type" value={activeItem.itemFormat}/><InfoRow label="Question count" value={String(activeItem.questionCount)}/><InfoRow label="மொத்த Mark" value={formatMobileMark(activeItem.totalMarks)}/><InfoRow label="Section" value={currentPaperType?.sections.find(s => s.id === activeItem.sectionId)?.instruction || currentPaperType?.sections.find(s => s.id === activeItem.sectionId)?.id || '—'}/><InfoRow label="Learning outcome" value={curriculum.units.find(u => u.id === activeItem.unitId)?.subUnits.find(s => s.id === activeItem.subUnitId)?.learningOutcomes || curriculum.units.find(u => u.id === activeItem.unitId)?.learningOutcomes || '—'}/><InfoRow label="Discourse" value={discourses.find(d => d.id === activeItem.discourseId)?.name || 'தேர்வு செய்யப்படவில்லை'}/><InfoRow label="உறுதி நிலை" value={activeQuestionComplete ? 'வினா + விடை முடிந்தது' : 'இன்னும் நிரப்ப வேண்டும்'}/></div><button className="tm-primary-action tm-drawer-done" onClick={() => setShowInfo(false)}>முடிந்தது</button></aside></div>}
      <QuestionPreviewModal
        isOpen={showPreviewModal}
        onClose={() => setShowPreviewModal(false)}
        item={activeItem}
        questionNumber={activeItem?.qNo}
      />
    </div>
  );
};
