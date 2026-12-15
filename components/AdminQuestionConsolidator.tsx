import React, { useEffect, useMemo, useState, useRef } from 'react';
import Swal from 'sweetalert2';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { Check, Copy, FileText, Download, FileDown, ChevronLeft, ChevronRight, SlidersHorizontal, RotateCcw } from 'lucide-react';
import { getBlueprints, getQuestionPaperTypes, getUsers, saveBlueprint, getManagedExams, isBlueprintExamActive } from '../services/db';
import { Blueprint, ManagedExam, QuestionPaperType, User } from '../types';
import { buildFullQuestionPaperHTML } from './pdfEngine';
import { buildMeasuredQuestionPaperDocument, buildQuestionPaperDocument } from '../questionPaper/questionPaperDocument';
import type { QuestionPaperDocument } from '../questionPaper/questionPaperDocument';
import { buildQuestionSequence } from '../questionPaper/questionSequence';
import { buildHeaderMeta, buildIdentity } from '../questionPaper/questionRenderer';
import { normalizeQuestionPaperLayout } from '../questionPaper/layoutTypes';
import { getDefaultExamSelection, getExamSelectionKey, normalizeAcademicYear } from '../utils/examSelection';

const removeScriptsFromHtml = (html: string) => {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    parsed.querySelectorAll('script').forEach(script => script.remove());
    parsed.querySelectorAll('*').forEach(el => {
        for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase();
            if (
                name.startsWith('on') ||
                ((name === 'href' || name === 'src') && attr.value.trim().toLowerCase().startsWith('javascript:'))
            ) {
                el.removeAttribute(attr.name);
            }
        }
    });
    return `<!DOCTYPE html>${parsed.documentElement.outerHTML}`;
};

const AdminQuestionConsolidator = () => {
    const [rawBlueprints, setRawBlueprints] = useState<Blueprint[]>([]);
    const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'unconfirmed'>('all');
    const [paperTypes, setPaperTypes] = useState<QuestionPaperType[]>([]);
    const [users, setUsers] = useState<User[]>([]);
    const [managedExams, setManagedExams] = useState<ManagedExam[]>([]);
    const [selectedExamKey, setSelectedExamKey] = useState('');
    const [selectedBlueprintId, setSelectedBlueprintId] = useState('');
    const [copied, setCopied] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isExportingPdf, setIsExportingPdf] = useState(false);
    const [isExportingDocx, setIsExportingDocx] = useState(false);
    const [workingText, setWorkingText] = useState('');
    const [questionPaperLayoutDraft, setQuestionPaperLayoutDraft] = useState<Record<string, any>>({});
    const [massViewDocument, setMassViewDocument] = useState<QuestionPaperDocument | null>(null);
    const [isLayoutSidebarOpen, setIsLayoutSidebarOpen] = useState(false);

    const activeRawBlueprints = useMemo(
        () => rawBlueprints.filter(bp => isBlueprintExamActive(bp, managedExams, { includeHidden: true })),
        [rawBlueprints, managedExams]
    );

    const blueprints = useMemo(() => {
        // Group all active raw blueprints by key first to aggregate all teachers (owners)
        const groups: Record<string, Blueprint[]> = {};
        activeRawBlueprints.forEach(bp => {
            const academicYear = normalizeAcademicYear(bp.academicYear || getDefaultExamSelection().academicYear);
            const key = `${bp.classLevel}-${bp.subject}-${bp.questionPaperTypeId}-${bp.setId || 'Set A'}-${bp.examTerm}-${academicYear}`;
            if (!groups[key]) groups[key] = [];
            groups[key].push(bp);
        });

        // Filter the grouped exams based on the selected status filter (checking question/answer key confirmation)
        const filteredGroups = Object.entries(groups).filter(([key, group]) => {
            if (statusFilter === 'confirmed') {
                return group.some(bp => bp.isQuestionConfirmed === true || bp.isAnswerKeyConfirmed === true);
            }
            if (statusFilter === 'unconfirmed') {
                return group.some(bp => bp.isQuestionConfirmed !== true && bp.isAnswerKeyConfirmed !== true);
            }
            return true; // 'all'
        });

        // Map each group to a representative blueprint containing allOwners
        const uniqueList = filteredGroups.map(([key, group]) => {
            const sortedGroup = [...group].sort((a, b) => {
                const aConfirmed = !!(a.isQuestionConfirmed || a.isAnswerKeyConfirmed);
                const bConfirmed = !!(b.isQuestionConfirmed || b.isAnswerKeyConfirmed);
                if (aConfirmed && !bConfirmed) return -1;
                if (!aConfirmed && bConfirmed) return 1;
                return new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime();
            });
            const representative = { ...sortedGroup[0] };
            (representative as any).allOwners = group.map(b => b.ownerId).filter(Boolean);
            return representative;
        });

        const sortedList = uniqueList.sort((a, b) => {
            const parseClass = (c: any) => {
                if (c === 'SSLC') return 11;
                return parseInt(c) || 0;
            };
            const classDiff = parseClass(a.classLevel) - parseClass(b.classLevel);
            if (classDiff !== 0) return classDiff;

            const setA = (a.setId || '').toUpperCase();
            const setB = (b.setId || '').toUpperCase();
            const setDiff = setA.localeCompare(setB);
            if (setDiff !== 0) return setDiff;

            return a.subject.localeCompare(b.subject);
        });

        return sortedList;
    }, [activeRawBlueprints, statusFilter]);

    const examOptions = useMemo(() => {
        const latestByExam = new Map<string, { key: string; examTerm: string; academicYear: string; latestAt: number }>();
        activeRawBlueprints.forEach(bp => {
            const academicYear = normalizeAcademicYear(bp.academicYear || getDefaultExamSelection().academicYear);
            const key = getExamSelectionKey(bp.examTerm, academicYear);
            const ts = new Date(bp.createdAt || bp.updatedAt).getTime() || 0;
            const current = latestByExam.get(key);
            if (!current || ts > current.latestAt) {
                latestByExam.set(key, { key, examTerm: bp.examTerm, academicYear, latestAt: ts });
            }
        });
        managedExams.filter(e => e.isActive).forEach(exam => {
            const academicYear = normalizeAcademicYear(exam.academicYear || getDefaultExamSelection().academicYear);
            const key = getExamSelectionKey(exam.examTerm, academicYear);
            if (!latestByExam.has(key)) {
                latestByExam.set(key, { key, examTerm: exam.examTerm, academicYear, latestAt: 0 });
            }
        });
        return Array.from(latestByExam.values()).sort((a, b) => b.latestAt - a.latestAt);
    }, [activeRawBlueprints, managedExams]);

    useEffect(() => {
        if (examOptions.length === 0) {
            setSelectedExamKey('');
            return;
        }
        if (examOptions.some(option => option.key === selectedExamKey)) return;

        const defaultSelection = getDefaultExamSelection();
        const defaultKey = getExamSelectionKey(defaultSelection.examTerm, defaultSelection.academicYear);
        setSelectedExamKey(examOptions.some(option => option.key === defaultKey) ? defaultKey : examOptions[0].key);
    }, [examOptions, selectedExamKey]);

    const examFilteredBlueprints = useMemo(() =>
        blueprints.filter(bp => getExamSelectionKey(
            bp.examTerm,
            normalizeAcademicYear(bp.academicYear || getDefaultExamSelection().academicYear)
        ) === selectedExamKey),
    [blueprints, selectedExamKey]);

    useEffect(() => {
        if (selectedBlueprintId && !examFilteredBlueprints.some(bp => bp.id === selectedBlueprintId)) {
            setSelectedBlueprintId('');
        }
    }, [examFilteredBlueprints, selectedBlueprintId]);

    const formatText = (text: string) => {
        if (!text) return '';
        return text.split('\n').map(line => {
            const tabbedLine = line.replace(/\t/g, '    ');
            if (!tabbedLine.trim()) return '';
            return tabbedLine.replace(/([A-Za-z0-9\-\:\(\)\.\,\|]+)/g, '<span style="font-family: \'Times New Roman\', serif;">$1</span>');
        }).join('<br/>');
    };

    const formatQuestionFonts = (html: string) => {
        if (!html) return '';
        if (typeof document === 'undefined') return html;
        try {
            const temp = document.createElement('div');
            temp.innerHTML = html;
            
            const walk = (node: Node) => {
                if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).style.fontFamily?.includes('Times New Roman')) {
                    return;
                }
                
                if (node.nodeType === Node.TEXT_NODE) {
                    const text = node.textContent || '';
                    const regex = /([A-Za-z0-9\-\:\(\)\.\,\|]+)/g;
                    if (regex.test(text)) {
                        const span = document.createElement('span');
                        span.innerHTML = text.replace(regex, '<span style="font-family: \'Times New Roman\', serif;">$1</span>');
                        node.parentNode?.replaceChild(span, node);
                    }
                } else {
                    const children = Array.from(node.childNodes);
                    children.forEach(walk);
                }
            };
            
            walk(temp);
            return temp.innerHTML;
        } catch (e) {
            console.error("Error formatting question fonts:", e);
            return html;
        }
    };

    const handlePaste = (e: React.ClipboardEvent) => {
        e.preventDefault();
        const text = e.clipboardData.getData('text/plain');
        if (!text) return;
        const formattedHtml = formatText(text);
        document.execCommand('insertHTML', false, formattedHtml);
    };

    const refreshData = async () => {
        setIsRefreshing(true);
        try {
            const [bps, pts, allUsers, exams] = await Promise.all([
                getBlueprints('all'),
                getQuestionPaperTypes(),
                getUsers(),
                getManagedExams().catch(() => [])
            ]);
            setRawBlueprints(bps || []);
            setPaperTypes(pts || []);
            setUsers(allUsers || []);
            setManagedExams(exams || []);
        } finally {
            setIsRefreshing(false);
        }
    };

    useEffect(() => { refreshData(); }, []);

    const userMap = useMemo(() => {
        const map: Record<string, string> = {};
        users.forEach(u => {
            map[u.id] = u.name;
        });
        return map;
    }, [users]);

    const selectedBlueprint = useMemo(() => examFilteredBlueprints.find(bp => bp.id === selectedBlueprintId), [examFilteredBlueprints, selectedBlueprintId]);
    const selectedPaperType = useMemo(() => paperTypes.find(t => t.id === selectedBlueprint?.questionPaperTypeId), [paperTypes, selectedBlueprint]);
    useEffect(() => {
        setQuestionPaperLayoutDraft((selectedBlueprint as any)?.questionPaperLayout || {});
    }, [selectedBlueprint?.id]);
    const questionPaperLayout = useMemo<Record<string, any>>(() => ({
        ...questionPaperLayoutDraft,
        pageSize: 'A4',
        orientation: 'portrait',
    }), [questionPaperLayoutDraft]);
    useEffect(() => {
        let active = true;
        if (!selectedBlueprint) {
            setMassViewDocument(null);
            return () => { active = false; };
        }
        setMassViewDocument(null);
        buildMeasuredQuestionPaperDocument({
            blueprint: selectedBlueprint,
            paperType: selectedPaperType,
            layout: questionPaperLayout,
            screenPreview: true,
            standalone: true,
        }).then(document => { if (active) setMassViewDocument(document); })
          .catch(error => { if (active) console.error('Question paper preview pagination failed:', error); });
        return () => { active = false; };
    }, [selectedBlueprint, selectedPaperType, questionPaperLayout]);
    const massViewPreviewHtml = useMemo(() => massViewDocument
        ? removeScriptsFromHtml(massViewDocument.html)
        : '', [massViewDocument]);

    const computePaperCode = (bp: Blueprint) => {
        const subject = bp.subject.includes('BT') ? 'BT' : 'AT';
        const codeMap: Record<string, string> = {
            '10-AT': 'T-1002', '10-BT': 'T-1012', '9-AT': 'T-902', '9-BT': 'T-912', '8-AT': 'T-802', '8-BT': 'T-812'
        };
        return codeMap[`${bp.classLevel}-${subject}`] || `T-${bp.classLevel}${subject === 'AT' ? '02' : '12'}`;
    };

    const paperCodeStr = useMemo(() => (selectedBlueprint ? computePaperCode(selectedBlueprint) : ''), [selectedBlueprint]);

    useEffect(() => {
        if (selectedBlueprint) {
            const blueprintWithLayout = {
                ...selectedBlueprint,
                questionPaperLayout,
            };
            setWorkingText(buildFullQuestionPaperHTML(blueprintWithLayout, selectedPaperType, paperCodeStr));
        }
    }, [selectedBlueprint, selectedPaperType, paperCodeStr, questionPaperLayout]);

    const extractPlainTextFromPaperHtml = (html: string, includeHeader: boolean) => {
        const temp = document.createElement('div');
        temp.innerHTML = html;
        if (!includeHeader) {
            const firstSection = temp.querySelector('.pdf-section-header');
            if (firstSection) {
                while (firstSection.previousSibling) firstSection.previousSibling.remove();
            } else {
                const firstQuestion = temp.querySelector('.pdf-question-block')
                    || Array.from(temp.children).find(element =>
                        element instanceof HTMLElement
                        && element.style.display === 'flex'
                        && !!element.querySelector(':scope > div[style*="width"]')
                    );
                if (firstQuestion) {
                    while (firstQuestion.previousSibling) firstQuestion.previousSibling.remove();
                }
            }
        }
        const parts: string[] = [];
        const collectText = (node: Node, insideQuestionText = false) => {
            if (node.nodeType === Node.TEXT_NODE) {
                parts.push(node.textContent || '');
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;

            const element = node as HTMLElement;
            if (element.tagName === 'BR') {
                parts.push('\n');
                return;
            }
            const isNoteItem = element.parentElement?.closest('.pdf-notes-box') && element.style.display === 'flex';
            const isNotesTitle = element.parentElement?.classList.contains('pdf-notes-box') && element.style.fontWeight === 'bold';
            const isCoverBlock = Boolean(element.closest('.pdf-cover-header')) && (
                /^H[1-6]$/.test(element.tagName)
                || element.style.display === 'flex'
                || element.style.marginTop !== ''
            );
            const isSectionOrEnd = element.classList.contains('pdf-section-header') || element.classList.contains('last-page-decoration');
            const isQuestionText = element.tagName === 'DIV' && element.style.flexGrow === '1' && element.style.textAlign === 'justify';
            const inQuestionText = insideQuestionText || isQuestionText;
            const isParagraphBreak = inQuestionText && !element.closest('td, th') && (element.tagName === 'P' || element.tagName === 'DIV');
            const isQuestion = element.classList.contains('pdf-question-block') || (element.tagName === 'DIV' && element.style.display === 'flex' && element.querySelector(':scope > div[style*="width"]'));
            const isTableRow = element.tagName === 'TR';
            const isListOrItem = element.tagName === 'UL' || element.tagName === 'OL' || element.tagName === 'LI';
            const needsNewline = isNoteItem || isNotesTitle || isCoverBlock || isSectionOrEnd || isQuestion || isTableRow || isParagraphBreak || isListOrItem;

            if (needsNewline) parts.push('\n');
            else if (element.tagName === 'DIV' || /^H[1-6]$/.test(element.tagName) || element.tagName === 'P') parts.push(' ');

            if (element.tagName === 'LI') {
                const parentTag = element.parentElement?.tagName;
                if (parentTag === 'OL') {
                    const liSiblings = Array.from(element.parentElement?.children || []).filter(c => c.tagName === 'LI');
                    const liIndex = liSiblings.indexOf(element);
                    parts.push(`${liIndex >= 0 ? liIndex + 1 : 1}. `);
                } else {
                    parts.push('• ');
                }
            }

            element.childNodes.forEach(child => collectText(child, inQuestionText));
            if (element.tagName === 'TD' || element.tagName === 'TH') parts.push('\t');
            if (needsNewline) parts.push('\n');
            else if (element.tagName === 'DIV' || /^H[1-6]$/.test(element.tagName) || element.tagName === 'P') parts.push(' ');
        };
        temp.childNodes.forEach(child => collectText(child, false));
        const normalizedLines = parts.join('')
            .replace(/\u00a0/g, ' ')
            .replace(/ {2,}/g, ' ')
            .replace(/\t+/g, '    ')
            .replace(/([^\n])\s*([◆•])\s*/g, '$1\n$2 ')
            .replace(/([◆•])\s*/g, '$1 ')
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(Boolean);
        const joinedLines: string[] = [];
        for (let index = 0; index < normalizedLines.length; index += 1) {
            const line = normalizedLines[index];
            const questionNumber = line.match(/^(\d+)[.)]?$/);
            if (questionNumber && normalizedLines[index + 1]) {
                joinedLines.push(`${questionNumber[1]}. ${normalizedLines[index + 1]}`);
                index += 1;
            } else if (/^[அஆஇஈஉஊஎஏஐஒஓஔ]\)$/.test(line) && normalizedLines[index + 1]) {
                joinedLines.push(`${line} ${normalizedLines[index + 1]}`);
                index += 1;
            } else {
                joinedLines.push(line);
            }
        }
        return joinedLines.join('\n').trim();
    };

    const handleCopy = async () => {
        if (!selectedBlueprint) return;
        const paperDoc = massViewDocument || buildQuestionPaperDocument({
            blueprint: { ...selectedBlueprint, questionPaperLayout },
            paperType: selectedPaperType,
            layout: questionPaperLayout,
            screenPreview: false,
            standalone: false,
        });
        const text = extractPlainTextFromQuestionPaperDoc(paperDoc, true);
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const extractPlainTextFromQuestionPaperDoc = (paperDoc: QuestionPaperDocument, includeHeader: boolean): string => {
        const lines: string[] = [];

        const htmlToLines = (html: string): string[] => {
            const root = document.createElement('div');
            root.innerHTML = html;
            const out: string[] = [];

            const INLINE_TAGS = new Set([
                'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS',
                'SUB', 'SUP', 'A', 'FONT', 'MARK', 'CODE', 'SMALL', 'BIG', 'ABBR', 'LABEL',
            ]);
            const BLOCK_ELEMENT_TAGS = new Set([
                'P', 'DIV', 'SECTION', 'LI', 'BLOCKQUOTE', 'PRE', 'ARTICLE',
                'HEADER', 'FOOTER', 'ASIDE', 'MAIN', 'NAV', 'FIGURE', 'FIGCAPTION',
                'DL', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
            ]);
            const isInlineStyleBlock = (el: HTMLElement) => {
                const display = el.style?.display?.toLowerCase() || '';
                return display === 'block' || display === 'flex' || display === 'grid' || display === 'list-item' || display === 'table' || display === 'table-row';
            };

            const extractInline = (node: Node): string => {
                if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
                if (node.nodeType !== Node.ELEMENT_NODE) return '';
                const el = node as HTMLElement;
                if (el.tagName === 'BR') return '\n';
                const isBlock = !INLINE_TAGS.has(el.tagName) || isInlineStyleBlock(el);
                let s = '';
                el.childNodes.forEach(c => { s += extractInline(c); });
                return isBlock ? `\n${s}\n` : s;
            };

            const walkChildren = (parent: Node) => {
                let inlineBuf = '';
                const flushInline = () => {
                    if (!inlineBuf) return;
                    inlineBuf
                        .replace(/\u00a0/g, ' ')
                        .replace(/\r?\n/g, '\n')
                        .split('\n')
                        .map(l => l.replace(/ {2,}/g, ' ').trim())
                        .filter(Boolean)
                        .forEach(l => out.push(l));
                    inlineBuf = '';
                };

                parent.childNodes.forEach(node => {
                    if (node.nodeType === Node.TEXT_NODE) {
                        inlineBuf += node.textContent || '';
                        return;
                    }
                    if (node.nodeType !== Node.ELEMENT_NODE) return;
                    const el = node as HTMLElement;
                    if (el.tagName === 'BR') {
                        flushInline();
                        return;
                    }
                    if (INLINE_TAGS.has(el.tagName) && !el.classList.contains('qp-q__choice') && !isInlineStyleBlock(el)) {
                        const hasNestedBlock = Array.from(el.querySelectorAll('*')).some(
                            c => (!INLINE_TAGS.has(c.tagName) && c.tagName !== 'BR') || isInlineStyleBlock(c as HTMLElement)
                        );
                        if (!hasNestedBlock) {
                            inlineBuf += extractInline(el);
                            return;
                        }
                    }
                    flushInline();
                    walk(el);
                });

                flushInline();
            };

            const walk = (node: Node) => {
                if (node.nodeType === Node.TEXT_NODE) {
                    (node.textContent || '')
                        .replace(/\u00a0/g, ' ')
                        .split(/\r?\n/)
                        .map(l => l.replace(/ {2,}/g, ' ').trim())
                        .filter(Boolean)
                        .forEach(l => out.push(l));
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                const el = node as HTMLElement;
                const cls = el.classList;

                // Notes items
                if (cls.contains('qp-notes__item')) {
                    const txt = extractInline(el).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                    if (txt) out.push(`◆ ${txt}`);
                    return;
                }

                // Structured MCQ (1 per line or 2 per line)
                if (cls.contains('qp-structured-mcq')) {
                    const optEls = Array.from(el.querySelectorAll('.qp-structured-mcq__option'));
                    const opts = optEls.map(optEl => {
                        const label = optEl.querySelector('.qp-option-label')?.textContent?.trim() || '';
                        const spans = Array.from(optEl.children).filter(c => !c.classList.contains('qp-option-label'));
                        const body = spans.map(s => extractInline(s)).join(' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                        return body ? `${label} ${body}`.trim() : label;
                    }).filter(Boolean);

                    if (cls.contains('qp-structured-mcq--single')) {
                        opts.forEach(o => out.push(o));
                    } else {
                        for (let i = 0; i < opts.length; i += 2) {
                            out.push(opts[i + 1] ? `${opts[i]}    ${opts[i + 1]}` : opts[i]);
                        }
                    }
                    return;
                }

                // Parsed MCQ 2-column table or stacked
                if (cls.contains('qp-mcq-table')) {
                    el.querySelectorAll('tr').forEach(tr => {
                        const cells = Array.from(tr.querySelectorAll('td')).map(td => {
                            const label = td.querySelector('.qp-option-label')?.textContent?.trim() || '';
                            const textEl = td.querySelector('.qp-mcq-cell__text');
                            const body = textEl ? extractInline(textEl).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : extractInline(td).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                            return textEl ? `${label} ${body}`.trim() : body;
                        }).filter(Boolean);
                        if (cells.length) out.push(cells.join('    '));
                    });
                    return;
                }
                if (cls.contains('qp-mcq-stacked')) {
                    el.querySelectorAll('.qp-mcq-stacked__row').forEach(row => {
                        const label = row.querySelector('.qp-option-label')?.textContent?.trim() || '';
                        const textEl = row.querySelector('.qp-mcq-stacked__text');
                        const body = textEl ? extractInline(textEl).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : extractInline(row).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                        if (label || body) out.push(textEl ? `${label} ${body}`.trim() : body);
                    });
                    return;
                }

                // Assertion / Reason grid
                if (cls.contains('qp-assertion-grid')) {
                    const labels = Array.from(el.querySelectorAll('.qp-assertion-label'));
                    const texts = Array.from(el.querySelectorAll('.qp-assertion-text'));
                    labels.forEach((lbl, i) => {
                        const lTxt = lbl.textContent?.trim() || '';
                        const tTxt = texts[i] ? extractInline(texts[i]).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
                        if (lTxt || tTxt) out.push(`${lTxt} : ${tTxt}`.trim());
                    });
                    return;
                }

                // Profile table row
                if (cls.contains('qp-structured-profile-row')) {
                    const label = el.querySelector('.qp-structured-profile-label')?.textContent?.replace(/\s+/g, ' ').trim() || '';
                    const valEl = el.querySelector('.qp-structured-profile-val');
                    const val = valEl ? extractInline(valEl).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
                    if (label || val) out.push(`${label} : ${val}`.trim());
                    return;
                }

                // Match pairs
                if (cls.contains('qp-structured-match')) {
                    if (cls.contains('qp-structured-match--rows')) {
                        el.querySelectorAll('.qp-structured-match__pair').forEach(pair => {
                            const cells = Array.from(pair.querySelectorAll('.qp-structured-match__cell'))
                                .map(c => extractInline(c).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
                                .filter(Boolean);
                            if (cells.length) out.push(cells.join('    '));
                        });
                        return;
                    }
                    const cols = Array.from(el.querySelectorAll('.qp-structured-match__column'));
                    const leftRows = cols[0] ? Array.from(cols[0].querySelectorAll('.qp-structured-match__row')).map(r => extractInline(r).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()) : [];
                    const rightRows = cols[1] ? Array.from(cols[1].querySelectorAll('.qp-structured-match__row')).map(r => extractInline(r).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()) : [];
                    const maxLen = Math.max(leftRows.length, rightRows.length);
                    for (let i = 0; i < maxLen; i += 1) {
                        const l = leftRows[i] || '';
                        const r = rightRows[i] || '';
                        if (l || r) out.push(r ? `${l}    ${r}`.trim() : l);
                    }
                    return;
                }

                // Word Sun SVG
                if (el.tagName.toLowerCase() === 'svg' && cls.contains('qp-structured-sun')) {
                    const texts = Array.from(el.querySelectorAll('text')).map(t =>
                        Array.from(t.querySelectorAll('tspan')).map(ts => ts.textContent || '').join(' ').replace(/\s+/g, ' ').trim() || (t.textContent || '').trim()
                    ).filter(Boolean);
                    texts.forEach(t => out.push(t));
                    return;
                }

                // Tables (profile table or authored tables)
                if (el.tagName === 'TABLE') {
                    el.querySelectorAll('tr').forEach(tr => {
                        const cells = Array.from(tr.children).map(cell =>
                            extractInline(cell).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
                        ).filter(Boolean);
                        if (cells.length) out.push(cells.join('    '));
                    });
                    return;
                }

                // Lists
                if (el.tagName === 'UL' || el.tagName === 'OL') {
                    const lis = Array.from(el.children).filter(c => c.tagName === 'LI');
                    lis.forEach((li, idx) => {
                        const prefix = el.tagName === 'OL' ? `${idx + 1}. ` : '• ';
                        const liLines = htmlToLines(li.innerHTML);
                        if (liLines.length > 0) {
                            out.push(`${prefix}${liLines[0]}`);
                            liLines.slice(1).forEach(l => out.push(l));
                        }
                    });
                    return;
                }

                // Choice option row (அ) ... / ஆ) ...)
                if (cls.contains('qp-q__choice')) {
                    const label = el.querySelector('.qp-option-label')?.textContent?.trim() || '';
                    const textBody = el.querySelector('.qp-q__choice-text');
                    if (textBody) {
                        const innerLines = htmlToLines(textBody.innerHTML);
                        if (innerLines.length > 0) {
                            out.push(`${label} ${innerLines[0]}`.trim());
                            innerLines.slice(1).forEach(l => out.push(l));
                        } else if (label) {
                            out.push(label);
                        }
                        return;
                    }
                }

                if (el.tagName === 'HR') {
                    return;
                }

                // Generic block elements
                if (BLOCK_ELEMENT_TAGS.has(el.tagName)) {
                    const hasBlockDescendants = Array.from(el.querySelectorAll('*')).some(
                        c => (!INLINE_TAGS.has(c.tagName) && c.tagName !== 'BR') || isInlineStyleBlock(c as HTMLElement)
                    );
                    if (!hasBlockDescendants) {
                        const txt = extractInline(el).replace(/\u00a0/g, ' ').replace(/\r?\n/g, '\n');
                        txt.split('\n').map(l => l.replace(/ {2,}/g, ' ').trim()).filter(Boolean).forEach(l => out.push(l));
                        return;
                    }
                }

                walkChildren(el);
            };

            walkChildren(root);
            return out
                .map(line => line.replace(/\u00a0/g, ' ').replace(/([^\n])\s*([◆•])\s*/g, '$1\n$2 ').trim())
                .filter(Boolean);
        };

        for (const block of paperDoc.blocks) {
            if (!includeHeader && (block.kind === 'header' || block.kind === 'notes')) continue;

            if (block.kind === 'header') {
                const headerEl = document.createElement('div');
                headerEl.innerHTML = block.html;
                const badges = Array.from(headerEl.querySelectorAll('.qp-code-box, .qp-header__badge')).map(b => b.textContent?.trim()).filter(Boolean);
                if (badges.length) lines.push(badges.join(' '));
                [
                    '.qp-header__title',
                    '.qp-header__board',
                    '.qp-header__term',
                    '.qp-header__exam',
                    '.qp-header__subject',
                    '.qp-header__subject-ta',
                    '.qp-header__subject-en',
                ].forEach(sel => {
                    const t = headerEl.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim();
                    if (t) lines.push(t);
                });
                headerEl.querySelectorAll('.qp-header__meta-block > div, .qp-header__meta-col > div').forEach(metaLine => {
                    const t = metaLine.textContent?.replace(/\s+/g, ' ').trim();
                    if (t) lines.push(t);
                });
                continue;
            }

            if (block.kind === 'section') {
                const secEl = document.createElement('div');
                secEl.innerHTML = block.html;
                const roman = secEl.querySelector('.qp-section__roman')?.textContent?.trim() || '';
                const title = secEl.querySelector('.qp-section__title')?.textContent?.replace(/\s+/g, ' ').trim() || '';
                const total = secEl.querySelector('.qp-section__total')?.textContent?.replace(/\s+/g, ' ').trim() || '';
                const combined = [roman, title, total].filter(Boolean).join(' ').trim();
                if (combined) lines.push(combined);
                continue;
            }

            if (block.kind === 'question') {
                const fullEl = document.createElement('div');
                fullEl.innerHTML = block.html || '';
                const isContinuation = Boolean(fullEl.querySelector('.qp-q--continuation'));
                const numEl = fullEl.querySelector('.qp-q__number, .qp-q__num');
                const qNum = isContinuation ? '' : (numEl?.textContent?.trim() || (block.displayNumber ? `${block.displayNumber}.` : ''));
                if (numEl) numEl.remove();
                const qHtml = block.fragments.length > 0 ? block.fragments.map(f => f.html).join('\n') : fullEl.innerHTML;
                const qLines = htmlToLines(qHtml);
                if (qLines.length > 0) {
                    lines.push(qNum ? `${qNum} ${qLines[0]}` : qLines[0]);
                    qLines.slice(1).forEach(l => lines.push(l));
                } else if (qNum) {
                    lines.push(qNum);
                }
                continue;
            }

            const blockLines = htmlToLines(block.html);
            blockLines.forEach(l => lines.push(l));
        }

        return lines
            .join('\n')
            .trim()
            .replace(
                /([•◆]\s*முதல் 15 நிமிடம் சிந்தனை நேரமாகும்\.)\s*\n\s*[•◆]\s*(வினாக்களை வாசித்து விடைகளை வரிசைப்படுத்த இந்த நேரத்தைப் பயன்படுத்தலாம்\.)/g,
                '$1 $2'
            );
    };

    const buildTextExportPayload = (bp: Blueprint) => {
        const paperType = paperTypes.find(t => t.id === bp.questionPaperTypeId);
        const bpWithLayout = bp.id === selectedBlueprintId
            ? { ...bp, questionPaperLayout }
            : bp;
        const paperDoc = buildQuestionPaperDocument({
            blueprint: bpWithLayout,
            paperType,
            layout: (bpWithLayout as any).questionPaperLayout,
            screenPreview: false,
            standalone: false,
        });
        const text = extractPlainTextFromQuestionPaperDoc(paperDoc, true);
        const teacher = users.find(u => u.id === bp.ownerId);
        const sanitizePart = (value: unknown) =>
            String(value ?? '').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ');

        const teacherName = sanitizePart(teacher?.name || bp.ownerName || 'Teacher');
        const penNumber = sanitizePart(teacher?.pen || 'NoPEN');
        const classLabel = sanitizePart(`Class ${bp.classLevel}`);
        const subjectLabel = sanitizePart(bp.subject);
        const typeLabel = sanitizePart(bp.questionPaperTypeName || paperType?.name || 'Type');
        const rawSet = sanitizePart(bp.setId || 'A');
        const setLabel = /^set\b/i.test(rawSet) ? rawSet : `SET ${rawSet}`;
        const filename = `${[teacherName, penNumber, classLabel, subjectLabel, typeLabel, setLabel].filter(Boolean).join('_')}.txt`;
        return { filename, text };
    };

    const isLocalHost = () =>
        typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);

    const saveQuestionTxtToDesignCraft = async (filename: string, content: string) => {
        if (!isLocalHost()) return false;
        const apiUrl = 'http://localhost:5001/api';
        const token = localStorage.getItem('blueprint_token');
        const response = await fetch(`${apiUrl}/designcraft-qp/save-question-txt`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ filename, content }),
        });
        if (!response.ok) return false;
        const data = await response.json().catch(() => null);
        return data?.success === true;
    };

    const [isDownloadingAllTxt, setIsDownloadingAllTxt] = useState(false);
    const [isDownloadingAllPdf, setIsDownloadingAllPdf] = useState(false);

    const handleDownloadAllPdf = async () => {
        if (examFilteredBlueprints.length === 0) return;
        setIsDownloadingAllPdf(true);
        Swal.fire({
            title: 'Generating & Merging PDFs…',
            text: `0 / ${examFilteredBlueprints.length} completed`,
            allowOutsideClick: false,
            didOpen: () => Swal.showLoading(),
        });

        try {
            const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
            const apiUrl = isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
            const token = localStorage.getItem('blueprint_token');
            const mergedPdf = await PDFDocument.create();
            let mergedCount = 0;

            for (let idx = 0; idx < examFilteredBlueprints.length; idx += 1) {
                const bp = examFilteredBlueprints[idx];
                Swal.update({
                    text: `${idx + 1} / ${examFilteredBlueprints.length}: ${bp.ownerName || 'Teacher'} (Class ${bp.classLevel} ${bp.subject})`,
                });

                const pt = paperTypes.find(t => t.id === bp.questionPaperTypeId);
                const layoutForBp = bp.id === selectedBlueprintId
                    ? questionPaperLayout
                    : { ...normalizeQuestionPaperLayout((bp as any).questionPaperLayout), pageSize: 'A4' as const, orientation: 'portrait' as const };

                const paperDocument = await buildMeasuredQuestionPaperDocument({
                    blueprint: bp,
                    paperType: pt,
                    layout: layoutForBp,
                    screenPreview: false,
                    standalone: true,
                });

                const response = await fetch(`${apiUrl}/generate-pdf`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: JSON.stringify({
                        html: removeScriptsFromHtml(paperDocument.html),
                        orientation: 'portrait',
                        canonicalPaper: true,
                        filename: `QuestionPaper_${bp.classLevel}_${bp.subject}_${bp.setId || 'A'}.pdf`,
                    }),
                });
                if (!response.ok) {
                    const errText = await response.text().catch(() => '');
                    throw new Error(`PDF export failed for Class ${bp.classLevel} ${bp.subject} (${response.status}): ${errText}`);
                }
                const pdfBytes = await response.arrayBuffer();
                const doc = await PDFDocument.load(pdfBytes);
                const copiedPages = await mergedPdf.copyPages(doc, doc.getPageIndices());
                copiedPages.forEach(page => mergedPdf.addPage(page));

                // Pad odd page counts (1, 3, 5, 7...) with one blank page for duplex even pages (2, 4, 6, 8...)
                if (doc.getPageCount() % 2 !== 0) {
                    const lastPage = copiedPages[copiedPages.length - 1];
                    const { width, height } = lastPage ? lastPage.getSize() : { width: 595.28, height: 841.89 };
                    mergedPdf.addPage([width, height]);
                }
                mergedCount += 1;
            }

            const mergedBytes = await mergedPdf.save();
            const blob = new Blob([mergedBytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `QuestionPapers_Merged_Duplex_${selectedExamKey.replace(/[^\w\-]+/g, '_') || 'All'}.pdf`;
            document.body.appendChild(anchor);
            anchor.click();
            document.body.removeChild(anchor);
            URL.revokeObjectURL(url);

            Swal.fire({
                title: 'Merged PDF Ready!',
                text: `${mergedCount} question paper(s) merged in even-page duplex format (${mergedPdf.getPageCount()} total pages).`,
                icon: 'success',
                timer: 2600,
                showConfirmButton: false,
            });
        } catch (error) {
            console.error('Download PDF All failed:', error);
            Swal.fire('PDF Merge Failed', error instanceof Error ? error.message : 'Please try again.', 'error');
        } finally {
            setIsDownloadingAllPdf(false);
        }
    };

    const handleDownloadAllText = async () => {
        if (examFilteredBlueprints.length === 0) return;
        setIsDownloadingAllTxt(true);
        let savedCount = 0;
        let failedCount = 0;
        const payloads: Array<{ filename: string; text: string }> = [];
        try {
            for (const bp of examFilteredBlueprints) {
                const payload = buildTextExportPayload(bp);
                payloads.push(payload);
                if (isLocalHost()) {
                    try {
                        const ok = await saveQuestionTxtToDesignCraft(payload.filename, payload.text);
                        if (ok) savedCount += 1;
                        else failedCount += 1;
                    } catch {
                        failedCount += 1;
                    }
                }
            }

            if (isLocalHost() && savedCount > 0) {
                Swal.fire({
                    toast: true,
                    position: 'top-end',
                    icon: failedCount === 0 ? 'success' : 'warning',
                    title: `${savedCount} / ${examFilteredBlueprints.length} டெக்ஸ்ட் கோப்புகள் DesignCraft-QP\\question txt-ல் சேமிக்கப்பட்டது`,
                    timer: 2600,
                    showConfirmButton: false,
                });
                return;
            }

            const zip = new JSZip();
            payloads.forEach(({ filename, text }) => {
                zip.file(filename, text);
            });
            const zipBlob = await zip.generateAsync({ type: 'blob' });
            const url = URL.createObjectURL(zipBlob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `QuestionPapers_TXT_${selectedExamKey.replace(/[^\w\-]+/g, '_') || 'All'}.zip`;
            document.body.appendChild(anchor);
            anchor.click();
            document.body.removeChild(anchor);
            URL.revokeObjectURL(url);

            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: `${payloads.length} டெக்ஸ்ட் கோப்புகள் ZIP-ஆக பதிவிறக்கம் செய்யப்பட்டது`,
                timer: 2600,
                showConfirmButton: false,
            });
        } finally {
            setIsDownloadingAllTxt(false);
        }
    };

    const handleDownloadText = async () => {
        if (!selectedBlueprint) return;
        const { filename, text } = buildTextExportPayload(selectedBlueprint);

        try {
            const ok = await saveQuestionTxtToDesignCraft(filename, text);
            if (ok) {
                Swal.fire({
                    toast: true,
                    position: 'top-end',
                    icon: 'success',
                    title: `சேமிக்கப்பட்டது: ${filename}`,
                    timer: 1800,
                    showConfirmButton: false,
                });
                return;
            }
        } catch (err) {
            console.warn('Could not save text file to DesignCraft-QP/question txt:', err);
        }

        // Fallback to browser download only if server save is unavailable
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleDownloadWord = (html: string) => {
        if (!selectedBlueprint) return;
        const setLetter = (selectedBlueprint.setId || 'A').replace(/SET\s+/i, '').trim().charAt(0).toUpperCase();
        const filename = `QuestionPaper_${selectedBlueprint.classLevel}_${selectedBlueprint.subject}_Set_${setLetter}.doc`;

        // Wrap and download with proper layout matching the question paper format
        const header = `<html xmlns:o='urn:schemas-microsoft-com:office:office' 
              xmlns:w='urn:schemas-microsoft-com:office:word' 
              xmlns='http://www.w3.org/TR/REC-html40'>
              <head>
              <meta charset="utf-8" />
              <title>${selectedBlueprint.subject} Question Paper</title>
              <!--[if gte mso 9]>
              <xml>
              <w:WordDocument>
              <w:View>Print</w:View>
              <w:Zoom>100</w:Zoom>
              <w:DoNotOptimizeForBrowser/>
              </w:WordDocument>
              </xml>
              <![endif]-->
              <style>
              @page {
                  size: A4 portrait;
                  margin: 20mm 15mm 18mm 15mm;
                  mso-header-margin: 10mm;
                  mso-footer-margin: 10mm;
                  mso-title-page: no;
              }
              @font-face {
                  font-family: 'TAU-Paalai';
                  src: local('TAU-Paalai');
              }
              @font-face {
                  font-family: 'TAU-Urai';
                  src: local('TAU-Urai');
              }
              body {
                  font-family: 'TAU-Paalai', 'Times New Roman', serif;
                  font-size: 14pt;
                  line-height: 1.8;
                  color: #000000;
                  margin: 0;
                  padding: 0;
              }
              h1, h2, h3, h4, .tamil-heading {
                  font-family: 'TAU-Urai', 'Times New Roman', serif;
                  font-weight: bold;
                  text-align: center;
                  margin: 8pt 0;
              }
              h1 { font-size: 18pt; }
              h2 { font-size: 16pt; }
              h3 { font-size: 14pt; }
              p { 
                  margin: 0 0 8pt 0; 
                  text-align: justify;
              }
              table { 
                  border-collapse: collapse; 
                  width: 100%; 
                  margin: 8pt 0;
              }
              td, th { 
                  border: 1px solid #000000; 
                  padding: 6px 8px; 
                  font-size: 12pt;
              }
              .question-block, tr {
                  page-break-inside: avoid;
              }
              .section-header {
                  font-weight: bold;
                  font-size: 14pt;
                  margin: 12pt 0 6pt 0;
                  text-align: left;
              }
              .marks-info {
                  font-weight: bold;
                  text-align: right;
              }
              .notes-box {
                  border: 1px solid #000000;
                  padding: 8pt;
                  margin: 10pt 0;
              }
              .info-table {
                  border: none;
                  width: 100%;
              }
              .info-table td {
                  border: none;
                  padding: 2pt 4pt;
              }
              img { max-width: 100%; height: auto; }
              ul, ol { margin: 4pt 0 8pt 20pt; }
              li { margin-bottom: 4pt; }
              </style>
              </head>
              <body>
              <div>
              ${html}
              </div>
              </body>
              </html>`;

        const blob = new Blob(['\ufeff' + header], {
            type: 'application/msword'
        });

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        Swal.fire("Exported", "Word document downloaded successfully!", "success");
    };

    const updateQuestionLayout = (itemId: string, key: string, value: number | boolean | undefined) => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => {
            const questionOverrides = { ...(current.questionOverrides || {}) };
            const nextOverride = { ...(questionOverrides[itemId] || {}) };
            if (value === undefined) delete nextOverride[key];
            else nextOverride[key] = value;
            if (Object.keys(nextOverride).length) questionOverrides[itemId] = nextOverride;
            else delete questionOverrides[itemId];
            return { ...current, questionOverrides };
        });
    };

    const updateSectionLayout = (sectionId: string, key: string, value: number | boolean | undefined) => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => {
            const sectionOverrides = { ...(current.sectionOverrides || {}) };
            const nextOverride = { ...(sectionOverrides[sectionId] || {}) };
            if (value === undefined) delete nextOverride[key];
            else nextOverride[key] = value;
            if (Object.keys(nextOverride).length) sectionOverrides[sectionId] = nextOverride;
            else delete sectionOverrides[sectionId];
            return { ...current, sectionOverrides };
        });
    };

    const updateNotesLayout = (key: string, value: number | boolean | undefined) => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => {
            const nextOverride = { ...(current.notesOverride || {}) };
            if (value === undefined) delete nextOverride[key];
            else nextOverride[key] = value;
            if (Object.keys(nextOverride).length) return { ...current, notesOverride: nextOverride };
            const { notesOverride: _removed, ...rest } = current;
            return rest;
        });
    };

    const updateDecorationLayout = (key: string, value: number | boolean | undefined) => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => {
            const nextOverride = { ...(current.decorationOverride || {}) };
            if (value === undefined) delete nextOverride[key];
            else nextOverride[key] = value;
            if (Object.keys(nextOverride).length) return { ...current, decorationOverride: nextOverride };
            const { decorationOverride: _removed, ...rest } = current;
            return rest;
        });
    };

    const toggleShowDecoration = (show: boolean) => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => ({
            ...current,
            showDecoration: show,
        }));
    };

    const resetAllLayoutOverrides = () => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => {
            const { notesOverride: _notes, decorationOverride: _dec, showDecoration: _showDec, ...rest } = current;
            return {
                ...rest,
                mode: 'smart',
                pageRules: [],
                questionOverrides: {},
                sectionOverrides: {},
            };
        });
    };

    const layoutSequence = useMemo(
        () => selectedBlueprint ? buildQuestionSequence(selectedBlueprint, selectedPaperType) : null,
        [selectedBlueprint, selectedPaperType]
    );

    const pageByBlockId = useMemo(() => {
        const map = new Map<string, number>();
        (massViewDocument?.pages || []).forEach(pg => {
            pg.blocks.forEach(blk => {
                if (blk.id) map.set(blk.id, pg.pageNumber);
            });
        });
        return map;
    }, [massViewDocument]);

    const updatePageRule = (pageNumber: number, field: 'maxQuestions' | 'spacing', value: number | undefined) => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => {
            const existingRules: Array<{ page: number; maxQuestions?: number; spacing?: number }> = Array.isArray(current.pageRules)
                ? [...current.pageRules]
                : [];
            const idx = existingRules.findIndex(r => r.page === pageNumber);
            const base = idx >= 0 ? { ...existingRules[idx] } : { page: pageNumber };
            if (value === undefined) delete base[field];
            else base[field] = value;

            let nextRules = idx >= 0
                ? existingRules.map((r, i) => (i === idx ? base : r))
                : [...existingRules, base];
            nextRules = nextRules
                .filter(r => r.maxQuestions !== undefined || r.spacing !== undefined)
                .sort((a, b) => a.page - b.page);

            const hasMax = nextRules.some(r => r.maxQuestions !== undefined);
            return {
                ...current,
                mode: hasMax ? 'manual' : (nextRules.length > 0 ? 'hybrid' : 'smart'),
                allowManualOverflow: true,
                pageRules: nextRules,
            };
        });
    };

    const resetPageRules = () => {
        setQuestionPaperLayoutDraft((current: Record<string, any>) => ({
            ...current,
            mode: 'smart',
            pageRules: [],
        }));
    };

    const handleSaveQuestionLayout = async () => {
        if (!selectedBlueprint) return;
        try {
            await saveBlueprint({ ...selectedBlueprint, questionPaperLayout: questionPaperLayoutDraft } as any);
            setRawBlueprints(current => current.map(bp => bp.id === selectedBlueprint.id
                ? { ...bp, questionPaperLayout: questionPaperLayoutDraft } as any
                : bp));
            Swal.fire({ title: 'Layout saved', text: 'Per-question spacing settings were saved.', icon: 'success', timer: 1600, showConfirmButton: false });
        } catch (error) {
            Swal.fire('Could not save layout', error instanceof Error ? error.message : 'Please try again.', 'error');
        }
    };

    const handleExportPdf = async () => {
        if (!selectedBlueprint) return;
        setIsExportingPdf(true);
        Swal.fire({ title: 'Generating A4 PDF…', text: 'Rendering question paper in portrait layout.', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
        try {
            const savedLayout = JSON.stringify((selectedBlueprint as any).questionPaperLayout || {});
            const currentLayout = JSON.stringify(questionPaperLayoutDraft || {});
            if (savedLayout !== currentLayout) {
                await saveBlueprint({ ...selectedBlueprint, questionPaperLayout: questionPaperLayoutDraft } as any);
                setRawBlueprints(current => current.map(bp => bp.id === selectedBlueprint.id
                    ? { ...bp, questionPaperLayout: questionPaperLayoutDraft }
                    : bp));
            }
            const paperDocument = await buildMeasuredQuestionPaperDocument({
                blueprint: selectedBlueprint,
                paperType: selectedPaperType,
                layout: questionPaperLayout,
                screenPreview: false,
                standalone: true,
            });
            const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
            const apiUrl = isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
            const token = localStorage.getItem('blueprint_token');
            const response = await fetch(`${apiUrl}/generate-pdf`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                body: JSON.stringify({
                    html: removeScriptsFromHtml(paperDocument.html),
                    orientation: 'portrait',
                    canonicalPaper: true,
                    filename: `QuestionPaper_${selectedBlueprint.classLevel}_${selectedBlueprint.subject}_${selectedBlueprint.setId || 'A'}.pdf`,
                }),
            });
            if (!response.ok) throw new Error(`PDF export failed (${response.status}): ${await response.text()}`);
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `QuestionPaper_${selectedBlueprint.classLevel}_${selectedBlueprint.subject}_${selectedBlueprint.setId || 'A'}.pdf`.replace(/[^\w.-]+/g, '_');
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            Swal.fire({ title: 'PDF ready', text: 'A4 portrait PDF downloaded.', icon: 'success', timer: 1800, showConfirmButton: false });
        } catch (error) {
            Swal.fire("PDF Export Failed", error instanceof Error ? error.message : "Could not render the PDF.", "error");
        } finally {
            setIsExportingPdf(false);
        }
    };

    const handleExportDocx = async () => {
        if (!selectedBlueprint) return;
        setIsExportingDocx(true);
        Swal.fire({ title: 'Generating Word (.docx)…', text: 'Building A4 question paper in Word format.', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
        try {
            const savedLayout = JSON.stringify((selectedBlueprint as any).questionPaperLayout || {});
            const currentLayout = JSON.stringify(questionPaperLayoutDraft || {});
            if (savedLayout !== currentLayout) {
                await saveBlueprint({ ...selectedBlueprint, questionPaperLayout: questionPaperLayoutDraft } as any);
                setRawBlueprints(current => current.map(bp => bp.id === selectedBlueprint.id
                    ? { ...bp, questionPaperLayout: questionPaperLayoutDraft }
                    : bp));
            }
            const normalizedLayout = normalizeQuestionPaperLayout(questionPaperLayout);
            const sequence = buildQuestionSequence(selectedBlueprint, selectedPaperType);
            const identity = buildIdentity(selectedBlueprint);
            const headerMeta = buildHeaderMeta(selectedBlueprint, identity.paperCode);
            const payload = {
                blueprint: selectedBlueprint,
                layout: normalizedLayout,
                identity: { ...identity, ...headerMeta },
                sections: sequence.sections.map(sec => {
                    const rawInstr = (sec.instruction || '')
                        .replace(/\(\s*\d+(\.5)?\s*மதிப்பெண்\s*வீதம்\s*\)/g, '')
                        .replace(/\(\s*\d+\s*[xX*]\s*\d+(\.5)?\s*=\s*\d+(\.5)?\s*\)/g, '')
                        .replace(/^(?:[IVX]+)\s*[.)]\s*/i, '')
                        .replace(/ஓரிரு\s+வரிகளில்\s+விடையளிக்க(?!வும்)\.?/g, 'ஓரிரு வரிகளில் விடையளிக்கவும்.')
                        .trim();
                    const title = rawInstr || (sec.isUnmatched ? 'மேலும் வினாக்கள்' : sec.rangeLabel);
                    const totalFormula = sec.isUnmatched
                        ? ''
                        : `(${sec.declaredCount} × ${sec.marks} = ${sec.declaredMarksTotal})`;
                    return {
                        id: sec.id,
                        roman: sec.roman,
                        title,
                        marks: sec.marks,
                        totalFormula,
                        items: sec.items.map(it => ({
                            itemId: it.itemId,
                            displayNumber: it.displayNumber,
                            numberLabel: it.displayNumber === it.endNumber ? String(it.displayNumber) : `${it.displayNumber}-${it.endNumber}`,
                            hasInternalChoice: it.hasInternalChoice,
                            marks: Number(it.item.marksPerQuestion ?? it.item.marksPerItem ?? 0),
                            item: it.item,
                        })),
                    };
                }),
            };
            const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
            const apiUrl = isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
            const token = localStorage.getItem('blueprint_token');
            const filename = `QuestionPaper_${selectedBlueprint.classLevel}_${selectedBlueprint.subject}_${selectedBlueprint.setId || 'A'}.docx`.replace(/[^\w.-]+/g, '_');
            const response = await fetch(`${apiUrl}/export-docx`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                body: JSON.stringify({ payload, filename }),
            });
            if (!response.ok) throw new Error(`Word export failed (${response.status}): ${await response.text()}`);
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = filename;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            Swal.fire({ title: 'Word (.docx) ready', text: 'A4 portrait Word document downloaded.', icon: 'success', timer: 1800, showConfirmButton: false });
        } catch (error) {
            console.error('Word export failed:', error);
            Swal.fire('Word Export Failed', error instanceof Error ? error.message : 'Could not render the Word document.', 'error');
        } finally {
            setIsExportingDocx(false);
        }
    };

    return (
        <div className="relative flex flex-col min-h-full bg-slate-50/60 p-3 sm:p-5 space-y-3 sm:space-y-4">
            <div className="rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white/95 backdrop-blur-md p-3.5 sm:p-5 shadow-[0_8px_30px_rgb(15,23,42,0.04)] space-y-4 no-print">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
                    <div className="flex items-center gap-3.5">
                        <div className="h-11 w-11 shrink-0 flex items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-500/25">
                            <FileText size={21} />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 truncate">Mass View</h2>
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-indigo-50 text-indigo-600 border border-indigo-100">
                                    Consolidated QP
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 font-medium truncate">
                                Preview, adjust layout &amp; export question papers
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={handleExportPdf}
                            disabled={!selectedBlueprint || isExportingPdf}
                            className="h-8 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 bg-gradient-to-r from-rose-600 to-pink-600 text-white rounded-lg font-bold text-[11px] hover:from-rose-700 hover:to-pink-700 transition-all shadow-xs disabled:opacity-45 disabled:shadow-none cursor-pointer"
                            title="Export question paper as A4 portrait PDF"
                        >
                            <FileDown size={13} className="shrink-0" />
                            <span>{isExportingPdf ? 'Exporting…' : 'Export PDF'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleExportDocx}
                            disabled={!selectedBlueprint || isExportingDocx}
                            className="h-8 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-lg font-bold text-[11px] hover:from-blue-700 hover:to-indigo-700 transition-all shadow-xs disabled:opacity-45 disabled:shadow-none cursor-pointer"
                            title="Export question paper as A4 portrait Word (.docx)"
                        >
                            <FileDown size={13} className="shrink-0" />
                            <span>{isExportingDocx ? 'Exporting…' : 'Word (.docx)'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleDownloadText}
                            disabled={!selectedBlueprint || !workingText}
                            className="h-8 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-lg font-bold text-[11px] hover:from-emerald-700 hover:to-teal-700 transition-all shadow-xs disabled:opacity-45 disabled:shadow-none cursor-pointer"
                            title="Download full question paper as plain text (.txt)"
                        >
                            <Download size={13} className="shrink-0" />
                            <span>Text (.txt)</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleCopy}
                            disabled={!workingText}
                            className={`h-8 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all disabled:opacity-45 cursor-pointer ${
                                copied
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-xs'
                                    : 'bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 shadow-xs'
                            }`}
                        >
                            {copied ? <Check size={13} className="shrink-0" /> : <Copy size={13} className="shrink-0" />}
                            <span>{copied ? 'Copied' : 'Copy Text'}</span>
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-12 gap-2 pt-2 border-t border-slate-100">
                    <div className="col-span-1 lg:col-span-3 flex flex-col gap-1 min-w-0">
                        <label className="text-[9.5px] font-extrabold text-slate-400 uppercase tracking-wider px-0.5">
                            Filter Status
                        </label>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'confirmed' | 'unconfirmed')}
                            className="w-full h-9 px-2.5 py-1 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 bg-slate-50/80 text-xs font-bold text-slate-700 shadow-xs"
                        >
                            <option value="all">All Papers</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="unconfirmed">Unconfirmed</option>
                        </select>
                    </div>

                    <div className="col-span-1 lg:col-span-3 flex flex-col gap-1 min-w-0">
                        <label className="text-[9.5px] font-extrabold text-slate-400 uppercase tracking-wider px-0.5">
                            Select Exam
                        </label>
                        <select
                            value={selectedExamKey}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedExamKey(e.target.value)}
                            className="w-full min-w-0 h-9 px-2.5 py-1 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 bg-slate-50/80 text-xs font-bold text-slate-700 shadow-xs truncate"
                        >
                            {examOptions.map(option => (
                                <option key={option.key} value={option.key}>{option.examTerm} ({option.academicYear})</option>
                            ))}
                        </select>
                    </div>

                    <div className="col-span-2 lg:col-span-6 flex flex-col gap-1 min-w-0">
                        <label className="text-[9.5px] font-extrabold text-slate-400 uppercase tracking-wider px-0.5">
                            Select Question Paper
                        </label>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 min-w-0">
                            <select
                                value={selectedBlueprintId}
                                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedBlueprintId(e.target.value)}
                                className="w-full sm:flex-1 min-w-0 h-9 px-2.5 py-1 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 bg-slate-50/80 text-xs font-bold text-slate-700 shadow-xs truncate"
                            >
                                <option value="">Select Exam to Load...</option>
                                {examFilteredBlueprints.map(bp => {
                                    const allOwners = (bp as any).allOwners || [bp.ownerId];
                                    const assignedTeachers = users.filter(u => allOwners.includes(u.id) && u.role !== 'ADMIN');
                                    const teacherNames = assignedTeachers.map(u => u.name).join(', ');
                                    const paperType = paperTypes.find(pt => pt.id === bp.questionPaperTypeId);
                                    const paperTypeName = paperType ? paperType.name : bp.questionPaperTypeName || 'Unknown Type';
                                    const displaySet = (() => {
                                        const s = bp.setId || 'A';
                                        if (s.startsWith('SET')) return s;
                                        if (s === 'GENERAL') return 'GENERAL SET';
                                        return `SET ${s}`;
                                    })();
                                    return (
                                        <option key={bp.id} value={bp.id}>
                                            Class {bp.classLevel} · {bp.subject} · {displaySet} · {paperTypeName} ({assignedTeachers.length}) ({teacherNames || 'Unknown'})
                                        </option>
                                    );
                                })}
                            </select>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                    type="button"
                                    onClick={handleDownloadAllText}
                                    disabled={examFilteredBlueprints.length === 0 || isDownloadingAllTxt || isDownloadingAllPdf}
                                    className="h-8 shrink-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-lg font-bold text-[11px] hover:from-emerald-700 hover:to-teal-700 transition-all shadow-xs disabled:opacity-45 whitespace-nowrap cursor-pointer"
                                    title="Download all question papers in this exam as .txt into DesignCraft-QP/question txt"
                                >
                                    <Download size={13} className="shrink-0" />
                                    <span>{isDownloadingAllTxt ? 'Saving…' : `Download All (${examFilteredBlueprints.length})`}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleDownloadAllPdf}
                                    disabled={examFilteredBlueprints.length === 0 || isDownloadingAllPdf || isDownloadingAllTxt}
                                    className="h-8 shrink-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 bg-gradient-to-r from-rose-600 to-pink-600 text-white rounded-lg font-bold text-[11px] hover:from-rose-700 hover:to-pink-700 transition-all shadow-xs disabled:opacity-45 whitespace-nowrap cursor-pointer"
                                    title="Merge all question papers in this exam into a single duplex-ready PDF (even pages per paper)"
                                >
                                    <FileDown size={13} className="shrink-0" />
                                    <span>{isDownloadingAllPdf ? 'Merging…' : `Download PDF All (${examFilteredBlueprints.length})`}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex-1 relative flex flex-col rounded-2xl sm:rounded-3xl border border-slate-200/80 bg-white shadow-[0_8px_30px_rgb(15,23,42,0.03)]">
                {(() => {
                    if (!selectedBlueprintId || !selectedBlueprint) {
                        return (
                            <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-2xl sm:rounded-3xl bg-gradient-to-b from-slate-50/60 to-white m-3 sm:m-6 p-6 text-center">
                                <div className="h-16 w-16 flex items-center justify-center bg-gradient-to-br from-sky-50 to-indigo-50 border border-indigo-100 rounded-2xl shadow-sm mb-4">
                                    <FileText size={32} className="text-indigo-500" />
                                </div>
                                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">Select a question paper</h3>
                                <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-xs">
                                    Choose an exam and question paper above to view and export the A4 formatted paper.
                                </p>
                            </div>
                        );
                    }

                    const totalPageOptions = Math.max(
                        massViewDocument?.totalPages || 1,
                        ...Array.from(pageByBlockId.values()),
                        1
                    ) + 1;
                    const pageChoices = Array.from({ length: totalPageOptions }, (_, i) => i + 1);
                    const readNumber = (value: unknown, fallback: number) => value === undefined || value === '' ? fallback : Number(value);
                    const notesOverride = questionPaperLayoutDraft.notesOverride || {};
                    const notesPage = pageByBlockId.get('block-notes');
                    const decorationOverride = questionPaperLayoutDraft.decorationOverride || {};
                    const decorationPage = pageByBlockId.get('block-decoration');
                    const showDecoration = questionPaperLayoutDraft.showDecoration !== false;
                    const hasAnyOverrides = Boolean(
                        (questionPaperLayoutDraft.pageRules && questionPaperLayoutDraft.pageRules.length > 0)
                        || (questionPaperLayoutDraft.questionOverrides && Object.keys(questionPaperLayoutDraft.questionOverrides).length > 0)
                        || (questionPaperLayoutDraft.sectionOverrides && Object.keys(questionPaperLayoutDraft.sectionOverrides).length > 0)
                        || (questionPaperLayoutDraft.notesOverride && Object.keys(questionPaperLayoutDraft.notesOverride).length > 0)
                        || (questionPaperLayoutDraft.decorationOverride && Object.keys(questionPaperLayoutDraft.decorationOverride).length > 0)
                        || questionPaperLayoutDraft.showDecoration === false
                    );

                    return (
                        <div className="flex-1 relative bg-slate-100/80 p-2.5 sm:p-6">
                            {/* Floating Right-Edge Arrow Toggle Button */}
                            {!isLayoutSidebarOpen && (
                                <button
                                    type="button"
                                    onClick={() => setIsLayoutSidebarOpen(true)}
                                    className="fixed right-0 top-1/2 -translate-y-1/2 z-40 flex items-center gap-1.5 rounded-l-2xl border border-r-0 border-indigo-200 bg-white/95 backdrop-blur px-2.5 py-3.5 text-indigo-700 shadow-lg hover:bg-indigo-50 transition-all no-print cursor-pointer"
                                    title="Open Per-question spacing & page settings"
                                    aria-label="Open layout sidebar"
                                >
                                    <ChevronLeft size={18} className="shrink-0" />
                                    <span className="hidden sm:inline text-xs font-extrabold [writing-mode:vertical-rl] rotate-180 tracking-wide">
                                        பக்க அமைப்பு
                                    </span>
                                </button>
                            )}

                            {/* Collapsible Right Sidebar */}
                            {isLayoutSidebarOpen && (
                                <aside
                                    className="fixed top-0 right-0 bottom-0 w-full sm:w-[400px] z-50 bg-white border-l border-slate-200 shadow-2xl flex flex-col no-print"
                                    aria-label="Per-question spacing and page breaks"
                                >
                                    <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-3 border-b border-slate-200 bg-slate-50/90">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <button
                                                type="button"
                                                onClick={() => setIsLayoutSidebarOpen(false)}
                                                className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 flex items-center justify-center shrink-0 cursor-pointer"
                                                title="Hide sidebar"
                                                aria-label="Hide layout sidebar"
                                            >
                                                <ChevronRight size={18} />
                                            </button>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 truncate">
                                                    <SlidersHorizontal size={13} className="text-indigo-600 shrink-0" />
                                                    <span className="truncate">பக்க அமைப்பு &amp; இடைவெளி</span>
                                                </div>
                                                {massViewDocument && (
                                                    <div className="text-[11px] font-semibold text-slate-500">
                                                        மொத்தப் பக்கங்கள்: <span className="font-extrabold text-indigo-700">{massViewDocument.totalPages}</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {hasAnyOverrides && (
                                                <button
                                                    type="button"
                                                    onClick={resetAllLayoutOverrides}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                                                    title="Reset all page and spacing overrides to Auto"
                                                >
                                                    <RotateCcw size={12} />
                                                    <span>Auto</span>
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={handleSaveQuestionLayout}
                                                className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 transition-colors shadow-sm cursor-pointer"
                                            >
                                                Save
                                            </button>
                                        </div>
                                    </div>

                                    <div className="flex-1 overflow-y-auto p-2.5 pb-[20px] space-y-1.5">
                                        {/* Notes Block Controls */}
                                        {questionPaperLayout.showNotes && (
                                            <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 p-2 space-y-1.5">
                                                <div className="flex items-center justify-between gap-1.5">
                                                    <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-extrabold text-amber-900">
                                                        {notesPage && <span className="shrink-0 rounded bg-amber-200/80 px-1 py-0.5 text-[10px] font-bold text-amber-900">P{notesPage}</span>}
                                                        <span className="truncate">குறிப்புகள் (Notes)</span>
                                                    </div>
                                                    <select
                                                        value={notesOverride.preferredPage ?? ''}
                                                        onChange={event => updateNotesLayout('preferredPage', event.target.value === '' ? undefined : Number(event.target.value))}
                                                        style={{ WebkitAppearance: 'none', appearance: 'none' }}
                                                        className="!appearance-none !h-6 !min-h-0 rounded border border-amber-200 bg-white !pl-2 !pr-5 !py-0 !text-[10px] font-bold text-slate-800 cursor-pointer shrink-0"
                                                        aria-label="Notes target page"
                                                    >
                                                        <option value="">{notesPage ? `Auto (P${notesPage})` : 'Auto'}</option>
                                                        {pageChoices.map(p => (
                                                            <option key={p} value={p}>Page {p}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <label className="flex items-center gap-1 text-[10px] font-semibold text-amber-800">
                                                        <span>After</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            max="40"
                                                            step="0.5"
                                                            value={readNumber(notesOverride.spacingAfter, 6)}
                                                            onChange={event => updateNotesLayout('spacingAfter', event.target.value === '' ? undefined : Number(event.target.value))}
                                                            className="!h-6 !min-h-0 w-14 rounded border border-amber-200 bg-white !px-1.5 !py-0 text-[11px] text-slate-800"
                                                        />
                                                    </label>
                                                    <label className="flex items-center gap-1 text-[10px] font-semibold text-amber-900 cursor-pointer ml-auto">
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(notesOverride.breakBefore)}
                                                            onChange={event => updateNotesLayout('breakBefore', event.target.checked || undefined)}
                                                            className="rounded !h-3.5 !w-3.5"
                                                        />
                                                        <span>அடுத்த பக்கம்</span>
                                                    </label>
                                                </div>
                                            </div>
                                        )}

                                        {/* Sections & Questions */}
                                        {(layoutSequence?.sections || []).filter(sec => sec.items.length > 0).map(sec => {
                                            const secOverride = questionPaperLayout.sectionOverrides?.[sec.id] || {};
                                            const secPage = pageByBlockId.get(`block-section-${sec.id}`);
                                            return (
                                                <div key={sec.id} className="space-y-1.5">
                                                    <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/70 p-2 space-y-1.5">
                                                        <div className="flex items-center justify-between gap-1.5">
                                                            <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-extrabold text-indigo-900" title={sec.instruction || sec.rangeLabel}>
                                                                {secPage && <span className="shrink-0 rounded bg-indigo-200/80 px-1 py-0.5 text-[10px] font-bold text-indigo-900">P{secPage}</span>}
                                                                <span className="truncate">பகுதி {sec.roman}. {sec.rangeLabel || sec.instruction}</span>
                                                            </div>
                                                            <select
                                                                value={secOverride.preferredPage ?? ''}
                                                                onChange={event => updateSectionLayout(sec.id, 'preferredPage', event.target.value === '' ? undefined : Number(event.target.value))}
                                                                style={{ WebkitAppearance: 'none', appearance: 'none' }}
                                                                className="!appearance-none !h-6 !min-h-0 rounded border border-indigo-200 bg-white !pl-2 !pr-5 !py-0 !text-[10px] font-bold text-slate-800 cursor-pointer shrink-0"
                                                                aria-label={`Section ${sec.roman} target page`}
                                                            >
                                                                <option value="">{secPage ? `Auto (P${secPage})` : 'Auto'}</option>
                                                                {pageChoices.map(p => (
                                                                    <option key={p} value={p}>Page {p}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <label className="flex items-center gap-1 text-[10px] font-semibold text-indigo-700">
                                                                <span>Before</span>
                                                                <input type="number" min="0" max="40" step="0.5" value={readNumber(secOverride.spacingBefore, Number(questionPaperLayout.sectionSpacing) || 6)} onChange={event => updateSectionLayout(sec.id, 'spacingBefore', event.target.value === '' ? undefined : Number(event.target.value))} className="!h-6 !min-h-0 w-12 rounded border border-indigo-200 bg-white !px-1.5 !py-0 text-[11px] text-slate-800" />
                                                            </label>
                                                            <label className="flex items-center gap-1 text-[10px] font-semibold text-indigo-700">
                                                                <span>After</span>
                                                                <input type="number" min="0" max="40" step="0.5" value={readNumber(secOverride.spacingAfter, 2)} onChange={event => updateSectionLayout(sec.id, 'spacingAfter', event.target.value === '' ? undefined : Number(event.target.value))} className="!h-6 !min-h-0 w-12 rounded border border-indigo-200 bg-white !px-1.5 !py-0 text-[11px] text-slate-800" />
                                                            </label>
                                                            <label className="flex items-center gap-1 text-[10px] font-semibold text-indigo-800 cursor-pointer ml-auto">
                                                                <input type="checkbox" checked={Boolean(secOverride.breakBefore)} onChange={event => updateSectionLayout(sec.id, 'breakBefore', event.target.checked || undefined)} className="rounded !h-3.5 !w-3.5" />
                                                                <span>அடுத்த பக்கம்</span>
                                                            </label>
                                                        </div>
                                                    </div>

                                                    {sec.items.map(seqItem => {
                                                        const item = seqItem.item;
                                                        const itemId = String(seqItem.itemId);
                                                        const number = seqItem.displayNumber === seqItem.endNumber ? String(seqItem.displayNumber) : `${seqItem.displayNumber}-${seqItem.endNumber}`;
                                                        const renderRow = (overrideKey: string, labelPrefix: string, textHtml: string | undefined, contentObj: any, fallbackKey?: string) => {
                                                            const override = questionPaperLayout.questionOverrides?.[overrideKey] || (fallbackKey ? questionPaperLayout.questionOverrides?.[fallbackKey] : undefined) || {};
                                                            const hasMcqOptions = Boolean(contentObj?.multipleChoice?.options?.length);
                                                            const authoredPerLine = contentObj?.multipleChoice?.optionsPerLine;
                                                            const autoLabel = authoredPerLine === 1 ? 'Auto (1)' : authoredPerLine === 2 ? 'Auto (2)' : 'Auto';
                                                            const plain = String(textHtml || contentObj?.multipleChoice?.prompt || 'Question').replace(/<[^>]*>/g, ' ').trim();
                                                            const qPage = pageByBlockId.get(`block-question-${overrideKey}`) || pageByBlockId.get(`block-question-${itemId}`);
                                                            return (
                                                                <div key={overrideKey} className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 space-y-1.5">
                                                                    <div className="flex items-center justify-between gap-1.5">
                                                                        <div className="flex items-center gap-1 min-w-0 text-[11px]" title={plain}>
                                                                            {qPage && <span className="shrink-0 rounded bg-slate-200 px-1 py-0.5 text-[10px] font-bold text-slate-800">P{qPage}</span>}
                                                                            <span className="shrink-0 font-extrabold text-red-600">{labelPrefix}</span>
                                                                            <span className="truncate font-medium text-slate-700">{plain}</span>
                                                                        </div>
                                                                        <select
                                                                            value={override.preferredPage ?? ''}
                                                                            onChange={event => updateQuestionLayout(overrideKey, 'preferredPage', event.target.value === '' ? undefined : Number(event.target.value))}
                                                                            style={{ WebkitAppearance: 'none', appearance: 'none' }}
                                                                            className="!appearance-none !h-6 !min-h-0 shrink-0 rounded border border-slate-200 bg-white !pl-2 !pr-5 !py-0 !text-[10px] font-bold text-slate-800 cursor-pointer"
                                                                            aria-label={`${labelPrefix} target page`}
                                                                        >
                                                                            <option value="">{qPage ? `Auto (P${qPage})` : 'Auto'}</option>
                                                                            {pageChoices.map(p => (
                                                                                <option key={p} value={p}>Page {p}</option>
                                                                            ))}
                                                                        </select>
                                                                    </div>
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                                                                            <span>Before</span>
                                                                            <input type="number" min="0" max="40" step="0.5" value={readNumber(override.spacingBefore, 0)} onChange={event => updateQuestionLayout(overrideKey, 'spacingBefore', event.target.value === '' ? undefined : Number(event.target.value))} className="!h-6 !min-h-0 w-12 rounded border border-slate-200 bg-white !px-1.5 !py-0 text-[11px] text-slate-800" />
                                                                        </label>
                                                                        <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                                                                            <span>After</span>
                                                                            <input type="number" min="0" max="40" step="0.5" value={readNumber(override.spacingAfter, Number(questionPaperLayout.questionSpacing) || 4)} onChange={event => updateQuestionLayout(overrideKey, 'spacingAfter', event.target.value === '' ? undefined : Number(event.target.value))} className="!h-6 !min-h-0 w-12 rounded border border-slate-200 bg-white !px-1.5 !py-0 text-[11px] text-slate-800" />
                                                                        </label>
                                                                        <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                                                                            <span>Line</span>
                                                                            <input type="number" min="1" max="2.5" step="0.1" value={readNumber(override.lineHeight, Number(questionPaperLayout.typography?.bodyLineHeight) || 1.6)} onChange={event => updateQuestionLayout(overrideKey, 'lineHeight', event.target.value === '' ? undefined : Number(event.target.value))} className="!h-6 !min-h-0 w-12 rounded border border-slate-200 bg-white !px-1.5 !py-0 text-[11px] text-slate-800" />
                                                                        </label>
                                                                        {hasMcqOptions && (
                                                                            <select value={override.optionsPerLine ?? ''} onChange={event => updateQuestionLayout(overrideKey, 'optionsPerLine', event.target.value === '' ? undefined : Number(event.target.value))} style={{ WebkitAppearance: 'none', appearance: 'none' }} className="!appearance-none !h-6 !min-h-0 rounded border border-slate-200 bg-white !pl-2 !pr-5 !py-0 !text-[10px] font-semibold text-slate-800 cursor-pointer" aria-label="Options per line"><option value="">{autoLabel}</option><option value="2">வரிக்கு 2</option><option value="1">வரிக்கு 1</option></select>
                                                                        )}
                                                                        <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-700 cursor-pointer ml-auto">
                                                                            <input type="checkbox" checked={Boolean(override.breakBefore)} onChange={event => updateQuestionLayout(overrideKey, 'breakBefore', event.target.checked || undefined)} className="rounded !h-3.5 !w-3.5" />
                                                                            <span>அடுத்த பக்கம்</span>
                                                                        </label>
                                                                    </div>
                                                                </div>
                                                            );
                                                        };
                                                        if (seqItem.hasInternalChoice) {
                                                            return (
                                                                <React.Fragment key={itemId}>
                                                                    {renderRow(`${itemId}__a`, `Q${number} (அ).`, item.questionText, item.questionContent, itemId)}
                                                                    {renderRow(`${itemId}__b`, `(அல்லது) Q${number} (ஆ).`, item.questionTextB, item.questionContentB)}
                                                                </React.Fragment>
                                                            );
                                                        }
                                                        return renderRow(itemId, `Q${number}.`, item.questionText, item.questionContent);
                                                    })}
                                                </div>
                                            );
                                        })}

                                        {/* End Decoration Block Controls */}
                                        <div className="rounded-lg border border-purple-200/80 bg-purple-50/50 p-2 space-y-1.5 !mb-[20px]">
                                            <div className="flex items-center justify-between gap-1.5">
                                                <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-extrabold text-purple-900">
                                                    {showDecoration && decorationPage && (
                                                        <span className="shrink-0 rounded bg-purple-200/80 px-1 py-0.5 text-[10px] font-bold text-purple-900">P{decorationPage}</span>
                                                    )}
                                                    <span className="truncate">முடிவுக் குறியீடு (──── ✦ ✦ ✦ ────)</span>
                                                </div>
                                                <label className="flex items-center gap-1 text-[10px] font-bold text-purple-900 cursor-pointer shrink-0">
                                                    <input
                                                        type="checkbox"
                                                        checked={showDecoration}
                                                        onChange={event => toggleShowDecoration(event.target.checked)}
                                                        className="rounded !h-3.5 !w-3.5"
                                                    />
                                                    <span>{showDecoration ? 'காட்டு' : 'மறை'}</span>
                                                </label>
                                            </div>
                                            {showDecoration && (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <select
                                                        value={decorationOverride.preferredPage ?? ''}
                                                        onChange={event => updateDecorationLayout('preferredPage', event.target.value === '' ? undefined : Number(event.target.value))}
                                                        style={{ WebkitAppearance: 'none', appearance: 'none' }}
                                                        className="!appearance-none !h-6 !min-h-0 rounded border border-purple-200 bg-white !pl-2 !pr-5 !py-0 !text-[10px] font-bold text-slate-800 cursor-pointer"
                                                        aria-label="End decoration target page"
                                                    >
                                                        <option value="">{decorationPage ? `Auto (P${decorationPage})` : 'Auto'}</option>
                                                        {pageChoices.map(p => (
                                                            <option key={p} value={p}>Page {p}</option>
                                                        ))}
                                                    </select>
                                                    <label className="flex items-center gap-1 text-[10px] font-semibold text-purple-800">
                                                        <span>Before</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            max="40"
                                                            step="0.5"
                                                            value={readNumber(decorationOverride.spacingBefore, 6)}
                                                            onChange={event => updateDecorationLayout('spacingBefore', event.target.value === '' ? undefined : Number(event.target.value))}
                                                            className="!h-6 !min-h-0 w-12 rounded border border-purple-200 bg-white !px-1.5 !py-0 text-[11px] text-slate-800"
                                                        />
                                                    </label>
                                                    <label className="flex items-center gap-1 text-[10px] font-semibold text-purple-900 cursor-pointer ml-auto">
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(decorationOverride.breakBefore)}
                                                            onChange={event => updateDecorationLayout('breakBefore', event.target.checked || undefined)}
                                                            className="rounded !h-3.5 !w-3.5"
                                                        />
                                                        <span>அடுத்த பக்கம்</span>
                                                    </label>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </aside>
                            )}

                            {massViewDocument ? <div className="w-full overflow-x-auto rounded-xl">
                                <iframe
                                    title="A4 portrait question paper preview"
                                    srcDoc={massViewPreviewHtml}
                                    sandbox="allow-same-origin"
                                    className="mx-auto block w-full min-w-[320px] max-w-[900px] border-0 bg-transparent"
                                    style={{ height: `${Math.max(1, massViewDocument.totalPages) * 1180}px` }}
                                />
                            </div> : <div className="py-12 text-center text-sm font-medium text-slate-500">Measuring question layout and preparing pages…</div>}
                        </div>
                    );
                })()}
            </div>
        </div>
    );
};

export default AdminQuestionConsolidator;
