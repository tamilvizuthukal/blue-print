import React from 'react';
import { FileText, CheckCircle2, AlertTriangle } from 'lucide-react';
import Swal from 'sweetalert2';
import { Blueprint, BlueprintItem, Curriculum, Unit, Discourse, ReportSettings, ExamTerm } from '../types';
import { getTermTamilMap, sortBlueprintItems } from '../utils/reportCalculations';
import { convertAnswerBlocksToHtml } from './UniversalAnswerBuilder';

interface AnswerKeyViewProps {
    blueprint: Blueprint;
    curriculum: Curriculum | null;
    discourses?: Discourse[];
    settings?: ReportSettings;
    isExportMode?: boolean;
    onConfirmAnswerKey?: () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared pure helpers  (used by both the React view and the HTML-string generator)
// ─────────────────────────────────────────────────────────────────────────────

const fmtMarksStr = (marks: number): string => {
    const s = marks.toString();
    if (s.endsWith('.5')) {
        const whole = s.split('.')[0];
        return whole === '0' ? '½' : `${whole}½`;
    }
    return s;
};

const wrapEnglishAndNumbers = (value: string) =>
    value.replace(/([A-Za-z0-9][A-Za-z0-9\s/().:&-]*)/g, '<span class="english-font">$1</span>');

const wrapEnglishAndNumbersHtml = (html: string): string =>
    html.replace(/(<[^>]+>|&[a-zA-Z0-9#]+;)|([A-Za-z0-9]+(?:[A-Za-z0-9\s/().:&-]*[A-Za-z0-9])?)/g, (match, tagOrEntity, engOrNum) => {
        if (tagOrEntity) return tagOrEntity;
        if (!engOrNum || !engOrNum.trim()) return match;
        return `<span class="english-font">${engOrNum}</span>`;
    });

const parseAnswerText = (text: string) => {
    if (!text) return { prefix: '', content: '' };
    
    // 1. Check for standard bullets
    const bulletRegex = /^(\s*)([•▪➢➔✔★❖✅])(\s*)([\s\S]*)/;
    const bulletMatch = text.match(bulletRegex);
    if (bulletMatch) {
        return {
            prefix: bulletMatch[2],
            content: (bulletMatch[3] || '') + bulletMatch[4]
        };
    }
    
    // 2. Check for numberings like 'அ)', '1)', 'a)', '(அ)', '[1]', '1.', 'அ.'
    const numberRegex = /^(\s*)((?:[(\[]?[அ-ஹ\u0B80-\u0BFF\w\d]+[)\]]|\b[அ-ஹ\u0B80-\u0BFF\w\d]+\.))(\s*)([\s\S]*)/;
    const numberMatch = text.match(numberRegex);
    if (numberMatch) {
        return {
            prefix: numberMatch[2],
            content: (numberMatch[3] || '') + numberMatch[4]
        };
    }
    
    return {
        prefix: '',
        content: text
    };
};

const stripGrammarHighlightsHtml = (html: string): string => {
    if (!html) return '';
    // Unwrap GrammarHighlightEditor spans so green/red/blue/orange underlines never appear in Answer Key
    return html.replace(
        /<span\b[^>]*?(?:tamil-(?:grammar|spelling|usage|alert)-highlight|data-type=["'](?:grammar-error|spelling-error|alert-word|grammar-add|grammar-del)["'])[^>]*>([\s\S]*?)<\/span>/gi,
        '$1'
    );
};

const extractGrammarAlertsFromHtml = (html?: string): string[] => {
    if (!html) return [];
    const found: string[] = [];
    const regex = /<span\b[^>]*?(?:tamil-(?:grammar|spelling|usage|alert)-highlight|data-type=["'](?:grammar-error|spelling-error|alert-word|grammar-add|grammar-del)["'])[^>]*>([\s\S]*?)<\/span>/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
        const word = match[1].replace(/<[^>]*>/g, '').trim();
        if (word && !found.includes(word)) found.push(word);
    }
    return found;
};

const formatAnswerKeyTablesAndLists = (html: string): string => {
    if (!html || typeof DOMParser === 'undefined' || !/<table\b/i.test(html)) {
        return html;
    }
    try {
        const doc = new DOMParser().parseFromString(`<div id="__ak_root__">${html}</div>`, 'text/html');
        const root = doc.getElementById('__ak_root__');
        if (!root) return html;

        const isMarkText = (txt: string) => {
            const t = txt.trim().replace(/[()]/g, '').trim();
            return /^(\d+(?:\.\d+)?|\d+\s*1\/2|1\/2|½|\d+½)$/.test(t);
        };

        const stripParens = (txt: string) => txt.trim().replace(/^\((.+)\)$/, '$1').trim();

        const tables = Array.from(root.querySelectorAll('table'));
        for (const table of tables) {
            if (table.classList.contains('discourse-indicators-table')) continue;

            const rows = Array.from(table.querySelectorAll('tr'));
            if (rows.length === 0) continue;

            // Check if any row has an explicit mark cell or numeric mark in the last cell
            const parsedRows = rows.map((tr) => {
                const cells = Array.from(tr.querySelectorAll('td, th'));
                let markHtml = '';
                let contentCells = cells;

                if (cells.length >= 2) {
                    const last = cells[cells.length - 1];
                    const lastText = (last.textContent || '').trim();
                    const hasMarkClass =
                        last.classList.contains('answer-table-row-mark') ||
                        last.classList.contains('answer-split-list-mark') ||
                        last.classList.contains('rubric-mark');
                    if (hasMarkClass || isMarkText(lastText)) {
                        markHtml = lastText ? stripParens(lastText) : '';
                        contentCells = cells.slice(0, -1);
                    }
                }

                // Trim trailing completely empty content cells
                while (contentCells.length > 1 && !(contentCells[contentCells.length - 1].textContent || '').trim() && !contentCells[contentCells.length - 1].querySelector('img')) {
                    contentCells = contentCells.slice(0, -1);
                }

                return { contentCells, markHtml };
            });

            const newTable = doc.createElement('table');
            newTable.className = 'answer-key-pair-table';
            newTable.setAttribute('style', 'width: 100%; border-collapse: collapse; border: none; margin: 2px 0; line-height: 1.5;');
            const tbody = doc.createElement('tbody');

            for (const { contentCells, markHtml } of parsedRows) {
                const newTr = doc.createElement('tr');
                newTr.setAttribute('style', 'border: none;');

                const texts = contentCells.map((c) => (c.textContent || '').trim());
                const htmls = contentCells.map((c) => c.innerHTML.trim());

                const addCell = (inner: string, style: string, className = 'tamil-font') => {
                    const td = doc.createElement('td');
                    if (className) td.className = className;
                    td.setAttribute('style', style);
                    td.innerHTML = inner;
                    newTr.appendChild(td);
                };

                if (contentCells.length === 3 && /^(\(?[அ-ஔ]\)|[0-9]+\.|[a-zA-Z]\)|▪|•|-)$/.test(texts[0])) {
                    // [prefix, left, right] -> அ) | பசு | - | கன்று | ½
                    addCell(htmls[0], 'border: none; padding: 2px 6px 2px 0; width: 1%; white-space: nowrap; vertical-align: top;');
                    addCell(htmls[1], 'border: none; padding: 2px 0; width: 1%; white-space: nowrap; vertical-align: top;');
                    addCell('-', 'border: none; padding: 2px 6px; width: 1%; white-space: nowrap; text-align: center; vertical-align: top;', 'english-font');
                    addCell(htmls[2], 'border: none; padding: 2px 8px 2px 0; vertical-align: top;');
                } else if (contentCells.length === 3 && /^[-–—:→=]$/.test(texts[1])) {
                    // [left, sep, right]
                    addCell(htmls[0], 'border: none; padding: 2px 0; width: 1%; white-space: nowrap; vertical-align: top;');
                    addCell(htmls[1] || '-', 'border: none; padding: 2px 6px; width: 1%; white-space: nowrap; text-align: center; vertical-align: top;', 'english-font');
                    addCell(htmls[2], 'border: none; padding: 2px 8px 2px 0; vertical-align: top;');
                } else if (contentCells.length === 2) {
                    // [left, right] -> பசு | - | கன்று | ½
                    addCell(htmls[0], 'border: none; padding: 2px 0; width: 1%; white-space: nowrap; vertical-align: top;');
                    addCell('-', 'border: none; padding: 2px 6px; width: 1%; white-space: nowrap; text-align: center; vertical-align: top;', 'english-font');
                    addCell(htmls[1], 'border: none; padding: 2px 8px 2px 0; vertical-align: top;');
                } else {
                    htmls.forEach((h, idx) => {
                        const isLast = idx === htmls.length - 1;
                        addCell(h, `border: none; padding: 2px ${isLast ? '8px' : '6px'} 2px 0; vertical-align: top;`);
                    });
                }

                addCell(
                    markHtml,
                    'border: none; padding: 2px 8px 2px 0; width: 1%; white-space: nowrap; text-align: right; font-weight: bold; vertical-align: top;',
                    'english-font rubric-mark'
                );

                tbody.appendChild(newTr);
            }

            newTable.appendChild(tbody);
            table.replaceWith(newTable);
        }

        return root.innerHTML;
    } catch {
        return html;
    }
};

const normalizeAnswerHtml = (html?: string) => {
    if (!html) return '';
    
    // Strip grammar/spelling highlight markup from answer output
    let cleaned = stripGrammarHighlightsHtml(html);

    // Never render any prompt heading inside Answer Key output
    cleaned = cleaned.replace(/<div\b[^>]*class=["'][^"']*answer-prompt-heading[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '');

    // Normalize tables, split-lists, and right-side marks cleanly without borders
    cleaned = formatAnswerKeyTablesAndLists(cleaned);

    // Convert legacy inline float:right mark spans like (2) or (½) into right-aligned rubric-mark spans
    cleaned = cleaned.replace(
        /<span\b[^>]*style=["'][^"']*float\s*:\s*right[^"']*["'][^>]*>\s*\(([^)]+)\)\s*<\/span>/gi,
        (_, markVal) => {
            const m = String(markVal).trim();
            if (!m || m === '0') return '';
            return `<span class="rubric-mark english-font" style="float:right;text-align:right;margin-left:auto;padding-right:4px;font-weight:bold;">${m}</span>`;
        }
    );

    // Strip 'M' suffix from marks (e.g. 0.5M -> 0.5)
    cleaned = cleaned.replace(/(\d+(?:\.\d+)?)M\b/g, '$1');
    
    // Replace &nbsp;
    cleaned = cleaned.replace(/&nbsp;/g, ' ');
    
    // Replace 0.5, .5, 1/2, and X.5 with ½ and X½ respectively, avoiding HTML tags/attributes
    return cleaned.replace(/(<[^>]+>)|((?:[1-9]\d*|0)?(?:\.5|1\/2)(?![0-9]))/g, (match, tag, scoreMatch) => {
        if (tag) return tag; // Return HTML tag unmodified
        if (scoreMatch === '0.5' || scoreMatch === '.5' || scoreMatch === '1/2') return '½';
        return scoreMatch.replace(/\.5|1\/2/, '½');
    });
};

const getAcademicYear = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    return month <= 4 ? `${year - 1}-${year}` : `${year}-${year + 1}`;
};

const getPaperCode = (blueprint: Blueprint, isAnswerKey = true, includeSet = true): string => {
    const subject = blueprint.subject.includes('BT') ? 'BT' : 'AT';
    const prefix = isAnswerKey ? 'GI' : 'T';
    const codeMap: Record<string, string> = {
        '8-AT': '802',  '8-BT': '812',
        '9-AT': '902',  '9-BT': '912',
        '10-AT': '1002', '10-BT': '1012'
    };
    const base = codeMap[`${blueprint.classLevel}-${subject}`] || `${blueprint.classLevel}${subject === 'AT' ? '02' : '12'}`;
    if (!includeSet) {
        return `${prefix}-${base}`;
    }
    const setInitial = (blueprint.setId || 'A').replace(/^SET\s+/i, '').trim().charAt(0).toUpperCase() || 'A';
    return `${setInitial} ${prefix}-${base}`;
};

const getSubjectTitle = (blueprint: Blueprint) => {
    if (blueprint.subject.includes('AT'))
        return { tamil: 'தமிழ் முதல் தாள்', eng: 'Tamil First Language Paper I (AT)' };
    return { tamil: 'தமிழ் இரண்டாம் தாள்', eng: 'Tamil First Language Paper II (BT)' };
};

const getTermHeading = (blueprint: Blueprint, academicYear: string): string => {
    const year = academicYear.replace(/^(\d{4})-(\d{2,4})$/, (_, s, e) => `${s}-${String(e).slice(-2)}`);
    switch (blueprint.examTerm) {
        case 'First Term Summative': return `தொகுத்தறி மதிப்பீடு - I, ${year}`;
        case 'Second Term Summative': return `தொகுத்தறி மதிப்பீடு - II, ${year}`;
        case 'Third Term Summative': return `தொகுத்தறி மதிப்பீடு - III, ${year}`;
        case 'SSLC Exam': return `SSLC பொதுத்தேர்வு ${year}`;
        default: return `தொகுத்தறி மதிப்பீடு - I, ${year}`;
    }
};

const formatAnswerKeyExamTitle = (examTerm: string, academicYear?: string): string => {
    const year = (academicYear || '').trim();
    const termTitleMap: Record<string, string> = {
        'First Term Summative': 'தொகுத்தறி மதிப்பீடு - I',
        'Second Term Summative': 'தொகுத்தறி மதிப்பீடு - II',
        'Third Term Summative': 'தொகுத்தறி மதிப்பீடு - III',
        'First Term Formative': 'முதல் பருவ உருவாக்க மதிப்பீடு',
        'Second Term Formative': 'இரண்டாம் பருவ உருவாக்க மதிப்பீடு',
        'Annual Examination': 'ஆண்டு இறுதித் தேர்வு',
        'SSLC Exam': 'SSLC பொதுத்தேர்வு',
    };
    const base = termTitleMap[examTerm] ?? getTermTamilMap()[examTerm] ?? examTerm;
    return year ? `${base}, ${year}` : base;
};

const renderTimesNewRomanNumbers = (text: string) =>
    text.split(/(\b\d{4}-\d{2,4}\b|-\s*[IVX]+|\d+(?:-\d+)*)/g).map((part, index) => {
        if (/^\d{4}-\d{2,4}$/.test(part) || /^-\s*[IVX]+$/.test(part)) {
            return <span key={index} style={{ fontFamily: "'Times New Roman', serif", fontSize: '21pt', fontWeight: 'bold' }}>{part}</span>;
        }
        if (/^\d/.test(part)) {
            return <span key={index} style={{ fontFamily: "'Times New Roman', serif" }}>{part}</span>;
        }
        return part;
    });

const wrapTimesNewRomanNumbers = (text: string) =>
    text.replace(/(\b\d{4}-\d{2,4}\b|-\s*[IVX]+|\d+(?:-\d+)*)/g, (match) => {
        if (/^\d{4}-\d{2,4}$/.test(match) || /^-\s*[IVX]+$/.test(match)) {
            return `<span style="font-family:'Times New Roman',serif;font-size:21pt;font-weight:bold;">${match}</span>`;
        }
        return `<span style="font-family:'Times New Roman',serif;">${match}</span>`;
    });

const escapeAnswerTitleHtml = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const buildMultipleChoiceAnswerHtml = (item: BlueprintItem, isOptionB: boolean): string => {
    const qc = isOptionB ? item.questionContentB : item.questionContent;
    if (qc?.type !== 'multiple_choice' || !qc.multipleChoice) return '';
    const mc = qc.multipleChoice;
    const mode = isOptionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
    const isMultiple = mc.selectionMode === 'multiple' || mode === 'choose_statements';
    const rawIds = isMultiple
        ? (mc.correctOptionIds?.length ? mc.correctOptionIds : (mc.correctOptionId ? [mc.correctOptionId] : []))
        : (mc.correctOptionId ? [mc.correctOptionId] : (mc.correctOptionIds || []).slice(0, 1));
    const selectedOptions = (mc.options || []).filter(opt => rawIds.includes(opt.id));
    if (selectedOptions.length === 0) return '';

    const labels = ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'];
    const totalMarks = Number(isOptionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 1;
    const perMark = totalMarks / selectedOptions.length;
    const formatSplit = (val: number) => fmtMarksStr(Number.isInteger(val) ? val : Number(val.toFixed(2)));
    const answerPrompt = isOptionB ? item.answerPromptB : item.answerPrompt;
    const fmt = String(isOptionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat || '').toUpperCase();
    const isSR1 = fmt.includes('SR1') || fmt.includes('MCI');

    if (isMultiple) {
        const titleText = (answerPrompt || '').trim() || (isSR1 ? '' : 'சரியான கூற்று');
        const titleHtml = titleText
            ? `<div class="answer-title" style="font-weight:bold;margin-bottom:4px;">${escapeAnswerTitleHtml(titleText)}</div>`
            : '';
        const markStr = formatSplit(perMark);
        const rowsHtml = selectedOptions.map((opt, idx) => {
            const optIndex = (mc.options || []).findIndex(candidate => candidate.id === opt.id);
            const label = labels[optIndex] || String(optIndex + 1);
            const line = `${label}) ${opt.text || ''}`;
            return `
                <div class="answer-number-row" style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;margin-left:8px;margin-top:3px;margin-bottom:3px;line-height:1.6;width:100%;">
                    <div style="display:flex;align-items:flex-start;gap:4px;flex:1;min-width:0;">
                        <span class="answer-number-symbol english-font" style="min-width:18px;flex-shrink:0;text-align:left;font-family:'Times New Roman',serif !important;">${idx + 1}.</span>
                        <div class="answer-number-content tamil-font" style="flex-grow:1;padding-left:0px;">${escapeAnswerTitleHtml(line)}</div>
                    </div>
                    <div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;font-family:'Times New Roman',serif !important;padding-right:4px;line-height:1.6;">${markStr}</div>
                </div>
            `;
        }).join('');
        return `<div class="write-content-section">${titleHtml}${rowsHtml}</div>`;
    }

    const opt = selectedOptions[0];
    const optIndex = (mc.options || []).findIndex(candidate => candidate.id === opt.id);
    const label = labels[optIndex] || String(optIndex + 1);
    const line = `${label}) ${opt.text || ''}`;
    const titleHtml = answerPrompt && answerPrompt.trim()
        ? `<div class="answer-title" style="font-weight:bold;margin-bottom:4px;">${escapeAnswerTitleHtml(answerPrompt.trim())}</div>`
        : '';
    return `<div class="write-content-section">${titleHtml}<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;width:100%;"><div style="flex-grow:1;text-align:left;min-width:0;">${escapeAnswerTitleHtml(line)}</div><div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;padding-right:4px;white-space:nowrap;">${formatSplit(totalMarks)}</div></div></div>`;
};

const buildItemAnswerHtml = (
    item: BlueprintItem,
    discourses: Discourse[],
    isOptionB = false
): string => {
    const enableInput = isOptionB ? item.enableInputAnswerB : item.enableInputAnswer;
    const enableWrite = isOptionB ? item.enableWriteContentB : item.enableWriteContent;
    const structured = isOptionB ? item.structuredAnswersB : item.structuredAnswers;
    const writeContent = isOptionB ? item.answerTextB : item.answerText;
    const answerPrompt = isOptionB ? item.answerPromptB : item.answerPrompt;
    const storedDiscourseId = isOptionB ? item.discourseIdB : item.discourseId;
    const marks = isOptionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
    const isThreeToSix = Number(marks) >= 3 && Number(marks) <= 6;
    const showAnswerFormat = !isThreeToSix || !!enableWrite;
    const configuredDiscourse = discourses.find(d => d.id === storedDiscourseId);
    const generatedRubricText = configuredDiscourse?.rubrics?.map(r => `${r.point} — ${r.marks} மதிப்பெண்`).join('\n');
    const discourseId = marks >= 3 ? storedDiscourseId : undefined;

    const parts: string[] = [];

    // 1. Answer Content (for 3-6 marks, only when 'விடை வடிவம்' checkbox is checked)
    if (showAnswerFormat) {
        const titleHtml = answerPrompt && answerPrompt.trim()
            ? `<div class="answer-title" style="font-weight:bold;margin-bottom:4px;">${escapeAnswerTitleHtml(answerPrompt.trim())}</div>`
            : '';
        const blocks = (isOptionB ? item.answerBlocksB : item.answerBlocks) || [];
        const hasBlocks = blocks.some((b: any) =>
            !!b?.imageUrl ||
            !!b?.tableRows?.some((r: unknown[]) => r.some(c => String(c ?? '').trim())) ||
            !!b?.splitItems?.some((s: any) => String(s?.left ?? '').trim() || String(s?.right ?? '').trim()) ||
            !!b?.splitColumns?.some((c: string) => String(c ?? '').trim()) ||
            !!b?.content?.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim() ||
            !!b?.items?.some((entry: any) => String(entry?.text ?? '').trim())
        );
        const effectiveWriteContent = (writeContent && writeContent.trim() && writeContent !== generatedRubricText)
            ? writeContent
            : (hasBlocks ? convertAnswerBlocksToHtml(blocks as any) : '');

        if (effectiveWriteContent) {
            const hasInlineMark = /class=["'][^"']*(?:rubric-mark|mark-indicator|answer-split-list-mark|answer-table-row-mark)[^"']*["']/.test(effectiveWriteContent);
            const singleBlockMark = !hasInlineMark && blocks.length === 1 && blocks[0]?.marks !== undefined && String(blocks[0].marks).trim() !== ''
                ? String(blocks[0].marks).trim()
                : '';
            const contentHtml = singleBlockMark
                ? `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;width:100%;gap:8px;"><div style="flex:1;min-width:0;">${effectiveWriteContent}</div><div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;padding-right:8px;white-space:nowrap;">${escapeAnswerTitleHtml(singleBlockMark)}</div></div>`
                : effectiveWriteContent;
            parts.push(`<div class="write-content-section">${titleHtml}${contentHtml}</div>`);
        } else {
            // Fallback for old blueprints that only had structuredAnswers
            if (enableInput && structured && structured.length > 0) {
                const sHtml = `<div class="structured-container">` +
                    titleHtml +
                    structured.map(v => {
                        const { prefix, content } = parseAnswerText(v.answer);
                        if (prefix) {
                            return `<div class="structured-item" style="padding-left: 0px;"><span class="rubric-point" style="display:flex;align-items:flex-start;width:100%;"><span style="flex-shrink:0;white-space:pre;text-align:left;font-family:'Times New Roman','TAU-Paalai',serif;width:24px;">${prefix}</span><span style="flex-grow:1;padding-left:0px;">${content}</span></span><strong class="rubric-mark english-font">${v.mark}</strong></div>`;
                        } else {
                            return `<div class="structured-item"><span class="rubric-point">${v.answer}</span><strong class="rubric-mark english-font">${v.mark}</strong></div>`;
                        }
                    }).join('') +
                    `</div>`;
                parts.push(sHtml);
            } else if (titleHtml) {
                parts.push(`<div class="write-content-section">${titleHtml}</div>`);
            }
        }
    }

    // Fallback for multiple-choice questions (single or multi-select) when answerText was not synced or enableWriteContent was unset
    if (parts.length === 0) {
        const mcFallbackHtml = buildMultipleChoiceAnswerHtml(item, isOptionB);
        if (mcFallbackHtml) {
            parts.push(mcFallbackHtml);
        }
    }

    // 2. Discourse
    if (discourseId && discourses.length > 0) {
        const d = discourses.find(x => x.id === discourseId);
        if (d) {
            let dHtml = `
                <div class="discourse-template" style="margin-left: 0px; margin-top: 8px; margin-bottom: 8px; width: 100%;">
                    <div class="discourse-title" style="margin-left: 0px; font-weight: bold; font-family: 'TAU-Paalai', serif !important;">${d.name}</div>
                    <table class="discourse-indicators-table" style="width: calc(100% - 48px); border: none !important; border-collapse: collapse; margin-left: 48px; margin-top: 4px;">
                        <tbody>
                            ${(d.rubrics || []).map(r => `
                                <tr style="border: none;">
                                    <td class="tamil-font" style="border: none; padding: 2px 0; text-align: left; font-family: 'Times New Roman', 'TAU-Paalai', serif !important; line-height: 1.3;">${r.point}</td>
                                    <td class="english-font" style="border: none; padding: 2px 0; text-align: right; font-weight: bold; font-family: 'Times New Roman', serif !important; padding-right: 8px !important; line-height: 1.3;">${fmtMarksStr(r.marks)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;
            parts.push(dHtml);
        }
    }

    if (parts.length === 0) return '';
    return wrapEnglishAndNumbersHtml(normalizeAnswerHtml(parts.join('<div class="sep-line"></div>')));
};

const buildFurtherInfoHtml = (text?: string): string => {
    if (!text) return '';
    
    // Clean up legacy Discourse tables that were accidentally saved into Further Info
    if (text.includes('<table') && text.includes('border-collapse: collapse; border: 1px solid black;')) {
        text = text.replace(/<table[\s\S]*?<\/table>/gi, '');
        if (!text.trim()) return '';
    }

    const cleaned = stripGrammarHighlightsHtml(text);
    const hasTags = /<[a-z][\s\S]*>/i.test(cleaned);
    if (hasTags) return wrapEnglishAndNumbersHtml(cleaned);
    return cleaned.split('\n').map(line => wrapEnglishAndNumbers(line)).join('<br />');
};

// ─────────────────────────────────────────────────────────────────────────────
// Shared CSS string  (embedded in both HTML view <style> and the PDF HTML doc)
// ─────────────────────────────────────────────────────────────────────────────

const sharedStyles = (FST: string, FSE: string, fontFamily = 'TAU-Paalai', fontFamilyEnglish = 'Times New Roman') => `
.tamil-font {
    font-family: '${fontFamily}', serif !important;
    font-size: ${FST};
    line-height: 1.05;
}
.tamil-heading-font {
    font-family: 'TAU-Urai', serif !important;
    font-weight: 700;
}
.english-font {
    font-family: '${fontFamilyEnglish}', serif !important;
    font-size: ${FSE};
}
.answer-key-content {
    width: 100%;
    font-family: 'Times New Roman', '${fontFamily}', serif !important;
    font-size: 12px !important;
    line-height: 1.4;
}
.answer-key-content p,
.answer-key-content div,
.answer-key-content span,
.answer-key-content li,
.answer-key-content ul,
.answer-key-content ol,
.answer-key-content td,
.answer-key-content th,
.answer-key-content h1,
.answer-key-content h2,
.answer-key-content h3,
.answer-key-content h4,
.answer-key-content h5,
.answer-key-content h6 {
    font-size: 12px !important;
}
.answer-key-content .tamil-font,
.answer-key-content .tamil-heading-font,
.answer-key-content .answer-prompt-heading,
.answer-key-content .rubric-point,
.answer-key-content .answer-bullet-content,
.answer-key-content .answer-number-content {
    font-family: 'Times New Roman', '${fontFamily}', serif !important;
    font-size: 12px !important;
}
.answer-key-content .discourse-title {
    font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
    font-weight: bold !important;
    font-size: 12px !important;
}
.answer-key-content ol li::marker {
    font-family: 'Times New Roman', serif !important;
    font-size: 12px !important;
}
.answer-key-content .english-font,
.answer-key-content .rubric-mark,
.answer-key-content .mark-indicator,
.answer-key-content .answer-number-symbol,
.answer-key-content .discourse-indicators-table td:last-child {
    font-family: 'Times New Roman', serif !important;
    font-size: 12px !important;
}
.answer-key-content p { margin: 0 0 0.1rem 0; }
.answer-key-content ul,
.answer-key-content ol {
    width: 100% !important;
    margin: 2px 0 !important;
    padding-left: 16px !important;
}
.answer-key-content li[style*="display:flex"],
.answer-key-content li[style*="display: flex"] {
    display: flex !important;
    justify-content: space-between !important;
    align-items: flex-start !important;
    width: 100% !important;
    gap: 8px !important;
}
.answer-key-content ul > li[style*="display:flex"]::before,
.answer-key-content ul > li[style*="display: flex"]::before {
    content: "•";
    margin-right: 6px;
    flex-shrink: 0;
}
.answer-key-content .answer-block-with-marks,
.answer-key-content .answer-bullet-row {
    display: flex !important;
    justify-content: space-between !important;
    align-items: flex-start !important;
    width: 100% !important;
    gap: 8px !important;
}
.answer-key-content div[style*="display:flex"] > span[style*="flex:1"] {
    display: block !important;
    text-align: left !important;
    width: 100% !important;
}
.rubric-mark {
    font-weight: bold;
    min-width: 1.5rem;
    text-align: right;
    color: #000;
    line-height: 1.4;
    margin-left: auto !important;
    flex-shrink: 0 !important;
    display: inline-block;
    padding-right: 8px;
}
.mark-indicator {
    float: right;
    min-width: 18px;
    text-align: right;
    font-weight: bold;
    margin-left: 4px;
    display: inline-block;
    font-family: 'Times New Roman', serif;
    line-height: 1.1;
    color: #000;
}
.rubric-container, .structured-container {
    width: 100%;
    margin-top: 4px;
}
.rubric-item, .structured-item {
    display: flex !important;
    align-items: flex-start !important;
    gap: 0.4rem !important;
    padding: 0.05rem 0 !important;
    width: 100%;
}
.rubric-point {
    flex: 1;
    line-height: 1.3;
    font-family: 'Times New Roman', 'TAU-Paalai', serif !important;
}

/* Overrides for legacy inline styles saved in answerText */
.answer-bullet-row {
    margin-left: 0px !important;
    margin-top: 0.35rem !important;
    margin-bottom: 0.35rem !important;
    column-gap: 0.2rem !important;
    line-height: 1.45 !important;
}
.answer-bullet-symbol {
    width: 24px !important;
    min-width: 24px !important;
    font-family: 'Segoe UI Symbol', 'Noto Sans Symbols 2', 'Arial Unicode MS', 'Times New Roman', serif !important;
    font-size: 1em !important;
    line-height: 1.45 !important;
}
.answer-key-content .discourse-indicators-table,
.answer-key-content .discourse-indicators-table td,
.answer-key-content .discourse-indicators-table th,
.answer-key-content .discourse-indicators-table tr,
.answer-key-content .answer-split-list,
.answer-key-content .answer-split-list td,
.answer-key-content .answer-split-list th,
.answer-key-content .answer-split-list tr,
.answer-key-content .answer-key-pair-table,
.answer-key-content .answer-key-pair-table td,
.answer-key-content .answer-key-pair-table th,
.answer-key-content .answer-key-pair-table tr,
.answer-key-content table,
.answer-key-content table td,
.answer-key-content table th,
.answer-key-content table tr {
    border: none !important;
}
.answer-key-content .answer-key-pair-table td {
    padding: 2px 6px 2px 0 !important;
    vertical-align: top !important;
}
.answer-key-content .answer-split-row {
    display: flex !important;
    align-items: baseline !important;
    width: 100% !important;
    gap: 6px !important;
}
.answer-key-content .answer-split-list-mark,
.answer-key-content .answer-table-row-mark,
.answer-key-content .rubric-mark {
    text-align: right !important;
    font-weight: bold !important;
    font-family: 'Times New Roman', serif !important;
    white-space: nowrap !important;
    padding-right: 8px !important;
}

/* Standard lists inside user answers (SimpleRichTextEditor output) */
.answer-key-content ul {
    list-style-position: outside !important;
    padding-left: 1.5rem !important;
    margin: 0.4rem 0 !important;
}
.answer-key-content ul li {
    display: list-item !important;
    list-style-type: disc !important;
    padding: 0.1rem 0 !important;
}
.answer-key-content ul.custom-bullet-list {
    list-style-position: outside !important;
    padding-left: 1.5rem !important;
    margin: 0.4rem 0 !important;
}
.answer-key-content ul.custom-bullet-list li {
    display: list-item !important;
    list-style-type: inherit !important;
    padding: 0.1rem 0 !important;
}
.answer-key-content ol {
    list-style-position: outside !important;
    padding-left: 1.5rem !important;
    margin: 0.4rem 0 !important;
}
.answer-key-content ol li {
    display: list-item !important;
    list-style-type: decimal !important;
    padding: 0.1rem 0 !important;
}
.discourse-template {
    margin-left: 0px;
    margin-top: 8px;
    margin-bottom: 8px;
    width: 100%;
}
.discourse-title {
    margin-left: 0px;
    font-weight: bold;
    font-size: 12px !important;
    line-height: 1.35 !important;
    margin-bottom: 0.2rem !important;
}
.further-information-content {
    font-family: 'Times New Roman', '${fontFamily}', serif !important;
    font-size: 12px !important;
    line-height: 1.4 !important;
}
.further-information-content * {
    font-size: 12px !important;
}
.further-information-content.tamil-font,
.further-information-content .tamil-font {
    font-family: 'Times New Roman', '${fontFamily}', serif !important;
    font-size: 12px !important;
}
.further-information-content .english-font {
    font-family: 'Times New Roman', serif !important;
    font-size: 12px !important;
}
.qno-cell,
.qno-cell span,
.qno-cell .english-font,
.qno-cell .tamil-font {
    font-size: 12px !important;
}
.answer-key-content .tamil-grammar-highlight,
.answer-key-content .tamil-spelling-highlight,
.answer-key-content .tamil-usage-highlight,
.answer-key-content .tamil-alert-highlight,
.further-information-content .tamil-grammar-highlight,
.further-information-content .tamil-spelling-highlight,
.further-information-content .tamil-usage-highlight,
.further-information-content .tamil-alert-highlight {
    color: inherit !important;
    background: transparent !important;
    border-bottom: none !important;
    text-decoration: none !important;
    font-weight: inherit !important;
    padding: 0 !important;
}
.discourse-indicators-table {
    width: 100%;
    border: none !important;
    border-collapse: collapse !important;
    margin-left: 8px !important;
    margin-top: 4px !important;
}
.discourse-indicators-table tr, .discourse-indicators-table td {
    border: none !important;
    padding: 2px 0 !important;
}
.discourse-indicators-table td:first-child {
    text-align: left !important;
}
.discourse-indicators-table td:last-child {
    text-align: right !important;
    font-weight: bold !important;
    padding-right: 4px !important;
}
.discourse-details { margin-left: 1.5rem; }
.rubric-point { flex-grow: 1; line-height: 1.3; font-family: 'Times New Roman', 'TAU-Paalai', serif !important; }
.sep-line { margin: 2px 0; }
.qno-cell { display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1.3; }
`;

// ─────────────────────────────────────────────────────────────────────────────
// React HTML-view component
// ─────────────────────────────────────────────────────────────────────────────

const AnswerKeyView = ({ blueprint, curriculum, discourses = [], settings, isExportMode = false, onConfirmAnswerKey }: AnswerKeyViewProps) => {
    if (!blueprint) return null;
    const activeSettings = (settings || { orientation: 'p', paperSize: 'A4', fontSizeTamil: 14, fontSizeEnglish: 11 }) as any;

    const isLandscape = activeSettings.orientation === 'l';
    const paperSize = activeSettings.paperSize || 'A4';
    const FST = activeSettings.fontSizeTamil ? `${activeSettings.fontSizeTamil}pt` : '14pt';
    const FSE = activeSettings.fontSizeEnglish ? `${activeSettings.fontSizeEnglish}pt` : (activeSettings.fontSizeBody ? `${activeSettings.fontSizeBody}pt` : '11pt');

    const containerWidth = paperSize === 'Legal'
        ? (isLandscape ? '355.6mm' : '215.9mm')
        : (isLandscape ? '297mm' : '210mm');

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
        const hasText = !!text && (/<img\b/i.test(text) || text.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim() !== '');
        const hasStructuredAnswers = !!struct?.some(v => !!v?.answer?.trim());
        const hasAnswerBlocks = !!blocks?.some(block =>
            !!block?.imageUrl ||
            !!block?.tableRows?.some((row: unknown[]) => row.some(cell => String(cell ?? '').trim())) ||
            !!block?.content?.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim() ||
            !!block?.items?.some((entry: any) => String(entry?.text ?? '').trim())
        );
        const qc = isB ? item.questionContentB : item.questionContent;
        const mc = qc?.type === 'multiple_choice' ? qc.multipleChoice : undefined;
        const hasMcqAnswer = !!mc && (
            mc.selectionMode === 'multiple'
                ? (mc.correctOptionIds || []).some(id => mc.options?.some(o => o.id === id))
                : (!!mc.correctOptionId || (mc.correctOptionIds || []).some(id => mc.options?.some(o => o.id === id)))
        );

        if (isThreeToSix) {
            return hasText || hasStructuredAnswers || hasAnswerBlocks || hasMcqAnswer;
        }
        return hasText || !!discId?.trim() || hasStructuredAnswers || hasAnswerBlocks || hasMcqAnswer;
    };

    const answerValidationErrors = React.useMemo(() => {
        const errors: string[] = [];
        let missingCount = 0;
        blueprint.items.forEach(item => {
            if (!isAnswerOptionFilled(item, false)) missingCount++;
            if (item.hasInternalChoice && !isAnswerOptionFilled(item, true)) missingCount++;
        });
        if (missingCount > 0) {
            errors.push(`${missingCount} வினாக்களுக்கான விடைகள் இன்னும் முழுமையாக பூர்த்தி செய்யப்படவில்லை.`);
        }
        return errors;
    }, [blueprint.items]);

    const isAnswerConfirmable = answerValidationErrors.length === 0;

    const sortedItems = React.useMemo(() =>
        sortBlueprintItems(blueprint.items, curriculum),
        [blueprint.items, curriculum]
    );

    const grammarErrorAlerts = React.useMemo(() => {
        const alerts: string[] = [];
        sortedItems.forEach((item, index) => {
            const qNo = index + 1;
            const wordsA = [
                ...extractGrammarAlertsFromHtml(item.answerText),
                ...(item.enableFurtherInfo ? extractGrammarAlertsFromHtml(item.furtherInfo) : [])
            ];
            if (wordsA.length > 0) {
                alerts.push(`வினா ${qNo}${item.hasInternalChoice ? ' (அ)' : ''}: ${Array.from(new Set(wordsA)).join(', ')}`);
            }
            if (item.hasInternalChoice) {
                const wordsB = [
                    ...extractGrammarAlertsFromHtml(item.answerTextB),
                    ...(item.enableFurtherInfoB ? extractGrammarAlertsFromHtml(item.furtherInfoB) : [])
                ];
                if (wordsB.length > 0) {
                    alerts.push(`வினா ${qNo} (ஆ): ${Array.from(new Set(wordsB)).join(', ')}`);
                }
            }
        });
        return alerts;
    }, [sortedItems]);

    // ── React-specific formatters ───────────────────────────────────────────
    const formatMarks = (marks: number) => (
        <span className="english-font" style={{ fontFamily: "'Times New Roman', serif" }}>
            {fmtMarksStr(marks)}
        </span>
    );



    const renderMixedText = (text: string | undefined | null) => {
        if (!text) return '-';
        const segments = text.toString().split(/([அ-ஹ\u0B80-\u0BFF]+)/);
        return segments.map((seg, i) => {
            if (!seg) return null;
            const isTamil = /[அ-ஹ\u0B80-\u0BFF]/.test(seg);
            return (
                <span key={i}
                    className={isTamil ? 'tamil-font' : 'english-font'}
                    style={{ fontFamily: isTamil ? `'TAU-Paalai',serif` : `'Times New Roman',serif` }}>
                    {seg}
                </span>
            );
        });
    };

    const renderFurtherInfo = (text?: string) => {
        if (!text) return null;
        const html = buildFurtherInfoHtml(text);
        return <div className="further-information-content tamil-font leading-normal whitespace-pre-wrap" style={{ fontSize: '12px' }} dangerouslySetInnerHTML={{ __html: html }} />;
    };

    const renderItemAnswerJsx = (item: BlueprintItem, isOptionB = false) => {
        const html = buildItemAnswerHtml(item, discourses, isOptionB);
        if (!html) return <span className="text-gray-400 italic text-xs">(விடை சேர்க்கப்படவில்லை)</span>;
        return <div className="answer-key-content tamil-font leading-normal" style={{ fontSize: '12px' }} dangerouslySetInnerHTML={{ __html: html }} />;
    };

    // ── Derived values ──────────────────────────────────────────────────────
    const academicYear = blueprint.academicYear || getAcademicYear();
    const paperCodeGI = getPaperCode(blueprint, true, true);
    const topRightCodeGI = getPaperCode(blueprint, true, false);
    const paperCodeT = getPaperCode(blueprint, false, true);
    const subjectTitle = getSubjectTitle(blueprint);
    const termHeading = getTermHeading(blueprint, academicYear);
    const setLetter = (blueprint.setId || 'A').replace(/SET\s+/i, '').trim().charAt(0).toUpperCase();

    // ── Header ─────────────────────────────────────────────────────────────
    const examTitle = formatAnswerKeyExamTitle(blueprint.examTerm, blueprint.academicYear);

    const isAT = blueprint.subject.includes('AT');
    const subjectEnglish = isAT ? "First Language Paper I" : "First Language Paper II";
    const subjectTamil = isAT ? "தமிழ் முதல் தாள்" : "தமிழ் இரண்டாம் தாள்";
    const subjectCode = isAT ? "AT" : "BT";
    const isSSLC = blueprint.examTerm === ExamTerm.SSLC;

    const Header = () => {
        if (isSSLC) {
            return (
                <div className="ak-hdr" style={{ pageBreakInside: 'avoid', breakInside: 'avoid', marginBottom: '10px', color: '#000', textAlign: 'center', borderTop: '1px solid #000', borderBottom: '1px solid #000', padding: '6px 0' }}>
                    <h1 style={{ margin: 0, fontFamily: "'Times New Roman', serif", fontSize: '16pt', fontWeight: 'bold' }}>
                        Proforma for Scoring Key &amp; Marking Scheme
                    </h1>
                </div>
            );
        }

        return (
            <div className="ak-hdr" style={{ pageBreakInside: 'avoid', breakInside: 'avoid', marginBottom: '20px', color: '#000' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', padding: '8px 10px', gap: '8px' }}>
                    <div style={{
                        background: '#000000',
                        color: '#ffffff',
                        padding: '7px 13px',
                        borderRadius: '2px',
                        fontSize: '18pt',
                        fontWeight: 'bold',
                        fontFamily: "'Times New Roman', serif",
                        flexShrink: 0,
                        textAlign: 'center',
                        whiteSpace: 'nowrap',
                        alignSelf: 'flex-start',
                        marginTop: '2px',
                    }}>
                        {setLetter}
                    </div>

                    <div style={{ flex: 1, textAlign: 'center', lineHeight: '1.5' }}>
                        <h1 style={{ margin: 0, fontFamily: "'TAU-Urai', serif", fontSize: '25pt', lineHeight: 1.2, fontWeight: 'bold' }}>
                            {'சமக்ர சிக்\u200Cஷா கேரளம்'}
                        </h1>
                        <h2 style={{ margin: 0, fontFamily: "'TAU-Paalai', serif", fontSize: '19pt', lineHeight: 1.25, fontWeight: 'bold' }}>
                            {renderTimesNewRomanNumbers(examTitle)}
                        </h2>
                        <h4 style={{ margin: 0, fontFamily: "'Times New Roman', serif", fontSize: '13pt', lineHeight: 1.25, fontWeight: 'bold' }}>
                            {subjectEnglish}
                        </h4>
                        <h4 style={{ margin: 0, fontFamily: "'TAU-Paalai', serif", fontSize: '13pt', lineHeight: 1.25, fontWeight: 'bold' }}>
                            {subjectTamil} (<span style={{ fontFamily: "'Times New Roman', serif" }}>{subjectCode}</span>)
                        </h4>
                    </div>

                    <div style={{
                        background: '#000000',
                        color: '#ffffff',
                        padding: '7px 13px',
                        borderRadius: '2px',
                        fontSize: '13pt',
                        fontWeight: 'bold',
                        fontFamily: "'Times New Roman', serif",
                        flexShrink: 0,
                        textAlign: 'center',
                        whiteSpace: 'nowrap',
                        alignSelf: 'flex-start',
                        marginTop: '2px',
                    }}>
                        {topRightCodeGI}
                    </div>
                </div>

                <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '10px 10px',
                    fontFamily: "'TAU-Paalai', serif",
                    fontSize: '11pt',
                }}>
                    <div style={{ fontWeight: 'bold' }}>
                        <div>நேரம்: <span style={{ fontFamily: "'Times New Roman', serif" }}>90</span> நிமிடம்</div>
                        <div>சிந்தனை நேரம்: <span style={{ fontFamily: "'Times New Roman', serif" }}>15</span> நிமிடம்</div>
                    </div>
                    <div style={{ textAlign: 'right', fontWeight: 'bold' }}>
                        <div>வகுப்பு: <span style={{ fontFamily: "'Times New Roman', serif" }}>{blueprint.classLevel}</span></div>
                        <div>மதிப்பெண்: <span style={{ fontFamily: "'Times New Roman', serif" }}>{fmtMarksStr(blueprint.totalMarks)}</span></div>
                    </div>
                </div>

                <div style={{
                    textAlign: 'center',
                    fontFamily: "'Times New Roman', serif",
                    fontSize: '11pt',
                    fontWeight: 'bold',
                    letterSpacing: '2px',
                    padding: '10px 0',
                    borderTop: '1px solid #000000',
                    borderBottom: '1px solid #000000',
                }}>
                    ANSWER KEY &amp; SCORING INDICATORS
                </div>
            </div>
        );
    };

    // ── Q.No cell ── number on first line, (அ)/(ஆ) on second line ──────────
    const QNoCell = ({ num, suffix }: { num: number; suffix?: string }) => (
        <td className="border border-black p-1 text-center font-bold" style={{ verticalAlign: 'middle', fontSize: '12px' }}>
            <div className="qno-cell">
                <span className="english-font" style={{ fontFamily: "'Times New Roman', serif", fontSize: '12px' }}>{num}</span>
                {suffix && <span className="tamil-font" style={{ fontSize: '12px' }}>{suffix}</span>}
            </div>
        </td>
    );

    // ── Table rows ──────────────────────────────────────────────────────────
    const allRowsJsx = sortedItems.map((item, index) => {
        const breakClass = item.marksPerQuestion <= 2 ? 'avoid-break' : 'allow-break';
        const breakStyle = item.marksPerQuestion <= 2 
            ? { pageBreakInside: 'avoid' as const, breakInside: 'avoid' as const } 
            : { pageBreakInside: 'auto' as const, breakInside: 'auto' as const };
        return (
            <tbody
                key={item.id}
                className={breakClass}
                style={breakStyle}
            >
                {!item.hasInternalChoice ? (
                    <tr className={`text-black ${breakClass}`} style={breakStyle}>
                        <QNoCell num={index + 1} />
                        <td className="border border-black p-1 text-center font-bold english-font" style={{ fontFamily: "'Times New Roman', serif", fontSize: '12px' }}>{formatMarks(item.marksPerQuestion)}</td>
                        <td className="border border-black p-1 text-left">
                            {renderItemAnswerJsx(item)}
                        </td>
                        <td className="border border-black p-1 align-top text-black" style={{ fontSize: '12px' }}>
                            {item.enableFurtherInfo && renderFurtherInfo(item.furtherInfo)}
                        </td>
                    </tr>
                ) : (
                    <>
                        <tr className={`text-black ${breakClass}`} style={breakStyle}>
                            <QNoCell num={index + 1} suffix="(அ)" />
                            <td className="border border-black p-1 text-center font-bold english-font" style={{ fontFamily: "'Times New Roman', serif", fontSize: '12px' }}>{formatMarks(item.marksPerQuestion)}</td>
                            <td className="border border-black p-1 text-left">
                                {renderItemAnswerJsx(item)}
                            </td>
                            <td className="border border-black p-1 align-top text-black" style={{ fontSize: '12px' }}>
                                {item.enableFurtherInfo && renderFurtherInfo(item.furtherInfo)}
                            </td>
                        </tr>
                        <tr className={`text-black ${breakClass}`} style={breakStyle}>
                            <QNoCell num={index + 1} suffix="(ஆ)" />
                            <td className="border border-black p-1 text-center font-bold english-font" style={{ fontFamily: "'Times New Roman', serif", fontSize: '12px' }}>{formatMarks(item.marksPerQuestionB ?? item.marksPerQuestion)}</td>
                            <td className="border border-black p-1 text-left">
                                {renderItemAnswerJsx(item, true)}
                            </td>
                            <td className="border border-black p-1 align-top text-black" style={{ fontSize: '12px' }}>
                                {item.enableFurtherInfoB && renderFurtherInfo(item.furtherInfoB)}
                            </td>
                        </tr>
                    </>
                )}
            </tbody>
        );
    });

    // ── Main render ─────────────────────────────────────────────────────────
    return (
        <div className="w-full bg-gray-100 min-h-screen py-4 md:py-8 overflow-x-auto ak-view-root" data-paper-code={paperCodeGI}>
            {!isExportMode && (
                <div className="mb-3 sm:mb-6 p-2 sm:p-4 rounded-xl sm:rounded-2xl border transition-all no-print bg-white shadow-sm max-w-[210mm] mx-auto w-full">
                    {(blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed) ? (
                        <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 p-2.5 sm:p-4 rounded-lg sm:rounded-xl text-emerald-800">
                            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                                <CheckCircle2 className="text-emerald-500 shrink-0 w-5 h-5 sm:w-6 sm:h-6" />
                                <div className="min-w-0">
                                    <h4 className="font-bold text-[13px] sm:text-sm leading-tight">Question Paper &amp; Answer Key Confirmed</h4>
                                    <p className="text-[11px] sm:text-xs opacity-90 mt-0.5 leading-snug">Question paper and answer key have been confirmed successfully.</p>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className={`flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-4 p-2.5 sm:p-4 rounded-lg sm:rounded-xl border ${isAnswerConfirmable ? 'bg-blue-50 border-blue-200 text-blue-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                            <div className="flex items-start gap-2 sm:gap-3 min-w-0">
                                {isAnswerConfirmable ? (
                                    <CheckCircle2 className="text-blue-500 shrink-0 mt-0.5 w-5 h-5 sm:w-6 sm:h-6" />
                                ) : (
                                    <AlertTriangle className="text-amber-500 shrink-0 mt-0.5 w-5 h-5 sm:w-6 sm:h-6" />
                                )}
                                <div>
                                    <h4 className="font-bold text-sm">
                                        {isAnswerConfirmable 
                                            ? 'Ready to Confirm' 
                                            : 'Pending Confirmation'
                                        }
                                    </h4>
                                    {answerValidationErrors.length > 0 ? (
                                        <ul className="text-xs list-disc list-inside mt-1 space-y-0.5 opacity-90">
                                            {answerValidationErrors.map((err, idx) => (
                                                <li key={idx}>{err}</li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="text-xs opacity-90 mt-0.5">All answers have been filled out correctly.</p>
                                    )}
                                </div>
                            </div>
                            {isAnswerConfirmable && onConfirmAnswerKey && (
                                <button
                                    onClick={async () => {
                                        const res = await Swal.fire({
                                            title: 'Are you sure?',
                                            text: 'Once confirmed, you will not be able to edit the answer key. Do you want to proceed?',
                                            icon: 'warning',
                                            showCancelButton: true,
                                            confirmButtonColor: '#2563eb',
                                            cancelButtonColor: '#64748b',
                                            confirmButtonText: 'ஆம், உறுதிசெய்',
                                            cancelButtonText: 'ரத்து செய்'
                                        });
                                        if (res.isConfirmed) {
                                            onConfirmAnswerKey();
                                        }
                                    }}
                                    className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-all shadow-md shadow-blue-100 flex items-center gap-1.5 shrink-0 self-start md:self-center cursor-pointer border-0"
                                >
                                    <CheckCircle2 size={14} /> Confirm Answer Key
                                </button>
                            )}
                        </div>
                    )}
                    {grammarErrorAlerts.length > 0 && (
                        <div className="mt-3 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-800">
                            <AlertTriangle className="text-rose-500 shrink-0 mt-0.5" size={20} />
                            <div>
                                <h4 className="font-bold text-xs">விடைகளில் இலக்கண / எழுத்துப் பிழை எச்சரிக்கைகள் ({grammarErrorAlerts.length})</h4>
                                <ul className="text-xs list-disc list-inside mt-1 space-y-0.5">
                                    {grammarErrorAlerts.map((alertText, idx) => (
                                        <li key={idx}>{alertText}</li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    )}
                </div>
            )}
            <div
                className={`mx-auto bg-white shadow-2xl transition-all duration-300 relative ak-paper-container ${isLandscape ? 'landscape' : 'portrait'}`}
                style={{
                    width: containerWidth,
                    minHeight: isLandscape ? '210mm' : '297mm',
                    boxSizing: 'border-box',
                    padding: '15mm',
                }}
            >
                <Header />

                <table className="w-full border-collapse border border-black table-fixed ak-main-table">
                    <thead>
                        <tr className="bg-gray-100 text-black print:bg-gray-100" style={{ fontSize: '12px' }}>
                            <th className="border border-black p-2 font-bold w-[8%] text-center english-font" style={{ fontSize: '12px' }}>Q. No</th>
                            <th className="border border-black p-2 font-bold w-[8%] text-center english-font" style={{ fontSize: '12px' }}>Score</th>
                            <th className="border border-black p-2 font-bold w-[59%] text-center english-font" style={{ fontSize: '12px' }}>Answer / Value Points</th>
                            <th className="border border-black p-2 font-bold w-[25%] text-center english-font" style={{ fontSize: '12px' }}>Further Information</th>
                        </tr>
                    </thead>
                    {allRowsJsx}
                </table>
            </div>

            <style dangerouslySetInnerHTML={{ __html: `
                ${sharedStyles(FST, FSE, activeSettings.fontFamily, activeSettings.fontFamilyEnglish)}
                
                /* Dynamic font size overrides for HTML view */
                .ak-view-root,
                .ak-view-root table,
                .ak-view-root th,
                .ak-view-root td,
                .ak-view-root div,
                .ak-view-root span,
                .ak-view-root p {
                    font-size: ${FSE};
                }
                .ak-view-root .ak-main-table .tamil-font {
                    font-size: 12px !important;
                    font-family: '${activeSettings.fontFamily || 'TAU-Paalai'}', serif !important;
                }
                .ak-view-root .ak-main-table .english-font {
                    font-size: 12px !important;
                    font-family: '${activeSettings.fontFamilyEnglish || 'Times New Roman'}', serif !important;
                }
                .ak-view-root .further-information-content,
                .ak-view-root .further-information-content * {
                    font-size: 12px !important;
                    line-height: 1.4 !important;
                }
                .ak-view-root .further-information-content.tamil-font,
                .ak-view-root .further-information-content .tamil-font {
                    font-family: 'Times New Roman', '${activeSettings.fontFamily || 'TAU-Paalai'}', serif !important;
                    font-size: 12px !important;
                }
                .ak-view-root .further-information-content .english-font {
                    font-family: 'Times New Roman', serif !important;
                    font-size: 12px !important;
                }
                .ak-view-root .discourse-title {
                    font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
                    font-weight: bold !important;
                    font-size: 12px !important;
                    line-height: 1.35 !important;
                }
                .ak-view-root .ak-main-table .text-sm,
                .ak-view-root .ak-main-table .text-xs,
                .ak-view-root .ak-main-table td,
                .ak-view-root .ak-main-table th,
                .ak-view-root .ak-main-table div {
                    font-size: 12px !important;
                }
                .ak-view-root .qno-cell,
                .ak-view-root .qno-cell span,
                .ak-view-root .qno-cell .english-font,
                .ak-view-root .qno-cell .tamil-font {
                    font-size: 12px !important;
                }
                .ak-view-root .answer-key-content,
                .ak-view-root .answer-key-content * {
                    font-size: 12px !important;
                }
                .ak-view-root .answer-key-content .tamil-font,
                .ak-view-root .answer-key-content .tamil-heading-font,
                .ak-view-root .answer-key-content .answer-prompt-heading,
                .ak-view-root .answer-key-content .rubric-point {
                    font-family: 'Times New Roman', '${activeSettings.fontFamily || 'TAU-Paalai'}', serif !important;
                    font-size: 12px !important;
                }
                .ak-view-root .answer-key-content .discourse-title {
                    font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
                    font-weight: bold !important;
                    font-size: 12px !important;
                }
                .ak-view-root .answer-key-content .english-font,
                .ak-view-root .answer-key-content .rubric-mark,
                .ak-view-root .answer-key-content .mark-indicator,
                .ak-view-root .answer-key-content .answer-number-symbol,
                .ak-view-root .answer-key-content .discourse-indicators-table td:last-child {
                    font-family: 'Times New Roman', serif !important;
                    font-size: 12px !important;
                }

                @media screen {
                    .ak-view-root {
                        background-color: #f3f4f6;
                    }
                }

                @media print {
                    @page {
                        size: A4 portrait;
                        margin: 15mm 15mm 20mm 15mm;
                    }
                    body {
                        background: white !important;
                        margin: 0 !important;
                        padding: 0 !important;
                    }
                    .ak-view-root {
                        padding: 0 !important;
                        margin: 0 !important;
                        background: white !important;
                        overflow: visible !important;
                    }
                    .ak-paper-container {
                        width: 100% !important;
                        min-height: 0 !important;
                        box-shadow: none !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        border: none !important;
                    }
                    .ak-main-table {
                        width: 100% !important;
                        border-collapse: collapse !important;
                    }
                    thead {
                        display: table-header-group !important;
                    }
                    tbody {
                        page-break-inside: auto !important;
                        break-inside: auto !important;
                    }
                    tr.avoid-break, tbody.avoid-break, .avoid-break {
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                    }
                    tr.allow-break, tbody.allow-break, .allow-break {
                        page-break-inside: auto !important;
                        break-inside: auto !important;
                    }
                    .no-print {
                        display: none !important;
                    }
                    /* Hide any Edit Blueprint header/icon outside the answer key paper */
                    .ak-view-root ~ * ,
                    [class*="edit-blueprint"],
                    [class*="blueprint-header"],
                    [data-print-hide="true"] {
                        display: none !important;
                    }
                    .ak-hdr {
                        page-break-after: avoid !important;
                    }
                }

                .ak-main-table td {
                    vertical-align: top;
                }
                .ak-main-table th {
                    vertical-align: middle;
                }
                
                /* Ensure Tamil fonts are properly loaded/applied */
                .tamil-font {
                    font-family: 'TAU-Paalai', serif !important;
                }
            ` }} />
        </div>
    );
};

export default AnswerKeyView;

// =============================================================================
// PDF HTML GENERATOR  –  Use this with Puppeteer for pixel-perfect PDF export
// =============================================================================

export const generateAnswerKeyPdfHtml = (
    blueprint: Blueprint,
    curriculum: Curriculum | null,
    discourses: Discourse[] = [],
    settings?: ReportSettings
): string => {
    // ── settings ────────────────────────────────────────────────────────────
    const s = (settings || { orientation: 'p', paperSize: 'A4', fontSizeTamil: 14, fontSizeEnglish: 11 }) as any;
    const isLandscape = s.orientation === 'l';
    const paperSize = s.paperSize || 'A4';
    const FST = s.fontSizeTamil ? `${s.fontSizeTamil}pt` : '14pt';
    const FSE = s.fontSizeEnglish ? `${s.fontSizeEnglish}pt` : (s.fontSizeBody ? `${s.fontSizeBody}pt` : '11pt');

    const pageWidth = paperSize === 'Legal'
        ? (isLandscape ? '355.6mm' : '215.9mm')
        : (isLandscape ? '297mm' : '210mm');
    const pageHeight = paperSize === 'Legal'
        ? (isLandscape ? '215.9mm' : '355.6mm')
        : (isLandscape ? '210mm' : '297mm');

    const sortedItems = sortBlueprintItems(blueprint.items, curriculum);

    // ── derived values ───────────────────────────────────────────────────────
    const academicYear = blueprint.academicYear || getAcademicYear();
    const paperCodeGI = getPaperCode(blueprint, true, true);
    const topRightCodeGI = getPaperCode(blueprint, true, false);
    const paperCodeT = getPaperCode(blueprint, false, true);
    const subjectTitle = getSubjectTitle(blueprint);
    const termHeading = getTermHeading(blueprint, academicYear);
    const setLetter = (blueprint.setId || 'A').replace(/SET\s+/i, '').trim().charAt(0).toUpperCase();

    // ── header HTML ──────────────────────────────────────────────────────────
    const examTitle = formatAnswerKeyExamTitle(blueprint.examTerm, blueprint.academicYear);

    const isAT = blueprint.subject.includes('AT');
    const subjectEnglish = isAT ? "First Language Paper I" : "First Language Paper II";
    const subjectTamil = isAT ? "தமிழ் முதல் தாள்" : "தமிழ் இரண்டாம் தாள்";
    const subjectCode = isAT ? "AT" : "BT";
    const isSSLC = blueprint.examTerm === ExamTerm.SSLC;

    const headerHtml = isSSLC
        ? `
<div class="ak-hdr" style="page-break-inside:avoid;break-inside:avoid;margin-bottom:10px;color:#000;text-align:center;border-top:1px solid #000;border-bottom:1px solid #000;padding:6px 0;">
  <h1 style="margin:0;font-family:'Times New Roman',serif;font-size:16pt;font-weight:bold;">
    Proforma for Scoring Key &amp; Marking Scheme
  </h1>
</div>`
        : `
<div class="ak-hdr" style="page-break-inside:avoid;break-inside:avoid;margin-bottom:20px;color:#000;">

  <!-- Row 1: Set | Title | PaperCode -->
  <div style="display:flex;align-items:flex-start;padding:8px 10px;gap:8px;">
    <div style="background:#000000;color:#ffffff;border-radius:2px;padding:7px 13px;
                font-size:18pt;font-weight:bold;font-family:'Times New Roman',serif;
                flex-shrink:0;text-align:center;white-space:nowrap;display:inline-block;align-self:flex-start;margin-top:2px;">
      ${setLetter}
    </div>
    <div style="flex:1;text-align:center;line-height:1.5;">
      <h1 style="margin:0;font-family:'TAU-Urai',serif;font-size:25pt;line-height:1.2;font-weight:bold;">
        சமக்ர சிக்\u200Cஷா கேரளம்
      </h1>
      <h2 style="margin:0;font-family:'TAU-Paalai',serif;font-size:19pt;line-height:1.25;font-weight:bold;">
        ${wrapTimesNewRomanNumbers(examTitle)}
      </h2>
      <h4 style="margin:0;font-family:'Times New Roman',serif;font-size:13pt;line-height:1.25;font-weight:bold;">
        ${subjectEnglish}
      </h4>
      <h4 style="margin:0;font-family:'TAU-Paalai',serif;font-size:13pt;line-height:1.25;font-weight:bold;">
        ${subjectTamil} (<span style="font-family:'Times New Roman',serif;">${subjectCode}</span>)
      </h4>
    </div>
    <div style="background:#000000;color:#ffffff;border-radius:2px;padding:7px 13px;
                font-size:13pt;font-weight:bold;font-family:'Times New Roman',serif;
                flex-shrink:0;text-align:center;white-space:nowrap;display:inline-block;align-self:flex-start;margin-top:2px;">
      ${topRightCodeGI}
    </div>
  </div>

  <!-- Row 2: Time / Class -->
  <div style="display:flex;justify-content:space-between;padding:10px 10px;
              font-family:'TAU-Paalai',serif;font-size:11pt;">
    <div style="font-weight:bold;">
      <div>நேரம்: <span style="font-family:'Times New Roman',serif;">90</span> நிமிடம்</div>
      <div>சிந்தனை நேரம்: <span style="font-family:'Times New Roman',serif;">15</span> நிமிடம்</div>
    </div>
    <div style="text-align:right;font-weight:bold;">
      <div>வகுப்பு: <span style="font-family:'Times New Roman',serif;">${blueprint.classLevel}</span></div>
      <div>மதிப்பெண்: <span style="font-family:'Times New Roman',serif;">${fmtMarksStr(blueprint.totalMarks)}</span></div>
    </div>
  </div>

  <!-- Row 3: Section title -->
  <div style="text-align:center;font-family:'Times New Roman',serif;font-size:11pt;
              font-weight:bold;letter-spacing:2px;padding:10px 0;border-top:1px solid #000000;border-bottom:1px solid #000000;">
    ANSWER KEY &amp; SCORING INDICATORS
  </div>

</div>`;

    // ── table header ─────────────────────────────────────────────────────────
    const tableHeaderHtml = `
      <thead>
        <tr style="background:#f9fafb;color:#000;font-size:12px;">
          <th style="border:1px solid #000;padding:4px;width:8%;text-align:center;font-family:'Times New Roman',serif;font-size:12px;font-weight:normal;">Q. No</th>
          <th style="border:1px solid #000;padding:4px;width:8%;text-align:center;font-family:'Times New Roman',serif;font-size:12px;font-weight:normal;">Score</th>
          <th style="border:1px solid #000;padding:4px;width:59%;text-align:center;font-family:'Times New Roman',serif;font-size:12px;font-weight:normal;">Answer / Value Points</th>
          <th style="border:1px solid #000;padding:4px;width:25%;text-align:center;font-family:'Times New Roman',serif;font-size:12px;font-weight:normal;">Further Information</th>
        </tr>
      </thead>`;

    // ── Q.No cell builder ─────────────────────────────────────────────────────
    const qNoTd = (num: number, suffix?: string) => `
      <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:bold;font-size:12px;vertical-align:middle;">
        <div class="qno-cell" style="display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.3;">
          <span class="english-font" style="font-family:'Times New Roman',serif;font-size:12px;">${num}</span>
          ${suffix ? `<span class="tamil-font" style="font-family:'TAU-Paalai',serif;font-size:12px;">${suffix}</span>` : ''}
        </div>
      </td>`;

    // ── table rows ────────────────────────────────────────────────────────────
    const rowsHtml = sortedItems.map((item, index) => {
        const ansA = buildItemAnswerHtml(item, discourses, false);
        const ansB = buildItemAnswerHtml(item, discourses, true);
        const marksB = item.marksPerQuestionB ?? item.marksPerQuestion;
        const furtherA = buildFurtherInfoHtml(item.furtherInfo);
        const furtherB = buildFurtherInfoHtml(item.furtherInfoB);

        const ansCell = (html: string) =>
            html
                ? `<div class="answer-key-content" style="font-family:'TAU-Paalai','Times New Roman',serif;font-size:12px;line-height:1.4;">${html}</div>`
                : `<span style="color:#000;font-style:italic;font-size:12px;">(விடை சேர்க்கப்படவில்லை)</span>`;

        const furtherCell = (html: string) =>
            html ? `<div class="further-information-content tamil-font" style="font-family:'TAU-Paalai',serif;font-size:12px;white-space:pre-wrap;">${html}</div>` : '';

        const breakClass = item.marksPerQuestion <= 2 ? 'avoid-break' : 'allow-break';
        const tbodyClass = ` class="${breakClass}"`;
        const trClass = ` class="${breakClass}"`;

        if (!item.hasInternalChoice) {
            return `
              <tbody${tbodyClass}>
                <tr${trClass} style="color:#000;min-height:30px;">
                  ${qNoTd(index + 1)}
                  <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:bold;font-family:'Times New Roman',serif;font-size:12px;">${fmtMarksStr(item.marksPerQuestion)}</td>
                  <td style="border:1px solid #000;padding:4px;text-align:left;">${ansCell(ansA)}</td>
                  <td style="border:1px solid #000;padding:4px;vertical-align:top;font-size:12px;">${furtherCell(item.enableFurtherInfo ? furtherA : '')}</td>
                </tr>
              </tbody>`;
        }

        return `
          <tbody${tbodyClass}>
            <tr${trClass} style="color:#000;min-height:30px;">
              ${qNoTd(index + 1, '(அ)')}
              <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:bold;font-family:'Times New Roman',serif;font-size:12px;">${fmtMarksStr(item.marksPerQuestion)}</td>
              <td style="border:1px solid #000;padding:4px;text-align:left;">${ansCell(ansA)}</td>
              <td style="border:1px solid #000;padding:4px;vertical-align:top;font-size:12px;">${furtherCell(item.enableFurtherInfo ? furtherA : '')}</td>
            </tr>
            <tr${trClass} style="color:#000;min-height:30px;">
              ${qNoTd(index + 1, '(ஆ)')}
              <td style="border:1px solid #000;padding:4px;text-align:center;font-weight:bold;font-family:'Times New Roman',serif;font-size:12px;">${fmtMarksStr(marksB)}</td>
              <td style="border:1px solid #000;padding:4px;text-align:left;">${ansCell(ansB)}</td>
              <td style="border:1px solid #000;padding:4px;vertical-align:top;font-size:12px;">${furtherCell(item.enableFurtherInfoB ? furtherB : '')}</td>
            </tr>
          </tbody>`;
    }).join('');

    // ── complete HTML document ────────────────────────────────────────────────
    return `<!DOCTYPE html>
<html lang="ta">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Answer Key – ${blueprint.subject}</title>
  <style>
    /* ── Page layout ── */
    @page {
      size: ${pageWidth} ${pageHeight};
      margin: 15mm 15mm 20mm 15mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0;
      background: #fff;
      color: #000;
    }
    body {
      font-family: 'Times New Roman', 'TAU-Paalai', serif;
      font-size: ${FST};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    /* ── Page break control ── */
    tbody {
      page-break-inside: auto;
      break-inside: auto;
    }
    .avoid-break, tr.avoid-break, tbody.avoid-break {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    /* Allow long rows (3+ mark questions) to break across pages naturally */
    .allow-break, tr.allow-break, tbody.allow-break {
      page-break-inside: auto;
      break-inside: auto;
    }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }

    /* ── Table ── */
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }

    /* ── Shared component styles ── */
    ${sharedStyles(FST, FSE, s.fontFamily, s.fontFamilyEnglish)}

    /* Dynamic font size overrides for PDF export */
    .pdf-page,
    .pdf-page table,
    .pdf-page th,
    .pdf-page td,
    .pdf-page div,
    .pdf-page span,
    .pdf-page p {
        font-size: ${FSE};
    }
    .pdf-page table .tamil-font {
        font-size: 12px !important;
        font-family: '${s.fontFamily || 'TAU-Paalai'}', serif !important;
    }
    .pdf-page table .english-font {
        font-size: 12px !important;
        font-family: '${s.fontFamilyEnglish || 'Times New Roman'}', serif !important;
    }
    .pdf-page .further-information-content,
    .pdf-page .further-information-content * {
        font-size: 12px !important;
        line-height: 1.4 !important;
    }
    .pdf-page .further-information-content.tamil-font,
    .pdf-page .further-information-content .tamil-font {
        font-family: 'Times New Roman', '${s.fontFamily || 'TAU-Paalai'}', serif !important;
        font-size: 12px !important;
    }
    .pdf-page .further-information-content .english-font {
        font-family: 'Times New Roman', serif !important;
        font-size: 12px !important;
    }
    .pdf-page .discourse-title {
        font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
        font-weight: bold !important;
        font-size: 12px !important;
        line-height: 1.35 !important;
    }
    .pdf-page table td,
    .pdf-page table th,
    .pdf-page table div {
        font-size: 12px !important;
    }
    .pdf-page .qno-cell,
    .pdf-page .qno-cell span,
    .pdf-page .qno-cell .english-font,
    .pdf-page .qno-cell .tamil-font {
        font-size: 12px !important;
    }
    .pdf-page .answer-key-content,
    .pdf-page .answer-key-content * {
        font-size: 12px !important;
    }
    .pdf-page .answer-key-content .tamil-font,
    .pdf-page .answer-key-content .tamil-heading-font,
    .pdf-page .answer-key-content .answer-prompt-heading,
    .pdf-page .answer-key-content .rubric-point {
        font-family: 'Times New Roman', '${s.fontFamily || 'TAU-Paalai'}', serif !important;
        font-size: 12px !important;
    }
    .pdf-page .answer-key-content .discourse-title {
        font-family: 'TAU-Paalai', 'Times New Roman', serif !important;
        font-weight: bold !important;
        font-size: 12px !important;
    }
    .pdf-page .answer-key-content .english-font,
    .pdf-page .answer-key-content .rubric-mark,
    .pdf-page .answer-key-content .mark-indicator,
    .pdf-page .answer-key-content .answer-number-symbol,
    .pdf-page .answer-key-content .discourse-indicators-table td:last-child {
        font-family: 'Times New Roman', serif !important;
        font-size: 12px !important;
    }

    /* ── Answer content ── */
    .answer-key-content p { margin: 0 0 2px 0; }

    /* ── Print footer via Puppeteer displayHeaderFooter ──
       CSS @page @bottom-* rules above handle WeasyPrint/paged.js.
       For Puppeteer, use displayHeaderFooter:true with footerTemplate containing
       pageNumber and totalPages spans, plus paperCode on left and right.
       Set margin.bottom to '22mm' to accommodate the footer height.
    */
  </style>
</head>
<body>
  <div class="pdf-page" style="position:relative; min-height:${pageHeight}; padding-bottom:20mm;" data-paper-code="${paperCodeGI}">
    ${headerHtml}
    <table>
      ${tableHeaderHtml}
      ${rowsHtml}
    </table>
  </div>
</body>
</html>`;
};
