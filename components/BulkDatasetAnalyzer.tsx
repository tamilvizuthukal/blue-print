import React, { useState, useMemo, useRef, useEffect } from 'react';
import Swal from 'sweetalert2';
import { 
    ArrowLeft, Search, Check, AlertCircle, Copy, Trash2, 
    Play, CheckSquare, Square, X, CheckCircle2, ListFilter,
    BookOpen, Sparkles, Download, Database, FileText
} from 'lucide-react';
import {
    analyzeDataset,
    bulkAddDictionaryWords,
    getCustomSandhiRules,
    addCustomSandhiRule,
    getGrammarRules,
    addSqliteCorpusEntry,
    startNlpService,
} from '../services/db';
import {
    extractBulkDatasets,
    BulkDatasetExtractionResult,
} from '../utils/bulkDatasetExtractor';

interface BulkDatasetAnalyzerProps {
    onBack: () => void;
}

const BulkDatasetAnalyzer: React.FC<BulkDatasetAnalyzerProps> = ({ onBack }) => {
    // Left panel states
    const [inputText, setInputText] = useState('');
    const [isAnalyzing, setIsAnalyzing] = useState(false);

    // Right panel states
    const [unknownWords, setUnknownWords] = useState<string[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedWords, setSelectedWords] = useState<Set<string>>(new Set());
    const [visibleCount, setVisibleCount] = useState(200);
    const [isInserting, setIsInserting] = useState(false);
    const [activeTab, setActiveTab] = useState<'words' | 'sandhi' | 'sentences' | 'report'>('words');
    const [extraction, setExtraction] = useState<BulkDatasetExtractionResult | null>(null);
    const [sandhiFilter, setSandhiFilter] = useState<'new' | 'all'>('new');
    const [sentenceFilter, setSentenceFilter] = useState<'all' | 'wrong' | 'correct'>('all');
    const [selectedSandhiIds, setSelectedSandhiIds] = useState<Set<string>>(new Set());
    const [selectedSentenceIds, setSelectedSentenceIds] = useState<Set<string>>(new Set());
    const [isSavingDataset, setIsSavingDataset] = useState(false);

    // Scroll ref for lazy loading
    const rightPanelScrollRef = useRef<HTMLDivElement>(null);
    // Ref for the text editor textarea
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    // Flag to ignore onSelect event when selection is programmatic
    const isProgrammaticSelectionRef = useRef(false);

    // Highlight and select the word in the text editor (cycles through occurrences)
    const highlightWordInEditor = (word: string) => {
        const textarea = textareaRef.current;
        if (!textarea) return;

        const text = inputText;
        let searchIndex = 0;

        // Cycle occurrences if clicking the already selected word
        const currentSelectedText = text.substring(textarea.selectionStart, textarea.selectionEnd);
        if (currentSelectedText === word) {
            searchIndex = textarea.selectionEnd;
        }

        let index = text.indexOf(word, searchIndex);
        if (index === -1) {
            index = text.indexOf(word); // Wrap around to first occurrence
        }

        if (index !== -1) {
            isProgrammaticSelectionRef.current = true;
            textarea.focus();
            textarea.setSelectionRange(index, index + word.length);
            
            // Reset programmatic flag after selection triggers onSelect synchronously
            setTimeout(() => {
                isProgrammaticSelectionRef.current = false;
            }, 50);
        } else {
            Swal.fire({
                title: 'Info',
                text: `"${word}" not found in editor text.`,
                icon: 'info',
                timer: 1500,
                showConfirmButton: false
            });
        }
    };

    // Auto-select text in text editor and put in the search textbox
    const handleTextareaSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
        if (isProgrammaticSelectionRef.current) return;

        const textarea = e.currentTarget;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        if (start !== end) {
            const selectedText = textarea.value.substring(start, end).trim();
            // Automatically update search textbox if it's a valid candidate (non-empty and contains Tamil chars)
            if (selectedText && selectedText.length < 50 && /[\u0B80-\u0BFF]/.test(selectedText)) {
                setSearchQuery(selectedText);
            }
        }
    };

    // Statistics from the last analysis
    const [stats, setStats] = useState<{
        totalExtracted: number;
        unique: number;
        matches: number;
        unknown: number;
    } | null>(null);

    // Clean text processing
    const handleClearText = () => {
        setInputText('');
        setUnknownWords([]);
        setSearchQuery('');
        setSelectedWords(new Set());
        setStats(null);
        setExtraction(null);
        setSelectedSandhiIds(new Set());
        setSelectedSentenceIds(new Set());
    };

    const handleCopyText = async () => {
        if (!inputText) {
            Swal.fire({
                title: 'Info',
                text: 'No text to copy.',
                icon: 'info',
                timer: 1500,
                showConfirmButton: false
            });
            return;
        }
        try {
            await navigator.clipboard.writeText(inputText);
            Swal.fire({
                title: 'Copied!',
                text: 'Text copied to clipboard successfully.',
                icon: 'success',
                timer: 1500,
                showConfirmButton: false
            });
        } catch (err) {
            console.error('Failed to copy text:', err);
            Swal.fire('Error', 'Failed to copy text.', 'error');
        }
    };

    // Run Cleanup and extraction
    const handleAnalyze = async () => {
        if (!inputText.trim()) {
            Swal.fire('Warning', 'Please enter or paste some Tamil text first.', 'warning');
            return;
        }

        setIsAnalyzing(true);
        setSelectedWords(new Set());
        setVisibleCount(200);

        try {
            const [res, existingSandhi, existingGrammar] = await Promise.all([
                analyzeDataset(inputText),
                getCustomSandhiRules().catch(() => []),
                getGrammarRules().catch(() => []),
            ]);
            setUnknownWords(res.unknownWords);
            setStats({
                totalExtracted: res.totalExtractedCount,
                unique: res.uniqueCount,
                matches: res.matchCount,
                unknown: res.unknownCount
            });

            const ext = extractBulkDatasets(
                inputText,
                Array.isArray(existingSandhi) ? existingSandhi : [],
                Array.isArray(existingGrammar) ? existingGrammar : []
            );
            setExtraction(ext);
            setSelectedSandhiIds(new Set(ext.sandhiCandidates.filter((c) => !c.isExistingRule).map((c) => c.id)));
            setSelectedSentenceIds(new Set(ext.sentencePairs.map((s) => s.id)));

            // Show SweetAlert Completed Dialog (Requirement 7)
            Swal.fire({
                title: 'முழுப் பகுப்பாய்வு முடிந்தது',
                html: `
                    <div class="text-left font-semibold text-slate-700 space-y-2 mt-4 p-4 bg-gray-50 rounded-2xl border border-gray-100 text-xs">
                        <div class="flex justify-between border-b border-gray-200/60 pb-1.5">
                            <span>மொத்த சொற்கள் / புதியவை:</span>
                            <span class="font-extrabold text-indigo-600">${res.totalExtractedCount.toLocaleString()} / ${res.unknownCount.toLocaleString()}</span>
                        </div>
                        <div class="flex justify-between border-b border-gray-200/60 py-1.5">
                            <span>புதிய ஒற்றெழுத்து விதிகள்:</span>
                            <span class="font-extrabold text-emerald-600">${ext.newSandhiCount} (உள்ள விதிகள் தவிர்ப்பு: ${ext.existingSandhiSkippedCount})</span>
                        </div>
                        <div class="flex justify-between pt-1.5">
                            <span>தவறான / சரியான வாக்கியங்கள்:</span>
                            <span class="font-extrabold text-slate-900">${ext.wrongSentenceCount} தவறு · ${ext.correctSentenceCount} சரி</span>
                        </div>
                    </div>
                `,
                icon: 'success',
                confirmButtonText: 'முடிவுகளைப் பார்',
                confirmButtonColor: '#4f46e5'
            });

        } catch (err: any) {
            console.error('Error analyzing dataset:', err);
            Swal.fire('Error', err.message || 'Failed to analyze text.', 'error');
        } finally {
            setIsAnalyzing(false);
        }
    };

    const handleSaveNewSandhiRules = async () => {
        if (!extraction) return;
        const targets = extraction.sandhiCandidates.filter(
            (c) => !c.isExistingRule && selectedSandhiIds.has(c.id)
        );
        if (targets.length === 0) {
            Swal.fire('Info', 'சேர்க்க வேண்டிய புதிய ஒற்றெழுத்து விதிகள் தேர்வு செய்யப்படவில்லை.', 'info');
            return;
        }
        setIsSavingDataset(true);
        let saved = 0;
        const savedIds = new Set<string>();
        try {
            for (const c of targets) {
                const reason = `${c.nannoolRule} — ${c.explanation} (எ.கா: ${c.example})`;
                const res = await addCustomSandhiRule(c.word1, c.word2, c.behavior, reason);
                if (res && res.success) {
                    saved++;
                    savedIds.add(c.id);
                }
            }
            setExtraction((prev) =>
                prev
                    ? {
                        ...prev,
                        sandhiCandidates: prev.sandhiCandidates.map((c) =>
                            savedIds.has(c.id)
                                ? { ...c, isExistingRule: true, existingReason: 'DB-இல் சேர்க்கப்பட்டது' }
                                : c
                        ),
                        newSandhiCount: Math.max(0, prev.newSandhiCount - saved),
                        existingSandhiSkippedCount: prev.existingSandhiSkippedCount + saved,
                    }
                    : prev
            );
            setSelectedSandhiIds(new Set());
            Swal.fire('வெற்றி!', `${saved} புதிய ஒற்றெழுத்து / நன்னூல் விதிகள் DB-இல் உறுதிசெய்யப்பட்டு சேர்க்கப்பட்டன.`, 'success');
        } catch (err: any) {
            Swal.fire('Error', err?.message || 'சந்தி விதிகளைச் சேர்ப்பதில் பிழை.', 'error');
        } finally {
            setIsSavingDataset(false);
        }
    };

    const handleSaveSentencesToCorpus = async () => {
        if (!extraction) return;
        const targets = extraction.sentencePairs.filter((s) => selectedSentenceIds.has(s.id));
        if (targets.length === 0) {
            Swal.fire('Info', 'சேர்க்க வேண்டிய வாக்கியங்கள் தேர்வு செய்யப்படவில்லை.', 'info');
            return;
        }
        setIsSavingDataset(true);
        let added = 0;
        let alreadyExists = 0;
        try {
            const insertEntry = async (s: (typeof targets)[number]) => {
                return await addSqliteCorpusEntry({
                    err_text: s.wrongSentence,
                    corr_text: s.correctSentence,
                    error_type: s.errorTypes[0] || (s.isError ? 'grammar' : 'no_op'),
                    edit_dist: s.isError ? 1 : 0,
                    source_file: 'bulk_dataset_analyzer',
                });
            };

            let serviceEnsured = false;
            for (const s of targets) {
                try {
                    const res = await insertEntry(s);
                    if (res?.added) added++;
                    else alreadyExists++;
                } catch (err: any) {
                    const msg = String(err?.message || '').toLowerCase();
                    if (!serviceEnsured && (msg.includes('offline') || msg.includes('503') || msg.includes('8001'))) {
                        serviceEnsured = true;
                        const started = await startNlpService();
                        if (!started?.success) {
                            throw new Error(started?.error || 'Python NLP சேவையைத் தொடங்க முடியவில்லை.');
                        }
                        const retryRes = await insertEntry(s);
                        if (retryRes?.added) added++;
                        else alreadyExists++;
                    } else {
                        throw err;
                    }
                }
            }
            Swal.fire(
                'வெற்றி!',
                `${added} புதிய வாக்கியங்கள் Corpus DB-இல் சேர்க்கப்பட்டன.${alreadyExists > 0 ? ` (${alreadyExists} ஏற்கனவே இருந்தவை)` : ''}`,
                'success'
            );
        } catch (err: any) {
            Swal.fire('Error', err?.message || 'Corpus DB-இல் சேர்ப்பதில் பிழை.', 'error');
        } finally {
            setIsSavingDataset(false);
        }
    };

    const handleSaveAllToDatabase = async () => {
        if (!extraction) return;
        setIsSavingDataset(true);
        const summaryParts: string[] = [];
        try {
            if (unknownWords.length > 0) {
                const wordRes = await bulkAddDictionaryWords(unknownWords, true);
                summaryParts.push(`அகராதி சொற்கள்: ${wordRes?.addedCount ?? unknownWords.length}`);
                setUnknownWords([]);
                setSelectedWords(new Set());
            }

            const newSandhi = extraction.sandhiCandidates.filter((c) => !c.isExistingRule);
            if (newSandhi.length > 0) {
                let sandhiSaved = 0;
                const savedIds = new Set<string>();
                for (const c of newSandhi) {
                    const reason = `${c.nannoolRule} — ${c.explanation} (எ.கா: ${c.example})`;
                    const r = await addCustomSandhiRule(c.word1, c.word2, c.behavior, reason);
                    if (r?.success) {
                        sandhiSaved++;
                        savedIds.add(c.id);
                    }
                }
                setExtraction((prev) =>
                    prev
                        ? {
                            ...prev,
                            sandhiCandidates: prev.sandhiCandidates.map((c) =>
                                savedIds.has(c.id)
                                    ? { ...c, isExistingRule: true, existingReason: 'DB-இல் சேர்க்கப்பட்டது' }
                                    : c
                            ),
                            newSandhiCount: Math.max(0, prev.newSandhiCount - sandhiSaved),
                            existingSandhiSkippedCount: prev.existingSandhiSkippedCount + sandhiSaved,
                        }
                        : prev
                );
                setSelectedSandhiIds(new Set());
                summaryParts.push(`புதிய ஒற்றெழுத்து விதிகள்: ${sandhiSaved}`);
            }

            if (extraction.sentencePairs.length > 0) {
                await startNlpService().catch(() => null);
                let sentAdded = 0;
                for (const s of extraction.sentencePairs) {
                    const r = await addSqliteCorpusEntry({
                        err_text: s.wrongSentence,
                        corr_text: s.correctSentence,
                        error_type: s.errorTypes[0] || (s.isError ? 'grammar' : 'no_op'),
                        edit_dist: s.isError ? 1 : 0,
                        source_file: 'bulk_dataset_analyzer',
                    });
                    if (r?.added) sentAdded++;
                }
                summaryParts.push(`Corpus வாக்கியங்கள்: ${sentAdded}`);
            }

            Swal.fire(
                'அனைத்தும் சேமிக்கப்பட்டது!',
                summaryParts.length > 0 ? summaryParts.join(' | ') : 'புதிய தரவுகள் எதுவும் இல்லை.',
                'success'
            );
        } catch (err: any) {
            Swal.fire('Error', err?.message || 'தரவுத்தளத்தில் சேமிக்கும்போது பிழை ஏற்பட்டது.', 'error');
        } finally {
            setIsSavingDataset(false);
        }
    };

    const handleDownloadJsonl = () => {
        if (!extraction) return;
        const lines: string[] = [];
        for (const s of extraction.sentencePairs) {
            lines.push(
                JSON.stringify({
                    type: 'sentence_pair',
                    input: s.wrongSentence,
                    expected: s.correctSentence,
                    is_error: s.isError,
                    error_types: s.errorTypes,
                    rule_ids: s.ruleIds,
                    explanations: s.explanations,
                })
            );
        }
        for (const c of extraction.sandhiCandidates.filter((x) => !x.isExistingRule)) {
            lines.push(
                JSON.stringify({
                    type: 'sandhi_rule',
                    word1: c.word1,
                    word2: c.word2,
                    behavior: c.behavior,
                    nannool_rule: c.nannoolRule,
                    explanation: c.explanation,
                    example: c.example,
                })
            );
        }
        const blob = new Blob([lines.join('\n')], { type: 'application/x-ndjson;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tamil-bulk-dataset-${Date.now()}.jsonl`;
        a.click();
        URL.revokeObjectURL(url);
    };

    // Filtered words in right panel based on search box
    const filteredWords = useMemo(() => {
        const query = searchQuery.trim().normalize('NFC');
        if (!query) return unknownWords;
        return unknownWords.filter(w => w.includes(query));
    }, [unknownWords, searchQuery]);

    // Handle scroll for virtual/lazy loading to keep DOM light
    const handleRightPanelScroll = () => {
        const container = rightPanelScrollRef.current;
        if (!container) return;

        // If we are close to the bottom (within 100px), render more items
        if (container.scrollHeight - container.scrollTop - container.clientHeight < 100) {
            if (visibleCount < filteredWords.length) {
                setVisibleCount(prev => Math.min(prev + 200, filteredWords.length));
            }
        }
    };

    // Reset visible count when filtered list changes
    useEffect(() => {
        setVisibleCount(200);
    }, [searchQuery, unknownWords]);

    // Word selection helper
    const handleToggleSelectWord = (word: string) => {
        setSelectedWords(prev => {
            const next = new Set(prev);
            if (next.has(word)) {
                next.delete(word);
            } else {
                next.add(word);
            }
            return next;
        });
    };

    const isAllSelected = useMemo(() => {
        if (filteredWords.length === 0) return false;
        return filteredWords.every(w => selectedWords.has(w));
    }, [filteredWords, selectedWords]);

    const handleToggleSelectAll = () => {
        if (isAllSelected) {
            // Deselect all filtered words
            setSelectedWords(prev => {
                const next = new Set(prev);
                filteredWords.forEach(w => next.delete(w));
                return next;
            });
        } else {
            // Select all filtered words
            setSelectedWords(prev => {
                const next = new Set(prev);
                filteredWords.forEach(w => next.add(w));
                return next;
            });
        }
    };

    // Remove word from list instantly without database changes (Requirement 4)
    const handleRemoveWordFromAnalysis = (word: string) => {
        setUnknownWords(prev => prev.filter(w => w !== word));
        setSelectedWords(prev => {
            if (prev.has(word)) {
                const next = new Set(prev);
                next.delete(word);
                return next;
            }
            return prev;
        });
        if (stats) {
            setStats(prev => prev ? {
                ...prev,
                unknown: prev.unknown - 1
            } : null);
        }
    };

    // Bulk insertion handling
    const performBulkInsert = async (wordsToInsert: string[]) => {
        if (wordsToInsert.length === 0) {
            Swal.fire('Warning', 'No words selected or available for insertion.', 'warning');
            return;
        }

        setIsInserting(true);
        try {
            Swal.fire({
                title: 'Saving to Dictionary...',
                text: `Inserting ${wordsToInsert.length} words in bulk.`,
                allowOutsideClick: false,
                didOpen: () => {
                    Swal.showLoading();
                }
            });

            // Call bulk insertion API with custom flag true
            const res = await bulkAddDictionaryWords(wordsToInsert, true);

            Swal.close();

            // Show SweetAlert Insert Completed Dialog (Requirement 7)
            Swal.fire({
                title: 'Dictionary Update Completed',
                html: `
                    <div class="text-left font-semibold text-slate-700 space-y-2 mt-4 p-4 bg-gray-50 rounded-2xl border border-gray-100">
                        <div class="flex justify-between border-b border-gray-200/60 pb-2">
                            <span>Selected Words:</span>
                            <span class="font-extrabold text-slate-900">${res.selectedCount.toLocaleString()}</span>
                        </div>
                        <div class="flex justify-between border-b border-gray-200/60 py-2">
                            <span>Successfully Added:</span>
                            <span class="font-extrabold text-green-600">${res.addedCount.toLocaleString()}</span>
                        </div>
                        <div class="flex justify-between border-b border-gray-200/60 py-2">
                            <span>Skipped Existing:</span>
                            <span class="font-extrabold text-amber-600">${res.skippedCount.toLocaleString()}</span>
                        </div>
                        <div class="flex justify-between pt-2">
                            <span>Failed:</span>
                            <span class="font-extrabold ${res.failedCount > 0 ? 'text-red-600' : 'text-slate-900'}">${res.failedCount.toLocaleString()}</span>
                        </div>
                    </div>
                `,
                icon: res.failedCount > 0 ? 'warning' : 'success',
                confirmButtonText: 'Done',
                confirmButtonColor: '#4f46e5'
            });

            // Remove successfully added words from current list
            const addedSet = new Set(wordsToInsert);
            setUnknownWords(prev => prev.filter(w => !addedSet.has(w)));
            setSelectedWords(prev => {
                const next = new Set(prev);
                wordsToInsert.forEach(w => next.delete(w));
                return next;
            });

            if (stats) {
                setStats(prev => prev ? {
                    ...prev,
                    unknown: Math.max(0, prev.unknown - res.addedCount)
                } : null);
            }

        } catch (err: any) {
            Swal.close();
            console.error('Error inserting words:', err);
            Swal.fire('Error', err.message || 'Failed to insert words into dictionary.', 'error');
        } finally {
            setIsInserting(false);
        }
    };

    const handleAddAll = () => {
        performBulkInsert(unknownWords);
    };

    const handleAddSelected = () => {
        performBulkInsert(Array.from(selectedWords));
    };

    // Sort words alphabetically (locale ta)
    const sortedWords = useMemo(() => {
        return [...filteredWords].sort((a, b) => a.localeCompare(b, 'ta'));
    }, [filteredWords]);

    // Group sorted words by first character
    const groupedWords = useMemo(() => {
        const groups: { [key: string]: string[] } = {};
        sortedWords.forEach(word => {
            const firstChar = word.charAt(0);
            if (!groups[firstChar]) {
                groups[firstChar] = [];
            }
            groups[firstChar].push(word);
        });
        return groups;
    }, [sortedWords]);

    // Render grouped words list with Select/Deselect all group functionality
    const renderGroupedList = () => {
        let renderedWordCount = 0;
        const elements: React.ReactNode[] = [];

        for (const [char, words] of Object.entries(groupedWords)) {
            if (renderedWordCount >= visibleCount) break;

            const groupWordsInSelected = words.filter(w => selectedWords.has(w));
            const allSelected = groupWordsInSelected.length === words.length;
            const someSelected = groupWordsInSelected.length > 0 && !allSelected;

            const handleToggleGroup = () => {
                setSelectedWords(prev => {
                    const next = new Set(prev);
                    if (allSelected) {
                        // Deselect all words in this group
                        words.forEach(w => next.delete(w));
                    } else {
                        // Select all words in this group
                        words.forEach(w => next.add(w));
                    }
                    return next;
                });
            };

            elements.push(
                <div key={`group-${char}`} className="mb-4">
                    {/* Group Header with Checkbox and select/deselect shortcuts */}
                    <div className="flex items-center justify-between px-2.5 py-2 bg-slate-100/60 rounded-xl border border-slate-200/50 mb-2 shrink-0">
                        <div className="flex items-center gap-2">
                            <button
                                onClick={handleToggleGroup}
                                className="text-slate-400 hover:text-indigo-650 transition shrink-0"
                                title={allSelected ? "Deselect Group" : "Select Group"}
                            >
                                {allSelected ? (
                                    <CheckSquare size={15} className="text-indigo-600" />
                                ) : someSelected ? (
                                    <div className="w-[15px] h-[15px] border border-indigo-650 bg-indigo-50 flex items-center justify-center rounded">
                                        <div className="w-2.5 h-0.5 bg-indigo-650" />
                                    </div>
                                ) : (
                                    <Square size={15} className="text-slate-400" />
                                )}
                            </button>
                            <span className="text-xs font-extrabold text-slate-800">
                                {char} ({words.length} {words.length === 1 ? 'சொல்' : 'சொற்கள்'})
                            </span>
                        </div>
                        
                        <div className="flex gap-2">
                            <button
                                onClick={() => {
                                    setSelectedWords(prev => {
                                        const next = new Set(prev);
                                        words.forEach(w => next.add(w));
                                        return next;
                                    });
                                }}
                                className="text-[10px] font-bold text-indigo-600 hover:underline"
                            >
                                தேர்வு செய்க
                            </button>
                            <span className="text-slate-300 text-[10px]">|</span>
                            <button
                                onClick={() => {
                                    setSelectedWords(prev => {
                                        const next = new Set(prev);
                                        words.forEach(w => next.delete(w));
                                        return next;
                                    });
                                }}
                                className="text-[10px] font-bold text-slate-500 hover:underline"
                            >
                                நீக்குக
                            </button>
                        </div>
                    </div>

                    {/* Grouped Words */}
                    <div className="flex flex-col gap-2 pl-1">
                        {words.map(word => {
                            renderedWordCount++;
                            if (renderedWordCount > visibleCount) return null;

                            const isSelected = selectedWords.has(word);
                            return (
                                <div 
                                    key={word}
                                    className="flex items-center gap-2.5 py-1 min-w-0"
                                >
                                    <button
                                        onClick={() => handleToggleSelectWord(word)}
                                        className="text-slate-400 hover:text-indigo-600 transition shrink-0"
                                    >
                                        {isSelected ? (
                                            <CheckSquare size={16} className="text-indigo-600" />
                                        ) : (
                                            <Square size={16} className="text-slate-350" />
                                        )}
                                    </button>
                                    
                                    {/* Modern Pill Style Tag */}
                                    <div 
                                        onClick={() => highlightWordInEditor(word)}
                                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border transition-all min-w-0 cursor-pointer ${
                                            isSelected 
                                                ? 'bg-indigo-50/50 border-indigo-200 text-indigo-900 shadow-sm' 
                                                : 'bg-slate-50/50 border-slate-200/85 text-slate-800 hover:bg-slate-100/70 hover:border-slate-300 hover:shadow-sm'
                                        }`}
                                    >
                                        <span 
                                            style={{ fontFamily: "'TAU-Pallai', 'Inter', sans-serif", fontSize: '14px' }}
                                            className="font-bold truncate max-w-[170px]"
                                            title={word}
                                        >
                                            {word}
                                        </span>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation(); // Avoid triggering highlighting/selection when deleting
                                                handleRemoveWordFromAnalysis(word);
                                            }}
                                            className="text-slate-400 hover:text-red-500 hover:bg-red-50/50 w-4 h-4 rounded-full flex items-center justify-center transition leading-none text-xs shrink-0 font-extrabold"
                                            title="Remove from analysis list"
                                        >
                                            &times;
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            );
        }

        return elements;
    };

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700 h-[calc(100vh-140px)] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-100 pb-4 shrink-0">
                <div className="flex items-center gap-3">
                    <button
                        onClick={onBack}
                        className="p-2 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition"
                        title="Back to Dictionary Words"
                    >
                        <ArrowLeft size={22} />
                    </button>
                    <div>
                        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
                            <ListFilter className="text-indigo-600" size={26} />
                            Bulk Dataset Analyzer
                        </h1>
                        <p className="text-xs font-semibold text-gray-400 mt-0.5">
                            Extract Tamil words from books, PDFs, OCR output, and analyze against the dictionary database.
                        </p>
                    </div>
                </div>
            </div>

            {/* Layout Panels */}
            <div className="flex-1 flex flex-col md:flex-row gap-6 min-h-0 overflow-hidden">
                
                {/* Left Panel (Text Processing Area) - 58% width */}
                <div className="w-full md:w-[58%] flex flex-col bg-white rounded-2xl border border-gray-100 p-5 shadow-sm min-h-0 overflow-hidden">
                    <div className="flex items-center justify-between mb-3 shrink-0">
                        <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                            Paste Tamil Text Dataset
                        </label>
                        {inputText && (
                            <span className="text-[10px] bg-slate-100 text-slate-600 font-bold px-2 py-0.5 rounded-lg">
                                {inputText.length.toLocaleString()} characters
                            </span>
                        )}
                    </div>
                    
                    <div className="flex-1 min-h-0 relative">
                        <textarea
                            ref={textareaRef}
                            value={inputText}
                            onChange={(e) => setInputText(e.target.value)}
                            onSelect={handleTextareaSelect}
                            placeholder="அச்சுப்பொறி, வலைத்தளங்கள், மின்நூல்கள் மற்றும் OCR வெளியீடுகளில் இருந்து உரைகளை இங்கே ஒட்டவும்..."
                            className="w-full h-full p-4 rounded-xl border border-gray-100 focus:border-indigo-500 focus:outline-none bg-slate-50/40 focus:bg-white transition-all text-sm font-medium text-gray-800 resize-none font-sans selection:bg-yellow-300 selection:text-slate-900"
                            disabled={isAnalyzing}
                        />
                        {isAnalyzing && (
                            <div className="absolute inset-0 bg-white/75 backdrop-blur-[1px] flex flex-col items-center justify-center rounded-xl">
                                <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                                <p className="text-sm font-bold text-indigo-600 mt-4 animate-pulse">
                                    Preprocessing text & analyzing dictionary...
                                </p>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-3 mt-4 pt-4 border-t border-gray-50 shrink-0">
                        <button
                            onClick={handleAnalyze}
                            disabled={isAnalyzing || !inputText.trim()}
                            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:hover:bg-indigo-600 px-5 py-3 text-sm font-bold text-white transition shadow-lg shadow-indigo-100"
                        >
                            <Play size={16} fill="currentColor" />
                            Analyze Words
                        </button>
                        <button
                            onClick={handleClearText}
                            disabled={isAnalyzing || !inputText}
                            className="inline-flex items-center gap-2 rounded-xl bg-white border border-gray-200 hover:border-gray-300 disabled:opacity-50 disabled:hover:bg-white px-5 py-3 text-sm font-bold text-gray-600 hover:bg-gray-50 transition"
                        >
                            Clear Text
                        </button>
                        <button
                            onClick={handleCopyText}
                            disabled={isAnalyzing || !inputText}
                            className="inline-flex items-center gap-2 rounded-xl bg-white border border-gray-200 hover:border-gray-300 disabled:opacity-50 disabled:hover:bg-white px-5 py-3 text-sm font-bold text-gray-600 hover:bg-gray-50 transition"
                        >
                            <Copy size={16} />
                            Copy Text
                        </button>
                    </div>
                </div>

                {/* Right Panel (Multi-Dataset Extraction Panel) - 42% width */}
                <div className="w-full md:w-[42%] flex flex-col bg-white rounded-2xl border border-gray-100 shadow-sm min-h-0 overflow-hidden">
                    {/* Dataset Tabs */}
                    <div className="px-3 pt-3 pb-2 border-b border-gray-100 bg-slate-50/70 flex items-center gap-1.5 flex-wrap shrink-0">
                        <button
                            type="button"
                            onClick={() => setActiveTab('words')}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                activeTab === 'words'
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'bg-white text-gray-600 border border-gray-200 hover:border-indigo-300'
                            }`}
                        >
                            சொற்கள் ({unknownWords.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('sandhi')}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                activeTab === 'sandhi'
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'bg-white text-gray-600 border border-gray-200 hover:border-emerald-300'
                            }`}
                        >
                            ஒற்றெழுத்து ({extraction ? extraction.newSandhiCount : 0})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('sentences')}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                activeTab === 'sentences'
                                    ? 'bg-amber-600 text-white shadow-xs'
                                    : 'bg-white text-gray-600 border border-gray-200 hover:border-amber-300'
                            }`}
                        >
                            வாக்கியங்கள் ({extraction ? extraction.sentencePairs.length : 0})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('report')}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                activeTab === 'report'
                                    ? 'bg-slate-800 text-white shadow-xs'
                                    : 'bg-white text-gray-600 border border-gray-200 hover:border-slate-400'
                            }`}
                        >
                            அறிக்கை
                        </button>
                    </div>

                    {activeTab === 'words' && (
                        <>
                    {/* Header Details */}
                    <div className="p-4 border-b border-gray-50 shrink-0 space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                Unknown Words Panel
                            </h3>
                            {unknownWords.length > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-100 animate-pulse">
                                    {unknownWords.length.toLocaleString()} words
                                </span>
                            )}
                        </div>

                        {/* Search Box */}
                        <div className="relative">
                            <input
                                type="text"
                                placeholder="Search unknown words..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full bg-slate-50 text-slate-800 pl-9 pr-8 py-2 rounded-xl text-xs border border-transparent focus:border-indigo-100 focus:bg-white focus:outline-none transition-all placeholder:text-slate-400 placeholder:font-semibold"
                            />
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>

                        {/* Actions for Insertion */}
                        {unknownWords.length > 0 && (
                            <div className="grid grid-cols-2 gap-2 pt-1">
                                <button
                                    onClick={handleAddAll}
                                    disabled={isInserting}
                                    className="py-2 text-[11px] font-bold text-center bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition shadow-md shadow-indigo-50 disabled:opacity-50"
                                >
                                    Add All Words
                                </button>
                                <button
                                    onClick={handleAddSelected}
                                    disabled={isInserting || selectedWords.size === 0}
                                    className="py-2 text-[11px] font-bold text-center bg-white border border-slate-200 hover:border-slate-300 text-slate-700 rounded-lg transition shadow-sm hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-white disabled:hover:border-slate-200"
                                >
                                    Add Selected ({selectedWords.size})
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Words Selection Header (if dataset is loaded) */}
                    {unknownWords.length > 0 && (
                        <div className="px-4 py-2 border-b border-gray-50 bg-[#fafafa] flex items-center justify-between shrink-0">
                            <button
                                onClick={handleToggleSelectAll}
                                className="flex items-center gap-2 text-[11px] font-extrabold text-slate-600 hover:text-slate-800 cursor-pointer"
                            >
                                {isAllSelected ? (
                                    <CheckSquare size={14} className="text-indigo-600" />
                                ) : (
                                    <Square size={14} className="text-slate-400" />
                                )}
                                <span>Select All Filtered</span>
                            </button>
                            
                            <span className="text-[10px] font-bold text-slate-400">
                                Showing {Math.min(visibleCount, filteredWords.length).toLocaleString()} of {filteredWords.length.toLocaleString()}
                            </span>
                        </div>
                    )}

                    {/* Scrollable Words Container */}
                    <div 
                        ref={rightPanelScrollRef}
                        onScroll={handleRightPanelScroll}
                        className="flex-1 overflow-y-auto p-4 min-h-0"
                    >
                        {unknownWords.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <CheckCircle2 className="text-slate-200 mb-3" size={44} />
                                <h4 className="text-sm font-bold text-slate-700">No Unknown Words</h4>
                                <p className="text-xs font-semibold text-slate-400 mt-1 max-w-[200px]">
                                    {stats ? "All extracted words are already in the dictionary!" : "Paste Tamil text on the left panel and click Analyze Words."}
                                </p>
                            </div>
                        ) : filteredWords.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <Search className="text-slate-200 mb-3" size={40} />
                                <h4 className="text-xs font-bold text-slate-700">No matches found</h4>
                                <p className="text-[11px] text-slate-400 mt-0.5">Try a different search term.</p>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-2">
                                {renderGroupedList()}

                                {visibleCount < filteredWords.length && (
                                    <div className="text-center py-2 shrink-0">
                                        <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                        </>
                    )}

                    {activeTab === 'sandhi' && (
                        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                            <div className="p-3 border-b border-gray-100 space-y-2 shrink-0">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setSandhiFilter('new')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                                sandhiFilter === 'new'
                                                    ? 'bg-emerald-600 text-white'
                                                    : 'bg-slate-100 text-slate-600'
                                            }`}
                                        >
                                            புதிய விதிகள் ({extraction?.newSandhiCount || 0})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setSandhiFilter('all')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                                                sandhiFilter === 'all'
                                                    ? 'bg-slate-800 text-white'
                                                    : 'bg-slate-100 text-slate-600'
                                            }`}
                                        >
                                            அனைத்தும் ({extraction?.sandhiCandidates.length || 0})
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleSaveNewSandhiRules}
                                        disabled={isSavingDataset || selectedSandhiIds.size === 0}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                    >
                                        <Database size={12} /> புதிய விதிகளை DB-இல் சேர் ({selectedSandhiIds.size})
                                    </button>
                                </div>
                                {extraction && extraction.existingSandhiSkippedCount > 0 && (
                                    <p className="text-[11px] text-slate-500 font-medium">
                                        ஏற்கனவே உள்ள {extraction.existingSandhiSkippedCount} விதிகள் தானாகத் தவிர்க்கப்பட்டன.
                                    </p>
                                )}
                            </div>
                            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-0">
                                {!extraction ? (
                                    <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-400 text-xs">
                                        <BookOpen size={36} className="mb-2 text-slate-200" />
                                        உரையை உள்ளிட்டு Analyze Words அழுத்தவும்.
                                    </div>
                                ) : (
                                    extraction.sandhiCandidates
                                        .filter((c) => (sandhiFilter === 'new' ? !c.isExistingRule : true))
                                        .map((c) => (
                                            <div
                                                key={c.id}
                                                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                                                    c.isExistingRule
                                                        ? 'bg-slate-50/70 border-slate-200 opacity-75'
                                                        : 'bg-emerald-50/30 border-emerald-200'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2">
                                                        {!c.isExistingRule && (
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedSandhiIds.has(c.id)}
                                                                onChange={() => {
                                                                    const next = new Set(selectedSandhiIds);
                                                                    if (next.has(c.id)) next.delete(c.id);
                                                                    else next.add(c.id);
                                                                    setSelectedSandhiIds(next);
                                                                }}
                                                                className="rounded text-emerald-600"
                                                            />
                                                        )}
                                                        <span className="font-extrabold text-slate-900">
                                                            {c.word1} + {c.word2}
                                                        </span>
                                                    </div>
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            c.behavior === 'double'
                                                                ? 'bg-indigo-100 text-indigo-800'
                                                                : 'bg-amber-100 text-amber-800'
                                                        }`}
                                                    >
                                                        {c.behavior === 'double' ? 'வல்லினம் மிகும்' : 'வல்லினம் மிகாது'}
                                                    </span>
                                                </div>
                                                <div className="text-[11px] font-bold text-emerald-800">
                                                    {c.nannoolRule}
                                                </div>
                                                <p className="text-[11px] text-slate-600 leading-relaxed">
                                                    {c.explanation}
                                                </p>
                                                <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                                                    <span>எ.கா: <strong className="text-slate-700">{c.example}</strong></span>
                                                    {c.isExistingRule && (
                                                        <span className="text-amber-700 font-bold">{c.existingReason}</span>
                                                    )}
                                                </div>
                                            </div>
                                        ))
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'sentences' && (
                        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                            <div className="p-3 border-b border-gray-100 space-y-2 shrink-0">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-1">
                                        {(['all', 'wrong', 'correct'] as const).map((f) => (
                                            <button
                                                key={f}
                                                type="button"
                                                onClick={() => setSentenceFilter(f)}
                                                className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                                    sentenceFilter === f
                                                        ? 'bg-amber-600 text-white'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                {f === 'all'
                                                    ? `அனைத்தும் (${extraction?.sentencePairs.length || 0})`
                                                    : f === 'wrong'
                                                    ? `தவறானவை (${extraction?.wrongSentenceCount || 0})`
                                                    : `சரியானவை (${extraction?.correctSentenceCount || 0})`}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleSaveSentencesToCorpus}
                                        disabled={isSavingDataset || selectedSentenceIds.size === 0}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                    >
                                        <Database size={12} /> Corpus DB-இல் சேர் ({selectedSentenceIds.size})
                                    </button>
                                </div>
                            </div>
                            <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
                                {!extraction ? (
                                    <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-400 text-xs">
                                        <FileText size={36} className="mb-2 text-slate-200" />
                                        உரையை உள்ளிட்டு Analyze Words அழுத்தவும்.
                                    </div>
                                ) : (
                                    extraction.sentencePairs
                                        .filter((s) =>
                                            sentenceFilter === 'all'
                                                ? true
                                                : sentenceFilter === 'wrong'
                                                ? s.isError
                                                : !s.isError
                                        )
                                        .map((s) => (
                                            <div
                                                key={s.id}
                                                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                                                    s.isError
                                                        ? 'bg-rose-50/40 border-rose-200'
                                                        : 'bg-emerald-50/30 border-emerald-200'
                                                }`}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="flex items-start gap-2">
                                                        <input
                                                            type="checkbox"
                                                            checked={selectedSentenceIds.has(s.id)}
                                                            onChange={() => {
                                                                const next = new Set(selectedSentenceIds);
                                                                if (next.has(s.id)) next.delete(s.id);
                                                                else next.add(s.id);
                                                                setSelectedSentenceIds(next);
                                                            }}
                                                            className="mt-0.5 rounded text-amber-600"
                                                        />
                                                        <div className="space-y-1">
                                                            {s.isError ? (
                                                                <>
                                                                    <p className="text-rose-700 line-through font-medium">{s.wrongSentence}</p>
                                                                    <p className="text-emerald-800 font-bold">→ {s.correctSentence}</p>
                                                                </>
                                                            ) : (
                                                                <p className="text-emerald-900 font-semibold">{s.correctSentence}</p>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <span
                                                        className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            s.isError
                                                                ? 'bg-rose-100 text-rose-800'
                                                                : 'bg-emerald-100 text-emerald-800'
                                                        }`}
                                                    >
                                                        {s.isError ? 'தவறு → சரி' : 'சரியான வாக்கியம்'}
                                                    </span>
                                                </div>
                                                {s.explanations.length > 0 && (
                                                    <p className="text-[11px] text-slate-600 pl-5">
                                                        {s.explanations[0]}
                                                    </p>
                                                )}
                                            </div>
                                        ))
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'report' && (
                        <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
                            {!extraction || !stats ? (
                                <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-400 text-xs">
                                    <Sparkles size={36} className="mb-2 text-slate-200" />
                                    முழு அறிக்கையைப் பார்க்க Analyze Words அழுத்தவும்.
                                </div>
                            ) : (
                                <>
                                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                                        <h4 className="font-black text-slate-800 uppercase tracking-wider text-[11px]">
                                            டேட்டாசெட் பகுப்பாய்வு அறிக்கை
                                        </h4>
                                        <div className="flex justify-between">
                                            <span className="text-slate-600">மொத்த சொற்கள் / புதிய சொற்கள்:</span>
                                            <span className="font-bold text-indigo-700">{stats.totalExtracted} / {stats.unknown}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-600">நிலைமொழி + வருமொழி இணைகள்:</span>
                                            <span className="font-bold text-slate-800">{extraction.sandhiCandidates.length}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-600">புதிய ஒற்றெழுத்து / நன்னூல் விதிகள்:</span>
                                            <span className="font-bold text-emerald-700">{extraction.newSandhiCount}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-600">உள்ள விதிகள் (தவிர்க்கப்பட்டவை):</span>
                                            <span className="font-bold text-amber-700">{extraction.existingSandhiSkippedCount}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-600">தவறான → சரியான வாக்கியங்கள்:</span>
                                            <span className="font-bold text-rose-700">{extraction.wrongSentenceCount}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-600">பிழையற்ற சரியான வாக்கியங்கள்:</span>
                                            <span className="font-bold text-emerald-700">{extraction.correctSentenceCount}</span>
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <button
                                            type="button"
                                            onClick={handleSaveAllToDatabase}
                                            disabled={isSavingDataset}
                                            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                                        >
                                            <Database size={14} /> அனைத்தையும் (சொற்கள் + விதிகள் + வாக்கியங்கள்) DB-இல் சேர்
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleDownloadJsonl}
                                            className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                                        >
                                            <Download size={14} /> JSONL டேட்டாசெட் பதிவிறக்கு
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default BulkDatasetAnalyzer;
