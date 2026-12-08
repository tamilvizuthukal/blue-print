import React, { useEffect, useMemo, useState, useRef } from 'react';
import Swal from 'sweetalert2';
import { Check, Copy, FileText, Download, FileDown, ChevronDown, SlidersHorizontal } from 'lucide-react';
import { getBlueprints, getQuestionPaperTypes, getUsers, saveBlueprint, getManagedExams, isBlueprintExamActive } from '../services/db';
import { Blueprint, ManagedExam, QuestionPaperType, User } from '../types';
import { buildFullQuestionPaperHTML } from './pdfEngine';
import { buildMeasuredQuestionPaperDocument } from '../questionPaper/questionPaperDocument';
import type { QuestionPaperDocument } from '../questionPaper/questionPaperDocument';
import { buildQuestionSequence } from '../questionPaper/questionSequence';
import { buildHeaderMeta, buildIdentity } from '../questionPaper/questionRenderer';
import { normalizeQuestionPaperLayout } from '../questionPaper/layoutTypes';
import { getDefaultExamSelection, getExamSelectionKey, normalizeAcademicYear } from '../utils/examSelection';

const removeScriptsFromHtml = (html: string) => {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    parsed.querySelectorAll('script').forEach(script => script.remove());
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
    const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
    const templateMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!templateMenuOpen) return;
        const handleOutsideClick = (event: MouseEvent) => {
            if (templateMenuRef.current && !templateMenuRef.current.contains(event.target as Node)) {
                setTemplateMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, [templateMenuOpen]);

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

        // Filter the grouped exams based on the selected status filter (checking question confirmation)
        const filteredGroups = Object.entries(groups).filter(([key, group]) => {
            if (statusFilter === 'confirmed') {
                return group.some(bp => bp.isQuestionConfirmed === true);
            }
            if (statusFilter === 'unconfirmed') {
                return group.some(bp => bp.isQuestionConfirmed !== true);
            }
            return true; // 'all'
        });

        // Map each group to a representative blueprint containing allOwners
        const uniqueList = filteredGroups.map(([key, group]) => {
            const sortedGroup = [...group].sort((a, b) => {
                if (a.isQuestionConfirmed && !b.isQuestionConfirmed) return -1;
                if (!a.isQuestionConfirmed && b.isQuestionConfirmed) return 1;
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
    const questionPaperLayout = useMemo(() => ({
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

    const paperCodeStr = useMemo(() => {
        if (!selectedBlueprint) return '';
        const subject = selectedBlueprint.subject.includes('BT') ? 'BT' : 'AT';
        const codeMap: Record<string, string> = {
            '10-AT': 'T-1002', '10-BT': 'T-1012', '9-AT': 'T-902', '9-BT': 'T-912', '8-AT': 'T-802', '8-BT': 'T-812'
        };
        return codeMap[`${selectedBlueprint.classLevel}-${subject}`] || `T-${selectedBlueprint.classLevel}${subject === 'AT' ? '02' : '12'}`;
    }, [selectedBlueprint]);

    useEffect(() => {
        if (selectedBlueprint) {
            setWorkingText(buildFullQuestionPaperHTML(selectedBlueprint, selectedPaperType, paperCodeStr));
        }
    }, [selectedBlueprint, selectedPaperType, paperCodeStr]);

    const handleDownloadIndd = (type: 'AT' | 'BT') => {
        const filename = type === 'AT' ? 'Question Paper AT.indd' : 'Question Paper BT.indd';
        const link = document.createElement('a');
        link.href = '/' + encodeURI(filename);
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleCopy = async () => {
        const temp = document.createElement('div');
        temp.innerHTML = workingText;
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
            const isQuestionText = element.tagName === 'DIV' && element.style.flexGrow === '1' && element.style.textAlign === 'justify';
            const inQuestionText = insideQuestionText || isQuestionText;
            const isParagraphBreak = inQuestionText && (element.tagName === 'P' || element.tagName === 'DIV');
            const isQuestion = element.classList.contains('pdf-question-block') || (element.tagName === 'DIV' && element.style.display === 'flex' && element.querySelector(':scope > div[style*="width"]'));
            const isTableRow = element.tagName === 'TR';
            if (isNoteItem || isQuestion || isTableRow || isParagraphBreak) parts.push('\n');
            else if (element.tagName === 'DIV' || /^H[1-6]$/.test(element.tagName) || element.tagName === 'P') parts.push(' ');
            element.childNodes.forEach(child => collectText(child, inQuestionText));
            if (element.tagName === 'TD' || element.tagName === 'TH') parts.push('\t');
            if (isNoteItem || isQuestion || isTableRow || isParagraphBreak) parts.push('\n');
            else if (element.tagName === 'DIV' || /^H[1-6]$/.test(element.tagName) || element.tagName === 'P') parts.push(' ');
        };
        temp.childNodes.forEach(collectText);
        const normalizedLines = parts.join('')
            .replace(/\u00a0/g, ' ')
            .replace(/\t+/g, '    ')
            .replace(/ {2,}/g, ' ')
            .replace(/◆\s*/g, '◆ ')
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
        const text = joinedLines.join('\n').trim();
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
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
            const headerMeta = buildHeaderMeta(selectedBlueprint);
            const identity = buildIdentity(selectedBlueprint);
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

                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                        <div className="relative" ref={templateMenuRef}>
                            <button
                                type="button"
                                onClick={() => setTemplateMenuOpen(prev => !prev)}
                                className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm transition-all shadow-sm"
                                title="Download InDesign Templates"
                                aria-expanded={templateMenuOpen}
                                aria-haspopup="menu"
                            >
                                <Download size={16} className="text-indigo-600 shrink-0" />
                                <span className="truncate">Templates</span>
                                <ChevronDown size={15} className={`text-slate-400 shrink-0 transition-transform duration-200 ${templateMenuOpen ? 'rotate-180' : ''}`} />
                            </button>

                            {templateMenuOpen && (
                                <div
                                    role="menu"
                                    className="absolute left-0 sm:left-auto sm:right-0 mt-2 w-60 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-xl shadow-slate-900/10 z-50"
                                >
                                    <div className="px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
                                        InDesign Templates
                                    </div>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setTemplateMenuOpen(false);
                                            handleDownloadIndd('AT');
                                        }}
                                        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition-colors"
                                    >
                                        <span className="flex items-center gap-2.5">
                                            <span className="h-7 w-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-black">AT</span>
                                            <span>Question Paper AT</span>
                                        </span>
                                        <Download size={14} className="text-slate-400" />
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                            setTemplateMenuOpen(false);
                                            handleDownloadIndd('BT');
                                        }}
                                        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm font-bold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors"
                                    >
                                        <span className="flex items-center gap-2.5">
                                            <span className="h-7 w-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center text-xs font-black">BT</span>
                                            <span>Question Paper BT</span>
                                        </span>
                                        <Download size={14} className="text-slate-400" />
                                    </button>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={handleExportPdf}
                            disabled={!selectedBlueprint || isExportingPdf}
                            className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-gradient-to-r from-rose-600 to-pink-600 text-white rounded-xl font-bold text-xs sm:text-sm hover:from-rose-700 hover:to-pink-700 transition-all shadow-md shadow-rose-500/20 disabled:opacity-45 disabled:shadow-none"
                            title="Export question paper as A4 portrait PDF"
                        >
                            <FileDown size={16} className="shrink-0" />
                            <span>{isExportingPdf ? 'Exporting…' : 'Export PDF'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleExportDocx}
                            disabled={!selectedBlueprint || isExportingDocx}
                            className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-xl font-bold text-xs sm:text-sm hover:from-blue-700 hover:to-indigo-700 transition-all shadow-md shadow-blue-500/20 disabled:opacity-45 disabled:shadow-none"
                            title="Export question paper as A4 portrait Word (.docx)"
                        >
                            <FileDown size={16} className="shrink-0" />
                            <span>{isExportingDocx ? 'Exporting…' : 'Word (.docx)'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleCopy}
                            disabled={!workingText}
                            className={`w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl font-bold text-xs sm:text-sm transition-all disabled:opacity-45 ${
                                copied
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-sm'
                                    : 'bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 shadow-sm'
                            }`}
                        >
                            {copied ? <Check size={16} className="shrink-0" /> : <Copy size={16} className="shrink-0" />}
                            <span>{copied ? 'Copied' : 'Copy Text'}</span>
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-100">
                    <div className="lg:col-span-3 flex flex-col gap-1.5 min-w-0">
                        <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest px-1">
                            Filter Status
                        </label>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'confirmed' | 'unconfirmed')}
                            className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 bg-slate-50/80 text-sm font-bold text-slate-700 shadow-sm"
                        >
                            <option value="all">All Papers</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="unconfirmed">Unconfirmed</option>
                        </select>
                    </div>

                    <div className="lg:col-span-3 flex flex-col gap-1.5 min-w-0">
                        <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest px-1">
                            Select Exam
                        </label>
                        <select
                            value={selectedExamKey}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedExamKey(e.target.value)}
                            className="w-full min-w-0 px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 bg-slate-50/80 text-sm font-bold text-slate-700 shadow-sm truncate"
                        >
                            {examOptions.map(option => (
                                <option key={option.key} value={option.key}>{option.examTerm} ({option.academicYear})</option>
                            ))}
                        </select>
                    </div>

                    <div className="sm:col-span-2 lg:col-span-6 flex flex-col gap-1.5 min-w-0">
                        <label className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest px-1">
                            Select Question Paper
                        </label>
                        <select
                            value={selectedBlueprintId}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedBlueprintId(e.target.value)}
                            className="w-full min-w-0 px-3.5 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-400 bg-slate-50/80 text-sm font-bold text-slate-700 shadow-sm truncate"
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

                    return (
                        <div className="flex-1 bg-slate-100/80 p-2.5 sm:p-6">
                            <details className="mx-auto mb-3 sm:mb-4 max-w-[900px] rounded-2xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-sm no-print">
                                <summary className="cursor-pointer font-bold text-sm text-slate-800 flex items-center gap-2 select-none">
                                    <SlidersHorizontal size={15} className="text-indigo-600 shrink-0" />
                                    <span>Per-question spacing and page breaks</span>
                                </summary>
                                <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                    <p className="text-xs text-slate-500">Adjust page-wise question counts, section headers, and per-question spacing. Values are saved with this blueprint.</p>
                                    <button onClick={handleSaveQuestionLayout} className="w-full sm:w-auto shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition-colors shadow-sm">Save layout</button>
                                </div>
                                {massViewDocument && (
                                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="text-xs font-extrabold text-slate-800">
                                                மொத்தப் பக்கங்கள்: <span className="text-indigo-700">{massViewDocument.totalPages}</span> — பக்க வாரியாக வினா எண்ணிக்கை & இடைவெளி
                                            </div>
                                            {questionPaperLayoutDraft.mode && questionPaperLayoutDraft.mode !== 'smart' && (
                                                <button type="button" onClick={resetPageRules} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100">
                                                    Auto (Smart) மீட்டமை
                                                </button>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                            {Array.from(
                                                { length: Math.max(massViewDocument.totalPages, ...(Array.isArray(questionPaperLayoutDraft.pageRules) ? questionPaperLayoutDraft.pageRules.map((r: any) => Number(r.page) || 1) : [1])) },
                                                (_, i) => i + 1
                                            ).map(pageNum => {
                                                const pageData = massViewDocument.pages.find(p => p.pageNumber === pageNum);
                                                const rule = (Array.isArray(questionPaperLayoutDraft.pageRules) ? questionPaperLayoutDraft.pageRules : []).find((r: any) => r.page === pageNum);
                                                return (
                                                    <div key={pageNum} className="rounded-lg border border-slate-200 bg-white p-2 space-y-1.5">
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-xs font-extrabold text-slate-800">Page {pageNum}</span>
                                                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                                                {pageData ? `${pageData.questionCount} Qs` : '0 Qs'}
                                                            </span>
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-1.5">
                                                            <label className="text-[10px] font-semibold text-slate-500">
                                                                வினாக்கள்
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    max="30"
                                                                    placeholder={pageData ? String(pageData.questionCount) : 'Auto'}
                                                                    value={rule?.maxQuestions ?? ''}
                                                                    onChange={e => updatePageRule(pageNum, 'maxQuestions', e.target.value === '' ? undefined : Math.max(1, Number(e.target.value)))}
                                                                    className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs font-bold text-slate-800"
                                                                />
                                                            </label>
                                                            <label className="text-[10px] font-semibold text-slate-500">
                                                                Gap (mm)
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    max="20"
                                                                    step="0.5"
                                                                    placeholder={String(Number(questionPaperLayout.questionSpacing) || 4)}
                                                                    value={rule?.spacing ?? ''}
                                                                    onChange={e => updatePageRule(pageNum, 'spacing', e.target.value === '' ? undefined : Number(e.target.value))}
                                                                    className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs font-bold text-slate-800"
                                                                />
                                                            </label>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                                <div className="mt-3 space-y-2.5">
                                    {(layoutSequence?.sections || []).filter(sec => sec.items.length > 0).map(sec => {
                                        const secOverride = questionPaperLayout.sectionOverrides?.[sec.id] || {};
                                        const readNumber = (value: unknown, fallback: number) => value === undefined || value === '' ? fallback : Number(value);
                                        return (
                                            <div key={sec.id} className="space-y-2">
                                                <div className="grid grid-cols-2 items-center gap-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-2.5 sm:grid-cols-[minmax(120px,1fr)_90px_90px_120px]">
                                                    <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 min-w-0 text-xs sm:text-sm font-extrabold text-indigo-900" title={sec.instruction || sec.rangeLabel}>
                                                        {pageByBlockId.get(`block-section-${sec.id}`) && <span className="shrink-0 rounded bg-indigo-200/80 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">P{pageByBlockId.get(`block-section-${sec.id}`)}</span>}
                                                        <span className="truncate">பகுதி குறிப்பு ({sec.roman}. {sec.rangeLabel || sec.instruction})</span>
                                                    </div>
                                                    <label className="text-[11px] font-semibold text-indigo-700">Gap before (mm)<input type="number" min="0" max="40" step="0.5" value={readNumber(secOverride.spacingBefore, Number(questionPaperLayout.sectionSpacing) || 6)} onChange={event => updateSectionLayout(sec.id, 'spacingBefore', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-sm text-slate-800" /></label>
                                                    <label className="text-[11px] font-semibold text-indigo-700">Gap after (mm)<input type="number" min="0" max="40" step="0.5" value={readNumber(secOverride.spacingAfter, 2)} onChange={event => updateSectionLayout(sec.id, 'spacingAfter', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-sm text-slate-800" /></label>
                                                    <label className="flex items-center gap-2 sm:pt-4 text-xs font-semibold text-indigo-800"><input type="checkbox" checked={Boolean(secOverride.breakBefore)} onChange={event => updateSectionLayout(sec.id, 'breakBefore', event.target.checked || undefined)} className="rounded" />Start on new page</label>
                                                </div>
                                                {sec.items.map(seqItem => {
                                                    const item = seqItem.item;
                                                    const itemId = String(seqItem.itemId);
                                                    const number = seqItem.displayNumber === seqItem.endNumber ? String(seqItem.displayNumber) : `${seqItem.displayNumber}-${seqItem.endNumber}`;
                                                    const renderRow = (overrideKey: string, labelPrefix: string, textHtml: string | undefined, contentObj: any, fallbackKey?: string) => {
                                                        const override = questionPaperLayout.questionOverrides?.[overrideKey] || (fallbackKey ? questionPaperLayout.questionOverrides?.[fallbackKey] : undefined) || {};
                                                        const authoredPerLine = contentObj?.multipleChoice?.optionsPerLine;
                                                        const autoLabel = authoredPerLine === 1 ? 'Auto (வரிக்கு 1)' : authoredPerLine === 2 ? 'Auto (வரிக்கு 2)' : 'Auto';
                                                        const plain = String(textHtml || contentObj?.multipleChoice?.prompt || 'Question').replace(/<[^>]*>/g, ' ').trim();
                                                        const qPage = pageByBlockId.get(`block-question-${overrideKey}`) || pageByBlockId.get(`block-question-${itemId}`);
                                                        return <div key={overrideKey} className="grid grid-cols-2 items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 sm:grid-cols-[minmax(120px,1fr)_90px_90px_90px_115px_120px]">
                                                            <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 min-w-0 text-xs sm:text-sm font-bold text-slate-700" title={plain}>{qPage && <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">P{qPage}</span>}<span className="truncate">{labelPrefix} {plain}</span></div>
                                                            <label className="text-[11px] font-semibold text-slate-500">Gap before (mm)<input type="number" min="0" max="40" step="0.5" value={readNumber(override.spacingBefore, 0)} onChange={event => updateQuestionLayout(overrideKey, 'spacingBefore', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800" /></label>
                                                            <label className="text-[11px] font-semibold text-slate-500">Gap after (mm)<input type="number" min="0" max="40" step="0.5" value={readNumber(override.spacingAfter, Number(questionPaperLayout.questionSpacing) || 4)} onChange={event => updateQuestionLayout(overrideKey, 'spacingAfter', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800" /></label>
                                                            <label className="text-[11px] font-semibold text-slate-500">Line spacing<input type="number" min="1" max="2.5" step="0.1" value={readNumber(override.lineHeight, Number(questionPaperLayout.typography?.bodyLineHeight) || 1.6)} onChange={event => updateQuestionLayout(overrideKey, 'lineHeight', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800" /></label>
                                                            <label className="text-[11px] font-semibold text-slate-500">Options / line<select value={override.optionsPerLine ?? ''} onChange={event => updateQuestionLayout(overrideKey, 'optionsPerLine', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800"><option value="">{autoLabel}</option><option value="2">வரிக்கு 2</option><option value="1">வரிக்கு 1</option></select></label>
                                                            <label className="flex items-center gap-2 sm:pt-4 text-xs font-semibold text-slate-600"><input type="checkbox" checked={Boolean(override.breakBefore)} onChange={event => updateQuestionLayout(overrideKey, 'breakBefore', event.target.checked || undefined)} className="rounded" />Start on new page</label>
                                                        </div>;
                                                    };
                                                    if (seqItem.hasInternalChoice) {
                                                        return (
                                                            <React.Fragment key={itemId}>
                                                                {renderRow(`${itemId}__a`, `Q${number} (அ).`, item.questionText, item.questionContent, itemId)}
                                                                {renderRow(`${itemId}__b`, `Q${number} (ஆ - அல்லது).`, item.questionTextB, item.questionContentB)}
                                                            </React.Fragment>
                                                        );
                                                    }
                                                    return renderRow(itemId, `Q${number}.`, item.questionText, item.questionContent);
                                                })}
                                            </div>
                                        );
                                    })}
                                </div>
                            </details>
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
