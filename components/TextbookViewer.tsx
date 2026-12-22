import React, { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowLeft,
  BookOpen,
  BookMarked,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  GraduationCap,
  Info,
  Layers,
  ListChecks,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';

export interface TextbookCatalogItem {
  id: string;
  classLevel: string;
  subject: string;
  title: string;
  subtitle: string;
  unitCount: number;
  lessonCount: number;
  glossaryCount: number;
}

export interface TextbookBlock {
  type: 'intro' | 'teacherNote' | 'activity' | 'box' | 'subheading' | 'author' | 'poem' | 'list' | 'paragraph' | 'html';
  title?: string;
  text?: string;
  html?: string;
  lines?: string[];
  items?: string[];
}

export interface TextbookLesson {
  id: string;
  lessonNumber: number;
  title: string;
  rawTitle: string;
  blocks: TextbookBlock[];
  searchText: string;
}

export interface TextbookSubUnit {
  id: string;
  subUnitNumber: number;
  title: string;
  lessons: TextbookLesson[];
}

export interface TextbookUnit {
  id: string;
  unitNumber: number;
  title: string;
  fullHeader: string;
  intro: TextbookBlock[];
  subUnits: TextbookSubUnit[];
  lessonCount: number;
}

export interface TextbookGlossaryEntry {
  word: string;
  meaning: string;
}

export interface TextbookBookData {
  id: string;
  classLevel: string;
  subject: string;
  title: string;
  subtitle: string;
  units: TextbookUnit[];
  glossary: TextbookGlossaryEntry[];
  totalLessons: number;
}

interface SearchHit {
  bookId: string;
  unitNumber: number;
  unitTitle: string;
  subUnitTitle: string;
  lessonId: string;
  lessonNumber: number;
  lessonTitle: string;
  blockType: string;
  snippet: string;
  isGlossary?: boolean;
  glossaryWord?: string;
}

export type TextbookSubject = 'Tamil AT' | 'Tamil BT' | 'Teacher Handbook';

interface TextbookViewerProps {
  onBack?: () => void;
  closeButton?: boolean;
  compactMobile?: boolean;
  initialClassLevel?: string;
  initialSubject?: TextbookSubject;
  lockBook?: boolean;
}

const CLASSES = ['8', '9', '10'];
const SUBJECTS: Array<{ value: TextbookSubject; label: string }> = [
  { value: 'Tamil AT', label: 'Tamil AT Textbook' },
  { value: 'Tamil BT', label: 'Tamil BT Textbook' },
  { value: 'Teacher Handbook', label: 'Teacher Handbook' },
];

const TEACHER_HANDBOOK_PDFS: Record<string, { path: string; label: string }> = {
  '8': { path: '/textbooks/teacher hb/TeacherText_Tamil_Std_8.pdf', label: 'TeacherText_Tamil_Std_8.pdf' },
  '9': { path: '/textbooks/teacher hb/Std_9 Final_older version.pdf', label: 'Std_9 Final_older version.pdf' },
  '10': { path: '/textbooks/teacher hb/Std_10 P 41-Full.pdf', label: 'Std_10 P 41-Full.pdf' },
};

const BLOCK_TYPE_LABELS: Record<string, string> = {
  intro: 'நுழையும் முன்',
  teacherNote: 'ஆசிரியர் குறிப்பு',
  activity: 'செயல்பாடுகள்',
  box: 'பெட்டிச் செய்தி',
  poem: 'செய்யுள் / பாடல்',
  paragraph: 'பாடப்பகுதி',
  subheading: 'துணைத்தலைப்பு',
  list: 'பட்டியல்',
  author: 'ஆசிரியர்',
  glossary: 'சொல்லகராதி',
  html: 'ஆசிரியர் கையேடு',
};

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-amber-200/90 text-slate-900 rounded px-0.5 font-semibold">
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

function buildSnippet(text: string, query: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const idx = clean.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return clean.slice(0, 140) + (clean.length > 140 ? '…' : '');
  const start = Math.max(0, idx - 48);
  const end = Math.min(clean.length, idx + query.length + 92);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

class TextbookErrorBoundary extends React.Component<
  { children: React.ReactNode; onBack?: () => void },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: React.ReactNode; onBack?: () => void }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error?.message || 'பாடநூல் காட்சியில் எதிர்பாராத பிழை ஏற்பட்டது.' };
  }

  componentDidCatch(error: Error) {
    console.error('TextbookViewer error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center p-8 bg-rose-50 border border-rose-200 rounded-2xl text-center space-y-3 m-4">
          <p className="text-sm font-bold text-rose-800">பாடநூலைக் காட்டுவதில் பிழை ஏற்பட்டது</p>
          <p className="text-xs text-rose-600">{this.state.errorMessage}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
            >
              மீண்டும் முயற்சி செய்
            </button>
            {this.props.onBack && (
              <button
                type="button"
                onClick={this.props.onBack}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                மூடு
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const TextbookViewer: React.FC<TextbookViewerProps> = (props) => (
  <TextbookErrorBoundary onBack={props.onBack}>
    <TextbookViewerInner {...props} />
  </TextbookErrorBoundary>
);

const TextbookViewerInner: React.FC<TextbookViewerProps> = ({
  onBack,
  closeButton = false,
  compactMobile = false,
  initialClassLevel = '8',
  initialSubject = 'Tamil AT',
  lockBook = false,
}) => {
  const showCloseIcon = closeButton || lockBook;
  const [selectedClass, setSelectedClass] = useState<string>(
    CLASSES.includes(initialClassLevel) ? initialClassLevel : '8'
  );
  const [selectedSubject, setSelectedSubject] = useState<TextbookSubject>(initialSubject);

  const contentScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (CLASSES.includes(initialClassLevel)) {
      setSelectedClass(initialClassLevel);
    }
  }, [initialClassLevel]);

  useEffect(() => {
    setSelectedSubject(initialSubject);
  }, [initialSubject]);

  useEffect(() => {
    if (!onBack) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);
  const [book, setBook] = useState<TextbookBookData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const [selectedUnitNum, setSelectedUnitNum] = useState<number>(1);
  const [selectedLessonId, setSelectedLessonId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'lesson' | 'glossary' | 'pdf'>('lesson');

  // Right bar state: open on desktop by default, closed on compact mobile
  const [rightBarOpen, setRightBarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 && !compactMobile : true
  );

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [glossaryFilter, setGlossaryFilter] = useState<string>('');

  // Text-only zoom (default 14px per user Tamil reading preference)
  const [textSize, setTextSize] = useState<number>(14);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectionBubble, setSelectionBubble] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);

  useEffect(() => {
    const updateSelectionBubble = () => {
      const container = contentScrollRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed) {
        setSelectionBubble(null);
        return;
      }
      const selectedText = sel.toString().trim();
      if (!selectedText || sel.rangeCount === 0) {
        setSelectionBubble(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setSelectionBubble(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        setSelectionBubble(null);
        return;
      }
      const top = Math.max(8, rect.top - 42);
      const left = Math.min(window.innerWidth - 72, Math.max(72, rect.left + rect.width / 2));
      setSelectionBubble({ text: selectedText, top, left });
    };

    let bubbleRaf: number | null = null;
    const scheduleBubbleUpdate = () => {
      if (bubbleRaf !== null) window.cancelAnimationFrame(bubbleRaf);
      bubbleRaf = window.requestAnimationFrame(() => {
        bubbleRaf = null;
        updateSelectionBubble();
      });
    };

    document.addEventListener('selectionchange', scheduleBubbleUpdate);
    window.addEventListener('resize', scheduleBubbleUpdate);
    const scroller = contentScrollRef.current;
    scroller?.addEventListener('scroll', scheduleBubbleUpdate, { passive: true });
    return () => {
      if (bubbleRaf !== null) window.cancelAnimationFrame(bubbleRaf);
      document.removeEventListener('selectionchange', scheduleBubbleUpdate);
      window.removeEventListener('resize', scheduleBubbleUpdate);
      scroller?.removeEventListener('scroll', scheduleBubbleUpdate);
    };
  }, []);

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedId(id);
        setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const formatBlockAsText = (b: TextbookBlock): string => {
    const parts: string[] = [];
    if (b.title) parts.push(`${b.title}:`);
    if (b.text) parts.push(b.text);
    if (b.lines?.length) parts.push(b.lines.join('\n'));
    if (b.items?.length) parts.push(b.items.map((it) => `• ${it}`).join('\n'));
    return parts.join('\n');
  };

  const copyFullLesson = () => {
    if (!currentLessonEntry) return;
    const { unit, subUnit, lesson } = currentLessonEntry;
    const header = `அலகு ${unit.unitNumber} : ${unit.title} — ${subUnit.title}\n${lesson.lessonNumber}. ${lesson.title}`;
    const body = lesson.blocks.map(formatBlockAsText).filter(Boolean).join('\n\n');
    void copyToClipboard(`${header}\n\n${body}`, 'full-lesson');
  };

  const bookId = `${selectedClass}_${selectedSubject === 'Tamil AT' ? 'at' : selectedSubject === 'Tamil BT' ? 'bt' : 'hb'}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/textbooks/data/${bookId}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: TextbookBookData) => {
        if (cancelled) return;
        const normalizedUnits = Array.isArray(data?.units)
          ? data.units.map((u) => ({
              ...u,
              intro: Array.isArray(u?.intro) ? u.intro : [],
              subUnits: Array.isArray(u?.subUnits)
                ? u.subUnits.map((su) => ({
                    ...su,
                    lessons: Array.isArray(su?.lessons)
                      ? su.lessons.map((l) => ({
                          ...l,
                          blocks: Array.isArray(l?.blocks) ? l.blocks : [],
                        }))
                      : [],
                  }))
                : [],
            }))
          : [];
        const normalizedBook: TextbookBookData = {
          ...data,
          units: normalizedUnits,
          glossary: Array.isArray(data?.glossary) ? data.glossary : [],
          totalLessons:
            Number(data?.totalLessons) ||
            normalizedUnits.reduce((sum, u) => sum + u.subUnits.reduce((s, su) => s + su.lessons.length, 0), 0),
        };
        setBook(normalizedBook);
        const firstUnit = normalizedUnits[0];
        if (firstUnit) {
          setSelectedUnitNum(firstUnit.unitNumber);
          const firstLesson = firstUnit.subUnits[0]?.lessons[0];
          setSelectedLessonId(firstLesson?.id || '');
        } else {
          setSelectedUnitNum(1);
          setSelectedLessonId('');
        }
        setSearchQuery('');
        setSearchOpen(false);
        setGlossaryFilter('');
        setSelectionBubble(null);
        setActiveTab('lesson');
        setLoading(false);
        contentScrollRef.current?.scrollTo({ top: 0 });
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'பாடநூலை ஏற்ற முடியவில்லை');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  const currentUnit = useMemo(() => {
    if (!book) return null;
    return book.units.find((u) => u.unitNumber === selectedUnitNum) || book.units[0] || null;
  }, [book, selectedUnitNum]);

  const flatLessons = useMemo(() => {
    if (!book) return [];
    const list: Array<{ unit: TextbookUnit; subUnit: TextbookSubUnit; lesson: TextbookLesson }> = [];
    for (const unit of book.units) {
      for (const subUnit of unit.subUnits) {
        for (const lesson of subUnit.lessons) {
          list.push({ unit, subUnit, lesson });
        }
      }
    }
    return list;
  }, [book]);

  const currentLessonEntry = useMemo(() => {
    if (!flatLessons.length) return null;
    return flatLessons.find((e) => e.lesson.id === selectedLessonId) || flatLessons[0];
  }, [flatLessons, selectedLessonId]);

  const currentFlatIndex = useMemo(() => {
    if (!currentLessonEntry) return -1;
    return flatLessons.findIndex((e) => e.lesson.id === currentLessonEntry.lesson.id);
  }, [flatLessons, currentLessonEntry]);

  // Advanced search across current book (lessons, blocks, and merged glossary)
  const searchResults = useMemo<SearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !book) return [];
    const hits: SearchHit[] = [];

    for (const unit of book.units) {
      for (const subUnit of unit.subUnits) {
        for (const lesson of subUnit.lessons) {
          if (lesson.rawTitle.toLowerCase().includes(q)) {
            hits.push({
              bookId: book.id,
              unitNumber: unit.unitNumber,
              unitTitle: unit.title,
              subUnitTitle: subUnit.title,
              lessonId: lesson.id,
              lessonNumber: lesson.lessonNumber,
              lessonTitle: lesson.title,
              blockType: 'தலைப்பு',
              snippet: lesson.rawTitle,
            });
          }
          for (const block of lesson.blocks) {
            const combined = [block.title, block.text, ...(block.lines || []), ...(block.items || [])]
              .filter(Boolean)
              .join(' ');
            if (combined.toLowerCase().includes(q)) {
              hits.push({
                bookId: book.id,
                unitNumber: unit.unitNumber,
                unitTitle: unit.title,
                subUnitTitle: subUnit.title,
                lessonId: lesson.id,
                lessonNumber: lesson.lessonNumber,
                lessonTitle: lesson.title,
                blockType: BLOCK_TYPE_LABELS[block.type] || 'பாடப்பகுதி',
                snippet: buildSnippet(combined, searchQuery.trim()),
              });
              if (hits.length >= 60) return hits;
            }
          }
        }
      }
    }

    for (const g of book.glossary || []) {
      const word = String(g?.word || '');
      const meaning = String(g?.meaning || '');
      if (word.toLowerCase().includes(q) || meaning.toLowerCase().includes(q)) {
        hits.push({
          bookId: book.id,
          unitNumber: 0,
          unitTitle: 'சொல்லகராதி',
          subUnitTitle: 'ஒருங்கிணைந்த அகராதி',
          lessonId: '',
          lessonNumber: 0,
          lessonTitle: word,
          blockType: 'சொல்லகராதி',
          snippet: `${word} — ${meaning}`,
          isGlossary: true,
          glossaryWord: word,
        });
        if (hits.length >= 80) break;
      }
    }

    return hits;
  }, [searchQuery, book]);

  const filteredGlossary = useMemo(() => {
    const list = Array.isArray(book?.glossary) ? book.glossary : [];
    const q = glossaryFilter.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (g) => String(g?.word || '').toLowerCase().includes(q) || String(g?.meaning || '').toLowerCase().includes(q)
    );
  }, [book, glossaryFilter]);

  const selectLesson = (unitNum: number, lessonId: string) => {
    setSelectedUnitNum(unitNum);
    setSelectedLessonId(lessonId);
    setActiveTab('lesson');
    setSearchOpen(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setRightBarOpen(false);
    }
    contentScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUnitChange = (unitNum: number) => {
    setSelectedUnitNum(unitNum);
    const unit = book?.units.find((u) => u.unitNumber === unitNum);
    const firstLesson = unit?.subUnits[0]?.lessons[0];
    if (firstLesson) {
      setSelectedLessonId(firstLesson.id);
      setActiveTab('lesson');
    }
  };

  const renderRichText = (text: string, q: string, textClass: string, subheadingClass: string) => {
    const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    return (
      <div className="space-y-2">
        {paras.map((para, pIdx) => {
          const isSubTitle = /^[^:\n]{2,60}:\s*$/.test(para);
          if (isSubTitle) {
            return (
              <div key={pIdx} className={`font-bold pt-1 ${subheadingClass}`}>
                {highlightMatch(para.replace(/:\s*$/, ''), q)}
              </div>
            );
          }
          return (
            <p key={pIdx} className={`${textClass} leading-[1.85] text-justify indent-8 whitespace-pre-line`}>
              {highlightMatch(para, q)}
            </p>
          );
        })}
      </div>
    );
  };

  const renderBlock = (block: TextbookBlock, idx: number) => {
    const q = searchQuery.trim();
    switch (block.type) {
      case 'intro':
        return (
          <div
            key={idx}
            className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-teal-50/60 to-white p-4 shadow-xs"
          >
            <div className="flex items-center gap-2 text-emerald-800 font-bold mb-1.5" style={{ fontFamily: "'TAU-Urai', serif", fontSize: `${Math.max(14, textSize + 1)}px` }}>
              <Sparkles size={16} className="text-emerald-600 shrink-0" />
              <span>{block.title || 'நுழையும் முன்'}</span>
            </div>
            {block.text && renderRichText(block.text, q, 'text-emerald-950', 'text-emerald-900')}
          </div>
        );

      case 'box':
        return (
          <div
            key={idx}
            className="rounded-2xl border-2 border-amber-300/80 bg-gradient-to-br from-amber-50 via-orange-50/40 to-white p-4 shadow-xs relative overflow-hidden"
          >
            <div className="flex items-center gap-2 text-amber-900 font-bold mb-2 pb-1.5 border-b border-amber-200/70" style={{ fontFamily: "'TAU-Urai', serif", fontSize: `${Math.max(14, textSize + 1)}px` }}>
              <Info size={16} className="text-amber-600 shrink-0" />
              <span>{block.title || 'பெட்டிச் செய்தி'}</span>
            </div>
            {block.text && renderRichText(block.text, q, 'text-amber-950', 'text-amber-900')}
            {block.items && block.items.length > 0 && (
              <ul className="mt-2 pl-3 sm:pl-4 space-y-2 text-amber-950">
                {block.items.map((it, i) => (
                  <li key={i} className="flex items-start gap-2.5 leading-[1.8]">
                    <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0" />
                    <span className="whitespace-pre-line text-justify">{highlightMatch(it, q)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );

      case 'teacherNote':
        return (
          <div
            key={idx}
            className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/90 via-violet-50/40 to-white p-4 shadow-xs"
          >
            <div className="flex items-center gap-2 text-indigo-900 font-bold mb-2 pb-1.5 border-b border-indigo-200/60" style={{ fontFamily: "'TAU-Urai', serif", fontSize: `${Math.max(14, textSize + 1)}px` }}>
              <GraduationCap size={17} className="text-indigo-600 shrink-0" />
              <span>{block.title || 'ஆசிரியர் குறிப்பு'}</span>
            </div>
            {block.text && renderRichText(block.text, q, 'text-indigo-950', 'text-indigo-900')}
            {block.items && block.items.length > 0 && (
              <ul className="mt-2 pl-3 sm:pl-4 space-y-2 text-indigo-950">
                {block.items.map((it, i) => (
                  <li key={i} className="flex items-start gap-2.5 leading-[1.8]">
                    <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                    <span className="whitespace-pre-line text-justify">{highlightMatch(it, q)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );

      case 'activity':
        return (
          <div
            key={idx}
            className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/90 via-cyan-50/40 to-white p-4 shadow-xs"
          >
            <div className="flex items-center gap-2 text-sky-900 font-bold mb-2 pb-1.5 border-b border-sky-200/70" style={{ fontFamily: "'TAU-Urai', serif", fontSize: `${Math.max(14, textSize + 1)}px` }}>
              <ListChecks size={17} className="text-sky-600 shrink-0" />
              <span>{block.title || 'செயல்பாடுகள்'}</span>
            </div>
            {block.text && (
              <div className="mb-2.5">
                {renderRichText(block.text, q, 'text-sky-950', 'text-sky-900')}
              </div>
            )}
            {block.items && block.items.length > 0 && (
              <ul className="pl-3 sm:pl-4 space-y-2.5 text-sky-950">
                {block.items.map((it, i) => (
                  <li key={i} className="flex items-start gap-2.5 leading-[1.8]">
                    <span className="mt-1 inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-sky-100 text-sky-800 font-bold text-xs shrink-0">
                      {i + 1}
                    </span>
                    <span className="whitespace-pre-line text-justify">{highlightMatch(it, q)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );

      case 'poem':
        return (
          <div
            key={idx}
            className="rounded-2xl border-l-4 border-rose-400 bg-rose-50/35 pl-6 sm:pl-8 pr-5 py-4 my-1"
          >
            <div className="space-y-1 text-slate-900 font-medium leading-loose">
              {(block.lines || []).map((line, i) => (
                <div key={i}>{highlightMatch(line, q)}</div>
              ))}
            </div>
          </div>
        );

      case 'author':
        return (
          <div key={idx} className="flex justify-end">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-semibold italic" style={{ fontSize: `${Math.max(12, textSize - 1)}px` }}>
              — {highlightMatch(block.text || '', q)}
            </span>
          </div>
        );

      case 'subheading':
        return (
          <h4
            key={idx}
            className="text-indigo-900 font-bold pt-2 pb-1 border-b border-indigo-100"
            style={{ fontFamily: "'TAU-Urai', serif", fontSize: `${textSize + 2}px` }}
          >
            {highlightMatch(block.title || '', q)}
          </h4>
        );

      case 'list':
        return (
          <ul key={idx} className="space-y-1.5 pl-4 sm:pl-6 text-slate-800">
            {(block.items || []).map((it, i) => (
              <li key={i} className="flex items-start gap-2.5 leading-[1.8]">
                <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                <span className="whitespace-pre-line">{highlightMatch(it, q)}</span>
              </li>
            ))}
          </ul>
        );

      case 'html':
        return (
          <div
            key={idx}
            className="hb-html-block rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-2 text-slate-800"
            style={{ fontSize: `${textSize}px`, fontFamily: "'TAU-Paalai', sans-serif", lineHeight: 1.8 }}
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(block.html || '') }}
          />
        );

      default:
        return (
          <p key={idx} className="text-slate-800 leading-[1.85] text-justify indent-8">
            {highlightMatch(block.text || '', q)}
          </p>
        );
    }
  };

  return (
    <div className={`tv-dark-scope flex flex-col bg-[#F6F5F0] text-slate-900 ${compactMobile ? 'h-full min-h-0' : 'h-[calc(100vh-76px)] rounded-2xl border border-slate-200 shadow-sm overflow-hidden'}`}>
      <style>{`
        .hb-html-block .section-heading { font-family: 'TAU-Urai', serif; font-weight: 700; color: #312e81; border-bottom: 1px solid #e0e7ff; padding-bottom: 6px; margin: 10px 0 8px; font-size: 1.12em; }
        .hb-html-block .unit-banner-title { font-family: 'TAU-Urai', serif; font-weight: 800; color: #312e81; text-align: center; font-size: 1.28em; margin: 10px 0 6px; }
        .hb-html-block .centered-subcaption { font-family: 'TAU-Urai', serif; font-weight: 700; color: #4338ca; text-align: center; margin: 4px 0 8px; font-size: 1.04em; }
        .hb-html-block .maroon-subheading { font-family: 'TAU-Urai', serif; font-weight: 700; color: #881337; margin: 12px 0 6px; font-size: 1.06em; }
        .hb-html-block .activity-heading { font-family: 'TAU-Urai', serif; font-weight: 700; color: #0369a1; margin: 12px 0 6px; font-size: 1.05em; }
        .hb-html-block .activity-box { background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 12px; padding: 10px 14px; margin: 10px 0; }
        .hb-html-block .model-box { background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px; padding: 10px 14px; margin: 10px 0; }
        .hb-html-block .evaluation-rubric { background: #f8fafc; border-left: 4px solid #6366f1; border-radius: 10px; padding: 10px 12px; margin: 8px 0; }
        .hb-html-block p { margin: 6px 0; text-align: justify; }
        .hb-html-block ul, .hb-html-block ol { margin: 6px 0; padding-left: 1.25rem; }
        .hb-html-block ul { list-style-type: disc; }
        .hb-html-block ol { list-style-type: decimal; }
        .hb-html-block li { margin: 3px 0; }
        .hb-html-block table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 0.94em; display: block; overflow-x: auto; }
        .hb-html-block th, .hb-html-block td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
        .hb-html-block th { background: #eef2ff; color: #1e1b4b; font-weight: 700; }
      `}</style>
      {/* ── Top Header Bar ── */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-4 py-2.5 shrink-0 z-20">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer shrink-0"
                title={showCloseIcon ? 'மூடு (Close)' : 'பின்னால்'}
                aria-label={showCloseIcon ? 'மூடு' : 'பின்னால்'}
              >
                {showCloseIcon ? <X size={18} /> : <ArrowLeft size={18} />}
              </button>
            )}
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <BookOpen size={17} />
            </div>
            <div className="min-w-0">
              <h2
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
                style={{ fontFamily: "'TAU-Urai', serif" }}
              >
                {book ? book.title : 'தமிழ் பாடநூல்'}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                வகுப்பு {selectedClass} · {selectedSubject} {book ? `· ${book.units.length} அலகுகள் · ${book.totalLessons} பாடங்கள்` : ''}
              </p>
            </div>
          </div>

          {/* Text-only Zoom + Glossary + Right Bar Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center bg-slate-100 rounded-xl p-0.5 border border-slate-200" title="எழுத்து அளவு">
              <button
                type="button"
                onClick={() => setTextSize((s) => Math.max(12, s - 1))}
                className="p-1.5 rounded-lg hover:bg-white text-slate-700 transition-colors cursor-pointer"
                aria-label="எழுத்தைச் சிறிதாக்கு"
              >
                <Minus size={13} />
              </button>
              <span className="px-1.5 text-[11px] font-bold text-slate-700 min-w-[34px] text-center">
                {textSize}px
              </span>
              <button
                type="button"
                onClick={() => setTextSize((s) => Math.min(26, s + 1))}
                className="p-1.5 rounded-lg hover:bg-white text-slate-700 transition-colors cursor-pointer"
                aria-label="எழுத்தைப் பெரிதாக்கு"
              >
                <Plus size={13} />
              </button>
              {textSize !== 14 && (
                <button
                  type="button"
                  onClick={() => setTextSize(14)}
                  className="p-1 rounded-lg hover:bg-white text-slate-500 cursor-pointer"
                  title="இயல்பு அளவு (14px)"
                >
                  <RotateCcw size={11} />
                </button>
              )}
            </div>

            {selectedSubject === 'Teacher Handbook' && TEACHER_HANDBOOK_PDFS[selectedClass] && (
              <button
                type="button"
                onClick={() => setActiveTab((t) => (t === 'pdf' ? 'lesson' : 'pdf'))}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  activeTab === 'pdf'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
                title="அசல் ஆசிரியர் கையேடு PDF"
              >
                <FileText size={14} />
                <span>கையேடு PDF</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab((t) => (t === 'glossary' ? 'lesson' : 'glossary'))}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                activeTab === 'glossary'
                  ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <BookMarked size={14} />
              <span>சொல்லகராதி</span>
            </button>

            <button
              type="button"
              onClick={() => setRightBarOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                rightBarOpen
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
              }`}
              title="பாடப் பட்டியல் & வகுப்புத் தேர்வு"
            >
              {rightBarOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
              <span className="hidden sm:inline">பாடங்கள்</span>
            </button>
          </div>
        </div>

        {/* ── Advanced Search Box Below Header ── */}
        <div className="mt-2 relative">
          <div className="flex items-center gap-2 bg-slate-100/90 focus-within:bg-white border border-slate-200 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100 rounded-xl px-3 py-1.5 transition-all">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="பாடம், கருத்து, பெட்டிச் செய்தி, சொல்லகராதி தேடவும்…"
              className="w-full bg-transparent text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              style={{ fontFamily: "'TAU-Paalai', sans-serif" }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
                className="p-0.5 rounded-full hover:bg-slate-200 text-slate-500 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Search Results Dropdown */}
          {searchOpen && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-2xl border border-slate-200 shadow-xl z-40 max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
              <div className="px-3.5 py-2 bg-slate-50 flex items-center justify-between text-[11px] font-bold text-slate-500 sticky top-0 border-b border-slate-100">
                <span>தேடல் முடிவுகள் ({searchResults.length})</span>
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="text-indigo-600 hover:underline cursor-pointer"
                >
                  மூடு
                </button>
              </div>
              {searchResults.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500">
                  “{searchQuery}” என்பதற்குப் பொருத்தமான பாடக் கருத்துகள் இல்லை.
                </div>
              ) : (
                searchResults.map((hit, i) => (
                  <button
                    key={`${hit.lessonId}_${i}`}
                    type="button"
                    onClick={() => {
                      if (hit.isGlossary) {
                        setGlossaryFilter(hit.glossaryWord || searchQuery);
                        setActiveTab('glossary');
                        setSearchOpen(false);
                      } else {
                        selectLesson(hit.unitNumber, hit.lessonId);
                      }
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors cursor-pointer block"
                  >
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-[11px] font-bold text-indigo-700 truncate">
                        {hit.isGlossary
                          ? 'சொல்லகராதி'
                          : `அலகு ${hit.unitNumber} · ${hit.subUnitTitle} · பாடம் ${hit.lessonNumber}`}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold shrink-0">
                        {hit.blockType}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 mb-0.5" style={{ fontFamily: "'TAU-Urai', serif" }}>
                      {highlightMatch(hit.lessonTitle, searchQuery)}
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2" style={{ fontFamily: "'TAU-Paalai', sans-serif" }}>
                      {highlightMatch(hit.snippet, searchQuery)}
                    </p>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </header>

      {/* ── Main Body + Right Bar ── */}
      {selectionBubble && (
        <div
          style={{
            position: 'fixed',
            top: `${selectionBubble.top}px`,
            left: `${selectionBubble.left}px`,
            transform: 'translateX(-50%)',
            zIndex: 60,
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            onClick={() => void copyToClipboard(selectionBubble.text, 'selection')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900 hover:bg-indigo-600 text-white text-xs font-bold shadow-lg border border-white/15 transition-colors cursor-pointer"
            title="தேர்ந்தெடுத்ததை நகலெடு"
          >
            {copiedId === 'selection' ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
            <span>{copiedId === 'selection' ? 'நகலெடுக்கப்பட்டது' : 'நகலெடு'}</span>
          </button>
        </div>
      )}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Reading Area */}
        <div
          ref={contentScrollRef}
          className="flex-1 overflow-y-auto px-3 sm:px-6 lg:px-10 py-4 sm:py-6"
        >
          {loading ? (
            <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              பாடநூல் ஏற்றப்படுகிறது…
            </div>
          ) : error ? (
            <div className="max-w-3xl mx-auto bg-rose-50 rounded-2xl border border-rose-200 p-6 text-center text-sm text-rose-700 font-semibold">
              {error}
            </div>
          ) : activeTab === 'pdf' && selectedSubject === 'Teacher Handbook' && TEACHER_HANDBOOK_PDFS[selectedClass] ? (
            <div className="max-w-5xl mx-auto h-full min-h-[72vh] flex flex-col gap-3">
              <div className="bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-2xl p-3.5 sm:p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold truncate" style={{ fontFamily: "'TAU-Urai', serif" }}>
                    வகுப்பு {selectedClass} — ஆசிரியர் கையேடு (அசல் PDF)
                  </h3>
                  <p className="text-xs text-indigo-100 truncate">
                    {TEACHER_HANDBOOK_PDFS[selectedClass].label}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={encodeURI(TEACHER_HANDBOOK_PDFS[selectedClass].path)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-white text-indigo-700 text-xs font-bold hover:bg-indigo-50 transition-colors"
                  >
                    புதிய தாவலில் திற
                  </a>
                  <a
                    href={encodeURI(TEACHER_HANDBOOK_PDFS[selectedClass].path)}
                    download={TEACHER_HANDBOOK_PDFS[selectedClass].label}
                    className="px-3 py-1.5 rounded-xl bg-indigo-500/80 hover:bg-indigo-500 text-white border border-white/25 text-xs font-bold transition-colors"
                  >
                    பதிவிறக்கு
                  </a>
                </div>
              </div>
              <iframe
                src={encodeURI(TEACHER_HANDBOOK_PDFS[selectedClass].path)}
                title={`Teacher Handbook Class ${selectedClass}`}
                className="w-full flex-1 min-h-[65vh] rounded-2xl border border-slate-200 bg-white shadow-xs"
              />
            </div>
          ) : activeTab === 'glossary' && book ? (
            <div className="max-w-3xl mx-auto space-y-4">
              <div className="bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold" style={{ fontFamily: "'TAU-Urai', serif" }}>
                    ஒருங்கிணைந்த சொல்லகராதி ({book.glossary.length})
                  </h3>
                  <p className="text-xs text-amber-50">
                    {book.title} — அனைத்துப் பகுதிகளின் சொற்களும் அகரவரிசையில் இணைக்கப்பட்டுள்ளன
                  </p>
                </div>
                <input
                  type="text"
                  value={glossaryFilter}
                  onChange={(e) => setGlossaryFilter(e.target.value)}
                  placeholder="சொல் தேடு..."
                  className="px-3 py-1.5 rounded-xl bg-white/95 text-slate-900 text-xs font-medium placeholder:text-slate-400 focus:outline-none w-full sm:w-48"
                />
              </div>

              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 select-text"
                style={{ fontFamily: "'TAU-Paalai', sans-serif", fontSize: `${textSize}px`, userSelect: 'text', WebkitUserSelect: 'text' }}
              >
                {filteredGlossary.map((g, idx) => (
                  <div
                    key={idx}
                    className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs hover:border-amber-300 transition-colors flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-indigo-900" style={{ fontFamily: "'TAU-Urai', serif" }}>
                        {highlightMatch(g.word, glossaryFilter)}
                      </div>
                      <div className="text-slate-700 mt-0.5 leading-relaxed">
                        {highlightMatch(g.meaning, glossaryFilter)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(`${g.word} - ${g.meaning}`, `gloss-${idx}`)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors shrink-0 cursor-pointer"
                      title="நகலெடு"
                    >
                      {copiedId === `gloss-${idx}` ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : currentLessonEntry ? (
            <article
              className="max-w-3xl mx-auto space-y-4 pb-8 select-text"
              style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
            >
              {/* Unit + Sub-unit + Lesson Hero Header */}
              <div className="rounded-3xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
                <div className="bg-gradient-to-r from-indigo-700 via-indigo-600 to-violet-600 px-4 sm:px-6 py-4 text-white space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-indigo-100 min-w-0">
                      <span className="px-2 py-0.5 rounded-full bg-white/15">
                        அலகு {currentLessonEntry.unit.unitNumber} : {currentLessonEntry.unit.title}
                      </span>
                      <span>›</span>
                      <span className="px-2 py-0.5 rounded-full bg-white/15">
                        {currentLessonEntry.subUnit.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={copyFullLesson}
                      className="inline-flex items-center justify-center p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white backdrop-blur-xs transition-colors shrink-0 cursor-pointer"
                      title={copiedId === 'full-lesson' ? 'நகலெடுக்கப்பட்டது' : 'முழுப் பாடத்தையும் நகலெடு'}
                      aria-label="முழுப் பாடத்தையும் நகலெடு"
                    >
                      {copiedId === 'full-lesson' ? <Check size={15} /> : <Copy size={15} />}
                    </button>
                  </div>
                  <h1
                    className="w-full text-xl sm:text-2xl font-bold leading-snug"
                    style={{ fontFamily: "'TAU-Urai', serif" }}
                  >
                    {currentLessonEntry.lesson.lessonNumber}. {currentLessonEntry.lesson.title}
                  </h1>
                </div>

                {/* Unit Intro (on first lesson of unit) */}
                {currentLessonEntry.lesson.lessonNumber === 1 &&
                  currentLessonEntry.unit.intro.length > 0 && (
                    <div
                      className="p-4 sm:px-6 bg-emerald-50/40 border-b border-slate-100 space-y-3"
                      style={{ fontFamily: "'TAU-Paalai', sans-serif", fontSize: `${textSize}px` }}
                    >
                      {currentLessonEntry.unit.intro.map((b, i) => renderBlock(b, i))}
                    </div>
                  )}

                {/* Lesson Content Body */}
                <div
                  className="p-4 sm:p-6 md:p-8 bg-[#FFFDF9] space-y-4"
                  style={{ fontFamily: "'TAU-Paalai', sans-serif", fontSize: `${textSize}px` }}
                >
                  {currentLessonEntry.lesson.blocks.map((block, idx) => renderBlock(block, idx))}
                </div>
              </div>

              {/* Prev / Next Lesson Footer */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={currentFlatIndex <= 0}
                  onClick={() => {
                    if (currentFlatIndex > 0) {
                      const prev = flatLessons[currentFlatIndex - 1];
                      selectLesson(prev.unit.unitNumber, prev.lesson.id);
                    }
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-default shadow-2xs"
                >
                  <ChevronLeft size={16} />
                  <span>முந்தைய பாடம்</span>
                </button>

                <button
                  type="button"
                  disabled={currentFlatIndex === -1 || currentFlatIndex >= flatLessons.length - 1}
                  onClick={() => {
                    if (currentFlatIndex < flatLessons.length - 1) {
                      const next = flatLessons[currentFlatIndex + 1];
                      selectLesson(next.unit.unitNumber, next.lesson.id);
                    }
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-40 cursor-pointer disabled:cursor-default shadow-xs"
                >
                  <span>அடுத்த பாடம்</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            </article>
          ) : null}
        </div>

        {/* Mobile Backdrop for Right Bar */}
        {rightBarOpen && (
          <div
            className="fixed inset-0 bg-slate-900/35 z-30 lg:hidden"
            onClick={() => setRightBarOpen(false)}
          />
        )}

        {/* ── Right Bar: Class, Subject, Unit Dropdown, 3 Sub-units -> 9 Lessons ── */}
        {rightBarOpen && (
          <aside className="fixed lg:static right-0 top-0 bottom-0 w-[84vw] max-w-[330px] lg:w-[320px] bg-white border-l border-slate-200 z-40 lg:z-10 flex flex-col shadow-2xl lg:shadow-none shrink-0">
            <div className="p-3 border-b border-slate-200 bg-slate-50/80 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                  <Layers size={14} className="text-indigo-600" />
                  <span>பாடநூல் அட்டவணை</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRightBarOpen(false)}
                  className="p-1 rounded-lg hover:bg-slate-200 text-slate-500 lg:hidden cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Compact Class & Subject Selectors */}
              {lockBook ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-900">
                  <span>வகுப்பு {selectedClass}</span>
                  <span className="rounded-lg bg-violet-600 px-2 py-0.5 text-[11px] text-white">
                    {selectedSubject}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="வகுப்பு தேர்வு"
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="w-full bg-white border border-indigo-200 rounded-xl px-2.5 py-2 text-xs font-bold text-indigo-950 focus:outline-none focus:ring-2 focus:ring-indigo-200 cursor-pointer"
                  >
                    {CLASSES.map((cls) => (
                      <option key={cls} value={cls}>
                        வகுப்பு {cls}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="பாடநூல் தேர்வு"
                    value={selectedSubject}
                    onChange={(e) => setSelectedSubject(e.target.value as TextbookSubject)}
                    className="w-full bg-white border border-violet-200 rounded-xl px-2.5 py-2 text-xs font-bold text-violet-950 focus:outline-none focus:ring-2 focus:ring-violet-200 cursor-pointer"
                  >
                    {SUBJECTS.map((sub) => (
                      <option key={sub.value} value={sub.value}>
                        {sub.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Unit Dropdown */}
              {book && (
                <div>
                  <select
                    value={currentUnit?.unitNumber || 1}
                    onChange={(e) => handleUnitChange(Number(e.target.value))}
                    className="w-full bg-white border border-indigo-200 rounded-xl px-3 py-2 text-xs font-bold text-indigo-950 focus:outline-none focus:ring-2 focus:ring-indigo-200 cursor-pointer"
                    style={{ fontFamily: "'TAU-Urai', serif" }}
                  >
                    {book.units.map((u) => (
                      <option key={u.id} value={u.unitNumber}>
                        அலகு {u.unitNumber} : {u.title} ({u.lessonCount})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Selected Unit's 3 Sub-units -> 9 Lessons */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {currentUnit?.subUnits.map((su) => (
                <div key={su.id} className="rounded-2xl border border-slate-200/80 bg-slate-50/50 overflow-hidden">
                  <div
                    className="px-3 py-2 bg-indigo-50/80 border-b border-indigo-100 text-xs font-bold text-indigo-900 flex items-center justify-between"
                    style={{ fontFamily: "'TAU-Urai', serif" }}
                  >
                    <span>
                      {su.subUnitNumber}. {su.title}
                    </span>
                    <span className="text-[10px] font-semibold text-indigo-600 bg-white px-1.5 py-0.5 rounded-full">
                      {su.lessons.length}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 bg-white">
                    {su.lessons.map((lesson) => {
                      const isActive =
                        activeTab === 'lesson' && currentLessonEntry?.lesson.id === lesson.id;
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => selectLesson(currentUnit.unitNumber, lesson.id)}
                          className={`w-full text-left px-3 py-2 text-xs transition-colors flex items-start gap-2 cursor-pointer ${
                            isActive
                              ? 'bg-indigo-600 text-white font-bold'
                              : 'text-slate-700 hover:bg-indigo-50/60'
                          }`}
                          style={{ fontFamily: "'TAU-Paalai', sans-serif" }}
                        >
                          <span
                            className={`mt-0.5 w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center shrink-0 ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {lesson.lessonNumber}
                          </span>
                          <span className="leading-snug">{lesson.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Teacher Handbook Original PDF Quick Button */}
              {selectedSubject === 'Teacher Handbook' && TEACHER_HANDBOOK_PDFS[selectedClass] && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('pdf');
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setRightBarOpen(false);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-xs font-bold transition-colors cursor-pointer ${
                    activeTab === 'pdf'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-indigo-50/80 text-indigo-900 border-indigo-200 hover:bg-indigo-100/80'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <FileText size={15} />
                    <span>அசல் கையேடு PDF</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/80 text-indigo-900 text-[10px]">
                    PDF
                  </span>
                </button>
              )}

              {/* Merged Glossary Quick Button */}
              {book && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('glossary');
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setRightBarOpen(false);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-xs font-bold transition-colors cursor-pointer ${
                    activeTab === 'glossary'
                      ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                      : 'bg-amber-50/80 text-amber-900 border-amber-200 hover:bg-amber-100/80'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <BookMarked size={15} />
                    <span>ஒருங்கிணைந்த சொல்லகராதி</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/80 text-amber-900 text-[10px]">
                    {book.glossary.length}
                  </span>
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

export default TextbookViewer;
