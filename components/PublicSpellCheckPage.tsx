import React, { useRef, useState } from 'react';
import { ChevronLeft, Sun, Moon, Sparkles, Loader2, AlertCircle, HelpCircle, CheckCircle, BookOpen } from 'lucide-react';
import SimpleRichTextEditor from './SimpleRichTextEditor';
import {
    checkTamilSpelling,
    getSpellingSuggestions,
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
    explanation: string;
    ruleLabel?: string;
}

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

const PublicSpellCheckPage: React.FC<PublicSpellCheckPageProps> = ({ onClose }) => {
    const [text, setText] = useState('');
    const [isDarkMode, setIsDarkMode] = useState(false);

    // Local project analysis state (Spell Check + Grammar Rules)
    const [localLoading, setLocalLoading] = useState(false);
    const [localIssues, setLocalIssues] = useState<LocalIssueItem[]>([]);
    const [localError, setLocalError] = useState<string | null>(null);
    const [hasLocalAnalyzed, setHasLocalAnalyzed] = useState(false);

    const editorContainerRef = useRef<HTMLDivElement>(null);
    const lastJumpRef = useRef<{ word: string; matchIndex: number }>({ word: '', matchIndex: -1 });

    const handleTextChange = (nextHtml: string) => {
        setText(nextHtml);
        if (!extractPlainText(nextHtml)) {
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
            const [spellRes, grammarSettings, snapshot] = await Promise.all([
                checkTamilSpelling(cleanText),
                getGrammarRules().catch(() => null),
                getSystemWordsSnapshot().catch(() => null),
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

            const misspelledWords = Array.from(new Set(Array.isArray(spellRes) ? spellRes : [])).filter(
                (w) => !correctGrammarSet.has(w)
            );

            if (misspelledWords.length > 0) {
                const suggestionsList = await Promise.all(
                    misspelledWords.slice(0, 25).map((w) => getSpellingSuggestions(w).catch(() => []))
                );
                misspelledWords.slice(0, 25).forEach((word, idx) => {
                    issues.push({
                        kind: 'spelling',
                        original: word,
                        suggestions: suggestionsList[idx] || [],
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

    const applyLocalCorrection = (original: string, replacement: string) => {
        if (!original || !replacement) return;
        const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        setText((prev) => prev.replace(new RegExp(escaped), replacement));
        setLocalIssues((prev) => prev.filter((item) => item.original !== original));
    };

    return (
        <div className={`h-screen max-h-screen flex flex-col font-sans antialiased overflow-hidden transition-colors duration-200 ${isDarkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-800'}`}>
            {/* Sticky Headerbar */}
            <header className={`sticky top-0 z-50 backdrop-blur-md border-b shadow-sm px-4 py-3 flex items-center justify-between shrink-0 transition-colors duration-200 ${isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-white/90 border-slate-200/80'}`}>
                <button
                    type="button"
                    onClick={handleBack}
                    onTouchEnd={handleBack}
                    className="flex items-center gap-0.5 text-blue-500 hover:text-blue-400 font-semibold text-base active:opacity-60 transition-opacity cursor-pointer touch-manipulation select-none -ml-1"
                    aria-label="Back to Login"
                >
                    <ChevronLeft size={24} strokeWidth={2.5} />
                    <span>Back to Login</span>
                </button>

                <h1 className={`text-base font-bold tracking-tight ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                    Spell Check &amp; AI Analysis
                </h1>

                <button
                    type="button"
                    onClick={() => setIsDarkMode(!isDarkMode)}
                    className={`p-2 rounded-full transition-all cursor-pointer active:scale-90 flex items-center justify-center ${isDarkMode ? 'bg-slate-800 text-amber-400 hover:bg-slate-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                    title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    aria-label="Toggle theme"
                >
                    {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
                </button>
            </header>

            <style>{`
                ::highlight(public-spellcheck-jump) {
                    background-color: #fde047;
                    color: #0f172a;
                }
            `}</style>
            {/* Main Content Area - Split Panel Layout */}
            <main className="flex-1 min-h-0 flex flex-col md:flex-row p-2 sm:p-4 md:p-6 gap-4 overflow-hidden w-full max-w-7xl mx-auto h-full">
                {/* Left Side: Editor */}
                <div ref={editorContainerRef} className={`rounded-2xl border shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden transition-colors duration-200 ${isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/80'}`}>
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
                        />
                    </div>
                </div>

                {/* Right Side: Analysis & Recommendations Panel */}
                <div className={`rounded-2xl border shadow-sm w-full md:w-[430px] flex flex-col overflow-hidden transition-colors duration-200 shrink-0 ${
                    isDarkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/80'
                }`}>
                    {/* Panel Header with ஆய்வு செய் button */}
                    <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${
                        isDarkMode ? 'border-slate-800 bg-slate-900/50' : 'border-slate-150 bg-slate-50/60'
                    }`}>
                        <div className="flex items-center gap-2 min-w-0">
                            <Sparkles size={16} className="text-violet-500 shrink-0" />
                            <h2 className={`font-bold text-sm truncate ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                                பரிந்துரைகள் &amp; ஆய்வு
                            </h2>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                            <button
                                type="button"
                                onClick={handleAnalyzeAll}
                                disabled={localLoading}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs font-black shadow-sm transition cursor-pointer disabled:opacity-60"
                            >
                                {localLoading ? (
                                    <Loader2 size={14} className="animate-spin" />
                                ) : (
                                    <Sparkles size={14} />
                                )}
                                <span>ஆய்வு செய்</span>
                            </button>
                        </div>
                    </div>

                    {/* Local Result Header */}
                    <div className={`px-3 pt-2 border-b flex items-center gap-2 ${isDarkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                        <div className="px-3 py-2 text-xs font-black border-b-2 border-emerald-500 text-emerald-600 flex items-center gap-1.5">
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
                        <>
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
                                                மேலே உள்ள <strong className="text-violet-600">ஆய்வு செய்</strong> பொத்தானை அழுத்தி எழுத்து மற்றும் இலக்கணப் பிழைகளைக் காண்க.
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
                                                            onClick={() => focusAndHighlightWordInEditor(item.original)}
                                                            title="கிளிக் செய்து இன்புட்டில் இந்த வார்த்தையைக் காண்க"
                                                            className="w-full text-left font-bold text-rose-600 bg-rose-50/70 hover:bg-rose-100 px-2 py-1 rounded mt-0.5 cursor-pointer transition-colors border-0"
                                                        >
                                                            {item.original}
                                                        </button>
                                                    </div>
                                                    {item.suggestions.length > 0 && (
                                                        <div>
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase">பரிந்துரை</span>
                                                            <div className="flex flex-wrap gap-1.5 mt-1">
                                                                {item.suggestions.map((sug) => (
                                                                    <button
                                                                        key={sug}
                                                                        type="button"
                                                                        onClick={() => applyLocalCorrection(item.original, sug)}
                                                                        className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-xs cursor-pointer transition"
                                                                        title="கிளிக் செய்து திருத்தவும்"
                                                                    >
                                                                        ✓ {sug}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                    {item.explanation && (
                                                        <p className={`text-[11px] leading-relaxed ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                                                            {item.explanation}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </>
                    </div>
                </div>
            </main>

            <footer className={`text-center text-[10px] font-medium py-2 shrink-0 ${isDarkMode ? 'text-slate-600' : 'text-slate-400'}`}>
                &copy; {new Date().getFullYear()} Blueprint Generator System
            </footer>
        </div>
    );
};

export default PublicSpellCheckPage;
