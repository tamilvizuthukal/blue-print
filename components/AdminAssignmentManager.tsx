import React, { useState, useEffect, useRef } from 'react';
import Swal from 'sweetalert2';
import {
    Users, Search, CheckCircle, AlertCircle, FileText,
    Settings, PlusCircle, ArrowRight, UserPlus,
    BookOpen, Layers, Calendar, Loader2, List,
    Trash2, Eye, Filter, RefreshCw, Edit,
    ChevronLeft, ChevronRight, Download
} from 'lucide-react';
import {
    getUsers, saveBlueprint, getBlueprints, deleteBlueprint,
    getQuestionPaperTypes, generateBlueprintTemplate,
    getDB, initDB, getCurriculum, filterCurriculumByTerm,
    getCurrentAcademicYear, getManagedExams, isBlueprintExamActive
} from '../services/db';
import {
    User, Blueprint, QuestionPaperType, Role,
    ClassLevel, SubjectType, ExamTerm, ManagedExam
} from '../types';
import { formatAcademicYearLabel, formatSummativeTermLabel, getAcademicYearLabel } from '../utils/reportCalculations';
import { getDefaultExamSelection, getExamSelectionKey, normalizeAcademicYear } from '../utils/examSelection';

interface AdminAssignmentManagerProps {
    onAssign?: () => void;
}

interface AutoFitTextProps {
    text: string;
    className?: string;
    maxFontSize?: number;
    minFontSize?: number;
}

/**
 * Renders a single line of text that shrinks its font size until it fits the
 * available width, so long teacher names stay fully visible without breaking
 * the card layout.
 */
const AutoFitText: React.FC<AutoFitTextProps> = ({
    text,
    className = '',
    maxFontSize = 14,
    minFontSize = 10
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLSpanElement>(null);
    const [fontSize, setFontSize] = useState(maxFontSize);

    React.useLayoutEffect(() => {
        const container = containerRef.current;
        const textNode = textRef.current;
        if (!container || !textNode) return;

        setFontSize(maxFontSize);

        const fitToWidth = () => {
            const available = container.clientWidth;
            if (!available) return;

            let size = maxFontSize;
            textNode.style.fontSize = `${size}px`;
            while (size > minFontSize && textNode.scrollWidth > available) {
                size = Math.max(minFontSize, size - 0.5);
                textNode.style.fontSize = `${size}px`;
            }
            setFontSize(size);
        };

        fitToWidth();

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', fitToWidth);
            return () => window.removeEventListener('resize', fitToWidth);
        }

        const observer = new ResizeObserver(fitToWidth);
        observer.observe(container);
        return () => observer.disconnect();
    }, [text, maxFontSize, minFontSize]);

    return (
        <div ref={containerRef} className="min-w-0 w-full" title={text}>
            <span
                ref={textRef}
                className={`block overflow-hidden text-ellipsis whitespace-nowrap leading-tight ${className}`}
                style={{ fontSize: `${fontSize}px` }}
            >
                {text}
            </span>
        </div>
    );
};

const AdminAssignmentManager: React.FC<AdminAssignmentManagerProps> = ({ onAssign }) => {
    // State
    const [activeTab, setActiveTab] = useState<'assign' | 'view'>('assign');
    const [users, setUsers] = useState<User[]>([]);
    const teacherUsers = React.useMemo(() => users.filter(u => u.role !== Role.ADMIN && u.role !== Role.WEBMASTER), [users]);
    const [loading, setLoading] = useState(true);
    const [loadingAssignments, setLoadingAssignments] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [listSearchTerm, setListSearchTerm] = useState('');
    const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
    const [editingBlueprintIds, setEditingBlueprintIds] = useState<string[]>([]);
    const [isAssigning, setIsAssigning] = useState(false);
    const [paperTypes, setPaperTypes] = useState<QuestionPaperType[]>([]);
    const [assignedPapers, setAssignedPapers] = useState<Blueprint[]>([]);
    const [managedExams, setManagedExams] = useState<ManagedExam[]>([]);

    // Filters & Pagination State
    const [selectedClass, setSelectedClass] = useState<string>('all');
    const [selectedSubject, setSelectedSubject] = useState<string>('all');
    const [selectedExam, setSelectedExam] = useState<string>(() => {
        const selection = getDefaultExamSelection();
        return getExamSelectionKey(selection.examTerm, selection.academicYear);
    });
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(6);

    const activeAssignedPapers = React.useMemo(
        () => assignedPapers.filter(bp => isBlueprintExamActive(bp, managedExams, { includeHidden: true })),
        [assignedPapers, managedExams]
    );

    const filteredAssignments = React.useMemo(() => {
        let filtered = [...activeAssignedPapers];
        
        if (selectedClass && selectedClass !== 'all') {
            filtered = filtered.filter(bp => String(bp.classLevel) === selectedClass);
        }
        
        if (selectedSubject && selectedSubject !== 'all') {
            filtered = filtered.filter(bp => bp.subject === selectedSubject);
        }

        if (selectedExam && selectedExam !== 'all') {
            filtered = filtered.filter(bp => getExamSelectionKey(
                bp.examTerm,
                bp.academicYear || getCurrentAcademicYear()
            ) === selectedExam);
        }

        if (listSearchTerm.trim()) {
            const search = listSearchTerm.toLowerCase();
            filtered = filtered.filter(bp => {
                const teacher = users.find(u => u.id === bp.ownerId);
                return (
                    (teacher?.name.toLowerCase().includes(search)) ||
                    bp.subject.toLowerCase().includes(search) ||
                    bp.questionPaperTypeName.toLowerCase().includes(search) ||
                    bp.classLevel.toString().includes(search) ||
                    bp.examTerm.toLowerCase().includes(search)
                );
            });
        }
        return filtered;
    }, [activeAssignedPapers, listSearchTerm, selectedClass, selectedSubject, selectedExam, users]);

    const flatAssignments = React.useMemo(() => {
        return [...filteredAssignments].map(bp => {
            const teacher = users.find(u => u.id === bp.ownerId);
            return {
                key: bp.id,
                blueprint: bp,
                teacher: teacher || { name: 'Unknown Teacher', schoolName: '', pen: '', schoolCode: '', emailSchool: '', email: '', mobile: '', phoneNumber: '' },
                classLevel: bp.classLevel,
                subject: bp.subject,
                questionPaperTypeId: bp.questionPaperTypeId,
                questionPaperTypeName: bp.questionPaperTypeName,
                examTerm: bp.examTerm,
                academicYear: bp.academicYear || getCurrentAcademicYear(),
                setId: bp.setId || 'A',
                totalMarks: bp.totalMarks
            };
        }).sort((a, b) => {
            const parseClass = (c: any) => {
                if (c === 'SSLC') return 11;
                return parseInt(c) || 0;
            };
            const classDiff = parseClass(a.classLevel) - parseClass(b.classLevel);
            if (classDiff !== 0) return classDiff;

            const getSubjectOrder = (sub: string) => {
                if (sub === SubjectType.TAMIL_AT) return 1;
                if (sub === SubjectType.TAMIL_BT) return 2;
                return 3;
            };
            const subjectDiff = getSubjectOrder(a.subject) - getSubjectOrder(b.subject);
            if (subjectDiff !== 0) return subjectDiff;

            const typeDiff = a.questionPaperTypeName.localeCompare(b.questionPaperTypeName, undefined, { numeric: true });
            if (typeDiff !== 0) return typeDiff;

            const getTermOrder = (term: string) => {
                if (term.includes('First')) return 1;
                if (term.includes('Second')) return 2;
                if (term.includes('Third')) return 3;
                if (term.includes('SSLC')) return 4;
                return 4;
            };
            const termDiff = getTermOrder(a.examTerm) - getTermOrder(b.examTerm);
            if (termDiff !== 0) return termDiff;

            const setDiff = (a.setId || 'A').localeCompare(b.setId || 'A', undefined, { numeric: true });
            if (setDiff !== 0) return setDiff;

            return a.teacher.name.localeCompare(b.teacher.name);
        });
    }, [filteredAssignments, users]);

    const paginatedAssignments = React.useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return flatAssignments.slice(start, start + pageSize);
    }, [flatAssignments, currentPage, pageSize]);

    const totalPages = Math.max(1, Math.ceil(flatAssignments.length / pageSize));

    const handleExportAssignmentsText = () => {
        if (flatAssignments.length === 0) return;

        const terms = [...new Set(flatAssignments.map(assignment => assignment.examTerm))];
        const years = [...new Set(flatAssignments.map(assignment => assignment.academicYear))];
        const selectedTerm = selectedExam !== 'all' ? selectedExam.split('::')[0] : terms.length === 1 ? terms[0] : 'All Exam Terms';
        const reportTitle = selectedTerm === 'All Exam Terms' ? selectedTerm : formatSummativeTermLabel(selectedTerm);
        const reportYear = years.length === 1
            ? formatAcademicYearLabel(years[0])
            : years.length > 1
                ? [...new Set(years.map(year => formatAcademicYearLabel(year)))].join(', ')
                : getAcademicYearLabel();

        const lines: string[] = [
            'Question Paper Assignment List Details',
            `${reportTitle} (${reportYear})`,
            `Total Assignments: ${flatAssignments.length}`,
            '========================================================================',
            ''
        ];

        let currentGroupKey = '';
        let serial = 0;

        flatAssignments.forEach(assignment => {
            serial += 1;
            const groupKey = `${assignment.classLevel}::${assignment.subject}`;
            if (groupKey !== currentGroupKey) {
                if (currentGroupKey !== '') lines.push('');
                currentGroupKey = groupKey;
                lines.push(`--- Class ${assignment.classLevel} | ${assignment.subject} ---`);
            }

            const teacher = assignment.teacher;
            const schoolLine = [teacher.schoolCode, teacher.schoolName].filter(Boolean).join(' ');
            const email = teacher.emailSchool || teacher.email || '';
            const mobile = teacher.mobile || teacher.phoneNumber || '';
            const contactLine = [mobile, email].filter(Boolean).join(' | ');
            const type = paperTypes.find(item => item.id === assignment.questionPaperTypeId);
            const sectionSummary = [...(type?.sections || [])]
                .sort((a, b) => Number(a.marks) - Number(b.marks))
                .map(section => `${section.marks} Mark = ${section.count}`)
                .join(', ');

            const rawSet = String(assignment.setId || 'A').trim();
            const setLabel = /^set\b/i.test(rawSet) ? rawSet : `SET ${rawSet}`;

            lines.push(`${serial}. ${teacher.name}${teacher.pen ? ` (PEN: ${teacher.pen})` : ''}`);
            lines.push(`   Class  : Class ${assignment.classLevel} (${assignment.subject})`);
            if (schoolLine) lines.push(`   School : ${schoolLine}`);
            if (contactLine) lines.push(`   Contact: ${contactLine}`);
            lines.push(`   Paper  : ${setLabel} | ${assignment.questionPaperTypeName} | ${formatSummativeTermLabel(assignment.examTerm)} (${formatAcademicYearLabel(assignment.academicYear)})`);
            if (sectionSummary) lines.push(`   Marks  : ${sectionSummary}`);
            lines.push('------------------------------------------------------------------------');
        });

        const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Assigned_Question_Papers_${new Date().toISOString().slice(0, 10)}.txt`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleExportAssignmentsPDF = async () => {
        if (flatAssignments.length === 0) return;

        const escapeHtml = (value: unknown) => String(value ?? '-').replace(/[&<>"']/g, character => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[character] || character);
        const groups: Array<(typeof flatAssignments)[number][]> = [];
        flatAssignments.forEach(assignment => {
            const group = groups[groups.length - 1];
            if (group && group[0].classLevel === assignment.classLevel && group[0].subject === assignment.subject) {
                group.push(assignment);
            } else {
                groups.push([assignment]);
            }
        });

        let serial = 0;
        const reportRows: Array<{
            groupKey: number;
            rowClass: string;
            serial: number;
            classHtml: string;
            subjectHtml: string;
            teacherHtml: string;
            typeHtml: string;
        }> = [];
        groups.forEach((group, groupIndex) => {
            const first = group[0];
            const subjectParts = String(first.subject ?? '').trim().split(/\s+/);
            const subjectLine1 = subjectParts[0] || '';
            const subjectLine2 = subjectParts.slice(1).join(' ');
            const classHtml = `<span class="group-line">Class</span><span class="group-line">${escapeHtml(String(first.classLevel ?? ''))}</span>`;
            const subjectHtml = `<span class="group-line">${escapeHtml(subjectLine1)}</span>${subjectLine2 ? `<span class="group-line">${escapeHtml(subjectLine2)}</span>` : ''}`;
            group.forEach(assignment => {
                serial += 1;
                const type = paperTypes.find(item => item.id === assignment.questionPaperTypeId);
                const sectionLines = [...(type?.sections || [])]
                    .sort((a, b) => Number(a.marks) - Number(b.marks))
                    .map(section => `<div class="type-line">${escapeHtml(section.marks)} Mark = ${escapeHtml(section.count)}</div>`)
                    .join('');
                const teacher = assignment.teacher;
                const schoolLine = [teacher.schoolCode, teacher.schoolName].filter(Boolean).join(' ');
                const email = teacher.emailSchool || teacher.email || '';
                const mobile = teacher.mobile || teacher.phoneNumber || '';
                const teacherHtml = `
                    <div class="teacher-name">${escapeHtml(teacher.name)}</div>
                    ${schoolLine ? `<div class="teacher-school">${escapeHtml(schoolLine)}</div>` : ''}
                    ${email ? `<div class="teacher-contact">${escapeHtml(email)}</div>` : ''}
                    ${mobile ? `<div class="teacher-contact">${escapeHtml(mobile)}</div>` : ''}`;
                reportRows.push({
                    groupKey: groupIndex,
                    rowClass: serial % 2 === 0 ? 'row-alt' : '',
                    serial,
                    classHtml,
                    subjectHtml,
                    teacherHtml,
                    typeHtml: `<div class="type-name">${escapeHtml(assignment.questionPaperTypeName)}</div>${sectionLines}`
                });
            });
        });

        const buildTable = (rows: typeof reportRows) => {
            const bodyRows: string[] = [];
            let index = 0;
            while (index < rows.length) {
                const groupKey = rows[index].groupKey;
                let segmentEnd = index;
                while (segmentEnd < rows.length && rows[segmentEnd].groupKey === groupKey) segmentEnd += 1;
                const span = segmentEnd - index;
                for (let rowIndex = index; rowIndex < segmentEnd; rowIndex += 1) {
                    const row = rows[rowIndex];
                    const groupCells = rowIndex === index
                        ? `<td class="group-cell" rowspan="${span}">${row.classHtml}</td>`
                        + `<td class="group-cell" rowspan="${span}">${row.subjectHtml}</td>`
                        : '';
                    bodyRows.push(`<tr class="${row.rowClass}">${groupCells}`
                        + `<td class="serial-cell">${row.serial}</td>`
                        + `<td class="teacher-cell">${row.teacherHtml}</td>`
                        + `<td class="type-cell">${row.typeHtml}</td>`
                        + `</tr>`);
                }
                index = segmentEnd;
            }
            return `
                <table class="assignment-table">
                    <colgroup><col style="width:10%"><col style="width:12%"><col style="width:7.5%"><col style="width:45.5%"><col style="width:25%"></colgroup>
                    <thead>
                        <tr>
                            <th>Class</th>
                            <th>Subject</th>
                            <th>QP No:</th>
                            <th>Teacher Name &amp; Contact Details</th>
                            <th>Type Details</th>
                        </tr>
                    </thead>
                    <tbody>${bodyRows.join('')}</tbody>
                </table>`;
        };

        const terms = [...new Set(flatAssignments.map(assignment => assignment.examTerm))];
        const years = [...new Set(flatAssignments.map(assignment => assignment.academicYear))];
        const selectedTerm = selectedExam !== 'all' ? selectedExam : terms.length === 1 ? terms[0] : 'All Exam Terms';
        const reportTitle = selectedTerm === 'All Exam Terms' ? selectedTerm : formatSummativeTermLabel(selectedTerm);
        const reportYear = years.length === 1
            ? formatAcademicYearLabel(years[0])
            : years.length > 1
                ? [...new Set(years.map(year => formatAcademicYearLabel(year)))].join(', ')
                : getAcademicYearLabel();
        const reportHeaderHtml = `
                <h1 class="report-title">Question Paper Assignment List Details</h1>
                <div class="report-subline">
                    <div class="sub-left">${escapeHtml(reportTitle)} ${escapeHtml(reportYear)} <span class="sub-desc">Question Paper Workshop Participants List</span></div>
                    <div class="report-total">Total<br>Assignments: ${flatAssignments.length}</div>
                </div>
                <hr class="report-rule">`;

        const buildReportHtml = (pages: Array<typeof reportRows>) => `<!doctype html>
            <html>
            <head>
                <meta charset="utf-8">
                <style>
                    @page { size: A5 portrait; margin: 10mm 10mm 15mm 10mm; }
                    * { box-sizing: border-box; }
                    html, body { margin: 0; padding: 0; background: #ffffff; }
                    body { color: #1e293b; font-family: 'Times New Roman', 'TAU-Paalai', serif; font-size: 9pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                    .report-page { display: flow-root; break-inside: avoid; page-break-inside: avoid; }
                    .report-page + .report-page { break-before: page; page-break-before: always; }
                    .report-title { margin: 2.2mm 0 0.4mm; color: #1e3a8a; font-size: 16pt; font-weight: 700; line-height: 1.15; }
                    .report-subline { display: flex; align-items: flex-start; justify-content: space-between; gap: 4mm; color: #475569; font-size: 9pt; line-height: 1.42; }
                    .report-subline .sub-left { flex: 1 1 auto; }
                    .report-subline .sub-desc { color: #64748b; }
                    .report-total { flex: 0 0 36mm; text-align: right; color: #334155; font-weight: 700; }
                    .report-rule { border: 0; border-top: 1.4px solid #1e3a8a; margin: 0.9mm 0 3.4mm; }
                    table.assignment-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
                    thead { display: table-header-group; }
                    table.assignment-table tbody { break-inside: auto; page-break-inside: auto; }
                    table.assignment-table tr { break-inside: avoid; page-break-inside: avoid; }
                    table.assignment-table th { background: #1e3a8a; color: #ffffff; font-weight: 700; font-size: 9pt; line-height: 1.35; text-align: left; padding: 1.6mm 1.6mm; border: 1px solid #1e3a8a; vertical-align: middle; }
                    table.assignment-table td { border: 1px solid #cbd5e1; padding: 1.8mm 1.6mm; vertical-align: middle; }
                    table.assignment-table tbody tr.row-alt td { background: #f8fafc; }
                    table.assignment-table td.group-cell { background: #eff6ff !important; color: #1e3a8a; text-align: center; font-weight: 700; font-size: 9.5pt; line-height: 1.5; }
                    .group-line { display: block; }
                    td.serial-cell { text-align: center; color: #1e293b; font-weight: 600; }
                    .teacher-name { color: #0f172a; font-weight: 700; font-size: 9.5pt; line-height: 1.4; }
                    .teacher-school { color: #334155; font-size: 8.5pt; line-height: 1.42; margin-top: 0.4mm; }
                    .teacher-contact { color: #475569; font-size: 8.5pt; line-height: 1.42; }
                    .type-name { color: #1e3a8a; font-weight: 700; font-size: 9pt; line-height: 1.38; }
                    .type-line { color: #1e293b; font-size: 8.5pt; line-height: 1.38; }
                </style>
            </head>
            <body>
                ${pages.map((pageRows, pageIndex) => `
                <div class="report-page">
                    ${pageIndex === 0 ? reportHeaderHtml : ''}
                    ${buildTable(pageRows)}
                </div>`).join('')}
            </body>
            </html>`;

        const measureReportPages = async () => {
            const frame = document.createElement('iframe');
            frame.setAttribute('aria-hidden', 'true');
            frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:128mm;height:2400px;border:0;visibility:hidden;';
            try {
                const loaded = new Promise<void>(resolve => {
                    frame.onload = () => resolve();
                });
                frame.srcdoc = buildReportHtml([reportRows]);
                document.body.appendChild(frame);
                await Promise.race([loaded, new Promise<void>(resolve => window.setTimeout(resolve, 1500))]);
                const frameDoc = frame.contentDocument;
                if (!frameDoc) return [reportRows];
                frameDoc.documentElement.style.overflow = 'hidden';
                frameDoc.body.style.overflow = 'hidden';
                await frameDoc.fonts?.ready;
                const pageElement = frameDoc.querySelector('.report-page');
                const tableElement = pageElement?.querySelector('table.assignment-table');
                const headElement = tableElement?.querySelector('thead');
                if (!pageElement || !tableElement || !headElement) return [reportRows];
                const headerHeight = tableElement.getBoundingClientRect().top - pageElement.getBoundingClientRect().top;
                const headHeight = headElement.getBoundingClientRect().height;
                const rowHeights = Array.from(tableElement.querySelectorAll('tbody tr')).map(row => row.getBoundingClientRect().height);
                const pageCapacity = (185 * 96) / 25.4 - 1;
                const pages: Array<typeof reportRows> = [];
                let currentRows: typeof reportRows = [];
                let usedHeight = headerHeight + headHeight;
                reportRows.forEach((row, rowIndex) => {
                    const rowHeight = rowHeights[rowIndex] || 0;
                    if (currentRows.length > 0 && usedHeight + rowHeight > pageCapacity) {
                        pages.push(currentRows);
                        currentRows = [];
                        usedHeight = headHeight;
                    }
                    currentRows.push(row);
                    usedHeight += rowHeight;
                });
                if (currentRows.length > 0) pages.push(currentRows);
                return pages.length > 0 ? pages : [reportRows];
            } finally {
                frame.remove();
            }
        };

        let reportPages: Array<typeof reportRows> = [reportRows];
        try {
            reportPages = await measureReportPages();
        } catch (measureError) {
            console.warn('Assignment report pagination measurement failed; falling back to a single table.', measureError);
        }
        const html = buildReportHtml(reportPages);

        Swal.fire({
            title: 'Generating PDF...',
            text: 'Preparing the A5 portrait assignment report.',
            allowOutsideClick: false,
            showConfirmButton: false,
            didOpen: () => Swal.showLoading()
        });

        try {
            const token = localStorage.getItem('blueprint_token');
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (token) headers.Authorization = `Bearer ${token}`;
            const isLocalhost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
            const apiUrl = isLocalhost ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
            const response = await fetch(`${apiUrl}/generate-pdf`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    html,
                    orientation: 'portrait',
                    filename: 'Question_Paper_Assignment_Details.pdf',
                    paperCode: 'Question Paper Assignment Details',
                    customPrintCss: true,
                    footer: {
                        padding: '10mm',
                        paddingTop: '3.5mm',
                        height: '9.5mm',
                        color: '#64748b',
                        fontSize: '8.5pt',
                        boldTitle: false,
                        ruleColor: '#e2e8f0'
                    }
                })
            });

            if (!response.ok) {
                throw new Error(`PDF generation failed: ${response.status} ${await response.text()}`);
            }

            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement('a');
            link.href = url;
            link.download = 'Question_Paper_Assignment_Details.pdf';
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 60000);
            Swal.close();
        } catch (error) {
            console.error('Assignment report PDF generation failed:', error);
            Swal.fire('PDF Export Failed', error instanceof Error ? error.message : 'Failed to generate the report.', 'error');
        }
    };

    // Reset page on filter changes
    useEffect(() => {
        setCurrentPage(1);
    }, [listSearchTerm, selectedClass, selectedSubject, selectedExam, pageSize]);
    // Paper Configuration State
    const [config, setConfig] = useState(() => {
        const defaultExam = getDefaultExamSelection();
        return {
            classLevel: 10 as ClassLevel,
            subject: SubjectType.TAMIL_AT,
            examId: '',
            examTerm: defaultExam.examTerm,
            paperType: '',
            setLabel: 'SET A',
            examYear: defaultExam.academicYear,
            totalMarks: 10,
        };
    });

    // Options
    const classOptions = [ClassLevel._8, ClassLevel._9, ClassLevel._10];
    const subjectOptions = Object.values(SubjectType);
    const activeExams = React.useMemo(() => managedExams.filter(e => e.isActive), [managedExams]);
    const termOptions = React.useMemo(() => {
        const activeTerms = activeExams.map(e => e.examTerm as ExamTerm);
        return activeTerms.length > 0 ? Array.from(new Set(activeTerms)) : Object.values(ExamTerm);
    }, [activeExams]);
    const availableExamSelections = React.useMemo(() => {
        const selections = new Map<string, { key: string; examTerm: string; academicYear: string }>();
        activeAssignedPapers.forEach(bp => {
            if (!bp.examTerm) return;
            const academicYear = normalizeAcademicYear(bp.academicYear || getCurrentAcademicYear());
            const key = getExamSelectionKey(bp.examTerm, academicYear);
            selections.set(key, { key, examTerm: bp.examTerm, academicYear });
        });
        managedExams.filter(e => e.isActive).forEach(exam => {
            const academicYear = normalizeAcademicYear(exam.academicYear || getCurrentAcademicYear());
            const key = getExamSelectionKey(exam.examTerm, academicYear);
            if (!selections.has(key)) {
                selections.set(key, { key, examTerm: exam.examTerm, academicYear });
            }
        });
        const termOrder = new Map(termOptions.map((term, index) => [term, index]));
        return Array.from(selections.values()).sort((a, b) => {
            const yearOrder = b.academicYear.localeCompare(a.academicYear, undefined, { numeric: true });
            return yearOrder || (termOrder.get(a.examTerm as ExamTerm) ?? 99) - (termOrder.get(b.examTerm as ExamTerm) ?? 99);
        });
    }, [activeAssignedPapers, managedExams, termOptions]);

    useEffect(() => {
        if (selectedExam === 'all' || availableExamSelections.length === 0) return;
        if (!availableExamSelections.some(sel => sel.key === selectedExam)) {
            setSelectedExam(availableExamSelections[0].key);
        }
    }, [availableExamSelections, selectedExam]);
    // Set options stored as 'SET A', 'SET B', etc. to match the blueprint setId format
    const setOptions = [
        { value: 'SET A', label: 'SET A' },
        { value: 'SET B', label: 'SET B' },
        { value: 'SET C', label: 'SET C' },
        { value: 'SET D', label: 'SET D' },
        { value: 'GENERAL', label: 'GENERAL SET' },
    ];
    // Sort paper types by name for consistent Type 1, Type 2, Type 3 order
    const sortedPaperTypes = React.useMemo(() =>
        [...paperTypes].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
        [paperTypes]
    );

    useEffect(() => {
        loadBaseData();
    }, []);

    useEffect(() => {
        if (activeTab === 'view') {
            loadAssignments();
        }
    }, [activeTab]);

    const loadBaseData = async () => {
        try {
            setLoading(true);
            let db = getDB();
            if (!db) db = await initDB();

            const [allUsers, pTypes, managedExamsData] = await Promise.all([
                getUsers(),
                getQuestionPaperTypes(),
                getManagedExams().catch(() => [])
            ]);

            setUsers(allUsers);
            setPaperTypes(pTypes);
            setManagedExams(managedExamsData || []);

            // Sort by name and set first type as default; default to first active exam
            const sorted = [...pTypes].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
            const active = (managedExamsData || []).filter((e: ManagedExam) => e.isActive);
            setConfig(prev => ({
                ...prev,
                ...(sorted.length > 0 ? { paperType: sorted[0].id, totalMarks: sorted[0].totalMarks } : {}),
                ...(active.length > 0 && !prev.examId ? {
                    examId: active[0].id,
                    examTerm: active[0].examTerm as ExamTerm,
                    examYear: normalizeAcademicYear(active[0].academicYear || getCurrentAcademicYear())
                } : {})
            }));
        } catch (error) {
            console.error('Failed to load data:', error);
        } finally {
            setLoading(false);
        }
    };

    const loadAssignments = async () => {
        try {
            setLoadingAssignments(true);
            const allBps = await getBlueprints('all');
            // Filter only those assigned by admin
            setAssignedPapers(allBps.filter(bp => bp.isAdminAssigned).sort((a, b) =>
                new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            ));
        } catch (error) {
            console.error('Failed to load assignments:', error);
        } finally {
            setLoadingAssignments(false);
        }
    };

    const handleDeleteAssignment = async (ids: string | string[]) => {
        const idArray = Array.isArray(ids) ? ids : [ids];
        const msg = idArray.length > 1
            ? `Are you sure you want to delete these ${idArray.length} assignments?`
            : 'Are you sure you want to delete this assignment?';

        Swal.fire({
            title: "Are you sure?",
            text: msg,
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#d33",
            cancelButtonColor: "#3085d6",
            confirmButtonText: "Yes, delete it!"
        }).then(async (result) => {
            if (result.isConfirmed) {
                try {
                    for (const id of idArray) {
                        await deleteBlueprint(id);
                    }
                    loadAssignments();
                    Swal.fire("Deleted", "Assignment(s) removed successfully.", "success");
                } catch (error) {
                    console.error('Delete failed:', error);
                    Swal.fire("Error", "Failed to delete assignment.", "error");
                }
            }
        });
    };



    const filteredUsers = teacherUsers.filter(user =>
        user.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        user.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
        user.staffId?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        user.pen?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const toggleUserSelection = (userId: string) => {
        setSelectedUserIds(prev =>
            prev.includes(userId)
                ? prev.filter(id => id !== userId)
                : [...prev, userId]
        );
    };

    const handleSelectAll = () => {
        if (selectedUserIds.length === filteredUsers.length && filteredUsers.length > 0) {
            setSelectedUserIds([]);
        } else {
            setSelectedUserIds(filteredUsers.map(u => u.id));
        }
    };

    const handleEditAssignment = (bps: Blueprint[]) => {
        setEditingBlueprintIds(bps.map(bp => bp.id));
        const first = bps[0];
        const matchedExam = activeExams.find(
            e => e.examTerm === first.examTerm && normalizeAcademicYear(e.academicYear) === normalizeAcademicYear(first.academicYear)
        ) || activeExams.find(e => e.examTerm === first.examTerm);
        setConfig({
            classLevel: first.classLevel,
            subject: first.subject,
            examId: matchedExam?.id || '',
            examTerm: first.examTerm,
            paperType: first.questionPaperTypeId,
            // Normalize setId to 'SET X' format
            setLabel: first.setId
                ? (first.setId.startsWith('SET') ? first.setId : `SET ${first.setId}`)
                : 'SET A',
            examYear: first.academicYear,
            totalMarks: first.totalMarks,
        });
        // Deduplicate ownerIds — if the same teacher has duplicate blueprints, only select them once
        const uniqueOwnerIds = [...new Set(bps.map(bp => bp.ownerId).filter(Boolean))];
        setSelectedUserIds(uniqueOwnerIds);
        setActiveTab('assign');

        // Scroll to top to see the form
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleCancelEdit = () => {
        setEditingBlueprintIds([]);
        setSelectedUserIds([]);
        // Reset to some defaults if needed, or just keep current config
    };

    const handleAssign = async () => {
        if (selectedUserIds.length === 0) {
            Swal.fire("Error", "Please select at least one teacher.", "error");
            return;
        }

        if (!config.paperType) {
            Swal.fire("Error", "Please select a paper type.", "error");
            return;
        }

        setIsAssigning(true);

        try {
            const db = getDB() || await initDB();


            const selectedPaperType = paperTypes.find(t => t.id === config.paperType) || paperTypes[0];
            const timestamp = new Date().toISOString();

            // 1. Get base curriculum
            const curriculum = await getCurriculum(config.classLevel, config.subject);
            if (!curriculum) {
                Swal.fire("Error", `No curriculum found for Class ${config.classLevel} ${config.subject}.`, "error");
                setIsAssigning(false);
                return;
            }

            // 2. Filter curriculum by term if needed
            const filteredCurriculum = filterCurriculumByTerm(db, curriculum, config.examTerm);
            if (!filteredCurriculum) {
                Swal.fire("Error", `No active units found for ${config.examTerm}.`, "error");
                setIsAssigning(false);
                return;
            }

            // Always reload users too so names are fresh
            const freshUsers = await getUsers();
            setUsers(freshUsers);

            // Deduplicate selectedUserIds to prevent creating duplicate blueprints
            const uniqueUserIds = [...new Set(selectedUserIds)];

            // Resolve teacher names for success message
            const teacherNames = uniqueUserIds
                .map(id => freshUsers.find(u => u.id === id)?.name)
                .filter(Boolean);

            // If updating, delete the old ones first
            if (editingBlueprintIds.length > 0) {
                for (const id of editingBlueprintIds) {
                    await deleteBlueprint(id);
                }
            } else {
                // For fresh assignments: check for already-assigned papers and remove old duplicates
                const existingBps = await getBlueprints('all');
                const duplicateIds = existingBps
                    .filter(bp =>
                        bp.isAdminAssigned &&
                        uniqueUserIds.includes(bp.ownerId) &&
                        bp.questionPaperTypeId === config.paperType &&
                        bp.examTerm === config.examTerm &&
                        bp.academicYear === config.examYear &&
                        // Normalize both sides for comparison
                        (bp.setId || 'SET A').replace(/^SET\s*/i, '').trim() === (config.setLabel || 'SET A').replace(/^SET\s*/i, '').trim() &&
                        bp.classLevel === config.classLevel &&
                        bp.subject === config.subject
                    )
                    .map(bp => bp.id);
                for (const id of duplicateIds) {
                    await deleteBlueprint(id);
                }
            }

            // Create new blueprints for all unique selected users
            for (const userId of uniqueUserIds) {
                const items = generateBlueprintTemplate(
                    db,
                    filteredCurriculum,
                    config.examTerm,
                    config.paperType
                ).map(item => ({
                    ...item,
                    id: Math.random().toString(36).substr(2, 9)
                }));

                const newBlueprint: Blueprint = {
                    id: Math.random().toString(36).substr(2, 9),
                    ownerId: userId,
                    classLevel: config.classLevel,
                    subject: config.subject,
                    questionPaperTypeId: config.paperType,
                    questionPaperTypeName: selectedPaperType.name,
                    examTerm: config.examTerm,
                    academicYear: config.examYear,
                    setId: config.setLabel,
                    totalMarks: config.totalMarks,
                    items: items,
                    isConfirmed: false,
                    isLocked: false,
                    isHidden: false,
                    createdAt: timestamp,
                    isAdminAssigned: true,
                    reportSettings: {
                        fontFamily: "TAU-Paalai",
                        fontSizeBody: 12,
                        fontSizeTitle: 14,
                        fontSizeTamil: 14,
                        rowHeight: 35,
                        columnWidths: {},
                        showLogo: true,
                        compactMode: false,
                        lineHeight: 1.6
                    }
                };

                await saveBlueprint(newBlueprint);
            }

            const teacherList = teacherNames.length > 0
                ? `\n\nTeachers:\n${teacherNames.map(n => `• ${n}`).join('\n')}`
                : '';

            const successMsg = editingBlueprintIds.length > 0
                ? `Successfully updated assignment.${teacherList}`
                : `Successfully assigned to ${uniqueUserIds.length} teacher(s).${teacherList}`;

            Swal.fire("Success", successMsg, "success");

            setEditingBlueprintIds([]);
            setSelectedUserIds([]);

            if (onAssign) {
                onAssign();
            }

            // Always reload and switch to view tab so teacher names show immediately
            await loadAssignments();
            setActiveTab('view');

        } catch (error: any) {
            console.error('Process failed:', error);
            Swal.fire("Error", `Process failed: ${error.message}`, "error");
        } finally {
            setIsAssigning(false);
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center p-24 space-y-4">
                <Loader2 className="animate-spin text-blue-600" size={48} />
                <p className="text-gray-400 font-bold uppercase tracking-widest text-xs">Initializing Database...</p>
            </div>
        );
    }

    return (
        <div className={`space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 ${activeTab === 'assign' && selectedUserIds.length > 0 ? 'pb-44 lg:pb-32' : ''}`}>
            {/* Header Section */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-100 pb-6">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-blue-600 rounded-2xl text-white shadow-lg shadow-blue-100">
                        <UserPlus size={24} />
                    </div>
                    <div>
                        <h2 className="text-2xl font-bold text-gray-900 font-display tracking-tight">
                            Assignment Manager
                        </h2>
                    </div>
                </div>

                <div className="flex p-1 bg-gray-100/80 rounded-xl backdrop-blur-md border border-gray-200 shadow-inner w-full md:w-auto">
                    <button
                        onClick={() => setActiveTab('assign')}
                        className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-lg font-bold text-xs transition-all duration-300 ${activeTab === 'assign'
                            ? 'bg-white text-blue-600 shadow-md'
                            : 'text-gray-500 hover:text-gray-800'
                            }`}
                    >
                        <PlusCircle size={16} /> New Assignment
                    </button>
                    <button
                        onClick={() => setActiveTab('view')}
                        className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-lg font-bold text-xs transition-all duration-300 ${activeTab === 'view'
                            ? 'bg-white text-blue-600 shadow-md'
                            : 'text-gray-500 hover:text-gray-800'
                            }`}
                    >
                        <List size={16} /> View Assignments
                    </button>
                </div>
            </div>

            {activeTab === 'assign' ? (
                <div className="space-y-6">
                    {/* Top Section: Paper Setup */}
                    <div className="space-y-4">
                        <div className="ap-card overflow-hidden border-blue-50 shadow-sm">
                            <div className="p-4 border-b border-gray-50 bg-blue-50/30 flex items-center justify-between">
                                <h3 className="font-bold text-blue-900 font-display flex items-center gap-2 text-sm">
                                    <Settings size={16} className="text-blue-600" />
                                    1. Paper Setup
                                </h3>
                            </div>
                            <div className="p-3.5 grid grid-cols-2 md:grid-cols-3 gap-3">
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                        <Layers size={12} /> Class
                                    </label>
                                    <select
                                        value={config.classLevel}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            const parsedVal = isNaN(Number(val)) ? val : Number(val);
                                            setConfig({ ...config, classLevel: parsedVal as ClassLevel });
                                        }}
                                        className="ap-select w-full px-3 py-2 leading-snug bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 hover:border-blue-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none transition-all cursor-pointer"
                                    >
                                        {classOptions.map(opt => <option key={opt} value={opt}>Class {opt}</option>)}
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                        <BookOpen size={12} /> Subject
                                    </label>
                                    <select
                                        value={config.subject}
                                        onChange={(e) => setConfig({ ...config, subject: e.target.value as SubjectType })}
                                        className="ap-select w-full px-3 py-2 leading-snug bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 hover:border-blue-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none transition-all cursor-pointer"
                                    >
                                        {subjectOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                        <Calendar size={12} /> Active Exam
                                    </label>
                                    <select
                                        value={config.examId}
                                        onChange={(e) => {
                                            const selected = activeExams.find(ex => ex.id === e.target.value);
                                            if (selected) {
                                                setConfig({
                                                    ...config,
                                                    examId: selected.id,
                                                    examTerm: selected.examTerm as ExamTerm,
                                                    examYear: normalizeAcademicYear(selected.academicYear || getCurrentAcademicYear())
                                                });
                                            }
                                        }}
                                        className="ap-select w-full px-3 py-2 leading-snug bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 hover:border-blue-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none transition-all cursor-pointer"
                                    >
                                        {activeExams.length === 0 ? (
                                            <option value="">No Active Exam</option>
                                        ) : (
                                            activeExams.map(exam => (
                                                <option key={exam.id} value={exam.id}>{exam.name}</option>
                                            ))
                                        )}
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                        <FileText size={12} /> Paper Type
                                    </label>
                                    <select
                                        value={config.paperType}
                                        onChange={(e) => {
                                            const type = sortedPaperTypes.find(t => t.id === e.target.value);
                                            setConfig({
                                                ...config,
                                                paperType: e.target.value,
                                                totalMarks: type?.totalMarks || config.totalMarks
                                            });
                                        }}
                                        className="ap-select w-full px-3 py-2 leading-snug bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 hover:border-blue-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none transition-all cursor-pointer"
                                    >
                                        <option value="" disabled>Select Type</option>
                                        {sortedPaperTypes.map(type => (
                                            <option key={type.id} value={type.id}>{type.name} ({type.totalMarks} Marks)</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                        <PlusCircle size={12} /> Question Set
                                    </label>
                                    <select
                                        value={config.setLabel}
                                        onChange={(e) => setConfig({ ...config, setLabel: e.target.value })}
                                        className="ap-select w-full px-3 py-2 leading-snug bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 hover:border-blue-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none transition-all cursor-pointer"
                                    >
                                        {setOptions.map(opt => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Marks</label>
                                    <input
                                        type="number"
                                        disabled
                                        value={isNaN(config.totalMarks) ? '' : config.totalMarks}
                                        onChange={(e) => setConfig({ ...config, totalMarks: parseInt(e.target.value) || 0 })}
                                        placeholder="Marks"
                                        className="ap-input w-full px-3 py-2 leading-snug bg-slate-100 border border-slate-200 rounded-xl text-sm font-semibold text-slate-500 cursor-not-allowed"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Bottom Section: Teacher Selection and Assign Button */}
                    <div className="space-y-4">
                        <div className="ap-card flex flex-col h-[700px] shadow-lg shadow-gray-100 overflow-hidden">
                            <div className="p-4 border-b border-gray-100 bg-white sticky top-0 z-10 backdrop-blur-md">
                                <div className="flex items-center justify-between">
                                    <h3 className="font-bold text-gray-800 font-display flex items-center gap-2 text-sm">
                                        <Users size={16} className="text-blue-600" />
                                        2. Select Teachers
                                    </h3>
                                    <div className="px-3 py-1 bg-blue-50 text-blue-700 rounded-xl text-[10px] font-black uppercase tracking-widest border border-blue-100">
                                        {[...new Set(selectedUserIds)].length} / {teacherUsers.length} Selected
                                    </div>
                                </div>
                            </div>

                            <div className="px-4 py-3 bg-gray-50/50 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                                <div className="flex items-center justify-between sm:justify-start gap-3">
                                    <button
                                        onClick={handleSelectAll}
                                        className="text-[10px] font-black text-blue-600 uppercase tracking-widest hover:text-blue-800 transition-colors flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-gray-100 shadow-sm hover:shadow-md active:scale-95"
                                    >
                                        <CheckCircle size={12} />
                                        {selectedUserIds.length === filteredUsers.length && filteredUsers.length > 0 ? 'Deselect All' : 'Select All Filtered'}
                                    </button>
                                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest flex items-center gap-1.5 whitespace-nowrap">
                                        <Filter size={11} />
                                        {filteredUsers.length} Results
                                    </span>
                                </div>

                                <div className="relative group w-full sm:w-64 md:w-72 sm:ml-auto">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" size={15} />
                                    <input
                                        type="text"
                                        placeholder="Search teachers..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="ap-input w-full pl-9 pr-3 h-9 bg-white border border-gray-200 rounded-xl focus:border-blue-500 focus:shadow-sm transition-all text-sm"
                                    />
                                </div>
                            </div>

                            <div className="flex-1 overflow-y-auto custom-scrollbar p-3">
                                {filteredUsers.length === 0 ? (
                                    <div className="h-full flex flex-col items-center justify-center p-8 text-center">
                                        <div className="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center text-gray-300 mb-4 border border-dashed border-gray-200">
                                            <Users size={32} />
                                        </div>
                                        <p className="font-bold text-gray-400 text-xs">No teachers found.</p>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-2 gap-2">
                                        {filteredUsers.map(user => {
                                            const isSelected = selectedUserIds.includes(user.id);
                                            return (
                                                <div
                                                    key={user.id}
                                                    onClick={() => toggleUserSelection(user.id)}
                                                    className={`p-2.5 sm:p-3 flex items-center justify-between gap-1.5 sm:gap-2 cursor-pointer rounded-xl border transition-all duration-200 group/item ${isSelected
                                                        ? 'bg-blue-50/50 border-blue-200 ring-1 ring-blue-50'
                                                        : 'bg-white border-gray-100 hover:border-blue-200 hover:bg-gray-50/30'
                                                        }`}
                                                >
                                                    <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                                                        <div className={`hidden sm:flex w-9 h-9 shrink-0 rounded-lg items-center justify-center text-sm font-black transition-all ${isSelected
                                                            ? 'bg-blue-600 text-white'
                                                            : 'bg-gray-100 text-gray-400 group-hover/item:bg-blue-100 group-hover/item:text-blue-400'
                                                            }`}>
                                                            {user.name.charAt(0).toUpperCase()}
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <AutoFitText
                                                                text={user.name}
                                                                minFontSize={9}
                                                                className={`font-bold transition-colors ${isSelected ? 'text-blue-900' : 'text-gray-900'}`}
                                                            />
                                                            <div className="text-[9px] text-gray-400 font-bold uppercase tracking-wider truncate">
                                                                PEN: {user.pen || 'N/A'}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className={`w-5 h-5 shrink-0 rounded-md border flex items-center justify-center transition-all ${isSelected
                                                        ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                                                        : 'border-gray-200 bg-gray-50 group-hover/item:border-blue-200'
                                                        }`}>
                                                        {isSelected && <CheckCircle size={12} strokeWidth={3} />}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Summary and Assign Button: only shown when at least one teacher is selected */}
                            {selectedUserIds.length > 0 && (
                            <div className="p-4 bg-gradient-to-r from-blue-600 to-indigo-700 text-white animate-in fade-in duration-300 fixed inset-x-0 bottom-0 z-40 shadow-2xl shadow-black/25 slide-in-from-bottom-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:inset-x-auto lg:right-6 lg:bottom-6 lg:rounded-2xl lg:min-w-[560px] lg:pb-4 lg:shadow-xl">
                                <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center backdrop-blur-md">
                                                <Layers size={16} />
                                            </div>
                                            <div>
                                                <div className="text-[8px] font-black text-white/50 uppercase tracking-widest">Configuration</div>
                                                <div className="font-extrabold text-white text-[11px]">Class {config.classLevel} - {config.subject}</div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center backdrop-blur-md">
                                                <Users size={16} />
                                            </div>
                                            <div>
                                                <div className="text-[8px] font-black text-white/50 uppercase tracking-widest">Target</div>
                                                <div className="font-extrabold text-white text-[11px]">{[...new Set(selectedUserIds)].length} Selected</div>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 w-full sm:w-auto">
                                        {editingBlueprintIds.length > 0 && (
                                            <button
                                                onClick={handleCancelEdit}
                                                className="flex-1 sm:flex-none px-4 py-2 bg-white/10 text-white border border-white/20 rounded-lg font-bold text-[10px] uppercase tracking-widest hover:bg-white/20 transition-all active:scale-95"
                                            >
                                                Cancel
                                            </button>
                                        )}
                                        <button
                                            onClick={handleAssign}
                                            disabled={isAssigning || selectedUserIds.length === 0}
                                            className="flex-1 sm:flex-none px-8 py-2.5 bg-white text-blue-700 rounded-xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-blue-50 transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-black/10"
                                        >
                                            {isAssigning ? (
                                                <>
                                                    <Loader2 className="animate-spin" size={14} />
                                                    Processing...
                                                </>
                                            ) : (
                                                <>
                                                    {editingBlueprintIds.length > 0 ? 'Update' : 'Confirm Assign'}
                                                    <ArrowRight size={14} />
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>
                            </div>
                            )}
                        </div>
                    </div>
                </div>
            ) : (

                <div className="space-y-6">
                    {/* View Assignments List */}
                    <div className="ap-card overflow-hidden">
                        <div className="p-4 sm:p-5 border-b border-slate-100 bg-white space-y-3.5">
                            <div className="flex items-center justify-between gap-2 sm:gap-3">
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                                <div className="w-9 h-9 sm:w-10 sm:h-10 bg-purple-100 rounded-2xl text-purple-600 flex items-center justify-center shrink-0">
                                    <List size={20} />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <h3 className="font-extrabold text-slate-900 text-sm sm:text-lg leading-tight truncate">Assigned Question Papers</h3>
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                                <button type="button" onClick={handleExportAssignmentsText} disabled={flatAssignments.length === 0} className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap cursor-pointer" title="Export the filtered assignments as a text (.txt) file">
                                    <Download size={13} />
                                    <span>Export TXT</span>
                                </button>
                                <button type="button" onClick={handleExportAssignmentsPDF} disabled={flatAssignments.length === 0} className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-blue-600 px-2.5 text-[11px] font-bold text-white shadow-xs transition-colors hover:bg-blue-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap cursor-pointer" title="Export the filtered assignments as an A5 portrait PDF">
                                    <FileText size={13} />
                                    <span>Export PDF</span>
                                </button>
                                <button onClick={loadAssignments} className="h-8 w-8 sm:h-9 sm:w-9 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all flex items-center justify-center border border-slate-200 bg-white active:scale-95 shrink-0 cursor-pointer" title="Refresh List" aria-label="Refresh List">
                                    <RefreshCw size={15} className={loadingAssignments ? 'animate-spin' : ''} />
                                </button>
                            </div>
                            </div>

                            <div className="grid grid-cols-2 md:flex md:flex-nowrap md:items-center gap-2 pt-2.5 border-t border-slate-100">
                                <select
                                    value={selectedClass}
                                    onChange={(e) => setSelectedClass(e.target.value)}
                                    className="bg-slate-50/80 border border-slate-200 rounded-2xl !px-3.5 !py-2 !min-h-[40px] text-xs font-bold text-slate-800 focus:bg-white focus:border-purple-400 focus:ring-2 focus:ring-purple-100 focus:outline-none w-full md:w-auto shrink-0 cursor-pointer"
                                >
                                    <option value="all">All Classes</option>
                                    <option value="8">Class 8</option>
                                    <option value="9">Class 9</option>
                                    <option value="10">Class 10</option>
                                    <option value="SSLC">SSLC</option>
                                </select>
                                
                                <select
                                    value={selectedSubject}
                                    onChange={(e) => setSelectedSubject(e.target.value)}
                                    className="bg-slate-50/80 border border-slate-200 rounded-2xl !px-3.5 !py-2 !min-h-[40px] text-xs font-bold text-slate-800 focus:bg-white focus:border-purple-400 focus:ring-2 focus:ring-purple-100 focus:outline-none w-full md:w-auto shrink-0 cursor-pointer"
                                >
                                    <option value="all">All Subjects</option>
                                    <option value="Tamil AT">Tamil AT</option>
                                    <option value="Tamil BT">Tamil BT</option>
                                </select>

                                <select
                                    value={selectedExam}
                                    onChange={(e) => setSelectedExam(e.target.value)}
                                    className="bg-slate-50/80 border border-slate-200 rounded-2xl !px-3.5 !py-2 !min-h-[40px] text-xs font-bold text-slate-800 focus:bg-white focus:border-purple-400 focus:ring-2 focus:ring-purple-100 focus:outline-none w-full md:w-auto md:max-w-[260px] shrink-0 cursor-pointer truncate"
                                >
                                    <option value="all">All Exams</option>
                                    {availableExamSelections.map(selection => (
                                        <option key={selection.key} value={selection.key}>
                                            {selection.examTerm} ({selection.academicYear})
                                        </option>
                                    ))}
                                </select>

                                <div className="md:flex-1 relative min-w-0">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                                    <input
                                        type="text"
                                        placeholder="Search assignments..."
                                        value={listSearchTerm}
                                        onChange={(e) => setListSearchTerm(e.target.value)}
                                        className="w-full h-10 pl-10 pr-4 border border-slate-200 rounded-2xl text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-100 focus:border-purple-400 transition-all bg-slate-50/80 focus:bg-white"
                                    />
                                </div>

                                <button
                                    type="button"
                                    onClick={handleExportAssignmentsPDF}
                                    disabled={flatAssignments.length === 0}
                                    className="hidden"
                                    title="Export the filtered assignments as an A5 portrait PDF"
                                >
                                    <FileText size={16} />
                                    <span>Export PDF</span>
                                </button>

                                <button
                                    onClick={loadAssignments}
                                    className="hidden"
                                    title="Refresh List"
                                >
                                    <RefreshCw size={20} className={loadingAssignments ? 'animate-spin' : ''} />
                                </button>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-sm border-collapse">
                                <thead>
                                    <tr className="bg-gray-50/80 border-b border-gray-100 text-left">
                                        <th className="p-3 font-black uppercase text-[9px] tracking-widest text-gray-400 border-x border-gray-100">Teacher & School</th>
                                        <th className="p-3 font-black uppercase text-[9px] tracking-widest text-gray-400 border-x border-gray-100">Class & Subject</th>
                                        <th className="p-3 font-black uppercase text-[9px] tracking-widest text-gray-400 border-x border-gray-100">Set & Paper Type</th>
                                        <th className="p-3 font-black uppercase text-[9px] tracking-widest text-gray-400 border-x border-gray-100">Confirmation Status</th>
                                        <th className="p-3 font-black uppercase text-[9px] tracking-widest text-gray-400 text-right no-print border-l border-gray-100">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {loadingAssignments ? (
                                        <tr>
                                            <td colSpan={5} className="p-12 text-center">
                                                <div className="flex flex-col items-center gap-2">
                                                    <Loader2 className="animate-spin text-blue-600" size={24} />
                                                    <p className="text-gray-400 font-bold text-[10px] uppercase tracking-widest">Loading...</p>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : paginatedAssignments.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="p-12 text-center">
                                                <div className="flex flex-col items-center gap-2">
                                                    <FileText className="text-gray-200" size={32} />
                                                    <p className="text-gray-400 font-bold text-xs">No assignments found.</p>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        paginatedAssignments.map(assignment => {
                                            const bp = assignment.blueprint;
                                            const teacher = assignment.teacher;
                                            
                                            // Calculate confirmed components count (Question Paper & Answer Key are unified)
                                            const isQpOrAkConfirmed = !!(bp.isQuestionConfirmed || bp.isAnswerKeyConfirmed);
                                            const blueprintStatus = bp.isConfirmed
                                                ? 'Completed'
                                                : bp.isBlueprintSaved
                                                    ? 'Pending'
                                                    : 'Not Started';
                                            const hasQpSaved = !!(bp.isQuestionsSaved || bp.items?.some(item =>
                                                (item.questionText && item.questionText.replace(/<[^>]*>/g, '').trim() !== '') ||
                                                (item.questionTextB && item.questionTextB.replace(/<[^>]*>/g, '').trim() !== '')
                                            ));
                                            const questionPaperStatus = isQpOrAkConfirmed
                                                ? 'Completed'
                                                : hasQpSaved
                                                    ? 'Pending'
                                                    : 'Not Started';
                                            const hasAkSaved = !!(bp.isQuestionsSaved || bp.items?.some(item =>
                                                (item.answerText && item.answerText.replace(/<[^>]*>/g, '').trim() !== '') ||
                                                (item.answerTextB && item.answerTextB.replace(/<[^>]*>/g, '').trim() !== '') ||
                                                item.discourseId ||
                                                item.discourseIdB ||
                                                (item.structuredAnswers && item.structuredAnswers.length > 0) ||
                                                (item.structuredAnswersB && item.structuredAnswersB.length > 0)
                                            ));
                                            const answerKeyStatus = isQpOrAkConfirmed
                                                ? 'Completed'
                                                : hasAkSaved
                                                    ? 'Pending'
                                                    : 'Not Started';
                                            const confirmedCount = [
                                                bp.isConfirmed,
                                                isQpOrAkConfirmed,
                                                isQpOrAkConfirmed
                                            ].filter(Boolean).length;
                                            
                                            let badgeClass = "bg-amber-50 text-amber-700 border-amber-200";
                                            if (confirmedCount === 3) {
                                                badgeClass = "bg-green-50 text-green-700 border-green-200";
                                            } else if (confirmedCount === 0) {
                                                badgeClass = "bg-red-50 text-red-700 border-red-200";
                                            }

                                            return (
                                                <tr key={assignment.key} className="hover:bg-purple-50/20 transition-colors group border-b border-gray-100">
                                                    {/* Teacher & School */}
                                                    <td className="p-4 align-middle border-x border-gray-50 whitespace-nowrap">
                                                        <div className="flex flex-col gap-0.5">
                                                            <div className="font-bold text-gray-900 text-sm">{teacher.name}</div>
                                                            {teacher.schoolName && (
                                                                <div className="text-[10px] text-gray-500 font-medium">
                                                                    {teacher.schoolName}
                                                                </div>
                                                            )}
                                                            {teacher.pen && (
                                                                <div className="text-[9px] text-gray-400 font-bold uppercase tracking-wider">
                                                                    PEN: {teacher.pen}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </td>

                                                    {/* Class & Subject */}
                                                    <td className="p-4 align-middle border-r border-gray-50 font-bold text-gray-900 whitespace-nowrap">
                                                        {assignment.classLevel}-{assignment.subject}
                                                    </td>

                                                    {/* Set & Paper Type */}
                                                    <td className="p-4 align-middle border-r border-gray-50 min-w-[200px]">
                                                        <div className="flex flex-col gap-1">
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <span className="text-[10px] font-black bg-purple-50 text-purple-600 px-2.5 py-1 rounded-xl border border-purple-100 uppercase tracking-widest">
                                                                    {(() => {
                                                                        const s = assignment.setId || 'A';
                                                                        if (s.startsWith('SET')) return s;
                                                                        if (s === 'GENERAL') return 'GENERAL SET';
                                                                        return `SET ${s}`;
                                                                    })()}
                                                                </span>
                                                                <span className="font-black text-gray-800 text-[11px] uppercase tracking-tight leading-tight">
                                                                    {assignment.questionPaperTypeName}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-1.5 mt-1">
                                                                <span className="text-[9px] font-black bg-blue-50 text-blue-600 px-2 py-0.5 rounded border border-blue-100 uppercase tracking-widest w-fit">
                                                                    {(() => {
                                                                        const matchedExam = managedExams.find(
                                                                            e => e.examTerm === assignment.examTerm && normalizeAcademicYear(e.academicYear) === normalizeAcademicYear(assignment.academicYear)
                                                                        ) || managedExams.find(e => e.examTerm === assignment.examTerm);
                                                                        return matchedExam?.name || assignment.examTerm;
                                                                    })()}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </td>

                                                    {/* Confirmation Status */}
                                                    <td className="p-4 align-middle border-r border-gray-50 min-w-[280px]">
                                                        <div className="flex flex-col gap-2">
                                                            {/* Summary Badge */}
                                                            <div>
                                                                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border shadow-sm ${badgeClass}`}>
                                                                    <span className={`w-1.5 h-1.5 rounded-full ${confirmedCount === 3 ? 'bg-green-500' : confirmedCount === 0 ? 'bg-red-500' : 'bg-amber-500'}`}></span>
                                                                    {confirmedCount === 3 
                                                                        ? "3/3 Confirmed" 
                                                                        : confirmedCount === 0 
                                                                            ? "Pending (0/3 Confirmed)" 
                                                                            : `${confirmedCount}/3 Confirmed`}
                                                                </span>
                                                            </div>
                                                            {/* Individual Indicators */}
                                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-600 font-medium">
                                                                <span className="flex items-center gap-1">
                                                                    <span>📊 Blueprint:</span>
                                                                    <span className={`font-black text-xs ${blueprintStatus === 'Completed' ? "text-green-600" : blueprintStatus === 'Pending' ? "text-amber-500" : "text-gray-400"}`}>
                                                                        {blueprintStatus === 'Completed' ? "✅ Completed" : blueprintStatus === 'Pending' ? "⏳ Pending" : "Not Started"}
                                                                    </span>
                                                                </span>
                                                                <span className="flex items-center gap-1">
                                                                    <span>📄 Question Paper:</span>
                                                                    <span className={`font-black text-xs ${questionPaperStatus === 'Completed' ? "text-green-600" : questionPaperStatus === 'Pending' ? "text-amber-500" : "text-gray-400"}`}>
                                                                        {questionPaperStatus === 'Completed' ? "✅ Completed" : questionPaperStatus === 'Pending' ? "⏳ Pending" : "Not Started"}
                                                                    </span>
                                                                </span>
                                                                <span className="flex items-center gap-1">
                                                                    <span>🔑 Answer Key:</span>
                                                                    <span className={`font-black text-xs ${answerKeyStatus === 'Completed' ? "text-green-600" : answerKeyStatus === 'Pending' ? "text-amber-500" : "text-gray-400"}`}>
                                                                        {answerKeyStatus === 'Completed' ? "✅ Completed" : answerKeyStatus === 'Pending' ? "⏳ Pending" : "Not Started"}
                                                                    </span>
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </td>

                                                    {/* Actions */}
                                                    <td className="p-3 text-right no-print align-middle border-l border-gray-50">
                                                        <div className="flex items-center justify-end gap-2">
                                                            <button
                                                                onClick={() => handleEditAssignment([bp])}
                                                                className="p-1.5 text-blue-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                                                                title="Edit Assignment"
                                                            >
                                                                <Edit size={14} />
                                                            </button>
                                                            <button
                                                                onClick={() => handleDeleteAssignment([bp.id])}
                                                                className="p-1.5 text-gray-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                                                                title="Delete Assignment"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Pagination Controls */}
                        <div className="px-6 py-4 border-t border-gray-50 bg-gray-50/20 flex flex-col sm:flex-row items-center justify-between gap-4">
                            {/* Page Size & Info */}
                            <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
                                <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">Rows per page:</span>
                                    <select
                                        value={pageSize}
                                        onChange={(e) => {
                                            setPageSize(Number(e.target.value));
                                            setCurrentPage(1);
                                        }}
                                        className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-xs font-black text-gray-700 focus:outline-none shadow-sm cursor-pointer"
                                    >
                                        {[6, 12, 18, 24, 30].map(size => (
                                            <option key={size} value={size}>{size}</option>
                                        ))}
                                    </select>
                                </div>
                                <span className="text-xs font-bold text-gray-500">
                                    Showing {flatAssignments.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to{' '}
                                    {Math.min(currentPage * pageSize, flatAssignments.length)} of {flatAssignments.length} entries
                                </span>
                            </div>

                            {/* Page Navigation */}
                            {totalPages > 1 && (
                                <div className="flex items-center gap-1.5 w-full sm:w-auto justify-center sm:justify-end">
                                    <button
                                        onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                                        disabled={currentPage === 1}
                                        className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 disabled:hover:text-gray-500 transition-all shadow-sm active:scale-95 shrink-0"
                                    >
                                        <ChevronLeft size={16} strokeWidth={2.5} />
                                    </button>

                                    {/* Direct Page Links */}
                                    {Array.from({ length: totalPages }).map((_, idx) => {
                                        const pageNum = idx + 1;
                                        const isFirst = pageNum === 1;
                                        const isLast = pageNum === totalPages;
                                        const isWithinRange = Math.abs(pageNum - currentPage) <= 1;

                                        if (isFirst || isLast || isWithinRange) {
                                            return (
                                                <button
                                                    key={pageNum}
                                                    onClick={() => setCurrentPage(pageNum)}
                                                    className={`w-9 h-9 rounded-xl font-black text-xs transition-all shadow-sm active:scale-95 shrink-0 ${
                                                        currentPage === pageNum
                                                            ? 'bg-blue-600 text-white border border-blue-600 shadow-blue-100'
                                                            : 'bg-white text-gray-600 hover:bg-blue-50/20 border border-gray-100'
                                                    }`}
                                                >
                                                    {pageNum}
                                                </button>
                                            );
                                        } else if (
                                            (pageNum === 2 && currentPage > 3) ||
                                            (pageNum === totalPages - 1 && currentPage < totalPages - 2)
                                        ) {
                                            return <span key={pageNum} className="text-gray-400 text-xs px-1 select-none">...</span>;
                                        }
                                        return null;
                                    })}

                                    <button
                                        onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                                        disabled={currentPage === totalPages}
                                        className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 disabled:hover:text-gray-500 transition-all shadow-sm active:scale-95 shrink-0"
                                    >
                                        <ChevronRight size={16} strokeWidth={2.5} />
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminAssignmentManager;


