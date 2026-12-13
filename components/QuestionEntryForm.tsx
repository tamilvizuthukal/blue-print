import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Save, RefreshCw, CheckCircle2, Info, X, ChevronLeft, ChevronRight, Check, Sparkles, Trash2 } from 'lucide-react';
import Swal from 'sweetalert2';
import { Blueprint, BlueprintItem, ItemFormat, QuestionPaperType, SystemSettings, Discourse, Curriculum } from '../types';
import { getSettings, getDiscourses, getCurriculum, getDB, initDB, filterCurriculumByTerm } from '../services/db';
import QuestionRow from './QuestionRow';
import { QuestionPreviewModal } from './QuestionPreviewModal';
import { computeQuestionNumbersMap } from './BlueprintMatrix';
import { sortBlueprintItems } from '../utils/reportCalculations';
import { getDiscoursesForBlueprintItem } from '../utils/discourseFilters';
import { evaluateShortResponseQuota } from '../utils/weightageValidation';
import { applyLocalAutoDetection, executeQpAutoFill, stripHtmlPlain } from '../utils/qpAutoFill';
import { isItemComplete, findUnmappedMatchItem } from '../utils/questionValidation';


export const QuestionEntryForm = ({ 
    blueprint, 
    onUpdateItem, 
    paperType, 
    onSave, 
    isSaving, 
    isAdmin, 
    onConfirmQuestions,
    onConfirmAnswerKey,
    activeEntryCategory = 'question',
    onChangeEntryCategory,
    collapseQuestionTabs = true
}: {
    blueprint: Blueprint,
    onUpdateItem: (id: string, field: keyof BlueprintItem | Partial<BlueprintItem>, val?: any) => void,
    paperType?: QuestionPaperType,
    onSave?: () => void,
    isSaving?: boolean,
    isAdmin?: boolean,
    onConfirmQuestions?: () => void,
    onConfirmAnswerKey?: () => void,
    activeEntryCategory?: 'question' | 'answer',
    onChangeEntryCategory?: (cat: 'question' | 'answer') => void,
    collapseQuestionTabs?: boolean
}) => {
    const [settings, setSettings] = useState<SystemSettings | null>(null);
    const [discourses, setDiscourses] = useState<Discourse[]>([]);
    const [curriculum, setCurriculum] = useState<Curriculum | null>(null);
    const [hasChanges, setHasChanges] = useState(false);
    const [localSaving, setLocalSaving] = useState(false);
    const [showQuestionInfo, setShowQuestionInfo] = useState(false);
    const [showPreviewModal, setShowPreviewModal] = useState(false);
    const [autoFillEnabledByKey, setAutoFillEnabledByKey] = useState<Record<string, boolean>>({});
    const [autoFillBusyKey, setAutoFillBusyKey] = useState<string | null>(null);
    const autoFillTimerRef = useRef<number | null>(null);

    const getAutoKey = (itemId: string, optionB = false) => `${itemId}:${optionB ? 'b' : 'a'}`;
    const isAutoEnabled = (itemId: string, optionB = false) => !!autoFillEnabledByKey[getAutoKey(itemId, optionB)];

    useEffect(() => {
        return () => {
            if (autoFillTimerRef.current) window.clearTimeout(autoFillTimerRef.current);
        };
    }, []);

    const runAutoFillForItem = async (
        item: BlueprintItem,
        optionB = false,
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
            updateItem: (id, patch) => {
                setHasChanges(true);
                onUpdateItem(id, patch);
            },
            setBusy: busy => setAutoFillBusyKey(busy ? key : null)
        });
    };

    const runAutoAnswerForItem = async (item: BlueprintItem, optionB = false) => {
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
            updateItem: (id, patch) => {
                setHasChanges(true);
                onUpdateItem(id, patch);
            },
            setBusy: busy => setAutoFillBusyKey(busy ? key : null)
        });
    };

    const scheduleAutoFill = (item: BlueprintItem, optionB: boolean, questionText: string) => {
        if (autoFillTimerRef.current) window.clearTimeout(autoFillTimerRef.current);
        const plain = stripHtmlPlain(questionText);
        if (plain.length < 8) return;
        autoFillTimerRef.current = window.setTimeout(() => {
            void runAutoFillForItem(item, optionB, { questionText });
        }, 1200);
    };

    const toggleAutoMode = (item: BlueprintItem, optionB = false) => {
        const key = getAutoKey(item.id, optionB);
        const next = !autoFillEnabledByKey[key];
        setAutoFillEnabledByKey(prev => ({ ...prev, [key]: next }));
        if (next) {
            const text = optionB
                ? (item.questionPromptB || stripHtmlPlain(item.questionTextB))
                : (item.questionPrompt || stripHtmlPlain(item.questionText));
            if (text.trim()) {
                void runAutoFillForItem(item, optionB, { questionText: text });
            }
        } else if (autoFillTimerRef.current) {
            window.clearTimeout(autoFillTimerRef.current);
            autoFillTimerRef.current = null;
        }
    };

    // ─── Answer Key Validation Helpers ─────────────────────────────────────
    const isAnswerOptionFilled = (item: BlueprintItem, isB: boolean) => {
        const prefix = isB ? 'B' : '';
        const marks = Number(isB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 0;
        const isThreeToSix = marks >= 3 && marks <= 6;
        const answerInputEnabled = !isThreeToSix || !!(isB ? item.enableInputAnswerB : item.enableInputAnswer);
        if (!answerInputEnabled) {
            return true;
        }
        const text = item[`answerText${prefix}` as keyof BlueprintItem] as string;
        const discId = item[`discourseId${prefix}` as keyof BlueprintItem] as string;
        const struct = item[`structuredAnswers${prefix}` as keyof BlueprintItem] as any[];
        const blocks = item[`answerBlocks${prefix}` as keyof BlueprintItem] as any[];
        const hasText = !!text && (/<img\b/i.test(text) || text.replace(/<[^>]*>/g, '').replace(/&amp;nbsp;|&nbsp;|\u00a0/gi, ' ').trim() !== '');
        const hasStructuredAnswers = !!struct?.some(v => !!v?.answer?.trim());
        const hasAnswerBlocks = !!blocks?.some(block =>
            !!block?.imageUrl ||
            !!block?.tableRows?.some((row: unknown[]) => row.some(cell => String(cell ?? '').trim())) ||
            !!block?.content?.replace(/<[^>]*>/g, '').replace(/&amp;nbsp;|&nbsp;|\u00a0/gi, ' ').trim()
        );

        if (isThreeToSix) {
            return hasText || hasStructuredAnswers || hasAnswerBlocks;
        }
        return hasText || !!discId?.trim() || hasStructuredAnswers || hasAnswerBlocks;
    };

    const answerValidationErrors = useMemo(() => {
        const errors: string[] = [];
        let missingCount = 0;
        blueprint.items.forEach(item => {
            if (!isItemComplete(item, discourses, blueprint.subject)) missingCount++;
        });
        if (missingCount > 0) {
            errors.push(`${missingCount} வினாக்களுக்கான விடைகள் இன்னும் முழுமையாக பூர்த்தி செய்யப்படவில்லை.`);
        }
        return errors;
    }, [blueprint.items, discourses, blueprint.subject]);

    const isAnswerConfirmable = answerValidationErrors.length === 0;

    // ─── Real-time Time Validation ──────────────────────────────────────────
    const totalTime = useMemo(() => {
        return blueprint.items.reduce((sum, item) => sum + (item.time || 0), 0);
    }, [blueprint.items]);

    const isTimeInvalid = totalTime !== 90;

    const isTextEmpty = (html?: string) => {
        if (!html) return true;
        if (html.includes('<img')) return false;
        const clean = html.replace(/<[^>]*>/g, '').replace(/&amp;nbsp;|&nbsp;|\u00a0/gi, ' ').trim();
        return clean === '';
    };

    const questionValidationErrors = useMemo(() => {
        const errors: string[] = [];
        // 1. Total time must be exactly 90
        if (totalTime !== 90) {
            errors.push(`மொத்த நேரம் 90 நிமிடங்களாக இருக்க வேண்டும் (தற்போதைய நேரம்: ${totalTime} நிமிடங்கள்).`);
        }
        
        // 2. Every question must be filled
        let missingCount = 0;
        blueprint.items.forEach((item, idx) => {
            if (isTextEmpty(item.questionText)) {
                missingCount++;
            }
            if (item.hasInternalChoice && isTextEmpty(item.questionTextB)) {
                missingCount++;
            }
        });
        
        if (missingCount > 0) {
            errors.push(`${missingCount} வினாக்களுக்கான உரை உள்ளீடுகள் விடுபட்டுள்ளன.`);
        }
        
        return errors;
    }, [blueprint.items, totalTime]);

    const isQuestionConfirmable = questionValidationErrors.length === 0;

    const handleLocalUpdate = (id: string, field: keyof BlueprintItem | Partial<BlueprintItem>, val?: any) => {
        setHasChanges(true);
        if (typeof field === 'object' && field !== null) {
            const patch: Partial<BlueprintItem> = { ...field };
            const currentItem = blueprint.items.find(it => it.id === id);
            if (currentItem) {
                if (isAutoEnabled(id, false)) {
                    if (patch.questionContent?.type === 'profile_table' && currentItem.questionContent?.type !== 'profile_table') {
                        patch.itemFormat = ItemFormat.CRS2;
                        patch.enableInputAnswer = true;
                        patch.enableWriteContent = true;
                    } else if (patch.questionContent?.type === 'word_sun' && currentItem.questionContent?.type !== 'word_sun') {
                        patch.mobileAnswerMode = 'list';
                        patch.enableInputAnswer = true;
                        patch.enableWriteContent = true;
                    }
                    const nextQText = patch.questionPrompt ?? patch.questionText;
                    if (nextQText !== undefined) {
                        const local = applyLocalAutoDetection({ ...currentItem, ...patch }, String(nextQText), false);
                        if (local) Object.assign(patch, local);
                        scheduleAutoFill({ ...currentItem, ...patch }, false, String(nextQText));
                    }
                }
            }
            onUpdateItem(id, patch);
            return;
        }
        onUpdateItem(id, field, val);
    };
    const handleSave = async () => {
        if (!onSave) return;
        const unmappedMatchItem = findUnmappedMatchItem(sortedItems);
        if (unmappedMatchItem) {
            await Swal.fire({
                title: 'சேமிக்க முடியவில்லை — பொருத்தம் தேவை',
                text: `${unmappedMatchItem.qNo ? `வினா ${unmappedMatchItem.qNo}: ` : ''}பொருத்துக வினாவில் "பொருத்தம் தேர்வு செய்க" என்பதைத் தேர்வு செய்யவும்.`,
                icon: 'error',
                confirmButtonColor: '#2563eb',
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
                    confirmButtonColor: '#2563eb',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        }
        setLocalSaving(true);
        try {
            await onSave();
            setHasChanges(false);
        } finally {
            setTimeout(() => setLocalSaving(false), 1000);
        }
    };

    const isCurrentlySaving = isSaving || localSaving;
    const isReadyToSave = Boolean(onSave) || hasChanges || isCurrentlySaving;

    useEffect(() => {
        const load = async () => {
            const [settingsData, discourseData, curriculumData] = await Promise.all([
                getSettings(),
                getDiscourses(),
                getCurriculum(blueprint.classLevel, blueprint.subject)
            ]);
            const db = getDB() || await initDB();
            setSettings(settingsData);
            setDiscourses(discourseData || []);
            setCurriculum(filterCurriculumByTerm(db, curriculumData, blueprint.examTerm));
        };
        load();
    }, [blueprint.classLevel, blueprint.subject, blueprint.examTerm]);

    const sortedItems = useMemo(() =>
        sortBlueprintItems(blueprint.items, curriculum, paperType),
        [blueprint.items, curriculum, paperType]
    );

    const sections = useMemo(() =>
        [...(paperType?.sections || [])].sort((a, b) => a.marks - b.marks),
        [paperType]
    );

    const questionNumbersMap = useMemo(() =>
        computeQuestionNumbersMap(blueprint.items, sections, curriculum, paperType),
        [blueprint.items, sections, curriculum, paperType]
    );

    // Group questions by marksPerQuestion
    const groupedByMarks = useMemo(() => {
        const groups: Record<number, typeof sortedItems> = {};
        sortedItems.forEach(item => {
            const m = item.marksPerQuestion;
            if (!groups[m]) groups[m] = [];
            groups[m].push(item);
        });
        return groups;
    }, [sortedItems]);

    // Sorted array of unique marks
    const availableMarks = useMemo(() => {
        return Object.keys(groupedByMarks)
            .map(Number)
            .sort((a, b) => a - b);
    }, [groupedByMarks]);

    const [activeMark, setActiveMark] = useState<number | null>(null);
    const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);

    // Auto-select first available mark tab and question
    useEffect(() => {
        if (availableMarks.length > 0) {
            const currentMark = activeMark === null || !availableMarks.includes(activeMark) 
                ? availableMarks[0] 
                : activeMark;
            
            if (activeMark !== currentMark) {
                setActiveMark(currentMark);
                // Reset active question for the new mark
                const items = groupedByMarks[currentMark] || [];
                if (items.length > 0) {
                    setActiveQuestionId(items[0].id);
                } else {
                    setActiveQuestionId(null);
                }
            } else {
                // Same mark, ensure the active question is valid
                const items = groupedByMarks[currentMark] || [];
                if (items.length > 0) {
                    if (!activeQuestionId || !items.some(it => it.id === activeQuestionId)) {
                        setActiveQuestionId(items[0].id);
                    }
                } else {
                    setActiveQuestionId(null);
                }
            }
        } else {
            setActiveMark(null);
            setActiveQuestionId(null);
        }
    }, [availableMarks, activeMark, groupedByMarks]);

    const activeItem = useMemo(() => {
        if (!activeQuestionId) return null;
        return sortedItems.find(it => it.id === activeQuestionId) || null;
    }, [activeQuestionId, sortedItems]);

    const activeSection = useMemo(() => {
        if (!activeItem) return null;
        return paperType?.sections.find(section => section.id === activeItem.sectionId) || null;
    }, [activeItem, paperType]);

    const renderQuestionRow = (item: BlueprintItem) => {
        const itemDiscourses = getDiscoursesForBlueprintItem(discourses, blueprint.subject, item.marksPerQuestion);
        const originalIndex = sortedItems.findIndex(sortedItem => sortedItem.id === item.id);
        const section = paperType?.sections.find(s => s.id === item.sectionId);
        return (
            <QuestionRow
                key={item.id}
                item={item}
                index={originalIndex !== -1 ? originalIndex : 0}
                qNumber={questionNumbersMap.get(item.id)}
                onUpdateItem={handleLocalUpdate}
                availableDiscourses={itemDiscourses}
                systemSettings={settings}
                curriculum={curriculum}
                subject={blueprint.subject}
                section={section}
                sectionItems={sortedItems.filter(sortedItem => sortedItem.sectionId === item.sectionId || Number(sortedItem.marksPerQuestion) === Number(item.marksPerQuestion))}
                allItems={blueprint.items}
                totalBlueprintMarks={blueprint.totalMarks}
                isAdmin={isAdmin}
                activeEntryCategory={activeEntryCategory}
                onChangeEntryCategory={onChangeEntryCategory}
                desktopCombinedFlow
                onPreviewQuestion={() => setShowPreviewModal(true)}
                onAutoAnswer={!blueprint.isLocked ? (optionB: boolean) => void runAutoAnswerForItem(item, optionB) : undefined}
                autoAnswerBusySide={
                    autoFillBusyKey === `ans:${getAutoKey(item.id, false)}`
                        ? 'a'
                        : autoFillBusyKey === `ans:${getAutoKey(item.id, true)}`
                            ? 'b'
                            : null
                }
            />
        );
    };

    if (!settings) {
        return (
            <div className="bg-white p-6 rounded shadow mt-6">
                <p className="text-sm text-gray-500">Loading question editor...</p>
            </div>
        );
    }

    const showDesktopAnswerWorkspace = collapseQuestionTabs;

    return (
        <div className="bg-white p-3 lg:p-3 rounded-xl shadow-sm mt-2 relative">
            {onSave && (
                <button
                    type="button"
                    onClick={handleSave}
                    disabled={isCurrentlySaving}
                    className={`fixed bottom-6 right-6 w-auto h-11 px-4 rounded-xl gap-2 transition-all shadow-2xl flex items-center justify-center group no-print z-[100] cursor-pointer
                        ${isCurrentlySaving 
                            ? 'bg-blue-600 text-white cursor-wait' 
                            : hasChanges
                                ? 'bg-green-600 text-white hover:bg-green-700 hover:scale-105 shadow-green-200 active:scale-95'
                                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 shadow-slate-200/70'
                        }`}
                    title={isCurrentlySaving ? "Saving..." : hasChanges ? "Save All Changes" : "Save Questions & Answers"}
                >
                    {isCurrentlySaving ? (
                        <RefreshCw size={20} className="animate-spin" />
                    ) : (
                        <div className="relative">
                            <Save size={20} className={hasChanges ? "group-hover:rotate-12 transition-transform" : ""} />
                            {hasChanges && (
                                <span className="absolute -top-1 -right-1 flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                                </span>
                            )}
                        </div>
                    )}
                    <span className="inline text-xs sm:text-sm font-bold">
                        {isCurrentlySaving ? 'சேமிக்கிறது…' : showDesktopAnswerWorkspace ? 'விடைகளைச் சேமி' : 'வினா விடையைச் சேமி'}
                    </span>
                </button>
            )}

            {/* Compact Confirmation Action Bar */}
            {(() => {
                const isUnifiedConfirmed = !!(blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed);
                const unifiedValidationErrors = [...questionValidationErrors, ...answerValidationErrors];
                const isUnifiedConfirmable = unifiedValidationErrors.length === 0;
                const handleConfirm = onConfirmQuestions || onConfirmAnswerKey;
                const completedCount = blueprint.items.filter(item => isItemComplete(item, discourses, blueprint.subject)).length;

                if (!isUnifiedConfirmed && !isUnifiedConfirmable) {
                    return null;
                }

                return (
                    <div className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 no-print">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                            <CheckCircle2 className={isUnifiedConfirmed ? 'text-emerald-600 shrink-0' : 'text-blue-600 shrink-0'} size={16} />
                            <span>
                                {isUnifiedConfirmed
                                    ? 'Question Paper & Answer Key Confirmed'
                                    : `${completedCount}/${blueprint.items.length} வினாக்கள் முடிந்தது — உறுதி செய்யத் தயார்`}
                            </span>
                        </div>
                        {!isUnifiedConfirmed && isUnifiedConfirmable && handleConfirm && (
                            <button
                                onClick={async () => {
                                    const srQuota = evaluateShortResponseQuota(blueprint.items, blueprint.totalMarks);
                                    if (srQuota.isUnder || srQuota.isOver) {
                                        const diff = Math.abs(srQuota.actualMarks - srQuota.targetMarks);
                                        await Swal.fire({
                                            title: 'SR1 / SR2 (10%) வரம்பு',
                                            text: `SR1 மற்றும் SR2 வினாக்களின் மொத்த மதிப்பெண் 10% (${srQuota.targetMarks} மதிப்பெண்) இருக்க வேண்டும். தற்போது ${srQuota.actualMarks} மதிப்பெண் உள்ளது (${srQuota.isOver ? `${diff} மதிப்பெண் அதிகம்` : `${diff} மதிப்பெண் குறைவு`}).`,
                                            icon: 'warning',
                                            confirmButtonColor: '#2563eb',
                                            confirmButtonText: 'சரி'
                                        });
                                        return;
                                    }
                                    const res = await Swal.fire({
                                        title: 'Are you sure?',
                                        text: 'Once confirmed, both the Question Paper and Answer Key will be marked as confirmed. Do you want to proceed?',
                                        icon: 'warning',
                                        showCancelButton: true,
                                        confirmButtonColor: '#2563eb',
                                        cancelButtonColor: '#64748b',
                                        confirmButtonText: 'Yes, Confirm',
                                        cancelButtonText: 'Cancel'
                                    });
                                    if (res.isConfirmed) {
                                        handleConfirm();
                                    }
                                }}
                                className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3.5 py-2 rounded-lg transition-all flex items-center gap-1.5 shrink-0 cursor-pointer border-0"
                            >
                                <CheckCircle2 size={14} /> Confirm Q &amp; A
                            </button>
                        )}
                    </div>
                );
            })()}

            {/* Mark Grouping Tabs (hidden when unified native workspace is active) */}
            {availableMarks.length > 1 && !showDesktopAnswerWorkspace && (
                <div className="flex flex-wrap gap-1.5 mb-2.5 border-b pb-2 no-print">
                    {availableMarks.map(mark => {
                        const count = groupedByMarks[mark]?.length || 0;
                        const isActive = activeMark === mark;
                        
                        const formatMarkText = (m: number) => {
                            const s = m.toString();
                            if (s.endsWith('.5')) {
                                const whole = s.split('.')[0];
                                return whole === '0' ? '½' : `${whole}½`;
                            }
                            return s;
                        };

                        const markStr = formatMarkText(mark);

                        return (
                            <button
                                key={mark}
                                onClick={() => setActiveMark(mark)}
                                className={`px-4 py-2.5 text-sm font-bold rounded-xl transition-all duration-200 border flex items-center gap-2 cursor-pointer
                                    ${isActive 
                                        ? 'bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-100 scale-102' 
                                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50 hover:border-gray-300'
                                    }`}
                            >
                                <span className="english-font text-sm font-bold">
                                    {markStr} Mark
                                </span>
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${isActive ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-600'}`}>
                                    {count}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Question Number Tabs (hidden when unified native workspace is active) */}
            {collapseQuestionTabs && !showDesktopAnswerWorkspace && activeMark !== null && (groupedByMarks[activeMark]?.length || 0) > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 mb-2.5 bg-slate-50/80 p-2 rounded-xl border border-slate-100 no-print">
                    <div className="flex flex-wrap gap-1.5">
                        {(groupedByMarks[activeMark] || []).map((item) => {
                            const qNum = questionNumbersMap.get(item.id) || `Q`;
                            const isActive = item.id === activeQuestionId;
                            const isSaved = !isTextEmpty(item.questionText);
                            return (
                                <button
                                    key={item.id}
                                    onClick={(e) => {
                                        setActiveQuestionId(item.id);
                                        e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                                    }}
                                    className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all duration-150 cursor-pointer border
                                        ${isActive
                                            ? 'bg-blue-600 border-blue-700 text-white shadow-md scale-105 ring-2 ring-blue-200'
                                            : isSaved
                                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                        }`}
                                >
                                    Q {qNum}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Native app workspace: unified question navigation & editor across mobile, tablet, and desktop. */}
            {showDesktopAnswerWorkspace && activeItem ? (
                <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)] gap-3 items-start">
                    <aside className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden md:sticky md:top-3 max-h-[240px] md:max-h-[calc(100vh-1.5rem)]">
                        <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">வினாக்கள்</span>
                            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                                <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                                {blueprint.items.filter(item => isItemComplete(item, discourses, blueprint.subject)).length}/{blueprint.items.length}
                            </span>
                        </div>
                        <nav className="flex-1 overflow-y-auto p-1.5 space-y-1.5" aria-label="விடை வினாக்கள்">
                            {availableMarks.map(mark => {
                                const questions = groupedByMarks[mark] || [];
                                const markText = mark % 1 === 0.5 ? `${Math.floor(mark)}½` : String(mark);
                                return (
                                    <section key={mark}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setActiveMark(mark);
                                                if (!questions.some(question => question.id === activeQuestionId)) setActiveQuestionId(questions[0]?.id || null);
                                            }}
                                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition-colors ${activeMark === mark ? 'text-blue-800 bg-blue-50' : 'text-slate-600 hover:bg-slate-50'}`}
                                        >
                                            <span className="text-xs font-bold">{markText} மதிப்பெண்</span>
                                            <span className="text-[10px] font-semibold text-slate-500">{questions.length} வினா</span>
                                        </button>
                                        <div className="mt-1 space-y-1 pl-1">
                                            {questions.map(item => {
                                                const isActive = item.id === activeQuestionId;
                                                const isComplete = isItemComplete(item, discourses, blueprint.subject);
                                                const isSaved = !isTextEmpty(item.questionText);
                                                const qNum = questionNumbersMap.get(item.id) || 'Q';
                                                const markVal = Number(item.marksPerQuestion);
                                                const markBg = markVal === 1
                                                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                                                    : markVal === 2
                                                        ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
                                                        : markVal === 3
                                                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                                                            : markVal === 5
                                                                ? 'bg-purple-50 border-purple-200 text-purple-900'
                                                                : markVal === 6
                                                                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                                                                    : 'bg-slate-100 border-slate-200 text-slate-800';
                                                return (
                                                    <button
                                                        type="button"
                                                        key={item.id}
                                                        onClick={() => { setActiveMark(mark); setActiveQuestionId(item.id); }}
                                                        aria-current={isActive ? 'page' : undefined}
                                                        className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left border transition-all ${isActive ? 'border-blue-600 bg-blue-600 text-white shadow-sm' : (isComplete || isSaved) ? markBg : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                                                    >
                                                        <span className={`flex h-7 min-w-7 items-center justify-center rounded-lg text-[11px] font-bold ${isActive ? 'bg-white/15 text-white' : 'bg-white/80 text-slate-700 border border-slate-200/70'}`}>{qNum}</span>
                                                        <span className="min-w-0 flex-1">
                                                            <span className="flex items-center gap-1.5 text-xs font-bold">
                                                                <span>வினா {qNum}</span>
                                                                {item.hasInternalChoice && (
                                                                    <span className={`px-1 py-0.5 rounded text-[9px] font-black ${isActive ? 'bg-white text-blue-700' : 'bg-emerald-900 text-white'}`}>OR</span>
                                                                )}
                                                            </span>
                                                            <span className={`block mt-0.5 text-[10px] ${isActive ? 'text-blue-100' : 'text-slate-500'}`}>{item.hasInternalChoice ? 'அ / ஆ தேர்வு' : `${item.questionCount} பகுதி`}</span>
                                                        </span>
                                                        {(isComplete || isSaved) ? (
                                                            <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${isComplete ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`} title={isComplete ? 'விடை முடிந்தது' : 'விடை முழுமையடையவில்லை'}>
                                                                <Check size={10} strokeWidth={3} />
                                                            </span>
                                                        ) : (
                                                            <span className={`h-2 w-2 shrink-0 rounded-full ${isActive ? 'bg-white/60' : 'bg-slate-300'}`} title="தொடங்கவில்லை" />
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </section>
                                );
                            })}
                        </nav>
                    </aside>
                    <main className="min-w-0 space-y-2">
                        <div className="flex items-center justify-between gap-2 px-0.5 whitespace-nowrap">
                            <div className="flex items-center gap-2 min-w-0">
                                {!blueprint.isLocked && (
                                    <button
                                        type="button"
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
                                            handleLocalUpdate(activeItem.id, resetPatch);
                                            if (onSave) {
                                                setTimeout(() => { void handleSave(); }, 50);
                                            }
                                            await Swal.fire({ toast: true, position: 'top', title: 'வினா ரீசெட் செய்யப்பட்டது', icon: 'success', timer: 1600, showConfirmButton: false });
                                        }}
                                        className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 shadow-sm transition-colors cursor-pointer shrink-0"
                                        title="தற்போதைய வினாவை முழுமையாக ரீசெட் செய்"
                                        aria-label="வினா ரீசெட்"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                )}
                                <h3 className="text-base font-bold text-slate-900 whitespace-nowrap">வினா {questionNumbersMap.get(activeItem.id) || 'Q'}</h3>
                                <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 whitespace-nowrap">{activeItem.marksPerQuestion} Mark</span>
                            </div>
                            <div className="flex items-center gap-1.5 flex-nowrap shrink-0 whitespace-nowrap">
                                {!blueprint.isLocked && (
                                    <>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={isAutoEnabled(activeItem.id, false)}
                                            data-testid="qp-auto-toggle"
                                            onClick={() => toggleAutoMode(activeItem, false)}
                                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap ${
                                                isAutoEnabled(activeItem.id, false)
                                                    ? 'border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700'
                                                    : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
                                            }`}
                                            title="ஆட்டோ (Auto) முறையை இயக்க / நிறுத்த"
                                        >
                                            <Sparkles size={13} />
                                            <span>AI: {isAutoEnabled(activeItem.id, false) ? 'ON' : 'OFF'}</span>
                                        </button>
                                        {isAutoEnabled(activeItem.id, false) && (
                                            <button
                                                type="button"
                                                data-testid="qp-auto-run"
                                                disabled={autoFillBusyKey === getAutoKey(activeItem.id, false)}
                                                onClick={() => void runAutoFillForItem(activeItem, false)}
                                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                                            >
                                                {autoFillBusyKey === getAutoKey(activeItem.id, false) ? <RefreshCw size={13} className="animate-spin" /> : <Sparkles size={13} />}
                                                <span>AI நிரப்பு</span>
                                            </button>
                                        )}
                                    </>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setShowQuestionInfo(true)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-sm transition-colors whitespace-nowrap"
                                    title="வினா விவரங்கள் (தகவல்)"
                                >
                                    <Info size={14} className="text-indigo-600" />
                                    <span>தகவல்</span>
                                </button>
                            </div>
                        </div>
                        {autoFillBusyKey === getAutoKey(activeItem.id, false) && (
                            <div
                                data-testid="qp-auto-loading"
                                className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 animate-pulse"
                            >
                                <RefreshCw size={13} className="animate-spin" />
                                <span>AI வினா-விடை தயாராகிறது...</span>
                            </div>
                        )}
                        <div className="animate-fade-in">{renderQuestionRow(activeItem)}</div>
                        {(() => {
                            const currentIndex = sortedItems.findIndex(it => it.id === activeItem.id);
                            const prevItem = currentIndex > 0 ? sortedItems[currentIndex - 1] : null;
                            const nextItem = currentIndex >= 0 && currentIndex < sortedItems.length - 1 ? sortedItems[currentIndex + 1] : null;
                            if (!prevItem && !nextItem) return null;
                            return (
                                <div className="flex items-center justify-between gap-3 pt-2 no-print">
                                    <button
                                        type="button"
                                        disabled={!prevItem}
                                        onClick={() => {
                                            if (!prevItem) return;
                                            setActiveMark(prevItem.marksPerQuestion);
                                            setActiveQuestionId(prevItem.id);
                                            window.setTimeout(() => {
                                                const mainEl = document.querySelector('.animate-fade-in') as HTMLElement | null;
                                                mainEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                                const target = mainEl?.querySelector('[contenteditable="true"], textarea, input:not([type="checkbox"]):not([type="radio"])') as HTMLElement | null;
                                                target?.focus();
                                            }, 60);
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                    >
                                        <ChevronLeft size={15} />
                                        <span>முந்தைய வினா {prevItem ? (questionNumbersMap.get(prevItem.id) || '') : ''}</span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!nextItem}
                                        onClick={() => {
                                            if (!nextItem) return;
                                            setActiveMark(nextItem.marksPerQuestion);
                                            setActiveQuestionId(nextItem.id);
                                            window.setTimeout(() => {
                                                const mainEl = document.querySelector('.animate-fade-in') as HTMLElement | null;
                                                mainEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                                const target = mainEl?.querySelector('[contenteditable="true"], textarea, input:not([type="checkbox"]):not([type="radio"])') as HTMLElement | null;
                                                target?.focus();
                                            }, 60);
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer border-0"
                                    >
                                        <span>அடுத்த வினா {nextItem ? (questionNumbersMap.get(nextItem.id) || '') : ''}</span>
                                        <ChevronRight size={15} />
                                    </button>
                                </div>
                            );
                        })()}
                    </main>
                </div>
            ) : collapseQuestionTabs && activeItem ? (
                <div className="animate-fade-in">
                    {!blueprint.isLocked && (
                        <div className="mb-2 flex items-center justify-end gap-1.5 no-print">
                            <button
                                type="button"
                                role="switch"
                                aria-checked={isAutoEnabled(activeItem.id, false)}
                                data-testid="qp-auto-toggle"
                                onClick={() => toggleAutoMode(activeItem, false)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold shadow-sm transition-colors cursor-pointer ${
                                    isAutoEnabled(activeItem.id, false)
                                        ? 'border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700'
                                        : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                            >
                                <Sparkles size={13} />
                                <span>AI: {isAutoEnabled(activeItem.id, false) ? 'ON' : 'OFF'}</span>
                            </button>
                            {isAutoEnabled(activeItem.id, false) && (
                                <button
                                    type="button"
                                    data-testid="qp-auto-run"
                                    disabled={autoFillBusyKey === getAutoKey(activeItem.id, false)}
                                    onClick={() => void runAutoFillForItem(activeItem, false)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 shadow-sm transition-colors cursor-pointer"
                                >
                                    {autoFillBusyKey === getAutoKey(activeItem.id, false) ? <RefreshCw size={13} className="animate-spin" /> : <Sparkles size={13} />}
                                    <span>AI நிரப்பு</span>
                                </button>
                            )}
                        </div>
                    )}
                    {autoFillBusyKey === getAutoKey(activeItem.id, false) && (
                        <div
                            data-testid="qp-auto-loading"
                            className="mb-2 flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 animate-pulse"
                        >
                            <RefreshCw size={13} className="animate-spin" />
                            <span>AI வினா-விடை தயாராகிறது...</span>
                        </div>
                    )}
                    {renderQuestionRow(activeItem)}
                </div>
            ) : !collapseQuestionTabs && activeMark !== null && (groupedByMarks[activeMark]?.length || 0) > 0 ? (
                <div className="space-y-5">
                    {(groupedByMarks[activeMark] || []).map(item => renderQuestionRow(item))}
                </div>
            ) : (
                <div className="text-center py-8 text-gray-500 italic">
                    No questions found.
                </div>
            )}

            {showQuestionInfo && activeItem && (() => {
                const unit = curriculum?.units.find(u => u.id === activeItem.unitId);
                const subUnit = unit?.subUnits.find(s => s.id === activeItem.subUnitId);
                const sectionObj = paperType?.sections.find(s => s.id === activeItem.sectionId);
                const discourseObj = discourses.find(d => d.id === activeItem.discourseId);
                const isComplete = isItemComplete(activeItem, discourses, blueprint.subject);
                const infoRows: [string, string][] = [
                    ['தேர்வு', blueprint.questionPaperTypeName || '—'],
                    ['பாடம்', blueprint.subject || '—'],
                    ['வகுப்பு', String(blueprint.classLevel || '—')],
                    ['Term', blueprint.examTerm || '—'],
                    ['Unit', unit?.name || '—'],
                    ['பாடப்பகுதி', subUnit?.name || '—'],
                    ['Knowledge Level', activeItem.knowledgeLevel || '—'],
                    ['Cognitive Process', activeItem.cognitiveProcess || '—'],
                    ['வினா Type', activeItem.itemFormat || '—'],
                    ['Question count', String(activeItem.questionCount || 1)],
                    ['மொத்த மதிப்பெண்', String(activeItem.totalMarks ?? activeItem.marksPerQuestion)],
                    ['Section', sectionObj?.instruction || sectionObj?.id || '—'],
                    ['Learning outcome', subUnit?.learningOutcomes || unit?.learningOutcomes || '—'],
                    ['Discourse', discourseObj?.name || 'தேர்வு செய்யப்படவில்லை'],
                    ['உறுதி நிலை', isComplete ? 'வினா + விடை முடிந்தது' : 'இன்னும் நிரப்ப வேண்டும்']
                ];
                return (
                    <div className="fixed inset-0 z-[120] flex justify-end bg-slate-900/40 backdrop-blur-[1px] no-print" role="presentation" onClick={() => setShowQuestionInfo(false)}>
                        <aside className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200" role="dialog" aria-modal="true" aria-label="வினா விவரங்கள்" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 bg-slate-50/70">
                                <div>
                                    <span className="text-[10px] font-black uppercase tracking-[0.16em] text-indigo-600">QUESTION DETAILS</span>
                                    <h3 className="text-lg font-extrabold text-slate-900 mt-0.5">வினா விவரங்கள்</h3>
                                </div>
                                <button type="button" onClick={() => setShowQuestionInfo(false)} className="rounded-xl p-2 text-slate-500 hover:bg-slate-200/70" aria-label="மூடு">
                                    <X size={20} />
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto p-5 space-y-3">
                                <div className="flex items-center justify-between rounded-xl bg-indigo-50 px-4 py-3 border border-indigo-100">
                                    <span className="text-sm font-extrabold text-indigo-900">{questionNumbersMap.get(activeItem.id) || activeItem.qNo || 'வினா'}</span>
                                    <b className="text-sm font-extrabold text-indigo-700">{activeItem.marksPerQuestion} மதிப்பெண்கள்</b>
                                </div>
                                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                                    {infoRows.map(([label, value]) => (
                                        <div key={label} className="flex items-start justify-between gap-4 px-4 py-2.5 text-xs">
                                            <span className="font-semibold text-slate-500 shrink-0">{label}</span>
                                            <strong className="font-bold text-slate-800 text-right break-words">{value}</strong>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <div className="border-t border-slate-100 p-4 bg-slate-50">
                                <button type="button" onClick={() => setShowQuestionInfo(false)} className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 transition-colors">
                                    முடிந்தது
                                </button>
                            </div>
                        </aside>
                    </div>
                );
            })()}
            <QuestionPreviewModal
                isOpen={showPreviewModal}
                onClose={() => setShowPreviewModal(false)}
                item={activeItem}
                questionNumber={activeItem ? (questionNumbersMap.get(activeItem.id) || activeItem.qNo) : undefined}
            />
        </div>
    );
};

export default QuestionEntryForm;
