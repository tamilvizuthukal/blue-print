import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CheckCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Info,
  RefreshCw,
  ClipboardCheck,
  Save,
  Sparkles,
  Settings,
  Clock,
  Move,
  RotateCw,
  Pencil,
  GripVertical,
  ArrowLeft,
  FileText,
  Undo2,
  Redo2,
} from 'lucide-react';
import { BlueprintLogModal } from './BlueprintLogModal';
import Swal from 'sweetalert2';
import {
  KnowledgeLevel,
  ItemFormat,
  CognitiveProcess,
  Blueprint,
  Curriculum,
  BlueprintItem,
  QuestionPatternSection as PaperSection,
  QuestionPaperType as PaperType,
  Discourse,
  Unit,
} from '@/types';

import { sortBlueprintItems } from '../utils/reportCalculations';
import { getDiscoursesForBlueprintItem, getDiscoursesForSubject } from '../utils/discourseFilters';
import { getDB, getTermConfiguration, updateUserProfile } from '../services/db';
import { validateUnitWeightages } from '../utils/weightageValidation';
import {
  MATRIX_STRATEGY_DATASET,
  validateMatrixDrop,
} from '../utils/matrixAdvisorDataset';
import { computeRoundedUnitTargets } from '../utils/exactWeightageAllocator';
import { analyzeSubUnitBalance } from '../utils/subUnitBalancer';

// ─── Exported Question Number Utility ────────────────────────────────────────
/**
 * Computes a stable question number map for all blueprint items.
 * Numbers are assigned per-section (sorted by section.marks ascending),
 * and within a section items are sorted using sortBlueprintItems.
 *
 * Returns a Map<itemId, "Q# N"> or "Q# N-M" for multi-question items.
 */
export function computeQuestionNumbersMap(
  items: BlueprintItem[],
  sections: { id: string; marks: number; count: number }[],
  curriculum: Curriculum | null,
  paperType?: PaperType
): Map<string, string> {
  const sortedItems = sortBlueprintItems(items, curriculum, paperType);
  const sortedSections = [...sections].sort((a, b) => a.marks - b.marks);
  const map = new Map<string, string>();
  let currentStartNumber = 1;

  sortedSections.forEach(section => {
    const sectionItems = sortedItems.filter(i => i.sectionId === section.id);

    let sectionLocalOffset = 0;
    sectionItems.forEach(item => {
      const count = item.questionCount || 1;
      if (item.qNo) {
        map.set(item.id, item.qNo);
      } else {
        const start = currentStartNumber + sectionLocalOffset;
        if (count === 1) {
          map.set(item.id, `Q# ${start}`);
        } else {
          map.set(item.id, `Q# ${start}-${start + count - 1}`);
        }
      }
      sectionLocalOffset += count;
    });

    currentStartNumber += (section.count || 0);
  });

  return map;
}

// ─── Default Answering Time Helper ───────────────────────────────────────────
export function getDefaultQuestionTime(marksPerQuestion: number, questionCount: number = 1): number {
  const perQuestion =
    marksPerQuestion <= 1 ? 2 :
    marksPerQuestion === 2 ? 4 :
    marksPerQuestion === 3 ? 6 :
    marksPerQuestion === 4 ? 8 :
    marksPerQuestion === 5 ? 10 :
    marksPerQuestion === 6 ? 12 :
    Math.round(marksPerQuestion * 2);
  return perQuestion * Math.max(1, questionCount);
}

// ─── Constants ───────────────────────────────────────────────────────────────

const KL_TARGETS: Record<KnowledgeLevel, number> = {
  [KnowledgeLevel.BASIC]: 0.30,
  [KnowledgeLevel.AVERAGE]: 0.50,
  [KnowledgeLevel.PROFOUND]: 0.20,
};

const KL_COLORS: Record<KnowledgeLevel, { bg: string; border: string; text: string; badge: string }> = {
  [KnowledgeLevel.BASIC]: { bg: 'bg-green-50 dark:bg-emerald-950/40', border: 'border-l-green-500', text: 'text-green-700 dark:text-emerald-300', badge: 'bg-green-100 text-green-800 border-green-300 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-700/70' },
  [KnowledgeLevel.AVERAGE]: { bg: 'bg-yellow-50 dark:bg-amber-950/40', border: 'border-l-yellow-500', text: 'text-yellow-700 dark:text-amber-300', badge: 'bg-yellow-100 text-yellow-800 border-yellow-300 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/70' },
  [KnowledgeLevel.PROFOUND]: { bg: 'bg-red-50 dark:bg-rose-950/40', border: 'border-l-red-500', text: 'text-red-700 dark:text-rose-300', badge: 'bg-red-100 text-red-800 border-red-300 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-700/70' },
};

const MARK_COLORS: Record<number, string> = {
  1: 'bg-blue-50 border-blue-300 text-blue-950 dark:bg-blue-950/55 dark:border-blue-600/60 dark:text-blue-100',
  2: 'bg-emerald-50 border-emerald-300 text-emerald-950 dark:bg-emerald-950/55 dark:border-emerald-600/60 dark:text-emerald-100',
  3: 'bg-amber-50 border-amber-300 text-amber-950 dark:bg-amber-950/55 dark:border-amber-600/60 dark:text-amber-100',
  4: 'bg-indigo-50 border-indigo-300 text-indigo-950 dark:bg-indigo-950/55 dark:border-indigo-500/60 dark:text-indigo-100',
  5: 'bg-rose-50 border-rose-300 text-rose-950 dark:bg-rose-950/55 dark:border-rose-600/60 dark:text-rose-100',
  6: 'bg-teal-50 border-teal-300 text-teal-950 dark:bg-teal-950/55 dark:border-teal-600/60 dark:text-teal-100',
  7: 'bg-purple-50 border-purple-300 text-purple-950 dark:bg-purple-950/55 dark:border-purple-500/60 dark:text-purple-100',
  8: 'bg-fuchsia-50 border-fuchsia-300 text-fuchsia-950 dark:bg-fuchsia-950/55 dark:border-fuchsia-500/60 dark:text-fuchsia-100',
  10: 'bg-pink-50 border-pink-300 text-pink-950 dark:bg-pink-950/55 dark:border-pink-500/60 dark:text-pink-100',
};

const KL_BOTTOM_COLORS: Record<KnowledgeLevel, string> = {
  [KnowledgeLevel.BASIC]: 'bg-green-500',
  [KnowledgeLevel.AVERAGE]: 'bg-yellow-500',
  [KnowledgeLevel.PROFOUND]: 'bg-red-500',
};

// ─── Language Subject Helper ─────────────────────────────────────────────────

const LANGUAGE_KEYWORDS = [
  'tamil', 'english', 'hindi', 'sanskrit', 'french', 'urdu',
  'arabic', 'telugu', 'kannada', 'malayalam', 'language', 'மொழி', 'lang'
];

export const isLanguageSubject = (subject: string): boolean => {
  const lower = (subject || '').toLowerCase();
  return LANGUAGE_KEYWORDS.some(kw => lower.includes(kw));
};

const getAllowedCPs = (_subject?: string): CognitiveProcess[] => Object.values(CognitiveProcess);

const DEFAULT_ALLOWED_CP = CognitiveProcess.CP1;

const formatMatrixMark = (value: number): string =>
  value === 0.5 ? '½' : Number.isInteger(value) ? String(value) : value % 1 === 0.5 ? `${Math.floor(value)}½` : String(value);

const getSafeCP = (value?: CognitiveProcess): CognitiveProcess => {
  if (value) return value;
  return DEFAULT_ALLOWED_CP;
};

const getPreferredKLs = (mark: number): KnowledgeLevel[] => {
  if (mark === 1) return [KnowledgeLevel.BASIC, KnowledgeLevel.AVERAGE, KnowledgeLevel.PROFOUND];
  if (mark <= 2) return [KnowledgeLevel.BASIC, KnowledgeLevel.AVERAGE];
  if (mark === 3) return [KnowledgeLevel.AVERAGE, KnowledgeLevel.BASIC, KnowledgeLevel.PROFOUND];
  return [KnowledgeLevel.PROFOUND, KnowledgeLevel.AVERAGE];
};

// ─── RelativeSelect (Scroll-Safe inside Modals) ──────────────────────────────

interface RelativeSelectOption {
  value: string;
  label: string;
}

interface RelativeSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: (string | RelativeSelectOption)[];
  className?: string;
  themeColor?: 'indigo' | 'purple';
}

const RelativeSelect: React.FC<RelativeSelectProps> = ({
  value,
  onChange,
  options,
  className = '',
  themeColor = 'indigo'
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [openUpwards, setOpenUpwards] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const normalizedOptions = useMemo((): RelativeSelectOption[] => {
    return options.map(opt => (typeof opt === 'string' ? { value: opt, label: opt } : opt));
  }, [options]);

  const selectedOption = useMemo(() => {
    return normalizedOptions.find(o => o.value === value) || normalizedOptions[0];
  }, [normalizedOptions, value]);

  const [menuPos, setMenuPos] = useState<{ left: number; width: number; top?: number; bottom?: number }>({ left: 0, width: 160, top: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const updatePosition = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const spaceBelow = viewportHeight - rect.bottom;
      const spaceAbove = rect.top;
      const shouldFlipUp = spaceBelow < 190 && spaceAbove > spaceBelow;
      setOpenUpwards(shouldFlipUp);
      setMenuPos({
        left: rect.left,
        width: rect.width,
        ...(shouldFlipUp ? { bottom: viewportHeight - rect.top + 4 } : { top: rect.bottom + 4 })
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('orientationchange', updatePosition);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('orientationchange', updatePosition);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current && !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isOpen]);

  const focusColor = themeColor === 'purple' ? 'focus:ring-purple-400 border-purple-200' : 'focus:ring-indigo-400 border-indigo-200';
  const buttonBorder = themeColor === 'purple' ? 'border-purple-300 hover:border-purple-400' : 'border-slate-300 hover:border-slate-400';
  const activeText = themeColor === 'purple' ? 'text-purple-700 bg-purple-50 font-semibold' : 'text-indigo-700 bg-indigo-50 font-semibold';
  const hoverBg = themeColor === 'purple' ? 'hover:bg-purple-50 hover:text-purple-700' : 'hover:bg-indigo-50 hover:text-indigo-700';

  return (
    <div className="relative w-full" ref={containerRef}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(prev => !prev);
        }}
        className={`w-full flex items-center justify-between bg-white text-slate-800 text-xs border ${buttonBorder} rounded-lg px-2.5 py-2 text-left shadow-sm focus:outline-none focus:ring-2 ${focusColor} transition-all cursor-pointer ${className}`}
      >
        <span className="truncate font-medium">{selectedOption?.label}</span>
        <ChevronDown size={14} className={`shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            left: `${menuPos.left}px`,
            width: `${menuPos.width}px`,
            ...(menuPos.top !== undefined ? { top: `${menuPos.top}px` } : { bottom: `${menuPos.bottom}px` }),
            zIndex: 9999
          }}
          className="bg-white border border-slate-200 rounded-lg shadow-2xl py-1 max-h-[200px] overflow-y-auto overscroll-contain custom-scrollbar"
        >
          {normalizedOptions.map(opt => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={`w-full text-left px-3 py-2 text-xs transition-colors cursor-pointer block truncate ${
                  isSelected ? activeText : 'text-slate-600 ' + hoverBg
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

const computeExactKlTargets = (totalMarks: number): Record<KnowledgeLevel, number> => {
  const exactEntries = ([
    [KnowledgeLevel.BASIC, totalMarks * KL_TARGETS[KnowledgeLevel.BASIC]],
    [KnowledgeLevel.AVERAGE, totalMarks * KL_TARGETS[KnowledgeLevel.AVERAGE]],
    [KnowledgeLevel.PROFOUND, totalMarks * KL_TARGETS[KnowledgeLevel.PROFOUND]],
  ] as const).map(([level, exact]) => ({
    level,
    floor: Math.floor(exact),
    remainder: exact - Math.floor(exact),
  }));

  const result = exactEntries.reduce((acc, entry) => {
    acc[entry.level] = entry.floor;
    return acc;
  }, {
    [KnowledgeLevel.BASIC]: 0,
    [KnowledgeLevel.AVERAGE]: 0,
    [KnowledgeLevel.PROFOUND]: 0,
  } as Record<KnowledgeLevel, number>);

  let remaining = totalMarks - Object.values(result).reduce((sum, value) => sum + value, 0);
  exactEntries
    .sort((a, b) => b.remainder - a.remainder || a.level.localeCompare(b.level))
    .forEach(entry => {
      if (remaining > 0) {
        result[entry.level] += 1;
        remaining -= 1;
      }
    });

  return result;
};

const sanitizeBlueprintItem = (item: BlueprintItem): Partial<BlueprintItem> => {
  const patch: Partial<BlueprintItem> = {};
  const safeCP = getSafeCP(item.cognitiveProcess);
  const safeCPB = getSafeCP(item.cognitiveProcessB || item.cognitiveProcess);

  if (item.cognitiveProcess !== safeCP) patch.cognitiveProcess = safeCP;
  if ((item.cognitiveProcessB || item.cognitiveProcess) !== safeCPB) patch.cognitiveProcessB = safeCPB;

  if (item.time === undefined || item.time === null || isNaN(Number(item.time))) {
    patch.time = getDefaultQuestionTime(item.marksPerQuestion, item.questionCount);
  }

  if (item.marksPerQuestion === 1 && item.hasInternalChoice) {
    patch.hasInternalChoice = false;
  }

  if (item.hasInternalChoice) {
    if (!item.unitIdB && item.unitId) patch.unitIdB = item.unitId;
    if (!item.subUnitIdB && item.subUnitId) patch.subUnitIdB = item.subUnitId;
    if (!item.knowledgeLevelB && item.knowledgeLevel) patch.knowledgeLevelB = item.knowledgeLevel;
    if (!item.cognitiveProcessB) patch.cognitiveProcessB = safeCP;
    if (!item.itemFormatB && item.itemFormat) patch.itemFormatB = item.itemFormat;
  } else if (
    item.unitIdB ||
    item.subUnitIdB ||
    item.knowledgeLevelB ||
    item.cognitiveProcessB ||
    item.itemFormatB ||
    item.discourseIdB ||
    item.enableDiscourseB
  ) {
    patch.unitIdB = undefined;
    patch.subUnitIdB = undefined;
    patch.knowledgeLevelB = undefined;
    patch.cognitiveProcessB = undefined;
    patch.itemFormatB = undefined;
    patch.discourseIdB = undefined;
    patch.enableDiscourseB = undefined;
  }

  return patch;
};

const assignKnowledgeLevelsExactly = (items: BlueprintItem[], totalMarks: number): BlueprintItem[] => {
  if (!items.length) return items;

  const targets = computeExactKlTargets(totalMarks);
  const indexed = items.map((item, index) => ({ item, index }));
  const sorted = [...indexed].sort((a, b) => b.item.totalMarks - a.item.totalMarks);
  const memo = new Map<string, KnowledgeLevel[] | null>();

  const search = (
    idx: number,
    basicRemain: number,
    averageRemain: number,
    profoundRemain: number,
  ): KnowledgeLevel[] | null => {
    if (idx === sorted.length) {
      return basicRemain === 0 && averageRemain === 0 && profoundRemain === 0 ? [] : null;
    }

    const key = `${idx}|${basicRemain}|${averageRemain}|${profoundRemain}`;
    if (memo.has(key)) return memo.get(key)!;

    const current = sorted[idx].item.totalMarks;
    const options = getPreferredKLs(sorted[idx].item.marksPerQuestion);

    for (const kl of options) {
      const nextBasic = basicRemain - (kl === KnowledgeLevel.BASIC ? current : 0);
      const nextAverage = averageRemain - (kl === KnowledgeLevel.AVERAGE ? current : 0);
      const nextProfound = profoundRemain - (kl === KnowledgeLevel.PROFOUND ? current : 0);
      if (nextBasic < 0 || nextAverage < 0 || nextProfound < 0) continue;

      const remainder = search(idx + 1, nextBasic, nextAverage, nextProfound);
      if (remainder) {
        const found = [kl, ...remainder];
        memo.set(key, found);
        return found;
      }
    }

    memo.set(key, null);
    return null;
  };

  const exact = search(0, targets[KnowledgeLevel.BASIC], targets[KnowledgeLevel.AVERAGE], targets[KnowledgeLevel.PROFOUND]);
  const result = items.map(item => ({ ...item }));

  if (exact) {
    sorted.forEach((entry, idx) => {
      const chosen = exact[idx];
      result[entry.index].knowledgeLevel = chosen;
      if (result[entry.index].hasInternalChoice) {
        result[entry.index].knowledgeLevelB = chosen;
      }
    });
    return result;
  }

  const running = {
    [KnowledgeLevel.BASIC]: 0,
    [KnowledgeLevel.AVERAGE]: 0,
    [KnowledgeLevel.PROFOUND]: 0,
  } as Record<KnowledgeLevel, number>;

  sorted.forEach(entry => {
    const mark = entry.item.totalMarks;
    const choice = getPreferredKLs(entry.item.marksPerQuestion)
      .slice()
      .sort((a, b) => (targets[b] - running[b]) - (targets[a] - running[a]))[0];
    running[choice] += mark;
    result[entry.index].knowledgeLevel = choice;
    if (result[entry.index].hasInternalChoice) {
      result[entry.index].knowledgeLevelB = choice;
    }
  });

  return result;
};

// ─── Validation Engine ───────────────────────────────────────────────────────

interface ValidationError {
  type: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  detail?: string;
  comboOptions?: string[];
}

interface ValidationResult {
  errors: ValidationError[];
  klSummary: Record<KnowledgeLevel, { marks: number; target: number }>;
  sectionSummary: { sectionId: string; marks: number; count: number; filled: number }[];
  orStatus: Record<string, { filled: number; required: number; label: string }>;
  grandTotal: number;
  grandTime: number;
  isValid: boolean;
  subUnitCoverage: { unitId: string; subUnitId: string; marks: number; pct: number }[];
  analytics: {
    unitTargets: { unitId: string; unitName: string; actual: number; ideal: number; deviation: number; pct: number; allowedCombinations: string[] }[];
    subUnitTargets: { unitId: string; unitName: string; subUnitId: string; subUnitName: string; actual: number; ideal: number; deviation: number; pct: number }[];
    sectionTargets: { sectionId: string; label: string; actualQuestions: number; expectedQuestions: number; actualMarks: number }[];
    datasetMeta: { unitCount: number; subUnitCount: number; questionCount: number };
  };
}

const formatMarks = (marks: number) => (Number.isInteger(marks) ? `${marks}` : `${marks}`);

const failedValidation = (totalMarks: number, code: string, message: string, detail: string, items: BlueprintItem[] = [], expectedTotalMarks = totalMarks): ValidationResult => {
  const klExact = computeExactKlTargets(expectedTotalMarks);
  const klMarks: Record<KnowledgeLevel, number> = {
    [KnowledgeLevel.BASIC]: 0,
    [KnowledgeLevel.AVERAGE]: 0,
    [KnowledgeLevel.PROFOUND]: 0,
  };
  items.forEach(item => { klMarks[item.knowledgeLevel] = (klMarks[item.knowledgeLevel] || 0) + item.totalMarks; });
  return {
    errors: [{ type: 'error', code, message, detail }],
    klSummary: Object.fromEntries(
      Object.values(KnowledgeLevel).map(level => [level, { marks: klMarks[level] || 0, target: klExact[level] || 0 }])
    ) as ValidationResult['klSummary'],
    sectionSummary: [],
    orStatus: {},
    grandTotal: totalMarks,
    grandTime: 0,
    isValid: false,
    subUnitCoverage: [],
    analytics: { unitTargets: [], subUnitTargets: [], sectionTargets: [], datasetMeta: { unitCount: 0, subUnitCount: 0, questionCount: items.length } },
  };
};

function getUnitQuestionCombinations(paperType: PaperType, targetMarks: number) {
  const sections = paperType.sections.filter(section => section.count > 0 && section.marks > 0);
  const targetUnits = Math.round(targetMarks * 2);
  const combos: number[][] = [];
  const counts = Array(sections.length).fill(0) as number[];

  const visit = (index: number, remaining: number) => {
    if (combos.length >= 64) return;
    if (index === sections.length) {
      if (remaining === 0) combos.push([...counts]);
      return;
    }
    const section = sections[index];
    const sectionMarks = Math.round(section.marks * 2);
    const maxCount = Math.min(section.count, Math.floor(remaining / sectionMarks));
    for (let count = 0; count <= maxCount; count += 1) {
      counts[index] = count;
      visit(index + 1, remaining - count * sectionMarks);
    }
    counts[index] = 0;
  };

  if (targetUnits >= 0 && targetUnits <= 200) visit(0, targetUnits);
  // Sort so compact & diverse combinations (e.g. 5+3, 6+2, 3+3+2, 5+2+1) appear first
  combos.sort((a, b) => {
    const qA = a.reduce((s, c) => s + c, 0);
    const qB = b.reduce((s, c) => s + c, 0);
    if (qA !== qB) return qA - qB;
    const maxA = Math.max(...a.map((c, idx) => (c > 0 ? sections[idx].marks : 0)));
    const maxB = Math.max(...b.map((c, idx) => (c > 0 ? sections[idx].marks : 0)));
    return maxB - maxA;
  });
  const topCombos = combos.slice(0, 20);
  const describe = (combo: number[]) =>
    combo
      .map((count, index) => (count ? `${count} × ${formatMarks(sections[index].marks)} = ${formatMarks(count * sections[index].marks)}` : ''))
      .filter(Boolean)
      .join('  +  ') + `  =  ${formatMarks(targetMarks)}M`;
  return {
    sections,
    combos: topCombos,
    describe,
    display: topCombos.slice(0, 10).map(describe).join(' அல்லது ') || 'இந்த இலக்கை அடையும் அனுமதிக்கப்பட்ட வினா combo இல்லை',
  };
}

export function validateBlueprint(blueprint: Blueprint, paperType: PaperType, curriculum: Curriculum, dbOverride?: ReturnType<typeof getDB>): ValidationResult {
  const db = dbOverride !== undefined ? dbOverride : getDB();
  if (!db) {
    return failedValidation(
      blueprint.items.reduce((sum, item) => sum + item.totalMarks, 0),
      'CONFIG_NOT_LOADED',
      'Exam configuration data is not loaded.',
      'காரணம்: தேர்வு configuration இன்னும் load ஆகவில்லை. பக்கத்தை refresh செய்து மீண்டும் முயற்சிக்கவும்.',
      blueprint.items,
      blueprint.totalMarks
    );
  }
  const rawErrors: ValidationError[] = [];
  const items = blueprint.items;
  const examTermLower = (blueprint.examTerm || '').toLowerCase();
  const isATTerm = examTermLower.includes('at') || examTermLower.includes('third') || examTermLower.includes('மூன்று');

  const pushError = (err: ValidationError) => {
    if (!rawErrors.some(e => e.code === err.code && e.message === err.message)) {
      rawErrors.push(err);
    }
  };

  const normClass = (v: unknown) => {
    if (v === 'SSLC') return 'SSLC';
    const n = Number(v);
    return Number.isFinite(n) ? String(n) : String(v ?? '').trim();
  };
  const matchingAdminConfigs = (db.examConfigs || []).filter(
    c =>
      normClass(c.classLevel) === normClass(blueprint.classLevel) &&
      String(c.subject).trim() === String(curriculum?.subject ?? blueprint.subject).trim() &&
      String(c.term).trim() === String(blueprint.examTerm).trim()
  );
  const adminConfig = matchingAdminConfigs[matchingAdminConfigs.length - 1];

  const configuredWeightages = getTermConfiguration(db, blueprint.examTerm, curriculum.subject, curriculum.classLevel, blueprint.weightages);
  if (configuredWeightages.length === 0) {
    pushError({
      type: 'error',
      code: 'WEIGHTAGE_CONFIG_MISSING',
      message: 'இந்த தேர்வுக்கான weightage configuration கிடைக்கவில்லை.',
      detail: `காரணம்: ${curriculum.classLevel} வகுப்பு, ${curriculum.subject}, ${blueprint.examTerm} பருவத்திற்கான weightage அமைக்கப்படவில்லை.`,
    });
  } else if (Math.abs(configuredWeightages.reduce((sum, weightage) => sum + weightage.w, 0) - 1) > 0.000001) {
    pushError({
      type: 'error',
      code: 'WEIGHTAGE_TOTAL_INVALID',
      message: 'Weightage சதவீதங்களின் மொத்தம் 100% ஆக இல்லை.',
      detail: `காரணம்: தற்போது ${Math.round(configuredWeightages.reduce((sum, weightage) => sum + weightage.w, 0) * 100)}% உள்ளது. Weightage Config-இல் மொத்தத்தை 100% ஆக சரிசெய்யவும்.`,
    });
  } else if (curriculum?.units && curriculum.units.length > 0) {
    const weightageRuleCheck = validateUnitWeightages({
      classLevel: blueprint.classLevel,
      subject: curriculum.subject,
      examTerm: blueprint.examTerm,
      units: curriculum.units,
      weightages: configuredWeightages.map(cw => ({ unitNumber: cw.u, percentage: cw.w * 100 })),
      adminWeightages: adminConfig?.weightages,
    });
    if (!weightageRuleCheck.ok) {
      pushError({
        type: 'error',
        code: 'WEIGHTAGE_RULE_INVALID',
        message: weightageRuleCheck.summary,
        detail: `காரணம்: ${weightageRuleCheck.reasons.join(' ')} Weightage Config-இல் சதவீதத்தை சரிசெய்யவும்.`,
      });
    }
  }

  const emptyKlSummary = (): ValidationResult['klSummary'] =>
    Object.fromEntries(
      Object.values(KnowledgeLevel).map(kl => [kl, { marks: 0, target: 0 }])
    ) as ValidationResult['klSummary'];

  if (!paperType?.sections) {
    return {
      errors: [{ type: 'error', code: 'PAPER_TYPE_MISSING', message: 'பேப்பர் டைப் கிடைக்கவில்லை.' }],
      klSummary: emptyKlSummary(), sectionSummary: [], orStatus: {}, grandTotal: 0, grandTime: 0, isValid: false, subUnitCoverage: [],
      analytics: { unitTargets: [], subUnitTargets: [], sectionTargets: [], datasetMeta: { unitCount: 0, subUnitCount: 0, questionCount: 0 } }
    };
  }
  if (!curriculum?.units) {
    return {
      errors: [{ type: 'error', code: 'CURRICULUM_MISSING', message: 'பாடத்திட்டம் கிடைக்கவில்லை.' }],
      klSummary: emptyKlSummary(), sectionSummary: [], orStatus: {}, grandTotal: 0, grandTime: 0, isValid: false, subUnitCoverage: [],
      analytics: { unitTargets: [], subUnitTargets: [], sectionTargets: [], datasetMeta: { unitCount: 0, subUnitCount: 0, questionCount: 0 } }
    };
  }

  const grandTotal = items.reduce((acc, i) => acc + i.totalMarks, 0);
  const grandTime = items.reduce((acc, i) => acc + (Number(i.time) || getDefaultQuestionTime(i.marksPerQuestion, i.questionCount)), 0);
  if (items.length === 0) {
    pushError({
      type: 'error',
      code: 'BLUEPRINT_EMPTY',
      message: 'Blueprint-இல் வினாக்கள் சேர்க்கப்படவில்லை.',
      detail: 'காரணம்: மதிப்பெண் பகிர்வைச் சரிபார்க்க வினாக்கள் தேவை. ஒவ்வொரு unit மற்றும் section-க்கும் வினாக்களைச் சேர்க்கவும்.',
    });
  }
  if (items.length > 0 && grandTotal !== blueprint.totalMarks) {
    pushError({
      type: 'error', code: 'TOTAL_MISMATCH',
      message: `மொத்த மதிப்பெண் ${grandTotal}M ≠ எதிர்பார்க்கப்பட்ட ${blueprint.totalMarks}M`,
      detail: 'Blueprint மதிப்பெண்ணை சரியாக பகிர்ந்தளிக்கவும்.',
    });
  }

  const isShortResponseFormat = (format?: unknown) => {
    const value = String(format || '').toUpperCase();
    return /\bSR1\b|\bMCI\b|\bSR2\b|\bMI\b/.test(value);
  };
  const shortResponseMarks = items.reduce((total, item) => {
    const hasShortResponse = isShortResponseFormat(item.itemFormat) || (item.hasInternalChoice && isShortResponseFormat(item.itemFormatB));
    return total + (hasShortResponse ? item.totalMarks : 0);
  }, 0);
  const rawSrTarget = blueprint.totalMarks * 0.1;
  const srIsExact = Math.abs(rawSrTarget - Math.round(rawSrTarget)) < 1e-6;
  const srMinTarget = srIsExact ? Math.round(rawSrTarget) : Math.floor(rawSrTarget);
  const srMaxTarget = srIsExact ? Math.round(rawSrTarget) : Math.ceil(rawSrTarget);
  const shortResponseTarget = Math.round(rawSrTarget);
  if (items.length > 0 && (shortResponseMarks < srMinTarget || shortResponseMarks > srMaxTarget)) {
    const delta = shortResponseMarks - shortResponseTarget;
    const deltaText = delta > 0 ? `${formatMarks(delta)}M அதிகம்` : `${formatMarks(Math.abs(delta))}M குறைவு`;
    pushError({
      type: 'error',
      code: 'SR_FORMAT_WEIGHTAGE_10',
      message: `SR1 + SR2 சேர்த்து 10% இருக்க வேண்டும்: இலக்கு ${formatMarks(shortResponseTarget)}M; தற்போது ${formatMarks(shortResponseMarks)}M (${deltaText}).`,
      detail: `காரணம்: SR1 (MCI), SR2 (MI) வினாக்களின் மொத்த மதிப்பெண், paper-இன் ${formatMarks(blueprint.totalMarks)}M-இல் 10% (${formatMarks(shortResponseTarget)}M) ஆக இருக்க வேண்டும். சரிசெய்ய: ${delta > 0 ? `கூடுதலாக உள்ள ${formatMarks(delta)}M 1M வினாக்களை CRS1 (VSA) ஆக மாற்றவும்.` : `மேலும் ${formatMarks(Math.abs(delta))}M 1M/2M வினாக்களை SR1/SR2 ஆக மாற்றவும்.`}`
    });
  }

  const klMarks: Record<KnowledgeLevel, number> = {
    [KnowledgeLevel.BASIC]: 0, [KnowledgeLevel.AVERAGE]: 0, [KnowledgeLevel.PROFOUND]: 0,
  };
  items.forEach(item => { klMarks[item.knowledgeLevel] += item.totalMarks; });

  let perfectKL = items.length > 0;
  const klSummary = emptyKlSummary();
  const KL_EXACT = computeExactKlTargets(blueprint.totalMarks);

  ([KnowledgeLevel.BASIC, KnowledgeLevel.AVERAGE, KnowledgeLevel.PROFOUND] as KnowledgeLevel[]).forEach(kl => {
    const target = KL_EXACT[kl];
    const marks = klMarks[kl] || 0;
    klSummary[kl] = { marks, target };

    if (items.length === 0) return;

    if (marks === 0) {
      perfectKL = false;
      pushError({
        type: 'error', code: `KL_MISSING_${kl.toUpperCase()}`,
        message: `${kl}: 0M — கட்டாயம் ${target}M (${Math.round(KL_TARGETS[kl] * 100)}%) இருக்க வேண்டும்`,
        detail: `${kl} நிலை வினாக்கள் இல்லை. இது கட்டாய தேவை.`
      });
    } else if (marks !== target) {
      perfectKL = false;
      const diff = marks - target;
      pushError({
        type: 'error', code: `KL_DEVIATION_${kl.toUpperCase()}`,
        message: `${kl}: ${marks}M — தேவை சரியாக ${target}M (${diff > 0 ? '+' : ''}${diff}M வேறுபாடு)`,
        detail: `Blueprint விதி: ${kl} = ${Math.round(KL_TARGETS[kl] * 100)}% = ${target}M சரியாக இருக்க வேண்டும்.`
      });
    }
  });

  if (perfectKL && items.length > 0) {
    pushError({
      type: 'info', code: 'EXCELLENCE_KL',
      message: "Bloom's Target மிகச்சரியாக உள்ளது",
      detail: 'அனைத்து Knowledge Level களும் இலக்கிற்கு ஏற்ப உள்ளன.'
    });
  }

  const sectionSummary: ValidationResult['sectionSummary'] = paperType.sections.map(s => {
    const sectionItems = items.filter(i => i.sectionId === s.id);
    const filled = sectionItems.reduce((acc, i) => acc + i.questionCount, 0);
    const mismatchedItems = sectionItems.filter(i => i.marksPerQuestion !== s.marks);
    if (mismatchedItems.length > 0) {
      pushError({
        type: 'error',
        code: `SECTION_MARK_MISMATCH_${s.id}`,
        message: `${s.marks}M பிரிவில் தவறான மதிப்பெண் வினாக்கள் (${mismatchedItems.map(m => `${m.marksPerQuestion}M`).join(', ')})`,
        detail: `${s.marks}M பிரிவில் ${s.marks} மதிப்பெண் வினாக்கள் மட்டுமே இருக்க வேண்டும்.`,
      });
    }
    if (items.length > 0 && filled !== s.count) {
      const filledMarks = sectionItems.reduce((acc, i) => acc + i.totalMarks, 0);
      const maxMarks = s.marks * s.count;
      pushError({
        type: 'error',
        code: filled > s.count ? `SECTION_CAPACITY_EXCEEDED_${s.id}` : `SECTION_COUNT_SHORTAGE_${s.id}`,
        message: `${s.marks}M பிரிவு: ${filled}/${s.count} வினாக்கள் (${filledMarks}/${maxMarks}M)`,
        detail: filled > s.count
          ? `${s.marks}M பிரிவிற்கான அதிகபட்ச மதிப்பெண் (${maxMarks}M) வரம்பை மீறியுள்ளது.`
          : `${s.marks}M பிரிவில் இன்னும் ${s.count - filled} வினா(க்கள்) சேர்க்கப்பட வேண்டும்.`,
      });
    }
    return { sectionId: s.id, marks: s.marks, count: s.count, filled };
  });
  const sectionTargets = paperType.sections.map(s => ({
    sectionId: s.id,
    label: `${s.marks}M`,
    actualQuestions: items.filter(i => i.sectionId === s.id).reduce((acc, i) => acc + i.questionCount, 0),
    expectedQuestions: s.count,
    actualMarks: items.filter(i => i.sectionId === s.id).reduce((acc, i) => acc + i.totalMarks, 0),
  }));

  const orStatus: ValidationResult['orStatus'] = {};
  paperType.sections.forEach(s => {
    if (s.optionCount > 0) {
      const orItems = items.filter(i => i.sectionId === s.id && i.hasInternalChoice);
      const orQCount = orItems.reduce((acc, i) => acc + i.questionCount, 0);
      orStatus[s.id] = { filled: orQCount, required: s.optionCount, label: `${s.marks}M` };
      orItems.filter(i => i.unitIdB && i.unitIdB !== i.unitId).forEach(item => pushError({
        type: 'error', code: `OR_CROSS_UNIT_${item.id}`,
        message: `${s.marks}M OR வினாவின் அ / ஆ இரண்டும் ஒரே யூனிட்டில் இருக்க வேண்டும்`,
        detail: 'ஆ வினாவை மட்டும் வேறு யூனிட்டுக்கு மாற்ற முடியாது; அ வினாவை மாற்றினால் இரண்டும் ஒரே நேரத்தில் மாறும்.',
      }));
      if (items.length > 0) {
        if (orQCount === 0) {
          pushError({
            type: 'warning', code: `OR_MISSING_${s.id}`,
            message: `${s.marks}M: ஆப்ஷன் வினா (OR) இல்லை`,
            detail: `${s.optionCount} வினாவிற்கு internal choice அமைக்கவும்.`
          });
        } else if (orQCount > s.optionCount) {
          pushError({
            type: 'error', code: `OR_EXCESS_${s.id}`,
            message: `${s.marks}M: OR ${orQCount} — அனுமதிக்கப்பட்டது ${s.optionCount} மட்டுமே`,
            detail: 'கூடுதல் OR வினாக்களை நீக்கவும்.'
          });
        } else {
          pushError({
            type: 'info', code: `OR_OK_${s.id}`,
            message: `${s.marks}M: OR சரியாக உள்ளது (${orQCount}/${s.optionCount})`,
            detail: 'Internal choice சரியாக அமைக்கப்பட்டுள்ளது.'
          });
        }
      }
    }
  });

  const choiceItems = items.filter(i => i.hasInternalChoice);

  if (choiceItems.length > 0 && items.length > 0) {
    let hasOrUnitOrKlError = false;
    choiceItems.forEach(item => {
      if (item.unitIdB && item.unitIdB !== item.unitId) {
        hasOrUnitOrKlError = true;
        pushError({
          type: 'error', code: `OPTION_UNIT_MISMATCH_${item.id}`,
          message: `${item.marksPerQuestion}M OR: ஆ வினா வேறு unit-இல் உள்ளது`,
          detail: 'ஆ வினாவை மட்டும் வேறு அலகிற்கு மாற்ற முடியாது. அ (Option A) வினாவை மாற்றினால் இரண்டும் ஒரே அலகிற்கு மாறும்.'
        });
      }
      if (item.knowledgeLevelB && item.knowledgeLevel !== item.knowledgeLevelB) {
        hasOrUnitOrKlError = true;
        pushError({
          type: 'error', code: `OPTION_KL_MISMATCH_${item.id}`,
          message: `${item.marksPerQuestion}M OR: A(${item.knowledgeLevel}) ≠ B(${item.knowledgeLevelB})`,
          detail: 'Option A மற்றும் B ஒரே அறிவு நிலையில் (B / A / P) இருக்க வேண்டும்.'
        });
      }
    });

    if (!hasOrUnitOrKlError) {
      pushError({
        type: 'info', code: 'EXCELLENCE_OR',
        message: 'OR வினாக்கள் ஒரே அலகிற்குள் சரியாக அமைக்கப்பட்டுள்ளன',
        detail: 'எந்த அலகில் OR தேர்வு செய்யப்படுகிறதோ அந்த அலகின் எந்த துணைப்பாடத்திலும் மாற்று வினாவை அமைக்கலாம்.'
      });
    }
  }

  const subUnitCoverage: ValidationResult['subUnitCoverage'] = [];
  const unitTargets: ValidationResult['analytics']['unitTargets'] = [];
  const subUnitTargets: ValidationResult['analytics']['subUnitTargets'] = [];
  let uncoveredSubUnits = 0;
  const totalSubUnitCount = curriculum.units.reduce((sum, unit) => sum + unit.subUnits.length, 0);

  const matchedUnitWeights = curriculum.units
    .map(u => {
      const cw = configuredWeightages.find(w => w.u === u.unitNumber);
      return cw ? { id: u.id, fraction: cw.w } : null;
    })
    .filter((x): x is { id: string; fraction: number } => x !== null);
  const roundedUnitTargetMap = new Map(
    computeRoundedUnitTargets(blueprint.totalMarks, matchedUnitWeights).map(rt => [rt.id, rt])
  );

  curriculum.units.forEach(unit => {
    const configuredWeightage = configuredWeightages.find(w => w.u === unit.unitNumber);
    const hasExplicitZeroWeightage = !configuredWeightage && (
      (Array.isArray(blueprint.weightages) &&
        blueprint.weightages.some(w => Number(w.unitNumber) === unit.unitNumber && Number(w.percentage) === 0)) ||
      (!blueprint.weightages?.length &&
        Boolean(adminConfig?.weightages?.some(w => Number(w.unitNumber) === unit.unitNumber && Number(w.percentage) === 0)))
    );
    const roundedInfo = roundedUnitTargetMap.get(unit.id);
    const idealUnitMarks = roundedInfo ? roundedInfo.roundedTarget : 0;
    const minUnitMarks = roundedInfo ? roundedInfo.minAllowed : 0;
    const maxUnitMarks = roundedInfo ? roundedInfo.maxAllowed : 0;
    if (!configuredWeightage && !hasExplicitZeroWeightage) {
      pushError({
        type: 'error',
        code: `UNIT_WEIGHTAGE_MISSING_${unit.id}`,
        message: `"${unit.name}" — weightage configuration இல்லை.`,
        detail: 'காரணம்: இந்த unit-க்கு exam term weightage அமைக்கப்படவில்லை. Weightage Config-இல் சதவீதத்தை சேர்க்கவும்.',
      });
    }
    const unitMarks = items
      .filter(i => i.unitId === unit.id)
      .reduce((acc, i) => acc + i.totalMarks, 0);
    const unitDeviation = unitMarks - idealUnitMarks;
    const isWithinRoundedTarget = unitMarks >= minUnitMarks && unitMarks <= maxUnitMarks;
    const activeTargetForCombos = isWithinRoundedTarget ? unitMarks : idealUnitMarks;
    const unitComboRules = getUnitQuestionCombinations(paperType, activeTargetForCombos);
    const actualSectionCounts = unitComboRules.sections.map(section =>
      items
        .filter(item => item.unitId === unit.id && item.sectionId === section.id)
        .reduce((count, item) => count + item.questionCount, 0)
    );
    const hasAllowedDistribution =
      actualSectionCounts.every((count, index) => count <= unitComboRules.sections[index].count) &&
      Math.abs(actualSectionCounts.reduce((marks, count, index) => marks + count * unitComboRules.sections[index].marks, 0) - activeTargetForCombos) < 1e-9;
    const actualDistribution = actualSectionCounts
      .map((count, index) => (count ? `${count} × ${formatMarks(unitComboRules.sections[index].marks)} = ${formatMarks(count * unitComboRules.sections[index].marks)}` : ''))
      .filter(Boolean)
      .join('  +  ');
    unitTargets.push({
      unitId: unit.id,
      unitName: unit.name,
      actual: unitMarks,
      ideal: idealUnitMarks,
      deviation: isWithinRoundedTarget ? 0 : unitMarks - idealUnitMarks,
      pct: (configuredWeightage?.w || 0) * 100,
      allowedCombinations: unitComboRules.combos.map(unitComboRules.describe),
    });

    if (items.length > 0 && (configuredWeightage || hasExplicitZeroWeightage) && !isWithinRoundedTarget) {
      const direction = unitDeviation > 0 ? 'அதிகமாக' : 'குறைவாக';
      const absDiff = Math.abs(unitDeviation);
      const fixSuggestion = unitDeviation > 0
        ? `சரிசெய்ய: இந்த அலகிலிருந்து ${formatMarks(absDiff)}M மதிப்புள்ள வினா(க்களை) குறைவான மதிப்பெண் கொண்ட அலகிற்கு நகர்த்தவும்.`
        : `சரிசெய்ய: அதிக மதிப்பெண் கொண்ட அலகிலிருந்து ${formatMarks(absDiff)}M மதிப்புள்ள வினா(க்களை) இந்த அலகிற்கு நகர்த்தவும்.`;
      const roundRangeHint = minUnitMarks !== maxUnitMarks
        ? ` (மார்க் ரவுண்ட் வரம்பு: ${formatMarks(minUnitMarks)}M – ${formatMarks(maxUnitMarks)}M)`
        : '';
      pushError({
        type: 'error',
        code: `UNIT_BALANCE_${unit.id}`,
        message: `"${unit.name}" — ${Math.round((configuredWeightage?.w || 0) * 100)}% இலக்கு ${formatMarks(idealUnitMarks)}M${roundRangeHint}; தற்போது ${formatMarks(unitMarks)}M (${formatMarks(absDiff)}M ${direction}).`,
        detail: `காரணம்: யூனிட்டின் மொத்த மதிப்பெண் நிர்ணயிக்கப்பட்ட weightage இலக்குடன் பொருந்தவில்லை. ${fixSuggestion}`,
        comboOptions: unitComboRules.combos.map(unitComboRules.describe),
      });
    } else if (items.length > 0 && !hasAllowedDistribution) {
      pushError({
        type: 'error',
        code: `UNIT_COMBO_${unit.id}`,
        message: `"${unit.name}" — ${formatMarks(activeTargetForCombos)}M இலக்குக்கான வினா பங்கீடு செல்லாது.`,
        detail: `தற்போதைய பங்கீடு: ${actualDistribution || 'வினாக்கள் தேர்வு செய்யப்படவில்லை'}. காரணம்: இந்த section எண்ணிக்கைகளுடன் இலக்கு மதிப்பெண் கிடைக்கவில்லை. கீழுள்ள அனுமதிக்கப்பட்ட combo-களில் ஒன்றைத் தேர்ந்தெடுக்கவும்.`,
        comboOptions: unitComboRules.combos.map(unitComboRules.describe),
      });
    }

    // Compare the unit against the best whole-mark partition that the same
    // questions can actually create. This prevents false "unbalanced" alerts
    // for unavoidable combinations such as 6+1+1 or 5+3 in a unit.
    const balanceUnitItems = items.filter(i => i.unitId === unit.id);
    const balance = analyzeSubUnitBalance(
      balanceUnitItems.map(item => {
        const bin = unit.subUnits.findIndex(su => su.id === item.subUnitId);
        return {
          marks: Number(item.totalMarks) || 0,
          bin: bin >= 0 ? bin : 0,
          id: item.id,
          label: item.qNo || `${item.totalMarks}M வினா`,
        };
      }),
      unit.subUnits.length,
      { randomize: false }
    );
    const suggestedDistributionText = unit.subUnits
      .map((su, index) => `${su.name} ${balance.bestLoads[index] || 0}M`)
      .join(' + ');

    unit.subUnits.forEach((su, suIndex) => {
      const suMarks = items
        .filter(i => (i.unitId === unit.id && i.subUnitId === su.id) || (i.hasInternalChoice && i.unitIdB === unit.id && i.subUnitIdB === su.id))
        .reduce((acc, i) => acc + i.totalMarks, 0);
      const pct = blueprint.totalMarks > 0 ? Math.round((suMarks / blueprint.totalMarks) * 100) : 0;
      subUnitCoverage.push({ unitId: unit.id, subUnitId: su.id, marks: suMarks, pct });
      const balanceMarks = balance.currentLoads[suIndex] || 0;
      const targetMarks = balance.bestLoads[suIndex] || 0;
      const subDeviation = Math.round((balanceMarks - targetMarks) * 10) / 10;
      subUnitTargets.push({
        unitId: unit.id,
        unitName: unit.name,
        subUnitId: su.id,
        subUnitName: su.name,
        actual: balanceMarks,
        ideal: targetMarks,
        deviation: subDeviation,
        pct,
      });
      if (suMarks === 0 && items.length > 0) {
        uncoveredSubUnits++;
        pushError({
          type: 'info', code: `SUBUNIT_EMPTY_${su.id}`,
          message: `"${su.name}" — வினாக்கள் ஒதுக்கப்படவில்லை (விருப்பம்)`,
          detail: 'ஒரே அலகின் எந்த துணை அலகிலும் வினாக்கள் இருக்கலாம். தேவைப்பட்டால் இந்த துணை அலகிலும் வினா சேர்க்கலாம்.'
        });
      } else if (items.length > 0 && balance.overfullBins.includes(suIndex)) {
        const relevantMoves = balance.moves.filter(move => move.fromBin === suIndex);
        const moveHint = (relevantMoves.length > 0 ? relevantMoves : balance.moves)
          .map(move => {
            const item = balanceUnitItems[move.tokenIndex];
            const label = item?.qNo || `${move.marks}M வினா`;
            const fromName = unit.subUnits[move.fromBin]?.name || '';
            const toName = unit.subUnits[move.toBin]?.name || '';
            return `${label}: "${fromName}" → "${toName}"`;
          })
          .join('; ');
        pushError({
          type: 'info',
          code: `SUBUNIT_BALANCE_${su.id}`,
          message: `"${su.name}" — ${balanceMarks}M; சாத்தியமான அதிகபட்சம் ${balance.bestMaxLoad}M (பரிந்துரை)`,
          detail: `காரணம்: இந்த அலகின் வினா மதிப்பெண்களை முழு எண்ணாகப் பிரிக்கும்போது ${suggestedDistributionText} என்பதே சிறந்த சமநிலை. தற்போது "${su.name}"-ல் ${balanceMarks}M உள்ளது.${moveHint ? ` செய்ய வேண்டியது: ${moveHint}.` : ''} முழு மதிப்பெண் வினாக்களைப் பிரிக்க முடியாததால் இது கட்டாயப் பிழையல்ல.`,
        });
      }
    });
  });

  if (uncoveredSubUnits === 0 && items.length > 0) {
    pushError({
      type: 'info', code: 'EXCELLENCE_COVERAGE',
      message: 'அனைத்து பாடப்பகுதிகளும் உள்ளடக்கப்பட்டுள்ளன',
      detail: 'எல்லா sub-units-லும் வினாக்கள் ஒதுக்கப்பட்டுள்ளன.'
    });
  }

  if (items.length > 0) {
    // Per-unit SUBUNIT_BALANCE advisories above already use the best achievable
    // whole-mark distribution, so a global min–max warning would be redundant
    // and would re-introduce false positives for unavoidable combinations.
  }

  if (items.length > 0) {
    choiceItems.forEach(item => {
      if (!item.itemFormatB) {
        pushError({
          type: 'info', code: `OR_FORMAT_B_MISSING_${item.id}`,
          message: `${item.marksPerQuestion}M OR: Option B format அமைக்கப்படவில்லை`,
          detail: 'Option B-க்கு Item Format தேர்வு செய்யவும்.'
        });
      }
    });
  }

  if (items.length > 0) {
    const klSum = Object.values(klMarks).reduce((a, b) => a + b, 0);
    if (klSum !== blueprint.totalMarks) {
      pushError({
        type: 'warning', code: 'KL_SUM_MISMATCH',
        message: `KL மொத்தம் ${klSum}M ≠ மொத்த மதிப்பெண் ${blueprint.totalMarks}M`,
        detail: 'Knowledge Level மதிப்பெண்கள் மொத்தம் சரியாக இல்லை. Auto-fill பயன்படுத்தவும்.'
      });
    }
  }

  if (items.length > 4) {
    const allowedCPs = getAllowedCPs(blueprint.subject);
    const cpCounts = new Map<string, number>();
    items.forEach(i => cpCounts.set(i.cognitiveProcess, (cpCounts.get(i.cognitiveProcess) || 0) + 1));
    const dominantCP = [...cpCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    const dominantPct = Math.round((dominantCP[1] / items.length) * 100);
    if (dominantPct > 50) {
      pushError({
        type: 'info', code: 'CP_IMBALANCE',
        message: `"${dominantCP[0]}" — ${dominantPct}% வினாக்கள் (அதிகம்)`,
        detail: `${allowedCPs.length} வகை Cognitive Process-களை சீராக பயன்படுத்துவது சிறந்தது.`
      });
    } else if (cpCounts.size >= Math.min(4, allowedCPs.length)) {
      pushError({
        type: 'info', code: 'EXCELLENCE_CP',
        message: `Cognitive Process: ${cpCounts.size} வகைகள் பயன்படுத்தப்பட்டுள்ளன`,
        detail: 'சிறந்த Cognitive diversity கடைப்பிடிக்கப்படுகிறது.'
      });
    }
  }

  if (items.length > 0) {
    const profoundPct = blueprint.totalMarks > 0
      ? Math.round((klMarks[KnowledgeLevel.PROFOUND] / blueprint.totalMarks) * 100) : 0;
    if (profoundPct < 15) {
      pushError({
        type: 'info', code: 'LOW_PROFOUND',
        message: `Profound மட்டம்: ${profoundPct}% — கீழ் வரம்பில் உள்ளது`,
        detail: 'உயர்நிலை சிந்தனை வினாக்கள் (Profound) குறைந்தது 15% இருக்க பரிந்துரைக்கப்படுகிறது.'
      });
    }
  }

  if (items.length > 0) {
    paperType.sections.forEach(s => {
      const sMarks = items.filter(i => i.sectionId === s.id).reduce((acc, i) => acc + i.totalMarks, 0);
      const sPct = blueprint.totalMarks > 0 ? Math.round((sMarks / blueprint.totalMarks) * 100) : 0;
      if (sPct > 50) {
        pushError({
          type: 'warning', code: `SECTION_OVERWEIGHT_${s.id}`,
          message: `${s.marks}M பிரிவு — ${sPct}% மதிப்பெண்கள் (அதிகம்)`,
          detail: 'ஒரே பிரிவில் 50%-க்கு அதிகமான மதிப்பெண்கள் குவிவதை தவிர்க்கவும்.'
        });
      }
    });
  }

  if (items.length > 0) {
    const finalErrors = rawErrors.filter(e => e.type === 'error').length;
    const finalWarnings = rawErrors.filter(e => e.type === 'warning').length;
    const score = Math.max(0, 100 - finalErrors * 20 - finalWarnings * 5);
    if (score === 100) {
      pushError({
        type: 'info', code: 'BLUEPRINT_PERFECT',
        message: '🏆 Blueprint 100% சரியாக உள்ளது!',
        detail: 'அனைத்து விதிகளும் பூர்த்தி செய்யப்பட்டுள்ளன. உறுதிப்படுத்தலாம்.'
      });
    } else if (score >= 80) {
      pushError({
        type: 'info', code: 'BLUEPRINT_GOOD',
        message: `Blueprint தரம்: ${score}/100`,
        detail: 'சிறிய திருத்தங்களுடன் Blueprint தயாராகும்.'
      });
    }
  }

  return {
    errors: rawErrors,
    klSummary,
    sectionSummary,
    orStatus,
    grandTotal,
    grandTime,
    isValid: rawErrors.filter(e => e.type === 'error').length === 0,
    subUnitCoverage,
    analytics: {
      unitTargets,
      subUnitTargets,
      sectionTargets,
      datasetMeta: {
        unitCount: curriculum.units.length,
        subUnitCount: totalSubUnitCount,
        questionCount: items.reduce((sum, item) => sum + item.questionCount, 0),
      },
    },
  };
}

// ─── Auto-fill Engine ────────────────────────────────────────────────────────

export function autoFillBlueprint(
  items: BlueprintItem[],
  paperType: PaperType,
  curriculum: Curriculum,
  totalMarks: number,
  subject?: string,
  examTerm?: string,
  customWeightages?: Blueprint['weightages']
): BlueprintItem[] {
  if (!items.length || !paperType || !curriculum) return items;

  let result = items.map(item => ({ ...item }));
  result = assignKnowledgeLevelsExactly(result, totalMarks);

  result.forEach(item => {
    item.hasInternalChoice = false;
    item.unitIdB = undefined;
    item.subUnitIdB = undefined;
    item.knowledgeLevelB = undefined;
    item.cognitiveProcessB = undefined;
    item.itemFormatB = undefined;
  });

  const examTermLower = (examTerm || '').toLowerCase();
  const isATTerm = examTermLower.includes('at') || examTermLower.includes('third') || examTermLower.includes('மூன்று');
  const usedSubUnits = new Set<string>();
  const usedUnits = new Set<string>();
  const db = getDB();
  const orWeightages = db && examTerm
    ? getTermConfiguration(db, examTerm as any, curriculum.subject, curriculum.classLevel, customWeightages)
    : [];
  const weightByUnit = new Map(curriculum.units.map(unit => [
    unit.id,
    orWeightages.find(weight => weight.u === unit.unitNumber)?.w ?? 1,
  ]));

  paperType.sections.forEach(section => {
    if (section.optionCount <= 0) return;

    const sectionItems = result
      .filter(i => i.sectionId === section.id)
      .sort((a, b) => (weightByUnit.get(a.unitId) ?? 1) - (weightByUnit.get(b.unitId) ?? 1));
    let assigned = 0;

    for (const item of sectionItems) {
      if (assigned >= section.optionCount) break;
      const unitAlreadyUsed = isATTerm && usedUnits.has(item.unitId);
      if (!usedSubUnits.has(item.subUnitId) && !unitAlreadyUsed) {
        const optionSubUnits = curriculum.units.find(u => u.id === item.unitId)?.subUnits.filter(su => su.id !== item.subUnitId) || [];
        const fallbackSubUnit = optionSubUnits[0]?.id || item.subUnitId;
        item.hasInternalChoice = true;
        item.unitIdB = item.unitId;
        item.subUnitIdB = fallbackSubUnit;
        item.knowledgeLevelB = item.knowledgeLevel;
        item.cognitiveProcessB = getSafeCP(item.cognitiveProcess);
        item.itemFormatB = item.itemFormat;
        usedSubUnits.add(item.subUnitId);
        usedUnits.add(item.unitId);
        assigned++;
      }
    }

    if (assigned < section.optionCount) {
      for (const item of sectionItems) {
        if (assigned >= section.optionCount) break;
        if (!item.hasInternalChoice) {
          const optionSubUnits = curriculum.units.find(u => u.id === item.unitId)?.subUnits.filter(su => su.id !== item.subUnitId) || [];
          item.hasInternalChoice = true;
          item.unitIdB = item.unitId;
          item.subUnitIdB = optionSubUnits[0]?.id || item.subUnitId;
          item.knowledgeLevelB = item.knowledgeLevel;
          item.cognitiveProcessB = getSafeCP(item.cognitiveProcess);
          item.itemFormatB = item.itemFormat;
          assigned++;
        }
      }
    }
  });

  return result.map(item => ({ ...item, ...sanitizeBlueprintItem(item) }));
}

// ─── Validation Panel ────────────────────────────────────────────────────────

interface ValidationPanelProps {
  result: ValidationResult;
  paperType: PaperType;
  onAutoFill?: () => void;
  onHighlightSubUnit?: (subUnitId: string) => void;
  onOpenGuide?: () => void;
}

const getStrategyForCode = (code?: string) => {
  if (!code) return undefined;
  const matchedKey = Object.keys(MATRIX_STRATEGY_DATASET).find(key => code.startsWith(key));
  return matchedKey ? MATRIX_STRATEGY_DATASET[matchedKey] : undefined;
};

const ValidationPanel: React.FC<ValidationPanelProps> = ({ result, onAutoFill, onHighlightSubUnit, onOpenGuide }) => {
  const [checked, setChecked] = useState(true);

  const orIssues = result.errors.filter(e => isOrDistributionError(e) && e.type !== 'info');
  const errors = result.errors.filter(e => e.type === 'error' && !isOrDistributionError(e));
  const warnings = result.errors.filter(e => e.type === 'warning' && !isOrDistributionError(e));
  const infos = result.errors.filter(e => e.type === 'info');
  const errorCount = result.errors.filter(e => e.type === 'error').length;

  const handleWarningClick = (warning: ValidationError) => {
    if (warning.code?.startsWith('SUBUNIT_EMPTY_')) {
      onHighlightSubUnit?.(warning.code.replace('SUBUNIT_EMPTY_', ''));
    } else if (warning.code?.startsWith('SUBUNIT_OVERCONCENTRATED_')) {
      onHighlightSubUnit?.(warning.code.replace('SUBUNIT_OVERCONCENTRATED_', ''));
    }
  };

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden text-sm bg-white h-full flex flex-col">
      <div className="bg-gray-50 border-b border-gray-200 px-3 py-2 flex items-center justify-between">
        <span className="text-xs font-bold text-gray-700 uppercase tracking-wide">Validation</span>
        {checked && (
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${result.isValid ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
            {result.isValid ? '✓ சரியாக உள்ளது' : `${errorCount} பிழை`}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {([KnowledgeLevel.BASIC, KnowledgeLevel.AVERAGE, KnowledgeLevel.PROFOUND] as KnowledgeLevel[]).map(kl => {
          const { marks, target } = result.klSummary[kl] || { marks: 0, target: 0 };
          const pct = Math.min(100, (marks / Math.max(target, 1)) * 100);
          const c = KL_COLORS[kl];
          const ok = marks === target;
          return (
            <div key={kl}>
              <div className="flex justify-between items-center mb-1">
                <span className={`text-xs font-semibold ${c.text}`}>{kl}</span>
                <span className={`text-xs font-bold ${ok ? 'text-green-600' : 'text-red-500'}`}>
                  {marks}/{target}M
                </span>
              </div>
              <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${ok ? 'bg-green-500' : marks > target ? 'bg-red-400' : 'bg-amber-400'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="text-[10px] text-gray-400 mt-0.5">
                {Math.round(KL_TARGETS[kl] * 100)}% இலக்கு
              </div>
            </div>
          );
        })}

        <hr className="border-gray-100" />

        {result.sectionSummary.length > 0 && (
          <div>
            <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">பிரிவு & மதிப்பெண் நிலை</div>
            <div className="grid grid-cols-2 gap-1.5">
              {result.sectionSummary.map(sec => {
                const secOk = sec.filled === sec.count;
                const secOver = sec.filled > sec.count;
                return (
                  <div
                    key={sec.sectionId}
                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center justify-between ${
                      secOk
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : secOver
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    <span>{sec.marks}M</span>
                    <span>{sec.filled}/{sec.count}Q ({sec.filled * sec.marks}M)</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {Object.keys(result.orStatus).length > 0 && (
          <div>
            <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">OR நிலை</div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.entries(result.orStatus) as [string, { filled: number; required: number; label: string }][]).map(([sId, info]) => (
                <span
                  key={sId}
                  className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${
                    info.filled === info.required
                      ? 'bg-green-50 text-green-700 border-green-300'
                      : info.filled > info.required
                        ? 'bg-red-50 text-red-700 border-red-300'
                        : 'bg-orange-50 text-orange-700 border-orange-300'
                  }`}
                >
                  {info.label}: {info.filled}/{info.required}
                </span>
              ))}
            </div>
          </div>
        )}

        {!checked && (
          <button
            onClick={() => setChecked(true)}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            <ClipboardCheck size={14} /> Blueprint சரிபார்க்கவும்
          </button>
        )}

        {checked && (
          <div className="space-y-2">
            <button
              onClick={() => setChecked(false)}
              className="w-full py-1.5 border border-gray-200 text-gray-500 text-[10px] font-semibold rounded-lg hover:bg-gray-50 transition-colors"
            >
              மீண்டும் சரிபார்க்கவும்
            </button>

            {errors.length === 0 && orIssues.length === 0 && warnings.length === 0 ? (
              <div className="flex items-center gap-2 text-green-700 bg-green-50 border border-green-200 p-2.5 rounded-lg">
                <CheckCircle size={14} className="shrink-0" />
                <span className="text-xs font-semibold">அனைத்தும் சரியாக உள்ளது!</span>
              </div>
            ) : (
              <>
                {errors.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-black text-red-600 uppercase tracking-wider flex items-center gap-1">
                      <X size={10} /> பிழைகள் ({errors.length})
                    </div>
                    {errors.map((e, i) => {
                      const strategy = getStrategyForCode(e.code);
                      return (
                        <div key={i} className="flex items-start gap-2 p-2 rounded-lg bg-red-50 border border-red-200">
                          <X size={12} className="mt-0.5 shrink-0 text-red-500" />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-red-700">{e.message}</div>
                            {e.detail && <div className="text-[10px] text-red-600 mt-0.5 leading-snug">{e.detail}</div>}
                            {e.comboOptions && e.comboOptions.length > 0 && (
                              <div className="text-[10px] text-slate-700 bg-white/85 rounded px-1.5 py-1 mt-1 border border-red-100">
                                <span className="font-bold">அனுமதிக்கப்பட்ட Combo:</span> {e.comboOptions.slice(0, 4).join(' | ')}
                              </div>
                            )}
                            {strategy && (
                              <div className="text-[10px] text-indigo-700 bg-white/80 rounded px-1.5 py-0.5 mt-1 border border-red-100 leading-snug">
                                💡 சரிசெய்ய: {strategy.howToFix}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {orIssues.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-black text-purple-700 uppercase tracking-wider flex items-center gap-1">
                      <AlertTriangle size={10} /> OR / பாடப்பகுதி பரவல் ({orIssues.length})
                    </div>
                    {orIssues.map((e, i) => {
                      const strategy = getStrategyForCode(e.code);
                      return (
                        <div key={i} className={`flex items-start gap-2 p-2 rounded-lg border ${e.type === 'error' ? 'bg-red-50 border-red-200' : 'bg-purple-50 border-purple-200'}`}>
                          <AlertTriangle size={12} className={`mt-0.5 shrink-0 ${e.type === 'error' ? 'text-red-500' : 'text-purple-500'}`} />
                          <div className="min-w-0">
                            <div className={`text-xs font-bold ${e.type === 'error' ? 'text-red-700' : 'text-purple-700'}`}>{e.message}</div>
                            {e.detail && <div className="text-[10px] text-slate-600 mt-0.5 leading-snug">{e.detail}</div>}
                            {strategy && (
                              <div className="text-[10px] text-indigo-700 bg-white/80 rounded px-1.5 py-0.5 mt-1 border border-purple-100 leading-snug">
                                💡 சரிசெய்ய: {strategy.howToFix}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {warnings.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-black text-orange-600 uppercase tracking-wider flex items-center gap-1">
                      <AlertTriangle size={10} /> கவனிக்கவும் ({warnings.length})
                    </div>
                    {warnings.map((e, i) => {
                      const isClickable = e.code?.startsWith('SUBUNIT_EMPTY_');
                      const strategy = getStrategyForCode(e.code);
                      return (
                        <div
                          key={i}
                          onClick={isClickable ? () => handleWarningClick(e) : undefined}
                          title={isClickable ? 'Click to highlight this sub-unit row' : undefined}
                          className={`flex items-start gap-2 p-2 rounded-lg bg-orange-50 border border-orange-200 ${isClickable ? 'cursor-pointer hover:bg-orange-100' : ''}`}
                        >
                          <AlertTriangle size={12} className="mt-0.5 shrink-0 text-orange-500" />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-orange-700">{e.message}</div>
                            {e.detail && <div className="text-[10px] text-orange-600 mt-0.5 leading-snug">{e.detail}</div>}
                            {strategy && (
                              <div className="text-[10px] text-indigo-700 bg-white/80 rounded px-1.5 py-0.5 mt-1 border border-orange-100 leading-snug">
                                💡 சரிசெய்ய: {strategy.howToFix}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {infos.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-black text-green-600 uppercase tracking-wider flex items-center gap-1">
                      <CheckCircle size={10} /> நன்மைகள் ({infos.length})
                    </div>
                    {infos.map((e, i) => (
                      <div key={i} className="flex items-start gap-2 p-2 rounded-lg bg-green-50 border border-green-200">
                        <CheckCircle size={12} className="mt-0.5 shrink-0 text-green-500" />
                        <div>
                          <div className="text-xs font-bold text-green-700">{e.message}</div>
                          {e.detail && <div className="text-[10px] text-green-600 mt-0.5">{e.detail}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {(errors.length > 0 || orIssues.length > 0 || warnings.length > 0) && (
              <button
                onClick={() => onAutoFill?.()}
                disabled={!onAutoFill}
                className="w-full py-2 border-2 border-amber-400 bg-amber-50 text-amber-800 text-xs font-bold rounded-lg hover:bg-amber-100 transition-colors flex items-center justify-center gap-2"
              >
                <RefreshCw size={12} /> Auto-fix Blueprint
              </button>
            )}

            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="w-full py-1.5 border border-indigo-200 bg-indigo-50/70 text-indigo-700 text-[11px] font-bold rounded-lg hover:bg-indigo-100 transition-colors cursor-pointer"
              >
                💡 வழிகாட்டி &amp; மேம்படுத்தல் உத்திகள்
              </button>
            )}
          </div>
        )}

        <hr className="border-gray-100" />
        <div>
          <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">விதிகள்</div>
          <table className="w-full text-[10px]">
            <tbody>
              {([KnowledgeLevel.BASIC, KnowledgeLevel.AVERAGE, KnowledgeLevel.PROFOUND] as KnowledgeLevel[]).map(kl => {
                const t = result.klSummary[kl]?.target || 0;
                return (
                  <tr key={kl} className="border-b border-gray-50">
                    <td className="py-0.5 text-gray-600 font-medium">{kl}</td>
                    <td className="py-0.5 text-gray-400">{t}M ({Math.round(KL_TARGETS[kl] * 100)}%)</td>
                  </tr>
                );
              })}
              <tr>
                <td className="py-0.5 text-gray-600 font-medium">OR</td>
                <td className="py-0.5 text-gray-400">Section optionCount-க்கு ஏற்ப</td>
              </tr>
              <tr>
                <td className="py-0.5 text-gray-600 font-medium">OR விதி</td>
                <td className="py-0.5 text-gray-400">ஒரே அலகில் எந்த துணைப்பாடத்திலும்</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ─── Analytics Panel ─────────────────────────────────────────────────────────

interface AnalyticsPanelProps {
  result: ValidationResult;
}

const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({ result }) => {
  const [open, setOpen] = useState(false);
  const topUnitDrift = [...result.analytics.unitTargets]
    .sort((a, b) => Math.abs(b.deviation) - Math.abs(a.deviation))
    .slice(0, 4);
  const topSubUnitDrift = [...result.analytics.subUnitTargets]
    .sort((a, b) => Math.abs(b.deviation) - Math.abs(a.deviation));

  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-2.5 bg-slate-50 text-slate-800 font-bold text-xs sm:text-sm"
      >
        <span className="flex items-center gap-2"><Sparkles size={14} /> Blueprint Analysis Dataset</span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <div className="p-3 space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <div className="text-[10px] uppercase text-slate-500 font-bold">Units</div>
              <div className="text-lg font-black text-slate-800">{result.analytics.datasetMeta.unitCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <div className="text-[10px] uppercase text-slate-500 font-bold">Sub-units</div>
              <div className="text-lg font-black text-slate-800">{result.analytics.datasetMeta.subUnitCount}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <div className="text-[10px] uppercase text-slate-500 font-bold">Questions</div>
              <div className="text-lg font-black text-slate-800">{result.analytics.datasetMeta.questionCount}</div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">Weightage Validation</div>
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="text-left text-slate-500">
                  <th>Unit</th><th>Weightage</th><th>Target</th><th>Actual</th><th className="text-center">Combos</th><th>Deviation</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {result.analytics.unitTargets.map(unit => (
                  <tr key={unit.unitId} className="border-t border-slate-100">
                    <td className="py-1 font-semibold">{unit.unitName}</td>
                    <td>{unit.pct}%</td>
                    <td>{unit.ideal}M</td>
                    <td>{unit.actual}M</td>
                    <td className="text-center">
                      <button
                        type="button"
                        title="மதிப்பெண் combo-களை காண்க"
                        aria-label={unit.unitName + ' மதிப்பெண் combo-களை காண்க'}
                        onClick={() => void showUnitComboInfo(unit.unitName, unit.ideal, unit.allowedCombinations)}
                        className="inline-flex items-center justify-center rounded-full p-1.5 text-indigo-600 hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                      >
                        <Info size={15} />
                      </button>
                    </td>
                    <td className={unit.deviation === 0 ? 'text-green-600' : 'text-red-600'}>
                      {unit.deviation > 0 ? '+' : ''}{unit.deviation}M
                    </td>
                    <td className={'font-black ' + (unit.deviation === 0 ? 'text-green-600' : 'text-red-600')}>
                      {unit.deviation === 0 ? 'PASS' : 'ERROR'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-1.5 mt-2">
              {topUnitDrift.map(unit => (
                <div key={unit.unitId} className="rounded-lg border border-slate-100 px-2 py-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-slate-700">{unit.unitName}</span>
                    <span className={`font-black ${Math.abs(unit.deviation) <= 1 ? 'text-green-600' : unit.deviation > 0 ? 'text-amber-600' : 'text-blue-600'}`}>
                      {unit.actual}M / ideal {unit.ideal}M
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">Sub-unit Drift</div>
            <div className="space-y-1.5">
              {topSubUnitDrift.map(sub => (
                <div key={sub.subUnitId} className="rounded-lg border border-slate-100 px-2 py-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="font-semibold text-slate-700 leading-tight">
                      {sub.subUnitName}
                      <span className="text-[10px] text-slate-500 font-medium"> ({sub.unitName})</span>
                    </div>
                    <span className={`text-[10px] font-bold ${sub.deviation === 0 ? 'text-green-600' : sub.deviation > 0 ? 'text-amber-600' : 'text-blue-600'}`}>
                      {sub.deviation > 0 ? '+' : ''}{sub.deviation}M
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {sub.actual}M / ideal {sub.ideal}M
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Item Card ────────────────────────────────────────────────────────────────

interface ItemCardProps {
  item: BlueprintItem;
  blueprintSubject: Blueprint['subject'];
  curriculum: Curriculum;
  readOnly: boolean;
  isEditing: boolean;
  isActive: boolean;
  isDragging: boolean;
  renderAsOptionB?: boolean;
  onEdit: () => void;
  onClose: () => void;
  onToggleActive: () => void;
  onUpdate: (id: string, field: keyof BlueprintItem | Partial<BlueprintItem>, value?: unknown) => void;
  onMoveItem?: (itemId: string, unitId: string, sectionId: string, subUnitId: string) => void;
  onRemove?: (id: string) => void;
  onDragStart: (e: React.DragEvent, item: BlueprintItem, isOptionB?: boolean) => void;
  onDragEnd: () => void;
  discourses: Discourse[];
  onTouchPointerDown: (e: React.PointerEvent, item: BlueprintItem, isOptionB?: boolean, immediate?: boolean) => void;
  onTouchPointerUp: (e: React.PointerEvent, item: BlueprintItem, isOptionB?: boolean, onDoubleTap?: () => void) => void;
  mobileGestures?: boolean;
  qNumber?: string;
  internalChoiceDisabled?: boolean;
}

const ItemCard: React.FC<ItemCardProps> = ({
  item,
  blueprintSubject,
  curriculum,
  readOnly,
  isEditing,
  isActive,
  isDragging,
  renderAsOptionB = false,
  onEdit,
  onClose,
  onToggleActive,
  onUpdate,
  onMoveItem,
  onRemove,
  onDragStart,
  onDragEnd,
  qNumber,
  discourses,
  onTouchPointerDown,
  onTouchPointerUp,
  internalChoiceDisabled = false,
}) => {
  const activeLevel = renderAsOptionB ? (item.knowledgeLevelB || item.knowledgeLevel) : item.knowledgeLevel;
  const activeCP = renderAsOptionB ? (item.cognitiveProcessB || item.cognitiveProcess) : item.cognitiveProcess;
  const activeFormat = renderAsOptionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
  const itemTime = Number(item.time) || getDefaultQuestionTime(item.marksPerQuestion, item.questionCount);
  const markColor = MARK_COLORS[item.marksPerQuestion] || 'bg-gray-100 border-gray-400 text-gray-900 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100';
  const cardRef = React.useRef<HTMLDivElement>(null);

  const allowedCPs = isLanguageSubject(curriculum.subject) ? getAllowedCPs() : Object.values(CognitiveProcess);
  const currentUnit = curriculum.units.find(u => u.id === item.unitId) || curriculum.units[0];
  const optionSubUnits = currentUnit?.subUnits || [];
  const currentSubUnit = optionSubUnits.find(su => su.id === item.subUnitId) || optionSubUnits[0];
  const optionBUnit = curriculum.units.find(u => u.id === (item.unitIdB || item.unitId)) || currentUnit;
  const optionBSubUnits = optionBUnit?.subUnits || [];
  const optionBSubUnit = optionBSubUnits.find(su => su.id === (item.subUnitIdB || item.subUnitId)) || optionBSubUnits[0];

  const getSubUnitLOOptions = (subUnit?: any, unit?: any, savedValue?: string, targetMarks?: number): string[] => {
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (val?: string) => {
      const trimmed = String(val || '').trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        list.push(trimmed);
      }
    };
    if (savedValue) push(savedValue);
    if (Array.isArray(unit?.markBasedLos) && targetMarks) {
      unit.markBasedLos
        .filter((lo: any) => Number(lo.marks) === Number(targetMarks))
        .forEach((lo: any) => push(lo.text));
    }
    subUnit?.learningOutcomeList?.forEach((lo: string) => push(lo));
    subUnit?.lessons?.forEach((lesson: any) => {
      lesson?.learningOutcomeList?.forEach((lo: string) => push(lo));
      String(lesson?.learningOutcomes || '').split(/\r?\n/).forEach(push);
    });
    String(subUnit?.learningOutcomes || '').split(/\r?\n/).forEach(push);
    if (Array.isArray(unit?.markBasedLos)) {
      unit.markBasedLos.forEach((lo: any) => push(lo.text));
    }
    if (list.length === 0 || (list.length === 1 && savedValue?.trim() === list[0])) {
      String(unit?.learningOutcomes || '').split(/\r?\n/).forEach(push);
    }
    return list;
  };

  const loOptionsA = useMemo(
    () => getSubUnitLOOptions(currentSubUnit, currentUnit, item.learningOutcome, item.marksPerQuestion),
    [currentSubUnit, currentUnit, item.learningOutcome, item.marksPerQuestion]
  );

  const loOptionsB = useMemo(
    () => getSubUnitLOOptions(optionBSubUnit, optionBUnit, item.learningOutcomeB, item.marksPerQuestionB ?? item.marksPerQuestion),
    [optionBSubUnit, optionBUnit, item.learningOutcomeB, item.marksPerQuestionB, item.marksPerQuestion]
  );

  // Lock background page scrolling while Edit Modal is open
  useEffect(() => {
    if (!isEditing) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isEditing]);

  const matchingDiscourses = useMemo(() => {
    // The selected blueprint is the source of truth. Curriculum can be a stale
    // or shared object when switching between Tamil AT and Tamil BT blueprints.
    return getDiscoursesForBlueprintItem(discourses, blueprintSubject, item.marksPerQuestion, item.itemFormat);
  }, [discourses, blueprintSubject, item.marksPerQuestion, item.itemFormat]);

  const matchingDiscoursesB = useMemo(() => {
    const marksB = item.marksPerQuestionB ?? item.marksPerQuestion;
    const fmtB = item.itemFormatB || item.itemFormat;
    return getDiscoursesForBlueprintItem(discourses, blueprintSubject, marksB, fmtB);
  }, [discourses, blueprintSubject, item.marksPerQuestion, item.marksPerQuestionB, item.itemFormat, item.itemFormatB]);

  const isSameSubUnit = !item.subUnitIdB || item.subUnitId === item.subUnitIdB;
  const showInlineOr = item.hasInternalChoice && !renderAsOptionB && isSameSubUnit;

  const handleUnitChangeInModal = (newUnitId: string) => {
    const targetUnit = curriculum.units.find(u => u.id === newUnitId);
    const firstSubUnit = targetUnit?.subUnits?.[0];
    const firstSubUnitId = firstSubUnit?.id || '';
    if (!firstSubUnitId) return;
    const firstLO = getSubUnitLOOptions(firstSubUnit, targetUnit)[0] || '';

    if (onMoveItem) {
      onMoveItem(item.id, newUnitId, item.sectionId, firstSubUnitId);
      onUpdate(item.id, { learningOutcome: firstLO });
    } else if (item.hasInternalChoice) {
      const altSubUnit = targetUnit?.subUnits?.[1];
      const altSubUnitId = altSubUnit?.id || firstSubUnitId;
      const altLO = getSubUnitLOOptions(altSubUnit || firstSubUnit, targetUnit)[0] || '';
      onUpdate(item.id, {
        unitId: newUnitId,
        subUnitId: firstSubUnitId,
        unitIdB: newUnitId,
        subUnitIdB: altSubUnitId,
        learningOutcome: firstLO,
        learningOutcomeB: altLO,
      });
    } else {
      onUpdate(item.id, { unitId: newUnitId, subUnitId: firstSubUnitId, learningOutcome: firstLO });
    }
  };

  const handleSubUnitChangeInModal = (newSubUnitId: string) => {
    const targetSubUnit = optionSubUnits.find(su => su.id === newSubUnitId);
    const nextLO = getSubUnitLOOptions(targetSubUnit, currentUnit)[0] || '';
    if (onMoveItem) {
      onMoveItem(item.id, item.unitId, item.sectionId, newSubUnitId);
      onUpdate(item.id, { learningOutcome: nextLO });
    } else {
      onUpdate(item.id, { subUnitId: newSubUnitId, learningOutcome: nextLO });
    }
  };

  const handleFormatChange = (field: 'itemFormat' | 'itemFormatB', val: ItemFormat) => {
    const marks = item.marksPerQuestion;
    const normalizedVal = (val as string).toUpperCase();

    const isSR1 = /\bSR1\b|\bMCI\b/.test(normalizedVal);
    const isSR2 = /\bSR2\b|\bMI\b/.test(normalizedVal);
    const isCRS1 = /\bCRS1\b|\bVSA\b/.test(normalizedVal);
    const isCRS2 = /\bCRS2\b|\bSA\b/.test(normalizedVal);

    if (marks === 1 || marks === 2) {
      if (!isSR1 && !isSR2 && !isCRS1) {
        Swal.fire({
          title: 'பொருந்தாது!',
          text: `${marks} மதிப்பெண் பிரிவுக்கு MCI (SR1), MI (SR2), VSA (CRS1) மட்டுமே பொருந்தும்.`,
          icon: 'error',
          confirmButtonColor: '#4f46e5',
          confirmButtonText: 'சரி',
          customClass: { title: 'swal-tau-urai-title', htmlContainer: 'swal-tau-paalai-content' }
        });
        return;
      }
    } else if (marks === 3) {
      if (isSR1 || isSR2) {
        Swal.fire({
          title: 'பொருந்தாது!',
          text: `3 மதிப்பெண் பிரிவுக்கு SR1, SR2 Item Format-கள் பொருந்தாது.`,
          icon: 'error',
          confirmButtonColor: '#4f46e5',
          confirmButtonText: 'சரி',
          customClass: { title: 'swal-tau-urai-title', htmlContainer: 'swal-tau-paalai-content' }
        });
        return;
      } else {
        Swal.fire({
          title: 'உறுதிப்படுத்தல்',
          text: 'இந்த Item Format இந்த பிரிவுக்கு பொருத்தமானதா என்பதை உறுதிசெய்து அமைக்கவும்.',
          icon: 'question',
          showCancelButton: true,
          confirmButtonColor: '#4f46e5',
          cancelButtonColor: '#64748b',
          confirmButtonText: 'ஆம், அமை',
          cancelButtonText: 'ரத்து செய்',
          customClass: { title: 'swal-tau-urai-title', htmlContainer: 'swal-tau-paalai-content' }
        }).then((result) => {
          if (result.isConfirmed) {
            onUpdate(item.id, field, val);
          }
        });
        return;
      }
    } else if (marks === 5 || marks === 6) {
      if (isSR1 || isSR2 || isCRS1 || isCRS2) {
        Swal.fire({
          title: 'பொருந்தாது!',
          text: `${marks} மதிப்பெண் பிரிவுக்கு இந்த Item Format பொருந்தாது. CRL இந்த பிரிவுக்கு பொருத்தமானது.`,
          icon: 'warning',
          confirmButtonColor: '#4f46e5',
          confirmButtonText: 'சரி',
          customClass: { title: 'swal-tau-urai-title', htmlContainer: 'swal-tau-paalai-content' }
        });
        return;
      }
    }

    onUpdate(item.id, field, val);
  };

  return (
    <div className="space-y-1 min-w-0" ref={cardRef}>
      {/* Main Card */}
      <div
        id={renderAsOptionB ? `item-b-${item.id}` : `item-${item.id}`}
        draggable={!readOnly}
        onDragStart={e => onDragStart(e, item, renderAsOptionB)}
        onDragEnd={onDragEnd}
        onPointerDown={e => onTouchPointerDown(e, item, renderAsOptionB, false)}
        onPointerUp={e => onTouchPointerUp(e, item, renderAsOptionB, () => {
          onToggleActive();
          if (!readOnly) onEdit();
        })}
        onContextMenu={e => {
          if (!readOnly) e.preventDefault();
        }}
        onClick={() => onToggleActive()}
        onDoubleClick={() => {
          onToggleActive();
          if (!readOnly) onEdit();
        }}
        style={{ touchAction: 'manipulation', WebkitUserSelect: 'none', userSelect: 'none' }}
        className={`pb-1.5 pt-1 px-1 lg:p-1.5 rounded-md border shadow-xs w-full min-w-0 relative transition-all overflow-hidden select-none group/item ${markColor} ${
          renderAsOptionB
            ? 'border-l-4 border-l-amber-500'
            : item.selectionSource === 'user'
            ? 'border-l-4 border-l-emerald-600'
            : item.selectionSource === 'system'
            ? 'border-l-4 border-l-indigo-600'
            : ''
        } ${
          !readOnly ? 'hover:shadow-md cursor-pointer active:scale-[0.98]' : 'cursor-default'
        } ${isActive ? 'ring-2 ring-indigo-500 shadow-sm' : ''} ${isDragging ? 'opacity-35 ring-2 ring-indigo-500 scale-95' : ''}`}
      >
        <div className={`absolute bottom-0 left-0 w-full h-1 ${KL_BOTTOM_COLORS[activeLevel]} opacity-90`} />

        {/* Top Row: Drag Handle + Q# + Badges + Edit Button */}
        <div className="font-bold flex justify-between items-center gap-0.5 w-full min-w-0">
          <div className="flex items-center gap-0.5 min-w-0 flex-1">
            {!readOnly && (
              <span
                onPointerDown={e => {
                  e.stopPropagation();
                  onTouchPointerDown(e, item, renderAsOptionB, true);
                }}
                style={{ touchAction: 'none' }}
                className="shrink-0 text-slate-400 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-300 cursor-grab active:cursor-grabbing -ml-0.5 pr-0.5 py-0.5"
                title="இழுத்து நகர்த்தவும் (Drag)"
              >
                <GripVertical size={11} />
              </span>
            )}
            {!readOnly && !renderAsOptionB ? (
              <>
                <span className="lg:hidden truncate text-[9px] font-extrabold leading-none dark:text-white">
                  {item.qNo || qNumber || `${item.questionCount}Q`}
                </span>
                <input
                  type="text"
                  value={item.qNo !== undefined ? item.qNo : (qNumber || `${item.questionCount}Q`)}
                  onClick={e => e.stopPropagation()}
                  onDoubleClick={e => e.stopPropagation()}
                  onChange={(e) => onUpdate?.(item.id, 'qNo', e.target.value)}
                  className="hidden lg:inline-block w-12 bg-white/50 dark:bg-slate-800/80 border border-transparent hover:border-gray-300 dark:hover:border-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:border-blue-500 text-[11px] font-bold dark:text-white truncate rounded px-0.5"
                  title="Edit Question Number"
                />
              </>
            ) : (
              <span className="truncate text-[9px] lg:text-[11px] font-extrabold leading-none dark:text-white">
                {item.qNo || qNumber || `${item.questionCount}Q`}
              </span>
            )}
            {item.hasInternalChoice && !renderAsOptionB && (
              <span className="bg-amber-600 text-white px-0.5 rounded text-[7px] font-bold shrink-0 leading-tight" title="இன்டர்னல் சாய்ஸ் (Option அ)">அ</span>
            )}
            {renderAsOptionB && (
              <span className="bg-amber-500 text-white px-0.5 rounded text-[7px] font-bold shrink-0 leading-tight" title="இன்டர்னல் சாய்ஸ் (Option ஆ - OR)">ஆ</span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <span className="text-[8px] lg:text-[9px] opacity-80 dark:opacity-95 font-bold leading-none dark:text-slate-100">
              {formatMatrixMark(item.totalMarks)}M
            </span>
            {!readOnly && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onEdit();
                }}
                className={`p-0.5 rounded bg-white/80 hover:bg-indigo-600 hover:text-white text-indigo-700 dark:bg-slate-700/90 dark:text-indigo-200 dark:hover:bg-indigo-500 dark:hover:text-white transition-all ${
                  isActive ? 'opacity-100' : 'opacity-70 lg:opacity-0 lg:group-hover/item:opacity-100'
                }`}
                title="திருத்து (Edit)"
              >
                <Pencil size={9} />
              </button>
            )}
          </div>
        </div>

        {/* Bottom Row: Compact KL / CP / Format */}
        <div className="flex justify-between items-center mt-0.5 gap-0.5 text-[7px] lg:text-[8px] leading-none min-w-0 dark:text-slate-200">
          <span className="font-bold opacity-80 dark:opacity-95 truncate">{activeLevel.substring(0, 3).toUpperCase()}</span>
          <span className="opacity-70 dark:opacity-90 font-semibold truncate">{activeCP.split(' ')[0]}</span>
          <span className="opacity-85 dark:opacity-95 font-bold truncate">{String(activeFormat).split(' ')[0]}</span>
        </div>

        {!readOnly && !renderAsOptionB && (
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onRemove?.(item.id); }}
            className="hidden lg:flex absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white items-center justify-center opacity-0 hover:bg-red-600 transition-opacity text-[9px] font-bold z-10 group-hover/item:opacity-100"
            title="Remove"
          >
            ×
          </button>
        )}
      </div>

      {/* Inline OR (Option B) card */}
      {showInlineOr && (
        <div
          id={`item-b-${item.id}`}
          draggable={!readOnly}
          onDragStart={e => { e.stopPropagation(); onDragStart(e, item, true); }}
          onDragEnd={onDragEnd}
          style={{ touchAction: 'manipulation', WebkitUserSelect: 'none', userSelect: 'none' }}
          className={`pb-1.5 pt-1 px-1 lg:p-1.5 rounded-md border shadow-xs w-full min-w-0 relative transition-all border-dashed bg-fuchsia-50 border-fuchsia-400 dark:bg-fuchsia-950/55 dark:border-fuchsia-500/70 overflow-hidden select-none group/or ${
            !readOnly ? 'cursor-pointer hover:shadow-md active:scale-[0.98]' : 'cursor-default'
          }`}
          onPointerDown={e => onTouchPointerDown(e, item, true, false)}
          onPointerUp={e => onTouchPointerUp(e, item, true, () => {
            onToggleActive();
            if (!readOnly) onEdit();
          })}
          onContextMenu={e => {
            if (!readOnly) e.preventDefault();
          }}
          onClick={() => onToggleActive()}
          onDoubleClick={() => { onToggleActive(); !readOnly && onEdit(); }}
        >
          <div className={`absolute bottom-0 left-0 w-full h-1 ${KL_BOTTOM_COLORS[item.knowledgeLevelB || item.knowledgeLevel]} opacity-90`} />

          <div className="font-bold flex justify-between items-center gap-0.5 text-fuchsia-900 dark:text-fuchsia-100 w-full min-w-0">
            <div className="flex items-center gap-0.5 min-w-0 flex-1">
              {!readOnly && (
                <span
                  onPointerDown={e => {
                    e.stopPropagation();
                    onTouchPointerDown(e, item, true, true);
                  }}
                  style={{ touchAction: 'none' }}
                  className="shrink-0 text-fuchsia-400 hover:text-fuchsia-700 dark:text-fuchsia-300 dark:hover:text-fuchsia-100 cursor-grab active:cursor-grabbing -ml-0.5 pr-0.5 py-0.5"
                  title="ஆ வினாவை இழுத்து நகர்த்தவும்"
                >
                  <GripVertical size={11} />
                </span>
              )}
              <span className="truncate text-[9px] lg:text-[11px] font-extrabold leading-none dark:text-white">
                {item.qNo || qNumber || `${item.questionCount}Q`}
              </span>
              <span className="bg-fuchsia-600 text-white px-0.5 rounded text-[7px] font-bold shrink-0 leading-tight">ஆ</span>
            </div>
            <span className="text-[8px] lg:text-[9px] opacity-80 dark:opacity-95 shrink-0 font-bold leading-none dark:text-fuchsia-100">
              {formatMatrixMark(item.totalMarks)}M
            </span>
          </div>

          <div className="flex justify-between items-center mt-0.5 gap-0.5 text-[7px] lg:text-[8px] leading-none text-fuchsia-800 dark:text-fuchsia-200">
            <span className="font-bold opacity-80 dark:opacity-95 truncate">{(item.knowledgeLevelB || item.knowledgeLevel).substring(0, 3).toUpperCase()}</span>
            <span className="opacity-70 dark:opacity-90 font-semibold truncate">{(item.cognitiveProcessB || item.cognitiveProcess).split(' ')[0]}</span>
            <span className="opacity-85 dark:opacity-95 font-bold truncate">{String(item.itemFormatB || item.itemFormat).split(' ')[0]}</span>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onUpdate(item.id, 'hasInternalChoice', false); }}
              className="hidden lg:flex absolute -top-1 -right-1 w-4 h-4 rounded-full bg-purple-500 text-white items-center justify-center opacity-0 hover:bg-purple-600 transition-opacity text-[9px] font-bold z-10 group-hover/or:opacity-100"
              title="Remove OR"
            >
              ×
            </button>
          )}
        </div>
      )}

      {/* Main Edit Modal — Landscape & Mobile Scroll Optimized */}
      {isEditing && !renderAsOptionB && createPortal(
        <div
          className="fixed inset-0 z-[9990] flex items-center justify-center bg-slate-900/65 backdrop-blur-sm p-2 sm:p-4 no-print"
          onClick={onClose}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-[600px] max-h-[92dvh] flex flex-col border border-slate-200 overflow-hidden text-sm text-left text-slate-800 animate-fade-in"
            onClick={e => e.stopPropagation()}
          >
            {/* Sticky Modal Header */}
            <div className="shrink-0 flex justify-between items-center px-4 py-2.5 sm:px-5 sm:py-3.5 border-b border-slate-100 bg-slate-50/90">
              <span className="font-extrabold text-slate-900 text-sm sm:text-base flex items-center gap-2 truncate">
                <Settings size={17} className="text-indigo-600 shrink-0" />
                Edit Question ({formatMatrixMark(item.marksPerQuestion)}M · {itemTime}m)
              </span>
              <button
                type="button"
                onClick={onClose}
                className="text-slate-500 hover:text-slate-800 transition-colors cursor-pointer p-1.5 hover:bg-slate-200/70 rounded-full shrink-0"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Smooth Scrollable Modal Body */}
            <div
              className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5 sm:py-4 custom-scrollbar"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              <div className="grid grid-cols-2 gap-2.5 pb-8">
                {/* Unit & Sub-unit Quick Move (Always accessible on Mobile/Tablet) */}
                <div className="col-span-2 grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-100">
                  <div className="col-span-2 text-[10px] font-bold text-indigo-700 uppercase tracking-wider">
                    அலகு & துணை அலகு மாற்றம் (Move Unit / Sub-Unit)
                  </div>
                  <div className={item.hasInternalChoice ? 'col-span-2' : ''}>
                    <label className="block text-[10px] text-slate-600 font-semibold uppercase mb-1">Unit (அலகு)</label>
                    <RelativeSelect
                      value={item.unitId}
                      onChange={handleUnitChangeInModal}
                      options={curriculum.units.map(u => ({ value: u.id, label: `${u.unitNumber}. ${u.name}` }))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-semibold uppercase mb-1">
                      {item.hasInternalChoice ? 'அ - துணை அலகு (Option A Sub-Unit)' : 'Sub-Unit (துணை அலகு)'}
                    </label>
                    <RelativeSelect
                      value={item.subUnitId}
                      onChange={handleSubUnitChangeInModal}
                      options={optionSubUnits.map(su => ({ value: su.id, label: su.name }))}
                    />
                  </div>
                  {item.hasInternalChoice && (
                    <div>
                      <label className="block text-[10px] text-purple-700 font-semibold uppercase mb-1">
                        ஆ - துணை அலகு (Option B Sub-Unit)
                      </label>
                      <RelativeSelect
                        value={item.subUnitIdB || item.subUnitId}
                        onChange={val => {
                          const targetSubUnitB = optionSubUnits.find(su => su.id === val);
                          const nextLOB = getSubUnitLOOptions(targetSubUnitB, currentUnit)[0] || '';
                          onUpdate(item.id, {
                            unitIdB: item.unitId,
                            subUnitIdB: val,
                            learningOutcomeB: nextLOB,
                          });
                        }}
                        options={optionSubUnits.map(su => ({ value: su.id, label: su.name }))}
                        themeColor="purple"
                      />
                    </div>
                  )}
                  {!item.hasInternalChoice ? (
                    <div className="col-span-2">
                      <label className="block text-[10px] text-slate-600 font-semibold uppercase mb-1">
                        LOs (கற்றல் விளைவு - Learning Objective)
                      </label>
                      <RelativeSelect
                        value={item.learningOutcome || loOptionsA[0] || ''}
                        onChange={val => onUpdate(item.id, 'learningOutcome', val)}
                        options={
                          loOptionsA.length > 0
                            ? loOptionsA.map(lo => ({ value: lo, label: lo }))
                            : [{ value: '', label: '— LO இல்லை (No LO available) —' }]
                        }
                      />
                    </div>
                  ) : (
                    <div className="col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-600 font-semibold uppercase mb-1">
                          அ - LOs (Option A Learning Objective)
                        </label>
                        <RelativeSelect
                          value={item.learningOutcome || loOptionsA[0] || ''}
                          onChange={val => onUpdate(item.id, 'learningOutcome', val)}
                          options={
                            loOptionsA.length > 0
                              ? loOptionsA.map(lo => ({ value: lo, label: lo }))
                              : [{ value: '', label: '— LO இல்லை —' }]
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-purple-700 font-semibold uppercase mb-1">
                          ஆ - LOs (Option B Learning Objective)
                        </label>
                        <RelativeSelect
                          value={item.learningOutcomeB || loOptionsB[0] || ''}
                          onChange={val => onUpdate(item.id, 'learningOutcomeB', val)}
                          options={
                            loOptionsB.length > 0
                              ? loOptionsB.map(lo => ({ value: lo, label: lo }))
                              : [{ value: '', label: '— LO இல்லை —' }]
                          }
                          themeColor="purple"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Question Number */}
                <div>
                  <label className="block text-[10px] text-slate-500 font-semibold uppercase mb-1">Question Number (வினா எண்)</label>
                  <input
                    type="text"
                    value={item.qNo !== undefined ? item.qNo : (qNumber || `${item.questionCount}Q`)}
                    onChange={e => onUpdate(item.id, 'qNo', e.target.value)}
                    placeholder="e.g. Q# 1"
                    className="w-full text-xs font-bold border border-slate-300 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 transition-all"
                  />
                </div>

                {/* Answering Time */}
                <div>
                  <label className="block text-[10px] text-slate-500 font-semibold uppercase mb-1 flex items-center gap-1">
                    <Clock size={11} className="text-indigo-600" /> Answering Time (நிமிடங்கள்)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    value={item.time !== undefined && !isNaN(Number(item.time)) ? item.time : getDefaultQuestionTime(item.marksPerQuestion, item.questionCount)}
                    onChange={e => onUpdate(item.id, 'time', Math.max(0, Number(e.target.value) || 0))}
                    className="w-full text-xs font-bold border border-slate-300 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 transition-all"
                  />
                </div>

                {/* Question Count */}
                <div>
                  <label className="block text-[10px] text-slate-500 font-semibold uppercase mb-1">Question Count</label>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    value={isNaN(item.questionCount) ? '' : item.questionCount}
                    onChange={e => {
                      const nextCount = Number(e.target.value) || 0;
                      onUpdate(item.id, 'questionCount', nextCount);
                      onUpdate(item.id, 'time', getDefaultQuestionTime(item.marksPerQuestion, nextCount));
                    }}
                    className="w-full text-xs border border-slate-300 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 transition-all"
                  />
                </div>

                {/* Knowledge Level */}
                <div>
                  <label className="block text-[10px] text-slate-500 font-semibold uppercase mb-1">Knowledge Level (A)</label>
                  <RelativeSelect
                    value={item.knowledgeLevel}
                    onChange={val => onUpdate(item.id, 'knowledgeLevel', val as KnowledgeLevel)}
                    options={Object.values(KnowledgeLevel)}
                  />
                </div>

                {/* Cognitive Process */}
                <div>
                  <label className="block text-[10px] text-slate-500 font-semibold uppercase mb-1">Cognitive Process (A)</label>
                  <RelativeSelect
                    value={item.cognitiveProcess}
                    onChange={val => onUpdate(item.id, 'cognitiveProcess', val as CognitiveProcess)}
                    options={allowedCPs}
                  />
                </div>

                {/* Item Format */}
                <div>
                  <label className="block text-[10px] text-slate-500 font-semibold uppercase mb-1">Item Format (A)</label>
                  <RelativeSelect
                    value={item.itemFormat}
                    onChange={val => handleFormatChange('itemFormat', val as ItemFormat)}
                    options={Object.values(ItemFormat)}
                  />
                </div>

                {/* Discourse A */}
                {Number(item.marksPerQuestion) >= 1 && Number(item.marksPerQuestion) <= 6 && (
                  <div className="col-span-2">
                    <label className="block text-[10px] text-slate-500 font-semibold uppercase mb-1">
                      Discourse (A) — ({formatMatrixMark(item.marksPerQuestion)}M)
                    </label>
                    <select
                      value={item.discourseId || ''}
                      onChange={e => {
                        const id = e.target.value || undefined;
                        onUpdate(item.id, 'discourseId', id);
                        onUpdate(item.id, 'enableDiscourse', !!id);
                        const d = matchingDiscourses.find(entry => entry.id === id);
                        if (id && Number(item.marksPerQuestion) === 3 && /சிறுகுறிப்பு|short\s*note/i.test((d?.name || '') + ' ' + (d?.description || ''))) {
                          onUpdate(item.id, 'itemFormat', ItemFormat.CRS1);
                        }
                      }}
                      className="w-full text-xs border border-slate-300 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"
                    >
                      <option value="">None (தேர்ந்தெடுக்கவும்)</option>
                      {matchingDiscourses.map(d => (
                        <option key={d.id} value={d.id}>
                          {d.name}{d.marks ? ` (${d.marks}M)` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Internal Choice Toggle (hidden for 1 & 2 marks) */}
                {item.marksPerQuestion > 2 && (
                <div className="col-span-2 flex items-center gap-2 py-1">
                  <input
                    type="checkbox"
                    id={`or-${item.id}`}
                    checked={item.hasInternalChoice}
                    onChange={e => onUpdate(item.id, 'hasInternalChoice', e.target.checked)}
                    disabled={internalChoiceDisabled}
                    className="rounded text-indigo-600 focus:ring-indigo-400 border-slate-300 w-4 h-4 disabled:opacity-40 disabled:cursor-not-allowed"
                  />
                  <label htmlFor={`or-${item.id}`} className={`text-xs font-semibold ${internalChoiceDisabled ? 'text-slate-400 cursor-not-allowed' : 'text-slate-700 cursor-pointer'}`}>
                    Internal Choice (OR — அ / ஆ வினா)
                  </label>
                </div>
                )}

                {/* Option B Settings */}
                {item.hasInternalChoice && (
                  <div className="col-span-2 grid grid-cols-2 gap-2.5 pt-3 border-t border-purple-100 bg-purple-50/40 p-2.5 rounded-xl">
                    <div className="col-span-2 text-[10px] font-bold text-purple-700 uppercase tracking-wider">
                      Option B Settings (ஆ வினா)
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Option B Unit (அலகு)</label>
                      <RelativeSelect
                        value={item.unitIdB || item.unitId}
                        onChange={val => {
                          if (val !== item.unitId) {
                            Swal.fire({
                              title: 'ஆ வினாவை மட்டும் யூனிட் மாற்ற முடியாது!',
                              text: 'ஆ (Option B) வினாவை மட்டும் வேறு அலகிற்கு மாற்ற முடியாது. அ (Option A) வினாவை மாற்றினால் அ மற்றும் ஆ இரண்டும் ஒரே நேரத்தில் அந்த அலகிற்கு மாறும்.',
                              icon: 'warning',
                              confirmButtonColor: '#4f46e5',
                              confirmButtonText: 'சரி',
                            });
                            return;
                          }
                          const targetU = curriculum.units.find(u => u.id === val);
                          onUpdate(item.id, {
                            unitIdB: val,
                            subUnitIdB: targetU?.subUnits?.[0]?.id || item.subUnitId,
                          });
                        }}
                        options={curriculum.units.map(u => ({ value: u.id, label: `${u.unitNumber}. ${u.name}` }))}
                        themeColor="purple"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Option B Sub-unit</label>
                      <RelativeSelect
                        value={item.subUnitIdB || item.subUnitId}
                        onChange={val => {
                          onUpdate(item.id, {
                            unitIdB: item.unitId,
                            subUnitIdB: val,
                          });
                        }}
                        options={optionBSubUnits.map(v => ({ value: v.id, label: v.name }))}
                        themeColor="purple"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Knowledge Level (B)</label>
                      <input
                        value={item.knowledgeLevel}
                        readOnly
                        className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-slate-50 text-slate-500 font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Cognitive Process (B)</label>
                      <RelativeSelect
                        value={item.cognitiveProcessB || item.cognitiveProcess}
                        onChange={val => onUpdate(item.id, 'cognitiveProcessB', val as CognitiveProcess)}
                        options={allowedCPs}
                        themeColor="purple"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Item Format (B)</label>
                      <RelativeSelect
                        value={item.itemFormatB || item.itemFormat}
                        onChange={val => handleFormatChange('itemFormatB', val as ItemFormat)}
                        options={Object.values(ItemFormat)}
                        themeColor="purple"
                      />
                    </div>

                    {Number(item.marksPerQuestion) >= 1 && Number(item.marksPerQuestion) <= 6 && (
                      <div className="col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">
                          Discourse (B) — ({formatMatrixMark(item.marksPerQuestion)}M)
                        </label>
                        <select
                          value={item.discourseIdB || ''}
                          onChange={e => {
                            const id = e.target.value || undefined;
                            onUpdate(item.id, 'discourseIdB', id);
                            onUpdate(item.id, 'enableDiscourseB', !!id);
                            const d = matchingDiscoursesB.find(entry => entry.id === id);
                            if (id && Number(item.marksPerQuestion) === 3 && /சிறுகுறிப்பு|short\s*note/i.test((d?.name || '') + ' ' + (d?.description || ''))) {
                              onUpdate(item.id, 'itemFormatB', ItemFormat.CRS1);
                            }
                          }}
                          className="w-full text-xs border border-purple-300 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-purple-400 bg-white"
                        >
                          <option value="">None (தேர்ந்தெடுக்கவும்)</option>
                          {matchingDiscoursesB.map(d => (
                            <option key={d.id} value={d.id}>
                              {d.name}{d.marks ? ` (${d.marks}M)` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Modal Footer */}
            <div className="shrink-0 border-t border-slate-100 px-4 py-2.5 sm:px-5 sm:py-3 bg-slate-50/90 flex justify-between items-center gap-2">
              {!readOnly && onRemove && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRemove(item.id);
                  }}
                  className="px-3 py-2 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold rounded-xl transition-all cursor-pointer"
                >
                  Delete Item
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="ml-auto px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all shadow-md shadow-indigo-100 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Option B Modal — Scroll Optimized */}
      {isEditing && renderAsOptionB && createPortal(
        <div
          className="fixed inset-0 z-[9991] flex items-center justify-center bg-slate-900/65 backdrop-blur-sm p-2 sm:p-4 no-print"
          onClick={onClose}
        >
          <div
            className="w-full max-w-[440px] max-h-[92dvh] flex flex-col rounded-2xl bg-white shadow-2xl border border-purple-100 overflow-hidden text-left"
            onClick={e => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between px-4 py-2.5 border-b border-purple-100 bg-purple-50/60">
              <strong className="text-sm text-slate-800">ஆ வினா (Option B) — ({formatMatrixMark(item.marksPerQuestion)}M)</strong>
              <button type="button" onClick={onClose} className="rounded-full p-1 text-slate-500 hover:bg-purple-100">
                <X size={18} />
              </button>
            </div>

            <div
              className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3 custom-scrollbar pb-8"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              <div className="p-2.5 rounded-xl bg-purple-50/60 border border-purple-100 space-y-2.5">
                <div className="text-[10px] font-bold text-purple-700 uppercase tracking-wider">
                  துணை அலகு மாற்றம் (Sub-Unit)
                </div>
                <div>
                  <label className="block text-[10px] text-slate-600 mb-1 font-semibold uppercase">அ - துணை அலகு (Option A Sub-Unit)</label>
                  <RelativeSelect
                    value={item.subUnitId}
                    onChange={handleSubUnitChangeInModal}
                    options={optionSubUnits.map(su => ({ value: su.id, label: su.name }))}
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-purple-700 mb-1 font-semibold uppercase">ஆ - துணை அலகு (Option B Sub-Unit)</label>
                  <RelativeSelect
                    value={item.subUnitIdB || item.subUnitId}
                    onChange={val => {
                      onUpdate(item.id, {
                        unitIdB: item.unitId,
                        subUnitIdB: val,
                      });
                    }}
                    options={optionSubUnits.map(v => ({ value: v.id, label: v.name }))}
                    themeColor="purple"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Cognitive Process (B)</label>
                <RelativeSelect
                  value={item.cognitiveProcessB || item.cognitiveProcess}
                  onChange={val => onUpdate(item.id, 'cognitiveProcessB', val as CognitiveProcess)}
                  options={allowedCPs}
                  themeColor="purple"
                />
              </div>

              <div>
                <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Item Format (B)</label>
                <RelativeSelect
                  value={item.itemFormatB || item.itemFormat}
                  onChange={val => handleFormatChange('itemFormatB', val as ItemFormat)}
                  options={Object.values(ItemFormat)}
                  themeColor="purple"
                />
              </div>

              {Number(item.marksPerQuestion) >= 3 && Number(item.marksPerQuestion) <= 6 && (
                <div>
                  <label className="block text-[10px] text-slate-500 mb-1 font-semibold uppercase">Discourse (B)</label>
                  <select
                    value={item.discourseIdB || ''}
                    onChange={e => {
                      const id = e.target.value || undefined;
                      onUpdate(item.id, 'discourseIdB', id);
                      onUpdate(item.id, 'enableDiscourseB', !!id);
                      const d = matchingDiscourses.find(entry => entry.id === id);
                      if (id && Number(item.marksPerQuestion) === 3 && /சிறுகுறிப்பு|short\s*note/i.test((d?.name || '') + ' ' + (d?.description || ''))) {
                        onUpdate(item.id, 'itemFormatB', ItemFormat.CRS1);
                      }
                    }}
                    className="w-full rounded-lg border border-purple-200 p-2 text-xs focus:outline-none focus:ring-2 focus:ring-purple-300 bg-white"
                  >
                    <option value="">None (தேர்ந்தெடுக்கவும்)</option>
                    {matchingDiscourses.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}{d.marks ? ` (${d.marks}M)` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="shrink-0 px-4 py-2.5 border-t border-purple-100 bg-purple-50/40">
              <button type="button" onClick={onClose} className="w-full rounded-xl bg-purple-600 hover:bg-purple-700 px-4 py-2 text-xs font-bold text-white transition-colors">
                சரி
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

// ─── Summary Bar ──────────────────────────────────────────────────────────────

interface SummaryBarProps {
  result: ValidationResult;
  readOnly?: boolean;
  isAdmin?: boolean;
  isConfirmed?: boolean;
  isBlueprintSaved?: boolean;
  onRegenerate?: () => void;
  onConfirm?: () => void;
  onSave?: () => void;
  onOpenLog?: () => void;
  onBack?: () => void;
  isSaving?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

const SummaryBar: React.FC<SummaryBarProps> = ({
  result,
  readOnly,
  isAdmin = false,
  isConfirmed = false,
  isBlueprintSaved = false,
  onRegenerate,
  onConfirm,
  onSave,
  onOpenLog,
  onBack,
  isSaving,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}) => {
  const showActions = !readOnly && (!isConfirmed || isAdmin);
  const showResetAndConfirm = !isConfirmed;

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-1.5 bg-slate-50/90 dark:bg-slate-800/95 px-2.5 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-700 shadow-xs">
      {/* Left Side: Compact pill action buttons (Reset, Save, Confirm, Back) */}
      <div className="flex flex-wrap items-center justify-start gap-1.5">
        {showActions && (
          <>
            {showResetAndConfirm && (
              <button
                type="button"
                onClick={() => onRegenerate?.()}
                disabled={!onRegenerate}
                className="bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/70 dark:hover:bg-amber-900/70 px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1 transition-all text-[10px] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={11} /> Reset
              </button>
            )}
            <button
              type="button"
              onClick={() => onSave?.()}
              disabled={isSaving || !onSave}
              className="bg-emerald-600 text-white px-2.5 py-1 rounded-full font-bold hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 inline-flex items-center gap-1 transition-all text-[10px] cursor-pointer disabled:opacity-50"
            >
              {isSaving ? <RefreshCw size={11} className="animate-spin" /> : <Save size={11} />} {isSaving ? 'Saving' : 'Save'}
            </button>
            {showResetAndConfirm && (
              <button
                type="button"
                onClick={() => onConfirm?.()}
                disabled={!onConfirm}
                className="bg-blue-600 text-white px-2.5 py-1 rounded-full font-bold hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 inline-flex items-center gap-1 transition-all text-[10px] cursor-pointer disabled:opacity-50"
              >
                <CheckCircle size={11} /> Confirm
              </button>
            )}
          </>
        )}

        {isBlueprintSaved && onOpenLog && (
          <button
            type="button"
            onClick={onOpenLog}
            className="bg-slate-800 text-white px-2.5 py-1 rounded-full font-bold hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 dark:border dark:border-slate-600 inline-flex items-center gap-1 transition-all text-[10px] cursor-pointer"
          >
            <FileText size={11} /> Log
          </button>
        )}

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="bg-white text-gray-600 hover:text-gray-800 border border-gray-200 hover:bg-gray-100 dark:bg-slate-700/80 dark:text-slate-100 dark:hover:text-white dark:border-slate-600 dark:hover:bg-slate-600 px-2.5 py-1 rounded-full font-semibold inline-flex items-center gap-1 transition-all text-[10px] cursor-pointer"
          >
            <ArrowLeft size={11} /> Back
          </button>
        )}
      </div>

      {/* Right Side: Undo/Redo icons on far left + Basic, Average, Profound pills on right */}
      {showResetAndConfirm && (
        <div className="flex flex-wrap items-center justify-between gap-1 w-full sm:w-auto sm:ml-auto">
          {!readOnly && (
            <div className="inline-flex items-center gap-1 mr-auto">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo"
                aria-label="Undo"
                className="p-1 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 dark:bg-slate-700/80 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-600 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-all"
              >
                <Undo2 size={12} />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo"
                aria-label="Redo"
                className="p-1 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 dark:bg-slate-700/80 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-600 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-all"
              >
                <Redo2 size={12} />
              </button>
            </div>
          )}
          <div className="inline-flex flex-wrap items-center justify-end gap-1 ml-auto">
          {([KnowledgeLevel.BASIC, KnowledgeLevel.AVERAGE, KnowledgeLevel.PROFOUND] as KnowledgeLevel[]).map(kl => {
            const { marks, target } = result.klSummary[kl] || { marks: 0, target: 0 };
            const c = KL_COLORS[kl];
            const ok = marks === target;
            return (
              <div
                key={kl}
                className={`px-1.5 py-0.5 rounded-full border font-bold text-[9px] leading-tight ${ok && marks > 0 ? c.badge : 'bg-white text-gray-500 border-gray-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600'}`}
              >
                {kl.substring(0, 3).toUpperCase()}: {marks}/{target}M
              </div>
            );
          })}
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Alert Utilities ─────────────────────────────────────────────────────────

const escapeAlertHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const isStrictUnitWeightageError = (entry: ValidationError) =>
  /^(UNIT_BALANCE_|UNIT_WEIGHTAGE_MISSING_|WEIGHTAGE_CONFIG_MISSING$|WEIGHTAGE_TOTAL_INVALID$|WEIGHTAGE_RULE_INVALID$|SR_FORMAT_WEIGHTAGE_10$)/.test(entry.code);
const isOrDistributionError = (entry: ValidationError) => /OR_|_OR_|OPTION_/.test(entry.code);

const showValidationAlert = (title: string, entries: ValidationError[], icon: 'error' | 'warning') => Swal.fire({
  title,
  html: `<div style="text-align:left;max-height:60vh;overflow:auto">${[
    { title: 'கட்டாய Weightage விதிகள்', items: entries.filter(isStrictUnitWeightageError) },
    { title: 'OR / பாடப்பகுதி பரவல்', items: entries.filter(entry => !isStrictUnitWeightageError(entry) && isOrDistributionError(entry)) },
    { title: 'மற்ற Validation விவரங்கள்', items: entries.filter(entry => !isStrictUnitWeightageError(entry) && !isOrDistributionError(entry)) },
  ].filter(group => group.items.length > 0).map(group =>
    `<section style="margin:0 0 16px"><h3 style="font-weight:700;margin:0 0 8px">${group.title}</h3>${group.items.map(entry =>
      `<div style="margin:0 0 10px;padding:10px;border:1px solid #e2e8f0;border-radius:10px"><strong>${escapeAlertHtml(entry.message)}</strong><div style="margin-top:4px">${escapeAlertHtml(entry.detail || 'காரணம்: இந்த validation விதி பூர்த்தியாகவில்லை.')}</div>${entry.comboOptions?.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-top:10px">${entry.comboOptions.map(combo => `<div style="text-align:center;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;font-weight:700">${escapeAlertHtml(combo)}</div>`).join('')}</div>` : ''}</div>`
    ).join('')}</section>`
  ).join('')}</div>`,
  icon,
  confirmButtonText: 'சரி',
  confirmButtonColor: '#4f46e5',
});

const showUnitComboInfo = (unitName: string, target: number, combinations: string[]) => Swal.fire({
  title: `${unitName} — ${formatMarks(target)}M combo-கள்`,
  html: `<div style="text-align:left;max-height:60vh;overflow:auto">${combinations.map(combo => {
    const finalTotal = combo.match(/\s+=\s+([\d.]+M)$/)?.[1] || `${formatMarks(target)}M`;
    const body = combo.replace(/\s+=\s+[\d.]+M$/, '');
    const terms = body.split(/\s+\+\s+/).map(term => `<span style="white-space:nowrap;font-weight:700">${escapeAlertHtml(term)}</span>`).join('<span style="padding:0 8px;color:#94a3b8;font-weight:700">+</span>');
    return `<div style="display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:6px;margin:0 0 10px;padding:12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc">${terms}<span style="white-space:nowrap;font-weight:900;color:#4338ca;padding-left:6px">= ${escapeAlertHtml(finalTotal)}</span></div>`;
  }).join('') || '<div>இந்த இலக்குக்கான combo இல்லை.</div>'}</div>`,
  icon: 'info',
  confirmButtonText: 'மூடு',
  confirmButtonColor: '#4f46e5',
  width: 720,
});

// ─── Blueprint Summary Table ──────────────────────────────────────────────────

interface BlueprintSummaryTableProps {
  blueprint: Blueprint;
  validation: ValidationResult;
}

const BlueprintSummaryTable: React.FC<BlueprintSummaryTableProps> = ({ blueprint, validation }) => {
  const items = blueprint.items;
  const [open, setOpen] = useState(false);

  const klRows = Object.values(KnowledgeLevel).map(kl => ({
    label: kl,
    count: items.filter(i => i.knowledgeLevel === kl).reduce((acc, i) => acc + i.questionCount, 0),
    marks: validation.klSummary[kl]?.marks || 0,
  }));

  const formatRows = Object.values(ItemFormat).map(f => {
    const relevantItems = items.filter(i =>
      i.itemFormat === f ||
      i.itemFormat === (f as string).split(' ')[0] ||
      (f as string).includes(`(${i.itemFormat})`)
    );
    return {
      label: f,
      count: relevantItems.reduce((acc, i) => acc + i.questionCount, 0),
      marks: relevantItems.reduce((acc, i) => acc + i.totalMarks, 0),
    };
  });

  const cpRows = Object.values(CognitiveProcess).map(cp => {
    const code = cp.split(' ')[0];
    const relevantItems = items.filter(i =>
      i.cognitiveProcess === cp ||
      i.cognitiveProcess === code ||
      (i.cognitiveProcess as string)?.startsWith(code)
    );
    return {
      label: cp,
      count: relevantItems.reduce((acc, i) => acc + i.questionCount, 0),
      marks: relevantItems.reduce((acc, i) => acc + i.totalMarks, 0),
    };
  });

  const withORItems = items.filter(i => i.hasInternalChoice);
  const withoutORItems = items.filter(i => !i.hasInternalChoice);
  const withORCount = withORItems.reduce((a, i) => a + i.questionCount, 0);
  const withoutORCount = withoutORItems.reduce((a, i) => a + i.questionCount, 0);
  const withORMarks = withORItems.reduce((a, i) => a + i.totalMarks, 0);
  const withoutORMarks = withoutORItems.reduce((a, i) => a + i.totalMarks, 0);

  const totalItems = items.reduce((acc, i) => acc + i.questionCount, 0);
  const totalM = validation.grandTotal;
  const totalTime = validation.grandTime;

  return (
    <div className="border border-blue-200 rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex justify-between items-center px-4 py-2.5 bg-blue-50 text-blue-800 font-bold text-xs sm:text-sm hover:bg-blue-100 transition-colors"
      >
        <span className="flex items-center gap-2"><Info size={14} /> Blueprint Summary</span>
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="text-[10px] sm:text-xs font-normal text-blue-600">{totalItems} Qns | {totalM}M | {totalTime}m</span>
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </div>
      </button>

      {open && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-0 divide-y divide-x divide-gray-200 border-t border-gray-200">
          <SummaryColumn title="Knowledge Level" rows={klRows} />
          <SummaryColumn title="Item Format" rows={formatRows} />
          <SummaryColumn
            title="Option / Choice"
            rows={[
              { label: 'With Choice', count: withORCount, marks: withORMarks },
              { label: 'Without Choice', count: withoutORCount, marks: withoutORMarks },
            ]}
          />
          <SummaryColumn title="Cognitive Process" rows={cpRows.map(r => ({ label: r.label, count: r.count, marks: r.marks }))} />
        </div>
      )}
    </div>
  );
};

interface SummaryColumnProps {
  title: string;
  rows: { label: string; count: number; marks: number }[];
}

const SummaryColumn: React.FC<SummaryColumnProps> = ({ title, rows }) => {
  const totalQns = rows.reduce((sum, r) => sum + r.count, 0);
  const totalMarks = rows.reduce((sum, r) => sum + r.marks, 0);

  return (
    <div className="p-3">
      <div className="text-[10px] font-black uppercase text-gray-500 tracking-wider mb-2">{title}</div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-gray-400 text-[10px]">
            <th className="text-left font-normal pb-1"></th>
            <th className="text-center font-normal pb-1">Qns</th>
            <th className="text-center font-normal pb-1">Marks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const isTamil = /[\u0B80-\u0BFF]/.test(r.label);
            return (
              <tr key={i} className="border-t border-gray-100">
                <td className={`py-1 text-gray-700 font-medium ${isTamil ? 'tamil-font' : 'text-[9px] leading-tight'}`} lang={isTamil ? 'ta' : 'en'}>
                  {r.label}
                </td>
                <td className="py-1 text-center text-gray-600">{r.count}</td>
                <td className="py-1 text-center font-bold text-gray-800">{r.marks}</td>
              </tr>
            );
          })}
          <tr className="border-t-2 border-gray-200 bg-gray-50/50">
            <td className="py-1.5 text-gray-900 font-black uppercase text-[9px]">Total</td>
            <td className="py-1.5 text-center text-gray-900 font-black">{totalQns}</td>
            <td className="py-1.5 text-center text-blue-700 font-black">{totalMarks}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};

// ─── BlueprintMatrix (main export) ────────────────────────────────────────────

interface BlueprintMatrixProps {
  blueprint: Blueprint;
  curriculum: Curriculum;
  paperType: PaperType;
  isAdmin?: boolean;
  onUpdateItem: (id: string, field: keyof BlueprintItem | Partial<BlueprintItem>, value?: any) => void;
  onMoveItem: (itemId: string, unitId: string, sectionId: string, subUnitId: string) => void;
  onRemoveItem?: (id: string) => void;
  onAddItem?: (unitId: string, subUnitId: string, sectionId: string) => void;
  onAutoFill?: () => void;
  readOnly?: boolean;
  onRegenerate?: () => void;
  hideActionButtons?: boolean;
  onConfirm?: () => void | Promise<void>;
  onSave?: () => void | Promise<void>;
  isSaving?: boolean;
  discourses?: Discourse[];
  mobileGestures?: boolean;
  onBack?: () => void;
}

export const BlueprintMatrix: React.FC<BlueprintMatrixProps> = ({
  blueprint,
  curriculum,
  paperType,
  isAdmin = false,
  onUpdateItem,
  onMoveItem,
  onRemoveItem,
  onAddItem,
  onAutoFill,
  readOnly = false,
  onRegenerate,
  onConfirm,
  onSave,
  isSaving = false,
  discourses = [],
  mobileGestures = false,
  onBack,
}) => {
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingOptionBId, setEditingOptionBId] = useState<string | null>(null);
  const [activeOptionGroupId, setActiveOptionGroupId] = useState<string | null>(null);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [draggingSectionId, setDraggingSectionId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [touchGhost, setTouchGhost] = useState<{ x: number; y: number; label: string; isOptionB: boolean } | null>(null);
  const [showLogModal, setShowLogModal] = useState(false);
  const [hasSavedLocally, setHasSavedLocally] = useState(false);

  useEffect(() => {
    setHasSavedLocally(false);
    setShowLogModal(false);
  }, [blueprint.id]);

  const isBlueprintSaved = !!(blueprint.isBlueprintSaved || blueprint.isConfirmed || blueprint.isQuestionsSaved || hasSavedLocally);

  // Mobile & Landscape Orientation State
  const [isMobileDevice, setIsMobileDevice] = useState(() =>
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 768)
  );
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' && window.innerHeight > window.innerWidth
  );
  const [dismissedRotateBanner, setDismissedRotateBanner] = useState(false);
  const rootWrapperRef = useRef<HTMLDivElement>(null);

  // Undo / Redo history for blueprint items
  const historyPastRef = useRef<BlueprintItem[][]>([]);
  const historyFutureRef = useRef<BlueprintItem[][]>([]);
  const lastItemsSnapshotRef = useRef<BlueprintItem[]>(JSON.parse(JSON.stringify(blueprint.items)));
  const lastBlueprintIdRef = useRef<string>(blueprint.id);
  const isRestoringHistoryRef = useRef<boolean>(false);
  const [, setHistoryTick] = useState(0);

  useEffect(() => {
    if (lastBlueprintIdRef.current !== blueprint.id) {
      lastBlueprintIdRef.current = blueprint.id;
      historyPastRef.current = [];
      historyFutureRef.current = [];
      lastItemsSnapshotRef.current = JSON.parse(JSON.stringify(blueprint.items));
      setHistoryTick(t => t + 1);
      return;
    }
    if (isRestoringHistoryRef.current) {
      isRestoringHistoryRef.current = false;
      lastItemsSnapshotRef.current = JSON.parse(JSON.stringify(blueprint.items));
      setHistoryTick(t => t + 1);
      return;
    }
    const prevStr = JSON.stringify(lastItemsSnapshotRef.current);
    const currStr = JSON.stringify(blueprint.items);
    if (prevStr !== currStr) {
      historyPastRef.current = [...historyPastRef.current.slice(-29), lastItemsSnapshotRef.current];
      historyFutureRef.current = [];
      lastItemsSnapshotRef.current = JSON.parse(currStr);
      setHistoryTick(t => t + 1);
    }
  }, [blueprint.id, blueprint.items]);

  const applyItemsSnapshot = useCallback((targetItems: BlueprintItem[]) => {
    isRestoringHistoryRef.current = true;
    const currentById = new Map(blueprint.items.map(i => [i.id, i]));
    targetItems.forEach(targetItem => {
      const curr = currentById.get(targetItem.id);
      if (!curr || JSON.stringify(curr) !== JSON.stringify(targetItem)) {
        onUpdateItem(targetItem.id, targetItem);
      }
    });
  }, [blueprint.items, onUpdateItem]);

  const handleUndo = useCallback(() => {
    if (historyPastRef.current.length === 0) return;
    const prev = historyPastRef.current[historyPastRef.current.length - 1];
    historyPastRef.current = historyPastRef.current.slice(0, -1);
    historyFutureRef.current = [...historyFutureRef.current, JSON.parse(JSON.stringify(blueprint.items))];
    applyItemsSnapshot(prev);
    setHistoryTick(t => t + 1);
  }, [blueprint.items, applyItemsSnapshot]);

  const handleRedo = useCallback(() => {
    if (historyFutureRef.current.length === 0) return;
    const next = historyFutureRef.current[historyFutureRef.current.length - 1];
    historyFutureRef.current = historyFutureRef.current.slice(0, -1);
    historyPastRef.current = [...historyPastRef.current, JSON.parse(JSON.stringify(blueprint.items))];
    applyItemsSnapshot(next);
    setHistoryTick(t => t + 1);
  }, [blueprint.items, applyItemsSnapshot]);
  const [isCompactMobile, setIsCompactMobile] = useState(() =>
    typeof window !== 'undefined' && (window.innerWidth <= 900 || window.matchMedia('(pointer: coarse)').matches)
  );

  const GUIDE_DISMISSED_KEY = 'bp_matrix_guide_dismissed';
  const readGuideDismissed = (): boolean => {
    try {
      if (typeof window === 'undefined') return false;
      const rawUser = window.localStorage.getItem('currentUser');
      if (rawUser) {
        const parsedUser = JSON.parse(rawUser);
        if (parsedUser && typeof parsedUser.bpMatrixGuideDismissed === 'boolean') {
          return parsedUser.bpMatrixGuideDismissed;
        }
      }
      return window.localStorage.getItem(GUIDE_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  };
  const [dontShowGuideAgain, setDontShowGuideAgain] = useState<boolean>(() => readGuideDismissed());
  const [showGuideModal, setShowGuideModal] = useState<boolean>(() => !readGuideDismissed());

  const handleCloseGuideModal = () => {
    try {
      if (dontShowGuideAgain) {
        window.localStorage.setItem(GUIDE_DISMISSED_KEY, '1');
      } else {
        window.localStorage.removeItem(GUIDE_DISMISSED_KEY);
      }
      const rawUser = window.localStorage.getItem('currentUser');
      if (rawUser) {
        const parsedUser = JSON.parse(rawUser);
        if (parsedUser && typeof parsedUser === 'object') {
          parsedUser.bpMatrixGuideDismissed = dontShowGuideAgain;
          window.localStorage.setItem('currentUser', JSON.stringify(parsedUser));
        }
      }
    } catch {
      // Ignore storage errors
    }
    if (typeof window !== 'undefined' && window.localStorage.getItem('blueprint_token')) {
      updateUserProfile({ bpMatrixGuideDismissed: dontShowGuideAgain }).catch(() => {
        // Ignore network errors; localStorage retains local preference
      });
    }
    setShowGuideModal(false);
  };

  const touchDragRef = useRef<{
    itemId: string;
    sectionId: string;
    isOptionB: boolean;
    label: string;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    moved: boolean;
    activated: boolean;
    timerId?: number;
  } | null>(null);
  const lastTapMapRef = useRef<Record<string, number>>({});

  // Auto-switch to Landscape Mode on Mobile Open + Orientation Tracking
  useEffect(() => {
    const checkViewport = () => {
      const coarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
      const mobileWidth = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 768;
      setIsMobileDevice(coarsePointer || mobileWidth);
      setIsCompactMobile(typeof window !== 'undefined' && (window.innerWidth <= 900 || coarsePointer));
      setIsPortrait(window.innerHeight > window.innerWidth);
    };

    const handleOrientationChange = () => {
      checkViewport();
      // Cancel any in-flight touch drag so ghost state cannot get stuck across rotation,
      // while preserving all local edits, modals, and unsaved blueprint state.
      if (touchDragRef.current) {
        if (touchDragRef.current.timerId) window.clearTimeout(touchDragRef.current.timerId);
        touchDragRef.current = null;
        setDraggingItemId(null);
        setDraggingSectionId(null);
        setDropTarget(null);
        setTouchGhost(null);
      }
    };

    checkViewport();

    // Attempt automatic landscape lock on mount for mobile devices
    const tryAutoLockLandscape = async () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      if (!coarse) return;
      try {
        const orientationApi = screen.orientation as ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
        };
        if (orientationApi?.lock) {
          await orientationApi.lock('landscape');
        }
      } catch {
        // Mobile browsers may require fullscreen/user gesture; handled by 1-tap button
      }
    };

    void tryAutoLockLandscape();

    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', handleOrientationChange);

    return () => {
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', handleOrientationChange);
      try {
        const orientationApi = screen.orientation as ScreenOrientation & { unlock?: () => void };
        orientationApi?.unlock?.();
      } catch {
        // Ignore unlock errors
      }
    };
  }, []);

  // Resolve one subject-scoped discourse list at the matrix boundary. Do not
  // borrow curriculum-embedded discourse arrays: they can belong to a stale
  // curriculum when switching between Tamil AT and Tamil BT blueprints.
  const effectiveDiscourses = useMemo<Discourse[]>(() => {
    const db = getDB() as any;
    const source = discourses.length > 0
      ? discourses
      : Array.isArray(db?.discourses) ? db.discourses : [];
    return getDiscoursesForSubject(source, blueprint.subject);
  }, [discourses, blueprint.subject]);

  const sections = useMemo(
    () => [...(paperType?.sections || [])].sort((a, b) => a.marks - b.marks),
    [paperType],
  );

  // Balanced column widths for One-Look Fit-to-Screen (specifically optimized for 5 mark columns)
  const columnWidths = useMemo(() => {
    const count = Math.max(sections.length, 1);
    if (isMobileDevice) {
      const fixedTotal = 26.5; // # (3%) + UNIT (5.5%) + SUB UNIT (14%) + M (4%)
      const perSection = (100 - fixedTotal) / count; // ~14.7% each for 5 columns
      return {
        num: '3%',
        unit: '5.5%',
        subUnit: '14%',
        marks: '4%',
        section: `${perSection.toFixed(2)}%`,
      };
    }
    const fixedTotal = 29; // # (2.5%) + UNIT (4.5%) + SUB UNIT (18%) + M (4%)
    const perSection = (100 - fixedTotal) / count; // ~14.2% each for 5 columns
    return {
      num: '2.5%',
      unit: '4.5%',
      subUnit: '18%',
      marks: '4%',
      section: `${perSection.toFixed(2)}%`,
    };
  }, [sections.length, isMobileDevice]);

  const validation = useMemo(() => {
    try {
      return validateBlueprint(blueprint, paperType, curriculum);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'தெரியாத validation பிழை';
      return failedValidation(
        blueprint.items.reduce((sum, item) => sum + (Number(item.totalMarks) || 0), 0),
        'VALIDATION_UNEXPECTED',
        'Matrix validation-ஐ முடிக்க முடியவில்லை.',
        `காரணம்: ${reason}. Configuration மற்றும் blueprint தரவை சரிபார்க்கவும்.`,
      );
    }
  }, [blueprint, paperType, curriculum]);

  const getMissingDiscourseLabels = useCallback((): string[] => {
    const missing: string[] = [];
    const qMap = computeQuestionNumbersMap(blueprint.items, sections, curriculum, paperType);
    const sorted = sortBlueprintItems(blueprint.items, curriculum, paperType);
    sorted.forEach(item => {
      const qLabel = qMap.get(item.id) || `Q# ${item.qNo || ''}`.trim();
      const availableA = getDiscoursesForBlueprintItem(effectiveDiscourses, blueprint.subject, item.marksPerQuestion, item.itemFormat);
      if (availableA.length > 0 && !String(item.discourseId || '').trim()) {
        missing.push(`${qLabel} (${item.marksPerQuestion}M)`);
      }
      if (item.hasInternalChoice) {
        const marksB = item.marksPerQuestionB ?? item.marksPerQuestion;
        const fmtB = item.itemFormatB || item.itemFormat;
        const availableB = getDiscoursesForBlueprintItem(effectiveDiscourses, blueprint.subject, marksB, fmtB);
        if (availableB.length > 0 && !String(item.discourseIdB || '').trim()) {
          missing.push(`${qLabel} (OR - ஆ, ${marksB}M)`);
        }
      }
    });
    return missing;
  }, [blueprint.items, blueprint.subject, sections, curriculum, paperType, effectiveDiscourses]);

  const handleValidatedSave = async () => {
    const missingDiscourses = getMissingDiscourseLabels();
    if (missingDiscourses.length > 0) {
      await Swal.fire({
        title: 'டிஸ்கோர்ஸ் (Discourse) இல்லை',
        html: `<div style="text-align:left;font-size:13px;line-height:1.6;"><p style="margin-bottom:8px;">கீழ்க்காணும் வினாவில் டிஸ்கோர்ஸ் கொடுக்கப்படவில்லை. எனவே அதை அப்டேட் செய்யவும்:</p><ul style="margin:0;padding-left:18px;font-weight:700;color:#b91c1c;">${missingDiscourses.map(lbl => `<li>${lbl}</li>`).join('')}</ul></div>`,
        icon: 'warning',
        confirmButtonText: 'சரி'
      });
      return;
    }
    const blockers = validation.errors.filter(isStrictUnitWeightageError);
    const reviewItems = validation.errors.filter(error => error.type !== 'info' && !isStrictUnitWeightageError(error));
    if (blockers.length > 0) {
      await showValidationAlert('சேமிக்க முடியவில்லை — Unit Weightage சரிசெய்யவும்', [...blockers, ...reviewItems], 'error');
      return;
    }
    if (!onSave) return;
    if (reviewItems.length > 0) await showValidationAlert('மற்ற validation குறிப்புகள் — சேமிக்கலாம்', reviewItems, 'warning');
    try {
      await onSave();
      setHasSavedLocally(true);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'தெரியாத சேமிப்பு பிழை';
      await Swal.fire({ title: 'சேமிக்க முடியவில்லை', text: `காரணம்: ${reason}`, icon: 'error', confirmButtonText: 'சரி' });
    }
  };

  const handleValidatedConfirm = async () => {
    const missingDiscourses = getMissingDiscourseLabels();
    if (missingDiscourses.length > 0) {
      await Swal.fire({
        title: 'டிஸ்கோர்ஸ் (Discourse) இல்லை',
        html: `<div style="text-align:left;font-size:13px;line-height:1.6;"><p style="margin-bottom:8px;">கீழ்க்காணும் வினாவில் டிஸ்கோர்ஸ் கொடுக்கப்படவில்லை. எனவே அதை அப்டேட் செய்யவும்:</p><ul style="margin:0;padding-left:18px;font-weight:700;color:#b91c1c;">${missingDiscourses.map(lbl => `<li>${lbl}</li>`).join('')}</ul></div>`,
        icon: 'warning',
        confirmButtonText: 'சரி'
      });
      return;
    }
    const blockers = validation.errors.filter(isStrictUnitWeightageError);
    const reviewItems = validation.errors.filter(error => error.type !== 'info' && !isStrictUnitWeightageError(error));
    if (blockers.length > 0) {
      await showValidationAlert('உறுதிப்படுத்த முடியவில்லை — Unit Weightage சரிசெய்யவும்', [...blockers, ...reviewItems], 'error');
      return;
    }
    if (!onConfirm) return;
    if (reviewItems.length > 0) await showValidationAlert('மற்ற validation குறிப்புகள் — உறுதிப்படுத்தலாம்', reviewItems, 'warning');
    try {
      await onConfirm();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'தெரியாத உறுதிப்படுத்தல் பிழை';
      await Swal.fire({ title: 'உறுதிப்படுத்த முடியவில்லை', text: `காரணம்: ${reason}`, icon: 'error', confirmButtonText: 'சரி' });
    }
  };

  const sortedItemsForLog = useMemo(
    () => sortBlueprintItems(blueprint.items, curriculum, paperType),
    [blueprint.items, curriculum, paperType]
  );

  const questionNumbersMap = useMemo(
    () => computeQuestionNumbersMap(blueprint.items, sections, curriculum, paperType),
    [blueprint.items, sections, curriculum, paperType]
  );

  React.useEffect(() => {
    if (readOnly) return;
    blueprint.items.forEach(item => {
      const patch = sanitizeBlueprintItem(item);
      if (Object.keys(patch).length > 0) {
        onUpdateItem(item.id, patch);
      }
    });
  }, [blueprint.items, onUpdateItem, readOnly]);

  // ── Desktop Drag Handlers ───────────────────────────────────────────────────
  const handleDragStart = useCallback((e: React.DragEvent, item: BlueprintItem, isOptionB: boolean = false) => {
    if (readOnly) return;
    e.dataTransfer.setData('text/plain', item.id);
    e.dataTransfer.setData('isOptionB', isOptionB ? 'true' : 'false');
    e.dataTransfer.effectAllowed = 'move';
    setDraggingItemId(isOptionB ? `${item.id}:b` : item.id);
    setDraggingSectionId(item.sectionId);
  }, [readOnly]);

  const handleDragEnd = useCallback(() => {
    setDraggingItemId(null);
    setDraggingSectionId(null);
    setDropTarget(null);
    setTouchGhost(null);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, targetSectionId?: string) => {
    if (readOnly) return;
    // Allow vertical movement within the same mark section only; block horizontal cross-mark drops
    if (draggingSectionId && targetSectionId && draggingSectionId !== targetSectionId) {
      e.dataTransfer.dropEffect = 'none';
      setDropTarget(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }, [readOnly, draggingSectionId]);

  const executeItemDrop = useCallback((itemId: string, isOptionB: boolean, unitId: string, subUnitId: string, sectionId: string) => {
    if (readOnly || !itemId) return;
    const item = blueprint.items.find(i => i.id === itemId);
    if (!item) return;

    // Strictly prevent horizontal movement across mark columns: snap back to original position
    if (item.sectionId && item.sectionId !== sectionId) {
      return;
    }

    const dropCheck = validateMatrixDrop({
      item,
      isOptionB,
      targetUnitId: unitId,
      targetSectionId: sectionId,
      sections,
      allItems: blueprint.items,
    });

    if (!dropCheck.allowed) {
      Swal.fire({
        title: dropCheck.title || 'மாற்ற முடியாது!',
        html: `<div style="text-align:left;font-size:13px;line-height:1.5;"><p>${dropCheck.message}</p>${dropCheck.strategyTip ? `<p style="margin-top:8px;padding:8px;border-radius:8px;background:#eef2ff;color:#3730a3;"><strong>💡 உத்தி:</strong> ${dropCheck.strategyTip}</p>` : ''}</div>`,
        icon: 'warning',
        confirmButtonColor: '#4f46e5',
        confirmButtonText: 'சரி',
        customClass: { title: 'swal-tau-urai-title', htmlContainer: 'swal-tau-paalai-content' }
      });
      return;
    }

    if (isOptionB) {
      onUpdateItem(itemId, { unitIdB: unitId, subUnitIdB: subUnitId });
    } else {
      onMoveItem(itemId, unitId, sectionId, subUnitId);
    }
  }, [readOnly, blueprint.items, sections, curriculum, onUpdateItem, onMoveItem]);

  const handleDrop = useCallback((e: React.DragEvent, unitId: string, subUnitId: string, sectionId: string) => {
    if (readOnly) return;
    e.preventDefault();
    const itemId = e.dataTransfer.getData('text/plain');
    const isOptionB = e.dataTransfer.getData('isOptionB') === 'true';
    setDropTarget(null);
    setDraggingItemId(null);
    setDraggingSectionId(null);
    executeItemDrop(itemId, isOptionB, unitId, subUnitId, sectionId);
  }, [readOnly, executeItemDrop]);

  // ── Enhanced Mobile Drag (Instant on Handle, Snappy 180ms Hold on Card) ─────
  const handleTouchPointerDown = useCallback((e: React.PointerEvent, item: BlueprintItem, isOptionB = false, immediate = false) => {
    if (readOnly) return;
    if (e.pointerType !== 'touch' && !immediate) return;
    if (touchDragRef.current?.timerId) window.clearTimeout(touchDragRef.current.timerId);

    const qLabel = `${item.qNo || questionNumbersMap.get(item.id) || `${item.questionCount}Q`}${isOptionB ? ' (ஆ)' : ''} · ${formatMatrixMark(item.totalMarks)}M`;
    const entry: NonNullable<typeof touchDragRef.current> = {
      itemId: item.id,
      sectionId: item.sectionId,
      isOptionB,
      label: qLabel,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      moved: false,
      activated: false,
    };

    const activateDrag = () => {
      if (touchDragRef.current !== entry) return;
      entry.activated = true;
      setDraggingItemId(isOptionB ? `${item.id}:b` : item.id);
      setDraggingSectionId(item.sectionId);
      setTouchGhost({ x: entry.startX, y: entry.currentY, label: entry.label, isOptionB });
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(25); } catch {}
      }
    };

    touchDragRef.current = entry;

    if (immediate) {
      activateDrag();
    } else {
      entry.timerId = window.setTimeout(() => {
        if (!entry.moved) activateDrag();
      }, 180);
    }
  }, [readOnly, questionNumbersMap]);

  const handleTouchPointerUp = useCallback((e: React.PointerEvent, item: BlueprintItem, isOptionB = false, onDoubleTap?: () => void) => {
    if (e.pointerType !== 'touch') return;
    const drag = touchDragRef.current;
    const wasDragging = drag && (drag.activated || drag.moved);

    if (drag?.timerId) window.clearTimeout(drag.timerId);

    if (!wasDragging) {
      const key = isOptionB ? `${item.id}:b` : item.id;
      const now = Date.now();
      const lastTap = lastTapMapRef.current[key] || 0;
      if (now - lastTap < 360) {
        lastTapMapRef.current[key] = 0;
        onDoubleTap?.();
      } else {
        lastTapMapRef.current[key] = now;
      }
    }
  }, []);

  React.useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const drag = touchDragRef.current;
      if (!drag) return;
      drag.currentX = event.clientX;
      drag.currentY = event.clientY;
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);

      if (!drag.activated) {
        if (distance > 14) {
          if (drag.timerId) window.clearTimeout(drag.timerId);
          touchDragRef.current = null;
        }
        return;
      }

      drag.moved = true;
      if (event.cancelable) event.preventDefault();

      setTouchGhost({
        x: drag.startX,
        y: event.clientY,
        label: drag.label,
        isOptionB: drag.isOptionB,
      });

      const edgeThreshold = 52;
      const scrollStep = 12;
      if (event.clientY < edgeThreshold) {
        window.scrollBy(0, -scrollStep);
      } else if (event.clientY > window.innerHeight - edgeThreshold) {
        window.scrollBy(0, scrollStep);
      }

      const cell = document.elementFromPoint(drag.startX, event.clientY)?.closest<HTMLElement>('[data-matrix-cell]');
      const cellKey = cell?.dataset.matrixCell || null;
      const cellSectionId = cellKey ? cellKey.split(':')[2] : null;
      setDropTarget(cellKey && cellSectionId === drag.sectionId ? cellKey : null);
    };

    const finishTouchDrag = (event: PointerEvent) => {
      const drag = touchDragRef.current;
      if (!drag) return;
      if (drag.timerId) window.clearTimeout(drag.timerId);
      touchDragRef.current = null;

      if (drag.activated && drag.moved) {
        const cell = document.elementFromPoint(drag.startX, event.clientY)?.closest<HTMLElement>('[data-matrix-cell]');
        const [unitId, subUnitId, sectionId] = (cell?.dataset.matrixCell || '').split(':');
        if (unitId && subUnitId && sectionId && sectionId === drag.sectionId) {
          executeItemDrop(drag.itemId, drag.isOptionB, unitId, subUnitId, sectionId);
        }
      }
      setDraggingItemId(null);
      setDraggingSectionId(null);
      setDropTarget(null);
      setTouchGhost(null);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', finishTouchDrag);
    window.addEventListener('pointercancel', finishTouchDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishTouchDrag);
      window.removeEventListener('pointercancel', finishTouchDrag);
      if (touchDragRef.current?.timerId) window.clearTimeout(touchDragRef.current.timerId);
    };
  }, [executeItemDrop]);

  // ── Cell Helpers ─────────────────────────────────────────────────────────────
  const getCellItems = useCallback((unitId: string, subUnitId: string, sectionId: string): BlueprintItem[] =>
    blueprint.items.filter(i => i.unitId === unitId && i.subUnitId === subUnitId && i.sectionId === sectionId),
    [blueprint.items]);

  const getOptionBItems = useCallback((unitId: string, subUnitId: string, sectionId: string): BlueprintItem[] =>
    blueprint.items.filter(i =>
      i.hasInternalChoice &&
      i.unitIdB === unitId &&
      i.subUnitIdB === subUnitId &&
      i.sectionId === sectionId &&
      !(i.unitId === unitId && i.subUnitId === subUnitId)
    ),
    [blueprint.items]);

  const getSubUnitTotal = useCallback((unitId: string, subUnitId: string): number =>
    blueprint.items.filter(i => i.unitId === unitId && i.subUnitId === subUnitId)
      .reduce((acc, i) => acc + i.totalMarks, 0),
    [blueprint.items]);

  const getUnitTotal = useCallback((unitId: string): number =>
    blueprint.items.filter(i => i.unitId === unitId)
      .reduce((acc, i) => acc + i.totalMarks, 0),
    [blueprint.items]);

  const hasMissingBlueprintQuestions = useMemo(() => {
    if (validation.grandTotal < blueprint.totalMarks) return true;
    return sections.some(s => {
      const count = blueprint.items
        .filter(i => i.sectionId === s.id)
        .reduce((acc, i) => acc + i.questionCount, 0);
      return count < s.count;
    });
  }, [validation.grandTotal, blueprint.totalMarks, blueprint.items, sections]);

  const getSubUnitPercent = useCallback((unitId: string, subUnitId: string): number => {
    const t = getSubUnitTotal(unitId, subUnitId);
    return blueprint.totalMarks > 0 ? Math.round((t / blueprint.totalMarks) * 100) : 0;
  }, [getSubUnitTotal, blueprint.totalMarks]);

  const [highlightedSubUnitId, setHighlightedSubUnitId] = useState<string | null>(null);
  const highlightTimer = useRef<number | null>(null);

  const handleHighlightSubUnit = useCallback((subUnitId: string) => {
    setHighlightedSubUnitId(subUnitId);
    window.requestAnimationFrame(() => {
      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(subUnitId) : subUnitId;
      const row = document.querySelector(`[data-subunit-row="${escaped}"]`);
      if (row instanceof HTMLElement) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
    });
  }, []);

  useEffect(() => {
    if (!highlightedSubUnitId) return;
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => {
      setHighlightedSubUnitId(null);
      highlightTimer.current = null;
    }, 4000);
    return () => {
      if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    };
  }, [highlightedSubUnitId]);

  const showFullSubUnitName = (unitName: string, subUnitName: string) => {
    Swal.fire({
      toast: true,
      position: 'top',
      icon: 'info',
      title: subUnitName,
      text: unitName,
      showConfirmButton: false,
      timer: 2200,
    });
  };

  return (
    <div ref={rootWrapperRef} className="bm-dark-scope flex flex-col space-y-2 sm:space-y-3 text-black dark:text-slate-100 w-full min-w-0">
      {/* Floating Ghost Indicator during Touch Drag */}
      {touchGhost && createPortal(
        <div
          style={{
            position: 'fixed',
            left: touchGhost.x,
            top: touchGhost.y - 34,
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            zIndex: 9999,
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full shadow-2xl border-2 text-xs font-extrabold tracking-wide ${
            touchGhost.isOptionB
              ? 'bg-fuchsia-600 text-white border-fuchsia-200'
              : 'bg-indigo-600 text-white border-indigo-200'
          }`}
        >
          <Move size={13} />
          <span>{touchGhost.label}</span>
        </div>,
        document.body
      )}

      <SummaryBar
        result={validation}
        readOnly={readOnly}
        isAdmin={isAdmin}
        isConfirmed={blueprint.isConfirmed}
        isBlueprintSaved={isBlueprintSaved}
        onRegenerate={onRegenerate}
        onConfirm={onConfirm ? handleValidatedConfirm : undefined}
        onSave={onSave ? handleValidatedSave : undefined}
        onOpenLog={() => setShowLogModal(true)}
        onBack={onBack}
        isSaving={isSaving}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={historyPastRef.current.length > 0}
        canRedo={historyFutureRef.current.length > 0}
      />

      {/* Matrix + Validation Side-by-Side */}
      <div className="flex flex-col xl:flex-row gap-3 items-start w-full">
        {/* Left: Fit-to-Screen One-Look Matrix Table + Collapsible Summaries */}
        <div className="w-full xl:flex-1 flex flex-col gap-3 min-w-0">
          {isCompactMobile ? (
            <div className="w-full border border-slate-200/90 rounded-2xl bg-white shadow-sm overflow-hidden">
              <div
                className="w-full overflow-x-auto custom-scrollbar bg-white"
                style={{ WebkitOverflowScrolling: 'touch' }}
                id="matrix-scroll-container"
              >
                <table
                  className="border-separate border-spacing-0 table-fixed text-[10px]"
                  style={{ width: `calc(138px + (${sections.length} * 112px))` }}
                >
                  <thead>
                    <tr className="bg-slate-900 text-white">
                      <th
                        className="sticky left-0 top-0 z-30 bg-slate-900 text-white text-left pl-1.5 pr-1 py-1 text-[8.5px] font-bold border-r border-b border-slate-700 shadow-[2px_0_6px_rgba(15,23,42,0.25)]"
                        style={{ width: '138px', minWidth: '138px', maxWidth: '138px' }}
                      >
                        UNIT / SUB UNIT
                      </th>
                      {sections.map(s => (
                        <th
                          key={s.id}
                          className="sticky top-0 z-20 bg-slate-900 text-white text-center py-1 px-1 border-r border-b border-slate-700"
                          style={{ width: '112px', minWidth: '112px', maxWidth: '112px' }}
                        >
                          <div className="font-black text-[11px] leading-tight">{s.marks}M</div>
                          <div className="text-[9px] text-slate-300 font-medium leading-tight">
                            {s.count}Q{s.optionCount > 0 ? <span className="text-purple-300 ml-1">· OR:{s.optionCount}</span> : ''}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {curriculum.units.map(unit => {
                      const unitPct = validation.analytics.unitTargets.find(target => target.unitId === unit.id)?.pct ?? 0;
                      const unitTotal = getUnitTotal(unit.id);
                      return (
                        <React.Fragment key={unit.id}>
                          {/* Horizontal 1-Line Unit Header Row */}
                          <tr
                            className="bg-indigo-50 dark:bg-[#232942]"
                            onClick={() => showFullSubUnitName(`Unit ${unit.unitNumber} (${unitPct}%)`, unit.name)}
                          >
                            <td
                              className="sticky left-0 z-10 bg-indigo-50 dark:bg-[#232942] border-t-[1.5px] border-b border-indigo-200 dark:border-indigo-700/60 px-1.5 py-0.5 shadow-[2px_0_5px_rgba(15,23,42,0.08)] cursor-pointer overflow-hidden"
                              style={{ width: '138px', minWidth: '138px', maxWidth: '138px', overflow: 'hidden' }}
                              title={`${unit.unitNumber}. ${unit.name} (${unitPct}%)`}
                            >
                              <div className="flex items-center justify-between gap-1 w-full overflow-hidden">
                                <span
                                  className="font-bold text-indigo-950 dark:text-white leading-tight whitespace-nowrap overflow-hidden text-ellipsis block flex-1 min-w-0 tamil-font"
                                  style={{ fontSize: '13px' }}
                                >
                                  {unit.unitNumber}. {unit.name}
                                </span>
                                <span
                                  className="font-bold text-red-700 bg-red-100 border border-red-200 dark:text-rose-200 dark:bg-rose-950/80 dark:border-rose-700/60 rounded px-1 leading-4 shrink-0"
                                  style={{ fontSize: '9.5px' }}
                                >
                                  {unitPct}%
                                </span>
                              </div>
                            </td>
                            {sections.map(s => (
                              <td
                                key={`u-hdr-${unit.id}-${s.id}`}
                                className="bg-indigo-50/70 dark:bg-[#232942]/80 border-t-[1.5px] border-b border-r border-indigo-100 dark:border-slate-700"
                              />
                            ))}
                          </tr>

                          {/* Sub-Unit Rows */}
                          {unit.subUnits.map(subUnit => {
                            const subTotal = getSubUnitTotal(unit.id, subUnit.id);
                            const subPct = getSubUnitPercent(unit.id, subUnit.id);
                            return (
                              <tr
                                key={subUnit.id}
                                data-subunit-row={subUnit.id}
                                className={highlightedSubUnitId === subUnit.id ? 'bg-amber-100/90 dark:bg-amber-950/60' : 'bg-white dark:bg-[#1f242d]'}
                              >
                                <td
                                  className={`sticky left-0 z-10 border-b border-r border-slate-200 dark:border-slate-700 px-1.5 py-1 align-middle shadow-[2px_0_5px_rgba(15,23,42,0.08)] cursor-pointer overflow-hidden ${
                                    highlightedSubUnitId === subUnit.id ? 'bg-amber-100 dark:bg-amber-950/90' : 'bg-white dark:bg-[#1f242d]'
                                  }`}
                                  style={{ width: '138px', minWidth: '138px', maxWidth: '138px', overflow: 'hidden' }}
                                  title={`${subUnit.name} (${subTotal}M · ${subPct}%)`}
                                  onClick={() => showFullSubUnitName(unit.name, subUnit.name)}
                                >
                                  <div className="flex flex-col justify-center gap-1 w-full min-w-0 overflow-hidden">
                                    <span
                                      className="font-semibold text-slate-900 dark:text-slate-100 leading-tight whitespace-nowrap overflow-hidden text-ellipsis block w-full tamil-font"
                                      style={{ fontSize: '13px' }}
                                    >
                                      {subUnit.name}
                                    </span>
                                    <div className="flex items-center justify-between leading-none w-full" style={{ fontSize: '9.5px' }}>
                                      <span className="font-bold text-slate-800 dark:text-slate-200">{subTotal > 0 ? `${subTotal}M` : '–'}</span>
                                      {subTotal > 0 && <span className="font-bold text-red-600 dark:text-rose-300">{subPct}%</span>}
                                    </div>
                                  </div>
                                </td>

                                {sections.map(section => {
                                  const cellItems = getCellItems(unit.id, subUnit.id, section.id);
                                  const optionBItems = getOptionBItems(unit.id, subUnit.id, section.id);
                                  const cellKey = `${unit.id}:${subUnit.id}:${section.id}`;
                                  const isDropActive = dropTarget === cellKey;
                                  return (
                                    <td
                                      key={section.id}
                                      data-matrix-cell={cellKey}
                                      className={`border-b border-r border-slate-200 p-1 align-top transition-colors ${
                                        isDropActive && (!draggingSectionId || draggingSectionId === section.id)
                                          ? 'bg-indigo-100/90 ring-2 ring-inset ring-indigo-500'
                                          : draggingItemId && draggingSectionId === section.id
                                            ? 'bg-indigo-50/30'
                                            : ''
                                      }`}
                                      onDragOver={e => {
                                        handleDragOver(e, section.id);
                                        if (!draggingSectionId || draggingSectionId === section.id) {
                                          setDropTarget(cellKey);
                                        }
                                      }}
                                      onDragLeave={() => setDropTarget(current => (current === cellKey ? null : current))}
                                      onDrop={e => handleDrop(e, unit.id, subUnit.id, section.id)}
                                    >
                                      <div className="space-y-1 min-h-[26px] flex flex-col justify-between">
                                        <div className="space-y-1">
                                          {cellItems.map(item => {
                                            const usedInSection = blueprint.items
                                              .filter(i => i.sectionId === section.id && i.hasInternalChoice)
                                              .reduce((acc, i) => acc + (i.questionCount || 1), 0);
                                            const isChoiceDisabled =
                                              item.marksPerQuestion <= 2 ||
                                              (!item.hasInternalChoice && (
                                                section.optionCount > 0
                                                  ? usedInSection >= section.optionCount
                                                  : blueprint.items.some(i => i.marksPerQuestion === item.marksPerQuestion && i.hasInternalChoice)
                                              ));
                                            return (
                                              <div key={item.id} className="relative">
                                                <ItemCard
                                                  item={item}
                                                  blueprintSubject={blueprint.subject}
                                                  curriculum={curriculum}
                                                  discourses={effectiveDiscourses}
                                                  onTouchPointerDown={handleTouchPointerDown}
                                                  onTouchPointerUp={handleTouchPointerUp}
                                                  mobileGestures={mobileGestures}
                                                  readOnly={readOnly}
                                                  isEditing={editingItemId === item.id}
                                                  isActive={activeOptionGroupId === item.id}
                                                  isDragging={draggingItemId === item.id}
                                                  qNumber={questionNumbersMap.get(item.id)}
                                                  internalChoiceDisabled={isChoiceDisabled}
                                                  onEdit={() => setEditingItemId(item.id)}
                                                  onClose={() => setEditingItemId(null)}
                                                  onToggleActive={() => setActiveOptionGroupId(prev => (prev === item.id ? null : item.id))}
                                                  onUpdate={onUpdateItem}
                                                  onMoveItem={onMoveItem}
                                                  onRemove={onRemoveItem}
                                                  onDragStart={handleDragStart}
                                                  onDragEnd={handleDragEnd}
                                                />
                                              </div>
                                            );
                                          })}
                                          {optionBItems.map(item => (
                                            <div key={`${item.id}-option-b`} className="relative">
                                              <ItemCard
                                                item={item}
                                                blueprintSubject={blueprint.subject}
                                                curriculum={curriculum}
                                                discourses={effectiveDiscourses}
                                                onTouchPointerDown={handleTouchPointerDown}
                                                onTouchPointerUp={handleTouchPointerUp}
                                                mobileGestures={mobileGestures}
                                                readOnly={readOnly}
                                                isEditing={editingOptionBId === item.id}
                                                isActive={activeOptionGroupId === item.id}
                                                isDragging={draggingItemId === `${item.id}:b`}
                                                renderAsOptionB
                                                qNumber={questionNumbersMap.get(item.id)}
                                                onEdit={() => setEditingOptionBId(item.id)}
                                                onClose={() => setEditingOptionBId(null)}
                                                onToggleActive={() => setActiveOptionGroupId(prev => (prev === item.id ? null : item.id))}
                                                onUpdate={onUpdateItem}
                                                onMoveItem={onMoveItem}
                                                onRemove={onRemoveItem}
                                                onDragStart={handleDragStart}
                                                onDragEnd={handleDragEnd}
                                              />
                                            </div>
                                          ))}
                                        </div>
                                        {!readOnly && hasMissingBlueprintQuestions && (
                                          <button
                                            type="button"
                                            onClick={() => onAddItem?.(unit.id, subUnit.id, section.id)}
                                            className="w-full text-[10px] leading-none py-0.5 text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 border border-dashed border-transparent hover:border-indigo-300 rounded transition-all opacity-50"
                                            title="வினா சேர்க்கவும்"
                                          >
                                            +
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}

                          {/* Unit Total Row */}
                          <tr className="bg-slate-50 dark:bg-slate-800/80 text-indigo-700 dark:text-indigo-200 font-bold text-[10px]">
                            <td
                              className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-800 border-b-[1.5px] border-r border-slate-300 dark:border-slate-700 px-1.5 py-0.5 shadow-[2px_0_5px_rgba(15,23,42,0.08)]"
                              style={{ width: '138px', minWidth: '138px', maxWidth: '138px' }}
                            >
                              <div className="flex items-center justify-between text-slate-700 dark:text-slate-200 text-[8px]">
                                <span>U{unit.unitNumber} Total</span>
                                <span className="bg-amber-400 text-slate-900 rounded px-1 py-0.5 font-extrabold text-[8px] leading-none">
                                  {unitTotal}M
                                </span>
                              </div>
                            </td>
                            {sections.map(s => {
                              const count = blueprint.items
                                .filter(i => i.unitId === unit.id && i.sectionId === s.id)
                                .reduce((acc, i) => acc + i.questionCount, 0);
                              return (
                                <td key={`u-tot-${unit.id}-${s.id}`} className="border-b-[1.5px] border-r border-slate-300 text-center py-0.5">
                                  {count || '–'}
                                </td>
                              );
                            })}
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>

                  <tfoot>
                    <tr className="bg-slate-900 text-white font-bold text-[10.5px]">
                      <td
                        className="sticky left-0 bottom-0 z-30 bg-slate-900 text-left pl-2 pr-1 py-1.5 border-r border-slate-700 shadow-[2px_0_6px_rgba(15,23,42,0.25)]"
                        style={{ width: '138px', minWidth: '138px', maxWidth: '138px' }}
                      >
                        TOTAL{' '}
                        <span className={`inline-block rounded px-1.5 py-0.5 ml-1 text-[10.5px] text-white ${validation.grandTotal === blueprint.totalMarks ? 'bg-green-600' : 'bg-red-600'}`}>
                          {validation.grandTotal}M
                        </span>
                      </td>
                      {sections.map(s => {
                        const secItems = blueprint.items.filter(i => i.sectionId === s.id);
                        const total = secItems.reduce((acc, i) => acc + i.questionCount, 0);
                        return (
                          <td key={`m-agg-${s.id}`} className="sticky bottom-0 z-20 bg-slate-900 text-center py-1.5 px-1 border-r border-slate-700">
                            {total}Q
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : (
          <div
            className="w-full overflow-x-auto overflow-y-auto max-h-[75vh] border border-slate-200/90 rounded-2xl bg-white shadow-sm custom-scrollbar"
            id="matrix-scroll-container"
          >
            <table className={`w-full ${isMobileDevice && isPortrait ? 'min-w-[520px]' : ''} text-[10px] border-collapse border border-slate-300 table-fixed`}>
              <colgroup>
                <col style={{ width: columnWidths.num }} />
                <col style={{ width: columnWidths.unit }} />
                <col style={{ width: columnWidths.subUnit }} />
                <col style={{ width: columnWidths.marks }} />
                {sections.map(s => (
                  <col key={s.id} style={{ width: columnWidths.section }} />
                ))}
              </colgroup>

              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="sticky top-0 z-20 bg-slate-900 border border-slate-700 p-0.5 sm:p-1 text-center text-[8px] sm:text-[10px]">#</th>
                  <th className="sticky top-0 z-20 bg-slate-900 border border-slate-700 p-0.5 sm:p-1 text-center text-[8px] sm:text-[9px]">UNIT</th>
                  <th className="sticky top-0 z-20 bg-slate-900 border border-slate-700 p-0.5 sm:p-1 text-left text-[8px] sm:text-[10px] truncate">SUB UNIT</th>
                  <th className="sticky top-0 z-20 border border-slate-700 p-0.5 sm:p-1 text-center bg-amber-500 text-black font-black text-[9px] sm:text-[10px]">M</th>
                  {sections.map(s => (
                    <th key={s.id} className="sticky top-0 z-20 bg-slate-900 border border-slate-700 p-0.5 sm:p-1 text-center">
                      <div className="font-black text-[9px] sm:text-[11px] leading-tight">{s.marks}M</div>
                      <div className="text-[7px] sm:text-[8px] text-slate-300 font-semibold leading-tight">
                        ({s.count}Q){s.optionCount > 0 ? <span className="text-purple-300 ml-0.5">OR:{s.optionCount}</span> : ''}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {curriculum.units.map(unit => {
                  const unitPct = validation.analytics.unitTargets.find(target => target.unitId === unit.id)?.pct ?? 0;
                  const unitTotal = getUnitTotal(unit.id);
                  return (
                    <React.Fragment key={unit.id}>
                      {unit.subUnits.map((subUnit, sIdx) => {
                        const subTotal = getSubUnitTotal(unit.id, subUnit.id);
                        const subPct = getSubUnitPercent(unit.id, subUnit.id);
                        return (
                          <tr
                            key={subUnit.id}
                            data-subunit-row={subUnit.id}
                            className={`group/row transition-colors ${
                              highlightedSubUnitId === subUnit.id ? 'bg-amber-100/90 ring-2 ring-inset ring-amber-400' : 'hover:bg-slate-50/80'
                            }`}
                          >
                            {sIdx === 0 && (
                              <td
                                rowSpan={unit.subUnits.length}
                                className="border border-slate-200 dark:border-slate-700 p-0.5 text-center font-black text-slate-500 dark:text-slate-300 bg-slate-50/40 dark:bg-slate-800/50 align-middle text-[8px] sm:text-[10px]"
                              >
                                {unit.unitNumber}
                              </td>
                            )}
                            {sIdx === 0 && (
                              <td
                                rowSpan={unit.subUnits.length}
                                title={`${unit.name} (${unitPct}%)`}
                                onClick={() => showFullSubUnitName(`Unit ${unit.unitNumber} (${unitPct}%)`, unit.name)}
                                className="border border-slate-200 dark:border-slate-700 p-0.5 text-center bg-white dark:bg-[#1f242d] align-middle cursor-pointer overflow-hidden"
                              >
                                <div className="flex flex-col items-center justify-center gap-0.5 w-full overflow-hidden">
                                  <div className="font-bold sm:font-black text-indigo-800 dark:text-indigo-200 [writing-mode:vertical-rl] rotate-180 max-h-[76px] sm:max-h-[88px] overflow-hidden text-ellipsis whitespace-nowrap text-[9px] sm:text-[10.5px] leading-none tracking-tight">
                                    {unit.name}
                                  </div>
                                  <div className="[writing-mode:vertical-rl] rotate-180 text-[10px] sm:text-[11px] font-black text-red-700 bg-red-50 border border-red-200 dark:text-rose-200 dark:bg-rose-950/80 dark:border-rose-700/60 px-0.5 py-1 rounded leading-none shrink-0">
                                    {unitPct}%
                                  </div>
                                </div>
                              </td>
                            )}

                            {/* Sub-unit name: Resized compactly & clipped beyond 2 lines to preserve full mark grid space */}
                            <td
                              title={subUnit.name}
                              onClick={() => showFullSubUnitName(unit.name, subUnit.name)}
                              className="border border-slate-200 dark:border-slate-700 px-1 py-0.5 sm:p-1 align-middle bg-white/70 dark:bg-[#1f242d] cursor-pointer overflow-hidden"
                            >
                              <div className="flex flex-col gap-0.5 min-w-0">
                                <div
                                  className="text-slate-700 dark:text-slate-100 font-semibold !text-[12px] leading-[1.2] tamil-font overflow-hidden"
                                  style={{
                                    display: '-webkit-box',
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: 'vertical',
                                    maxHeight: '2.5em',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  {subUnit.name}
                                </div>
                                {subTotal > 0 && (
                                  <div className="flex items-center gap-1 w-full">
                                    <div className="flex-1 h-1 bg-indigo-100 dark:bg-slate-700 rounded-full overflow-hidden hidden sm:block">
                                      <div
                                        className="h-full bg-indigo-500 rounded-full"
                                        style={{ width: `${Math.min(subPct, 100)}%` }}
                                      />
                                    </div>
                                    <span className="text-[10px] sm:text-[11px] font-black px-1.5 py-0.5 rounded leading-tight shrink-0 text-red-700 bg-red-50 border border-red-200 dark:text-rose-200 dark:bg-rose-950/80 dark:border-rose-700/60">
                                      {subPct}%
                                    </span>
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* Sub-unit marks total */}
                            <td className="border border-slate-200 dark:border-slate-700 p-0.5 text-center font-black bg-amber-50/40 dark:bg-amber-950/30 text-slate-700 dark:text-amber-200 text-[9px] sm:text-[10px]">
                              {subTotal || '-'}
                            </td>

                            {/* 5 Mark Grid Cells */}
                            {sections.map(section => {
                              const cellItems = getCellItems(unit.id, subUnit.id, section.id);
                              const optionBItems = getOptionBItems(unit.id, subUnit.id, section.id);
                              const cellKey = `${unit.id}:${subUnit.id}:${section.id}`;
                              const isDropActive = dropTarget === cellKey;
                              return (
                                <td
                                  key={section.id}
                                  data-matrix-cell={cellKey}
                                  className={`border border-slate-200 p-0.5 align-top relative group/cell transition-colors ${
                                    isDropActive && (!draggingSectionId || draggingSectionId === section.id)
                                      ? 'bg-indigo-100/90 ring-2 ring-inset ring-indigo-500'
                                      : draggingItemId && draggingSectionId === section.id
                                        ? 'hover:bg-indigo-50/50 bg-indigo-50/20'
                                        : ''
                                  }`}
                                  onDragOver={e => {
                                    handleDragOver(e, section.id);
                                    if (!draggingSectionId || draggingSectionId === section.id) {
                                      setDropTarget(cellKey);
                                    }
                                  }}
                                  onDragLeave={() => setDropTarget(current => (current === cellKey ? null : current))}
                                  onDrop={e => handleDrop(e, unit.id, subUnit.id, section.id)}
                                >
                                  <div className="space-y-1 relative min-h-[2rem] h-full flex flex-col justify-between">
                                    <div className="space-y-1">
                                      {cellItems.map(item => {
                                        const usedInSection = blueprint.items
                                          .filter(i => i.sectionId === section.id && i.hasInternalChoice)
                                          .reduce((acc, i) => acc + (i.questionCount || 1), 0);
                                        const isChoiceDisabled =
                                          item.marksPerQuestion <= 2 ||
                                          (!item.hasInternalChoice && (
                                            section.optionCount > 0
                                              ? usedInSection >= section.optionCount
                                              : blueprint.items.some(i => i.marksPerQuestion === item.marksPerQuestion && i.hasInternalChoice)
                                          ));
                                        return (
                                        <div key={item.id} className="relative">
                                          <ItemCard
                                            item={item}
                                            blueprintSubject={blueprint.subject}
                                            curriculum={curriculum}
                                            discourses={effectiveDiscourses}
                                            onTouchPointerDown={handleTouchPointerDown}
                                            onTouchPointerUp={handleTouchPointerUp}
                                            mobileGestures={mobileGestures}
                                            readOnly={readOnly}
                                            isEditing={editingItemId === item.id}
                                            isActive={activeOptionGroupId === item.id}
                                            isDragging={draggingItemId === item.id}
                                            qNumber={questionNumbersMap.get(item.id)}
                                            internalChoiceDisabled={isChoiceDisabled}
                                            onEdit={() => setEditingItemId(item.id)}
                                            onClose={() => setEditingItemId(null)}
                                            onToggleActive={() => setActiveOptionGroupId(prev => (prev === item.id ? null : item.id))}
                                            onUpdate={onUpdateItem}
                                            onMoveItem={onMoveItem}
                                            onRemove={onRemoveItem}
                                            onDragStart={handleDragStart}
                                            onDragEnd={handleDragEnd}
                                          />
                                        </div>
                                        );
                                      })}
                                      {optionBItems.map(item => (
                                        <div key={`${item.id}-option-b`} className="relative">
                                          <ItemCard
                                            item={item}
                                            blueprintSubject={blueprint.subject}
                                            curriculum={curriculum}
                                            discourses={effectiveDiscourses}
                                            onTouchPointerDown={handleTouchPointerDown}
                                            onTouchPointerUp={handleTouchPointerUp}
                                            mobileGestures={mobileGestures}
                                            readOnly={readOnly}
                                            isEditing={editingOptionBId === item.id}
                                            isActive={activeOptionGroupId === item.id}
                                            isDragging={draggingItemId === `${item.id}:b`}
                                            renderAsOptionB
                                            qNumber={questionNumbersMap.get(item.id)}
                                            onEdit={() => setEditingOptionBId(item.id)}
                                            onClose={() => setEditingOptionBId(null)}
                                            onToggleActive={() => setActiveOptionGroupId(prev => (prev === item.id ? null : item.id))}
                                            onUpdate={onUpdateItem}
                                            onMoveItem={onMoveItem}
                                            onRemove={onRemoveItem}
                                            onDragStart={handleDragStart}
                                            onDragEnd={handleDragEnd}
                                          />
                                        </div>
                                      ))}
                                    </div>
                                    {!readOnly && hasMissingBlueprintQuestions && (
                                      <button
                                        type="button"
                                        onClick={() => onAddItem?.(unit.id, subUnit.id, section.id)}
                                        className="w-full text-[10px] leading-none py-0.5 text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 border border-dashed border-transparent hover:border-indigo-300 rounded transition-all opacity-40 lg:opacity-0 group-hover/cell:opacity-100"
                                        title="வினா சேர்க்கவும்"
                                      >
                                        +
                                      </button>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}

                      {/* Unit Total Row */}
                      <tr className="bg-indigo-50/70 dark:bg-[#232942] text-indigo-900 dark:text-indigo-100 font-black text-center text-[8.5px] sm:text-[9px]">
                        <td colSpan={3} className="border border-indigo-100 dark:border-slate-700 px-1.5 py-0.5 text-right uppercase tracking-wider italic opacity-75 dark:opacity-90">
                          Unit {unit.unitNumber} Total:
                        </td>
                        <td className="border border-indigo-100 dark:border-slate-700 p-0.5 bg-amber-400 text-black font-black">
                          {unitTotal}
                        </td>
                        {sections.map(s => {
                          const count = blueprint.items
                            .filter(i => i.unitId === unit.id && i.sectionId === s.id)
                            .reduce((acc, i) => acc + i.questionCount, 0);
                          return (
                            <td key={s.id} className="border border-indigo-100 dark:border-slate-700 p-0.5 text-indigo-600 dark:text-indigo-200">
                              {count || ''}
                            </td>
                          );
                        })}
                      </tr>
                    </React.Fragment>
                  );
                })}

                {/* Grand Total Row */}
                <tr className="bg-slate-900 text-white font-black text-center text-[9px] sm:text-[10px]">
                  <td colSpan={3} className="sticky bottom-0 z-20 bg-slate-900 border border-slate-700 px-2 py-1.5 text-right uppercase tracking-wider">
                    Aggregates ({validation.grandTime}m)
                  </td>
                  <td className={`sticky bottom-0 z-20 border border-slate-700 p-1 ${validation.grandTotal === blueprint.totalMarks ? 'bg-green-500' : 'bg-red-500'} text-white`}>
                    {validation.grandTotal}
                  </td>
                  {sections.map(s => {
                    const secItems = blueprint.items.filter(i => i.sectionId === s.id);
                    const total = secItems.reduce((acc, i) => acc + i.questionCount, 0);
                    const totalM = secItems.reduce((acc, i) => acc + i.totalMarks, 0);
                    const totalT = secItems.reduce((acc, i) => acc + (Number(i.time) || getDefaultQuestionTime(i.marksPerQuestion, i.questionCount)), 0);
                    return (
                      <td key={s.id} className="sticky bottom-0 z-20 bg-slate-900 border border-slate-700 p-1 align-middle">
                        <div className="text-[10px] sm:text-[11px] leading-tight">{total}</div>
                        <div className="text-[7px] sm:text-[8px] opacity-70 font-normal leading-tight">{totalM}M·{totalT}m</div>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
          )}

          <BlueprintSummaryTable blueprint={blueprint} validation={validation} />
          <AnalyticsPanel result={validation} />
        </div>

        {/* Right: Validation Panel */}
        <div className="w-full xl:w-64 shrink-0">
          <ValidationPanel
            result={validation}
            paperType={paperType}
            onAutoFill={onAutoFill}
            onHighlightSubUnit={handleHighlightSubUnit}
            onOpenGuide={() => setShowGuideModal(true)}
          />
        </div>
      </div>

      {/* Full-Screen Blueprint Guide & Validation Summary Modal */}
      {showGuideModal && (
        <div
          className="no-print fixed inset-0 z-[120] bg-slate-900/65 backdrop-blur-xs p-2 sm:p-3 flex items-center justify-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bp-guide-modal-title"
        >
          <div className="w-full h-full lg:max-w-xl lg:h-auto lg:max-h-[78vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            {/* Sticky Header */}
            <div className="px-4 sm:px-6 py-3.5 bg-gradient-to-r from-indigo-700 via-indigo-600 to-violet-600 text-white flex items-start sm:items-center justify-between gap-3 shrink-0">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <Info size={18} />
                </div>
                <div className="min-w-0">
                  <h2 id="bp-guide-modal-title" className="text-sm sm:text-base font-extrabold leading-snug">
                    வினாத்தாள் உருவாக்க வழிகாட்டி
                  </h2>
                  <p className="text-[11px] sm:text-xs text-indigo-100 mt-0.5 leading-snug">
                    துணைப்பாடப் பரவல், மதிப்பெண் பகிர்வு மற்றும் Validation விதிகள்
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseGuideModal}
                aria-label="மூடு"
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 bg-slate-50/60">
              {/* Highlight: Student-Centric Sub-Unit Distribution */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-2">
                <div className="flex items-center gap-2 text-emerald-900 font-extrabold text-sm">
                  <CheckCircle size={17} className="text-emerald-600 shrink-0" />
                  <span>துணைப்பாடங்கள் (Sub-units) பரவல் — அனைவருக்குமான சம வாய்ப்பு</span>
                </div>
                <p className="text-xs sm:text-sm text-emerald-950 leading-relaxed text-justify indent-6">
                  ஒவ்வொரு அலகிலும் பொதுவாக <strong>3 துணைப்பாடங்கள்</strong> இருக்கும். முடிந்தவரை <strong>3 பாடங்களையும் உள்ளடக்கும்படி</strong> வினாக்களைப் பகிர்ந்தளிக்கவும்.
                  மாணவர்கள் நாம் வினா எடுக்கும் குறிப்பிட்ட ஒரு பாடத்தை மட்டும் படித்திருக்க வேண்டும் என்ற கட்டாயம் இல்லை.
                  குறைந்த மதிப்பெண் கொண்ட வினாக்களையும் (1M, 2M) பிரித்து அனைத்துப் பாடங்களிலும் இடம்பெறச் செய்தால்,
                  தங்களுக்குப் பிடித்த தலைப்பில் படித்த <strong>அனைத்து மாணவர்களுக்கும்</strong> விடையளிக்கும் வாய்ப்பு கிடைத்து சிறந்த வினாத்தாள் உருவாகும்.
                </p>
              </div>

              {/* Practical Sub-unit Mark Distribution Tips (Not Errors) */}
              <div className="grid grid-cols-1 gap-3">
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-1.5">
                  <div className="text-xs sm:text-sm font-extrabold text-amber-900">
                    1) 4 மதிப்பெண் உள்ள அலகு — ஏன் ஒரு பாடம் 0M ஆகலாம்?
                  </div>
                  <p className="text-xs text-amber-950 leading-relaxed text-justify indent-6">
                    வினாத்தாள் மதிப்பெண் பிரிவுகள் <strong>1, 2, 3, 5, 6</strong> ஆகும். எனவே 4 மதிப்பெண்களை 3 பாடங்களுக்கும் சமமாகப் பிரிக்க முடியாது.
                    இரண்டு <strong>2M</strong> வினாக்கள் அமைத்தால் 4M முழுமையாகி ஒரு பாடம் <strong>0M</strong> ஆக இருக்கும் (அல்லது <strong>3M + 1M</strong> என அமைக்கலாம்).
                    இது <strong>பிழையாக (Error) கருதப்படாது</strong>.
                  </p>
                </div>

                <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 space-y-1.5">
                  <div className="text-xs sm:text-sm font-extrabold text-sky-900">
                    2) 2 மதிப்பெண் (5%) உள்ள அலகு — 1M வினாக்களின் பயன்
                  </div>
                  <p className="text-xs text-sky-950 leading-relaxed text-justify indent-6">
                    ஒரு அலகிற்கு <strong>2M (5%)</strong> மட்டும் இருந்தால், ஒரே ஒரு <strong>2M</strong> வினா எடுப்பதற்குப் பதிலாக இரண்டு <strong>1M</strong> வினாக்களாக அமைத்தால்
                    <strong> 2 துணைப்பாடங்களுக்கு</strong> வெயிட்டேஜ் பரவலாகக் கிடைக்கும். இதுவும் பிழையல்ல — முடிந்தவரை பரவலாக அமைப்பதற்கான அறிவுரை மட்டுமே.
                  </p>
                </div>
              </div>

              {/* Consolidated Validation & Rules Summary */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 shadow-xs">
                <div className="flex items-center gap-2 text-slate-900 font-extrabold text-sm border-b border-slate-100 pb-2">
                  <AlertTriangle size={16} className="text-indigo-600 shrink-0" />
                  <span>Blueprint Validation &amp; தரக்கட்டுப்பாட்டு விதிகள் (ஒருங்கிணைந்த சுருக்கம்)</span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-extrabold text-indigo-800">1. Admin Weightage &amp; ரேஞ்ச் (100%)</div>
                    <p className="text-slate-700 leading-relaxed text-justify indent-6">
                      Admin நிர்ணயித்த <strong>Min% – Max%</strong> வரம்பிற்குள் ஆசிரியர் வெயிட்டேஜை நெகிழ்வாக அமைக்கலாம் (மொத்தம் 100%).
                      ரேஞ்ச் இல்லாத அலகுகளுக்கு Admin-இன் நிலையான சதவீதமும், அனுமதிக்கப்பட்ட Section Combo-க்களும் பொருந்தும்.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-extrabold text-indigo-800">2. அறிவு நிலை (KL: 30% / 50% / 20%)</div>
                    <p className="text-slate-700 leading-relaxed text-justify indent-6">
                      <strong>எளிமை (Basic):</strong> 30%, <strong>சராசரி (Average):</strong> 50%, <strong>உயர்சிந்தனை (Profound):</strong> 20% என்ற விகிதத்தில்
                      மொத்த மதிப்பெண்ணிற்கு ஏற்ப வினாக்கள் பகிரப்பட வேண்டும்.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-extrabold text-indigo-800">3. OR (உள்விருப்ப வினா) விதிகள்</div>
                    <p className="text-slate-700 leading-relaxed text-justify indent-6">
                      ஒவ்வொரு Section-லும் தேவையான OR எண்ணிக்கை முழுமையடைய வேண்டும். Option A &amp; Option B இரண்டும்
                      <strong> ஒரே அலகில்</strong> இருக்க வேண்டும்; ஆனால் <strong>வெவ்வேறு அறிவு நிலைகளில் (KL)</strong> இருக்க வேண்டும்.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-extrabold text-indigo-800">4. SR1 / SR2 (10% வடிவ விதி)</div>
                    <p className="text-slate-700 leading-relaxed text-justify indent-6">
                      <strong>SR1 (MCI)</strong> மற்றும் <strong>SR2 (MI)</strong> வடிவ வினாக்களின் மொத்த மதிப்பெண் வினாத்தாளின் மொத்த மதிப்பெண்ணில்
                      சரியாக <strong>10%</strong> இருக்க வேண்டும்.
                    </p>
                  </div>

                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-1">
                    <div className="font-extrabold text-indigo-900">5. துணைப்பாட Alert நிலை</div>
                    <p className="text-indigo-950 leading-relaxed text-justify indent-6">
                      துணைப்பாடப் பகிர்வுகள் அனைத்தும் <strong>தகவல் / அறிவுரை (Info)</strong> மட்டுமே — சேமிப்பதையோ உறுதிப்படுத்துவதையோ தடுக்காது.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="px-4 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontShowGuideAgain}
                  onChange={(e) => setDontShowGuideAgain(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <span>மீண்டும் காட்டாதே</span>
              </label>

              <button
                type="button"
                onClick={handleCloseGuideModal}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs transition-colors cursor-pointer shrink-0"
              >
                <CheckCircle size={14} />
                <span>சரி, தொடரவும்</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <BlueprintLogModal
        isOpen={showLogModal}
        onClose={() => setShowLogModal(false)}
        blueprint={blueprint}
        curriculum={curriculum}
        paperType={paperType}
        discourses={effectiveDiscourses}
        sortedItems={sortedItemsForLog}
        questionNumbersMap={questionNumbersMap}
      />
    </div>
  );
};

export default BlueprintMatrix;
