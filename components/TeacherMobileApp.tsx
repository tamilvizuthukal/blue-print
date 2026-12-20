import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import {
  ArrowLeft, BookOpen, Check, CheckCircle2, ChevronRight, Clipboard, Copy, Eye, Image as ImageIcon, List, ListOrdered,
  FileText, Grid2X2, Info, Layers3, ListChecks, LoaderCircle, LockKeyhole, Columns2,
  PencilLine, Search, Share2, SpellCheck2, Table2, BarChart3, Plus, UserRound, Users, LogOut,
  Trash2, X, Save, CircleHelp, GraduationCap, ChartNoAxesCombined, ClipboardList, Sparkles, Scale, Lock, Undo2, Redo2,
  AlignLeft, AlignCenter, AlignRight, ZoomIn, ZoomOut
} from 'lucide-react';
import { useUndoRedoHistory } from '../hooks/useUndoRedoHistory';
import {
  Blueprint, BlueprintItem, ClassLevel, CognitiveProcess, Curriculum,
  Discourse, ExamTerm, ItemFormat, KnowledgeLevel, MatchLabelStyle, QuestionPaperType,
  Role, StructuredQuestionContent, UnitWeightage, User
} from '../types';
import {
  filterCurriculumByTerm, generateBlueprintTemplate, getAllAccessibleBlueprints,
  getBlueprintById, getCurrentAcademicYear, getDB, initDB, getDiscourses, getFilteredCurriculum,
  getQuestionPaperTypes, saveBlueprint, reviewQuestionWithGemini,
  getManagedExams, isBlueprintExamActive,
  getShareableUsers, shareBlueprint, removeShare, getSharedWithUsers,
  QuestionReviewSuggestion
} from '../services/db';
import { ensureBlueprintItemsHaveQNo, sortBlueprintItems } from '../utils/reportCalculations';
import { getDiscoursesForBlueprintItem } from '../utils/discourseFilters';
import { validateUnitWeightages, evaluateShortResponseQuota } from '../utils/weightageValidation';
import { BlueprintMatrix } from './BlueprintMatrix';
import StructuredQuestionEditor from './StructuredQuestionEditor';
import { QuestionPreviewModal } from './QuestionPreviewModal';
import { convertAnswerBlocksToHtml, parseDisplayMark } from './UniversalAnswerBuilder';
import type { TeacherWorkspaceNavState } from '../App';
import { GrammarHighlightEditor } from './GrammarHighlightEditor';
import {
  createHtmlTable, createImageElement, ImageToolbarPanel, insertNodeAtEditorCursor, insertTableOnNextLine,
  TableContextMenu, TableInsertModal, TablePropertiesModal, uploadQuestionImage
} from './QuestionRichTableTools';
import { ReportsView } from './ReportsView';
import { WeightageConfigView } from './WeightageConfigView';
import UserProfile from './UserProfile';
import TextbookViewer from './TextbookViewer';
import { useExport } from '../hooks/useExport';
import { idbPutRecord, idbDeleteRecord } from '../utils/offlineIdb';
import { applyLocalAutoDetection, buildWordSunAnswerPatch, distributeAutoMarks, executeQpAutoFill, parseQuestionOptionsFromText, stripHtmlPlain } from '../utils/qpAutoFill';
import { matchLabelText } from '../questionPaper/matchLabels';
import { scheduleTextareaFit, scheduleAllTextareasFit } from '../utils/textareaAutoFit';
import {
  isNonEmpty, normalizeItemFormat, isSR1, isSR2, isFormatAllowedForMarks,
  discourseRequired, getMC, getMatch, isQuestionMetaComplete, isItemComplete
} from '../utils/questionValidation';
import { cleanBlueprintItemQuestionsOnSave, findDoubleSpaceHighlights, findQuestionTextErrorHighlights, getQuestionTextValidationErrorsForSide, syncQuestionEditorCssHighlights } from '../utils/questionTextValidation';
import './TeacherMobileApp.css';

const USER_NAME_GRADIENTS = [
  'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
  'linear-gradient(135deg, #059669 0%, #0d9488 100%)',
  'linear-gradient(135deg, #e11d48 0%, #ea580c 100%)',
  'linear-gradient(135deg, #4f46e5 0%, #06b6d4 100%)',
  'linear-gradient(135deg, #9333ea 0%, #ec4899 100%)',
  'linear-gradient(135deg, #d97706 0%, #dc2626 100%)',
  'linear-gradient(135deg, #0284c7 0%, #4338ca 100%)',
  'linear-gradient(135deg, #16a34a 0%, #2563eb 100%)',
];

function getUserNameStyle(user: { id?: string; username?: string; name?: string }): React.CSSProperties {
  const displayName = String(user.name || user.username || '').trim();
  const seed = String(user.id || user.username || displayName || 'teacher');
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  const gradient = USER_NAME_GRADIENTS[Math.abs(hash) % USER_NAME_GRADIENTS.length];
  const len = displayName.length;
  const fontSize =
    len <= 14
      ? 'clamp(17px, 4.8vw, 22px)'
      : len <= 20
      ? 'clamp(15px, 4.1vw, 19px)'
      : len <= 28
      ? 'clamp(13px, 3.4vw, 16px)'
      : 'clamp(11.5px, 2.9vw, 14px)';

  return {
    backgroundImage: gradient,
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    color: 'transparent',
    WebkitTextFillColor: 'transparent',
    fontSize,
  };
}

type Screen = 'exams' | 'exam-home' | 'weightage' | 'blueprint' | 'questions' | 'reports' | 'analysis' | 'share' | 'profile' | 'textbook';
type SpellTarget = 'question' | 'answer';
type NetworkStatus = 'offline' | 'online-recovered' | 'slow' | 'fast';

interface BlueprintDraftRecord {
  blueprint: Blueprint;
  updatedAt: string;
  serverUpdatedAt?: string;
}

const bpDraftKey = (userId: string, bpId: string) => `bp_draft_${userId}_${bpId}`;
const bpPendingSyncKey = (userId: string) => `bp_pending_sync_${userId}`;

function readBlueprintDraft(userId: string, bpId: string): BlueprintDraftRecord | null {
  try {
    const raw = localStorage.getItem(bpDraftKey(userId, bpId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BlueprintDraftRecord;
    return parsed?.blueprint ? parsed : null;
  } catch {
    return null;
  }
}

function writeBlueprintDraft(userId: string, bp: Blueprint, serverUpdatedAt?: string): void {
  const record: BlueprintDraftRecord = {
    blueprint: bp,
    updatedAt: bp.updatedAt || new Date().toISOString(),
    serverUpdatedAt
  };
  void idbPutRecord('drafts', { id: bpDraftKey(userId, bp.id), ...record });
  try {
    localStorage.setItem(bpDraftKey(userId, bp.id), JSON.stringify(record));
  } catch {
    // IndexedDB holds large drafts even if localStorage quota is exceeded
  }
}

function clearBlueprintDraft(userId: string, bpId: string): void {
  void idbDeleteRecord('drafts', bpDraftKey(userId, bpId));
  try {
    localStorage.removeItem(bpDraftKey(userId, bpId));
  } catch {}
}

function readPendingSyncMap(userId: string): Record<string, Blueprint> {
  try {
    const raw = localStorage.getItem(bpPendingSyncKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function queuePendingSyncBlueprint(userId: string, bp: Blueprint): void {
  try {
    const map = readPendingSyncMap(userId);
    map[bp.id] = bp;
    localStorage.setItem(bpPendingSyncKey(userId), JSON.stringify(map));
  } catch {}
}

function removePendingSyncBlueprint(userId: string, bpId: string): void {
  try {
    const map = readPendingSyncMap(userId);
    if (!(bpId in map)) return;
    delete map[bpId];
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(bpPendingSyncKey(userId));
    } else {
      localStorage.setItem(bpPendingSyncKey(userId), JSON.stringify(map));
    }
  } catch {}
}

function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (error instanceof TypeError) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('load failed') ||
    msg.includes('offline')
  );
}

function getConnectionQuality(): 'slow' | 'fast' {
  if (typeof navigator === 'undefined') return 'fast';
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; rtt?: number; downlink?: number };
    mozConnection?: { effectiveType?: string; rtt?: number; downlink?: number };
    webkitConnection?: { effectiveType?: string; rtt?: number; downlink?: number };
  };
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  if (!conn) return 'fast';
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return 'slow';
  if (typeof conn.rtt === 'number' && conn.rtt > 600) return 'slow';
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 0.4) return 'slow';
  return 'fast';
}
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
const stripLeadingNbsp = (value?: string): string => {
  if (!value) return '';
  let result = value.replace(/^(?:\s|&amp;nbsp;|&nbsp;|\u00a0)+/gi, '');
  let prev: string;
  do {
    prev = result;
    result = result.replace(/^((?:<(?:p|div|span|strong|em|b|i|u)\b[^>]*>\s*)+)(?:&amp;nbsp;|&nbsp;|\u00a0|\s)+/gi, '$1');
  } while (result !== prev);
  return result;
};
const stripHtml = (value?: string) => (value || '').replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;nbsp;|&nbsp;|\u00a0/gi, ' ').replace(/&amp;/gi, '&').trim();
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
const MATCH_LABEL_STYLES: Array<{ value: MatchLabelStyle; label: string }> = [
  { value: 'ta', label: 'அ)' },
  { value: '1', label: '1.' },
  { value: 'a', label: 'a)' },
  { value: 'A', label: 'A)' },
  { value: 'i', label: 'i)' },
  { value: 'none', label: 'None' },
];
function structuredQuestionText(content?: StructuredQuestionContent): string {
  if (!content || content.type === 'text') return '';
  if (content.type === 'multiple_choice') return content.multipleChoice?.prompt || '';
  if (content.type === 'match_pairs') return [content.matchPairs?.prompt, ...(content.matchPairs?.leftItems || []).map(row => row.text), ...(content.matchPairs?.rightItems || []).map(row => row.text)].filter(Boolean).join('\n');
  if (content.type === 'profile_table') return [content.profileTable?.prompt, ...(content.profileTable?.rows || []).map(row => `${row.label}: ${row.value}`)].filter(Boolean).join('\n');
  if (content.type === 'word_sun') return [content.wordSun?.prompt, content.wordSun?.centerText, ...(content.wordSun?.nodes || []).map(node => node.isBlank ? '____________' : node.text)].filter(Boolean).join('\n');
  if (content.type === 'passage_qa') return [content.passageQA?.prompt, content.passageQA?.passage, ...(content.passageQA?.questions || []).map(q => `${q.qNo} ${q.text} (${q.marks})`)].filter(Boolean).join('\n');
  return '';
}

function questionTableHtml(rows: string[][], bordered: boolean, widths: number[] = []) {
  const count = Math.max(1, ...rows.map(row => row.length));
  return `<table style="width:100%;border-collapse:collapse"><tbody>${rows.map(row => `<tr>${Array.from({ length: count }, (_, i) => `<td style="${bordered ? 'border:1px solid #333;' : 'border:0;'}width:${widths[i] || Math.floor(100 / count)}%;padding:4px">${htmlEscape(row[i] || '').replace(/\n/g, '<br/>')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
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

function normalizeCognitiveProcess(value?: CognitiveProcess): CognitiveProcess {
  const text = String(value || '');
  const match = Object.values(CognitiveProcess).find(option => option === text || option.replace(/^CP[₁₂₃₄₅₆₇]\s*/, '') === text.replace(/^CP\d\s*[-:]?\s*/i, '').trim());
  return match || CognitiveProcess.CP1;
}

// Question format toggles (பத்தி / டேபிள் / லிஸ்ட் / ஸ்பிளிட் லிஸ்ட்) are not
// needed for now. They stay in the code so they can be shown again later.
const SHOW_QUESTION_MODE_SELECTOR = false;

function ContentModeSelector({ value, onChange, disabled = false, title, hidden = false }: { value: ContentMode; onChange: (mode: ContentMode) => void; disabled?: boolean; title: string; hidden?: boolean }) {
  if (hidden) return null;
  const modes: [ContentMode, string, React.ReactNode][] = [['paragraph', 'பத்தி', 'பத்தி'], ['table', 'டேபிள்', <Table2 size={15}/>], ['list', 'லிஸ்ட்', <List size={15}/>], ['split_list', 'ஸ்பிளிட் லிஸ்ட்', <Columns2 size={15}/>]];
  return <div className="tm-answer-mode-row"><span>{title}</span><div>{modes.map(([mode, label, content]) => <button key={mode} title={label} aria-label={label} disabled={disabled} className={value === mode ? 'active' : ''} onClick={() => onChange(mode)}>{content}</button>)}</div></div>;
}

function StructuredItemsEditor({ mode, block, disabled, onChange, value, onTextChange, pasteTarget, onCheck, checkBusy, onCopy, onPaste, missingMarkKeys, keyPrefix = 'a', hideListStyle = false, hideMarks = false }: { mode: ContentMode; block: any; disabled?: boolean; onChange: (block: any) => void; value?: string; onTextChange?: (value: string) => void; pasteTarget?: SpellTarget; onCheck?: () => void; checkBusy?: boolean; onCopy?: () => void; onPaste?: () => void; missingMarkKeys?: Set<string>; keyPrefix?: string; hideListStyle?: boolean; hideMarks?: boolean }) {
  const items = block?.items || [];
  const listStyle = (block?.listStyle || 'ta') as ListStyle;
  const listStyleControl = <label className="tm-list-style-control"><span>லிஸ்ட் வகை</span><select value={listStyle} disabled={disabled} onChange={event => onChange({ ...block, listStyle: event.target.value as ListStyle })}><option value="ta">அ)</option><option value="1">1)</option><option value="a">a)</option><option value="i">i)</option><option value="bullet">• Bullet</option><option value="none">None</option></select></label>;
  if (mode === 'paragraph') return <div className="tm-paragraph-block">
    {onTextChange && <div className="tm-paragraph-editor-row">
      <div className="tm-field-label" style={{ flex: '1 1 0%', minWidth: 0, margin: 0 }} role="group" aria-label="விடை உரை"><RichTextEditor pasteTarget={pasteTarget} value={value || ''} disabled={disabled} placeholder="விடையை இங்கே எழுதவும்…" onChange={onTextChange} onCheck={onCheck} checkBusy={checkBusy} onCopy={onCopy} onPaste={onPaste}/></div>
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

interface TeacherMobileAppProps {
  user: User;
  onLogout: () => void;
  onUpdateUser: (user: User) => void;
  workspaceNav?: TeacherWorkspaceNavState;
  onWorkspaceNavChange?: (next: TeacherWorkspaceNavState) => void;
}

export default function TeacherMobileApp({ user, onLogout, onUpdateUser, workspaceNav, onWorkspaceNavChange }: TeacherMobileAppProps) {
  const { handleDownloadPDF: exportPDF, handleDownloadWord: exportWord } = useExport();
  const [screen, setScreen] = useState<Screen>('exams');
  const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
  const [paperTypes, setPaperTypes] = useState<QuestionPaperType[]>([]);
  const [curriculums, setCurriculums] = useState<Curriculum[]>([]);
  const [discourses, setDiscourses] = useState<Discourse[]>([]);
  const [blueprint, setBlueprint] = useState<Blueprint | null>(null);
  const savedBlueprintSnapshot = useRef<string | null>(null);
  const serverUpdatedAtRef = useRef<string | undefined>(undefined);
  const blueprintRef = useRef<Blueprint | null>(null);
  const hasUnsavedChangesRef = useRef(false);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() => Object.keys(readPendingSyncMap(user.id)).length);
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus>(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
    return getConnectionQuality();
  });
  const onlineRecoverTimerRef = useRef<number | null>(null);
  const syncingPendingRef = useRef(false);
  const mobileRootRef = useRef<HTMLDivElement>(null);
  const [curriculum, setCurriculum] = useState<Curriculum | null>(null);
  const [shareableUsers, setShareableUsers] = useState<User[]>([]);
  const [sharedUsers, setSharedUsers] = useState<User[]>([]);
  const [selectedShareUserId, setSelectedShareUserId] = useState('');
  const [shareLoading, setShareLoading] = useState(false);
  const [shareBusyUserId, setShareBusyUserId] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingBlueprint, setLoadingBlueprint] = useState(false);
  const [openingBlueprintId, setOpeningBlueprintId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [activeQuestionId, setActiveQuestionId] = useState('');
  const questionPickerRef = useRef<HTMLDivElement>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [showTextbookDrawer, setShowTextbookDrawer] = useState(false);
  const [reportZoom, setReportZoom] = useState(1);
  const [spellTarget, setSpellTarget] = useState<SpellTarget>('question');
  const [spellIssues, setSpellIssues] = useState<QuestionReviewSuggestion[]>([]);
  const [spellBusy, setSpellBusy] = useState(false);
  const [profileIsIncomplete, setProfileIsIncomplete] = useState(false);
  const [highlightMissingMarkKeys, setHighlightMissingMarkKeys] = useState<Set<string>>(new Set());
  const formatDraftCacheRef = useRef<Record<string, Partial<BlueprintItem>>>({});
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
      curriculum,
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
      curriculum,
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

  const getMissingAnswerMarkKeys = (item: BlueprintItem | null): Set<string> => {
    const missing = new Set<string>();
    if (!item) return missing;
    const hasText = (v?: string) => String(v || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0;
    const isEmptyMark = (m: unknown) => m === undefined || m === null || String(m).trim() === '';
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

  const profileFields: (keyof User)[] = ['name', 'email', 'phoneNumber', 'dob', 'pen', 'designation', 'joinDate', 'schoolName', 'district', 'bankAccountNumber', 'bankIfsc'];
  useEffect(() => {
    scheduleAllTextareasFit(mobileRootRef.current);
  }, [screen, activeQuestionId]);

  useEffect(() => {
    const incomplete = profileFields.some(field => !user[field] || String(user[field]).trim() === '');
    setProfileIsIncomplete(incomplete);
    if (incomplete) setScreen('profile');
  }, [user]);

  const loadLists = useCallback(async () => {
    setLoading(true);
    try {
      const [bps, pts, cur, ds, managedExams] = await Promise.all([
        getAllAccessibleBlueprints(user.id), getQuestionPaperTypes(), getFilteredCurriculum(), getDiscourses(),
        getManagedExams().catch(() => [])
      ]);
      const hasSharedWithoutName = bps.some(bp => bp.ownerId && bp.ownerId !== user.id && !bp.ownerName);
      let ownerNameMap: Record<string, string> = {};
      if (hasSharedWithoutName) {
        try {
          const allUsers = await getShareableUsers();
          ownerNameMap = Object.fromEntries(allUsers.map(u => [u.id, u.name || u.username]));
        } catch {
          ownerNameMap = {};
        }
      }
      const enrichedBps = bps.map(bp =>
        bp.ownerId && bp.ownerId !== user.id && !bp.ownerName && ownerNameMap[bp.ownerId]
          ? { ...bp, ownerName: ownerNameMap[bp.ownerId] }
          : bp
      );
      setBlueprints(enrichedBps.filter(bp => isBlueprintExamActive(bp, managedExams)).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      setPaperTypes(pts);
      setCurriculums(cur);
      setDiscourses(ds || []);
    } catch (error) {
      await Swal.fire({ title: 'தரவை ஏற்ற முடியவில்லை', text: error instanceof Error ? error.message : 'தயவுசெய்து மீண்டும் முயற்சிக்கவும்.', icon: 'error', confirmButtonText: 'சரி' });
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  useEffect(() => { void loadLists(); }, [loadLists]);

  const currentPaperType = useMemo(() => paperTypes.find(p => p.id === blueprint?.questionPaperTypeId), [paperTypes, blueprint?.questionPaperTypeId]);
  const hasUnsavedChanges = blueprint !== null && JSON.stringify(blueprint) !== savedBlueprintSnapshot.current;
  blueprintRef.current = blueprint;
  hasUnsavedChangesRef.current = hasUnsavedChanges;

  useEffect(() => {
    if (!blueprint || !hasUnsavedChanges) return;
    writeBlueprintDraft(user.id, blueprint, serverUpdatedAtRef.current);
  }, [blueprint, hasUnsavedChanges, user.id]);

  const flushPendingSync = useCallback(async () => {
    if (syncingPendingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const pendingMap = readPendingSyncMap(user.id);
    const pendingList = Object.values(pendingMap);
    if (pendingList.length === 0) {
      setPendingSyncCount(0);
      return;
    }
    syncingPendingRef.current = true;
    let syncedCount = 0;
    try {
      for (const pendingBp of pendingList) {
        try {
          await saveBlueprint(pendingBp);
          removePendingSyncBlueprint(user.id, pendingBp.id);
          clearBlueprintDraft(user.id, pendingBp.id);
          syncedCount += 1;
          setBlueprints(old => old.map(bp => bp.id === pendingBp.id ? pendingBp : bp));
          if (blueprintRef.current?.id === pendingBp.id) {
            const currentTs = Date.parse(blueprintRef.current.updatedAt || '') || 0;
            const pendingTs = Date.parse(pendingBp.updatedAt || '') || 0;
            if (currentTs <= pendingTs) {
              savedBlueprintSnapshot.current = JSON.stringify(pendingBp);
              serverUpdatedAtRef.current = pendingBp.updatedAt;
              setBlueprint(pendingBp);
            }
          }
        } catch (err) {
          if (isNetworkFailure(err)) break;
        }
      }
      setPendingSyncCount(Object.keys(readPendingSyncMap(user.id)).length);
      if (syncedCount > 0) {
        await Swal.fire({
          toast: true,
          position: 'top',
          title: 'இணையம் இணைக்கப்பட்டது — மாற்றங்கள் சேமிக்கப்பட்டன',
          icon: 'success',
          timer: 2000,
          showConfirmButton: false
        });
      }
    } finally {
      syncingPendingRef.current = false;
    }
  }, [user.id]);

  useEffect(() => {
    setPendingSyncCount(Object.keys(readPendingSyncMap(user.id)).length);
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void flushPendingSync();
    }
    const nav = navigator as Navigator & {
      connection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
      mozConnection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
      webkitConnection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
    };
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;

    const handleOffline = () => {
      if (onlineRecoverTimerRef.current) {
        window.clearTimeout(onlineRecoverTimerRef.current);
        onlineRecoverTimerRef.current = null;
      }
      setNetworkStatus('offline');
    };
    const handleOnline = () => {
      if (onlineRecoverTimerRef.current) {
        window.clearTimeout(onlineRecoverTimerRef.current);
      }
      setNetworkStatus('online-recovered');
      onlineRecoverTimerRef.current = window.setTimeout(() => {
        onlineRecoverTimerRef.current = null;
        setNetworkStatus(getConnectionQuality());
      }, 3000);
      void flushPendingSync();
    };
    const handleConnectionChange = () => {
      if (!navigator.onLine) {
        setNetworkStatus('offline');
        return;
      }
      if (onlineRecoverTimerRef.current === null) {
        setNetworkStatus(getConnectionQuality());
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    conn?.addEventListener?.('change', handleConnectionChange);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      conn?.removeEventListener?.('change', handleConnectionChange);
      if (onlineRecoverTimerRef.current) {
        window.clearTimeout(onlineRecoverTimerRef.current);
        onlineRecoverTimerRef.current = null;
      }
    };
  }, [user.id, flushPendingSync]);
  const sortedItems = useMemo(() => blueprint ? sortBlueprintItems(blueprint.items, curriculum, currentPaperType) : [], [blueprint, curriculum, currentPaperType]);
  const activeItem = useMemo(() => sortedItems.find(item => item.id === activeQuestionId) || sortedItems[0] || null, [sortedItems, activeQuestionId]);
  const activeQuestionIndex = activeItem ? sortedItems.findIndex(item => item.id === activeItem.id) : -1;
  const liveMissingMarkKeys = useMemo(() => getMissingAnswerMarkKeys(activeItem), [activeItem]);
  const previousQuestion = activeQuestionIndex > 0 ? sortedItems[activeQuestionIndex - 1] : undefined;
  const nextQuestion = activeQuestionIndex >= 0 ? sortedItems[activeQuestionIndex + 1] : undefined;
  useEffect(() => {
    if (screen !== 'questions' || !activeItem) return;
    if (blueprint?.id) {
      try { localStorage.setItem(`tm-last-q-${blueprint.id}`, activeItem.id); } catch {}
    }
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
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [screen, activeItem?.id, blueprint?.id]);
  const availableDiscourses = useMemo(() => activeItem && blueprint ? getDiscoursesForBlueprintItem(discourses, blueprint.subject, activeItem.marksPerQuestion, activeItem.itemFormat) : [], [discourses, activeItem, blueprint]);
  const questionMetaReady = !!activeItem && isQuestionMetaComplete(activeItem) && (!discourseRequired(activeItem.marksPerQuestion) || availableDiscourses.some(d => d.id === activeItem.discourseId));
  const questionMetaBReady = !!activeItem && isQuestionMetaComplete(activeItem, true) && (!discourseRequired(activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) || discourses.some(d => d.id === activeItem.discourseIdB && d.subject === blueprint?.subject && Number(d.marks) === Number(activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion)));
  const restoredBlueprintRef = useRef<string | null>(null);
  useEffect(() => {
    if (!workspaceNav?.blueprintId || workspaceNav.screen === 'exams' || blueprint || loading || loadingBlueprint) return;
    if (restoredBlueprintRef.current === workspaceNav.blueprintId) return;
    restoredBlueprintRef.current = workspaceNav.blueprintId;
    const targetScreen = workspaceNav.screen === 'profile' ? 'exam-home' : workspaceNav.screen;
    void openExam({ id: workspaceNav.blueprintId } as Blueprint, targetScreen);
  }, [workspaceNav?.blueprintId, workspaceNav?.screen, blueprint, loading, loadingBlueprint]);

  useEffect(() => {
    if (loading || loadingBlueprint) return;
    if (workspaceNav?.blueprintId && !blueprint && screen !== 'exams') return;
    const nextId = blueprint?.id || null;
    if (workspaceNav?.blueprintId !== nextId || workspaceNav?.screen !== screen) {
      onWorkspaceNavChange?.({ blueprintId: nextId, screen });
    }
  }, [screen, blueprint?.id]);

  const filteredExams = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return blueprints;
    return blueprints.filter(bp => [bp.questionPaperTypeName, bp.subject, bp.examTerm, bp.academicYear, bp.setId, String(bp.classLevel)].some(v => String(v || '').toLowerCase().includes(term)));
  }, [blueprints, search]);

  const openExam = async (listItem: Blueprint, targetScreen: Screen = 'exam-home') => {
    if (blueprintRef.current?.id === listItem.id && hasUnsavedChangesRef.current) {
      const safeTargetScreen = targetScreen === 'analysis' && !(blueprintRef.current.isWeightageConfigured || blueprintRef.current.isConfirmed)
        ? 'exam-home'
        : targetScreen;
      setScreen(safeTargetScreen);
      onWorkspaceNavChange?.({ blueprintId: blueprintRef.current.id, screen: safeTargetScreen });
      return;
    }
    setLoadingBlueprint(true);
    setOpeningBlueprintId(listItem.id);
    try {
      let full: Blueprint | undefined;
      let loadedFromOfflineCache = false;
      try {
        full = await getBlueprintById(listItem.id);
      } catch (fetchErr) {
        const pendingFallback = readPendingSyncMap(user.id)[listItem.id];
        const draftFallback = readBlueprintDraft(user.id, listItem.id)?.blueprint;
        if (isNetworkFailure(fetchErr) && (pendingFallback || draftFallback)) {
          full = pendingFallback || draftFallback;
          loadedFromOfflineCache = true;
        } else {
          throw fetchErr;
        }
      }
      if (!full) throw new Error('இந்தத் தேர்வைத் திறக்க முடியவில்லை.');
      const cur = curriculums.find(c => c.classLevel === full.classLevel && c.subject === full.subject) || null;
      let filtered = cur;
      if (cur) {
        try { filtered = filterCurriculumByTerm(getDB() || await initDB(), cur, full.examTerm) || cur; }
        catch (error) { console.warn('Could not apply term curriculum filter in the mobile view; showing the available curriculum.', error); }
      }
      const qNumbered = ensureBlueprintItemsHaveQNo(full.items, filtered, paperTypes.find(p => p.id === full.questionPaperTypeId));
      const preparedItems = qNumbered.map(item => {
        const normalized = { ...item };
        normalized.cognitiveProcess = normalizeCognitiveProcess(item.cognitiveProcess);
        if (item.cognitiveProcessB) normalized.cognitiveProcessB = normalizeCognitiveProcess(item.cognitiveProcessB);
        if (Number(normalized.marksPerQuestion) <= 2 || Number(normalized.marksPerQuestionB ?? normalized.marksPerQuestion) <= 2) normalized.hasInternalChoice = false;
        if (normalized.hasInternalChoice) normalized.timeB = normalized.time;
        const oldDiscourseA = discourses.find(d => d.id === normalized.discourseId);
        const oldRubricsA = oldDiscourseA?.rubrics?.map(r => `${r.point} — ${r.marks} Mark`).join('\n');
        if (oldRubricsA && normalized.answerText === oldRubricsA) { normalized.answerText = ''; normalized.answerBlocks = undefined; }
        if (oldDiscourseA && normalized.answerPrompt === oldDiscourseA.name) normalized.answerPrompt = '';
        if (!discourseRequired(normalized.marksPerQuestion) || !discourses.some(d => d.id === normalized.discourseId && d.subject === full.subject && Number(d.marks) === Number(normalized.marksPerQuestion))) {
          normalized.discourseId = undefined;
          normalized.enableDiscourse = false;
        }
        const marksB = normalized.marksPerQuestionB ?? normalized.marksPerQuestion;
        const oldDiscourseB = discourses.find(d => d.id === normalized.discourseIdB);
        const oldRubricsB = oldDiscourseB?.rubrics?.map(r => `${r.point} — ${r.marks} Mark`).join('\n');
        if (oldRubricsB && normalized.answerTextB === oldRubricsB) { normalized.answerTextB = ''; normalized.answerBlocksB = undefined; }
        if (oldDiscourseB && normalized.answerPromptB === oldDiscourseB.name) normalized.answerPromptB = '';
        if (normalized.hasInternalChoice && (!discourseRequired(marksB) || !discourses.some(d => d.id === normalized.discourseIdB && d.subject === full.subject && Number(d.marks) === Number(marksB)))) {
          normalized.discourseIdB = undefined;
          normalized.enableDiscourseB = false;
        }
        return normalized;
      });
      const prepared = { ...full, items: preparedItems };
      const preparedSnapshot = JSON.stringify(prepared);
      serverUpdatedAtRef.current = loadedFromOfflineCache ? undefined : prepared.updatedAt;
      savedBlueprintSnapshot.current = loadedFromOfflineCache ? null : preparedSnapshot;

      const draftRecord = readBlueprintDraft(user.id, prepared.id);
      const pendingRecord = readPendingSyncMap(user.id)[prepared.id];
      const serverTs = loadedFromOfflineCache ? 0 : (Date.parse(prepared.updatedAt || '') || 0);
      const draftTs = draftRecord ? (Date.parse(draftRecord.updatedAt || draftRecord.blueprint?.updatedAt || '') || 0) : 0;
      const pendingTs = pendingRecord ? (Date.parse(pendingRecord.updatedAt || '') || 0) : 0;

      let activeBlueprint = prepared;
      if (!loadedFromOfflineCache) {
        if (pendingRecord && pendingTs >= draftTs && (pendingTs > serverTs || (pendingTs === serverTs && JSON.stringify(pendingRecord) !== preparedSnapshot))) {
          activeBlueprint = pendingRecord;
        } else if (draftRecord && (draftTs > serverTs || (draftTs === serverTs && JSON.stringify(draftRecord.blueprint) !== preparedSnapshot))) {
          activeBlueprint = draftRecord.blueprint;
        }
      }

      setBlueprint(activeBlueprint);
      setCurriculum(filtered);
      const orderedItems = sortBlueprintItems(activeBlueprint.items, filtered, paperTypes.find(p => p.id === activeBlueprint.questionPaperTypeId));
      let savedLastId = '';
      try { savedLastId = localStorage.getItem(`tm-last-q-${activeBlueprint.id}`) || ''; } catch {}
      const restoredId = orderedItems.some(i => i.id === savedLastId) ? savedLastId : (orderedItems[0]?.id || '');
      const safeTargetScreen = targetScreen === 'analysis' && !(activeBlueprint.isWeightageConfigured || activeBlueprint.isConfirmed)
        ? 'exam-home'
        : targetScreen;
      setActiveQuestionId(restoredId);
      setScreen(safeTargetScreen);
      onWorkspaceNavChange?.({ blueprintId: activeBlueprint.id, screen: safeTargetScreen });
      setSpellIssues([]);
    } catch (error) {
      await Swal.fire({ title: 'தேர்வைத் திறக்க முடியவில்லை', text: error instanceof Error ? error.message : 'தரவுத் தொடர்பைச் சரிபார்க்கவும்.', icon: 'error', confirmButtonText: 'சரி' });
    } finally {
      setLoadingBlueprint(false);
      setOpeningBlueprintId(null);
    }
  };

  const updateItem = useCallback((id: string, field: keyof BlueprintItem | Partial<BlueprintItem>, value?: any) => {
    setBlueprint(previous => {
      if (!previous) return previous;
      const patch = typeof field === 'object' && field !== null ? field : { [field as keyof BlueprintItem]: value } as Partial<BlueprintItem>;
      const items = previous.items.map(item => {
        if (item.id !== id) return item;
        const next = { ...item, ...patch };
        if (patch.marksPerQuestion !== undefined || patch.questionCount !== undefined) {
          next.totalMarks = (Number(next.marksPerQuestion) || 0) * (Number(next.questionCount) || 0);
          if (!discourseRequired(next.marksPerQuestion) || (next.discourseId && !discourses.some(d => d.id === next.discourseId && d.subject === previous.subject && Number(d.marks) === Number(next.marksPerQuestion)))) {
            const previousDiscourse = discourses.find(d => d.id === item.discourseId);
            const previousRubrics = previousDiscourse?.rubrics?.map(r => `${r.point} — ${r.marks} Mark`).join('\n');
            if (previousRubrics && item.answerText === previousRubrics) { next.answerText = ''; next.answerBlocks = undefined; }
            if (previousDiscourse && item.answerPrompt === previousDiscourse.name) next.answerPrompt = '';
            next.discourseId = undefined;
            next.enableDiscourse = false;
          }
        }
        if (patch.marksPerQuestionB !== undefined && (!discourseRequired(next.marksPerQuestionB ?? next.marksPerQuestion) || (next.discourseIdB && !discourses.some(d => d.id === next.discourseIdB && d.subject === previous.subject && Number(d.marks) === Number(next.marksPerQuestionB ?? next.marksPerQuestion))))) {
          const previousDiscourse = discourses.find(d => d.id === item.discourseIdB);
          const previousRubrics = previousDiscourse?.rubrics?.map(r => `${r.point} — ${r.marks} Mark`).join('\n');
          if (previousRubrics && item.answerTextB === previousRubrics) { next.answerTextB = ''; next.answerBlocksB = undefined; }
          if (previousDiscourse && item.answerPromptB === previousDiscourse.name) next.answerPromptB = '';
          next.discourseIdB = undefined;
          next.enableDiscourseB = false;
        }
        if (next.hasInternalChoice) {
          if (patch.knowledgeLevel !== undefined) next.knowledgeLevelB = next.knowledgeLevel;
          if (patch.cognitiveProcess !== undefined) next.cognitiveProcessB = next.cognitiveProcess;
          if (!next.unitIdB) next.unitIdB = next.unitId;
          if (!next.subUnitIdB) next.subUnitIdB = next.subUnitId;
          // The B option of an internal choice always uses the time set for A.
          if (patch.time !== undefined) next.timeB = next.time;
          if (patch.hasInternalChoice === true && patch.timeB === undefined) next.timeB = next.time;
        }
        return next;
      });
      return { ...previous, items, isQuestionConfirmed: false, isAnswerKeyConfirmed: false, updatedAt: new Date().toISOString() };
    });
  }, [discourses]);

  const moveItem = useCallback((itemId: string, newUnitId: string, newSectionId: string, newSubUnitId?: string) => {
    if (!curriculum) return;
    const unit = curriculum.units.find(u => u.id === newUnitId);
    if (!unit) return;
    setBlueprint(previous => previous ? ({
      ...previous,
      items: previous.items.map(item => item.id === itemId ? {
        ...item, unitId: newUnitId, subUnitId: newSubUnitId || unit.subUnits[0]?.id || item.subUnitId,
        unitIdB: item.hasInternalChoice ? newUnitId : undefined,
        subUnitIdB: item.hasInternalChoice
          ? (item.unitId === newUnitId
              ? (item.subUnitIdB || item.subUnitId || newSubUnitId || unit.subUnits[0]?.id)
              : (newSubUnitId || unit.subUnits[0]?.id || item.subUnitIdB))
          : undefined
      } : item), updatedAt: new Date().toISOString()
    }) : previous);
  }, [curriculum]);

  const persistBlueprintToServerOrQueue = useCallback(async (toSave: Blueprint): Promise<'saved' | 'queued'> => {
    const queueLocally = () => {
      queuePendingSyncBlueprint(user.id, toSave);
      writeBlueprintDraft(user.id, toSave, serverUpdatedAtRef.current);
      setPendingSyncCount(Object.keys(readPendingSyncMap(user.id)).length);
      setBlueprint(toSave);
      setBlueprints(old => old.map(bp => bp.id === toSave.id ? toSave : bp));
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      queueLocally();
      return 'queued';
    }

    try {
      await saveBlueprint(toSave);
      savedBlueprintSnapshot.current = JSON.stringify(toSave);
      serverUpdatedAtRef.current = toSave.updatedAt;
      clearBlueprintDraft(user.id, toSave.id);
      removePendingSyncBlueprint(user.id, toSave.id);
      setPendingSyncCount(Object.keys(readPendingSyncMap(user.id)).length);
      setBlueprint(toSave);
      setBlueprints(old => old.map(bp => bp.id === toSave.id ? toSave : bp));
      return 'saved';
    } catch (error) {
      if (isNetworkFailure(error)) {
        queueLocally();
        return 'queued';
      }
      throw error;
    }
  }, [user.id]);

  const saveCurrent = useCallback(async (showToast = true) => {
    if (!blueprint) return;
    if (screen === 'questions') {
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
      if (blueprint.totalMarks > 0) {
        const srQuota = evaluateShortResponseQuota(blueprint.items, blueprint.totalMarks);
        if (srQuota.isOver) {
          const diff = Math.abs(srQuota.actualMarks - srQuota.maxTarget);
          await Swal.fire({
            title: 'SR1 / SR2 (10%) வரம்பு மீறல்',
            text: `SR1 மற்றும் SR2 வினாக்களின் மொத்த மதிப்பெண் 10% (${srQuota.maxTarget} மதிப்பெண்) மட்டுமே இருக்க வேண்டும். தற்போது ${srQuota.actualMarks} மதிப்பெண் உள்ளது (${diff} மதிப்பெண் அதிகம்).`,
            icon: 'error',
            confirmButtonText: 'சரி'
          });
          return;
        }
      }
    }
    const cleanedItems = screen === 'questions'
      ? blueprint.items.map(cleanBlueprintItemQuestionsOnSave)
      : blueprint.items;
    const toSave: Blueprint = {
      ...blueprint,
      items: cleanedItems,
      isBlueprintSaved: (screen === 'blueprint' || screen === 'questions') ? true : blueprint.isBlueprintSaved,
      isQuestionsSaved: screen === 'questions' ? true : blueprint.isQuestionsSaved,
      updatedAt: new Date().toISOString()
    };
    if (screen === 'questions') {
      setBlueprint(toSave);
    }
    setSaving(true);
    try {
      const status = await persistBlueprintToServerOrQueue(toSave);
      if (showToast) {
        if (status === 'queued') {
          await Swal.fire({ toast: true, position: 'top', title: 'உள்ளூரில் சேமிக்கப்பட்டது — இணையம் வந்ததும் ஒத்திசைக்கப்படும்', icon: 'info', timer: 2200, showConfirmButton: false });
        } else {
          await Swal.fire({ toast: true, position: 'top', title: 'சேமிக்கப்பட்டது', icon: 'success', timer: 1300, showConfirmButton: false });
        }
      }
    } catch (error) {
      await Swal.fire({ title: 'சேமிக்க முடியவில்லை', text: error instanceof Error ? error.message : 'பிறகு முயற்சிக்கவும்.', icon: 'error', confirmButtonText: 'சரி' });
      throw error;
    } finally {
      setSaving(false);
    }
  }, [blueprint, screen, sortedItems, activeItem, persistBlueprintToServerOrQueue]);

  const saveWeightages = async (weightages: UnitWeightage[], shouldRegenerate: boolean) => {
    if (!blueprint) return;
    const db = getDB() || await initDB();
    if (curriculum) {
      const normClass = (v: unknown) => {
        if (v === 'SSLC') return 'SSLC';
        const n = Number(v);
        return Number.isFinite(n) ? String(n) : String(v ?? '').trim();
      };
      const matchingAdminConfigs = (db.examConfigs || []).filter(
        c =>
          normClass(c.classLevel) === normClass(blueprint.classLevel) &&
          String(c.subject).trim() === String(curriculum.subject).trim() &&
          String(c.term).trim() === String(blueprint.examTerm).trim()
      );
      const adminConfig = matchingAdminConfigs[matchingAdminConfigs.length - 1];
      const check = validateUnitWeightages({
        classLevel: blueprint.classLevel,
        subject: curriculum.subject,
        examTerm: blueprint.examTerm,
        units: curriculum.units,
        weightages,
        adminWeightages: adminConfig?.weightages,
      });
      if (!check.ok) {
        await Swal.fire({
          title: 'வெய்டேஜ் பிழை',
          text: check.reasons.join(' '),
          icon: 'error',
          confirmButtonText: 'சரி',
        });
        return;
      }
    }
    let nextItems = blueprint.items;
    let nextConfirmed = blueprint.isConfirmed;
    let nextBlueprintSaved = blueprint.isBlueprintSaved;

    if (shouldRegenerate && curriculum) {
      const rawItems = generateBlueprintTemplate(db, curriculum, blueprint.examTerm, blueprint.questionPaperTypeId, weightages);
      nextItems = ensureBlueprintItemsHaveQNo(rawItems, curriculum, currentPaperType);
      nextConfirmed = false;
      nextBlueprintSaved = false;
    }

    const nextBp: Blueprint = {
      ...blueprint,
      weightages,
      isWeightageConfigured: true,
      items: nextItems,
      isConfirmed: nextConfirmed,
      isBlueprintSaved: nextBlueprintSaved,
      updatedAt: new Date().toISOString()
    };
    setSaving(true);
    try {
      const status = await persistBlueprintToServerOrQueue(nextBp);
      if (status === 'queued') {
        await Swal.fire({ toast: true, position: 'top', title: 'வெய்டேஜ் உள்ளூரில் சேமிக்கப்பட்டது — இணையம் வந்ததும் ஒத்திசைக்கப்படும்', icon: 'info', timer: 2200, showConfirmButton: false });
      } else {
        await Swal.fire({ toast: true, position: 'top', title: 'வெய்டேஜ் சேமிக்கப்பட்டது', icon: 'success', timer: 1300, showConfirmButton: false });
      }
      setScreen('blueprint');
    } catch (error) {
      await Swal.fire({ title: 'சேமிக்க முடியவில்லை', text: error instanceof Error ? error.message : 'மீண்டும் முயற்சிக்கவும்.', icon: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const regenerateBlueprint = async () => {
    if (!blueprint || !curriculum || blueprint.isLocked) return;
    const res = await Swal.fire({
      title: 'புதிய அமைப்பை உருவாக்கவா?',
      text: 'தற்போதைய வினா அமைப்புக்கு பதிலாக புதிய வெய்டேஜ் காம்பிநேஷன் உருவாக்கப்படும்.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'ஆம், உருவாக்கு',
      cancelButtonText: 'ரத்து'
    });
    if (!res.isConfirmed) return;
    try {
      const db = getDB() || await initDB();
      const rawItems = generateBlueprintTemplate(db, curriculum, blueprint.examTerm, blueprint.questionPaperTypeId, blueprint.weightages);
      const nextItems = ensureBlueprintItemsHaveQNo(rawItems, curriculum, currentPaperType);
      const nextBp: Blueprint = { ...blueprint, items: nextItems, isConfirmed: false, isBlueprintSaved: false, updatedAt: new Date().toISOString() };
      setBlueprint(nextBp);
      await Swal.fire({ toast: true, position: 'top', title: 'புதிய காம்பிநேஷன் உருவாக்கப்பட்டது', icon: 'success', timer: 1300, showConfirmButton: false });
    } catch (error) {
      await Swal.fire({ title: 'உருவாக்க முடியவில்லை', text: error instanceof Error ? error.message : 'மீண்டும் முயற்சிக்கவும்.', icon: 'error' });
    }
  };

  const confirmBlueprint = async () => {
    if (!blueprint) return;
    const approved = { ...blueprint, isConfirmed: true, isBlueprintSaved: true, isWeightageConfigured: true, updatedAt: new Date().toISOString() };
    setBlueprint(approved);
    setSaving(true);
    try {
      const status = await persistBlueprintToServerOrQueue(approved);
      if (status === 'queued') {
        await Swal.fire({ toast: true, position: 'top', title: 'Blueprint உள்ளூரில் சேமிக்கப்பட்டது — இணையம் வந்ததும் ஒத்திசைக்கப்படும்', icon: 'info', timer: 2200, showConfirmButton: false });
      } else {
        await Swal.fire({ title: 'Blueprint உறுதி செய்யப்பட்டது', icon: 'success', confirmButtonText: 'சரி' });
      }
    } catch (error) {
      await Swal.fire({ title: 'சேமிக்க முடியவில்லை', text: error instanceof Error ? error.message : 'மீண்டும் முயற்சிக்கவும்.', icon: 'error' });
    } finally { setSaving(false); }
  };

  const confirmQuestionAnswers = async () => {
    if (!blueprint || completedCount !== blueprint.items.length) return;
    const srQuota = evaluateShortResponseQuota(blueprint.items, blueprint.totalMarks);
    if (srQuota.isUnder || srQuota.isOver) {
      const diff = Math.abs(srQuota.actualMarks - srQuota.targetMarks);
      await Swal.fire({
        title: 'SR1 / SR2 (10%) வரம்பு',
        text: `SR1 மற்றும் SR2 வினாக்களின் மொத்த மதிப்பெண் 10% (${srQuota.targetMarks} மதிப்பெண்) இருக்க வேண்டும். தற்போது ${srQuota.actualMarks} மதிப்பெண் உள்ளது (${srQuota.isOver ? `${diff} மதிப்பெண் அதிகம்` : `${diff} மதிப்பெண் குறைவு`}).`,
        icon: 'warning',
        confirmButtonText: 'சரி'
      });
      return;
    }
    const result = await Swal.fire({ title: 'வினாக்களையும் விடைகளையும் உறுதி செய்யவா?', text: 'உறுதி செய்த பிறகும் மாற்றங்களைச் செய்து மீண்டும் சேமிக்கலாம்.', icon: 'question', showCancelButton: true, confirmButtonText: 'உறுதி செய்', cancelButtonText: 'திரும்பு' });
    if (!result.isConfirmed) return;
    const next = { ...blueprint, isQuestionConfirmed: true, isAnswerKeyConfirmed: true, isQuestionsSaved: true, updatedAt: new Date().toISOString() };
    setBlueprint(next);
    setSaving(true);
    try {
      const status = await persistBlueprintToServerOrQueue(next);
      if (status === 'queued') {
        await Swal.fire({ toast: true, position: 'top', title: 'உள்ளூரில் சேமிக்கப்பட்டது — இணையம் வந்ததும் ஒத்திசைக்கப்படும்', icon: 'info', timer: 2200, showConfirmButton: false });
      } else {
        await Swal.fire({ title: 'வினா மற்றும் விடைகள் உறுதி செய்யப்பட்டன', icon: 'success', confirmButtonText: 'சரி' });
      }
    } catch (error) {
      await Swal.fire({ title: 'உறுதிப்படுத்த முடியவில்லை', text: error instanceof Error ? error.message : 'மீண்டும் முயற்சிக்கவும்.', icon: 'error' });
    } finally { setSaving(false); }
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

  // Structured patterns that contain their own answers should populate the
  // answer tab immediately, for both A and B internal-choice options.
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
  const updateQuestionTable = (optionB: boolean, rows: string[][], changes: { bordered?: boolean; columnWidths?: number[] } = {}) => {
    if (!activeItem) return;
    const current = optionB ? activeItem.questionBlocksB?.[0] : activeItem.questionBlocks?.[0];
    const bordered = changes.bordered ?? current?.bordered ?? true;
    const columnWidths = changes.columnWidths ?? current?.columnWidths ?? [];
    const block = { ...(current || {}), id: idOf(), type: 'table' as const, tableRows: rows, bordered, columnWidths };
    block.rowMarks = block.rowMarks || rows.map(() => '');
    const html = `${optionB ? activeItem.questionPromptB || '' : activeItem.questionPrompt || ''}${blockHTML(block, 'table', false)}`;
    updateItem(activeItem.id, optionB ? { mobileQuestionTextModeB: 'table', questionBlocksB: [block], questionTextB: html } : { mobileQuestionTextMode: 'table', questionBlocks: [block], questionText: html });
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
  const activeQuestionComplete = useMemo(() => activeItem && blueprint ? isItemComplete(activeItem, discourses, blueprint.subject) : false, [activeItem, blueprint, discourses]);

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

  const runGeminiReview = async () => {
    if (!activeItem) return;
    setSpellBusy(true);
    setSpellTarget('question');
    try {
      const mc = getMC(activeItem);
      const result = await reviewQuestionWithGemini({
        questionText: stripHtml(activeItem.questionPrompt ?? activeItem.questionText), answerText: currentAnswerText,
        options: isSR1(activeItem.itemFormat) || isSR2(activeItem.itemFormat) ? mc.options.map(o => o.text) : undefined,
        questionTextB: stripHtml(activeItem.questionPromptB ?? activeItem.questionTextB), answerTextB: currentAnswerTextB,
        optionsB: activeItem.questionContentB?.multipleChoice?.options.map(o => o.text),
        marks: activeItem.marksPerQuestion, time: activeItem.time, questionType: activeItem.itemFormat,
        marksB: activeItem.marksPerQuestionB, timeB: activeItem.timeB, questionTypeB: activeItem.itemFormatB,
        discourseNotes: (discourses.find(d => d.id === activeItem.discourseId)?.rubrics || []).map(r => `${r.point} (${r.marks})`),
        discourseNotesB: (discourses.find(d => d.id === activeItem.discourseIdB)?.rubrics || []).map(r => `${r.point} (${r.marks})`)
      });
      setSpellIssues(result.suggestions);
      if (!result.suggestions.length) await Swal.fire({ title: 'ஆய்வு முடிந்தது', text: 'எழுத்து, வாக்கிய அமைப்பு அல்லது கருத்துப் பிழை எதுவும் கண்டறியப்படவில்லை.', icon: 'success', timer: 1800, showConfirmButton: false });
    } catch (error) {
      await Swal.fire({ title: 'Gemini ஆய்வு முடியவில்லை', text: error instanceof Error ? error.message : 'Gemini API அமைப்பைச் சரிபார்க்கவும்.', icon: 'error', confirmButtonText: 'சரி' });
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

  const loadShareData = async (bpId: string) => {
    setShareLoading(true);
    try {
      const [allUsers, shared] = await Promise.all([
        getShareableUsers(bpId),
        getSharedWithUsers(bpId),
      ]);
      setShareableUsers(allUsers.filter(u => u.id !== user.id && u.role !== 'ADMIN'));
      setSharedUsers(shared);
      setBlueprint(prev => prev && prev.id === bpId ? { ...prev, sharedWith: shared.map(s => s.id) } : prev);
    } catch {
      setShareToast({ type: 'error', text: 'ஆசிரியர் பட்டியலைப் பெற முடியவில்லை' });
    } finally {
      setShareLoading(false);
    }
  };

  const openShareScreen = () => {
    if (!blueprint) return;
    setSelectedShareUserId('');
    setShareToast(null);
    setScreen('share');
    void loadShareData(blueprint.id);
  };

  const handleShareWithTeacher = async (targetUserId: string) => {
    if (!blueprint || !targetUserId) return;
    setShareBusyUserId(targetUserId);
    try {
      const ok = await shareBlueprint(blueprint.id, user.id, targetUserId);
      if (ok) {
        setSelectedShareUserId('');
        setShareToast({ type: 'success', text: 'வினாத்தாள் பகிரப்பட்டது!' });
        await loadShareData(blueprint.id);
        setTimeout(() => setShareToast(null), 2000);
      } else {
        setShareToast({ type: 'error', text: 'பகிர முடியவில்லை. ஏற்கனவே பகிரப்பட்டிருக்கலாம்.' });
      }
    } catch {
      setShareToast({ type: 'error', text: 'பகிரும்போது பிழை ஏற்பட்டது.' });
    } finally {
      setShareBusyUserId(null);
    }
  };

  const handleRemoveTeacherShare = async (targetUserId: string) => {
    if (!blueprint) return;
    setShareBusyUserId(targetUserId);
    try {
      const ok = await removeShare(blueprint.id, targetUserId);
      if (ok) {
        setShareToast({ type: 'success', text: 'பகிர்வு நீக்கப்பட்டது!' });
        await loadShareData(blueprint.id);
        setTimeout(() => setShareToast(null), 2000);
      } else {
        setShareToast({ type: 'error', text: 'பகிர்வை நீக்க முடியவில்லை.' });
      }
    } catch {
      setShareToast({ type: 'error', text: 'நீக்கும்போது பிழை ஏற்பட்டது.' });
    } finally {
      setShareBusyUserId(null);
    }
  };

  const goBack = () => {
    setShowInfo(false);
    setSpellIssues([]);
    if (screen === 'exams') return;
    if (screen === 'exam-home') {
      restoredBlueprintRef.current = null;
      onWorkspaceNavChange?.({ blueprintId: null, screen: 'exams' });
      setBlueprint(null);
      savedBlueprintSnapshot.current = null;
      setCurriculum(null);
      setScreen('exams');
      return;
    }
    if (screen === 'profile') return;
    if (screen === 'textbook') {
      setScreen('exams');
      return;
    }
    setScreen('exam-home');
  };

  const completedCount = blueprint ? blueprint.items.filter(item => isItemComplete(item, discourses, blueprint.subject)).length : 0;

  const showQuestionStatusReason = (item: BlueprintItem, index: number) => {
    if (!blueprint) return;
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
      const qMode = optionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
      if (isSR1(format) && qMode !== 'paragraph') {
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

      const isThreeToSix = discourseRequired(marks);
      const answerInputEnabled = !isThreeToSix || !!(optionB ? (item.enableInputAnswerB || item.enableWriteContentB) : (item.enableInputAnswer || item.enableWriteContent));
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
    if (!activeItem || !blueprint) return null;
    const marks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
    const rawFormatVal = optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat;
    const parsedFormat = normalizeItemFormat(rawFormatVal);
    const defaultFmt = Number(marks) === 1 ? ItemFormat.SR1 : Number(marks) === 2 ? ItemFormat.CRS1 : Number(marks) <= 4 ? ItemFormat.CRS2 : ItemFormat.CRL2;
    const format = (parsedFormat && isFormatAllowedForMarks(parsedFormat, marks) ? parsedFormat : '') || defaultFmt;
    const time = optionB ? activeItem.timeB : activeItem.time;
    const knowledgeLevel = optionB ? (activeItem.knowledgeLevelB || activeItem.knowledgeLevel) : activeItem.knowledgeLevel;
    const cognitive = optionB ? (activeItem.cognitiveProcessB || activeItem.cognitiveProcess) : activeItem.cognitiveProcess;
    const discourseId = optionB ? activeItem.discourseIdB : activeItem.discourseId;
    const fmt = optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat;
    const matchingDiscourses = getDiscoursesForBlueprintItem(discourses, blueprint.subject, marks, fmt);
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
        ...(isAkaraVarisai ? {
          enableInputAnswerB: true,
          enableWriteContentB: true,
          mobileAnswerModeB: 'list',
          answerPromptB: 'அகரவரிசை - பொருள் : ',
          ...(!hasNonEmptyList ? { answerBlocksB: [akaraListBlock] } : {}),
        } : isThanvivaram ? {
          enableInputAnswerB: false,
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
          enableInputAnswer: true,
          enableWriteContent: true,
          mobileAnswerMode: 'list',
          answerPrompt: 'அகரவரிசை - பொருள் : ',
          ...(!hasNonEmptyList ? { answerBlocks: [akaraListBlock] } : {}),
        } : isThanvivaram ? {
          enableInputAnswer: false,
          enableWriteContent: false,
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
      if (isB) {
        return {
          questionTextB: sourceItem.questionTextB,
          questionPromptB: sourceItem.questionPromptB,
          questionContentB: clone(sourceItem.questionContentB),
          questionBlocksB: clone(sourceItem.questionBlocksB),
          mobileQuestionModeB: sourceItem.mobileQuestionModeB,
          mobileQuestionTextModeB: sourceItem.mobileQuestionTextModeB,
          structuredQuestionsB: clone(sourceItem.structuredQuestionsB),
          answerTextB: sourceItem.answerTextB,
          answerPromptB: sourceItem.answerPromptB,
          answerBlocksB: clone(sourceItem.answerBlocksB),
          mobileAnswerModeB: sourceItem.mobileAnswerModeB,
          structuredAnswersB: clone(sourceItem.structuredAnswersB),
          enableInputAnswerB: sourceItem.enableInputAnswerB,
          enableWriteContentB: sourceItem.enableWriteContentB,
        };
      }
      return {
        questionText: sourceItem.questionText,
        questionPrompt: sourceItem.questionPrompt,
        questionContent: clone(sourceItem.questionContent),
        questionBlocks: clone(sourceItem.questionBlocks),
        mobileQuestionMode: sourceItem.mobileQuestionMode,
        mobileQuestionTextMode: sourceItem.mobileQuestionTextMode,
        structuredQuestions: clone(sourceItem.structuredQuestions),
        answerText: sourceItem.answerText,
        answerPrompt: sourceItem.answerPrompt,
        answerBlocks: clone(sourceItem.answerBlocks),
        mobileAnswerMode: sourceItem.mobileAnswerMode,
        structuredAnswers: clone(sourceItem.structuredAnswers),
        enableInputAnswer: sourceItem.enableInputAnswer,
        enableWriteContent: sourceItem.enableWriteContent,
      };
    };
    const changeItemFormat = (value: string) => {
      const formatValue = value as ItemFormat;
      const simulatedItems = blueprint.items.map(it =>
        it.id === activeItem.id
          ? { ...it, [optionB ? 'itemFormatB' : 'itemFormat']: formatValue }
          : it
      );
      const srQuota = evaluateShortResponseQuota(simulatedItems, blueprint.totalMarks);
      if (srQuota.isOver) {
        void Swal.fire({
          title: 'SR1 / SR2 அளவு அதிகம்!',
          text: `SR1 மற்றும் SR2 வினாக்களின் மொத்த மதிப்பெண் 10% (${srQuota.maxTarget} மதிப்பெண்) மட்டுமே இருக்க வேண்டும். தற்போது ${srQuota.actualMarks} மதிப்பெண் ஆகிறது.`,
          icon: 'warning',
          confirmButtonText: 'சரி'
        });
        return;
      }
      const sideKey = optionB ? 'B' : 'A';
      const currentFmt = normalizeItemFormat(optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat);
      const targetFmt = normalizeItemFormat(formatValue);
      if (currentFmt && targetFmt && currentFmt !== targetFmt) {
        formatDraftCacheRef.current[`${activeItem.id}:${sideKey}:${currentFmt}`] = extractSideFields(activeItem, optionB);
      }

      const cachedTarget = targetFmt ? formatDraftCacheRef.current[`${activeItem.id}:${sideKey}:${targetFmt}`] : undefined;
      let savedBp: Blueprint | null = null;
      if (!cachedTarget && savedBlueprintSnapshot.current) {
        try { savedBp = JSON.parse(savedBlueprintSnapshot.current) as Blueprint; } catch { savedBp = null; }
      }
      const savedItem = savedBp?.items?.find(it => it.id === activeItem.id);
      const savedFmt = savedItem ? normalizeItemFormat(optionB ? (savedItem.itemFormatB || savedItem.itemFormat) : savedItem.itemFormat) : '';
      const savedTarget = savedItem && targetFmt && savedFmt === targetFmt ? extractSideFields(savedItem, optionB) : undefined;
      const restored = cachedTarget || savedTarget;

      const patch: Partial<BlueprintItem> = optionB
        ? { itemFormatB: formatValue }
        : { itemFormat: formatValue, ...(activeItem.hasInternalChoice ? { itemFormatB: formatValue } : {}) };
      if (restored) {
        Object.assign(patch, restored);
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
        if ((optionB ? activeItem.mobileQuestionModeB : activeItem.mobileQuestionMode) === 'choose_statements') {
          const mc = getMC(source);
          patch[optionB ? 'questionContentB' : 'questionContent'] = { type: 'multiple_choice', multipleChoice: { ...mc, selectionMode: 'multiple', optionsPerLine: 1 } };
          patch[optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode'] = 'choose_statements';
        } else {
          const match = getMatch(source);
          patch[optionB ? 'questionContentB' : 'questionContent'] = { type: 'match_pairs', matchPairs: match };
          patch[optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode'] = 'match_pairs';
        }
      } else {
        // Moving away from a structured SR1/SR2 format must not leave an old
        // MCQ or matching payload masquerading as an ordinary question.
        // Keep purpose-built word-sun/profile layouts when the user already
        // chose one; otherwise switch to the plain text editor.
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
    const isOneMark = Number(marks) === 1;
    const isTwoMark = Number(marks) === 2;
    const activeQuestionMode = optionB ? activeItem.mobileQuestionModeB : activeItem.mobileQuestionMode;
    const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
    const isTamilBT = String(blueprint?.subject || '').toLowerCase().includes('bt');
    const isFiveMarkCRL1 = isTamilBT && Number(marks) === 5 && normalizeItemFormat(format) === ItemFormat.CRL1;
    const layout = (allowStructuredLayouts && (content.type === 'word_sun' || (isTamilBT && content.type === 'profile_table') || content.type === 'match_pairs')) || (isFiveMarkCRL1 && content.type === 'passage_qa')
      ? content.type
      : (activeQuestionMode === 'fill_blank' || activeQuestionMode === 'choose_statements' || activeQuestionMode === 'short_note' || (allowStructuredLayouts && activeQuestionMode === 'biography_to_profile'))
        ? activeQuestionMode
        : 'text';
    const ready = optionB ? questionMetaBReady : questionMetaReady;
    const contentField = optionB ? 'questionContentB' : 'questionContent';
    const textField = optionB ? 'questionTextB' : 'questionText';
    const promptField = optionB ? 'questionPromptB' : 'questionPrompt';
    const questionText = optionB ? activeItem.questionTextB : activeItem.questionText;
    const prompt = optionB ? activeItem.questionPromptB ?? stripHtml(questionText) : activeItem.questionPrompt ?? stripHtml(questionText);
    const chooseLayout = (next: 'text' | 'word_sun' | 'profile_table' | 'match_pairs' | 'fill_blank' | 'choose_statements' | 'short_note' | 'passage_qa' | 'biography_to_profile') => {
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
      const formatField = optionB ? 'itemFormatB' : 'itemFormat';
      const crs1Format = formatOptions.find(([v]) => normalizeItemFormat(v) === ItemFormat.CRS1)?.[0] || ItemFormat.CRS1;
      if (next === 'choose_statements') {
        const current = getMC(activeItem, optionB);
        syncMC(activeItem, { ...current, selectionMode: 'multiple', optionsPerLine: 1 }, 'multi', optionB);
      } else if (next === 'text' || next === 'fill_blank' || next === 'short_note') {
        const nextAnswerPrompt = next === 'fill_blank' ? 'விடுபட்டதை நிரப்புதல்' : '';
        const nextAnswerMode: ContentMode = next === 'fill_blank' ? 'list' : 'paragraph';
        const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
        const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
        updateItem(activeItem.id, {
          ...(Number(marks) <= 4 ? { [formatField]: crs1Format } : {}),
          [contentField]: { type: 'text' },
          [modeField]: next === 'text' ? 'paragraph' : next,
          [textField]: questionText || '',
          [promptField]: prompt || '',
          [answerPromptField]: nextAnswerPrompt,
          [answerModeField]: nextAnswerMode,
          [answerBlocksField]: undefined
        } as Partial<BlueprintItem>);
      } else if (next === 'match_pairs') {
        const m = getMatch(activeItem, optionB);
        syncMatch(activeItem, { ...m, prompt: stripHtml(m.prompt || '').trim() || 'இணைத்து எழுதுக.' }, optionB);
      } else if (next === 'word_sun') {
        const nextContent: StructuredQuestionContent = { type: 'word_sun', wordSun: { prompt: '', centerText: '', nodes: Array.from({ length: 4 }, (_, index) => ({ id: idOf(), text: '', position: index, isBlank: index < 2 })) } };
        const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
        const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
        const enableInputField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
        const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
        const extraPatch: Partial<BlueprintItem> = {
          ...(Number(marks) <= 4 ? { [formatField]: crs1Format } : {}),
          [answerModeField]: 'list',
          [answerBlocksField]: undefined,
          [enableInputField]: true,
          [enableWriteField]: true
        };
        updateItem(activeItem.id, { [contentField]: nextContent, [modeField]: 'word_sun', [textField]: structuredQuestionText(nextContent), [answerPromptField]: 'சொற்சூரியன்', ...extraPatch } as Partial<BlueprintItem>);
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
        const listBlock = {
          id: idOf(),
          type: 'list',
          listStyle: '1',
          items: defaultQuestions.map(q => ({ id: idOf(), text: '', marks: q.marks }))
        };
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
        const tableBlock = {
          id: idOf(),
          type: 'table' as const,
          tableRows: defaultRows,
          rowMarks: defaultRows.map(() => ''),
          bordered: true,
          columnWidths: [35, 65]
        };
        updateItem(activeItem.id, {
          ...(Number(marks) <= 4 ? { [formatField]: crs1Format } : {}),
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
        updateItem(activeItem.id, { [contentField]: nextContent, [modeField]: 'profile_table', [textField]: structuredQuestionText(nextContent), ...extraPatch } as Partial<BlueprintItem>);
        if (autoOn && (prompt || questionText)) {
          void runAutoFillForSide({ ...activeItem, [contentField]: nextContent, ...extraPatch }, optionB, { questionText: prompt || questionText, layout: 'profile_table' });
        }
      }
    };
    const sr1Mode: 'single' | 'multi' | 'text' =
      activeQuestionMode === 'paragraph'
        ? 'text'
        : activeQuestionMode === 'choose_statements' || content.multipleChoice?.selectionMode === 'multiple'
          ? 'multi'
          : 'single';
    const sr2Mode: 'match_pairs' | 'choose_statements' =
      activeQuestionMode === 'choose_statements' && content.type !== 'match_pairs'
        ? 'choose_statements'
        : 'match_pairs';
    return <>
      <div className="tm-form-grid tm-question-meta-grid tm-question-meta-row-triple">
        <label><span>Level <em>*</em></span><select disabled={optionB && activeItem.hasInternalChoice} value={knowledgeLevel} onChange={e => updateItem(activeItem.id, optionB ? { knowledgeLevelB: e.target.value as KnowledgeLevel } : { knowledgeLevel: e.target.value as KnowledgeLevel, ...(activeItem.hasInternalChoice ? { knowledgeLevelB: e.target.value as KnowledgeLevel } : {}) })}>{Object.values(KnowledgeLevel).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <label><span>Cognitive <em>*</em></span><select value={cognitive} onChange={e => updateItem(activeItem.id, optionB ? { cognitiveProcessB: e.target.value as CognitiveProcess } : { cognitiveProcess: e.target.value as CognitiveProcess })}>{Object.values(CognitiveProcess).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <label><span>Time (நிமி.) <em>*</em></span><input type="number" min={1} max={180} value={time || ''} placeholder="நிமிடம்" disabled={optionB && activeItem.hasInternalChoice} title={optionB && activeItem.hasInternalChoice ? 'A வினாவிற்கு கொடுக்கும் நேரம் தானாகப் பயன்படுத்தப்படும்' : undefined} onChange={e => { const val = e.target.value ? Math.max(1, Number(e.target.value)) : undefined; updateItem(activeItem.id, optionB ? { timeB: val } : { time: val, ...(activeItem.hasInternalChoice ? { timeB: val } : {}) }); }}/></label>
        <label style={{ display: 'none' }} aria-hidden="true"><span>Mark 🔒</span><select value={String(marks)} disabled title="Blueprint-ல் அமைக்கப்பட்ட Mark பூட்டப்பட்டுள்ளது">{markValues.map(mark => <option key={mark} value={mark}>{formatMobileMark(mark)}</option>)}</select></label>
      </div>
      <div className="tm-form-grid tm-question-meta-grid tm-question-meta-row-pair">
        <label><span>Type <em>*</em></span><select disabled={optionB && activeItem.hasInternalChoice} value={format || ''} onChange={e => changeItemFormat(e.target.value)}><option value="">Type தேர்வு</option>{formatOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {isSR1(format) && (
          <label><span>வினா வடிவம் <em>*</em></span><select value={sr1Mode} onChange={event => {
            const nextMode = event.target.value as 'single' | 'multi' | 'text';
            if (nextMode === 'text') {
              const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
              const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
              const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
              const answerPromptField = optionB ? 'answerPromptB' : 'answerPrompt';
              const enableInputField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
              const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
              updateItem(activeItem.id, {
                [modeField]: 'paragraph',
                [contentField]: { type: 'text' },
                [textField]: questionText || '',
                [promptField]: prompt || '',
                [answerPromptField]: '',
                [answerModeField]: 'paragraph',
                [answerBlocksField]: undefined,
                [enableInputField]: true,
                [enableWriteField]: true,
              } as Partial<BlueprintItem>);
              return;
            }
            const current = getMC(activeItem, optionB);
            if (nextMode === 'single') {
              const firstId = current.correctOptionId || current.correctOptionIds?.[0] || '';
              syncMC(activeItem, { ...current, selectionMode: 'single', correctOptionId: firstId, correctOptionIds: firstId ? [firstId] : [], optionsPerLine: current.optionsPerLine === 1 ? 2 : current.optionsPerLine }, 'single', optionB);
            } else {
              syncMC(activeItem, { ...current, selectionMode: 'multiple', optionsPerLine: 1 }, 'multi', optionB);
            }
          }}><option value="single">சரியான விடையைத் தேர்வு செய்க</option><option value="multi">மல்டி ஆப்ஷன் (ஒன்றிற்கு மேற்பட்ட தேர்வு)</option><option value="text">சாதாரண வினா (வினா, விடை)</option></select></label>
        )}
        {isSR2(format) && !isTwoMark && (
          <label><span>வினா வடிவம் <em>*</em></span><select value={sr2Mode} onChange={event => {
            const next = event.target.value as 'choose_statements' | 'match_pairs';
            if (next === 'match_pairs') {
              const m = getMatch(activeItem, optionB);
              syncMatch(activeItem, { ...m, prompt: stripHtml(m.prompt || '').trim() || 'இணைத்து எழுதுக.' }, optionB);
            } else {
              const current = getMC(activeItem, optionB);
              syncMC(activeItem, { ...current, selectionMode: 'multiple', optionsPerLine: 1 }, 'multi', optionB);
            }
          }}><option value="choose_statements">சரியான கூற்று</option><option value="match_pairs">பொருத்துக (Matching)</option></select></label>
        )}
        {((!isSR1(format) && !isSR2(format)) || (isSR2(format) && isTwoMark)) && (
          <label><span>வினா வடிவம் <em>*</em></span><select value={layout} onChange={event => chooseLayout(event.target.value as any)}>
            {isOneMark ? (
              <>
                <option value="fill_blank">கோடிட்ட இடம்</option>
                <option value="text">சாதாரண வினா</option>
              </>
            ) : isTwoMark ? (
              <>
                <option value="text">சாதாரண வினா</option>
                <option value="fill_blank">விடுபட்டதை நிரப்புக</option>
                <option value="choose_statements">சரியான கூற்றுகள்</option>
                <option value="match_pairs">பொருத்துக</option>
                <option value="word_sun">சொற்சூரியன்</option>
                <option value="short_note">சிறுகுறிப்பு</option>
              </>
            ) : (
              <>
                <option value="text">சாதாரண வினா</option>
                {isFiveMarkCRL1 && <option value="passage_qa">பத்தி வாசித்து வினா விடை</option>}
                {allowStructuredLayouts && <option value="word_sun">சொற்சூரியன்</option>}
                {isTamilBT && allowStructuredLayouts && <option value="profile_table">தன்விவர அட்டவணை</option>}
                {allowStructuredLayouts && <option value="biography_to_profile">வாழ்க்கைக் குறிப்பு</option>}
              </>
            )}
          </select></label>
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
        timeB: activeItem.time,
        discourseIdB: activeItem.discourseIdB || (canReuseDiscourseA && discourses.some(d => d.id === activeItem.discourseId && Number(d.marks) === Number(marksB)) ? activeItem.discourseId : undefined),
        cognitiveProcessB: activeItem.cognitiveProcessB || activeItem.cognitiveProcess,
        unitIdB: activeItem.unitIdB || activeItem.unitId,
        subUnitIdB: activeItem.subUnitIdB || activeItem.subUnitId,
        knowledgeLevelB: activeItem.knowledgeLevelB || activeItem.knowledgeLevel
      } : {})
    });
  };

  const renderQuestionBody = (optionB: boolean) => {
    if (!activeItem) return null;
    const marks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
    const rawFormat = optionB ? (activeItem.itemFormatB || activeItem.itemFormat) : activeItem.itemFormat;
    const parsedFormat = normalizeItemFormat(rawFormat);
    const defaultFmt = Number(marks) === 1 ? ItemFormat.SR1 : Number(marks) === 2 ? ItemFormat.CRS1 : Number(marks) <= 4 ? ItemFormat.CRS2 : ItemFormat.CRL2;
    const format = (parsedFormat && isFormatAllowedForMarks(parsedFormat, marks) ? parsedFormat : '') || defaultFmt;
    const mode = (optionB ? activeItem.mobileQuestionTextModeB : activeItem.mobileQuestionTextMode) || 'paragraph';
    const blocks = optionB ? activeItem.questionBlocksB : activeItem.questionBlocks;
    const block = blocks?.find((entry: any) => entry.type === mode) || emptyContentBlock(mode);
    const questionText = optionB ? activeItem.questionTextB : activeItem.questionText;
    const prompt = stripLeadingNbsp(optionB ? activeItem.questionPromptB ?? stripHtml(questionText) : activeItem.questionPrompt ?? stripHtml(questionText));
    const ready = true;
    const time = optionB ? activeItem.timeB : activeItem.time;
    const discourseId = optionB ? activeItem.discourseIdB : activeItem.discourseId;
    const cognitive = optionB ? activeItem.cognitiveProcessB || activeItem.cognitiveProcess : activeItem.cognitiveProcess;
    const content = (optionB ? activeItem.questionContentB : activeItem.questionContent) || { type: 'text' as const };
    const questionMode = optionB ? activeItem.mobileQuestionModeB : activeItem.mobileQuestionMode;
    const hasMatchingDiscourse = discourses.some(d => d.id === discourseId && d.subject === blueprint?.subject && Number(d.marks) === Number(marks));
    const missingFields = [
      !((optionB && activeItem.itemFormatB) || activeItem.itemFormat) ? 'Type' : '',
      Number(marks) <= 0 ? 'Mark' : '',
      Number(time) <= 0 ? 'Time' : '',
      !cognitive ? 'Cognitive' : '',
      discourseRequired(marks) && !hasMatchingDiscourse ? 'Discourse' : ''
    ].filter(Boolean).join(' · ');

    if ((isSR1(format) && questionMode !== 'paragraph') || questionMode === 'choose_statements' || content.type === 'multiple_choice') {
      const sr1Kind: 'single' | 'multi' =
        questionMode === 'choose_statements' || content.multipleChoice?.selectionMode === 'multiple'
          ? 'multi'
          : 'single';
      return <div className="tm-question-pattern-content">
        <MCQEditor key={`${activeItem.id}-${optionB ? 'b' : 'a'}-mcq-${sr1Kind}`} item={activeItem} optionB={optionB} kind={sr1Kind} disabled={!ready} onChange={mc => updateMC(activeItem, mc, sr1Kind, optionB)} onCopy={text => void copyText(text)} onPaste={() => void pasteText('question')}/>
      </div>;
    }
    if (isSR2(format)) {
      return <div className="tm-question-pattern-content">
        <MatchEditor key={`${activeItem.id}-${optionB ? 'b' : 'a'}-match`} item={activeItem} optionB={optionB} disabled={!ready} onChange={match => syncMatch(activeItem, match, optionB)} onCopy={text => void copyText(text)} onPaste={() => void pasteText('question')}/>
      </div>;
    }

    if (content.type === 'match_pairs') {
      return <div className="tm-question-pattern-content">
        <MatchEditor key={`${activeItem.id}-${optionB ? 'b' : 'a'}-match`} item={activeItem} optionB={optionB} disabled={!ready} onChange={match => syncMatch(activeItem, match, optionB)} onCopy={text => void copyText(text)} onPaste={() => void pasteText('question')}/>
      </div>;
    }

    const isTamilBT = String(blueprint?.subject || '').toLowerCase().includes('bt');
    const layout = (Number(marks) < 5 && (content.type === 'word_sun' || content.type === 'profile_table')) || (isTamilBT && Number(marks) === 5 && content.type === 'passage_qa') ? content.type : 'text';
    const contentField = optionB ? 'questionContentB' : 'questionContent';
    const textField = optionB ? 'questionTextB' : 'questionText';

    return <>
      {layout === 'text' ? <>
        <ContentModeSelector title="வினா அமைப்பு" hidden={!SHOW_QUESTION_MODE_SELECTOR} value={mode} disabled={!ready} onChange={next => setQuestionTextMode(optionB, next)}/>
        <div className="tm-field-label" role="group" aria-label="வினா உரை"><RichTextEditor key={`${activeItem.id}-${optionB ? 'b' : 'a'}-question`} pasteTarget="question" listIconsOnly enableTableAndImage value={prompt || ''} disabled={!ready} placeholder={optionB ? 'வினா B-ஐ எழுதவும்…' : 'வினாவை இங்கே உள்ளிடவும்…'} onChange={value => setQuestionText(optionB, value)} onCheck={Number(marks) > 2 ? () => void runSpelling('question') : undefined} checkBusy={spellBusy && spellTarget === 'question'} onCopy={() => void copyText(questionText || '')} onPaste={() => void pasteText('question')}/></div>
        {renderReviewSuggestions(optionB ? 'questionTextB' : 'questionText')}
        <StructuredItemsEditor hideMarks key={`${activeItem.id}-${optionB ? 'b' : 'a'}-q-items-${mode}`} mode={mode} block={block} disabled={!ready} onChange={next => updateQuestionBlock(optionB, next)}/>
      </> : <>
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
    const blocks = optionB ? activeItem.answerBlocksB : activeItem.answerBlocks;
    const questionContent = optionB ? activeItem.questionContentB : activeItem.questionContent;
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
    const answerMarks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
    const answerTitleText = (optionB ? activeItem.answerPromptB : activeItem.answerPrompt) || '';
    const requiresAnswerTitle = Number(answerMarks) >= 2;
    const answerInputReady = !requiresAnswerTitle || answerTitleText.trim().length > 0;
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
                  <RichTextEditor key={`${activeItem.id}-${optionB ? 'b' : 'a'}-ans-para-${pBlock.id || pIdx}`} pasteTarget="answer" value={stripLeadingNbsp(pBlock.content || '')} disabled={!answerInputReady} placeholder={`விடை ${pIdx + 1} இங்கே எழுதவும்…`} onChange={value => saveMultiParagraph(paragraphBlocks.map((entry: any, i: number) => i === pIdx ? { ...entry, content: value } : entry))} onCheck={onAnswerCheck} checkBusy={answerCheckBusy} onCopy={onAnswerCopy} onPaste={onAnswerPaste}/>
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
        <StructuredItemsEditor key={`${activeItem.id}-${optionB ? 'b' : 'a'}-ans-items-${mode}`} mode={mode} block={block} disabled={!answerInputReady} hideListStyle={questionContent?.type === 'match_pairs'} missingMarkKeys={liveMissingMarkKeys.size > 0 ? liveMissingMarkKeys : highlightMissingMarkKeys} keyPrefix={optionB ? 'b' : 'a'} value={stripLeadingNbsp(block?.content || (optionB ? activeItem.answerTextB : activeItem.answerText) || '')} onTextChange={value => updateAnswerBlock(optionB, { ...block, content: value })} onChange={next => updateAnswerBlock(optionB, next)} pasteTarget="answer" onCheck={onAnswerCheck} checkBusy={answerCheckBusy} onCopy={onAnswerCopy} onPaste={onAnswerPaste}/>
      )}
      {renderReviewSuggestions(optionB ? 'answerTextB' : 'answerText')}
    </>;
  };

  return (
    <div ref={mobileRootRef} className="tm-mobile-root" onInput={event => {
      if (event.target instanceof HTMLTextAreaElement) fitTextareaToContent(event.target);
    }}>
      <style>{`
        .tm-question-screen .tm-rich-content,
        .tm-question-screen .tm-rich-content *,
        .tm-question-screen textarea,
        .tm-question-screen input[type="text"],
        .tm-question-screen input:not([type]),
        .tm-question-screen .tm-plain-list-input {
          font-family: 'TAU-Paalai', sans-serif !important;
          font-size: 14px !important;
        }
        .tm-question-screen select,
        .tm-question-screen select option {
          font-family: 'Times New Roman', 'TAU-Paalai', sans-serif !important;
        }
        .tm-question-screen .tm-rich-content table {
          border-collapse: collapse;
          max-width: 100%;
        }
        .tm-question-screen .tm-rich-content td,
        .tm-question-screen .tm-rich-content th {
          min-width: 28px;
        }
        .tm-question-screen .tm-rich-content img {
          max-width: 100%;
          height: auto;
        }
        .tm-question-screen .tm-rich-content::after {
          content: '';
          display: table;
          clear: both;
        }
      `}</style>
      <div className="tm-app-shell">
        {screen !== 'exams' && screen !== 'profile' && screen !== 'textbook' && (
          <header className="tm-topbar">
            <button className="tm-icon-button" aria-label="பின்னால்" onClick={goBack}><ArrowLeft size={22}/></button>
            <div className="tm-topbar-title"><span>{screen === 'exam-home' ? 'Exam Home' : screen === 'weightage' ? 'Weightage Config' : screen === 'blueprint' ? 'Blue Print' : screen === 'questions' ? 'Question Paper' : screen === 'reports' ? 'Reports View' : screen === 'share' ? 'Share Paper' : 'Analysis'}</span><small>{blueprint ? `${blueprint.subject} · Class ${blueprint.classLevel} · ${blueprint.setId || 'Set A'}` : ''}</small></div>
            {pendingSyncCount > 0 && <span className="tm-local-saved-pill" title="உள்ளூரில் சேமிக்கப்பட்டது">உள்ளூர் சேமிப்பு</span>}
            {blueprint && screen === 'reports' && (
              <div className="tm-topbar-zoom" aria-label="Report zoom">
                <button
                  type="button"
                  onClick={() => setReportZoom(z => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                  disabled={reportZoom <= 0.5}
                  title="Zoom Out"
                  aria-label="Zoom Out"
                >
                  <ZoomOut size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setReportZoom(1)}
                  title="Reset Zoom"
                  className="tm-topbar-zoom-pct"
                >
                  {Math.round(reportZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setReportZoom(z => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
                  disabled={reportZoom >= 2.5}
                  title="Zoom In"
                  aria-label="Zoom In"
                >
                  <ZoomIn size={15} />
                </button>
              </div>
            )}
            {blueprint && screen === 'questions' && (
              <button
                type="button"
                className="tm-icon-button tm-textbook-trigger"
                onClick={() => setShowTextbookDrawer(true)}
                aria-label="பாடநூல் திற"
                title={`பாடநூல் (${blueprint.subject} · வகுப்பு ${blueprint.classLevel})`}
              >
                <BookOpen size={20} />
              </button>
            )}
            {blueprint && screen !== 'exam-home' && screen !== 'weightage' && screen !== 'share' && <button className={`tm-save-dot ${saving ? 'is-saving' : hasUnsavedChanges ? 'is-dirty' : 'is-clean'}`} onClick={() => void saveCurrent()} disabled={saving} aria-label={hasUnsavedChanges ? 'மாற்றங்களைச் சேமி' : 'தற்போதைய நிலையைச் சேமி'} title={hasUnsavedChanges ? 'மாற்றங்களைச் சேமி' : 'தற்போதைய நிலையைச் சேமி'}>{saving ? <LoaderCircle size={20} className="tm-spin"/> : <Save size={20}/>}</button>}
          </header>
        )}
        {networkStatus !== 'fast' && (
          <div
            className={`tm-network-bar ${networkStatus === 'offline' ? 'is-offline' : networkStatus === 'online-recovered' ? 'is-online' : 'is-slow'}`}
            role="status"
            aria-live="polite"
          >
            {networkStatus === 'offline'
              ? 'No Network Available'
              : networkStatus === 'online-recovered'
                ? 'Network Available'
                : 'Slow Network'}
          </div>
        )}

        {screen === 'exams' && (
          <div className="tm-home-page">
            <header className="tm-home-header">
              <div className="tm-profile-row"><div className="tm-avatar">{(user.name || user.username || 'T').slice(0, 1).toUpperCase()}</div><div><p className="tm-eyebrow">TEACHER WORKSPACE</p><h1><span className="tm-greeting-prefix">வணக்கம்,</span><span className="tm-greeting-name" style={getUserNameStyle(user)}>{user.name || user.username}</span></h1></div><div className="tm-home-actions"><button className="tm-icon-button" onClick={() => setScreen('profile')} aria-label="சுயவிவரப் பக்கத்திற்குச் செல்லவும்"><UserRound size={19}/></button><button className="tm-icon-button tm-logout-button" onClick={onLogout} aria-label="வெளியேறவும்"><LogOut size={19}/></button></div></div>
              <p className="tm-subtext">உங்கள் தேர்வுகளைத் தேர்ந்தெடுக்கவும்</p>
              <div className="tm-search-box"><Search size={18}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="தேர்வு, பாடம், வகுப்பு தேடவும்" /></div>
              <div className="tm-stats-row"><div><strong>{blueprints.length}</strong><span>தேர்வுகள்</span></div><div><strong>{blueprints.filter(bp => bp.isAnswerKeyConfirmed).length}</strong><span>வினாத்தாள் உறுதி</span></div><div><strong>{blueprints.reduce((sum, bp) => sum + bp.items.length, 0)}</strong><span>வினா பதிவுகள்</span></div></div>
            </header>
            <main className="tm-screen-content tm-exam-list tm-home-list">
              <div className="tm-section-title"><div><h2>என் தேர்வுகள்</h2><p>திறக்க ஒரு தேர்வைத் தேர்வு செய்யவும்</p></div><button className="tm-refresh-button" onClick={() => void loadLists()}><LoaderCircle size={16}/> புதுப்பி</button></div>
              {loading ? <div className="tm-empty-state"><LoaderCircle className="tm-spin" size={28}/><span>தேர்வுகள் ஏற்றப்படுகின்றன…</span></div> : filteredExams.length === 0 ? <div className="tm-empty-state"><BookOpen size={36}/><strong>தேர்வுகள் இல்லை</strong><span>Admin ஒதுக்கிய Blueprint-கள் இங்கே தோன்றும்.</span></div> : <div className="tm-exam-cards">{filteredExams.map((bp, idx) => {
                const rawClass = String(bp.classLevel ?? '').trim();
                const classNum = rawClass === 'SSLC' ? '11' : rawClass;
                const classTheme = rawClass === 'SSLC' ? 'tm-class-sslc' : rawClass === '10' ? 'tm-class-10' : rawClass === '9' ? 'tm-class-9' : rawClass === '8' ? 'tm-class-8' : 'tm-class-default';
                const totalQns = bp.items.length;
                const completedQns = bp.items.filter(i => isNonEmpty(i.questionText)).length;
                const completedPct = totalQns > 0 ? Math.min(100, Math.round((completedQns / totalQns) * 100)) : 0;
                return (
                  <button className="tm-exam-card" style={{ animationDelay: `${idx * 65}ms` }} key={bp.id} disabled={!!openingBlueprintId} onClick={() => void openExam(bp)}>
                    <div className={`tm-exam-card-side ${classTheme}`} aria-label={`வகுப்பு ${rawClass}`}>
                      <span className="tm-exam-class-num">{classNum}</span>
                      {rawClass === 'SSLC' && <span className="tm-exam-class-tag">SSLC</span>}
                    </div>
                    <div className="tm-exam-card-main">
                      <div className="tm-exam-card-line">
                        <span className="tm-exam-label tm-exam-label-subject" title={bp.subject}>{bp.subject}</span>
                        <span className="tm-exam-label tm-exam-label-class" title={`வகுப்பு ${classNum}`}>வகுப்பு {classNum}</span>
                        <span className="tm-exam-label tm-exam-label-type" title={bp.questionPaperTypeName || bp.examTerm}>{bp.questionPaperTypeName || bp.examTerm}</span>
                      </div>
                      <div className="tm-exam-card-body">
                        <div className="tm-exam-card-details">
                          <div className="tm-exam-meta">
                            <span className="tm-meta-chip tm-meta-term">{bp.examTerm}</span>
                            <span className="tm-meta-chip tm-meta-year">{bp.academicYear || getCurrentAcademicYear()}</span>
                            <span className="tm-meta-chip tm-meta-set">{bp.setId || 'Set A'}</span>
                            <span className="tm-meta-chip tm-meta-marks">{bp.totalMarks} Mark</span>
                            {bp.ownerId && bp.ownerId !== user.id && (
                              <span className="tm-meta-chip tm-meta-shared" title={`பகிர்ந்த ஆசிரியர்: ${bp.ownerName || bp.ownerId}`}>
                                <Share2 size={11} /> {bp.ownerName || 'பகிரப்பட்டது'}
                              </span>
                            )}
                            {bp.isAnswerKeyConfirmed && <span className="tm-status tm-status-done"><CheckCircle2 size={12}/> உறுதி</span>}
                          </div>
                          <div className="mt-1.5 space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                              <span>வினா: {completedQns} / {totalQns}</span>
                              <span className="text-blue-700">{completedPct}%</span>
                            </div>
                            <div className="tm-progress-track"><span style={{ width: `${completedPct}%` }}/></div>
                          </div>
                        </div>
                      </div>
                    </div>
                    {openingBlueprintId === bp.id ? (
                      <LoaderCircle size={18} className="tm-chevron tm-spin" aria-label="ஏற்றப்படுகிறது" />
                    ) : (
                      <ChevronRight size={18} className="tm-chevron"/>
                    )}
                  </button>
                );
              })}</div>}
              <p className="tm-footnote"><LockKeyhole size={13}/> தேர்வுகள் நிர்வாகி ஒதுக்கிய அணுகல் உரிமைகளின் அடிப்படையில் காட்டப்படுகின்றன.</p>
            </main>
          </div>
        )}

        {screen === 'textbook' && (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <TextbookViewer compactMobile />
          </div>
        )}

        {screen === 'profile' && <div className="tm-profile-screen"><div className="tm-profile-head"><strong>Profile Page</strong></div><UserProfile user={user} hideHeader onUpdate={(updated) => { onUpdateUser(updated); setProfileIsIncomplete(profileFields.some(field => !updated[field] || String(updated[field]).trim() === '')); if (!profileFields.some(field => !updated[field] || String(updated[field]).trim() === '')) setScreen(blueprint ? 'exam-home' : 'exams'); }} onBack={() => { if (!profileIsIncomplete) setScreen(blueprint ? 'exam-home' : 'exams'); }} /></div>}

        {(screen === 'exams' || screen === 'profile' || screen === 'textbook') && (
          <nav
            aria-label="Teacher bottom menu"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              alignItems: 'stretch',
              padding: '0 8px calc(6px + env(safe-area-inset-bottom, 0px))',
              background: '#ffffff',
              borderTop: '1px solid #e2e8f0',
              flexShrink: 0,
              zIndex: 25,
            }}
          >
            <button
              type="button"
              onClick={() => setScreen('exams')}
              aria-current={screen === 'exams' ? 'page' : undefined}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                padding: '6px 0 4px',
                border: 'none',
                borderTop: screen === 'exams' ? '3px solid #4f46e5' : '3px solid transparent',
                background: screen === 'exams' ? '#eef2ff' : 'transparent',
                color: '#4f46e5',
                fontSize: '11px',
                fontWeight: screen === 'exams' ? 700 : 600,
                cursor: 'pointer',
              }}
            >
              <ClipboardList size={20} strokeWidth={screen === 'exams' ? 2.4 : 2} />
              <span>தேர்வுகள்</span>
            </button>
            <button
              type="button"
              onClick={() => setScreen('profile')}
              aria-current={screen === 'profile' ? 'page' : undefined}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                padding: '6px 0 4px',
                border: 'none',
                borderTop: screen === 'profile' ? '3px solid #0d9488' : '3px solid transparent',
                background: screen === 'profile' ? '#f0fdfa' : 'transparent',
                color: '#0d9488',
                fontSize: '11px',
                fontWeight: screen === 'profile' ? 700 : 600,
                cursor: 'pointer',
              }}
            >
              <UserRound size={20} strokeWidth={screen === 'profile' ? 2.4 : 2} />
              <span>சுயவிவரம்</span>
            </button>
            <button
              type="button"
              onClick={() => setScreen('textbook')}
              aria-current={screen === 'textbook' ? 'page' : undefined}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '2px',
                padding: '6px 0 4px',
                border: 'none',
                borderTop: screen === 'textbook' ? '3px solid #e11d48' : '3px solid transparent',
                background: screen === 'textbook' ? '#fff1f2' : 'transparent',
                color: '#e11d48',
                fontSize: '11px',
                fontWeight: screen === 'textbook' ? 700 : 600,
                cursor: 'pointer',
              }}
            >
              <BookOpen size={20} strokeWidth={screen === 'textbook' ? 2.4 : 2} />
              <span>பாடநூல்</span>
            </button>
          </nav>
        )}

        {screen === 'exam-home' && blueprint && (
          <main className="tm-screen-content tm-exam-home">
            {(() => {
              const rawClass = String(blueprint.classLevel ?? '').trim();
              const classNum = rawClass === 'SSLC' ? '11' : rawClass;
              return (
                <div className="tm-exam-hero">
                  <div className="tm-hero-class-bg" aria-hidden="true">{classNum}</div>
                  <div className="tm-hero-top-row">
                    <div className="tm-hero-icon"><GraduationCap size={27}/></div>
                    <span className="tm-hero-exam-name">{blueprint.examTerm}</span>
                  </div>
                  <h1 className="tm-hero-subject">{blueprint.subject} · {blueprint.setId || 'Set A'}</h1>
                  <div className="tm-hero-meta-line">
                    <span className="tm-hero-type">{blueprint.questionPaperTypeName}</span>
                    <span className="tm-hero-badge">{formatMobileMark(blueprint.totalMarks)} Mark</span>
                  </div>
                </div>
              );
            })()}
            <div className="tm-section-title"><div><h2>What would you like to open?</h2><p>Exam Workspace</p></div></div>
            {(() => {
              const isWeightageDone = !!(blueprint.isWeightageConfigured || blueprint.isConfirmed);
              const isBlueprintDone = !!(blueprint.isBlueprintSaved || blueprint.isConfirmed);
              const isQuestionsDone = !!(blueprint.isQuestionsSaved || blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed);
              return (
                <div className="tm-feature-grid">
                  <button className="tm-feature-card tm-weightage-feature" onClick={() => setScreen('weightage')}><span className="tm-feature-icon"><Scale size={23}/></span><strong>Weightage Config</strong><small>Unit Weightage &amp; Marks</small>{isWeightageDone && <span className="tm-feature-confirmation"><CheckCircle2 size={12}/> Confirmed</span>}<ChevronRight size={17}/></button>
                  <button className="tm-feature-card tm-blueprint-feature" disabled={!isWeightageDone} onClick={() => isWeightageDone && setScreen('blueprint')}><span className="tm-feature-icon"><Grid2X2 size={23}/></span><strong>Blue Print</strong><small>Matrix &amp; Weightage</small>{!isWeightageDone ? <span className="tm-feature-locked"><Lock size={11}/> Save Weightage First</span> : blueprint.isConfirmed ? <span className="tm-feature-confirmation"><CheckCircle2 size={12}/> Confirmed</span> : null}<ChevronRight size={17}/></button>
                  <button className="tm-feature-card tm-question-feature" disabled={!isBlueprintDone} onClick={() => isBlueprintDone && setScreen('questions')}><span className="tm-feature-icon"><PencilLine size={23}/></span><strong>Question Paper</strong><small>Questions &amp; Answers</small>{!isBlueprintDone ? <span className="tm-feature-locked"><Lock size={11}/> Save Blueprint First</span> : (blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed) ? <span className="tm-feature-confirmation"><CheckCircle2 size={12}/> Confirmed</span> : null}<ChevronRight size={17}/></button>
                  <button className="tm-feature-card tm-report-feature" disabled={!isQuestionsDone} onClick={() => isQuestionsDone && setScreen('reports')}><span className="tm-feature-icon"><FileText size={23}/></span><strong>Reports View</strong><small>Reports &amp; Answer Key</small>{!isQuestionsDone && <span className="tm-feature-locked"><Lock size={11}/> Save Questions First</span>}<ChevronRight size={17}/></button>
                  <button className="tm-feature-card tm-analysis-feature" disabled={!isWeightageDone} onClick={() => isWeightageDone && setScreen('analysis')}><span className="tm-feature-icon"><ChartNoAxesCombined size={23}/></span><strong>Analysis</strong><small>Marks &amp; Completion</small>{!isWeightageDone && <span className="tm-feature-locked"><Lock size={11}/> Save Weightage First</span>}<ChevronRight size={17}/></button>
                  <button className="tm-feature-card tm-share-feature" onClick={openShareScreen}><span className="tm-feature-icon"><Share2 size={23}/></span><strong>Share Paper</strong><small>Share with Teachers</small>{(blueprint.sharedWith?.length || 0) > 0 && <span className="tm-feature-confirmation"><Users size={11}/> {blueprint.sharedWith?.length} Shared</span>}<ChevronRight size={17}/></button>
                </div>
              );
            })()}
            <div className="tm-quick-summary"><div><span>Questions</span><strong>{blueprint.items.filter(i => isNonEmpty(i.questionText)).length}/{blueprint.items.length}</strong></div><div><span>Answers / Discourse</span><strong>{blueprint.items.filter(i => isNonEmpty(i.answerText) || !!i.discourseId).length}/{blueprint.items.length}</strong></div><div><span>Total Marks</span><strong>{formatMobileMark(blueprint.totalMarks)}</strong></div></div>
            {blueprint.isLocked && <p className="tm-lock-note"><LockKeyhole size={15}/> இந்தத் தேர்வு பூட்டப்பட்டுள்ளது. திருத்த அனுமதி இல்லை.</p>}
          </main>
        )}

        {screen === 'weightage' && blueprint && curriculum && (
          <main className="tm-screen-content tm-matrix-screen">
            <WeightageConfigView
              blueprint={blueprint}
              curriculum={curriculum}
              paperType={currentPaperType}
              isSaving={saving}
              readOnly={!!blueprint.isLocked}
              onSaveWeightages={saveWeightages}
            />
          </main>
        )}

        {screen === 'blueprint' && blueprint && curriculum && currentPaperType && (
          <main className="tm-screen-content tm-matrix-screen"><BlueprintMatrix blueprint={blueprint} curriculum={curriculum} paperType={currentPaperType} isAdmin={false} readOnly={!!blueprint.isLocked} onUpdateItem={updateItem} onMoveItem={moveItem} onRegenerate={blueprint.isLocked ? undefined : () => void regenerateBlueprint()} onSave={() => saveCurrent()} onConfirm={confirmBlueprint} isSaving={saving} discourses={discourses} mobileGestures /></main>
        )}

        {screen === 'questions' && blueprint?.isLocked && <main className="tm-screen-content"><div className="tm-locked-screen"><LockKeyhole size={30}/><h2>இந்தத் தேர்வு பூட்டப்பட்டுள்ளது</h2><p>நிர்வாகி திறக்கும் வரை வினா மற்றும் விடைகளைத் திருத்த முடியாது.</p><button className="tm-primary-action" onClick={() => setScreen('exam-home')}>தேர்வு முகப்பிற்கு திரும்பு</button></div></main>}

        {screen === 'questions' && blueprint && curriculum && !blueprint.isLocked && (
          <main className="tm-question-screen tm-screen-content">
            <div className="tm-question-progress"><div><span>வினாக்கள்</span><span className="tm-question-progress-pct">{Math.round(completedCount / Math.max(1, blueprint.items.length) * 100)}%</span><strong>{completedCount}/{blueprint.items.length} முடிந்தது</strong></div><div className="tm-progress-track"><span style={{ width: `${completedCount / Math.max(1, blueprint.items.length) * 100}%` }}/></div></div>
            {completedCount === blueprint.items.length && <button className={`tm-confirm-answers ${(blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed) ? 'confirmed' : ''}`} onClick={() => void confirmQuestionAnswers()} disabled={saving}><CheckCircle2 size={16}/>{(blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed) ? 'வினா / விடை உறுதி செய்யப்பட்டது' : 'வினா / விடையை உறுதி செய்'}</button>}
            <div ref={questionPickerRef} className="tm-question-picker" aria-label="வினா தேர்வு">{sortedItems.map((item, index) => {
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
            })}</div>
            {activeItem ? <>
              <section className="tm-editor-card tm-question-card">
                <div className="tm-card-heading" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}>
                    {!blueprint.isLocked && (
                      <button
                        type="button"
                        className="tm-info-button"
                        style={{ padding: '6px 8px', color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2', flexShrink: 0 }}
                        title="தற்போதைய வினாவை முழுமையாக ரீசெட் செய்"
                        aria-label="வினா ரீசெட்"
                        onClick={async () => {
                          const res = await Swal.fire({
                            title: 'வினாவை ரீசெட் செய்யவா?',
                            text: 'தற்போதைய வினா மற்றும் விடைத் தரவுகள் அனைத்தும் டேட்டாபேஸிலிருந்து முழுமையாக நீக்கப்பட்டு புதிய நிலைக்கு மாற்றப்படும்.',
                            icon: 'warning',
                            showCancelButton: true,
                            confirmButtonText: 'ஆம், ரீசெட் செய்',
                            cancelButtonText: 'ரத்து',
                            confirmButtonColor: '#dc2626',
                          });
                          if (!res.isConfirmed || !activeItem) return;
                          const resetFormat = Number(activeItem.marksPerQuestion) >= 5 ? ItemFormat.CRL2 : ItemFormat.CRS1;
                          const resetFormatB = Number(activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) >= 5 ? ItemFormat.CRL2 : ItemFormat.CRS1;
                          const resetPatch: Partial<BlueprintItem> = {
                            itemFormat: resetFormat,
                            questionText: '',
                            questionPrompt: '',
                            questionContent: { type: 'text' },
                            questionBlocks: undefined,
                            mobileQuestionMode: 'paragraph',
                            mobileQuestionTextMode: undefined,
                            structuredQuestions: [],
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
                              itemFormatB: resetFormatB,
                              questionTextB: '',
                              questionPromptB: '',
                              questionContentB: { type: 'text' },
                              questionBlocksB: undefined,
                              mobileQuestionModeB: 'paragraph',
                              mobileQuestionTextModeB: undefined,
                              structuredQuestionsB: [],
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
                          const updatedItems = blueprint.items.map(it => it.id === activeItem.id ? { ...it, ...resetPatch } : it);
                          const nextBp: Blueprint = { ...blueprint, items: updatedItems, updatedAt: new Date().toISOString() };
                          setBlueprint(nextBp);
                          await persistBlueprintToServerOrQueue(nextBp);
                          await Swal.fire({ toast: true, position: 'top', title: 'வினா ரீசெட் செய்யப்பட்டது', icon: 'success', timer: 1600, showConfirmButton: false });
                        }}
                      >
                        <Trash2 size={14}/>
                      </button>
                    )}
                    <span className="tm-step-chip">{activeItem.qNo || 'Q'}</span>
                    <h2 style={{ whiteSpace: 'nowrap' }}>{formatMobileMark(activeItem.marksPerQuestion)} Mark</h2>
                  </div>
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
                            {autoFillBusyKey === getAutoKey(activeItem.id, false) ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />} AI நிரப்பு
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
                    <LoaderCircle size={14} className="animate-spin" />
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
                          const updatedItems = blueprint.items.map(it => it.id === activeItem.id ? { ...it, ...clearAnswerPatch } : it);
                          const nextBp: Blueprint = { ...blueprint, items: updatedItems, updatedAt: new Date().toISOString() };
                          setBlueprint(nextBp);
                          await persistBlueprintToServerOrQueue(nextBp);
                          await Swal.fire({ toast: true, position: 'top', title: 'விடை நீக்கப்பட்டது', icon: 'success', timer: 1600, showConfirmButton: false });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    <h2>விடை பகுதி</h2>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap' }}>
                    {!activeItem.hasInternalChoice && !blueprint.isLocked && (!discourseRequired(activeItem.marksPerQuestion) || !!activeItem.enableInputAnswer) && (
                      <button
                        type="button"
                        data-testid="qp-auto-answer"
                        disabled={autoFillBusyKey === `ans:${getAutoKey(activeItem.id, false)}`}
                        onClick={() => void runAutoAnswerForSide(activeItem, false)}
                        className="tm-info-button"
                        style={{ background: '#059669', color: '#fff', borderColor: '#059669', whiteSpace: 'nowrap' }}
                      >
                        {autoFillBusyKey === `ans:${getAutoKey(activeItem.id, false)}` ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />} Auto Answer
                      </button>
                    )}
                    <span className={`tm-answer-state ${activeQuestionComplete ? 'ready' : ''}`}>{activeQuestionComplete ? <CheckCircle2 size={14}/> : <CircleHelp size={14}/>} {activeQuestionComplete ? 'முடிந்தது' : 'நிரப்பவும்'}</span>
                  </div>
                </div>
                {[false, ...(activeItem.hasInternalChoice ? [true] : [])].map((optionB) => {
                  const marks = optionB ? (activeItem.marksPerQuestionB ?? activeItem.marksPerQuestion) : activeItem.marksPerQuestion;
                  const discourseId = optionB ? activeItem.discourseIdB : activeItem.discourseId;
                  const promptVal = stripLeadingNbsp((optionB ? activeItem.answerPromptB : activeItem.answerPrompt) || '');
                  const showAnswerTitle = Number(marks) >= 2;
                  const isThreeToSix = discourseRequired(marks);
                  const showAnswerInput = isThreeToSix ? !!(optionB ? activeItem.enableInputAnswerB : activeItem.enableInputAnswer) : true;
                  const selectedDiscourse = isThreeToSix ? getDiscoursesForBlueprintItem(discourses, blueprint.subject, marks).find(d => d.id === discourseId) : undefined;
                  const furtherEnabled = !!(optionB ? activeItem.enableFurtherInfoB : activeItem.enableFurtherInfo);
                  const furtherText = (optionB ? activeItem.furtherInfoB : activeItem.furtherInfo) || '';
                  const answerBusy = autoFillBusyKey === `ans:${getAutoKey(activeItem.id, optionB)}`;
                  return (
                    <div key={optionB ? 'ans-b' : 'ans-a'} className={activeItem.hasInternalChoice ? (optionB ? 'tm-choice-side tm-choice-answer-b' : 'tm-choice-side tm-choice-answer-a') : ''}>
                      {activeItem.hasInternalChoice && <strong>{optionB ? 'விடை B' : 'விடை A'}</strong>}
                      {isThreeToSix ? (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', margin: '0 0 8px' }}>
                          <label className="tm-choice-toggle" style={{ margin: 0 }}>
                            <input
                              type="checkbox"
                              checked={showAnswerInput}
                              onChange={e => updateItem(activeItem.id, optionB ? { enableInputAnswerB: e.target.checked, enableWriteContentB: e.target.checked } : { enableInputAnswer: e.target.checked, enableWriteContent: e.target.checked })}
                            />
                            <span>விடை உள்ளீடு (Answer Input)</span>
                          </label>
                          {activeItem.hasInternalChoice && showAnswerInput && !blueprint.isLocked && (
                            <button
                              type="button"
                              data-testid="qp-auto-answer"
                              disabled={answerBusy}
                              onClick={() => void runAutoAnswerForSide(activeItem, optionB)}
                              className="tm-info-button"
                              style={{ background: '#059669', color: '#fff', borderColor: '#059669', whiteSpace: 'nowrap' }}
                            >
                              {answerBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />} Auto Answer
                            </button>
                          )}
                        </div>
                      ) : (
                        activeItem.hasInternalChoice && !blueprint.isLocked && (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginBottom: '8px' }}>
                            <button
                              type="button"
                              data-testid="qp-auto-answer"
                              disabled={answerBusy}
                              onClick={() => void runAutoAnswerForSide(activeItem, optionB)}
                              className="tm-info-button"
                              style={{ background: '#059669', color: '#fff', borderColor: '#059669', whiteSpace: 'nowrap' }}
                            >
                              {answerBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />} Auto Answer
                            </button>
                          </div>
                        )
                      )}
                      {showAnswerInput && answerBusy && (
                        <div
                          data-testid="qp-auto-answer-loading"
                          style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 12px', marginBottom: '8px', borderRadius: '8px', background: '#eef2ff', border: '1px solid #c7d2fe', color: '#4338ca', fontSize: '12px', fontWeight: 700 }}
                        >
                          <LoaderCircle size={14} className="animate-spin" />
                          <span>AI வினா-விடை தயாராகிறது...</span>
                        </div>
                      )}
                      {showAnswerInput && (
                        <div className="tm-answer-format-box">
                          {showAnswerTitle && (
                            <label className="tm-field-label" style={{ marginTop: 0 }}>
                              <span>விடைத் தலைப்பு <em>*</em></span>
                              <input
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
                        </div>
                      )}
                      {isThreeToSix && (
                        selectedDiscourse ? (
                          selectedDiscourse.rubrics?.length ? (
                            <RubricsPreview discourse={selectedDiscourse} />
                          ) : (
                            <div className="tm-rubric-section">
                              <strong className="tm-rubric-heading">மதிப்பீட்டுக் குறிப்புகள்</strong>
                              <div className="tm-rubric-preview">
                                <div style={{ borderTop: 'none', paddingTop: 0, fontWeight: 700, color: '#0f5132' }}><span>{selectedDiscourse.name}</span></div>
                                <div><span>இந்த Discourse-க்கு மதிப்பீட்டுக் குறிப்புகள் சேர்க்கப்படவில்லை.</span></div>
                              </div>
                            </div>
                          )
                        ) : (
                          <div className="tm-rubric-section">
                            <strong className="tm-rubric-heading">மதிப்பீட்டுக் குறிப்புகள்</strong>
                            <div className="tm-rubric-preview">
                              <div><span>மேலே உள்ள Discourse &amp; Rubrics-ஐத் தேர்வு செய்யவும்.</span></div>
                            </div>
                          </div>
                        )
                      )}
                      <label className="tm-further-info-toggle">
                        <input
                          type="checkbox"
                          checked={furtherEnabled}
                          onChange={e => updateItem(activeItem.id, optionB ? { enableFurtherInfoB: e.target.checked } : { enableFurtherInfo: e.target.checked })}
                        />
                        <span>Further Information</span>
                      </label>
                      {furtherEnabled && (
                        <label className="tm-field-label">
                          <textarea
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
              <div className="tm-question-stepper"><button disabled={!previousQuestion} onClick={() => {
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
              }}><ArrowLeft size={16}/> முந்தைய வினா {previousQuestion?.qNo || ''}</button><button disabled={!nextQuestion} onClick={() => {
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
              }} >அடுத்த வினா {nextQuestion?.qNo || ''} <ChevronRight size={16}/></button></div>
            </> : <div className="tm-empty-state"><BookOpen size={28}/><span>வினா தரவு இல்லை.</span></div>}
          </main>
        )}

        {screen === 'reports' && blueprint && curriculum && <main className="tm-screen-content tm-reports-screen"><ReportsView blueprint={blueprint} curriculum={curriculum} discourses={discourses} paperType={currentPaperType} onDownloadPDF={(type) => void exportPDF(blueprint, curriculum, type, false)} onDownloadWord={(type) => void exportWord(blueprint, curriculum, discourses, type)} isAdmin={false} fitMobileA4 zoom={reportZoom} onZoomChange={setReportZoom} hideToolbarZoom onUpdateReportSettings={(settings, perReport) => setBlueprint(prev => prev ? { ...prev, reportSettings: settings, perReportSettings: perReport, updatedAt: new Date().toISOString() } : prev)} onSaveSettings={() => saveCurrent()} onUpdateItemField={(id, field, value) => updateItem(id, field, value)} onMoveItem={moveItem} onConfirmAnswerKey={async () => { if (!blueprint) return; const next = { ...blueprint, isQuestionConfirmed: true, isAnswerKeyConfirmed: true, isQuestionsSaved: true, updatedAt: new Date().toISOString() }; const status = await persistBlueprintToServerOrQueue(next); if (status === 'queued') { await Swal.fire({ toast: true, position: 'top', title: 'உள்ளூரில் சேமிக்கப்பட்டது — இணையம் வந்ததும் ஒத்திசைக்கப்படும்', icon: 'info', timer: 2200, showConfirmButton: false }); } }}/></main>}

        {screen === 'analysis' && blueprint && curriculum && (blueprint.isWeightageConfigured || blueprint.isConfirmed) && <AnalysisScreen blueprint={blueprint} curriculum={curriculum} paperType={currentPaperType} onGoQuestions={() => setScreen('questions')} />}

        {screen === 'share' && blueprint && (() => {
          const availableTeachers = shareableUsers
            .filter(u => !sharedUsers.some(s => s.id === u.id))
            .sort((a, b) => a.name.localeCompare(b.name));
          return (
            <main className="tm-screen-content tm-share-screen">
              <div className="tm-share-hero">
                <div className="tm-share-hero-top">
                  <span className="tm-share-hero-badge"><Share2 size={12} /> வினாத்தாள் பகிர்வு</span>
                  <span className="tm-share-hero-badge"><Users size={12} /> {sharedUsers.length} பகிர்வுகள்</span>
                </div>
                <h2>Class {blueprint.classLevel} · {blueprint.subject}</h2>
                <p>{blueprint.examTerm} · {blueprint.setId || 'Set A'} · {blueprint.questionPaperTypeName}</p>
              </div>

              {shareToast && (
                <div style={{ flexShrink: 0, padding: '10px 14px', borderRadius: '14px', fontSize: '12.5px', fontWeight: 700, background: shareToast.type === 'success' ? '#dcfce7' : '#fee2e2', color: shareToast.type === 'success' ? '#166534' : '#991b1b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle2 size={16} />
                  <span>{shareToast.text}</span>
                </div>
              )}

              {shareLoading ? (
                <div className="tm-share-empty">
                  <LoaderCircle size={24} className="animate-spin" style={{ margin: '0 auto 8px', color: '#4f46e5' }} />
                  தேர்வுக்கு அசைன் செய்யப்பட்ட ஆசிரியர்கள் ஏற்றப்படுகிறார்கள்...
                </div>
              ) : (
                <>
                  <div className="tm-share-picker-card">
                    <label htmlFor="tm-share-teacher-select">ஆசிரியரைத் தேர்ந்தெடுக்கவும் ({availableTeachers.length})</label>
                    <select
                      id="tm-share-teacher-select"
                      value={selectedShareUserId}
                      onChange={e => setSelectedShareUserId(e.target.value)}
                      className="tm-share-select"
                    >
                      <option value="">-- ஆசிரியரைத் தேர்ந்தெடுக்கவும் --</option>
                      {availableTeachers.map(u => (
                        <option key={u.id} value={u.id}>
                          {u.name}{u.schoolName ? ` · ${u.schoolName}` : ''}{u.pen ? ` (${u.pen})` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="tm-share-submit-btn"
                      disabled={!selectedShareUserId || shareBusyUserId === selectedShareUserId}
                      onClick={() => void handleShareWithTeacher(selectedShareUserId)}
                    >
                      <Share2 size={15} />
                      <span>{shareBusyUserId ? 'பகிரப்படுகிறது...' : 'வினாத்தாளைப் பகிர் (Share)'}</span>
                    </button>
                  </div>

                  <div>
                    <div className="tm-share-section-label">
                      <span>பகிரப்பட்ட ஆசிரியர்கள்</span>
                      <span>{sharedUsers.length}</span>
                    </div>
                    {sharedUsers.length === 0 ? (
                      <div className="tm-share-empty">
                        இதுவரை இந்த வினாத்தாள் யாருடனும் பகிரப்படவில்லை.
                      </div>
                    ) : (
                      <div className="tm-share-list">
                        {sharedUsers.map(u => (
                          <div key={u.id} className="tm-share-row is-shared">
                            <div className="tm-share-avatar">{u.name.charAt(0).toUpperCase()}</div>
                            <div className="tm-share-user-info">
                              <strong>{u.name}</strong>
                              <small>{[u.schoolName, u.pen ? `PEN: ${u.pen}` : ''].filter(Boolean).join(' · ') || u.username}</small>
                            </div>
                            <button
                              type="button"
                              className="tm-share-action-btn danger"
                              disabled={shareBusyUserId === u.id}
                              onClick={() => void handleRemoveTeacherShare(u.id)}
                            >
                              <Trash2 size={13} />
                              <span>நீக்கு</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </main>
          );
        })()}

        {showInfo && activeItem && blueprint && <div className="tm-drawer-backdrop" role="presentation" onClick={() => setShowInfo(false)}><aside className="tm-info-drawer" role="dialog" aria-modal="true" aria-label="வினா தகவல்" onClick={e => e.stopPropagation()}><div className="tm-drawer-head"><div><span>QUESTION DETAILS</span><h2>வினா விவரங்கள்</h2></div><button className="tm-icon-button" onClick={() => setShowInfo(false)} aria-label="மூடு"><X size={21}/></button></div><div className="tm-drawer-scroll"><div className="tm-info-qno"><span>{activeItem.qNo || 'வினா'}</span><b>{formatMobileMark(activeItem.marksPerQuestion)} Markகள்</b></div><InfoRow label="தேர்வு" value={blueprint.questionPaperTypeName}/><InfoRow label="பாடம்" value={blueprint.subject}/><InfoRow label="வகுப்பு" value={String(blueprint.classLevel)}/><InfoRow label="Term" value={blueprint.examTerm}/><InfoRow label="Unit" value={curriculum.units.find(u => u.id === activeItem.unitId)?.name || '—'}/><InfoRow label="பாடப்பகுதி" value={curriculum.units.flatMap(u => u.subUnits).find(s => s.id === activeItem.subUnitId)?.name || '—'}/><InfoRow label="Knowledge Level" value={activeItem.knowledgeLevel}/><InfoRow label="Cognitive Process" value={activeItem.cognitiveProcess}/><InfoRow label="வினா Type" value={activeItem.itemFormat}/><InfoRow label="Question count" value={String(activeItem.questionCount)}/><InfoRow label="மொத்த Mark" value={formatMobileMark(activeItem.totalMarks)}/><InfoRow label="Section" value={currentPaperType?.sections.find(s => s.id === activeItem.sectionId)?.instruction || currentPaperType?.sections.find(s => s.id === activeItem.sectionId)?.id || '—'}/><InfoRow label="Learning outcome" value={curriculum.units.find(u => u.id === activeItem.unitId)?.subUnits.find(s => s.id === activeItem.subUnitId)?.learningOutcomes || curriculum.units.find(u => u.id === activeItem.unitId)?.learningOutcomes || '—'}/><InfoRow label="Discourse" value={discourses.find(d => d.id === activeItem.discourseId)?.name || 'தேர்வு செய்யப்படவில்லை'}/><InfoRow label="உறுதி நிலை" value={activeQuestionComplete ? 'வினா + விடை முடிந்தது' : 'இன்னும் நிரப்ப வேண்டும்'}/></div><button className="tm-primary-action tm-drawer-done" onClick={() => setShowInfo(false)}>முடிந்தது</button></aside></div>}
      <QuestionPreviewModal
        isOpen={showPreviewModal}
        onClose={() => setShowPreviewModal(false)}
        item={activeItem}
        questionNumber={activeItem?.qNo}
      />

      </div>

      {showTextbookDrawer && blueprint && screen === 'questions' && (() => {
        const rawClass = String(blueprint.classLevel ?? '').trim().toUpperCase();
        const textbookClassLevel = (rawClass === 'SSLC' || rawClass === '10') ? '10' : rawClass === '9' ? '9' : '8';
        const textbookSubject: 'Tamil AT' | 'Tamil BT' =
          String(blueprint.subject ?? '').toLowerCase().includes('bt') ? 'Tamil BT' : 'Tamil AT';
        return (
          <div
            className="tm-textbook-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={`${blueprint.subject} வகுப்பு ${blueprint.classLevel} பாடநூல்`}
          >
            <TextbookViewer
              compactMobile
              lockBook
              initialClassLevel={textbookClassLevel}
              initialSubject={textbookSubject}
              onBack={() => setShowTextbookDrawer(false)}
            />
          </div>
        );
      })()}
    </div>
  );
}

function MCQEditor({ item, optionB = false, kind, disabled = false, onChange, onCopy, onPaste }: { item: BlueprintItem; optionB?: boolean; kind: 'single' | 'multi'; disabled?: boolean; onChange: (mc: MCData) => void; onCopy?: (text: string) => void; onPaste?: () => void }) {
  const mc = getMC(item, optionB);
  const selectedIds = mc.correctOptionIds || (mc.correctOptionId ? [mc.correctOptionId] : []);
  return <div className="tm-mcq-editor">
    <div className="tm-field-label" role="group" aria-label="வினா உரை"><RichTextEditor key={`${item.id}-${optionB ? 'b' : 'a'}-mcq-prompt`} pasteTarget="question" listIconsOnly enableTableAndImage value={stripLeadingNbsp(mc.prompt || '')} disabled={disabled} placeholder="வினாவை எழுதவும்…" onChange={prompt => onChange({ ...mc, prompt })} onCopy={onCopy ? () => onCopy(mc.prompt || '') : undefined} onPaste={onPaste}/></div>
    <div className="tm-mcq-heading"><strong>{kind === 'single' ? 'பல்தேர்வு · ஒரே விடை' : 'சரியான கூற்றுகள் · பல விடைகள்'}</strong><span>{selectedIds.length} தேர்வு</span></div>
    {mc.options.map((option, index) => <div className={`tm-option-row ${selectedIds.includes(option.id) ? 'selected' : ''}`} key={option.id}>
      <span className="tm-option-letter">{formatLetter(index)}</span>
      <textarea rows={1} disabled={disabled} value={stripLeadingNbsp(option.text)} placeholder={`தேர்வு ${index + 1}`} onChange={e => { fitTextareaToContent(e.target); onChange({ ...mc, options: mc.options.map(o => o.id === option.id ? { ...o, text: e.target.value } : o) }); }}/>
      <label className="tm-option-correct" aria-label="சரியான விடை"><input type={kind === 'single' ? 'radio' : 'checkbox'} name={`correct-${item.id}-${optionB ? 'b' : 'a'}`} disabled={disabled} checked={kind === 'single' ? mc.correctOptionId === option.id : selectedIds.includes(option.id)} onChange={e => {
        if (kind === 'single') onChange({ ...mc, correctOptionId: e.target.checked ? option.id : '', correctOptionIds: e.target.checked ? [option.id] : [], selectionMode: 'single' });
        else {
          const ids = e.target.checked ? [...selectedIds, option.id] : selectedIds.filter(id => id !== option.id);
          onChange({ ...mc, correctOptionIds: ids, correctOptionId: ids[0] || '', selectionMode: 'multiple' });
        }
      }}/><span/></label>
    </div>)}
    <div className="tm-mcq-actions">
      <button className="tm-add-item" disabled={disabled} onClick={() => onChange({ ...mc, options: [...mc.options, { id: idOf(), text: '' }] })}><Plus size={15}/> தேர்வு சேர்</button>
      {mc.options.length > 2 && <button className="tm-remove-option" disabled={disabled} onClick={() => { const removed = mc.options[mc.options.length - 1]; const options = mc.options.slice(0, -1); const ids = selectedIds.filter(id => id !== removed.id); onChange({ ...mc, options, correctOptionId: mc.correctOptionId === removed.id ? (ids[0] || '') : mc.correctOptionId, correctOptionIds: ids }); }}>கடைசி தேர்வை நீக்கு</button>}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginTop: '6px' }}>
      <div style={{ display: 'inline-flex', gap: '3px', background: '#e2e8f0', padding: '2px', borderRadius: '8px' }}>
        <button type="button" disabled={disabled} onClick={() => onChange({ ...mc, optionsPerLine: 1 })} style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '10px', fontWeight: 700, background: mc.optionsPerLine === 1 ? '#4f46e5' : 'transparent', color: mc.optionsPerLine === 1 ? '#ffffff' : '#475569', border: 'none', cursor: 'pointer', transition: 'background-color .15s, color .15s' }}>வரிக்கு 1 வீதம்</button>
        <button type="button" disabled={disabled} onClick={() => onChange({ ...mc, optionsPerLine: 2 })} style={{ padding: '4px 10px', borderRadius: '6px', fontSize: '10px', fontWeight: 700, background: (mc.optionsPerLine || 2) === 2 ? '#4f46e5' : 'transparent', color: (mc.optionsPerLine || 2) === 2 ? '#ffffff' : '#475569', border: 'none', cursor: 'pointer', transition: 'background-color .15s, color .15s' }}>வரிக்கு 2 வீதம்</button>
      </div>
    </div>
  </div>;
}

function MatchEditor({ item, optionB = false, disabled = false, onChange }: { item: BlueprintItem; optionB?: boolean; disabled?: boolean; onChange: (m: MatchData) => void; onCopy?: (text: string) => void; onPaste?: () => void }) {
  const data = getMatch(item, optionB);
  const leftStyle = data.leftLabelStyle || '1';
  const rightStyle = data.rightLabelStyle || 'ta';
  const patchLeft = (id: string, text: string) => onChange({ ...data, leftItems: data.leftItems.map(row => row.id === id ? { ...row, text } : row) });
  const patchRight = (id: string, text: string) => onChange({ ...data, rightItems: data.rightItems.map(row => row.id === id ? { ...row, text } : row) });
  return <div className="tm-match-editor">
    <div className="tm-field-label" role="group" aria-label="வினாத்தலைப்பு"><span>வினாத்தலைப்பு</span><textarea rows={1} className="tm-plain-list-input" disabled={disabled} value={stripHtml(data.prompt || '')} placeholder="பொருத்துக." onChange={e => { fitTextareaToContent(e.target); onChange({ ...data, prompt: e.target.value }); }}/></div>
    <div className="tm-match-labels">
      <label className="tm-match-column-label"><span>பொருத்த வேண்டியவை</span><select disabled={disabled} value={leftStyle} aria-label="இடது கால எண் வடிவம்" onChange={e => onChange({ ...data, leftLabelStyle: e.target.value as MatchLabelStyle })}>{MATCH_LABEL_STYLES.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}</select></label>
      <label className="tm-match-column-label"><span>பொருத்தங்கள்</span><select disabled={disabled} value={rightStyle} aria-label="வலது கால எண் வடிவம்" onChange={e => onChange({ ...data, rightLabelStyle: e.target.value as MatchLabelStyle })}>{MATCH_LABEL_STYLES.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}</select></label>
    </div>
    {Array.from({ length: Math.max(data.leftItems.length, data.rightItems.length) }, (_, i) => <div className="tm-match-row" key={data.leftItems[i]?.id || data.rightItems[i]?.id || i}>
      <div>{data.leftItems[i] && <div className="tm-match-cell"><b>{matchLabelText(leftStyle, i)}</b><textarea rows={1} disabled={disabled} value={data.leftItems[i].text} placeholder={`உருப்படி ${i + 1}`} onChange={e => patchLeft(data.leftItems[i].id, e.target.value)}/></div>}</div>
      <span className="tm-match-dash" aria-hidden="true">-</span>
      <div>{data.rightItems[i] && <div className="tm-match-cell"><b>{matchLabelText(rightStyle, i)}</b><textarea rows={1} disabled={disabled} value={data.rightItems[i].text} placeholder={`பொருத்தம் ${i + 1}`} onChange={e => patchRight(data.rightItems[i].id, e.target.value)}/></div>}</div>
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
            <span>{matchLabelText(leftStyle, index)} {left.text || 'வினா உரை'}</span>
            <select
              disabled={disabled}
              value={mappedRightId}
              style={isMissing ? { borderColor: '#ef4444', backgroundColor: '#fef2f2' } : undefined}
              onChange={e => onChange({ ...data, answerMappings: [...data.answerMappings.filter(m => m.leftId !== left.id), ...(e.target.value ? [{ leftId: left.id, rightId: e.target.value }] : [])] })}
            >
              <option value="">பொருத்தம் தேர்வு செய்க</option>
              {data.rightItems.map((right, i) => <option key={right.id} value={right.id}>{matchLabelText(rightStyle, i)} {right.text || `பொருத்தம் ${i + 1}`}</option>)}
            </select>
          </label>
        );
      })}
    </div>
  </div>;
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

function RichTextEditor({ value, disabled, placeholder, onChange, listIconsOnly = true, pasteTarget, onCheck, checkBusy, onCopy, onPaste, enableTableAndImage = false }: { value: string; disabled?: boolean; placeholder: string; onChange: (value: string) => void; listIconsOnly?: boolean; pasteTarget?: SpellTarget; onCheck?: () => void; checkBusy?: boolean; onCopy?: () => void; onPaste?: () => void; enableTableAndImage?: boolean }) {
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
    // Keep the live caret and content while the user types. GrammarHighlightEditor owns DOM sync.
    if (root && document.activeElement !== root) {
      syncHistory(value || '');
    }
  }, [value, syncHistory]);
  const refreshFormats = () => {
    const root = editor.current;
    const selection = window.getSelection();
    if (!root) return;
    if (!selection?.anchorNode || !root.contains(selection.anchorNode)) { setActiveFormats({}); return; }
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
      // Chromium can carry formatting from the previously focused contentEditable.
      // Keep formatting only when the caret is actually inside matching formatted text.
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
      // Inline formatting applies only to selected text. Never leave a pending
      // format at the caret, where the next text entry would inherit it.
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
      style={{ minHeight: enableTableAndImage ? 84 : 64, height: 'auto', padding: enableTableAndImage ? '9px 12px' : '10px 12px', outline: 0, color: '#242a37', fontFamily: "'TAU-Paalai', sans-serif", fontSize: 14, fontWeight: 400, fontStyle: 'normal', textDecoration: 'none', lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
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

export function AnalysisScreen({ blueprint, curriculum, paperType, onGoQuestions, onBack }: { blueprint: Blueprint; curriculum: Curriculum; paperType?: QuestionPaperType; onGoQuestions: () => void; onBack?: () => void }) {
  const questionsWritten = blueprint.items.filter(item => isNonEmpty(item.questionText)).length;
  const answersWritten = blueprint.items.filter(item => isNonEmpty(item.answerText) || !!item.discourseId).length;
  const formatSections = (paperType?.sections || []).map(section => {
    const items = blueprint.items.filter(item => item.sectionId === section.id);
    const actual = items.reduce((sum, item) => sum + item.totalMarks, 0);
    const count = items.reduce((sum, item) => sum + (item.questionCount || 1), 0);
    return { section, items, actual, count };
  });
  const unitRows = curriculum.units.map(unit => {
    const items = blueprint.items.filter(item => item.unitId === unit.id);
    return {
      unit,
      marks: items.reduce((sum, item) => sum + item.totalMarks, 0),
      count: items.reduce((sum, item) => sum + (item.questionCount || 1), 0)
    };
  });
  const cognitiveRows = Object.values(CognitiveProcess).map(cp => {
    const items = blueprint.items.filter(item => item.cognitiveProcess === cp);
    return {
      name: cp,
      marks: items.reduce((sum, item) => sum + item.totalMarks, 0),
      count: items.reduce((sum, item) => sum + (item.questionCount || 1), 0)
    };
  }).filter(r => r.marks > 0);
  const readiness = Math.round(((questionsWritten + answersWritten) / Math.max(1, blueprint.items.length * 2)) * 100);
  return <main className="tm-screen-content tm-analysis-screen"><div className="tm-section-title"><div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>{onBack && <button type="button" className="tm-info-button" onClick={onBack} title="வினாத்தாள் முகப்புக்குத் திரும்பு"><ArrowLeft size={15}/> Back</button>}<div><h2>Analysis</h2><p>தேர்வு அமைப்பு மற்றும் உள்ளீட்டு நிலை</p></div></div><button className="tm-refresh-button" onClick={onGoQuestions}><PencilLine size={15}/> திருத்தவும்</button></div><div className="tm-analysis-hero"><span>மொத்த Markகள்</span><strong>{formatMobileMark(blueprint.totalMarks)}</strong><div className="tm-progress-track"><span style={{ width: `${readiness}%` }}/></div><p>{readiness}% உள்ளீடு நிறைவு — {blueprint.items.length} blueprint item-கள்</p></div><div className="tm-analysis-kpis"><div><strong>{questionsWritten}/{blueprint.items.length}</strong><span>வினா உரைகள்</span></div><div><strong>{answersWritten}/{blueprint.items.length}</strong><span>விடை / Discourse</span></div><div><strong>{blueprint.items.filter(i => i.hasInternalChoice).length}</strong><span>Internal choices</span></div></div><section className="tm-analysis-section"><h3><Layers3 size={17}/> பிரிவு வாரியான நிலை</h3>{formatSections.map(({ section, actual, count }) => <div className="tm-analysis-row" key={section.id}><div><strong>{formatMobileMark(section.marks)} Mark</strong><small>{count}/{section.count} வினாக்கள்</small></div><div className="tm-analysis-bar"><span style={{ width: `${Math.min(100, section.count ? count / section.count * 100 : 0)}%` }}/></div><b>{formatMobileMark(actual)}M <span>({count})</span></b></div>)}</section><section className="tm-analysis-section"><h3><BookOpen size={17}/> Unit Mark பகிர்வு</h3>{unitRows.map(({ unit, marks, count }) => <div className="tm-analysis-row" key={unit.id}><div><strong>{unit.unitNumber}. {unit.name}</strong><small>{Math.round(marks / Math.max(1, blueprint.totalMarks) * 100)}%</small></div><div className="tm-analysis-bar"><span style={{ width: `${Math.min(100, marks / Math.max(1, blueprint.totalMarks) * 100)}%` }}/></div><b>{formatMobileMark(marks)}M <span>({count})</span></b></div>)}</section><section className="tm-analysis-section"><h3><BarChart3 size={17}/> Cognitive செயல்முறை</h3>{cognitiveRows.map(row => <div className="tm-analysis-row" key={row.name}><div><strong>{row.name}</strong><small>{Math.round(row.marks / Math.max(1, blueprint.totalMarks) * 100)}%</small></div><div className="tm-analysis-bar"><span style={{ width: `${Math.min(100, row.marks / Math.max(1, blueprint.totalMarks) * 100)}%` }}/></div><b>{formatMobileMark(row.marks)}M <span>({row.count})</span></b></div>)}</section><button className="tm-primary-action tm-analysis-cta" onClick={onGoQuestions}><PencilLine size={17}/> வினா / விடையைத் தொடரவும்</button></main>;
}
