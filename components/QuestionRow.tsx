import React, { useState, useEffect, useRef } from 'react';
import { Bold, Italic, Underline, List, ListOrdered, Image, Table as TableIcon, Columns, Plus, Trash2, Sparkles, Loader2 } from 'lucide-react';
import Swal from 'sweetalert2';
import SimpleRichTextEditor from './SimpleRichTextEditor';
import StructuredAnswerEditor from './StructuredAnswerEditor';
import { UniversalAnswerBuilder, convertAnswerBlocksToHtml, convertHtmlToAnswerBlocks, parseDisplayMark } from './UniversalAnswerBuilder';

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
import { Discourse, DiscourseScores, BlueprintItem, Unit, SubUnit, AnswerMark, ItemFormat, CognitiveProcess } from '../types';
import { generateAIAnswer as generateAIAnswerAPI } from '../services/db';
import StructuredQuestionEditor from './StructuredQuestionEditor';

const normalizeHalfMarkInput = (raw: string): string => {
    const trimmed = raw.trim();
    if (trimmed === '0.5' || trimmed === '.5' || trimmed === '1/2') return '½';
    const match = trimmed.match(/^([1-9]\d*)(?:\.5|1\/2)$/);
    if (match) return `${match[1]}½`;
    return raw;
};

export const QuestionRow = ({ item, index, qNumber, onUpdateItem, availableDiscourses, systemSettings, curriculum, section, sectionItems, isAdmin, activeEntryCategory, onChangeEntryCategory, desktopCombinedFlow = false }: any) => {
    const normalizeQuestionInput = (value: string) => value.replace(/௰/g, ')');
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
        if (content.type === 'multiple_choice') return content.multipleChoice?.prompt || '';
        return '';
    };
    const matchAnswerUpdates = (content: any, isOptionB: boolean) => {
        if (content?.type !== 'match_pairs' || !content.matchPairs) return null;
        const { leftItems = [], rightItems = [], answerMappings = [] } = content.matchPairs;
        const existingBlocks = (isOptionB ? item.answerBlocksB : item.answerBlocks) || [];
        const blocks = leftItems.flatMap((left: any, index: number) => {
            const mapping = answerMappings.find((entry: any) => entry.leftId === left.id);
            const rightIndex = rightItems.findIndex((right: any) => right.id === mapping?.rightId);
            if (rightIndex < 0) return [];
            const right = rightItems[rightIndex];
            const label = ['அ','ஆ','இ','ஈ','உ','ஊ','எ','ஏ','ஐ','ஒ','ஓ','ஔ'][rightIndex] || String(rightIndex + 1);
            const text = `${index + 1}. ${label}) ${right.text || ''}`.trim();
            const blockId = `match-answer-${isOptionB ? 'b-' : ''}${left.id}`;
            const prev = existingBlocks.find((entry: any) => entry.id === blockId || entry.id === `match-answer-${left.id}`);
            return [{
                id: blockId,
                type: 'paragraph',
                content: text,
                textAlign: 'left',
                ...(prev?.marks !== undefined ? { marks: prev.marks } : {}),
                ...(prev?.marksInput !== undefined ? { marksInput: prev.marksInput } : {}),
            }];
        });
        const html = convertAnswerBlocksToHtml(blocks);
        return isOptionB
            ? { answerBlocksB: blocks, answerTextB: html, structuredAnswersB: [], mobileAnswerModeB: 'paragraph', enableInputAnswerB: true, enableWriteContentB: true }
            : { answerBlocks: blocks, answerText: html, structuredAnswers: [], mobileAnswerMode: 'paragraph', enableInputAnswer: true, enableWriteContent: true };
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
        const existingBlocks = (optionB ? item.answerBlocksB : item.answerBlocks) || [];
        const answerBlocks = selected.map((option: any, index: number) => {
            const optionIndex = mc.options.findIndex((candidate: any) => candidate.id === option.id);
            const line = `${labels[optionIndex] || optionIndex + 1}) ${option.text || ''}`;
            const blockId = `mcq-answer-${optionB ? 'b-' : ''}${option.id || index}`;
            const prev = existingBlocks.find((entry: any) => entry.id === blockId);
            return {
                id: blockId,
                type: 'paragraph',
                content: line,
                textAlign: 'left',
                ...(prev?.marks !== undefined ? { marks: prev.marks } : {}),
                ...(prev?.marksInput !== undefined ? { marksInput: prev.marksInput } : {}),
            };
        });
        const answerHtml = convertAnswerBlocksToHtml(answerBlocks);
        return optionB
            ? { answerTextB: answerHtml, answerBlocksB: answerBlocks, structuredAnswersB: [], mobileAnswerModeB: 'paragraph', enableInputAnswerB: true, enableWriteContentB: true, mobileQuestionModeB: mc.selectionMode === 'multiple' ? 'choose_statements' : 'multiple_choice' }
            : { answerText: answerHtml, answerBlocks, structuredAnswers: [], mobileAnswerMode: 'paragraph', enableInputAnswer: true, enableWriteContent: true, mobileQuestionMode: mc.selectionMode === 'multiple' ? 'choose_statements' : 'multiple_choice' };
    };

    // Keep answer content in sync with structured questions that contain their
    // own answer key (word-sun blanks and profile-table values).
    const structuredAnswerUpdates = (content: any, optionB = false): Partial<BlueprintItem> => {
        const escapeHtml = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        if (content?.type === 'word_sun' && content.wordSun) {
            const answers = (content.wordSun.nodes || []).filter((node: any) => node.isBlank && String(node.text || '').trim());
            const labels = ['அ','ஆ','இ','ஈ','உ','ஊ','எ','ஏ','ஐ','ஒ','ஓ','ஔ'];
            const existingBlocks = (optionB ? item.answerBlocksB : item.answerBlocks) || [];
            const answerBlocks = answers.map((node: any, index: number) => {
                const blockId = `word-sun-answer-${optionB ? 'b-' : ''}${node.id || index}`;
                const prev = existingBlocks.find((entry: any) => entry.id === blockId);
                return {
                    id: blockId,
                    type: 'paragraph' as const,
                    content: `${labels[index] || index + 1}) ${node.text}`,
                    textAlign: 'left' as const,
                    ...(prev?.marks !== undefined ? { marks: prev.marks } : {}),
                    ...(prev?.marksInput !== undefined ? { marksInput: prev.marksInput } : {}),
                };
            });
            const answerHtml = convertAnswerBlocksToHtml(answerBlocks);
            return optionB
                ? { answerTextB: answerHtml, answerBlocksB: answerBlocks, structuredAnswersB: [], mobileAnswerModeB: 'paragraph', enableInputAnswerB: true, enableWriteContentB: true }
                : { answerText: answerHtml, answerBlocks, structuredAnswers: [], mobileAnswerMode: 'paragraph', enableInputAnswer: true, enableWriteContent: true };
        }
        if (content?.type === 'profile_table' && content.profileTable) {
            const rows = (content.profileTable.rows || []).map((row: any) => [String(row.label || ''), String(row.value || '')]);
            const existingBlocks = (optionB ? item.answerBlocksB : item.answerBlocks) || [];
            const existingTable = existingBlocks.find((entry: any) => entry.type === 'table');
            const rowMarks = rows.map((_: string[], idx: number) => existingTable?.rowMarks?.[idx] ?? '');
            const answerBlock = { id: `profile-answer-${optionB ? 'b-' : ''}${item.id}`, type: 'table' as const, tableRows: rows, rowMarks, bordered: content.profileTable.bordered !== false, columnWidths: [40, 60] };
            const answerHtml = `<table style="width:100%;border-collapse:collapse"><tbody>${rows.map((row: string[]) => `<tr><td style="border:1px solid #333;padding:4px">${escapeHtml(row[0])}</td><td style="border:1px solid #333;padding:4px">${escapeHtml(row[1])}</td></tr>`).join('')}</tbody></table>`;
            return optionB
                ? { answerTextB: answerHtml, answerBlocksB: [answerBlock], structuredAnswersB: [], mobileAnswerModeB: 'table', enableInputAnswerB: true, enableWriteContentB: true }
                : { answerText: answerHtml, answerBlocks: [answerBlock], structuredAnswers: [], mobileAnswerMode: 'table', enableInputAnswer: true, enableWriteContent: true };
        }
        return {};
    };
    const getQuestionFormatName = (code: 'SR1' | 'SR2', fallback: string) =>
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
            if (!isSR1 && !isSR2 && !isCRS1 && !isCRS2) {
                Swal.fire({
                    title: 'பொருந்தாது!',
                    text: `${marks} மதிப்பெண் பிரிவுக்கு MCI (SR1), MI (SR2), VSA (CRS1), SA (CRS2) மட்டுமே பொருந்தும்.`,
                    icon: 'error',
                    confirmButtonColor: '#4f46e5',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        } else if (marks >= 5) {
            if (isSR1 || isSR2 || isCRS1 || isCRS2) {
                Swal.fire({
                    title: 'பொருந்தாது!',
                    text: `${marks} மதிப்பெண் பிரிவுக்கு இந்த Item Format பொருந்தாது. CRL (Essay) இந்த பிரிவுக்கு பொருத்தமானது.`,
                    icon: 'warning',
                    confirmButtonColor: '#4f46e5',
                    confirmButtonText: 'சரி'
                });
                return;
            }
        }

        const formatField = optionB ? 'itemFormatB' : 'itemFormat';
        onUpdateItem(item.id, { [formatField]: val, ...formatQuestionContent(val, optionB) });
    };

    const renderTeacherQuestionMetadata = (optionB: boolean) => {
        const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
        const format = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
        const time = optionB ? (item.timeB ?? item.time) : item.time;
        const cognitive = optionB ? (item.cognitiveProcessB || item.cognitiveProcess) : item.cognitiveProcess;
        const discourseId = optionB ? item.discourseIdB : item.discourseId;
        const matchingDiscourses = availableDiscourses.filter((discourse: Discourse) => Number(discourse.marks) === Number(marks));
        const formatOptions = systemSettings.itemFormats.filter((entry: any) => {
            const code = String(entry.code).toUpperCase();
            if (marks <= 2) return ['SR1', 'SR2', 'CRS1'].includes(code);
            if (marks <= 4) return ['SR1', 'SR2', 'CRS1', 'CRS2'].includes(code);
            return !['SR1', 'SR2', 'CRS1', 'CRS2'].includes(code);
        });
        const setDiscourse = (id: string) => {
            const updates: Partial<BlueprintItem> = optionB
                ? { discourseIdB: id || undefined, enableDiscourseB: !!id, enableInputAnswerB: !!id || item.enableInputAnswerB }
                : { discourseId: id || undefined, enableDiscourse: !!id, enableInputAnswer: !!id || item.enableInputAnswer };
            if (id) Object.assign(updates, getDiscourseUpdates(id, optionB ? 'answerTextB' : 'answerText'));
            else if (optionB) updates.answerPromptB = '';
            else updates.answerPrompt = '';
            onUpdateItem(item.id, updates);
            if (optionB) setSelectedDiscourseIdB(id);
            else setSelectedDiscourseId(id);
        };
        const selectedDiscourse = Number(marks) >= 3 ? availableDiscourses.find((d: Discourse) => d.id === discourseId) : undefined;

        return (
            <>
            <div className="hidden lg:grid grid-cols-2 xl:grid-cols-5 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2 mb-2">
                <label className="min-w-0 flex flex-col gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                    <span>Type <span className="text-red-600">*</span></span>
                    <select value={format} onChange={e => handleFormatChange(e.target.value, optionB)} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-200">
                        {formatOptions.map((entry: any) => <option key={entry.code} value={entry.name}>{entry.name}</option>)}
                    </select>
                </label>
                <div className="flex flex-col gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                    <span>Mark 🔒</span>
                    <div className="rounded-lg border border-slate-200 bg-slate-100 px-2 py-1.5 text-xs font-bold text-slate-700 normal-case tracking-normal">{formatMarks(marks)} மதிப்பெண்</div>
                </div>
                <label className="min-w-0 flex flex-col gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                    <span>Time (நிமி.) <span className="text-red-600">*</span></span>
                    <input type="number" min={1} max={180} value={time || ''} placeholder="நிமிடம்" onChange={e => onUpdateItem(item.id, optionB ? 'timeB' : 'time', e.target.value ? Math.max(1, Number(e.target.value)) : undefined)} className="w-full border border-slate-200 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-200" />
                </label>
                {Number(marks) >= 3 && Number(marks) <= 6 && <label className="min-w-0 flex flex-col gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                    <span>Discourse / Rubrics <span className="text-red-600">*</span></span>
                    <select value={discourseId || ''} disabled={matchingDiscourses.length === 0} onChange={e => setDiscourse(e.target.value)} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 normal-case tracking-normal disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-200">
                        <option value="">Discourse தேர்வு</option>{matchingDiscourses.map((discourse: Discourse) => <option key={discourse.id} value={discourse.id}>{discourse.name}</option>)}
                    </select>
                </label>}
                <label className="min-w-0 flex flex-col gap-1 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                    <span>Cognitive <span className="text-red-600">*</span></span>
                    <select value={cognitive} onChange={e => onUpdateItem(item.id, optionB ? 'cognitiveProcessB' : 'cognitiveProcess', e.target.value)} className="w-full min-w-0 border border-slate-200 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-blue-200">
                        {cognitiveProcessOptions.map(process => <option key={process.code} value={process.value}>{process.code} — {process.label}</option>)}
                    </select>
                </label>
                {Number(marks) >= 3 && Number(marks) <= 6 && matchingDiscourses.length === 0 && <p className="xl:col-span-5 text-[11px] text-amber-700">{marks} மதிப்பெண்ணுக்கான Discourse / Rubrics இல்லை.</p>}
            </div>
            {selectedDiscourse && selectedDiscourse.rubrics?.length > 0 && (
                <div className="hidden lg:block mb-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-2">
                    <div className="mb-1 text-xs font-bold text-indigo-800">மதிப்பீட்டுக் குறிப்புகள் · {selectedDiscourse.name}</div>
                    <div className="space-y-1">
                        {selectedDiscourse.rubrics.map((r, rIdx) => (
                            <div key={`${r.point}-${rIdx}`} className="flex items-center justify-between text-xs text-slate-700">
                                <span>{r.point}</span>
                                <span className="font-bold text-indigo-700 font-mono">{formatMarks(r.marks)}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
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
    const questionModeHtml = (mode: QuestionContentMode, block: any, prompt = '') => {
        const markText = (value: unknown) => formatModeMark(value);
        const markSpan = (value: unknown) => {
            const m = markText(value);
            return m ? `<div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;padding-right:4px;white-space:nowrap;">${escapeModeHtml(m)}</div>` : '';
        };
        if (mode === 'table') {
            const rows: string[][] = block?.tableRows || [['', ''], ['', '']];
            const columns = Math.max(1, ...rows.map(row => row.length));
            const table = `<table style="width:100%;border-collapse:collapse"><tbody>${rows.map((row, ri) => `<tr>${Array.from({ length: columns }, (_, ci) => `<td style="${block.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:${block.columnWidths?.[ci] || Math.floor(100 / columns)}%;padding:4px">${escapeModeHtml(row[ci] || '').replace(/\n/g, '<br/>')}</td>`).join('')}<td class="english-font rubric-mark" style="${block.bordered === false ? 'border:0;' : 'border:1px solid #333;'}width:10%;padding:4px;text-align:right;white-space:nowrap;font-weight:bold;">${escapeModeHtml(markText(block.rowMarks?.[ri]))}</td></tr>`).join('')}</tbody></table>`;
            return `${prompt ? `<p>${prompt}</p>` : ''}${table}`;
        }
        if (mode === 'list') {
            const style = block?.listStyle || 'ta';
            const entries = block?.items || [];
            const getMarker = (index: number) => ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'][index] || String(index + 1);
            if (style === 'bullet' || style === 'a' || style === 'i') {
                const listRows = entries.map((entry: any) => {
                    const m = markSpan(entry.marks);
                    return `<li style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;width:100%;"><span style="flex:1;min-width:0;">${escapeModeHtml(entry.text)}</span>${m}</li>`;
                }).join('');
                const html = style === 'bullet' ? `<ul>${listRows}</ul>` : `<ol type="${style}">${listRows}</ol>`;
                return `${prompt ? `<p>${prompt}</p>` : ''}${html}`;
            }
            const rows = entries.map((entry: any, index: number) => {
                const marker = style === 'ta' ? `<span style="display:inline-block;min-width:10mm;flex-shrink:0;">${getMarker(index)})</span>` : '';
                const m = markSpan(entry.marks);
                return `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;margin:3px 0;width:100%;"><div style="display:flex;align-items:flex-start;gap:6px;flex:1;min-width:0;">${marker}<span style="flex:1;min-width:0;">${escapeModeHtml(entry.text)}</span></div>${m}</div>`;
            }).join('');
            return `${prompt ? `<p>${prompt}</p>` : ''}<div>${rows}</div>`;
        }
        if (mode === 'split_list') {
            const getMarker = (index: number) => ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'][index] || String(index + 1);
            const rows = (block?.items || []).map((entry: any, index: number) => `<tr><td style="padding:3px;white-space:nowrap">${getMarker(index)})</td><td style="padding:3px">${escapeModeHtml(entry.left)}</td><td style="padding:3px">${escapeModeHtml(entry.right)}</td><td class="english-font rubric-mark" style="padding:3px;text-align:right;white-space:nowrap;font-weight:bold;">${escapeModeHtml(markText(entry.marks))}</td></tr>`).join('');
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
    const readPlainText = (value?: string) => (value || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim();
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
        const html = `${titleHtml}${questionModeHtml(mode, nextBlock, '')}`;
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
        const prompt = isAnswer
            ? mode === 'paragraph' ? block.content || (optionB ? item.answerTextB : item.answerText) || '' : ''
            : optionB ? (item.questionPromptB ?? readPlainText(item.questionTextB)) : (item.questionPrompt ?? readPlainText(item.questionText));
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
        const hideShortMarkTools = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) <= 2;
        const marksForEditor = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion);
        const showInlineAnswerTitle = isAnswer && !(marksForEditor >= 3 && marksForEditor <= 6);
        return (
            <div className="space-y-2">
                {showInlineAnswerTitle && <div>
                    <input id={`answer-title-${item.id}-${optionB ? 'b' : 'a'}`} type="text" value={block.title || ''} onChange={event => {
                        if (paragraphAnswerBlocks.length > 1) {
                            const updated = paragraphAnswerBlocks.map((entry: any, idx: number) => idx === 0 ? { ...entry, title: event.target.value } : entry);
                            saveParagraphBlocks(updated);
                        } else {
                            save(mode, prompt, { ...block, title: event.target.value });
                        }
                    }} placeholder="விடைத் தலைப்பு (தேவைப்பட்டால்)" className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-200" />
                </div>}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="text-[11px] font-extrabold text-slate-600">{isAnswer ? 'விடை வடிவம்' : 'வினா வடிவம்'}</span>
                    <div className="flex gap-1 rounded-lg bg-slate-200/70 p-0.5" role="group" aria-label={isAnswer ? 'விடை வடிவம்' : 'வினா வடிவம்'}>
                        {modes.map(([value, title, icon]) => <button key={value} type="button" title={title} aria-label={title} aria-pressed={mode === value} onClick={() => save(value)} className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors ${mode === value ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:bg-white/70'}`}>{icon}{value === 'paragraph' ? 'பத்தி' : value === 'table' ? null : value === 'list' ? null : null}</button>)}
                    </div>
                </div>
                {(!isAnswer || mode === 'paragraph') && <div>
                    {isAnswer && mode === 'paragraph' && paragraphAnswerBlocks.length > 1 ? <div className="space-y-2">
                        {paragraphAnswerBlocks.map((pBlock: any, pIdx: number) => (
                            <div key={pBlock.id || pIdx} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-2">
                                <div className="min-w-0 flex-1">
                                    <SimpleRichTextEditor
                                        autoGrow
                                        hideAIButtons={hideShortMarkTools}
                                        hideFormatButton={hideShortMarkTools}
                                        value={pBlock.content || ''}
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
                {mode === 'table' && <QuestionModeTable block={block} onChange={next => save(mode, prompt, next)} />}
                {mode === 'list' && <QuestionModeList block={block} onChange={next => save(mode, prompt, next)} />}
                {mode === 'split_list' && <QuestionModeSplitList block={block} onChange={next => save(mode, prompt, next)} />}
            </div>
        );
    };

    return (
        <div className="border rounded-lg bg-white shadow-sm hover:shadow-md transition-shadow">
            {/* Header / Metadata Row */}
            <div className={`bg-gray-50 p-2 md:p-3 border-b flex flex-col md:flex-row gap-3 md:gap-4 items-start md:items-center justify-between rounded-t-lg ${!isAdmin ? 'lg:hidden' : ''}`}>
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
                    {item.marksPerQuestion >= 3 && item.marksPerQuestion <= 6 && (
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

            {!isAdmin && (
                <div className="hidden lg:flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-3 py-2">
                    <div className="flex items-center gap-2">
                        <span className="flex h-7 min-w-7 items-center justify-center rounded-lg bg-blue-600 px-2 text-xs font-black text-white">{qNumber || `Q${index + 1}`}</span>
                        <div className="text-sm font-bold text-slate-900">{item.hasInternalChoice ? 'வினா A / B' : `வினா ${qNumber || index + 1}`}</div>
                    </div>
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
                <div className={`flex border-b mb-2.5 ${desktopCombinedFlow ? 'lg:hidden' : ''}`}>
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
                        <div className={`animate-fade-in space-y-2.5 ${desktopCombinedFlow && activeTab !== 'question' ? 'hidden lg:block' : ''}`}>
                            {/* Option A (Default) */}
                            <div>
                                {item.hasInternalChoice && <div className="tamil-font font-bold text-red-600 mb-1">ஏதேனும் ஒன்றிற்கு விடையளிக்கவும்</div>}
                                {item.hasInternalChoice && <div className="tamil-font font-bold text-blue-600 mb-1">(அ) வினா</div>}

                                {!isAdmin && renderTeacherQuestionMetadata(false)}
                                
                                <div className={!isAdmin ? 'lg:hidden' : ''}>
                                <StructuredQuestionEditor item={item} contentValue={item.questionContent || formatQuestionContent(item.itemFormat, false).questionContent as any} onTypeChange={setEditorContentType} onChange={content => handleStructuredQuestionChange(content, false)} />
                                {editorContentType === 'text' && (!item.questionContent || item.questionContent.type === 'text') && questionMode === 'content' ? (
                                    <SimpleRichTextEditor
                                        autoGrow
                                        hideAIButtons={Number(item.marksPerQuestion) <= 2}
                                        hideFormatButton={Number(item.marksPerQuestion) <= 2}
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
                                {!isAdmin && <div className="hidden lg:block space-y-3">
                                    {isMatchingFormat(false) && (
                                        <label className="block text-xs font-bold text-slate-600">
                                            வினா அமைப்பு (MI)
                                            <select
                                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                                                value={item.questionContent?.type === 'multiple_choice' ? 'choose_statements' : 'match_pairs'}
                                                onChange={e => {
                                                    if (e.target.value === 'choose_statements') {
                                                        const mc = item.questionContent?.type === 'multiple_choice' && item.questionContent.multipleChoice
                                                            ? { ...item.questionContent.multipleChoice, selectionMode: 'multiple' as const, optionsPerLine: 1 as const }
                                                            : { prompt: readPlainText(item.questionText), options: Array.from({ length: 4 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), correctOptionId: '', correctOptionIds: [], selectionMode: 'multiple' as const, optionsPerLine: 1 as const };
                                                        handleStructuredQuestionChange({ type: 'multiple_choice', multipleChoice: mc }, false);
                                                    } else {
                                                        const mp = item.questionContent?.type === 'match_pairs' && item.questionContent.matchPairs
                                                            ? item.questionContent.matchPairs
                                                            : { prompt: readPlainText(item.questionText), leftTitle: '', rightTitle: '', leftItems: Array.from({ length: 2 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), rightItems: Array.from({ length: 2 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), answerMappings: [] };
                                                        handleStructuredQuestionChange({ type: 'match_pairs', matchPairs: mp }, false);
                                                    }
                                                }}
                                            >
                                                <option value="match_pairs">பொருத்துக (Matching)</option>
                                                <option value="choose_statements">ஒன்றுக்கு மேற்பட்ட சரியான கூற்றுகள் (MI)</option>
                                            </select>
                                        </label>
                                    )}
                                    {isChoiceFormat(false) || isMatchingFormat(false) ? (
                                        <StructuredQuestionEditor item={item} contentValue={item.questionContent || formatQuestionContent(item.itemFormat, false).questionContent as any} lockType onChange={content => handleStructuredQuestionChange(content, false)} />
                                    ) : (
                                        <>
                                            {renderMobileModeEditor(false)}
                                            {Number(item.marksPerQuestion) <= 2 && (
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
                                                        className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
                                                    />
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>}
                            </div>

                            {item.hasInternalChoice && (
                                <div className="tamil-font font-bold text-purple-600 flex items-center gap-2">
                                    <span className="bg-purple-600 text-white px-1.5 py-0.5 rounded text-[10px]">அல்லது</span>
                                </div>
                            )}

                            {/* Option B (If Enabled) */}
                            {item.hasInternalChoice && (
                                <div className="border-t pt-1 bg-purple-50/20 p-2 md:p-4 rounded-lg border border-purple-100">
                                    {!isAdmin && <div className="hidden lg:block tamil-font font-bold text-purple-700 mb-2">(ஆ) வினா</div>}
                                    <div className={`flex flex-wrap justify-between items-center mb-3 gap-2 ${!isAdmin ? 'lg:hidden' : ''}`}>
                                        <div className="flex items-center gap-4">
                                            <div className="tamil-font font-bold text-blue-600 mb-1"> (ஆ) வினா </div>
                                            
                                            <div className="flex gap-2">
                                                <select
                                                    className="border rounded px-2 py-0.5 text-[10px] bg-white focus:ring-2 focus:ring-blue-100 outline-none"
                                                    value={item.knowledgeLevelB || item.knowledgeLevel}
                                                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onUpdateItem(item.id, 'knowledgeLevelB', e.target.value)}
                                                >
                                                    {systemSettings.knowledgeLevels.map((k: any) => <option key={k.code} value={k.name}>{k.name}</option>)}
                                                </select>

                                                <select
                                                    className="border rounded px-2 py-0.5 text-[10px] bg-white focus:ring-2 focus:ring-blue-100 outline-none"
                                                    value={item.cognitiveProcessB || item.cognitiveProcess}
                                                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onUpdateItem(item.id, 'cognitiveProcessB', e.target.value)}
                                                >
                                                    {cognitiveProcessOptions.map(process => <option key={process.code} value={process.value}>{process.code} — {process.label}</option>)}
                                                </select>

                                                <select
                                                    className="border rounded px-2 py-0.5 text-[10px] bg-white focus:ring-2 focus:ring-blue-100 outline-none"
                                                    value={item.itemFormatB || item.itemFormat}
                                                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) => handleFormatChange(e.target.value, true)}
                                                >
                                                    {systemSettings.itemFormats
                                                        .filter((f: any) => {
                                                            const code = f.code.toUpperCase();
                                                            const marks = item.marksPerQuestionB ?? item.marksPerQuestion;
                                                            if (marks === 1) return ['SR1', 'SR2', 'CRS1'].includes(code);
                                                            if (marks === 2) return ['SR1', 'SR2', 'CRS1'].includes(code);
                                                            if (marks === 3 || marks === 4) return ['SR1', 'SR2', 'CRS1', 'CRS2'].includes(code);
                                                            if (marks >= 5) return !['SR1', 'SR2', 'CRS1', 'CRS2'].includes(code);
                                                            return true;
                                                        })
                                                        .map((f: any) => <option key={f.code} value={f.name}>{f.name}</option>)}
                                                </select>
                                                {(item.marksPerQuestionB ?? item.marksPerQuestion) >= 3 && (item.marksPerQuestionB ?? item.marksPerQuestion) <= 6 && (
                                                    <select
                                                        aria-label="Discourse for (ஆ) question"
                                                        title="(ஆ) வினாவிற்கான Discourse"
                                                        className="border-2 border-purple-200 rounded px-2 py-0.5 text-[10px] bg-white focus:border-purple-400 focus:ring-2 focus:ring-purple-100 outline-none"
                                                        value={item.discourseIdB || ''}
                                                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                                                            const id = e.target.value;
                                                            setSelectedDiscourseIdB(id);
                                                            const updates: Partial<BlueprintItem> = { discourseIdB: id, enableDiscourseB: !!id };
                                                            if (id) Object.assign(updates, getDiscourseUpdates(id, 'answerTextB'));
                                                            else updates.answerPromptB = '';
                                                            onUpdateItem(item.id, updates);
                                                        }}
                                                    >
                                                        <option value="">Discourse B: None</option>
                                                        {availableDiscourses.filter((discourse: Discourse) => Number(discourse.marks) === Number(item.marksPerQuestionB ?? item.marksPerQuestion)).map((discourse: Discourse) => (
                                                            <option key={discourse.id} value={discourse.id}>{discourse.name}</option>
                                                        ))}
                                                    </select>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {!isAdmin && renderTeacherQuestionMetadata(true)}
                                    
                                    <div className={!isAdmin ? 'lg:hidden' : ''}>
                                    <StructuredQuestionEditor item={item} contentValue={item.questionContentB || formatQuestionContent(item.itemFormatB || item.itemFormat, true).questionContentB as any || { type: 'text' }} onChange={content => handleStructuredQuestionChange(content, true)} />
                                    {(!item.questionContentB || item.questionContentB.type === 'text') && questionModeB === 'content' ? (
                                        <SimpleRichTextEditor
                                            autoGrow
                                            hideAIButtons={Number(item.marksPerQuestionB ?? item.marksPerQuestion) <= 2}
                                            hideFormatButton={Number(item.marksPerQuestionB ?? item.marksPerQuestion) <= 2}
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
                                    {!isAdmin && <div className="hidden lg:block space-y-3">
                                        {isMatchingFormat(true) && (
                                            <label className="block text-xs font-bold text-slate-600">
                                                வினா அமைப்பு (MI - B)
                                                <select
                                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                                                    value={item.questionContentB?.type === 'multiple_choice' ? 'choose_statements' : 'match_pairs'}
                                                    onChange={e => {
                                                        if (e.target.value === 'choose_statements') {
                                                            const mc = item.questionContentB?.type === 'multiple_choice' && item.questionContentB.multipleChoice
                                                                ? { ...item.questionContentB.multipleChoice, selectionMode: 'multiple' as const, optionsPerLine: 1 as const }
                                                                : { prompt: readPlainText(item.questionTextB), options: Array.from({ length: 4 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), correctOptionId: '', correctOptionIds: [], selectionMode: 'multiple' as const, optionsPerLine: 1 as const };
                                                            handleStructuredQuestionChange({ type: 'multiple_choice', multipleChoice: mc }, true);
                                                        } else {
                                                            const mp = item.questionContentB?.type === 'match_pairs' && item.questionContentB.matchPairs
                                                                ? item.questionContentB.matchPairs
                                                                : { prompt: readPlainText(item.questionTextB), leftTitle: '', rightTitle: '', leftItems: Array.from({ length: 2 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), rightItems: Array.from({ length: 2 }, () => ({ id: Math.random().toString(36).slice(2, 11), text: '' })), answerMappings: [] };
                                                            handleStructuredQuestionChange({ type: 'match_pairs', matchPairs: mp }, true);
                                                        }
                                                    }}
                                                >
                                                    <option value="match_pairs">பொருத்துக (Matching)</option>
                                                    <option value="choose_statements">ஒன்றுக்கு மேற்பட்ட சரியான கூற்றுகள் (MI)</option>
                                                </select>
                                            </label>
                                        )}
                                        {isChoiceFormat(true) || isMatchingFormat(true) ? <StructuredQuestionEditor item={item} contentValue={item.questionContentB || formatQuestionContent(item.itemFormatB || item.itemFormat, true).questionContentB as any} lockType onChange={content => handleStructuredQuestionChange(content, true)} /> : renderMobileModeEditor(true)}
                                    </div>}
                                </div>
                            )}
                        </div>
                    )}

                    {(activeTab === 'answer' || desktopCombinedFlow) && (
                        <div ref={answerPanelRef} className={`animate-fade-in space-y-3 lg:space-y-2 scroll-mt-4 ${desktopCombinedFlow && activeTab !== 'answer' ? 'hidden lg:block' : ''}`}>
                            {item.hasInternalChoice && (
                                <div className="hidden lg:flex items-center gap-2 border-b border-slate-200 pb-2" role="tablist" aria-label="விடை தேர்வு">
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
                            {/* Option A Answer */}
                            <div className={`space-y-2 ${item.hasInternalChoice && activeAnswerOption === 'B' ? 'lg:hidden' : ''}`}>

                                {/* Universal Answer Builder A */}
                                {(() => {
                                    const marksA = Number(item.marksPerQuestion);
                                    const isThreeToSixA = marksA >= 3 && marksA <= 6;
                                    const isEnabledA = isThreeToSixA ? !!item.enableWriteContent : item.enableInputAnswer !== false;
                                    const isTitleFilledA = !isThreeToSixA || !!(item.answerPrompt && item.answerPrompt.trim());
                                    return (
                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center pr-1">
                                                <label className="flex items-center gap-2 cursor-pointer group">
                                                    <input 
                                                        type="checkbox" 
                                                        className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                                        checked={isEnabledA}
                                                        onChange={(e) => onUpdateItem(item.id, isThreeToSixA ? 'enableWriteContent' : 'enableInputAnswer', e.target.checked)}
                                                    />
                                                    <span className="text-[11px] font-extrabold text-blue-700 pl-0.5">{isThreeToSixA ? 'விடை வடிவம்' : 'Answer Key Content'}</span>
                                                </label>
                                            </div>
                                            {isEnabledA && (
                                                <div className={isThreeToSixA ? 'rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 space-y-2' : ''}>
                                                    {isThreeToSixA && (
                                                        <label className="block">
                                                            <span className="block text-[10px] font-bold text-slate-600 mb-1">விடைத் தலைப்பு <span className="text-red-600">*</span></span>
                                                            <input
                                                                type="text"
                                                                value={item.answerPrompt || ''}
                                                                onChange={(e) => onUpdateItem(item.id, 'answerPrompt', e.target.value)}
                                                                placeholder="விடைத் தலைப்பு"
                                                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-200"
                                                            />
                                                        </label>
                                                    )}
                                                    <div className={!isTitleFilledA ? 'pointer-events-none opacity-50 select-none' : ''} aria-disabled={!isTitleFilledA}>
                                                        <div className={!isAdmin ? 'lg:hidden' : ''}>
                                                        <UniversalAnswerBuilder
                                                            key={`answer-key-a-${item.id}`}
                                                            showMarks={true}
                                                            blocks={getInitialBlocks(item.answerBlocks, item.answerText, item.structuredAnswers, item.enableInputAnswer)}
                                                            onChange={(blocks) => {
                                                                if (!isTitleFilledA) return;
                                                                onUpdateItem(item.id, {
                                                                    answerBlocks: blocks,
                                                                    enableWriteContent: true,
                                                                    answerText: convertAnswerBlocksToHtml(blocks)
                                                                });
                                                            }}
                                                        />
                                                        </div>
                                                        {!isAdmin && <div className="hidden lg:block">{renderMobileModeEditor(false, true)}</div>}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}

                                {/* Further Information A */}
                                <div className="mt-2 pt-2 border-t border-gray-100">
                                    <label className="flex items-center gap-2 cursor-pointer group mb-2">
                                        <input 
                                            type="checkbox" 
                                            className="w-4 h-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                                            checked={!!item.enableFurtherInfo}
                                            onChange={(e) => onUpdateItem(item.id, 'enableFurtherInfo', e.target.checked)}
                                        />
                                        <span className="text-[11px] md:text-xs font-bold text-gray-700 group-hover:text-purple-600 transition-colors uppercase tracking-wider">Further Information</span>
                                    </label>
                                    
                                    {item.enableFurtherInfo && (
                                        <div className="space-y-2 animate-slide-up">
                                            <UniversalAnswerBuilder
                                                key={`further-info-a-${item.id}`}
                                                showMarks={false}
                                                blocks={item.furtherInfoBlocks && item.furtherInfoBlocks.length > 0 
                                                    ? item.furtherInfoBlocks 
                                                    : (item.furtherInfo ? convertHtmlToAnswerBlocks(item.furtherInfo, "Type your content here...") : [])}
                                                onChange={(blocks) => {
                                                    onUpdateItem(item.id, {
                                                        furtherInfoBlocks: blocks,
                                                        furtherInfo: convertAnswerBlocksToHtml(blocks)
                                                    });
                                                }}
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Option B Answer */}
                            {item.hasInternalChoice && (
                                <div className={`space-y-2 pt-2 border-t font-sans mt-2 ${activeAnswerOption === 'A' ? 'lg:hidden' : ''}`}>

                                    {/* Universal Answer Builder B */}
                                    {(() => {
                                        const marksB = Number(item.marksPerQuestionB ?? item.marksPerQuestion);
                                        const isThreeToSixB = marksB >= 3 && marksB <= 6;
                                        const isEnabledB = isThreeToSixB ? !!item.enableWriteContentB : item.enableInputAnswerB !== false;
                                        const isTitleFilledB = !isThreeToSixB || !!(item.answerPromptB && item.answerPromptB.trim());
                                        return (
                                            <div className="space-y-2">
                                                <div className="flex justify-between items-center pr-1">
                                                    <label className="flex items-center gap-2 cursor-pointer group">
                                                        <input 
                                                            type="checkbox" 
                                                            className="w-4 h-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                                                            checked={isEnabledB}
                                                            onChange={(e) => onUpdateItem(item.id, isThreeToSixB ? 'enableWriteContentB' : 'enableInputAnswerB', e.target.checked)}
                                                        />
                                                        <span className="text-[11px] font-extrabold text-purple-700 pl-0.5">{isThreeToSixB ? 'விடை வடிவம் (B)' : 'Answer Key Content (B)'}</span>
                                                    </label>
                                                </div>
                                                {isEnabledB && (
                                                    <div className={isThreeToSixB ? 'rounded-xl border border-purple-200 bg-purple-50/40 p-2.5 space-y-2' : ''}>
                                                        {isThreeToSixB && (
                                                            <label className="block">
                                                                <span className="block text-[10px] font-bold text-slate-600 mb-1">விடைத் தலைப்பு <span className="text-red-600">*</span></span>
                                                                <input
                                                                    type="text"
                                                                    value={item.answerPromptB || ''}
                                                                    onChange={(e) => onUpdateItem(item.id, 'answerPromptB', e.target.value)}
                                                                    placeholder="விடைத் தலைப்பு"
                                                                    className="w-full rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-200"
                                                                />
                                                            </label>
                                                        )}
                                                        <div className={!isTitleFilledB ? 'pointer-events-none opacity-50 select-none' : ''} aria-disabled={!isTitleFilledB}>
                                                            <div className={!isAdmin ? 'lg:hidden' : ''}>
                                                            <UniversalAnswerBuilder
                                                                key={`answer-key-b-${item.id}`}
                                                                showMarks={true}
                                                                blocks={getInitialBlocks(item.answerBlocksB, item.answerTextB, item.structuredAnswersB, item.enableInputAnswerB)}
                                                                onChange={(blocks) => {
                                                                    if (!isTitleFilledB) return;
                                                                    onUpdateItem(item.id, {
                                                                        answerBlocksB: blocks,
                                                                        enableWriteContentB: true,
                                                                        answerTextB: convertAnswerBlocksToHtml(blocks)
                                                                    });
                                                                }}
                                                            />
                                                            </div>
                                                            {!isAdmin && <div className="hidden lg:block">{renderMobileModeEditor(true, true)}</div>}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    {/* Further Information B */}
                                    <div className="mt-2 pt-2 border-t border-gray-100">
                                        <label className="flex items-center gap-2 cursor-pointer group mb-2">
                                            <input 
                                                type="checkbox" 
                                                className="w-4 h-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                                                checked={!!item.enableFurtherInfoB}
                                                onChange={(e) => onUpdateItem(item.id, 'enableFurtherInfoB', e.target.checked)}
                                            />
                                            <span className="text-[11px] md:text-xs font-bold text-gray-700 group-hover:text-purple-600 transition-colors uppercase tracking-wider">Further Information (B)</span>
                                        </label>
                                        
                                        {item.enableFurtherInfoB && (
                                            <div className="space-y-2 animate-slide-up">
                                                <UniversalAnswerBuilder
                                                    key={`further-info-b-${item.id}`}
                                                    showMarks={false}
                                                    blocks={item.furtherInfoBlocksB && item.furtherInfoBlocksB.length > 0 
                                                        ? item.furtherInfoBlocksB 
                                                        : (item.furtherInfoB ? convertHtmlToAnswerBlocks(item.furtherInfoB, "Type your content here...") : [])}
                                                    onChange={(blocks) => {
                                                        onUpdateItem(item.id, {
                                                            furtherInfoBlocksB: blocks,
                                                            furtherInfoB: convertAnswerBlocksToHtml(blocks)
                                                        });
                                                    }}
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Final Question Mark display */}
                            <div className="flex items-center gap-2 text-xs font-bold text-gray-700 mt-2.5 border-t border-slate-100 pt-2 font-sans select-none no-print">
                                <span>Question Mark :</span>
                                <span className="text-blue-700 font-extrabold font-mono text-sm">[ {formatMarks(item.marksPerQuestion)} ]</span>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

const QuestionModeTable: React.FC<{ block: any; onChange: (block: any) => void }> = ({ block, onChange }) => {
    const rows: string[][] = (block.tableRows?.length ? block.tableRows : [['', ''], ['', '']]).map((row: string[]) => [...row]);
    const columns = Math.max(2, ...rows.map(row => row.length));
    const normalizedRows = rows.map(row => Array.from({ length: columns }, (_, index) => row[index] || ''));
    const rowMarks: string[] = block.rowMarks || normalizedRows.map(() => '');
    const widths: number[] = block.columnWidths || Array(columns).fill(Math.floor(100 / columns));
    const updateCell = (r: number, c: number, value: string) => onChange({ ...block, tableRows: normalizedRows.map((row, ri) => row.map((cell, ci) => ri === r && ci === c ? value : cell)) });
    return (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={block.bordered !== false} onChange={e => onChange({ ...block, bordered: e.target.checked })} /> எல்லை கோடுகளைக் காட்டு</label>
            <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full table-fixed border-collapse"><tbody>{normalizedRows.map((row, ri) => <tr key={ri}>{row.map((cell, ci) => <td key={ci} className={block.bordered === false ? 'border-0 p-1' : 'border border-slate-300 p-1'} style={{ width: `${widths[ci] || Math.floor(100 / columns)}%` }}><textarea rows={2} value={cell} placeholder={ri === 0 ? `தலைப்பு ${ci + 1}` : 'உள்ளீடு'} onChange={e => updateCell(ri, ci, e.target.value)} className="w-full resize-y rounded border border-slate-200 bg-white p-2 text-sm outline-none focus:border-blue-400" /></td>)}<td className="w-[100px] p-1"><input value={rowMarks[ri] ?? ''} placeholder="மதிப்பெண்" aria-label={`வரிசை ${ri + 1} மதிப்பெண்`} onChange={e => { const next = Array.from({ length: normalizedRows.length }, (_, index) => rowMarks[index] ?? ''); next[ri] = normalizeHalfMarkInput(e.target.value); onChange({ ...block, rowMarks: next }); }} className="w-full rounded border border-slate-200 p-2 text-xs" /></td></tr>)}</tbody></table></div>
            <div className="grid grid-cols-2 gap-2">{Array.from({ length: columns }, (_, ci) => <label key={ci} className="text-[10px] text-slate-500">காலம் {ci + 1} (%)<input type="number" min={5} max={95} value={widths[ci] || Math.floor(100 / columns)} onChange={e => { const next = Array.from({ length: columns }, (_, index) => widths[index] || Math.floor(100 / columns)); next[ci] = Math.max(5, Math.min(95, Number(e.target.value) || 5)); onChange({ ...block, columnWidths: next }); }} className="mt-1 w-full rounded border border-slate-200 p-1.5 text-xs" /></label>)}</div>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => onChange({ ...block, tableRows: [...normalizedRows, Array.from({ length: columns }, () => '')], rowMarks: [...rowMarks, ''] })} className="rounded-md border px-2.5 py-1.5 text-xs font-semibold">+ வரிசை</button><button type="button" onClick={() => { onChange({ ...block, tableRows: normalizedRows.map(row => [...row, '']), columnWidths: [...widths, Math.floor(100 / (columns + 1))] }); }} className="rounded-md border px-2.5 py-1.5 text-xs font-semibold">+ நெடுவரிசை</button><button type="button" disabled={normalizedRows.length <= 1} onClick={() => onChange({ ...block, tableRows: normalizedRows.slice(0, -1), rowMarks: rowMarks.slice(0, -1) })} className="rounded-md border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50">கடைசி வரிசை</button></div>
        </div>
    );
};

const QuestionModeList: React.FC<{ block: any; onChange: (block: any) => void }> = ({ block, onChange }) => {
    const items = block.items || [{ id: Math.random().toString(36).slice(2), text: '', marks: '' }];
    return (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-600">லிஸ்ட் வகை<select value={block.listStyle || 'ta'} onChange={e => onChange({ ...block, listStyle: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5"><option value="ta">அ)</option><option value="a">a)</option><option value="i">i)</option><option value="bullet">• Bullet</option><option value="none">None</option></select></label>
            {items.map((entry: any, index: number) => <div key={entry.id || index} className="grid grid-cols-[auto_minmax(0,1fr)_110px_auto] items-center gap-2"><span className="text-xs font-bold text-slate-500">{index + 1}.</span><input value={entry.text || ''} placeholder={`லிஸ்ட் உருப்படி ${index + 1}`} onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, text: e.target.value } : value) })} className="min-w-0 rounded-lg border border-slate-200 px-2.5 py-2 text-sm" /><input value={entry.marks ?? ''} placeholder="மதிப்பெண்" onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, marks: normalizeHalfMarkInput(e.target.value) } : value) })} className="w-full rounded-lg border border-slate-200 px-2 py-2 text-xs" /><button type="button" disabled={items.length <= 1} aria-label="லிஸ்ட் உருப்படியை நீக்கு" onClick={() => onChange({ ...block, items: items.filter((_: any, i: number) => i !== index) })} className="rounded p-1 text-slate-500 disabled:opacity-40"><Trash2 size={14}/></button></div>)}
            <button type="button" onClick={() => onChange({ ...block, items: [...items, { id: Math.random().toString(36).slice(2), text: '', marks: '' }] })} className="rounded-md border px-2.5 py-1.5 text-xs font-semibold">+ லிஸ்ட் உருப்படி சேர்</button>
        </div>
    );
};

const QuestionModeSplitList: React.FC<{ block: any; onChange: (block: any) => void }> = ({ block, onChange }) => {
    const items = block.items || [{ id: Math.random().toString(36).slice(2), left: '', right: '', marks: '' }];
    return (
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-600">லிஸ்ட் வகை<select value={block.listStyle || 'ta'} onChange={e => onChange({ ...block, listStyle: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5"><option value="ta">அ)</option><option value="a">a)</option><option value="i">i)</option><option value="bullet">• Bullet</option><option value="none">None</option></select></label>
            <div className="grid grid-cols-[1fr_1fr_110px] gap-2 text-[10px] font-bold text-slate-500"><span>ஸ்பிளிட் லிஸ்ட்</span><span></span><span>ஒவ்வொரு வரிக்கும் மதிப்பெண்</span></div>
            {items.map((entry: any, index: number) => <div key={entry.id || index} className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_110px_auto] items-center gap-2"><span className="text-xs font-bold text-slate-500">{index + 1}.</span><input value={entry.left || ''} placeholder="இடது உரை" onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, left: e.target.value } : value) })} className="min-w-0 rounded-lg border border-slate-200 px-2.5 py-2 text-sm" /><input value={entry.right || ''} placeholder="வலது உரை" onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, right: e.target.value } : value) })} className="min-w-0 rounded-lg border border-slate-200 px-2.5 py-2 text-sm" /><input value={entry.marks ?? ''} placeholder="மதிப்பெண்" aria-label={`வரிசை ${index + 1} மதிப்பெண்`} onChange={e => onChange({ ...block, items: items.map((value: any, i: number) => i === index ? { ...value, marks: normalizeHalfMarkInput(e.target.value) } : value) })} className="w-full rounded-lg border border-slate-200 px-2 py-2 text-xs" /><button type="button" disabled={items.length <= 1} aria-label="ஸ்பிளிட் உருப்படியை நீக்கு" onClick={() => onChange({ ...block, items: items.filter((_: any, i: number) => i !== index) })} className="rounded p-1 text-slate-500 disabled:opacity-40"><Trash2 size={14}/></button></div>)}
            <button type="button" onClick={() => onChange({ ...block, items: [...items, { id: Math.random().toString(36).slice(2), left: '', right: '', marks: '' }] })} className="rounded-md border px-2.5 py-1.5 text-xs font-semibold">+ ஸ்பிளிட் லிஸ்ட் உருப்படி சேர்</button>
        </div>
    );
};

export default QuestionRow;
