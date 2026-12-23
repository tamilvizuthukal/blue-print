import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Sun, Moon, Sparkles, Loader2, AlertCircle, HelpCircle, CheckCircle, BookOpen, X, Plus } from 'lucide-react';
import SimpleRichTextEditor from './SimpleRichTextEditor';
import {
    checkTamilSpelling,
    getScoredSpellingSuggestions,
    ScoredSpellingSuggestion,
    addTamilWord,
    getGrammarRules,
    getSystemWordsSnapshot,
} from '../services/db';
import { runTamilGrammarCheck } from '../utils/tamilChecker';

interface PublicSpellCheckPageProps {
    onClose: () => void;
}

interface LocalIssueItem {
    kind: 'spelling' | 'grammar';
    original: string;
    suggestions: string[];
    scoredSuggestions?: ScoredSpellingSuggestion[];
    explanation: string;
    ruleLabel?: string;
}

const hasVisibleContent = (html: string): boolean => {
    if (!html) return false;
    if (/<img\b/i.test(html)) return true;
    return html.replace(/<[^>]*>|&nbsp;|\u00a0/gi, '').trim().length > 0;
};

const extractPlainText = (html: string): string => {
    if (!html) return '';
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const lines: string[] = [];
    const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            const val = (node.textContent || '').replace(/\u00a0/g, ' ');
            if (val) lines.push(val);
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const el = node as HTMLElement;
        const tag = el.tagName.toUpperCase();
        if (tag === 'BR') {
            lines.push('\n');
            return;
        }
        const isBlock = ['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR'].includes(tag);
        if (isBlock && lines.length > 0 && lines[lines.length - 1] !== '\n') {
            lines.push('\n');
        }
        el.childNodes.forEach(walk);
        if (isBlock && lines.length > 0 && lines[lines.length - 1] !== '\n') {
            lines.push('\n');
        }
    };
    doc.body.childNodes.forEach(walk);
    return lines.join('').replace(/\n{3,}/g, '\n\n').trim();
};

const DRAFT_STORAGE_KEY = 'tv_public_spellcheck_draft';
const DARK_STORAGE_KEY = 'tv_public_spellcheck_dark';
const ANALYSIS_STORAGE_KEY = 'tv_public_spellcheck_analysis';
const PANEL_WIDTH_STORAGE_KEY = 'tv_public_spellcheck_panel_width';

const PublicSpellCheckPage: React.FC<PublicSpellCheckPageProps> = ({ onClose }) => {
    const [text, setText] = useState<string>(() => {
        try {
            return typeof window !== 'undefined' ? window.localStorage.getItem(DRAFT_STORAGE_KEY) || '' : '';
        } catch {
            return '';
        }
    });
    const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
        try {
            return typeof window !== 'undefined' ? window.localStorage.getItem(DARK_STORAGE_KEY) === '1' : false;
        } catch {
            return false;
        }
    });

    // Local project analysis state (Spell Check + Grammar Rules)
    const [localLoading, setLocalLoading] = useState(false);
    const [localIssues, setLocalIssues] = useState<LocalIssueItem[]>(() => {
        try {
            if (typeof window === 'undefined') return [];
            const raw = window.sessionStorage.getItem(ANALYSIS_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            return Array.isArray(parsed?.issues) ? parsed.issues : [];
        } catch {
            return [];
        }
    });
    const [localError, setLocalError] = useState<string | null>(null);
    const [hasLocalAnalyzed, setHasLocalAnalyzed] = useState<boolean>(() => {
        try {
            if (typeof window === 'undefined') return false;
            const raw = window.sessionStorage.getItem(ANALYSIS_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            return Boolean(parsed?.hasAnalyzed);
        } catch {
            return false;
        }
    });
    const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
    const [expandedExplanations, setExpandedExplanations] = useState<Record<number, boolean>>({});
    const [panelWidth, setPanelWidth] = useState<number>(() => {
        try {
            if (typeof window === 'undefined') return 430;
            const saved = Number(window.localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
            return Number.isFinite(saved) && saved >= 280 && saved <= 760 ? saved : 430;
        } catch {
            return 430;
        }
    });
    const [isResizingPanel, setIsResizingPanel] = useState(false);
    const splitContainerRef = useRef<HTMLElement>(null);

    useEffect(() => {
        try {
            window.localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(panelWidth));
        } catch {
            // Ignore storage errors
        }
    }, [panelWidth]);

    const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsResizingPanel(true);
        const container = splitContainerRef.current;
        if (!container) return;

        const onPointerMove = (moveEvent: PointerEvent) => {
            const rect = container.getBoundingClientRect();
            const maxPanelWidth = Math.max(300, Math.min(760, rect.width - 320));
            const nextWidth = Math.round(rect.right - moveEvent.clientX - 24);
            setPanelWidth(Math.max(280, Math.min(maxPanelWidth, nextWidth)));
        };

        const onPointerUp = () => {
            setIsResizingPanel(false);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
    };

    useEffect(() => {
        const timer = window.setTimeout(() => {
            try {
                if (text) {
                    window.localStorage.setItem(DRAFT_STORAGE_KEY, text);
                } else {
                    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
                }
            } catch {
                // Ignore storage quota errors
            }
        }, 600);
        return () => window.clearTimeout(timer);
    }, [text]);

    useEffect(() => {
        try {
            window.localStorage.setItem(DARK_STORAGE_KEY, isDarkMode ? '1' : '0');
        } catch {
            // Ignore storage errors
        }
    }, [isDarkMode]);

    useEffect(() => {
        try {
            if (hasLocalAnalyzed) {
                window.sessionStorage.setItem(
                    ANALYSIS_STORAGE_KEY,
                    JSON.stringify({ hasAnalyzed: true, issues: localIssues })
                );
            } else {
                window.sessionStorage.removeItem(ANALYSIS_STORAGE_KEY);
            }
        } catch {
            // Ignore storage errors
        }
    }, [hasLocalAnalyzed, localIssues]);

    const editorContainerRef = useRef<HTMLDivElement>(null);
    const lastJumpRef = useRef<{ word: string; matchIndex: number }>({ word: '', matchIndex: -1 });

    const handleTextChange = (nextHtml: string) => {
        setText(nextHtml);
        if (!hasVisibleContent(nextHtml)) {
            setLocalIssues([]);
            setHasLocalAnalyzed(false);
            setLocalError(null);
            lastJumpRef.current = { word: '', matchIndex: -1 };
        }
    };

    const focusAndHighlightWordInEditor = (rawWord: string) => {
        const target = (rawWord || '').replace(/\u00a0/g, ' ').trim();
        const container = editorContainerRef.current;
        if (!target || !container) return;

        const editorEl = container.querySelector('[contenteditable="true"]') as HTMLElement | null;
        if (!editorEl) return;

        const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT);
        const matches: Array<{ node: Text; start: number; end: number }> = [];
        let node: Text | null;

        while ((node = walker.nextNode() as Text | null)) {
            const textVal = (node.nodeValue || '').replace(/\u00a0/g, ' ');
            if (!textVal) continue;
            let searchFrom = 0;
            while (searchFrom < textVal.length) {
                const idx = textVal.indexOf(target, searchFrom);
                if (idx === -1) break;
                matches.push({ node, start: idx, end: idx + target.length });
                searchFrom = idx + target.length;
            }
        }

        if (matches.length === 0) return;

        const nextMatchIndex =
            lastJumpRef.current.word === target
                ? (lastJumpRef.current.matchIndex + 1) % matches.length
                : 0;
        lastJumpRef.current = { word: target, matchIndex: nextMatchIndex };
        const chosen = matches[nextMatchIndex];

        const range = document.createRange();
        range.setStart(chosen.node, chosen.start);
        range.setEnd(chosen.node, chosen.end);

        editorEl.focus({ preventScroll: true });
        const sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
        }

        // Scroll the nearest scrollable ancestor so the selected word is centered
        const rect = range.getBoundingClientRect();
        let scrollParent: HTMLElement | null = editorEl;
        while (scrollParent && scrollParent !== document.body) {
            const style = window.getComputedStyle(scrollParent);
            const canScroll =
                (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
                scrollParent.scrollHeight > scrollParent.clientHeight;
            if (canScroll) break;
            scrollParent = scrollParent.parentElement;
        }
        if (scrollParent && scrollParent !== document.body) {
            const parentRect = scrollParent.getBoundingClientRect();
            const targetTop =
                scrollParent.scrollTop +
                (rect.top - parentRect.top) -
                parentRect.height / 2 +
                rect.height / 2;
            scrollParent.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
        } else {
            const targetEl = chosen.node.parentElement;
            targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        }

        // Apply temporary CSS Custom Highlight if supported
        try {
            const cssHighlights = (globalThis as any)?.CSS?.highlights;
            const HighlightCtor = (globalThis as any)?.Highlight;
            if (cssHighlights && HighlightCtor) {
                const hl = new HighlightCtor(range);
                cssHighlights.set('public-spellcheck-jump', hl);
                window.setTimeout(() => {
                    if (cssHighlights.get('public-spellcheck-jump') === hl) {
                        cssHighlights.delete('public-spellcheck-jump');
                    }
                }, 2200);
            }
        } catch {
            // Ignore if CSS Custom Highlight API is unavailable
        }
    };

    const handleBack = (e: React.SyntheticEvent) => {
        e.preventDefault();
        onClose();
    };

    const runLocalProjectAnalysis = async (cleanText: string) => {
        setLocalLoading(true);
        setLocalError(null);
        setLocalIssues([]);
        try {
            const [spellRes, grammarSettings, snapshot, hybridRes] = await Promise.all([
                checkTamilSpelling(cleanText),
                getGrammarRules().catch(() => null),
                getSystemWordsSnapshot().catch(() => null),
                fetch('/api/proofread/check', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text: cleanText, mode: 'document', use_ai: true }),
                })
                    .then((r) => (r.ok ? r.json() : null))
                    .catch(() => null),
            ]);

            const ruleStates: Record<string, boolean> = {};
            if (grammarSettings?.rules) {
                grammarSettings.rules.forEach((r) => {
                    ruleStates[r.ruleCode] = r.isEnabled;
                });
            }

            const correctGrammarSet = new Set<string>(snapshot?.correctGrammarWords || []);
            const customSandhiRules = snapshot?.customSandhiRules || [];

            const grammarResults = runTamilGrammarCheck(cleanText, {
                globalEnabled: grammarSettings?.globalEnabled ?? true,
                categoryStates: grammarSettings?.categoryStates || {},
                ruleStates,
                customSandhiRules,
            });

            const issues: LocalIssueItem[] = [];
            const seenGrammar = new Set<string>();

            for (const g of grammarResults) {
                if (g.status === 'correct') continue;
                if (correctGrammarSet.has(g.original) || correctGrammarSet.has(g.cleaned)) continue;
                const key = `${g.original}|${g.suggestion || ''}|${g.ruleId || ''}`;
                if (seenGrammar.has(key)) continue;
                seenGrammar.add(key);

                issues.push({
                    kind: 'grammar',
                    original: g.original,
                    suggestions: g.suggestion ? [g.suggestion] : [],
                    explanation: g.reasons.join(' '),
                    ruleLabel: g.sandhiDecision === 'migum'
                        ? 'இலக்கணப் பிழை (ஒற்று மிகும்)'
                        : g.sandhiDecision === 'migathu'
                            ? 'இலக்கணப் பிழை (ஒற்று மிகாது)'
                            : 'இலக்கணப் பிழை',
                });
            }

            if (hybridRes && Array.isArray(hybridRes.changes)) {
                for (const ch of hybridRes.changes) {
                    const orig = String(ch?.original || '').trim();
                    const sugg = String(ch?.suggestion || '').trim();
                    if (!orig || !sugg || orig === sugg) continue;
                    if (correctGrammarSet.has(orig)) continue;
                    const alreadyMatched = issues.some(
                        (it) =>
                            (it.original === orig || it.original.replace(/[.,!?;:]+$/, '') === orig) &&
                            it.suggestions.includes(sugg)
                    );
                    if (alreadyMatched) continue;
                    issues.push({
                        kind: ch.category === 'spelling' ? 'spelling' : 'grammar',
                        original: orig,
                        suggestions: [sugg],
                        explanation: ch.explanation || 'இலக்கணப் பிழைத் திருத்தம்.',
                        ruleLabel:
                            ch.category === 'subject_verb_agreement'
                                ? 'திணை, பால், எண், இட இயைபு'
                                : ch.category === 'spelling'
                                    ? 'எழுத்துப்பிழை'
                                    : 'இலக்கணப் பிழை',
                    });
                }
            }

            const misspelledWords = Array.from(new Set(Array.isArray(spellRes) ? spellRes : [])).filter(
                (w) => !correctGrammarSet.has(w)
            );

            if (misspelledWords.length > 0) {
                const plainTokens = cleanText
                    .split(/\s+/)
                    .map((t) => t.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim())
                    .filter(Boolean);

                const suggestionsList = await Promise.all(
                    misspelledWords.slice(0, 25).map((w) => {
                        const cleanW = w.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
                        const idx = plainTokens.indexOf(cleanW);
                        const prevWord = idx > 0 ? plainTokens[idx - 1] : '';
                        const nextWord = idx >= 0 && idx + 1 < plainTokens.length ? plainTokens[idx + 1] : '';
                        return getScoredSpellingSuggestions(cleanW || w, { prevWord, nextWord, limit: 8 }).catch(() => []);
                    })
                );
                misspelledWords.slice(0, 25).forEach((word, idx) => {
                    const scored = (suggestionsList[idx] || []).sort((a, b) => b.percentage - a.percentage);
                    issues.push({
                        kind: 'spelling',
                        original: word,
                        suggestions: scored.map((s) => s.word),
                        scoredSuggestions: scored,
                        explanation: 'அகராதியில் இந்தச் சொல் இல்லை; எழுத்துப்பிழை உள்ளதா எனச் சரிபார்க்கவும்.',
                        ruleLabel: 'எழுத்துப்பிழை',
                    });
                });
            }

            setLocalIssues(issues);
            setHasLocalAnalyzed(true);
        } catch (err: any) {
            console.error('Local analysis error:', err);
            setLocalError(err?.message || 'லோக்கல் பிழைத்திருத்த ஆய்வில் சிக்கல் ஏற்பட்டது.');
        } finally {
            setLocalLoading(false);
        }
    };

    const handleAnalyzeAll = async () => {
        const cleanText = extractPlainText(text);
        if (!cleanText) {
            setLocalError('தயவுசெய்து பகுப்பாய்வு செய்ய தமிழ் உரையை உள்ளிடவும்.');
            setLocalIssues([]);
            setHasLocalAnalyzed(true);
            return;
        }

        await runLocalProjectAnalysis(cleanText);
    };

    const replaceTextInHtml = (html: string, original: string, replacement: string): string => {
        if (!html || !original) return html;
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = html;

        // Unwrap existing highlight spans so multi-word or single-word matches aren't split or corrupted in attributes
        const highlightSpans = tempDiv.querySelectorAll(
            '.tamil-spelling-highlight, .tamil-grammar-highlight, .tamil-usage-highlight, .tamil-alert-highlight'
        );
        highlightSpans.forEach((span) => {
            const parent = span.parentNode;
            if (!parent) return;
            while (span.firstChild) {
                parent.insertBefore(span.firstChild, span);
            }
            parent.removeChild(span);
        });
        tempDiv.normalize();

        const target = original.replace(/\u00a0/g, ' ');
        const walker = document.createTreeWalker(tempDiv, NodeFilter.SHOW_TEXT);
        let node: Text | null;
        while ((node = walker.nextNode() as Text | null)) {
            const rawVal = node.nodeValue || '';
            const normalizedVal = rawVal.replace(/\u00a0/g, ' ');
            const idx = normalizedVal.indexOf(target);
            if (idx !== -1) {
                node.nodeValue = rawVal.slice(0, idx) + replacement + rawVal.slice(idx + target.length);
                return tempDiv.innerHTML;
            }
        }

        // Fallback: plain regex replacement if not found in a single text node
        const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return tempDiv.innerHTML.replace(new RegExp(escaped), replacement);
    };

    const applyLocalCorrection = (original: string, replacement: string) => {
        if (!original || !replacement) return;
        const editorEl = editorContainerRef.current?.querySelector('[contenteditable="true"]') as HTMLElement | null;
        if (editorEl && document.activeElement === editorEl) {
            editorEl.blur();
        }
        setText((prev) => replaceTextInHtml(prev, original, replacement));
        setLocalIssues((prev) => prev.filter((item) => item.original !== original));
    };

    const handleAddWordFromPanel = async (word: string) => {
        if (!word) return;
        try {
            const res = await addTamilWord(word);
            if (res?.success) {
                setLocalIssues((prev) => prev.filter((item) => item.original !== word));
            }
        } catch (err) {
            console.error('Failed to add word from panel:', err);
        }
    };

    const renderAnalysisPanel = (isMobileDrawer: boolean) => (
        <>
            {/* Panel Header with ஆய்வு செய்க button */}
            <div className={`${isMobileDrawer ? 'px-2.5 py-2.5' : 'px-4 py-3'} border-b flex items-center justify-between gap-1.5 shrink-0 ${
                isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-150 bg-slate-50/60'
            }`}>
                <div className="flex items-center gap-1.5 min-w-0">
                    {!isMobileDrawer && <Sparkles size={15} className="text-violet-500 shrink-0" />}
                    <h2
                        style={{ fontFamily: "'Anek Tamil', sans-serif" }}
                        className={`font-bold ${isMobileDrawer ? 'text-xs leading-tight' : 'text-sm truncate'} ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}
                    >
                        பரிந்துரைகள் &amp; ஆய்வு
                    </h2>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={handleAnalyzeAll}
                        disabled={localLoading}
                        style={{ fontFamily: "'Anek Tamil', sans-serif" }}
                        className={`inline-flex items-center whitespace-nowrap ${
                            isMobileDrawer
                                ? 'gap-1 px-2 py-1 text-[11px] rounded-lg'
                                : 'gap-1.5 px-3 py-1.5 text-xs rounded-xl'
                        } bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold shadow-sm transition cursor-pointer disabled:opacity-60`}
                    >
                        {localLoading ? (
                            <Loader2 size={isMobileDrawer ? 12 : 14} className="animate-spin" />
                        ) : (
                            <Sparkles size={isMobileDrawer ? 12 : 14} />
                        )}
                        <span>ஆய்வு செய்க</span>
                    </button>
                    {isMobileDrawer && (
                        <button
                            type="button"
                            onClick={() => setIsMobileDrawerOpen(false)}
                            className={`p-1 rounded-lg transition-colors cursor-pointer ${
                                isDarkMode ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-200/70'
                            }`}
                            aria-label="மூடு"
                            title="மூடு"
                        >
                            <X size={17} />
                        </button>
                    )}
                </div>
            </div>

            {/* Local Result Header */}
            <div className={`px-3 pt-1.5 border-b flex items-center gap-2 shrink-0 ${isDarkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                <div
                    style={{ fontFamily: "'Anek Tamil', sans-serif" }}
                    className="px-2.5 py-1.5 text-xs font-bold border-b-2 border-emerald-500 text-emerald-600 flex items-center gap-1.5"
                >
                    <BookOpen size={13} />
                    <span>லோக்கல் ஆய்வு</span>
                    {hasLocalAnalyzed && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-50 text-emerald-700">
                            {localIssues.length}
                        </span>
                    )}
                </div>
            </div>

            {/* Panel Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {localLoading && (
                    <div className="h-full flex flex-col items-center justify-center space-y-3 py-10">
                        <Loader2 size={34} className="text-emerald-500 animate-spin" />
                        <p className={`text-xs font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                            எழுத்துப்பிழை &amp; இலக்கண விதிகள் சரிபார்க்கப்படுகின்றன...
                        </p>
                    </div>
                )}

                {!localLoading && localError && (
                    <div className={`p-4 rounded-xl border flex gap-3 ${isDarkMode ? 'bg-red-950/20 border-red-900/40 text-red-300' : 'bg-red-50 border-red-100 text-red-700'}`}>
                        <AlertCircle size={18} className="shrink-0 mt-0.5" />
                        <div className="text-xs space-y-1">
                            <p className="font-bold">ஆய்வு தோல்வி</p>
                            <p>{localError}</p>
                        </div>
                    </div>
                )}

                {!localLoading && !localError && !hasLocalAnalyzed && (
                    <div className="h-full flex flex-col items-center justify-center text-center p-6 py-12 space-y-3">
                        <HelpCircle size={40} className={isDarkMode ? 'text-slate-700' : 'text-slate-300'} />
                        <div className="space-y-1">
                            <p className={`text-sm font-bold ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                                பகுப்பாய்வு இன்னும் தொடங்கப்படவில்லை
                            </p>
                            <p className={`text-xs ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                மேலே உள்ள <strong className="text-violet-600">ஆய்வு செய்க</strong> பொத்தானை அழுத்தி எழுத்து மற்றும் இலக்கணப் பிழைகளைக் காண்க.
                            </p>
                        </div>
                    </div>
                )}

                {!localLoading && !localError && hasLocalAnalyzed && localIssues.length === 0 && (
                    <div className="h-full flex flex-col items-center justify-center text-center p-6 py-12 space-y-3">
                        <CheckCircle size={40} className="text-emerald-500" />
                        <div className="space-y-1">
                            <p className={`text-sm font-bold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                                பிழைகள் ஏதும் கண்டறியப்படவில்லை
                            </p>
                            <p className={`text-xs ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>
                                லோக்கல் அகராதி மற்றும் இலக்கண விதிகளின்படி உரை சரியாக உள்ளது.
                            </p>
                        </div>
                    </div>
                )}

                {!localLoading && !localError && localIssues.length > 0 && (
                    <div className="space-y-3">
                        {localIssues.map((item, idx) => (
                            <div
                                key={`${item.kind}-${item.original}-${idx}`}
                                className={`p-3.5 rounded-xl border transition-all ${
                                    isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                                }`}
                            >
                                <div className="flex items-center justify-between mb-2">
                                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                        item.kind === 'spelling'
                                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    }`}>
                                        {item.ruleLabel || (item.kind === 'spelling' ? 'எழுத்துப்பிழை' : 'இலக்கணப் பிழை')}
                                    </span>
                                </div>
                                <div className="space-y-2 text-xs">
                                    <div>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase">சொல்</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (isMobileDrawer) setIsMobileDrawerOpen(false);
                                                focusAndHighlightWordInEditor(item.original);
                                            }}
                                            title="கிளிக் செய்து இன்புட்டில் இந்த வார்த்தையைக் காண்க"
                                            className="w-full text-left font-bold text-rose-600 bg-rose-50/70 hover:bg-rose-100 px-2 py-1 rounded mt-0.5 cursor-pointer transition-colors border-0"
                                        >
                                            {item.original}
                                        </button>
                                    </div>
                                    {(item.scoredSuggestions && item.scoredSuggestions.length > 0) ? (
                                        <div>
                                            <span className="text-[10px] font-bold text-slate-400 uppercase">பரிந்துரைகள் (பொருத்தம் %)</span>
                                            <div className="flex flex-col gap-1.5 mt-1.5">
                                                {[...item.scoredSuggestions]
                                                    .sort((a, b) => b.percentage - a.percentage)
                                                    .map((sug) => (
                                                        <button
                                                            key={sug.word}
                                                            type="button"
                                                            onClick={() => applyLocalCorrection(item.original, sug.word)}
                                                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border font-bold text-xs cursor-pointer transition text-left ${
                                                                isDarkMode
                                                                    ? 'bg-emerald-950/30 hover:bg-emerald-900/40 text-emerald-300 border-emerald-800/60'
                                                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                                                            }`}
                                                            title="கிளிக் செய்து திருத்தவும்"
                                                        >
                                                            <span className="truncate">✓ {sug.word}</span>
                                                            <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full ${
                                                                isDarkMode
                                                                    ? 'bg-emerald-900/70 text-emerald-200'
                                                                    : 'bg-emerald-100 text-emerald-800'
                                                            }`}>
                                                                {sug.percentage}%
                                                            </span>
                                                        </button>
                                                    ))}
                                            </div>
                                        </div>
                                    ) : item.suggestions.length > 0 && (
                                        <div>
                                            <span className="text-[10px] font-bold text-slate-400 uppercase">பரிந்துரை</span>
                                            <div className="flex flex-col gap-1.5 mt-1">
                                                {item.suggestions.map((sug) => (
                                                    <button
                                                        key={sug}
                                                        type="button"
                                                        onClick={() => applyLocalCorrection(item.original, sug)}
                                                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-xs cursor-pointer transition text-left"
                                                        title="கிளிக் செய்து திருத்தவும்"
                                                    >
                                                        <span>✓ {sug}</span>
                                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">95%</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    {item.kind === 'spelling' && (
                                        <button
                                            type="button"
                                            onClick={() => handleAddWordFromPanel(item.original)}
                                            className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition border-0"
                                        >
                                            <Plus size={12} /> வார்த்தையைச் சேர் (Add to Dictionary)
                                        </button>
                                    )}
                                    {item.explanation && (() => {
                                        const cleanedExp = item.explanation
                                            .replace(/\s*\((?:VA|VD)_Rule_\d+\)\s*:?\s*/gi, ' ')
                                            .replace(/சந்திப் பிழை திருத்தம்\s*:?\s*/g, '')
                                            .trim();
                                        const isExpanded = Boolean(expandedExplanations[idx]);
                                        const isLong = cleanedExp.length > 110 || cleanedExp.split('\n').length > 2;
                                        return (
                                            <div>
                                                <p className={`text-[11px] leading-relaxed whitespace-pre-line ${isExpanded ? '' : 'line-clamp-3'} ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                                                    {cleanedExp}
                                                </p>
                                                {isLong && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setExpandedExplanations((prev) => ({ ...prev, [idx]: !isExpanded }))}
                                                        className="mt-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                                                    >
                                                        {isExpanded ? 'சுருக்கு' : 'மேலும்...'}
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </>
    );

    return (
        <div
            style={{ fontFamily: "'Anek Tamil', sans-serif" }}
            className={`h-screen max-h-screen flex flex-col antialiased overflow-hidden transition-colors duration-200 ${isDarkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-800'}`}
        >
            {/* Sticky Headerbar */}
            <header className={`sticky top-0 z-50 backdrop-blur-md border-b shadow-sm px-4 py-3 flex items-center justify-between gap-2 shrink-0 transition-colors duration-200 ${isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-white/90 border-slate-200/80'}`}>
                <div className="flex items-center gap-1 min-w-0 md:contents">
                    <button
                        type="button"
                        onClick={handleBack}
                        onTouchEnd={handleBack}
                        className="flex items-center gap-0.5 text-blue-500 hover:text-blue-400 font-semibold text-base active:opacity-60 transition-opacity cursor-pointer touch-manipulation select-none -ml-1 p-1 md:p-0 shrink-0"
                        aria-label="Back to Login"
                        title="Back to Login"
                    >
                        <ChevronLeft size={22} strokeWidth={2.5} />
                        <span className="hidden md:inline">Back to Login</span>
                    </button>

                    <h1 className={`text-sm sm:text-base font-bold tracking-tight truncate ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                        Spell Check &amp; AI Analysis
                    </h1>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => setIsMobileDrawerOpen(true)}
                        className="md:hidden relative p-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm transition-all cursor-pointer active:scale-90 flex items-center justify-center"
                        title="ஆய்வு செய்க"
                        aria-label="ஆய்வு செய்க"
                    >
                        {localLoading ? (
                            <Loader2 size={18} className="animate-spin" />
                        ) : (
                            <Sparkles size={18} />
                        )}
                        {hasLocalAnalyzed && localIssues.length > 0 && (
                            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center leading-none">
                                {localIssues.length}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsDarkMode(!isDarkMode)}
                        className={`p-2 rounded-full transition-all cursor-pointer active:scale-90 flex items-center justify-center ${isDarkMode ? 'bg-slate-800 text-amber-400 hover:bg-slate-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                        title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                        aria-label="Toggle theme"
                    >
                        {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
                    </button>
                </div>
            </header>

            <style>{`
                ::highlight(public-spellcheck-jump) {
                    background-color: #fde047;
                    color: #0f172a;
                }
            `}</style>
            {/* Main Content Area - Split Panel Layout on Desktop, Editor-only on Mobile */}
            <main
                ref={splitContainerRef}
                className={`flex-1 min-h-0 flex flex-col md:flex-row p-2 sm:p-4 md:p-6 gap-4 md:gap-0 overflow-hidden w-full max-w-7xl mx-auto h-full ${isResizingPanel ? 'select-none cursor-col-resize' : ''}`}
            >
                {/* Left Side: Editor */}
                <div ref={editorContainerRef} className={`rounded-2xl border shadow-sm flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden transition-colors duration-200 ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/80'}`}>
                    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                        <SimpleRichTextEditor
                            value={text}
                            onChange={handleTextChange}
                            placeholder="எழுத்துப்பிழை மற்றும் இலக்கண விதிகளை ஆய்வு செய்ய இங்கு தமிழ் உரையை உள்ளிடவும்..."
                            hideAIButtons={true}
                            hideFormatButton={true}
                            isDarkMode={isDarkMode}
                            showAIAnalysisButton={true}
                            onAIAnalysis={handleAnalyzeAll}
                            editorFontFamily="'Anek Tamil', sans-serif"
                        />
                    </div>
                </div>

                {/* Draggable Divider (Desktop only) */}
                <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="இரு பகுதிகளின் அகலத்தை சரிசெய்க"
                    title="இழுத்து அகலத்தை மாற்றவும்"
                    onPointerDown={handleResizePointerDown}
                    className="hidden md:flex items-center justify-center w-4 shrink-0 cursor-col-resize group select-none touch-none"
                >
                    <div className={`w-1 h-12 rounded-full transition-colors ${
                        isResizingPanel
                            ? 'bg-violet-500 h-20'
                            : isDarkMode
                                ? 'bg-slate-700 group-hover:bg-violet-400'
                                : 'bg-slate-300 group-hover:bg-violet-500'
                    }`} />
                </div>

                {/* Right Side: Analysis & Recommendations Panel (Desktop only; hidden on mobile) */}
                <div
                    style={{ width: `${panelWidth}px` }}
                    className={`hidden md:flex rounded-2xl border shadow-sm flex-col overflow-hidden transition-colors duration-200 shrink-0 ${
                        isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/80'
                    }`}
                >
                    {renderAnalysisPanel(false)}
                </div>
            </main>

            {/* Mobile 80% Right-Side Drawer */}
            {isMobileDrawerOpen && (
                <div className="fixed inset-0 z-[60] md:hidden flex justify-end">
                    <div
                        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
                        onClick={() => setIsMobileDrawerOpen(false)}
                        aria-hidden="true"
                    />
                    <aside
                        role="dialog"
                        aria-label="பரிந்துரைகள் & ஆய்வு"
                        className={`relative z-[70] w-[80%] max-w-sm h-full flex flex-col border-l shadow-2xl overflow-hidden transition-colors duration-200 ${
                            isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                        }`}
                    >
                        {renderAnalysisPanel(true)}
                    </aside>
                </div>
            )}

            <footer className={`text-center text-[10px] font-medium py-2 shrink-0 ${isDarkMode ? 'text-slate-600' : 'text-slate-400'}`}>
                &copy; {new Date().getFullYear()} Blueprint Generator System
            </footer>
        </div>
    );
};

export default PublicSpellCheckPage;
