import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Bold, Italic, Underline, List, ListOrdered, Image, Table as TableIcon, Columns, Plus, Trash2, Sparkles, Loader2, Eye } from 'lucide-react';
import Swal from 'sweetalert2';
import SimpleRichTextEditor from './SimpleRichTextEditor';
import StructuredAnswerEditor from './StructuredAnswerEditor';
import { UniversalAnswerBuilder, convertAnswerBlocksToHtml, convertHtmlToAnswerBlocks, parseDisplayMark } from './UniversalAnswerBuilder';
import { evaluateShortResponseQuota } from '../utils/weightageValidation';
import { buildWordSunAnswerPatch } from '../utils/qpAutoFill';
import { matchLabelText } from '../questionPaper/matchLabels';
import { isSR1 as isSR1Format, isSR2 as isSR2Format, getMC, getMatch } from '../utils/questionValidation';

const getInitialBlocks = (
    answerBlocks: any[] | undefined,
    answerText: string | undefined,
    structuredAnswers: any[] | undefined,
    enableInputAnswer: boolean | undefined
): any[] => {
    if (answerBlocks && answerBlocks.length > 0) {
        return answerBlocks;
    }
    
    // If structuredAnswers has data, convert it to blocks
    if (structuredAnswers && structuredAnswers.length > 0) {
        return structuredAnswers.map(sa => {
            const id = Math.random().toString(36).substr(2, 9);
            const rawAns = sa.answer || '';
            const rawMark = sa.mark || '';
            const marksNum = parseDisplayMark(rawMark);
            
            // Determine block type by checking if answer starts with common list indicators
            let type = 'paragraph';
            let content = rawAns;
            let bulletSymbol = '▪';
            
            const trimmedAns = rawAns.trim();
            if (trimmedAns.startsWith('•') || trimmedAns.startsWith('▪') || trimmedAns.startsWith('➢') || trimmedAns.startsWith('➔')) {
                type = 'bullet';
                bulletSymbol = trimmedAns.charAt(0);
                content = trimmedAns.substring(1).trim();
            } else if (/^\d+\./.test(trimmedAns)) {
                type = 'numbered';
                content = trimmedAns.replace(/^\d+\./, '').trim();
            }
            
            return {
                id,
                type,
                content,
                bulletSymbol: type === 'bullet' ? bulletSymbol : undefined,
                marks: marksNum
            };
        });
    }
    
    if (answerText) {
        return convertHtmlToAnswerBlocks(answerText, "Type your content here...");
    }
    
    return [];
};
import { Discourse, DiscourseScores, BlueprintItem, Unit, SubUnit, AnswerMark, ItemFormat, CognitiveProcess, KnowledgeLevel } from '../types';
import { generateAIAnswer as generateAIAnswerAPI } from '../services/db';
import StructuredQuestionEditor from './StructuredQuestionEditor';

const normalizeHalfMarkInput = (raw: string): string => {
    const trimmed = raw.trim();
    if (trimmed === '0.5' || trimmed === '.5' || trimmed === '1/2') return '½';
    const match = trimmed.match(/^([1-9]\d*)(?:\.5|1\/2)$/);
    if (match) return `${match[1]}½`;
    return raw;
};

export const QuestionRow = ({ item, index, qNumber, onUpdateItem, availableDiscourses, systemSettings, curriculum, subject, section, sectionItems, allItems, totalBlueprintMarks, isAdmin, activeEntryCategory, onChangeEntryCategory, desktopCombinedFlow = false, onAutoAnswer, autoAnswerBusySide = null, onPreviewQuestion }: any) => {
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
    const normalizeQuestionInput = (value: string) => stripLeadingNbsp(value.replace(/௰/g, ')'));
    const normalizeQuestionContent = (value: any): any => {
        if (typeof value === 'string') return normalizeQuestionInput(value);
        if (Array.isArray(value)) return value.map(normalizeQuestionContent);
        if (value && typeof value === 'object') return Object.fromEntries(
            Object.entries(value).map(([key, entry]) => [key, normalizeQuestionContent(entry)])
        );
        return value;
    };
    const structuredQuestionText = (content: any) => {
        if (!content) return '';
        if (content.type === 'match_pairs') return [content.matchPairs?.prompt, ...(content.matchPairs?.leftItems || []).map((row: any) => row.text), ...(content.matchPairs?.rightItems || []).map((row: any) => row.text)].filter(Boolean).join('\n');
        if (content.type === 'profile_table') return (content.profileTable?.rows || []).map((row: any) => `${row.label}: ${row.value}`).join('\n');
        if (content.type === 'word_sun') return [content.wordSun?.prompt, content.wordSun?.centerText, ...(content.wordSun?.nodes || []).map((node: any) => node.isBlank ? '____________' : node.text)].filter(Boolean).join('\n');
    if (content.type === 'passage_qa') return [content.passageQA?.prompt, content.passageQA?.passage, ...(content.passageQA?.questions || []).map((q: any) => `${q.qNo || ''} ${q.text || ''} (${q.marks || ''})`)].filter(Boolean).join('\n');
        if (content.type === 'multiple_choice') return content.multipleChoice?.prompt || '';
        return '';
    };
    const matchAnswerUpdates = (content: any, isOptionB: boolean) => {
        if (content?.type !== 'match_pairs' || !content.matchPairs) return null;
        const { leftItems = [], rightItems = [], answerMappings = [], leftLabelStyle = '1', rightLabelStyle = 'ta' } = content.matchPairs;
        const lines = leftItems.map((left: any, index: number) => {
            const mapping = answerMappings.find((entry: any) => entry.leftId === left.id);
            const rightIndex = rightItems.findIndex((right: any) => right.id === mapping?.rightId);
            if (rightIndex < 0) return '';
            const leftLabel = matchLabelText(leftLabelStyle, index);
            const rightLabel = matchLabelText(rightLabelStyle, rightIndex);
            return `${leftLabel} ${left.text || ''} - ${rightLabel} ${rightItems[rightIndex].text || ''}`.trim();
        }).filter(Boolean);
        const html = lines.join('\n');
        return isOptionB
            ? { answerBlocksB: undefined, answerTextB: html, answerPromptB: 'பொருத்துக', structuredAnswersB: [], mobileAnswerModeB: 'list', enableInputAnswerB: true, enableWriteContentB: true }
            : { answerBlocks: undefined, answerText: html, answerPrompt: 'பொருத்துக', structuredAnswers: [], mobileAnswerMode: 'list', enableInputAnswer: true, enableWriteContent: true };
    };
    const mappingsChanged = (before: any, after: any) => JSON.stringify(before || []) !== JSON.stringify(after || []);
    const multipleChoiceAnswerUpdates = (content: any, optionB = false): Partial<BlueprintItem> => {
        const mc = content?.multipleChoice;
        if (content?.type !== 'multiple_choice' || !mc) return {};
        const ids: string[] = mc.selectionMode === 'multiple'
            ? (mc.correctOptionIds || (mc.correctOptionId ? [mc.correctOptionId] : []))
            : (mc.correctOptionId ? [mc.correctOptionId] : (mc.correctOptionIds || []).slice(0, 1));
        const selected = (mc.options || []).filter((option: any) => ids.includes(option.id));
        const labels = ['அ','ஆ','இ','ஈ','உ','ஊ','எ','ஏ','ஐ','ஒ','ஓ','ஔ'];
        const itemTotalMarks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 1;
        const perMark = selected.length > 0 ? itemTotalMarks / selected.length : itemTotalMarks;
        const formatSplitMark = (val: number): string => {
            const whole = Math.floor(val);
            const frac = val - whole;
            if (Math.abs(frac - 0.5) < 0.01) return whole > 0 ? `${whole}½` : '½';
            return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
        };
        const splitMarkInput = formatSplitMark(perMark);
        const isMulti = mc.selectionMode === 'multiple';
        const answerBlocks = isMulti
            ? (selected.length > 0
                ? [{
                    id: `mcq-answer-${optionB ? 'b-' : ''}list`,
                    type: 'list',
                    listStyle: 'none',
                    items: selected.map((option: any, index: number) => {
                        const optionIndex = mc.options.findIndex((candidate: any) => candidate.id === option.id);
                        const line = `${labels[optionIndex] || optionIndex + 1}) ${option.text || ''}`;
                        return {
                            id: option.id || `mcq-opt-${index}`,
                            text: line,
                            marks: splitMarkInput,
                        };
                    }),
                }]
                : [])
            : selected.map((option: any, index: number) => {
                const optionIndex = mc.options.findIndex((candidate: any) => candidate.id === option.id);
                const line = `${labels[optionIndex] || optionIndex + 1}) ${option.text || ''}`;
                const blockId = `mcq-answer-${optionB ? 'b-' : ''}${option.id || index}`;
                return {
                    id: blockId,
                    type: 'paragraph',
                    content: line,
                    textAlign: 'left',
                    marks: perMark,
                    marksInput: splitMarkInput,
                };
            });
        const answerHtml = convertAnswerBlocksToHtml(answerBlocks);
        const fmt = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
        const nextAnswerPrompt = isSR1Format(fmt) ? '' : (mc.selectionMode === 'multiple' ? 'சரியான கூற்று' : ((optionB ? item.answerPromptB : item.answerPrompt) || ''));
        return optionB
            ? { answerTextB: answerHtml, answerPromptB: nextAnswerPrompt, answerBlocksB: answerBlocks, structuredAnswersB: [], mobileAnswerModeB: mc.selectionMode === 'multiple' ? 'list' : 'paragraph', enableInputAnswerB: true, enableWriteContentB: true, mobileQuestionModeB: mc.selectionMode === 'multiple' ? 'choose_statements' : 'multiple_choice' }
            : { answerText: answerHtml, answerPrompt: nextAnswerPrompt, answerBlocks, structuredAnswers: [], mobileAnswerMode: mc.selectionMode === 'multiple' ? 'list' : 'paragraph', enableInputAnswer: true, enableWriteContent: true, mobileQuestionMode: mc.selectionMode === 'multiple' ? 'choose_statements' : 'multiple_choice' };
    };

    // Keep answer content in sync with structured questions that contain their
    // own answer key (word-sun blanks and profile-table values).
    const structuredAnswerUpdates = (content: any, optionB = false): Partial<BlueprintItem> => {
        if (content?.type === 'word_sun' && content.wordSun) {
            const wordSunPatch = buildWordSunAnswerPatch(
                { ...item, ...(optionB ? { questionContentB: content } : { questionContent: content }) },
                optionB
            );
            if (!wordSunPatch) return {};
            const manualTitle = ((optionB ? item.answerPromptB : item.answerPrompt) || '').trim();
            if (manualTitle) delete (wordSunPatch as any)[optionB ? 'answerPromptB' : 'answerPrompt'];
            return wordSunPatch;
        }
        if (content?.type === 'profile_table' && content.profileTable) {
            const existingBlocks = (optionB ? item.answerBlocksB : item.answerBlocks) || [];
            const prevParagraph = existingBlocks.find((b: any) => b.type === 'paragraph');
            const filledRows = (content.profileTable.rows || [])
                .map((row: any) => [String(row.label || '').trim(), String(row.value || '').trim()])
                .filter(([, value]: string[]) => value.length > 0);
            const nameRow = filledRows.find(([label]: string[]) => /பெயர்/i.test(label));
            const personName = nameRow?.[1] || '';
            const currentPrompt = ((optionB ? item.answerPromptB : item.answerPrompt) || '').trim();
            const shouldUpdateTitle = !currentPrompt || currentPrompt.endsWith('- வாழ்க்கைக் குறிப்பு');
            const nextTitle = personName ? `${personName} - வாழ்க்கைக் குறிப்பு` : '';
            const answerContent = prevParagraph?.content || '';
            const answerBlock = {
                id: prevParagraph?.id || `profile-answer-${optionB ? 'b-' : ''}${item.id || 'new'}`,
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
    const getQuestionFormatName = (code: 'SR1' | 'SR2' | 'CRS1', fallback: string) =>
        systemSettings?.itemFormats?.find((format: any) => String(format.code).toUpperCase() === code)?.name || fallback;
    const [localActiveTab, setLocalActiveTab] = useState<'question' | 'answer'>('question');
    const [activeAnswerOption, setActiveAnswerOption] = useState<'A' | 'B'>('A');
    const answerPanelRef = useRef<HTMLDivElement>(null);
    const [editorContentType, setEditorContentType] = useState<any>(item.questionContent?.type || 'text');
    const activeTab = activeEntryCategory || localActiveTab;
    const isLanguageSubject = /tamil|தமிழ்|language/i.test(String(curriculum?.subject || ''));
    const cognitiveProcessOptions = Object.entries(CognitiveProcess)
        .filter(([code]) => code !== 'CP3' || !isLanguageSubject)
        .map(([code, label]) => {
            const configured = systemSettings?.cognitiveProcesses?.find((process: any) => process.code === code);
            return { code, label: configured?.name || label, value: configured?.description || label };
        });

    const setActiveTab = (tab: 'question' | 'answer') => {
        if (onChangeEntryCategory) {
            onChangeEntryCategory(tab);
        } else {
            setLocalActiveTab(tab);
        }
    };

    useEffect(() => {
        setLocalActiveTab('question');
        setActiveAnswerOption('A');
    }, [item.id]);
    useEffect(() => { setEditorContentType(item.questionContent?.type || 'text'); }, [item.id, item.questionContent?.type]);
    const [questionMode, setQuestionMode] = useState<'content' | 'structured'>(
        (item.structuredQuestions && item.structuredQuestions.length > 0) ? 'structured' : 'content'
    );
    const [questionModeB, setQuestionModeB] = useState<'content' | 'structured'>(
        (item.structuredQuestionsB && item.structuredQuestionsB.length > 0) ? 'structured' : 'content'
    );
    const [answerMode, setAnswerMode] = useState<'content' | 'discourse' | 'ai' | 'structured'>(
        (item.structuredAnswers && item.structuredAnswers.length > 0) ? 'structured' : 'content'
    );
    const [answerModeB, setAnswerModeB] = useState<'content' | 'discourse' | 'ai' | 'structured'>(
        (item.structuredAnswersB && item.structuredAnswersB.length > 0) ? 'structured' : 'content'
    );
    const [isGenerating, setIsGenerating] = useState(false);
    const [selectedDiscourseId, setSelectedDiscourseId] = useState<string>(item.discourseId || '');
    const [selectedDiscourseIdB, setSelectedDiscourseIdB] = useState<string>(item.discourseIdB || '');
    const formatDraftCacheRef = useRef<Record<string, Partial<BlueprintItem>>>({});

    // Helpers for Unit selection
    const selectedUnit = curriculum?.units.find((u: Unit) => u.id === item.unitId);
    const availableSubUnits = selectedUnit?.subUnits || [];

    const currentSectionOptionUsage = sectionItems?.filter((si: any) => si.hasInternalChoice).length || 0;

    // Limits based on mark rules: 1 & 2 marks have no option; 3, 5, 6 marks allow 1 internal choice per mark group.
    const isMarkRestricted = Number(item.marksPerQuestion) <= 2;
    // Can't enable if we hit the limit (1), UNLESS it's already enabled on this item
    const isLimitReached = !item.hasInternalChoice && currentSectionOptionUsage >= 1;
    const canToggleOption = !isMarkRestricted && (item.hasInternalChoice || !isLimitReached);

    const formatMarks = (marks: number) => {
        const s = marks.toString();
        if (s.endsWith('.5')) {
            const whole = s.split('.')[0];
            return whole === '0' ? '½' : `${whole} ½`;
        }
        return s;
    };

    const handleGenerateAIAnswer = async (isOptionB: boolean) => {
        const sourceField = isOptionB ? 'questionTextB' : 'questionText';
        const targetBlocksField = isOptionB ? 'answerBlocksB' : 'answerBlocks';
        const targetTextField = isOptionB ? 'answerTextB' : 'answerText';
        const targetWriteContentField = isOptionB ? 'enableWriteContentB' : 'enableWriteContent';
        const promptTemplateField = isOptionB ? 'answerPromptB' : 'answerPrompt';

        const questionText = item[sourceField] || '';
        const cleanQuestionText = questionText.replace(/<[^>]*>/g, '').trim();

        if (!cleanQuestionText) {
            Swal.fire({
                title: "வினா இல்லை",
                text: "வினா இன்புட்டில் உள்ளடக்கத்தை முதலில் உள்ளிடவும். (Please enter question content first.)",
                icon: "warning",
                confirmButtonColor: "#4f46e5",
                confirmButtonText: "சரி"
            });
            return;
        }

        // Check if there are already blocks
        const existingBlocks = item[targetBlocksField] || [];
        const existingText = item[targetTextField] || '';
        if (existingBlocks.length > 0 || existingText.trim()) {
            const confirm = await Swal.fire({
                title: "பதிலை மீண்டும் உருவாக்கவா?",
                text: "ஏற்கனவே உள்ள விடைகள் நீக்கப்பட்டு புதிய விடை உருவாக்கப்படும். தொடரலாமா?",
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#ef4444",
                cancelButtonColor: "#6b7280",
                confirmButtonText: "ஆம், உருவாக்கு",
                cancelButtonText: "ரத்து செய்"
            });
            if (!confirm.isConfirmed) return;
        }

        setIsGenerating(true);

        Swal.fire({
            title: 'AI விடையை உருவாக்குகிறது...',
            html: `
                <div class="flex flex-col items-center justify-center gap-3 py-4">
                    <div class="w-12 h-12 rounded-full border-4 border-indigo-200 border-t-indigo-600 animate-spin"></div>
                    <p class="text-gray-500 font-bold text-sm">மதிப்பெண்களுக்கு ஏற்ப விடையை அமைக்கிறது...</p>
                </div>
            `,
            allowOutsideClick: false,
            showConfirmButton: false,
            didOpen: () => {
                Swal.showLoading();
            }
        });

        try {
            const marks = item.marksPerQuestion;
            const promptTemplate = item[promptTemplateField] || '';
            const answer = await generateAIAnswerAPI(cleanQuestionText, marks, promptTemplate);
            Swal.close();

            if (!answer) {
                Swal.fire({
                    title: "தோல்வி",
                    text: "பதில் உருவாக்கப்படவில்லை. லோக்கல் மாடல் இயங்குகிறதா என சரிபார்க்கவும்.",
                    icon: "error",
                    confirmButtonColor: "#ef4444",
                    confirmButtonText: "சரி"
                });
                return;
            }

            // Convert generated answer to blocks
            const blocks = convertHtmlToAnswerBlocks(answer, "Type your content here...");
            onUpdateItem(item.id, {
                [targetBlocksField]: blocks,
                [targetWriteContentField]: true,
                [targetTextField]: convertAnswerBlocksToHtml(blocks)
            });

            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: 'Answer generated successfully!',
                showConfirmButton: false,
                timer: 3000
            });
        } catch (error) {
            console.error('AI Generation failed:', error);
            Swal.fire({
                title: "Generation Failed",
                text: "An error occurred while generating the answer. Please check if the local model is running.",
                icon: "error",
                confirmButtonColor: "#ef4444",
                confirmButtonText: "OK"
            });
        } finally {
            setIsGenerating(false);
        }
    };

    const getDiscourseUpdates = (discourseId: string, targetField: 'answerText' | 'answerTextB') => {
        const d = availableDiscourses.find((x: Discourse) => x.id === discourseId);
        const updates: Partial<BlueprintItem> = {};
        const targetMarks = targetField === 'answerTextB' ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
        const isThreeMarkShortNote = Number(targetMarks) === 3 && /சிறுகுறிப்பு|short\s*note/i.test(`${d?.name || ''} ${d?.description || ''}`);
        if (d) {
            if (isThreeMarkShortNote) {
                if (targetField === 'answerText') updates.itemFormat = ItemFormat.CRS1;
                else updates.itemFormatB = ItemFormat.CRS1;
            }
            if (d.cognitiveProcess) {
                if (targetField === 'answerText') updates.cognitiveProcess = d.cognitiveProcess as CognitiveProcess;
                else updates.cognitiveProcessB = d.cognitiveProcess as CognitiveProcess;
            }
            if (targetField === "answerText") {
                updates.discourseId = discourseId;
            } else {
                updates.discourseIdB = discourseId;
            }
        }
        return updates;
    };

    const formatQuestionContent = (val: string, optionB: boolean): Partial<BlueprintItem> => {
        const format = val.toUpperCase();
        const contentField = optionB ? item.questionContentB : item.questionContent;
        const questionText = optionB ? item.questionTextB : item.questionText;
        const hasCode = (code: string) => format.includes(code);
        if (hasCode('SR1') || hasCode('MCI')) {
            const multipleChoice = contentField?.type === 'multiple_choice' && contentField.multipleChoice
                ? contentField.multipleChoice
                : { prompt: readPlainText(questionText), options: Array.from({ length: 4 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), correctOptionId: '', correctOptionIds: [], selectionMode: 'single' };
            return optionB
                ? { questionContentB: { type: 'multiple_choice', multipleChoice }, mobileQuestionModeB: 'multiple_choice' }
                : { questionContent: { type: 'multiple_choice', multipleChoice }, mobileQuestionMode: 'multiple_choice' };
        }
        if (hasCode('SR2') || hasCode('MI')) {
            const matchPairs = contentField?.type === 'match_pairs' && contentField.matchPairs
                ? contentField.matchPairs
                : { prompt: readPlainText(questionText), leftTitle: '', rightTitle: '', leftItems: Array.from({ length: 2 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), rightItems: Array.from({ length: 2 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), answerMappings: [] };
            return optionB
                ? { questionContentB: { type: 'match_pairs', matchPairs }, mobileQuestionModeB: 'match_pairs' }
                : { questionContent: { type: 'match_pairs', matchPairs }, mobileQuestionMode: 'match_pairs' };
        }
        const isPlainTextFormat = hasCode('CRS1') || hasCode('VSA') || hasCode('CRS2') || hasCode('SA') || hasCode('CRL');
        if (isPlainTextFormat && (contentField?.type === 'multiple_choice' || contentField?.type === 'match_pairs' || (hasCode('CRS1') || hasCode('VSA')))) return optionB
            ? { questionContentB: { type: 'text' }, mobileQuestionTextModeB: item.mobileQuestionTextModeB || 'paragraph' }
            : { questionContent: { type: 'text' }, mobileQuestionTextMode: item.mobileQuestionTextMode || 'paragraph' };
        return {};
    };

    const handleStructuredQuestionChange = (rawContent: any, optionB = false) => {
        const normalized = normalizeQuestionContent(rawContent);
        const contentField = optionB ? 'questionContentB' : 'questionContent';
        const textField = optionB ? 'questionTextB' : 'questionText';

        const formatField = optionB ? 'itemFormatB' : 'itemFormat';
        const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
        const patch: Partial<BlueprintItem> = { [contentField]: normalized };
        if (normalized.type !== 'text') patch[textField] = structuredQuestionText(normalized);

        if (normalized.type === 'multiple_choice' && normalized.multipleChoice) {
            const isMultiple = normalized.multipleChoice.selectionMode === 'multiple';
            patch[modeField] = isMultiple ? 'choose_statements' : 'multiple_choice';
            const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
            if (Number(marks) <= 4) patch[formatField] = getQuestionFormatName(isMultiple ? 'SR2' : 'SR1', isMultiple ? ItemFormat.SR2 : ItemFormat.SR1) as any;
            Object.assign(patch, multipleChoiceAnswerUpdates(normalized, optionB));
        } else if (normalized.type === 'match_pairs') {
            patch[modeField] = 'match_pairs';
            const miFormat = getQuestionFormatName('SR2', ItemFormat.SR2);
            patch[formatField] = miFormat as any;
            Object.assign(patch, matchAnswerUpdates(normalized, optionB));
        } else if (normalized.type === 'word_sun' || normalized.type === 'profile_table') {
            Object.assign(patch, structuredAnswerUpdates(normalized, optionB));
        }
        onUpdateItem(item.id, patch);
    };

    const handleFormatChange = (val: string, optionB = false) => {
        const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
        const normalizedVal = val.toUpperCase();
        
        const isSR1 = normalizedVal.includes('SR1') || normalizedVal.includes('MCI');
        const isSR2 = normalizedVal.includes('SR2') || normalizedVal.includes('MI');
        const isCRS1 = normalizedVal.includes('CRS1') || normalizedVal.includes('VSA');
        const isCRS2 = normalizedVal.includes('CRS2') || normalizedVal.includes('SA');

        const isCRL1 = normalizedVal.startsWith('CRL1') || normalizedVal.includes('(SE)') || normalizedVal.includes('SHORT ESSAY') || normalizedVal.includes('CRS3');
        const isCRL2 = normalizedVal.startsWith('CRL2') || normalizedVal.startsWith('CRL') || normalizedVal.includes('ESSAY');

        if (marks === 1 || marks === 2) {
            if (!isSR1 && !isSR2 && !isCRS1) {
                Swal.fire({
                    title: 'பொருந்தாது!',
                    text: `${marks} மதிப்பெண் பிரிவுக்கு MCI (SR1), MI (SR2), VSA (CRS1) மட்டுமே பொருந்தும்.`,
                    icon: 'error',
                    confirmButtonColor: '#4f46e5',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        } else if (marks === 3 || marks === 4) {
            if (!isCRS1 && !isCRS2) {
                Swal.fire({
                    title: 'பொருந்தாது!',
                    text: `${marks} மதிப்பெண் பிரிவுக்கு VSA (CRS1), SA (CRS2) மட்டுமே பொருந்தும்.`,
                    icon: 'error',
                    confirmButtonColor: '#4f46e5',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        } else if (marks === 5) {
            if (!isCRL1 && !isCRL2) {
                Swal.fire({
                    title: 'பொருந்தாது!',
                    text: `5 மதிப்பெண் பிரிவுக்கு CRL1 - Essay (SE), CRL2 - Essay (E) மட்டுமே பொருந்தும்.`,
                    icon: 'warning',
                    confirmButtonColor: '#4f46e5',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        } else if (marks >= 6) {
            if (!isCRL2 || isCRL1) {
                Swal.fire({
                    title: 'பொருந்தாது!',
                    text: `${marks} மதிப்பெண் பிரிவுக்கு CRL2 - Essay (E) மட்டுமே பொருந்தும்.`,
                    icon: 'warning',
                    confirmButtonColor: '#4f46e5',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        }

        if (Array.isArray(allItems) && Number(totalBlueprintMarks) > 0) {
            const simulatedItems = allItems.map((it: BlueprintItem) =>
                it.id === item.id
                    ? { ...it, [optionB ? 'itemFormatB' : 'itemFormat']: val }
                    : it
            );
            const srQuota = evaluateShortResponseQuota(simulatedItems, Number(totalBlueprintMarks));
            if (srQuota.isOver) {
                Swal.fire({
                    title: 'SR1 / SR2 அளவு அதிகம்!',
                    text: `SR1 மற்றும் SR2 வினாக்களின் மொத்த மதிப்பெண் 10% (${srQuota.maxTarget} மதிப்பெண்) மட்டுமே இருக்க வேண்டும். தற்போது ${srQuota.actualMarks} மதிப்பெண் ஆகிறது.`,
                    icon: 'warning',
                    confirmButtonColor: '#4f46e5',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        }

        const normalizeFormatCode = (f?: string) => {
            const u = String(f || '').toUpperCase();
            if (u.includes('SR1') || u.includes('MCI')) return 'SR1';
            if (u.includes('SR2') || u.includes('MI')) return 'SR2';
            if (u.includes('CRS1') || u.includes('CSR1') || u.includes('VSA')) return 'CRS1';
            if (u.includes('CRS2') || u.includes('CSR2') || /\bSA\b/.test(u)) return 'CRS2';
            if (u.includes('CRL') || u.includes('ESSAY')) return 'CRL';
            return u;
        };
        const extractSideFields = (isB: boolean): Partial<BlueprintItem> => {
            const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
            return isB ? {
                questionTextB: item.questionTextB, questionPromptB: item.questionPromptB, questionContentB: clone(item.questionContentB),
                questionBlocksB: clone(item.questionBlocksB), mobileQuestionModeB: item.mobileQuestionModeB, mobileQuestionTextModeB: item.mobileQuestionTextModeB,
                structuredQuestionsB: clone(item.structuredQuestionsB), answerTextB: item.answerTextB, answerPromptB: item.answerPromptB,
                answerBlocksB: clone(item.answerBlocksB), mobileAnswerModeB: item.mobileAnswerModeB, structuredAnswersB: clone(item.structuredAnswersB),
                enableInputAnswerB: item.enableInputAnswerB, enableWriteContentB: item.enableWriteContentB,
            } : {
                questionText: item.questionText, questionPrompt: item.questionPrompt, questionContent: clone(item.questionContent),
                questionBlocks: clone(item.questionBlocks), mobileQuestionMode: item.mobileQuestionMode, mobileQuestionTextMode: item.mobileQuestionTextMode,
                structuredQuestions: clone(item.structuredQuestions), answerText: item.answerText, answerPrompt: item.answerPrompt,
                answerBlocks: clone(item.answerBlocks), mobileAnswerMode: item.mobileAnswerMode, structuredAnswers: clone(item.structuredAnswers),
                enableInputAnswer: item.enableInputAnswer, enableWriteContent: item.enableWriteContent,
            };
        };
        const sideKey = optionB ? 'B' : 'A';
        const prevCode = normalizeFormatCode(optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat);
        const nextCode = normalizeFormatCode(val);
        if (prevCode && nextCode && prevCode !== nextCode) {
            formatDraftCacheRef.current[`${item.id}:${sideKey}:${prevCode}`] = extractSideFields(optionB);
        }
        const cached = nextCode ? formatDraftCacheRef.current[`${item.id}:${sideKey}:${nextCode}`] : undefined;
        const formatField = optionB ? 'itemFormatB' : 'itemFormat';
        if (cached) {
            onUpdateItem(item.id, { [formatField]: val, ...cached });
            return;
        }
        onUpdateItem(item.id, { [formatField]: val, ...formatQuestionContent(val, optionB) });
    };

    const renderTeacherQuestionMetadata = (optionB: boolean) => {
        const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
        const rawFormat = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
        const time = optionB ? (item.timeB ?? item.time) : item.time;
        const cognitive = optionB ? (item.cognitiveProcessB || item.cognitiveProcess) : item.cognitiveProcess;
        const discourseId = optionB ? item.discourseIdB : item.discourseId;
        const matchingDiscourses = availableDiscourses.filter((discourse: Discourse) => Number(discourse.marks) === Number(marks));
        const formatOptions = (() => {
            const m = Number(marks) || 0;
            if (m <= 2) {
                return systemSettings.itemFormats.filter((entry: any) =>
                    ['SR1', 'SR2', 'CRS1'].includes(String(entry.code).toUpperCase())
                );
            }
            if (m <= 4) {
                return systemSettings.itemFormats.filter((entry: any) =>
                    ['CRS1', 'CRS2'].includes(String(entry.code).toUpperCase())
                );
            }
            if (m === 5) {
                return [
                    { code: 'CRL1', name: ItemFormat.CRL1 },
                    { code: 'CRL2', name: ItemFormat.CRL2 },
                ];
            }
            return [
                { code: 'CRL2', name: ItemFormat.CRL2 },
            ];
        })();
        const format = (() => {
            if (!rawFormat) return Number(marks) === 3 ? (formatOptions.find((e: any) => e.code === 'CRS1')?.name || ItemFormat.CRS1) : Number(marks) >= 5 ? ItemFormat.CRL2 : '';
            if (formatOptions.some((entry: any) => entry.name === rawFormat)) return rawFormat;
            const upper = String(rawFormat).toUpperCase();
            if (Number(marks) >= 5) {
                if (upper.startsWith('CRL1') || upper.includes('(SE)') || upper.includes('CRS3')) {
                    return Number(marks) === 5 ? ItemFormat.CRL1 : ItemFormat.CRL2;
                }
                return ItemFormat.CRL2;
            }
            const matched = formatOptions.find((entry: any) => {
                const code = String(entry.code).toUpperCase();
                return upper.startsWith(code) || (code === 'CRS1' && upper.startsWith('CSR1')) || (code === 'CRS2' && upper.startsWith('CSR2'));
            });
            return matched ? matched.name : (formatOptions[0]?.name || rawFormat);
        })();
        const setDiscourse = (id: string) => {
            const updates: Partial<BlueprintItem> = optionB
                ? { discourseIdB: id || undefined, enableDiscourseB: !!id }
                : { discourseId: id || undefined, enableDiscourse: !!id };
            if (id) Object.assign(updates, getDiscourseUpdates(id, optionB ? 'answerTextB' : 'answerText'));
            else if (optionB) updates.answerPromptB = '';
            else updates.answerPrompt = '';
            onUpdateItem(item.id, updates);
            if (optionB) setSelectedDiscourseIdB(id);
            else setSelectedDiscourseId(id);
        };
        const selectedDiscourse = Number(marks) >= 3 ? availableDiscourses.find((d: Discourse) => d.id === discourseId) : undefined;
        const currentContentObj = (optionB ? item.questionContentB : item.questionContent) || { type: 'text' as const };
        const allowStructuredLayouts = Number(marks) < 5;
        const isOneMark = Number(marks) === 1;
        const isTwoMark = Number(marks) === 2;
        const activeQuestionMode = optionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
        const modeField = optionB ? 'mobileQuestionModeB' : 'mobileQuestionMode';
        const isTamilBT = String(subject || curriculum?.subject || '').toLowerCase().includes('bt');
        const isFiveMarkCRL1 = isTamilBT && Number(marks) === 5 && String(format || '').toUpperCase().includes('CRL1');
        const currentLayout = (allowStructuredLayouts && (currentContentObj.type === 'word_sun' || (isTamilBT && currentContentObj.type === 'profile_table') || currentContentObj.type === 'match_pairs')) || (isFiveMarkCRL1 && currentContentObj.type === 'passage_qa')
            ? currentContentObj.type
            : (activeQuestionMode === 'fill_blank' || activeQuestionMode === 'choose_statements' || activeQuestionMode === 'short_note' || (allowStructuredLayouts && activeQuestionMode === 'biography_to_profile'))
                ? activeQuestionMode
                : 'text';
        const chooseQuestionLayout = (next: 'text' | 'word_sun' | 'profile_table' | 'match_pairs' | 'fill_blank' | 'choose_statements' | 'short_note' | 'passage_qa' | 'biography_to_profile') => {
            if (item.hasInternalChoice) {
                const otherContent = optionB ? item.questionContent : item.questionContentB;
                const otherMode = optionB ? item.mobileQuestionMode : item.mobileQuestionModeB;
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
            const contentField = optionB ? 'questionContentB' : 'questionContent';
            const textField = optionB ? 'questionTextB' : 'questionText';
            const promptField = optionB ? 'questionPromptB' : 'questionPrompt';
            const answerPromptField = optionB ? 'answerPromptB' : 'answerPrompt';
            const answerModeField = optionB ? 'mobileAnswerModeB' : 'mobileAnswerMode';
            const answerBlocksField = optionB ? 'answerBlocksB' : 'answerBlocks';
            const answerTextField = optionB ? 'answerTextB' : 'answerText';
            const enableInputField = optionB ? 'enableInputAnswerB' : 'enableInputAnswer';
            const enableWriteField = optionB ? 'enableWriteContentB' : 'enableWriteContent';
            const formatField = optionB ? 'itemFormatB' : 'itemFormat';
            const crs1Format = getQuestionFormatName('CRS1', ItemFormat.CRS1) as any;
            const qText = optionB ? item.questionTextB : item.questionText;
            const qPrompt = optionB ? (item.questionPromptB ?? readPlainText(qText)) : (item.questionPrompt ?? readPlainText(qText));
            if (next === 'choose_statements') {
                const baseMc = getMC(item, optionB);
                handleStructuredQuestionChange({ type: 'multiple_choice', multipleChoice: { ...baseMc, selectionMode: 'multiple', optionsPerLine: 1 } }, optionB);
            } else if (next === 'match_pairs') {
                const m = getMatch(item, optionB);
                handleStructuredQuestionChange({ type: 'match_pairs', matchPairs: { ...m, prompt: readPlainText(m.prompt || '').trim() || 'இணைத்து எழுதுக.' } }, optionB);
            } else if (next === 'text' || next === 'fill_blank' || next === 'short_note') {
                const nextAnswerPrompt = next === 'fill_blank' ? 'விடுபட்டதை நிரப்புதல்' : '';
                const nextAnswerMode = next === 'fill_blank' ? 'list' : 'paragraph';
                onUpdateItem(item.id, {
                    ...(Number(marks) <= 4 ? { [formatField]: crs1Format } : {}),
                    [contentField]: { type: 'text' },
                    [modeField]: next === 'text' ? 'paragraph' : next,
                    [textField]: qText || '',
                    [promptField]: qPrompt || '',
                    [answerPromptField]: nextAnswerPrompt,
                    [answerModeField]: nextAnswerMode,
                    [answerBlocksField]: undefined
                } as Partial<BlueprintItem>);
            } else if (next === 'word_sun') {
                const nextContent = { type: 'word_sun' as const, wordSun: { prompt: '', centerText: '', nodes: Array.from({ length: 4 }, (_, idx) => ({ id: Math.random().toString(36).slice(2, 11), text: '', position: idx, isBlank: idx < 2 })) } };
                onUpdateItem(item.id, {
                    ...(Number(marks) <= 4 ? { [formatField]: crs1Format } : {}),
                    [contentField]: nextContent,
                    [modeField]: 'word_sun',
                    [textField]: qPrompt || '',
                    [answerPromptField]: 'சொற்சூரியன்',
                    [answerModeField]: 'list',
                    [answerBlocksField]: undefined,
                    [enableInputField]: true,
                    [enableWriteField]: true
                } as Partial<BlueprintItem>);
            } else if (next === 'passage_qa') {
                const defaultQuestions = [
                    { id: Math.random().toString(36).slice(2, 11), qNo: '1.', text: '', marks: '1' },
                    { id: Math.random().toString(36).slice(2, 11), qNo: '2.', text: '', marks: '2' },
                    { id: Math.random().toString(36).slice(2, 11), qNo: '3.', text: '', marks: '2' }
                ];
                const nextContent = {
                    type: 'passage_qa' as const,
                    passageQA: {
                        prompt: 'பின்வரும் பத்தியை வாசித்து, அதற்கான வினாக்களுக்கு விடை எழுதுக.',
                        passage: '',
                        questions: defaultQuestions
                    }
                };
                const listBlock = {
                    id: Math.random().toString(36).slice(2, 11),
                    type: 'list' as const,
                    listStyle: '1' as const,
                    items: defaultQuestions.map(q => ({ id: Math.random().toString(36).slice(2, 11), text: '', marks: q.marks }))
                };
                const discourseField = optionB ? 'discourseIdB' : 'discourseId';
                const enableDiscourseField = optionB ? 'enableDiscourseB' : 'enableDiscourse';
                const matchedPassageDiscourse = matchingDiscourses.find((d: Discourse) => /பத்தி\s*வாசி|பத்தி\s*படி|passage|comprehension/i.test(d.name)) || matchingDiscourses.find((d: Discourse) => /பத்தி/i.test(d.name));
                onUpdateItem(item.id, {
                    [contentField]: nextContent,
                    [modeField]: 'passage_qa',
                    [textField]: 'பின்வரும் பத்தியை வாசித்து, அதற்கான வினாக்களுக்கு விடை எழுதுக.',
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
                const matchedBioDiscourse = matchingDiscourses.find((d: Discourse) => /தன்விவர|வாழ்க்கை|bio/i.test(d.name));
                const defaultRows = ['பெயர்', 'பிறப்பு', 'பெற்றோர்', 'கல்வி', 'பணி', 'விருது', 'இறப்பு'].map(label => [label, '']);
                const tableBlock = {
                    id: Math.random().toString(36).slice(2, 11),
                    type: 'table' as const,
                    tableRows: defaultRows,
                    rowMarks: defaultRows.map(() => ''),
                    bordered: true,
                    columnWidths: [35, 65]
                };
                onUpdateItem(item.id, {
                    ...(Number(marks) <= 4 ? { [formatField]: crs1Format } : {}),
                    [contentField]: { type: 'text' },
                    [modeField]: 'biography_to_profile',
                    [textField]: qText || '',
                    [promptField]: qPrompt || '',
                    [answerPromptField]: 'தன்விவரப் பட்டியல்',
                    [answerModeField]: 'table',
                    [answerBlocksField]: [tableBlock],
                    [enableInputField]: true,
                    [enableWriteField]: true,
                    ...(matchedBioDiscourse ? { [discourseField]: matchedBioDiscourse.id, [enableDiscourseField]: true } : {})
                } as Partial<BlueprintItem>);
            } else {
                const nextContent = {
                    type: 'profile_table' as const,
                    profileTable: {
                        prompt: 'கீழ்வரும் தன்விவரப்பட்டியலை வாழ்க்கைக் குறிப்பாக மாற்றி எழுதுக.',
                        rows: ['பெயர்', 'பிறப்பு', 'பெற்றோர்', 'கல்வி', 'பணி', 'விருது', 'இறப்பு'].map(label => ({
                            id: Math.random().toString(36).slice(2, 11),
                            label,
                            value: ''
                        })),
                        bordered: true
                    }
                };
                const discourseField = optionB ? 'discourseIdB' : 'discourseId';
                const enableDiscourseField = optionB ? 'enableDiscourseB' : 'enableDiscourse';
                const matchedProfileDiscourse = matchingDiscourses.find((d: Discourse) => /தன்விவர|வாழ்க்கை|bio/i.test(d.name));
                onUpdateItem(item.id, {
                    ...(Number(marks) <= 4 ? { [formatField]: crs1Format } : {}),
                    [contentField]: nextContent,
                    [modeField]: 'profile_table',
                    [textField]: qPrompt || '',
                    [answerPromptField]: '',
                    [answerTextField]: '',
                    [answerModeField]: 'paragraph',
                    [answerBlocksField]: undefined,
                    [enableInputField]: true,
                    [enableWriteField]: true,
                    ...(matchedProfileDiscourse ? { [discourseField]: matchedProfileDiscourse.id, [enableDiscourseField]: true } : {})
                } as Partial<BlueprintItem>);
            }
        };

        const sr1Mode: 'single' | 'multi' =
            activeQuestionMode === 'choose_statements' ||
            currentContentObj.multipleChoice?.selectionMode === 'multiple'
                ? 'multi'
                : 'single';
        const sr2Mode: 'match_pairs' | 'choose_statements' =
            activeQuestionMode === 'choose_statements' && currentContentObj.type !== 'match_pairs'
                ? 'choose_statements'
                : 'match_pairs';
        return (
            <>
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2 mb-2">
                <div className="grid grid-cols-3 gap-2">
                    <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                        <span>Level <span className="text-red-600">*</span></span>
                        <select disabled={optionB && item.hasInternalChoice} value={optionB ? (item.knowledgeLevelB || item.knowledgeLevel) : item.knowledgeLevel} onChange={e => onUpdateItem(item.id, optionB ? { knowledgeLevelB: e.target.value } : { knowledgeLevel: e.target.value, ...(item.hasInternalChoice ? { knowledgeLevelB: e.target.value } : {}) })} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-200">
                            {Object.values(KnowledgeLevel).map(lvl => <option key={lvl} value={lvl}>{lvl}</option>)}
                        </select>
                    </label>
                    <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                        <span>Cognitive <span className="text-red-600">*</span></span>
                        <select value={cognitive} onChange={e => onUpdateItem(item.id, optionB ? 'cognitiveProcessB' : 'cognitiveProcess', e.target.value)} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-200">
                            {cognitiveProcessOptions.map(process => <option key={process.code} value={process.value}>{process.code} — {process.label}</option>)}
                        </select>
                    </label>
                    <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                        <span>Time (நிமி.) <span className="text-red-600">*</span></span>
                        <input type="number" min={1} max={180} value={time || ''} placeholder="நிமிடம்" disabled={optionB && item.hasInternalChoice} title={optionB && item.hasInternalChoice ? 'A வினாவிற்கு கொடுக்கும் நேரம் தானாகப் பயன்படுத்தப்படும்' : undefined} onChange={e => { const val = e.target.value ? Math.max(1, Number(e.target.value)) : undefined; onUpdateItem(item.id, optionB ? { timeB: val } : { time: val, ...(item.hasInternalChoice ? { timeB: val } : {}) }); }} className="w-full border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-200" />
                    </label>
                    <div className="hidden" aria-hidden="true">
                        <span>Mark 🔒</span>
                        <div>{formatMarks(marks)} மதிப்பெண்</div>
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                    <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                        <span>Type <span className="text-red-600">*</span></span>
                        <select disabled={optionB && item.hasInternalChoice} value={format} onChange={e => handleFormatChange(e.target.value, optionB)} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-200">
                            {formatOptions.map((entry: any) => {
                                const code = String(entry.code || '').toUpperCase();
                                const name = String(entry.name || '').trim();
                                const label = !name || name === code
                                    ? code
                                    : code === 'CRL' && name.toUpperCase() === 'E'
                                        ? 'CRL - Essay (E)'
                                        : name.toUpperCase().startsWith(code)
                                            ? name
                                            : `${code} - ${name}`;
                                return <option key={entry.code} value={entry.name}>{label}</option>;
                            })}
                        </select>
                    </label>
                    {isChoiceFormat(optionB) && (
                        <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                            <span>வினா வடிவம் <span className="text-red-600">*</span></span>
                            <select
                                value={sr1Mode}
                                onChange={e => {
                                    const nextMode = e.target.value as 'single' | 'multi';
                                    const baseMc = currentContentObj.multipleChoice || { prompt: readPlainText(optionB ? item.questionTextB : item.questionText), options: Array.from({ length: 4 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), correctOptionId: '', correctOptionIds: [], selectionMode: 'single' as const, optionsPerLine: 2 as const };
                                    if (nextMode === 'single') {
                                        const firstId = baseMc.correctOptionId || baseMc.correctOptionIds?.[0] || '';
                                        handleStructuredQuestionChange({ type: 'multiple_choice', multipleChoice: { ...baseMc, selectionMode: 'single', correctOptionId: firstId, correctOptionIds: firstId ? [firstId] : [], optionsPerLine: baseMc.optionsPerLine === 1 ? 2 : (baseMc.optionsPerLine || 2) } }, optionB);
                                    } else {
                                        handleStructuredQuestionChange({ type: 'multiple_choice', multipleChoice: { ...baseMc, selectionMode: 'multiple', optionsPerLine: 1 } }, optionB);
                                    }
                                }}
                                className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-200"
                            >
                                <option value="single">சரியான விடையைத் தேர்வு செய்க</option>
                                <option value="multi">மல்டி ஆப்ஷன் (ஒன்றிற்கு மேற்பட்ட தேர்வு)</option>
                            </select>
                        </label>
                    )}
                    {isMatchingFormat(optionB) && !isTwoMark && (
                        <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                            <span>வினா வடிவம் <span className="text-red-600">*</span></span>
                            <select
                                value={sr2Mode}
                                onChange={e => {
                                    const next = e.target.value as 'choose_statements' | 'match_pairs';
                                    if (next === 'match_pairs') {
                                        const mp = getMatch(item, optionB);
                                        handleStructuredQuestionChange({ type: 'match_pairs', matchPairs: { ...mp, prompt: readPlainText(mp.prompt || '').trim() || 'இணைத்து எழுதுக.' } }, optionB);
                                    } else {
                                        const baseMc = getMC(item, optionB);
                                        handleStructuredQuestionChange({ type: 'multiple_choice', multipleChoice: { ...baseMc, selectionMode: 'multiple', optionsPerLine: 1 } }, optionB);
                                    }
                                }}
                                className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-200"
                            >
                                <option value="choose_statements">சரியான கூற்று</option>
                                <option value="match_pairs">பொருத்துக (Matching)</option>
                            </select>
                        </label>
                    )}
                    {((!isChoiceFormat(optionB) && !isMatchingFormat(optionB)) || (isMatchingFormat(optionB) && isTwoMark)) && (
                        <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                            <span>வினா வடிவம் <span className="text-red-600">*</span></span>
                            <select value={currentLayout} onChange={e => chooseQuestionLayout(e.target.value as any)} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-200">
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
                            </select>
                        </label>
                    )}
                </div>
                {Number(marks) >= 3 && Number(marks) <= 6 && (
                    <label className="min-w-0 flex flex-col gap-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                        <span>Discourse / Rubrics <span className="text-red-600">*</span></span>
                        <select value={discourseId || ''} disabled={matchingDiscourses.length === 0} onChange={e => setDiscourse(e.target.value)} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-800 normal-case tracking-normal disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-200">
                            <option value="">Discourse தேர்வு</option>{matchingDiscourses.map((discourse: Discourse) => <option key={discourse.id} value={discourse.id}>{discourse.name}</option>)}
                        </select>
                    </label>
                )}
                {Number(marks) >= 3 && Number(marks) <= 6 && matchingDiscourses.length === 0 && <p className="text-[11px] text-amber-700">{marks} மதிப்பெண்ணுக்கான Discourse / Rubrics இல்லை.</p>}
            </div>
            </>
        );
    };

    type QuestionContentMode = 'paragraph' | 'table' | 'list' | 'split_list';
    const escapeModeHtml = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const emptyModeBlock = (mode: QuestionContentMode) => {
        const id = Math.random().toString(36).slice(2, 11);
        if (mode === 'table') return { id, type: mode, tableRows: [['', ''], ['', '']], rowMarks: ['', ''], bordered: true, columnWidths: [50, 50] };
        if (mode === 'list') return { id, type: mode, listStyle: 'ta', items: [{ id: Math.random().toString(36).slice(2, 11), text: '', marks: '' }] };
        if (mode === 'split_list') return { id, type: mode, listStyle: 'ta', items: [{ id: Math.random().toString(36).slice(2, 11), left: '', right: '', marks: '' }] };
        return { id, type: mode, content: '', marks: '' };
    };
    const formatModeMark = (value: unknown): string => {
        if (value === undefined || value === null || value === '') return '';
        const str = String(value).trim();
        if (!str || str === '0') return '';
        if (str === '0.5' || str === '.5' || str === '1/2' || str === '½') return '½';
        const match = str.match(/^([1-9]\d*)(?:\.5|1\/2)$/);
        if (match) return `${match[1]}½`;
        return str;
    };
    const questionModeHtml = (mode: QuestionContentMode, block: any, prompt = '', isAnswer = false) => {
        const markText = (value: unknown) => formatModeMark(value);
        const markSpan = (value: unknown) => {
            if (!isAnswer) return '';
            const m = markText(value);
            return m ? `<div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;padding-right:4px;white-space:nowrap;">${escapeModeHtml(m)}</div>` : '';
        };
        if (mode === 'table') {
            const rows: string[][] = block?.tableRows || [['', ''], ['', '']];
            const columns = Math.max(1, ...rows.map(row => row.length));
            const sep = block?.tableSeparator === undefined ? ':' : String(block.tableSeparator || '');
            const table = `<table style="width:100%;border-collapse:collapse"><tbody>${rows.map((row, ri) => `<tr>${Array.from({ length: columns }, (_, ci) => `${ci === 1 && columns === 2 && sep ? `<td style="${block.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:14px;text-align:center;font-weight:bold;padding:4px 2px;">${escapeModeHtml(sep)}</td>` : ''}<td style="${block.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:${block.columnWidths?.[ci] || Math.floor(100 / columns)}%;padding:4px">${escapeModeHtml(row[ci] || '').replace(/\n/g, '<br/>')}</td>`).join('')}${isAnswer ? `<td class="english-font rubric-mark" style="${block.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:10%;padding:4px;text-align:right;white-space:nowrap;font-weight:bold;">${escapeModeHtml(markText(block.rowMarks?.[ri]))}</td>` : ''}</tr>`).join('')}</tbody></table>`;
            return `${prompt ? `<p>${prompt}</p>` : ''}${table}`;
        }
        if (mode === 'list') {
            const style = block?.listStyle || 'ta';
            const entries = block?.items || [];
            const getMarker = (index: number) => ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'][index] || String(index + 1);
            if (style === 'bullet' || style === '1' || style === 'a' || style === 'i') {
                const listRows = entries.map((entry: any) => {
                    const m = markSpan(entry.marks);
                    return `<li style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;width:100%;"><span style="flex:1;min-width:0;">${escapeModeHtml(entry.text)}</span>${m}</li>`;
                }).join('');
                const html = style === 'bullet' ? `<ul>${listRows}</ul>` : `<ol type="${style}">${listRows}</ol>`;
                return `${prompt ? `<p>${prompt}</p>` : ''}${html}`;
            }
            const rows = entries.map((entry: any, index: number) => {
                const marker = style === 'ta' ? `<span style="display:inline-block;min-width:10mm;flex-shrink:0;">${getMarker(index)})</span> ` : '';
                const m = markSpan(entry.marks);
                return `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;margin:3px 0;width:100%;"><div style="display:flex;align-items:flex-start;gap:6px;flex:1;min-width:0;">${marker}<span style="flex:1;min-width:0;">${escapeModeHtml(entry.text)}</span></div>${m}</div>`;
            }).join('');
            return `${prompt ? `<p>${prompt}</p>` : ''}<div>${rows}</div>`;
        }
        if (mode === 'split_list') {
            const getMarker = (index: number) => ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'][index] || String(index + 1);
            const sep = String(block?.splitSeparator || '');
            const rows = (block?.items || []).map((entry: any, index: number) => `<tr><td style="padding:3px;white-space:nowrap">${getMarker(index)})</td><td style="padding:3px">${escapeModeHtml(entry.left)}</td>${sep ? `<td style="padding:3px;text-align:center;white-space:nowrap;font-weight:bold;">${escapeModeHtml(sep)}</td>` : ''}<td style="padding:3px">${escapeModeHtml(entry.right)}</td>${isAnswer ? `<td class="english-font rubric-mark" style="padding:3px;text-align:right;white-space:nowrap;font-weight:bold;">${escapeModeHtml(markText(entry.marks))}</td>` : ''}</tr>`).join('');
            return `${prompt ? `<p>${prompt}</p>` : ''}<table style="width:100%;border-collapse:collapse"><tbody>${rows}</tbody></table>`;
        }
        if (mode === 'paragraph') {
            const body = block?.content || prompt;
            const m = markSpan(block?.marks);
            return m
                ? `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;width:100%;"><div style="flex-grow:1;text-align:left;min-width:0;">${body}</div>${m}</div>`
                : body;
        }
        return block?.content || prompt;
    };
    const readPlainText = (value?: string) => (value || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&amp;nbsp;|&nbsp;|\u00a0/gi, ' ').trim();
    const getQuestionMode = (optionB: boolean): QuestionContentMode => (optionB ? item.mobileQuestionTextModeB : item.mobileQuestionTextMode) || 'paragraph';
    const getAnswerMode = (optionB: boolean): QuestionContentMode => (optionB ? item.mobileAnswerModeB : item.mobileAnswerMode) || 'paragraph';
    const getQuestionBlock = (optionB: boolean, mode: QuestionContentMode) => {
        const blocks = optionB ? item.questionBlocksB : item.questionBlocks;
        return blocks?.find((entry: any) => entry.type === mode) || emptyModeBlock(mode);
    };
    const isChoiceFormat = (optionB: boolean) => /SR1|MCI/i.test(String(optionB ? item.itemFormatB || item.itemFormat : item.itemFormat));
    const isMatchingFormat = (optionB: boolean) => /SR2|MI/i.test(String(optionB ? item.itemFormatB || item.itemFormat : item.itemFormat));
    const getAnswerBlock = (optionB: boolean, mode: QuestionContentMode) => {
        const blocks = optionB ? item.answerBlocksB : item.answerBlocks;
        return blocks?.find((entry: any) => entry.type === mode) || emptyModeBlock(mode);
    };
    const saveQuestionMode = (optionB: boolean, mode: QuestionContentMode, prompt: string, block = getQuestionBlock(optionB, mode)) => {
        const nextBlock = mode === 'paragraph' ? { ...block, content: prompt } : block;
        const html = questionModeHtml(mode, nextBlock, mode === 'paragraph' ? '' : prompt);
        const patch: Partial<BlueprintItem> = optionB
            ? { mobileQuestionTextModeB: mode, questionPromptB: prompt, questionBlocksB: [nextBlock], questionTextB: html }
            : { mobileQuestionTextMode: mode, questionPrompt: prompt, questionBlocks: [nextBlock], questionText: html };
        if (!optionB && item.questionContent?.type === 'multiple_choice') patch.questionContent = { ...item.questionContent, multipleChoice: { ...item.questionContent.multipleChoice, prompt } };
        if (!optionB && item.questionContent?.type === 'match_pairs') patch.questionContent = { ...item.questionContent, matchPairs: { ...item.questionContent.matchPairs, prompt } };
        if (optionB && item.questionContentB?.type === 'multiple_choice') patch.questionContentB = { ...item.questionContentB, multipleChoice: { ...item.questionContentB.multipleChoice, prompt } };
        if (optionB && item.questionContentB?.type === 'match_pairs') patch.questionContentB = { ...item.questionContentB, matchPairs: { ...item.questionContentB.matchPairs, prompt } };
        if (!optionB && (item.itemFormat as string).toUpperCase().includes('SR2') && item.mobileQuestionMode === 'choose_statements' && (!item.answerPrompt || item.answerPrompt === item.questionText)) patch.answerPrompt = readPlainText(prompt);
        onUpdateItem(item.id, patch);
    };
    const saveAnswerMode = (optionB: boolean, mode: QuestionContentMode, value: string, block = getAnswerBlock(optionB, mode)) => {
        const nextBlock = mode === 'paragraph' ? { ...block, content: value } : block;
        // Structured answer modes are edited in their table/list controls below.
        // Do not also serialize the legacy answer text as a prompt above them.
        const titleHtml = nextBlock.title ? `<p><strong>${escapeModeHtml(nextBlock.title)}</strong></p>` : '';
        const html = `${titleHtml}${questionModeHtml(mode, nextBlock, '', true)}`;
        if (optionB) onUpdateItem(item.id, { mobileAnswerModeB: mode, answerBlocksB: [nextBlock], answerTextB: html, enableInputAnswerB: true, enableWriteContentB: true });
        else onUpdateItem(item.id, { mobileAnswerMode: mode, answerBlocks: [nextBlock], answerText: html, enableInputAnswer: true, enableWriteContent: true });
    };
    const renderMobileModeEditor = (optionB: boolean, isAnswer = false) => {
        const mode = isAnswer ? getAnswerMode(optionB) : getQuestionMode(optionB);
        const block = isAnswer ? getAnswerBlock(optionB, mode) : getQuestionBlock(optionB, mode);
        const existingAnswerBlocks = (optionB ? item.answerBlocksB : item.answerBlocks) || [];
        const paragraphAnswerBlocks = isAnswer && mode === 'paragraph'
            ? existingAnswerBlocks.filter((entry: any) => entry.type === 'paragraph')
            : [];
        const prompt = stripLeadingNbsp(isAnswer
            ? mode === 'paragraph' ? block.content || (optionB ? item.answerTextB : item.answerText) || '' : ''
            : optionB ? (item.questionPromptB ?? readPlainText(item.questionTextB)) : (item.questionPrompt ?? readPlainText(item.questionText)));
        const save = (nextMode: QuestionContentMode, value = prompt, nextBlock = isAnswer ? getAnswerBlock(optionB, nextMode) : getQuestionBlock(optionB, nextMode)) =>
            isAnswer ? saveAnswerMode(optionB, nextMode, value, { ...nextBlock, title: nextBlock.title || block.title || '' }) : saveQuestionMode(optionB, nextMode, value, nextBlock);
        const saveParagraphBlocks = (nextBlocks: any[]) => {
            const title = nextBlocks[0]?.title ?? block.title ?? '';
            const normalizedBlocks = nextBlocks.map((entry, idx) => idx === 0 && title ? { ...entry, title } : entry);
            const titleHtml = title ? `<p><strong>${escapeModeHtml(title)}</strong></p>` : '';
            const html = `${titleHtml}${convertAnswerBlocksToHtml(normalizedBlocks)}`;
            if (optionB) onUpdateItem(item.id, { mobileAnswerModeB: 'paragraph', answerBlocksB: normalizedBlocks, answerTextB: html, enableInputAnswerB: true, enableWriteContentB: true });
            else onUpdateItem(item.id, { mobileAnswerMode: 'paragraph', answerBlocks: normalizedBlocks, answerText: html, enableInputAnswer: true, enableWriteContent: true });
        };
        const modes: [QuestionContentMode, string, React.ReactNode][] = [['paragraph', 'பத்தி', 'பத்தி'], ['table', 'டேபிள்', <TableIcon size={15} />], ['list', 'லிஸ்ட்', <List size={15} />], ['split_list', 'ஸ்பிளிட் லிஸ்ட்', <Columns size={15} />]];
        const label = isAnswer ? 'விடை உரை' : 'வினா உரை';
        const hideShortMarkTools = false;
        return (
            <div className="space-y-2">
                {(isAnswer || mode !== 'paragraph') && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[11px] font-extrabold text-slate-600">{isAnswer ? 'விடை வடிவம்' : 'வினா வடிவம்'}</span>
                        <div className="flex gap-1 rounded-lg bg-slate-200/70 p-0.5" role="group" aria-label={isAnswer ? 'விடை வடிவம்' : 'வினா வடிவம்'}>
                            {modes.map(([value, title, icon]) => <button key={value} type="button" title={title} aria-label={title} aria-pressed={mode === value} onClick={() => save(value)} className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors ${mode === value ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:bg-white/70'}`}>{icon}{value === 'paragraph' ? 'பத்தி' : value === 'table' ? null : value === 'list' ? null : null}</button>)}
                        </div>
                    </div>
                )}
                {(!isAnswer || mode === 'paragraph') && <div>
                    {isAnswer && mode === 'paragraph' && paragraphAnswerBlocks.length > 1 ? <div className="space-y-2">
                        {paragraphAnswerBlocks.map((pBlock: any, pIdx: number) => (
                            <div key={pBlock.id || pIdx} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-2">
                                <div className="min-w-0 flex-1">
                                    <SimpleRichTextEditor
                                        autoGrow
                                        hideAIButtons={hideShortMarkTools}
                                        hideFormatButton={hideShortMarkTools}
                                        value={stripLeadingNbsp(pBlock.content || '')}
                                        onChange={value => {
                                            const next = paragraphAnswerBlocks.map((entry: any, i: number) => i === pIdx ? { ...entry, content: normalizeQuestionInput(value) } : entry);
                                            saveParagraphBlocks(next);
                                        }}
                                        placeholder={`விடை ${pIdx + 1} இங்கே எழுதவும்…`}
                                    />
                                </div>
                                <label className="flex w-16 shrink-0 flex-col items-center gap-1 text-[10px] font-bold text-slate-500">
                                    <span>மதிப்பெண் ({pIdx + 1})</span>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={pBlock.marksInput ?? (pBlock.marks !== undefined ? String(pBlock.marks) : '')}
                                        onChange={event => {
                                            const raw = normalizeHalfMarkInput(event.target.value);
                                            const next = paragraphAnswerBlocks.map((entry: any, i: number) => i === pIdx ? { ...entry, marksInput: raw, marks: parseDisplayMark(raw) } : entry);
                                            saveParagraphBlocks(next);
                                        }}
                                        placeholder="மதிப்பெண்"
                                        className="w-full rounded-lg border border-slate-200 bg-white px-1.5 py-2 text-center text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-200"
                                        aria-label={`விடை ${pIdx + 1} மதிப்பெண்`}
                                    />
                                </label>
                            </div>
                        ))}
                    </div> : isAnswer && mode === 'paragraph' ? <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1"><SimpleRichTextEditor autoGrow hideAIButtons={hideShortMarkTools} hideFormatButton={hideShortMarkTools} value={prompt} onChange={value => save(mode, normalizeQuestionInput(value), block)} placeholder={optionB ? 'விடையை இங்கே எழுதவும்…' : 'விடை உரை இங்கே எழுதவும்…'} /></div>
                        <label className="flex w-16 shrink-0 flex-col items-center gap-1 text-[10px] font-bold text-slate-500"><span>மதிப்பெண்</span><input type="text" inputMode="decimal" value={block?.marks ?? ''} onChange={event => save(mode, prompt, { ...block, content: prompt, marks: normalizeHalfMarkInput(event.target.value) })} className="w-full rounded-lg border border-slate-200 bg-white px-1.5 py-2 text-center text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-200" aria-label="பத்தி விடை மதிப்பெண்" /></label>
                    </div> : <SimpleRichTextEditor autoGrow hideAIButtons={hideShortMarkTools} hideFormatButton={hideShortMarkTools} value={prompt} onChange={value => save(mode, normalizeQuestionInput(value), block)} placeholder={optionB ? `வினா (ஆ) ${isAnswer ? 'விடையை' : 'உரையை'} இங்கே எழுதவும்…` : `${label} இங்கே எழுதவும்…`} />}
                </div>}
                {mode === 'table' && <QuestionModeTable block={block} hideMarks={!isAnswer} onChange={next => save(mode, prompt, next)} />}
                {mode === 'list' && <QuestionModeList block={block} hideMarks={!isAnswer} onChange={next => save(mode, prompt, next)} />}
                {mode === 'split_list' && <QuestionModeSplitList block={block} hideMarks={!isAnswer} onChange={next => save(mode, prompt, next)} />}
            </div>
        );
    };

    return (
        <div className="border rounded-lg bg-white shadow-sm hover:shadow-md transition-shadow">
            {/* Header / Metadata Row */}
            {/* Unified Native Header for All Screen Sizes */}
            <div className="hidden">
                <div className="flex items-center gap-2 md:gap-3 w-full md:w-auto justify-between md:justify-start">
                    <div className="flex items-center gap-2">
                        <span className="h-8 px-2.5 min-w-[2rem] rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {qNumber || `Q${index + 1}`}
                        </span>
                        <div className="flex flex-col md:flex-row md:items-center gap-0 md:gap-2">
                            <span className="font-bold text-gray-700 text-xs md:text-sm">
                                {formatMarks(item.marksPerQuestion)} Mark{item.marksPerQuestion > 1 ? 's' : ''}
                            </span>
                        </div>
                    </div>

                    {/* Internal Choice Toggle - Mobile Compact (hidden for 1 & 2 marks) */}
                    {!isMarkRestricted && (
                    <div className="flex items-center gap-2 pl-3 border-l md:border-l-0 md:pl-0">
                        <span className="hidden sm:inline english-font font-bold text-gray-500 uppercase tracking-widest text-[9px]">Internal Choice</span>
                        <button
                            onClick={() => {
                                if (canToggleOption) {
                                    const nextValue = !item.hasInternalChoice;
                                    onUpdateItem(item.id, 'hasInternalChoice', nextValue);
                                    if (nextValue) {
                                        if (!item.knowledgeLevelB) onUpdateItem(item.id, 'knowledgeLevelB', item.knowledgeLevel);
                                        if (!item.cognitiveProcessB) onUpdateItem(item.id, 'cognitiveProcessB', item.cognitiveProcess);
                                        if (!item.itemFormatB) onUpdateItem(item.id, 'itemFormatB', item.itemFormat);
                                        setActiveAnswerOption('A');
                                        setActiveTab('answer');
                                        if (window.matchMedia('(min-width: 1024px)').matches) {
                                            requestAnimationFrame(() => answerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                                        }
                                    }
                                }
                            }}
                            disabled={!canToggleOption}
                            className={`w-9 h-4.5 md:w-10 md:h-5 rounded-full p-1 transition-all ${item.hasInternalChoice ? 'bg-blue-600' : 'bg-gray-300'} ${!canToggleOption ? 'opacity-30 cursor-not-allowed' : 'hover:scale-105'}`}
                            title="Enable Internal Choice"
                        >
                            <div className={`w-2.5 h-2.5 md:w-3 md:h-3 bg-white rounded-full transition-transform ${item.hasInternalChoice ? 'translate-x-4.5 md:translate-x-5' : 'translate-x-0'}`} />
                        </button>
                    </div>
                    )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex flex-wrap gap-1.5 md:gap-2 items-center w-full md:w-auto">
                    {item.marksPerQuestion >= 1 && item.marksPerQuestion <= 6 && (
                        <div className="flex flex-col col-span-2 sm:col-span-1">
                            <label className="text-[9px] font-bold text-gray-400 uppercase md:hidden px-1">Discourse</label>
                            <select
                                className="border-2 border-indigo-100 rounded-lg px-2 py-1 text-[11px] font-bold text-gray-900 bg-white focus:border-indigo-300 focus:ring-4 focus:ring-indigo-50 transition-all outline-none w-full md:max-w-[180px]"
                                value={item.discourseId || ''}
                                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                                    const id = e.target.value;
                                    setSelectedDiscourseId(id);
                                    const updates: Partial<BlueprintItem> = {
                                        discourseId: id,
                                        enableDiscourse: !!id,
                                    };
                                    if (id) Object.assign(updates, getDiscourseUpdates(id, 'answerText'));
                                    else updates.answerPrompt = '';
                                    onUpdateItem(item.id, updates);
                                }}
                                title="Select the discourse and its answer rubric"
                            >
                                <option value="">Discourse: None</option>
                                {availableDiscourses.filter((discourse: Discourse) => Number(discourse.marks) === Number(item.marksPerQuestion)).map((discourse: Discourse) => (
                                    <option key={discourse.id} value={discourse.id}>{discourse.name}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    {curriculum && (
                        <>
                            <div className="flex flex-col col-span-2 sm:col-span-1">
                                <label className="text-[9px] font-bold text-gray-400 uppercase md:hidden px-1">Unit</label>
                                <select
                                    className="border-2 border-slate-100 rounded-lg px-2 py-1 text-[11px] font-bold text-gray-900 bg-white focus:border-blue-300 focus:ring-4 focus:ring-blue-50 transition-all outline-none w-full md:max-w-[150px]"
                                    value={item.unitId}
                                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                                        onUpdateItem(item.id, 'unitId', e.target.value);
                                        const newUnit = curriculum.units.find((u: Unit) => u.id === e.target.value);
                                        onUpdateItem(item.id, 'subUnitId', newUnit?.subUnits[0]?.id || '');
                                    }}
                                    disabled={!isAdmin}
                                >
                                    {curriculum.units.map((u: Unit) => <option key={u.id} value={u.id}>Unit {u.unitNumber}</option>)}
                                </select>
                            </div>

                            <div className="flex flex-col col-span-2 sm:col-span-1">
                                <label className="text-[9px] font-bold text-gray-400 uppercase md:hidden px-1">Sub-Unit</label>
                                <select
                                    className="border-2 border-slate-100 rounded-lg px-2 py-1 text-[11px] font-bold text-gray-900 bg-white focus:border-blue-300 focus:ring-4 focus:ring-blue-50 transition-all outline-none w-full md:max-w-[150px]"
                                    value={item.subUnitId}
                                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onUpdateItem(item.id, 'subUnitId', e.target.value)}
                                    disabled={!isAdmin || !item.unitId || availableSubUnits.length === 0}
                                >
                                    {availableSubUnits.length === 0 && <option value="">No Subunits</option>}
                                    {availableSubUnits.map((s: SubUnit) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                            </div>
                        </>
                    )}

                    <div className="flex flex-col">
                        <label className="text-[9px] font-bold text-gray-400 uppercase md:hidden px-1">Level</label>
                        <select
                            className="border-2 border-slate-100 rounded-lg px-2 py-1 text-[11px] font-bold text-gray-900 bg-white focus:border-blue-300 focus:ring-4 focus:ring-blue-50 transition-all outline-none w-full"
                            value={item.knowledgeLevel}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onUpdateItem(item.id, 'knowledgeLevel', e.target.value)}
                        >
                            {systemSettings.knowledgeLevels.map((k: any) => <option key={k.code} value={k.name}>{k.name}</option>)}
                        </select>
                    </div>

                    <div className="flex flex-col">
                        <label className="text-[9px] font-bold text-gray-400 uppercase md:hidden px-1">Process</label>
                        <select
                            className="border-2 border-slate-100 rounded-lg px-2 py-1 text-[11px] font-bold text-gray-900 bg-white focus:border-blue-300 focus:ring-4 focus:ring-blue-50 transition-all outline-none w-full"
                            value={item.cognitiveProcess}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onUpdateItem(item.id, 'cognitiveProcess', e.target.value)}
                        >
                            {cognitiveProcessOptions.map(process => <option key={process.code} value={process.value}>{process.code} — {process.label}</option>)}
                        </select>
                    </div>

                    <div className="flex flex-col">
                        <label className="text-[9px] font-bold text-gray-400 uppercase md:hidden px-1">Format</label>
                        <select
                            className="border-2 border-slate-100 rounded-lg px-2 py-1 text-[11px] font-bold text-gray-900 bg-white focus:border-blue-300 focus:ring-4 focus:ring-blue-50 transition-all outline-none w-full"
                            value={item.itemFormat}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => handleFormatChange(e.target.value)}
                        >
                            {systemSettings.itemFormats
                                .filter((f: any) => {
                                    const code = f.code.toUpperCase();
                                    const marks = item.marksPerQuestion;
                                    if (marks === 1) return ['SR1', 'SR2', 'CRS1'].includes(code);
                                    if (marks === 2) return ['SR1', 'SR2', 'CRS1'].includes(code);
                                    if (marks === 3 || marks === 4) return ['SR1', 'SR2', 'CRS1', 'CRS2'].includes(code);
                                    if (marks >= 5) return !['SR1', 'SR2', 'CRS1', 'CRS2'].includes(code);
                                    return true;
                                })
                                .map((f: any) => <option key={f.code} value={f.name}>{f.name}</option>)}
                        </select>
                    </div>

                    <div className="flex flex-col">
                        <label className="text-[9px] font-bold text-gray-400 uppercase md:hidden px-1">Time</label>
                        <div className="flex items-center gap-1 border-2 border-blue-400 rounded-lg px-2 py-1 bg-blue-50/40 ring-2 ring-blue-100 focus-within:border-blue-600 focus-within:ring-4 focus-within:ring-blue-200 transition-all">
                            <input
                                type="number"
                                className="w-12 text-[11px] font-bold text-gray-900 outline-none bg-transparent text-center"
                                value={item.time || ''}
                                onChange={(e) => onUpdateItem(item.id, 'time', parseInt(e.target.value) || 0)}
                                placeholder="Min"
                                min="0"
                            />
                            <span className="text-[9px] font-bold text-gray-400 uppercase">Min</span>
                        </div>
                    </div>
                </div>
            </div>

            {(!desktopCombinedFlow || !isMarkRestricted) && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-3 py-2 rounded-t-lg">
                    {!desktopCombinedFlow ? (
                        <div className="flex items-center gap-2">
                            <span className="flex h-7 min-w-7 items-center justify-center rounded-lg bg-blue-600 px-2 text-xs font-black text-white">{qNumber || `Q${index + 1}`}</span>
                            <div className="text-sm font-bold text-slate-900">{item.hasInternalChoice ? 'வினா A / B' : `வினா ${qNumber || index + 1}`}</div>
                        </div>
                    ) : (
                        <span className="text-xs font-bold text-slate-500">வினா</span>
                    )}
                    {!isMarkRestricted && (
                    <label className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${item.hasInternalChoice ? 'border-blue-200 bg-blue-50 text-blue-800' : 'border-slate-200 bg-white text-slate-600'} ${!canToggleOption ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                        <span>Internal choice (A / B)</span>
                        <input type="checkbox" checked={!!item.hasInternalChoice} disabled={!canToggleOption} onChange={() => {
                            if (!canToggleOption) return;
                            const nextValue = !item.hasInternalChoice;
                            onUpdateItem(item.id, 'hasInternalChoice', nextValue);
                            if (nextValue) {
                                if (!item.knowledgeLevelB) onUpdateItem(item.id, 'knowledgeLevelB', item.knowledgeLevel);
                                if (!item.cognitiveProcessB) onUpdateItem(item.id, 'cognitiveProcessB', item.cognitiveProcess);
                                if (!item.itemFormatB) onUpdateItem(item.id, 'itemFormatB', item.itemFormat);
                                setActiveAnswerOption('A');
                                setActiveTab('answer');
                                requestAnimationFrame(() => answerPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                            }
                        }} className="h-4 w-4 accent-blue-600" />
                    </label>
                    )}
                </div>
            )}

            {/* Content Area */}
            <div className="p-2.5">
                {/* Tabs */}
                {/* Tabs (hidden in unified combined flow) */}
                <div className={`flex border-b mb-2.5 ${desktopCombinedFlow ? 'hidden' : ''}`}>
                    <button
                        onClick={() => setActiveTab('question')}
                        className={`px-3 py-1.5 text-sm font-bold mr-1 rounded-t-lg transition-colors ${activeTab === 'question' ? 'bg-blue-50 text-blue-700 border-b-2 border-blue-600' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                        Question
                    </button>
                    <button
                        onClick={() => setActiveTab('answer')}
                        className={`px-3 py-1.5 text-sm font-bold rounded-t-lg transition-colors ${activeTab === 'answer' ? 'bg-green-50 text-green-700 border-b-2 border-green-600' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                        Answer
                    </button>
                </div>

                {/* Tab Content */}
                <div>
                    {(activeTab === 'question' || desktopCombinedFlow) && (
                        <div className={`animate-fade-in space-y-2.5 ${desktopCombinedFlow && activeTab !== 'question' ? 'block' : ''}`}>
                            {/* Option A (Default) */}
                            <div>
                                {item.hasInternalChoice && <div className="tamil-font font-bold text-red-600 mb-1">ஏதேனும் ஒன்றிற்கு விடையளிக்கவும்</div>}
                                {item.hasInternalChoice && <div className="tamil-font font-bold text-blue-600 mb-1">(அ) வினா</div>}
                                {!item.hasInternalChoice && desktopCombinedFlow && isMarkRestricted && (
                                    <div className="text-xs font-bold text-slate-500 mb-1.5">வினா</div>
                                )}
                                
                                <div className="hidden">
                                <StructuredQuestionEditor item={item} contentValue={item.questionContent || formatQuestionContent(item.itemFormat, false).questionContent as any} onTypeChange={setEditorContentType} onChange={content => handleStructuredQuestionChange(content, false)} />
                                {editorContentType === 'text' && (!item.questionContent || item.questionContent.type === 'text') && questionMode === 'content' ? (
                                    <SimpleRichTextEditor
                                        autoGrow
                                        hideAIButtons={false}
                                        hideFormatButton={false}
                                        value={item.questionText}
                                        onChange={(val: string) => onUpdateItem(item.id, 'questionText', normalizeQuestionInput(val))}
                                        placeholder="Type the question content here..."
                                        onToggleStructured={() => setQuestionMode('structured')}
                                    />
                                ) : editorContentType === 'text' && (!item.questionContent || item.questionContent.type === 'text') && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center bg-blue-50/50 p-2 rounded-t border-t border-x px-4">
                                            <span className="text-xs font-bold text-blue-600 uppercase tracking-widest">Structured Question Mode</span>
                                            <button onClick={() => setQuestionMode('content')} className="text-[10px] font-bold text-blue-700 hover:underline">Switch to Plain Text</button>
                                        </div>
                                        <StructuredAnswerEditor
                                            value={item.structuredQuestions || []}
                                            label="Question Point"
                                            placeholder="Enter question point..."
                                            onChange={(val: AnswerMark[]) => {
                                                const normalized = normalizeQuestionContent(val) as AnswerMark[];
                                                onUpdateItem(item.id, 'structuredQuestions', normalized as any);
                                                const html = `<ul class="rubric-list">${normalized.map(v => `<li><span class="rubric-point">${v.answer}</span><strong class="rubric-mark">${v.mark}</strong></li>`).join('')}</ul>`;
                                                onUpdateItem(item.id, 'questionText', html);
                                            }}
                                        />
                                    </div>
                                )}
                                </div>
                                <div className="space-y-3">
                                    {renderTeacherQuestionMetadata(false)}
                                    {isChoiceFormat(false) || isMatchingFormat(false) || ['word_sun', 'profile_table', 'passage_qa'].includes(item.questionContent?.type || '') ? (
                                        <StructuredQuestionEditor item={item} contentValue={item.questionContent || formatQuestionContent(item.itemFormat, false).questionContent as any} lockType onChange={content => handleStructuredQuestionChange(content, false)} />
                                    ) : (
                                        <>
                                            {renderMobileModeEditor(false)}
                                            {!desktopCombinedFlow && Number(item.marksPerQuestion) <= 2 && (
                                                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                                                    <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                                                        விரைவு விடை உள்ளீடு ({formatMarks(item.marksPerQuestion)} மதிப்பெண்)
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={readPlainText(item.answerText)}
                                                        onChange={e => {
                                                            const val = normalizeQuestionInput(e.target.value);
                                                            const block = { id: `quick-ans-a-${item.id}`, type: 'paragraph', content: val, textAlign: 'left', marks: Number(item.marksPerQuestion) };
                                                            onUpdateItem(item.id, {
                                                                answerText: val ? `<p>${val.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>` : '',
                                                                answerBlocks: val ? [block] : [],
                                                                mobileAnswerMode: 'paragraph',
                                                                enableInputAnswer: true,
                                                                enableWriteContent: true
                                                            });
                                                        }}
                                                        placeholder="1 / 2 மதிப்பெண் விடையை இங்கேயே சுலபமாக உள்ளிடவும்…"
                                                        className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[12px] font-['TAU-Paalai',serif] text-slate-800 focus:border-emerald-500 focus:outline-none"
                                                    />
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>

                            {onPreviewQuestion && (
                                <div className="flex justify-end">
                                    <button
                                        type="button"
                                        data-testid="qp-preview-btn"
                                        onClick={onPreviewQuestion}
                                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                                        title="வினா பிரிவியூ"
                                    >
                                        <Eye size={14} />
                                        <span>பிரிவியூ</span>
                                    </button>
                                </div>
                            )}

                            {item.hasInternalChoice && (
                                <div className="tamil-font font-bold text-purple-600 flex items-center gap-2">
                                    <span className="bg-purple-600 text-white px-1.5 py-0.5 rounded text-[10px]">அல்லது</span>
                                </div>
                            )}

                            {/* Option B (If Enabled) */}
                            {item.hasInternalChoice && (
                                <div className="border-t pt-1 bg-purple-50/20 p-2 md:p-4 rounded-lg border border-purple-100">
                                    <div className="tamil-font font-bold text-purple-700 mb-2">(ஆ) வினா</div>
                                    
                                    <div className="hidden">
                                    <StructuredQuestionEditor item={item} contentValue={item.questionContentB || formatQuestionContent(item.itemFormatB || item.itemFormat, true).questionContentB as any || { type: 'text' }} onChange={content => handleStructuredQuestionChange(content, true)} />
                                    {(!item.questionContentB || item.questionContentB.type === 'text') && questionModeB === 'content' ? (
                                        <SimpleRichTextEditor
                                            autoGrow
                                            hideAIButtons={false}
                                            hideFormatButton={false}
                                            value={item.questionTextB}
                                            onChange={(val: string) => onUpdateItem(item.id, 'questionTextB', normalizeQuestionInput(val))}
                                            placeholder="Type the (ஆ) question content..."
                                            onToggleStructured={() => setQuestionModeB('structured')}
                                        />
                                    ) : (!item.questionContentB || item.questionContentB.type === 'text') && (
                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center bg-purple-50/50 p-2 rounded-t border-t border-x px-4">
                                                <span className="text-xs font-bold text-purple-600 uppercase tracking-widest">Structured Question Mode (B)</span>
                                                <button onClick={() => setQuestionModeB('content')} className="text-[10px] font-bold text-purple-700 hover:underline">Switch to Plain Text</button>
                                            </div>
                                            <StructuredAnswerEditor
                                                value={item.structuredQuestionsB || []}
                                                label="Question Point"
                                                placeholder="Enter question point..."
                                                onChange={(val: AnswerMark[]) => {
                                                    const normalized = normalizeQuestionContent(val) as AnswerMark[];
                                                    onUpdateItem(item.id, 'structuredQuestionsB', normalized as any);
                                                    const html = `<ul class="rubric-list">${normalized.map(v => `<li><span class="rubric-point">${v.answer}</span><strong class="rubric-mark">${v.mark}</strong></li>`).join('')}</ul>`;
                                                    onUpdateItem(item.id, 'questionTextB', html);
                                                }}
                                            />
                                        </div>
                                    )}
                                    </div>
                                    <div className="space-y-3">
                                        {renderTeacherQuestionMetadata(true)}
                                        {isChoiceFormat(true) || isMatchingFormat(true) || ['word_sun', 'profile_table', 'passage_qa'].includes(item.questionContentB?.type || '') ? <StructuredQuestionEditor item={item} contentValue={item.questionContentB || formatQuestionContent(item.itemFormatB || item.itemFormat, true).questionContentB as any} lockType onChange={content => handleStructuredQuestionChange(content, true)} /> : renderMobileModeEditor(true)}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {(activeTab === 'answer' || desktopCombinedFlow) && (
                        <div ref={answerPanelRef} className={`animate-fade-in space-y-3 md:space-y-2 scroll-mt-4 ${desktopCombinedFlow && activeTab !== 'answer' ? 'block' : ''}`}>
                            {item.hasInternalChoice && (
                                <div className="flex items-center gap-2 border-b border-slate-200 pb-2" role="tablist" aria-label="விடை தேர்வு">
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={activeAnswerOption === 'A'}
                                        onClick={() => setActiveAnswerOption('A')}
                                        className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${activeAnswerOption === 'A' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
                                    >
                                        (அ) விடை A
                                    </button>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={activeAnswerOption === 'B'}
                                        onClick={() => setActiveAnswerOption('B')}
                                        className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-colors ${activeAnswerOption === 'B' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
                                    >
                                        (ஆ) விடை B
                                    </button>
                                </div>
                            )}
                            {/* Option A & Option B Answer */}
                            {([false, ...(item.hasInternalChoice ? [true] : [])] as boolean[]).map((optionB) => {
                                if (item.hasInternalChoice && ((optionB && activeAnswerOption === 'A') || (!optionB && activeAnswerOption === 'B'))) {
                                    return null;
                                }
                                const marks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion);
                                const isThreeToSix = marks >= 3 && marks <= 6;
                                const requiresAnswerTitle = marks >= 2;
                                const showAnswerInput = isThreeToSix ? !!(optionB ? item.enableInputAnswerB : item.enableInputAnswer) : true;
                                const discourseId = optionB ? item.discourseIdB : item.discourseId;
                                const selectedDiscourse = isThreeToSix ? availableDiscourses.find((d: Discourse) => d.id === discourseId) : undefined;
                                const promptField = optionB ? 'answerPromptB' : 'answerPrompt';
                                const promptValue = stripLeadingNbsp((optionB ? item.answerPromptB : item.answerPrompt) || '');
                                const isTitleFilled = !requiresAnswerTitle || promptValue.trim().length > 0;
                                const furtherEnabled = !!(optionB ? item.enableFurtherInfoB : item.enableFurtherInfo);
                                const furtherText = (optionB ? item.furtherInfoB : item.furtherInfo) || '';
                                const answerBusy = autoAnswerBusySide === (optionB ? 'b' : 'a');
                                return (
                                    <div key={optionB ? 'ans-b' : 'ans-a'} className={optionB ? 'space-y-2 pt-2 border-t font-sans mt-2' : 'space-y-2 pt-2 border-t border-slate-100'}>
                                        {isThreeToSix ? (
                                            <div className="flex items-center justify-between gap-2">
                                                <label className={`inline-flex items-center gap-2 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${showAnswerInput ? (optionB ? 'border-purple-300 bg-purple-50 text-purple-800' : 'border-emerald-300 bg-emerald-50 text-emerald-800') : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                                                    <input
                                                        type="checkbox"
                                                        checked={showAnswerInput}
                                                        onChange={(e) => onUpdateItem(item.id, optionB ? 'enableInputAnswerB' : 'enableInputAnswer', e.target.checked)}
                                                        className={`h-4 w-4 rounded ${optionB ? 'accent-purple-600' : 'accent-emerald-600'}`}
                                                    />
                                                    <span>விடை உள்ளீடு (Answer Input)</span>
                                                </label>
                                                {showAnswerInput && onAutoAnswer && (
                                                    <button
                                                        type="button"
                                                        data-testid="qp-auto-answer"
                                                        disabled={answerBusy}
                                                        onClick={() => onAutoAnswer(optionB)}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                                                    >
                                                        {answerBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                                                        <span>Auto Answer</span>
                                                    </button>
                                                )}
                                            </div>
                                        ) : (
                                            <div className="flex items-center justify-between gap-2">
                                                {!item.hasInternalChoice ? (
                                                    <div className="text-xs font-bold text-emerald-700">விடை</div>
                                                ) : (
                                                    <div className="text-xs font-bold text-slate-700">{optionB ? 'விடை B' : 'விடை A'}</div>
                                                )}
                                                {onAutoAnswer && (
                                                    <button
                                                        type="button"
                                                        data-testid="qp-auto-answer"
                                                        disabled={answerBusy}
                                                        onClick={() => onAutoAnswer(optionB)}
                                                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                                                    >
                                                        {answerBusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                                                        <span>Auto Answer</span>
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                        {showAnswerInput && answerBusy && (
                                            <div
                                                data-testid="qp-auto-answer-loading"
                                                className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 animate-pulse"
                                            >
                                                <Loader2 size={13} className="animate-spin" />
                                                <span>AI வினா-விடை தயாராகிறது...</span>
                                            </div>
                                        )}
                                        {showAnswerInput && (
                                            <div className="space-y-2">
                                                <div className={optionB ? 'rounded-xl border border-purple-300 bg-purple-50/40 p-2.5 space-y-2' : 'rounded-xl border border-slate-300 bg-slate-50/60 p-2.5 space-y-2'}>
                                                    {requiresAnswerTitle && (
                                                        <label className="block">
                                                            <span className="block text-[10px] font-bold text-slate-600 mb-1">விடைத் தலைப்பு <span className="text-red-600">*</span></span>
                                                            <input
                                                                type="text"
                                                                value={promptValue}
                                                                onChange={(e) => onUpdateItem(item.id, promptField, e.target.value)}
                                                                placeholder="விடைத் தலைப்பு (கட்டாயம்)"
                                                                className={`w-full rounded-lg border bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 ${optionB ? 'border-purple-300 focus:ring-purple-200' : 'border-slate-400 focus:ring-blue-200'}`}
                                                            />
                                                        </label>
                                                    )}
                                                    <div className={!isTitleFilled ? 'pointer-events-none opacity-50 select-none' : ''} aria-disabled={!isTitleFilled}>
                                                        {renderMobileModeEditor(optionB, true)}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                        {isThreeToSix && (
                                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-1.5">
                                                <div className="text-xs font-bold text-emerald-800">மதிப்பீட்டுக் குறிப்புகள்</div>
                                                {selectedDiscourse && <div className="text-xs font-semibold text-emerald-900">{selectedDiscourse.name}</div>}
                                                {selectedDiscourse ? (
                                                    selectedDiscourse.rubrics?.length > 0 ? (
                                                        <div className="space-y-1">
                                                            {selectedDiscourse.rubrics.map((r, rIdx) => (
                                                                <div key={`${r.point}-${rIdx}`} className="flex items-center justify-between gap-3 border-t border-emerald-200/70 pt-1 text-xs text-slate-700">
                                                                    <span>{r.point}</span>
                                                                    <span className="font-bold text-emerald-700 font-mono shrink-0">{formatMarks(r.marks)}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <div className="text-xs text-slate-600">இந்த Discourse-க்கு மதிப்பீட்டுக் குறிப்புகள் சேர்க்கப்படவில்லை.</div>
                                                    )
                                                ) : (
                                                    <div className="text-xs text-slate-600">மேலே உள்ள Discourse / Rubrics-ஐத் தேர்வு செய்யவும்.</div>
                                                )}
                                            </div>
                                        )}
                                        <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                                            <input
                                                type="checkbox"
                                                checked={furtherEnabled}
                                                onChange={(e) => onUpdateItem(item.id, optionB ? 'enableFurtherInfoB' : 'enableFurtherInfo', e.target.checked)}
                                                className="h-4 w-4 rounded accent-blue-600"
                                            />
                                            <span>Further Information</span>
                                        </label>
                                        {furtherEnabled && (
                                            <AutoGrowTextarea
                                                rows={2}
                                                value={furtherText}
                                                placeholder="Further Information..."
                                                onChange={(e) => onUpdateItem(item.id, optionB ? 'furtherInfoB' : 'furtherInfo', e.target.value)}
                                                className="w-full resize-none overflow-hidden rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-200"
                                            />
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

const AutoGrowTextarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ value, onChange, onInput, ...props }) => {
    const ref = useRef<HTMLTextAreaElement>(null);

    const syncHeight = React.useCallback(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, []);

    useLayoutEffect(() => {
        syncHeight();
    }, [value, syncHeight]);

    useEffect(() => {
        const el = ref.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(syncHeight);
        ro.observe(el);
        return () => ro.disconnect();
    }, [syncHeight]);

    return (
        <textarea
            ref={ref}
            value={value}
            onChange={(e) => {
                syncHeight();
                onChange?.(e);
            }}
            onInput={(e) => {
                syncHeight();
                onInput?.(e);
            }}
            {...props}
        />
    );
};

const ColumnWidthInput: React.FC<{ value?: number; defaultValue: number; onCommit: (val: number) => void }> = ({ value, defaultValue, onCommit }) => {
    const effective = value || defaultValue;
    const [draft, setDraft] = React.useState(String(effective));
    React.useEffect(() => {
        setDraft(String(effective));
    }, [effective]);
    return (
        <input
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
            className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs"
        />
    );
};

const QuestionModeTable: React.FC<{ block: any; hideMarks?: boolean; onChange: (block: any) => void }> = ({ block, hideMarks = false, onChange }) => {
    const rows: string[][] = (block.tableRows?.length ? block.tableRows : [['', ''], ['', '']]).map((row: string[]) => [...row]);
    const columns = Math.max(2, ...rows.map(row => row.length));
    const normalizedRows = rows.map(row => Array.from({ length: columns }, (_, index) => row[index] || ''));
    const rowMarks: string[] = block.rowMarks || normalizedRows.map(() => '');
    const widths: number[] = block.columnWidths || Array(columns).fill(Math.floor(100 / columns));
    const sep = block.tableSeparator === undefined ? ':' : String(block.tableSeparator || '');
    const updateCell = (r: number, c: number, value: string) => onChange({ ...block, tableRows: normalizedRows.map((row, ri) => row.map((cell, ci) => ri === r && ci === c ? value : cell)) });
    return (
        <div className="space-y-1.5 rounded-xl border border-slate-200 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={block.bordered !== false} onChange={e => onChange({ ...block, bordered: e.target.checked })} /> எல்லை கோடுகளைக் காட்டு</label>
                {columns === 2 && (
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                        இடைக் குறியீடு
                        <select value={sep} onChange={e => onChange({ ...block, tableSeparator: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs">
                            <option value="">மறை (None)</option>
                            <option value=":">:</option>
                            <option value="-">-</option>
                            <option value="=">=</option>
                            <option value="→">→</option>
                        </select>
                    </label>
                )}
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full table-fixed border-collapse"><tbody>{normalizedRows.map((row, ri) => <tr key={ri}>{row.map((cell, ci) => <React.Fragment key={ci}>{ci === 1 && columns === 2 && sep && <td className={`${block.bordered === false ? 'border-0' : 'border border-slate-300'} w-4 px-0.5 text-center font-bold text-slate-700 select-none`}>{sep}</td>}<td className={block.bordered === false ? 'border-0 p-1' : 'border border-slate-300 p-1'} style={{ width: `${widths[ci] || Math.floor(100 / columns)}%` }}><AutoGrowTextarea rows={1} value={cell} placeholder={ri === 0 ? `தலைப்பு ${ci + 1}` : 'உள்ளீடு'} onChange={e => updateCell(ri, ci, e.target.value)} className="w-full resize-none overflow-hidden rounded border border-slate-200 bg-white px-2 py-1 text-sm leading-snug font-['Times_New_Roman','TAU-Paalai',serif] outline-none focus:border-blue-400" /></td></React.Fragment>)}{!hideMarks && <td className="w-[82px] p-1"><input value={rowMarks[ri] ?? ''} placeholder="மதிப்பெண்" aria-label={`வரிசை ${ri + 1} மதிப்பெண்`} onChange={e => { const next = Array.from({ length: normalizedRows.length }, (_, index) => rowMarks[index] ?? ''); next[ri] = normalizeHalfMarkInput(e.target.value); onChange({ ...block, rowMarks: next }); }} className="w-full rounded border border-slate-200 px-1.5 py-1 text-center text-xs" /></td>}</tr>)}</tbody></table></div>
            <div className="grid grid-cols-2 gap-2">{Array.from({ length: columns }, (_, ci) => <label key={ci} className="text-[10px] text-slate-500">காலம் {ci + 1} (%)<ColumnWidthInput value={widths[ci]} defaultValue={Math.floor(100 / columns)} onCommit={val => { const next = Array.from({ length: columns }, (_, index) => widths[index] || Math.floor(100 / columns)); next[ci] = val; onChange({ ...block, columnWidths: next }); }} /></label>)}</div>
            <div className="flex flex-wrap gap-1.5"><button type="button" onClick={() => onChange({ ...block, tableRows: [...normalizedRows, Array.from({ length: columns }, () => '')], rowMarks: [...rowMarks, ''] })} className="rounded-md border px-2 py-1 text-xs font-semibold">+ வரிசை</button><button type="button" onClick={() => { onChange({ ...block, tableRows: normalizedRows.map(row => [...row, '']), columnWidths: [...widths, Math.floor(100 / (columns + 1))] }); }} className="rounded-md border px-2 py-1 text-xs font-semibold">+ நெடுவரிசை</button><button type="button" disabled={normalizedRows.length <= 1} onClick={() => onChange({ ...block, tableRows: normalizedRows.slice(0, -1), rowMarks: rowMarks.slice(0, -1) })} className="rounded-md border px-2 py-1 text-xs font-semibold disabled:opacity-50">கடைசி வரிசை</button></div>
        </div>
    );
};

const QuestionModeList: React.FC<{ block: any; hideMarks?: boolean; onChange: (block: any) => void }> = ({ block, hideMarks = false, onChange }) => {
    const items = block.items || [{ id: Math.random().toString(36).slice(2), text: '', marks: '' }];
    return (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-600">லிஸ்ட் வகை<select value={block.listStyle || 'ta'} onChange={e => onChange({ ...block, listStyle: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5"><option value="ta">அ)</option><option value="1">1)</option><option value="a">a)</option><option value="i">i)</option><option value="bullet">• Bullet</option><option value="none">None</option></select></label>
            {items.map((entry: any, index: number) => <div key={entry.id || index} className={`grid ${hideMarks ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[auto_minmax(0,1fr)_110px_auto]'} items-center gap-2`}><span className="text-xs font-bold text-slate-500">{index + 1}.</span><AutoGrowTextarea rows={1} value={entry.text || ''} placeholder={`லிஸ்ட் உருப்படி ${index + 1}`} onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, text: e.target.value } : value) })} className="min-w-0 resize-none overflow-hidden rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm leading-snug font-['Times_New_Roman','TAU-Paalai',serif]" />{!hideMarks && <input value={entry.marks ?? ''} placeholder="மதிப்பெண்" onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, marks: normalizeHalfMarkInput(e.target.value) } : value) })} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />}<button type="button" disabled={items.length <= 1} aria-label="லிஸ்ட் உருப்படியை நீக்கு" onClick={() => onChange({ ...block, items: items.filter((_: any, i: number) => i !== index) })} className="rounded p-1 text-slate-500 disabled:opacity-40"><Trash2 size={14}/></button></div>)}
            <button type="button" onClick={() => onChange({ ...block, items: [...items, { id: Math.random().toString(36).slice(2), text: '', marks: '' }] })} className="rounded-md border px-2.5 py-1.5 text-xs font-semibold">+ லிஸ்ட் உருப்படி சேர்</button>
        </div>
    );
};

const QuestionModeSplitList: React.FC<{ block: any; hideMarks?: boolean; onChange: (block: any) => void }> = ({ block, hideMarks = false, onChange }) => {
    const items = block.items || [{ id: Math.random().toString(36).slice(2), left: '', right: '', marks: '' }];
    const splitSep = String(block.splitSeparator || '');
    return (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">லிஸ்ட் வகை<select value={block.listStyle || 'ta'} onChange={e => onChange({ ...block, listStyle: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5"><option value="ta">அ)</option><option value="1">1)</option><option value="a">a)</option><option value="i">i)</option><option value="bullet">• Bullet</option><option value="none">None</option></select></label>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">இடைக் குறியீடு<select value={splitSep} onChange={e => onChange({ ...block, splitSeparator: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5"><option value="">None</option><option value=":">:</option><option value="-">-</option><option value="=">=</option><option value="→">→</option></select></label>
            </div>
            <div className={`grid ${hideMarks ? 'grid-cols-[1fr_1fr]' : 'grid-cols-[1fr_1fr_110px]'} gap-2 text-[10px] font-bold text-slate-500`}><span>ஸ்பிளிட் லிஸ்ட்</span><span></span>{!hideMarks && <span>ஒவ்வொரு வரிக்கும் மதிப்பெண்</span>}</div>
            {items.map((entry: any, index: number) => <div key={entry.id || index} className={`grid ${hideMarks ? (splitSep ? 'grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto]' : 'grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto]') : (splitSep ? 'grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_110px_auto]' : 'grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_110px_auto]')} items-center gap-2`}><span className="text-xs font-bold text-slate-500">{index + 1}.</span><AutoGrowTextarea rows={1} value={entry.left || ''} placeholder="இடது உரை" onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, left: e.target.value } : value) })} className="min-w-0 resize-none overflow-hidden rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm leading-snug font-['Times_New_Roman','TAU-Paalai',serif]" />{splitSep && <span className="px-1 text-center text-sm font-bold text-slate-600 select-none" aria-hidden="true">{splitSep}</span>}<AutoGrowTextarea rows={1} value={entry.right || ''} placeholder="வலது உரை" onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, right: e.target.value } : value) })} className="min-w-0 resize-none overflow-hidden rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm leading-snug font-['Times_New_Roman','TAU-Paalai',serif]" />{!hideMarks && <input value={entry.marks ?? ''} placeholder="மதிப்பெண்" aria-label={`வரிசை ${index + 1} மதிப்பெண்`} onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, marks: normalizeHalfMarkInput(e.target.value) } : value) })} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />}<button type="button" disabled={items.length <= 1} aria-label="ஸ்பிளிட் உருப்படியை நீக்கு" onClick={() => onChange({ ...block, items: items.filter((_: any, i: number) => i !== index) })} className="rounded p-1 text-slate-500 disabled:opacity-40"><Trash2 size={14}/></button></div>)}
            <button type="button" onClick={() => onChange({ ...block, items: [...items, { id: Math.random().toString(36).slice(2), left: '', right: '', marks: '' }] })} className="rounded-md border px-2.5 py-1.5 text-xs font-semibold">+ ஸ்பிளிட் லிஸ்ட் உருப்படி சேர்</button>
        </div>
    );
};

export default QuestionRow;
