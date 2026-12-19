import React, { useState, useEffect } from 'react';
import Swal from 'sweetalert2';
import { PDFDocument } from 'pdf-lib';
import {
    FileText, Lock, Unlock, Eye, EyeOff, Search, Trash2, User as UserIcon, Calendar, BookOpen, Clock, Share2, X, Plus, UserPlus, Edit2, CheckCircle, RotateCcw, Loader2, ChevronLeft, ChevronRight, Download, Layers3, KeyRound, Printer
} from 'lucide-react';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { Blueprint, User, ExamTerm, ManagedExam } from '../types';
import { getBlueprints, getUsers, deleteBlueprint, toggleBlueprintLock, toggleBlueprintHidden, bulkSetBlueprintsHidden, bulkConfirmBlueprints, getSharedWithUsers, removeShare, shareBlueprint, resetBlueprintConfirmation, saveBlueprint, getCurrentAcademicYear, getCurriculum, getManagedExams, getQuestionPaperTypes, isBlueprintExamActive } from '../services/db';
import { getExamSelectionKey } from '../utils/examSelection';
import { formatStandardExamPaths, buildStandardPaperBaseName, buildTeacherDetailsText } from '../utils/folderFormat';
import { buildDesignCraftTextExportPayload } from '../utils/designcraftExport';
import { runBulkExportAndMerge, runBulkExamExport, generateReport1PDF, generateReport2PDF, generateReport3PDF, generateAnswerKeyPDF } from '../services/pdfExportService';

interface AdminQuestionPaperManagerProps {
    user: User;
    onEditBlueprint: (bp: Blueprint) => void;
}

import { TableRowSkeleton, CardSkeleton } from './LoadingSkeleton';

const AdminQuestionPaperManager = ({ user, onEditBlueprint }: AdminQuestionPaperManagerProps) => {
    const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
    const [users, setUsers] = useState<User[]>([]);
    const [managedExams, setManagedExams] = useState<ManagedExam[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedFilter, setSelectedFilter] = useState<string>(() => localStorage.getItem('adminQpSelectedFilter') || '');
    const [selectedShareBp, setSelectedShareBp] = useState<string | null>(null);
    const [userSearchTerm, setUserSearchTerm] = useState('');
    const [sharedUsers, setSharedUsers] = useState<User[]>([]);
    const [loadingShared, setLoadingShared] = useState(false);
    const [resettingBlueprintIds, setResettingBlueprintIds] = useState<Set<string>>(() => new Set());
    const [isBulkTogglingHidden, setIsBulkTogglingHidden] = useState(false);
    const [selectedBulkAction, setSelectedBulkAction] = useState<string>('qp');
    const [currentPage, setCurrentPage] = useState<number>(() => {
        const saved = Number(localStorage.getItem('adminQpCurrentPage'));
        return Number.isFinite(saved) && saved >= 1 ? Math.floor(saved) : 1;
    });
    const [pageSize, setPageSize] = useState<number>(() => {
        const saved = Number(localStorage.getItem('adminQpPageSize'));
        return [6, 12, 18, 24, 30].includes(saved) ? saved : 6;
    });
    const prevFilterRef = React.useRef<{ searchTerm: string; selectedFilter: string } | null>(null);
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
        const saved = localStorage.getItem('adminQpViewMode');
        return saved === 'list' || saved === 'grid' ? saved : 'grid';
    });

    useEffect(() => {
        loadData();
    }, []);

    useEffect(() => {
        localStorage.setItem('adminQpViewMode', viewMode);
    }, [viewMode]);

    useEffect(() => {
        localStorage.setItem('adminQpCurrentPage', String(currentPage));
    }, [currentPage]);

    useEffect(() => {
        localStorage.setItem('adminQpPageSize', String(pageSize));
    }, [pageSize]);

    useEffect(() => {
        if (selectedFilter) {
            localStorage.setItem('adminQpSelectedFilter', selectedFilter);
        }
    }, [selectedFilter]);

    useEffect(() => {
        if (!prevFilterRef.current) {
            prevFilterRef.current = { searchTerm, selectedFilter };
            return;
        }
        const prev = prevFilterRef.current;
        const searchChanged = prev.searchTerm !== searchTerm;
        const filterChanged = prev.selectedFilter !== selectedFilter && prev.selectedFilter !== '';
        prevFilterRef.current = { searchTerm, selectedFilter };
        if (searchChanged || filterChanged) {
            setCurrentPage(1);
        }
    }, [searchTerm, selectedFilter]);

    useEffect(() => {
        const loadSharedUsers = async () => {
            if (!selectedShareBp) {
                setSharedUsers([]);
                return;
            }
            setLoadingShared(true);
            try {
                const data = await getSharedWithUsers(selectedShareBp);
                setSharedUsers(data);
            } catch (error) {
                console.error("Error loading shared users:", error);
            } finally {
                setLoadingShared(false);
            }
        };
        loadSharedUsers();
    }, [selectedShareBp]);

    const loadData = async () => {
        setLoading(true);
        try {
            const [rawBlueprints, allUsers, managedExamsData] = await Promise.all([
                getBlueprints('all'),
                getUsers(),
                getManagedExams().catch(() => [])
            ]);
            setManagedExams(managedExamsData || []);
            const allBlueprints = rawBlueprints.filter(bp =>
                isBlueprintExamActive(bp, managedExamsData, { includeHidden: true })
            );
            setBlueprints(allBlueprints);
            setUsers(allUsers);

            // Auto-select the latest created exam if no filter is selected
            if (!selectedFilter && allBlueprints.length > 0) {
                const sorted = [...allBlueprints].sort((a, b) => 
                    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                );
                const latest = sorted[0];
                const filterStr = getExamSelectionKey(latest.examTerm, latest.academicYear || getCurrentAcademicYear());
                setSelectedFilter(filterStr);
            }
        } finally {
            setLoading(false);
        }
    };

    const handleBulkPrint = async (bp: Blueprint) => {
        try {
            Swal.fire({
                title: 'Loading Curriculum…',
                text: 'Please wait...',
                allowOutsideClick: false,
                didOpen: () => { Swal.showLoading(); }
            });
            const cur = await getCurriculum(bp.classLevel, bp.subject);
            if (!cur) {
                Swal.fire('Error', 'Curriculum not found for this class and subject.', 'error');
                return;
            }
            Swal.close();
            await runBulkExportAndMerge(bp, cur, true);
        } catch (error) {
            console.error("Bulk print failed:", error);
            Swal.fire('Error', 'Failed to load curriculum or run export.', 'error');
        }
    };

    const handleBulkExamExportClick = async () => {
        await runBulkExamExport(selectedFilter, blueprints);
    };

    const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const res = String(reader.result || '');
            resolve(res.includes(',') ? res.split(',')[1] : res);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });

    const runBulkSaveToStandardFolders = async (mode: 'answerkey' | 'reports') => {
        if (filteredBlueprints.length === 0) {
            Swal.fire('No Papers', 'தற்போதைய பட்டியலில் வினாத்தாள்கள் இல்லை.', 'info');
            return;
        }

        const isAnswerKey = mode === 'answerkey';
        const sortedTargets = sortBlueprintsForMerge(filteredBlueprints);
        const confirmResult = await Swal.fire({
            title: isAnswerKey ? 'ஆன்சர் கீ (Set / Class / Subject)' : 'ரிப்போர்டுகள் (Set / Class / Subject)',
            text: isAnswerKey
                ? `${sortedTargets.length} வினாத்தாள்களின் ஆன்சர் கீ PDF-களை Set / Class / Subject கோப்புகளில் சரியாக சேமிக்கவா?`
                : `${sortedTargets.length} வினாத்தாள்களின் Report 1, 2, 3 PDF-களை Set / Class / Subject கோப்புகளில் சரியாக சேமிக்கவா?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: isAnswerKey ? '#d97706' : '#0d9488',
            cancelButtonColor: '#64748b',
            confirmButtonText: 'ஆம், சேமிக்கவும்',
            cancelButtonText: 'ரத்து',
        });

        if (!confirmResult.isConfirmed) return;

        const tasksPerPaper = isAnswerKey
            ? [{ label: 'Answer Key', suffix: 'AnswerKey', fn: generateAnswerKeyPDF }]
            : [
                { label: 'Report 1', suffix: 'Report1', fn: generateReport1PDF },
                { label: 'Report 2', suffix: 'Report2', fn: generateReport2PDF },
                { label: 'Report 3', suffix: 'Report3', fn: generateReport3PDF },
            ];
        const totalFiles = sortedTargets.length * tasksPerPaper.length;

        Swal.fire({
            title: isAnswerKey ? 'ஆன்சர் கீ உருவாக்கப்படுகிறது…' : 'ரிப்போர்டுகள் உருவாக்கப்படுகின்றன…',
            html: `
                <div class="mt-2 space-y-2.5 text-left">
                    <div class="flex items-center justify-between text-xs font-semibold text-slate-600">
                        <span id="std-export-status">0 / ${totalFiles} completed</span>
                        <span id="std-export-percent">0%</span>
                    </div>
                    <div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                        <div id="std-export-bar" class="h-full ${isAnswerKey ? 'bg-amber-500' : 'bg-teal-600'} rounded-full transition-all duration-300 ease-out" style="width: 0%"></div>
                    </div>
                    <p id="std-export-detail" class="text-[11px] text-slate-500 truncate">Starting...</p>
                </div>
            `,
            allowOutsideClick: false,
            allowEscapeKey: false,
            showConfirmButton: false,
            didOpen: () => { Swal.showLoading(); },
        });

        const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
        const apiUrl = isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
        const token = localStorage.getItem('blueprint_token');
        const endpoint = isAnswerKey ? 'save-answer-key' : 'save-report-pdf';
        const curriculumCache = new Map<string, any>();

        const selectedExamOverride = (selectedFilter && selectedFilter !== 'all' && selectedFilter.includes('|'))
            ? (() => {
                const [term, year] = selectedFilter.split('|');
                return `${term} (${year})`;
            })()
            : undefined;

        // Detect duplicate Set/Class/Subject folders so report filenames do not overwrite each other
        const folderCounts = new Map<string, number>();
        for (const bp of sortedTargets) {
            const p = formatStandardExamPaths(bp, selectedExamOverride);
            folderCounts.set(p.relativePath, (folderCounts.get(p.relativePath) || 0) + 1);
        }

        let completed = 0;
        let savedCount = 0;
        let failedCount = 0;
        let lastError = '';
        let cloudSkipped = false;
        const zipFiles: { path: string; blob: Blob }[] = [];

        const updateProgress = (detailText: string) => {
            const container = Swal.getHtmlContainer();
            if (!container) return;
            const pct = totalFiles > 0 ? Math.round((completed / totalFiles) * 100) : 0;
            const statusEl = container.querySelector('#std-export-status');
            const percentEl = container.querySelector('#std-export-percent');
            const barEl = container.querySelector('#std-export-bar') as HTMLElement | null;
            const detailEl = container.querySelector('#std-export-detail');
            if (statusEl) statusEl.textContent = `${completed} / ${totalFiles} completed`;
            if (percentEl) percentEl.textContent = `${pct}%`;
            if (barEl) barEl.style.width = `${pct}%`;
            if (detailEl) detailEl.textContent = detailText;
        };

        for (const bp of sortedTargets) {
            const paths = formatStandardExamPaths(bp, selectedExamOverride);
            const [filterTerm, filterYear] = (selectedFilter && selectedFilter !== 'all' && selectedFilter.includes('|'))
                ? selectedFilter.split('|')
                : [bp.examTerm, bp.academicYear || getCurrentAcademicYear()];

            const curKey = `${bp.classLevel}|${bp.subject}`;
            let cur = curriculumCache.get(curKey);
            if (!cur) {
                cur = await getCurriculum(bp.classLevel, bp.subject).catch(() => null);
                if (cur) curriculumCache.set(curKey, cur);
            }

            if (!cur) {
                completed += tasksPerPaper.length;
                failedCount += tasksPerPaper.length;
                lastError = `Curriculum not found for Class ${bp.classLevel} ${bp.subject}`;
                updateProgress(`${paths.relativePath} (Skipped: curriculum missing)`);
                continue;
            }

            const teacher = users.find(u => u.id === bp.ownerId);
            const baseName = buildStandardPaperBaseName(bp, teacher);
            const teacherDetailsText = buildTeacherDetailsText(bp, teacher);
            const hasDuplicatesInFolder = (folderCounts.get(paths.relativePath) || 0) > 1;
            let addedZipDetails = false;

            for (const task of tasksPerPaper) {
                updateProgress(`${paths.relativePath} — ${task.label}`);
                try {
                    const { blob: rawBlob } = await task.fn(bp, cur, true);
                    const blob = await padPdfBlobToEvenPages(rawBlob);
                    const filename = isAnswerKey
                        ? `${baseName}_AnswerKey.pdf`
                        : (hasDuplicatesInFolder ? `${baseName}_${task.suffix}.pdf` : `${task.suffix}.pdf`);

                    const pdfBase64 = await blobToBase64(blob);
                    const response = await fetch(`${apiUrl}/designcraft-qp/${endpoint}`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        },
                        body: JSON.stringify({
                            examFolder: paths.examFolder,
                            examTerm: filterTerm,
                            academicYear: filterYear,
                            setFolder: paths.setFolder,
                            classFolder: paths.classFolder,
                            subjectFolder: paths.subjectFolder,
                            filename,
                            pdfBase64,
                            teacherDetailsText,
                        }),
                    });

                    const data = await response.json().catch(() => ({}));
                    if (data?.skipped) {
                        cloudSkipped = true;
                        zipFiles.push({ path: `${paths.examFolder}/${paths.relativePath}/${filename}`, blob });
                        if (!addedZipDetails) {
                            zipFiles.push({
                                path: `${paths.examFolder}/${paths.relativePath}/Teacher_Details.txt`,
                                blob: new Blob([teacherDetailsText], { type: 'text/plain;charset=utf-8' }),
                            });
                            addedZipDetails = true;
                        }
                        savedCount += 1;
                    } else if (!response.ok || !data?.success) {
                        failedCount += 1;
                        lastError = data?.error || data?.reason || `HTTP ${response.status}`;
                    } else {
                        savedCount += 1;
                    }
                } catch (err) {
                    console.error(`${task.label} save failed:`, err);
                    failedCount += 1;
                    lastError = err instanceof Error ? err.message : String(err);
                }
                completed += 1;
                updateProgress(`${paths.relativePath} — ${task.label}`);
            }
        }

        if (cloudSkipped && zipFiles.length > 0) {
            const zip = new JSZip();
            zipFiles.forEach(item => zip.file(item.path, item.blob));
            const zipBlob = await zip.generateAsync({ type: 'blob' });
            const zipName = isAnswerKey ? 'AnswerKeys_Set_Class_Subject.zip' : 'Reports_Set_Class_Subject.zip';
            saveAs(zipBlob, zipName);
            Swal.fire({
                title: isAnswerKey ? 'ஆன்சர் கீ ZIP தயார்!' : 'ரிப்போர்டுகள் ZIP தயார்!',
                text: `${savedCount} PDF கோப்புகள் Set / Class / Subject கோப்புகளில் அமைக்கப்பட்டு ${zipName} ஆக பதிவிறக்கம் செய்யப்பட்டது.`,
                icon: failedCount === 0 ? 'success' : 'warning',
            });
            return;
        }

        Swal.fire({
            title: failedCount === 0
                ? (isAnswerKey ? 'ஆன்சர் கீ சேமிக்கப்பட்டது!' : 'ரிப்போர்டுகள் சேமிக்கப்பட்டன!')
                : 'Completed with Warnings',
            text: `${savedCount} PDF கோப்புகள் DesignCraft-QP\\<Exam>\\Set\\Class\\Subject கோப்புகளில் சரியாக சேமிக்கப்பட்டன.${failedCount > 0 ? ` (${failedCount} failed${lastError ? `: ${lastError}` : ''})` : ''}`,
            icon: failedCount === 0 ? 'success' : 'warning',
        });
    };

    const resolvePaperSetOrder = (bp: Blueprint) => {
        const setStr = String(bp.setId || '').replace(/^SET\s*[-_ ]*/i, '').trim().toUpperCase();
        if (/^[A-Z0-9]+$/.test(setStr)) return setStr;
        const typeName = String(bp.questionPaperTypeName || '').trim();
        if (/type\s*1\b/i.test(typeName)) return 'A';
        if (/type\s*2\b/i.test(typeName)) return 'B';
        if (/type\s*3\b/i.test(typeName)) return 'C';
        return 'A';
    };

    const sortBlueprintsForMerge = (items: Blueprint[]) =>
        [...items].sort((a, b) => {
            const setCmp = resolvePaperSetOrder(a).localeCompare(resolvePaperSetOrder(b));
            if (setCmp !== 0) return setCmp;
            const clsA = a.classLevel === 'SSLC' ? 11 : parseInt(String(a.classLevel), 10) || 0;
            const clsB = b.classLevel === 'SSLC' ? 11 : parseInt(String(b.classLevel), 10) || 0;
            if (clsA !== clsB) return clsA - clsB;
            return String(a.subject || '').localeCompare(String(b.subject || ''));
        });

    const uint8ToBase64 = (bytes: Uint8Array) => {
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
        }
        return btoa(binary);
    };

    const padPdfBlobToEvenPages = async (pdfBlob: Blob): Promise<Blob> => {
        const pdfBytes = await pdfBlob.arrayBuffer();
        const doc = await PDFDocument.load(pdfBytes);
        if (doc.getPageCount() % 2 === 0) return pdfBlob;
        const lastPage = doc.getPage(doc.getPageCount() - 1);
        const { width, height } = lastPage ? lastPage.getSize() : { width: 595.28, height: 841.89 };
        doc.addPage([width, height]);
        const updatedBytes = await doc.save();
        return new Blob([new Uint8Array(updatedBytes)], { type: 'application/pdf' });
    };

    const appendPdfWithEvenPadding = async (mergedPdf: PDFDocument, pdfBlob: Blob) => {
        const pdfBytes = await pdfBlob.arrayBuffer();
        const doc = await PDFDocument.load(pdfBytes);
        const copiedPages = await mergedPdf.copyPages(doc, doc.getPageIndices());
        copiedPages.forEach(page => mergedPdf.addPage(page));

        // Pad odd page counts (1, 3, 5...) with an empty page for duplex even pages
        if (doc.getPageCount() % 2 !== 0) {
            const lastPage = copiedPages[copiedPages.length - 1];
            const { width, height } = lastPage ? lastPage.getSize() : { width: 595.28, height: 841.89 };
            mergedPdf.addPage([width, height]);
        }
    };

    const runBulkExamMergedPdf = async (mode: 'reports' | 'answerkey') => {
        if (filteredBlueprints.length === 0) {
            Swal.fire('No Papers', 'தற்போதைய பட்டியலில் வினாத்தாள்கள் இல்லை.', 'info');
            return;
        }

        const isReports = mode === 'reports';
        const confirmResult = await Swal.fire({
            title: isReports ? 'ரிப்போர்ட் ஆல் (2, 4, 6 இரட்டைப் பக்கம்)' : 'ஆன்சர் கீ ஆல் (2, 4, 6 இரட்டைப் பக்கம்)',
            text: isReports
                ? `${filteredBlueprints.length} வினாத்தாள்களுக்கும் Report 1, 2, 3 ஆகியவற்றை ஒற்றைப் பக்கத்தில் முடிந்தால் காலியான பக்கம் சேர்த்து (2, 4, 6 இரட்டைப் பக்க முறையில்) ஒரே PDF கோப்பாக தேர்வு கோப்பிற்குள் சேமிக்கவா?`
                : `${filteredBlueprints.length} வினாத்தாள்களுக்கும் ஆன்சர் கீ PDF-களை ஒற்றைப் பக்கத்தில் முடிந்தால் காலியான பக்கம் சேர்த்து (2, 4, 6 இரட்டைப் பக்க முறையில்) ஒரே PDF கோப்பாக தேர்வு கோப்பிற்குள் சேமிக்கவா?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: isReports ? '#4f46e5' : '#0284c7',
            cancelButtonColor: '#64748b',
            confirmButtonText: 'ஆம், மெர்ஜ் செய்து சேமிக்கவும்',
            cancelButtonText: 'ரத்து',
        });

        if (!confirmResult.isConfirmed) return;

        const generators = isReports
            ? [
                { label: 'Report 1', fn: generateReport1PDF },
                { label: 'Report 2', fn: generateReport2PDF },
                { label: 'Report 3', fn: generateReport3PDF },
            ]
            : [{ label: 'Answer Key', fn: generateAnswerKeyPDF }];
        const totalItems = filteredBlueprints.length * generators.length;

        Swal.fire({
            title: isReports ? 'ரிப்போர்ட் ஆல் உருவாக்கப்படுகிறது…' : 'ஆன்சர் கீ ஆல் உருவாக்கப்படுகிறது…',
            text: `0 / ${totalItems} completed`,
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); },
        });

        const sortedTargets = sortBlueprintsForMerge(filteredBlueprints);
        const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
        const apiUrl = isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
        const token = localStorage.getItem('blueprint_token');
        const curriculumCache = new Map<string, any>();

        try {
            const mergedPdf = await PDFDocument.create();
            let paperCount = 0;
            let completedItems = 0;

            for (const bp of sortedTargets) {
                const curKey = `${bp.classLevel}|${bp.subject}`;
                let cur = curriculumCache.get(curKey);
                if (!cur) {
                    cur = await getCurriculum(bp.classLevel, bp.subject);
                    if (cur) curriculumCache.set(curKey, cur);
                }
                if (!cur) {
                    completedItems += generators.length;
                    continue;
                }

                for (const gen of generators) {
                    Swal.update({
                        text: `${completedItems} / ${totalItems}: Class ${bp.classLevel} ${bp.subject} (${bp.setId || 'A'}) - ${gen.label}`,
                    });
                    const { blob: pdfBlob } = await gen.fn(bp, cur, true);
                    await appendPdfWithEvenPadding(mergedPdf, pdfBlob);
                    completedItems += 1;
                }
                paperCount += 1;
            }

            if (paperCount === 0 || mergedPdf.getPageCount() === 0) {
                Swal.fire('No PDFs', 'PDF கோப்புகளை உருவாக்க முடியவில்லை.', 'warning');
                return;
            }

            const mergedBytes = await mergedPdf.save();
            const firstBp = sortedTargets[0];
            const [filterTerm, filterYear] = (selectedFilter && selectedFilter !== 'all' && selectedFilter.includes('|'))
                ? selectedFilter.split('|')
                : [firstBp.examTerm, firstBp.academicYear || getCurrentAcademicYear()];
            const examFolder = `${filterTerm} (${filterYear})`;
            const filename = isReports
                ? `All_Reports_1_2_3_Merged_${filterYear}.pdf`
                : `All_Answer_Keys_Merged_${filterYear}.pdf`;

            const response = await fetch(`${apiUrl}/designcraft-qp/save-exam-merged-pdf`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({
                    examFolder,
                    examTerm: filterTerm,
                    academicYear: filterYear,
                    filename,
                    pdfBase64: uint8ToBase64(mergedBytes),
                }),
            });

            // Trigger browser download
            const blob = new Blob([new Uint8Array(mergedBytes)], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = filename;
            document.body.appendChild(anchor);
            anchor.click();
            document.body.removeChild(anchor);
            URL.revokeObjectURL(url);

            if (!response.ok) {
                const errText = await response.text().catch(() => '');
                throw new Error(`Downloaded, but failed to save to DesignCraft-QP folder (${response.status}): ${errText}`);
            }

            Swal.fire({
                title: isReports ? 'ரிப்போர்ட் ஆல் தயார்!' : 'ஆன்சர் கீ ஆல் தயார்!',
                text: `${paperCount} வினாத்தாள்களின் ${isReports ? 'Report 1, 2, 3' : 'ஆன்சர் கீ'} (${mergedPdf.getPageCount()} இரட்டைப் பக்கங்கள்) மெர்ஜ் செய்யப்பட்டு DesignCraft-QP\\${examFolder}\\${filename} இல் சேமிக்கப்பட்டது.`,
                icon: 'success',
            });
        } catch (err) {
            console.error('Merged PDF failed:', err);
            Swal.fire('Merge Failed', err instanceof Error ? err.message : 'Please try again.', 'error');
        }
    };

    const runBulkQuestionPapers = async (mergeAll: boolean) => {
        if (filteredBlueprints.length === 0) {
            Swal.fire('No Papers', 'தற்போதைய பட்டியலில் வினாத்தாள்கள் இல்லை.', 'info');
            return;
        }

        const sortedTargets = sortBlueprintsForMerge(filteredBlueprints);
        const confirmResult = await Swal.fire({
            title: mergeAll ? 'வினாத்தாள் ஆல் (2, 4, 6 மெர்ஜ்)' : 'வினாத்தாள் (Set / Class / Subject)',
            text: mergeAll
                ? `${sortedTargets.length} வினாத்தாள்களையும் உருவாக்கி, ஒற்றைப் பக்கத்தில் முடிந்தால் காலியான பக்கம் சேர்த்து (2, 4, 6 இரட்டைப் பக்க முறையில்) ஒரே PDF கோப்பாக தேர்வு கோப்பிற்குள் சேமிக்கவா?`
                : `${sortedTargets.length} வினாத்தாள்களையும் Set / Class / Subject கோப்புகளில் உருவாக்கி சேமிக்கவா?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: '#4f46e5',
            cancelButtonColor: '#64748b',
            confirmButtonText: mergeAll ? 'ஆம், மெர்ஜ் செய்து சேமிக்கவும்' : 'ஆம், உருவாக்கவும்',
            cancelButtonText: 'ரத்து',
        });

        if (!confirmResult.isConfirmed) return;

        Swal.fire({
            title: mergeAll ? 'வினாத்தாள் ஆல் உருவாக்கப்படுகிறது…' : 'வினாத்தாள்கள் உருவாக்கப்படுகின்றன…',
            html: `
                <div class="mt-2 space-y-2.5 text-left">
                    <div class="flex items-center justify-between text-xs font-semibold text-slate-600">
                        <span id="qp-bulk-status">0 / ${sortedTargets.length} completed</span>
                        <span id="qp-bulk-percent">0%</span>
                    </div>
                    <div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                        <div id="qp-bulk-bar" class="h-full bg-indigo-600 rounded-full transition-all duration-300 ease-out" style="width: 0%"></div>
                    </div>
                    <p id="qp-bulk-detail" class="text-[11px] text-slate-500 truncate">Loading paper types...</p>
                </div>
            `,
            allowOutsideClick: false,
            allowEscapeKey: false,
            showConfirmButton: false,
            didOpen: () => { Swal.showLoading(); },
        });

        const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
        const apiUrl = isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
        const token = localStorage.getItem('blueprint_token');
        const paperTypes = await getQuestionPaperTypes().catch(() => []);

        const selectedExamOverride = (selectedFilter && selectedFilter !== 'all' && selectedFilter.includes('|'))
            ? (() => {
                const [term, year] = selectedFilter.split('|');
                return `${term} (${year})`;
            })()
            : undefined;

        const updateProgress = (completed: number, detail: string) => {
            const container = Swal.getHtmlContainer();
            if (!container) return;
            const pct = sortedTargets.length > 0 ? Math.round((completed / sortedTargets.length) * 100) : 0;
            const statusEl = container.querySelector('#qp-bulk-status');
            const percentEl = container.querySelector('#qp-bulk-percent');
            const barEl = container.querySelector('#qp-bulk-bar') as HTMLElement | null;
            const detailEl = container.querySelector('#qp-bulk-detail');
            if (statusEl) statusEl.textContent = `${completed} / ${sortedTargets.length} completed`;
            if (percentEl) percentEl.textContent = `${pct}%`;
            if (barEl) barEl.style.width = `${pct}%`;
            if (detailEl) detailEl.textContent = detail;
        };

        try {
            const mergedPdf = mergeAll ? await PDFDocument.create() : null;
            let builtCount = 0;
            let failedCount = 0;
            let lastError = '';

            for (let idx = 0; idx < sortedTargets.length; idx += 1) {
                const bp = sortedTargets[idx];
                const paths = formatStandardExamPaths(bp, selectedExamOverride);
                updateProgress(idx, `${paths.relativePath} — Building Question Paper...`);

                try {
                    const teacher = users.find(u => u.id === bp.ownerId);
                    const { filename, text } = buildDesignCraftTextExportPayload(bp, users, paperTypes);
                    const teacherDetailsText = buildTeacherDetailsText(bp, teacher);

                    const res = await fetch(`${apiUrl}/designcraft-qp/build-paper`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        },
                        body: JSON.stringify({
                            examFolder: paths.examFolder,
                            examTerm: bp.examTerm,
                            academicYear: bp.academicYear || getCurrentAcademicYear(),
                            setFolder: paths.setFolder,
                            classFolder: paths.classFolder,
                            subjectFolder: paths.subjectFolder,
                            filename,
                            content: text,
                            teacherDetailsText,
                        }),
                    });

                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data?.success) {
                        failedCount += 1;
                        lastError = data?.error || data?.reason || `HTTP ${res.status}`;
                        continue;
                    }

                    if (mergeAll && mergedPdf && data.relPath) {
                        const pdfRes = await fetch(`${apiUrl}/designcraft-qp/view-pdf?relPath=${encodeURIComponent(data.relPath)}`, {
                            headers: token ? { Authorization: `Bearer ${token}` } : {},
                        });
                        if (pdfRes.ok) {
                            const pdfBlob = await pdfRes.blob();
                            await appendPdfWithEvenPadding(mergedPdf, pdfBlob);
                        }
                    }
                    builtCount += 1;
                } catch (err) {
                    console.error('Question paper build failed:', err);
                    failedCount += 1;
                    lastError = err instanceof Error ? err.message : String(err);
                }
                updateProgress(idx + 1, `${paths.relativePath} — Done`);
            }

            if (mergeAll && mergedPdf) {
                if (builtCount === 0 || mergedPdf.getPageCount() === 0) {
                    Swal.fire('No PDFs', lastError || 'வினாத்தாள் PDF-களை உருவாக்க முடியவில்லை.', 'warning');
                    return;
                }
                const mergedBytes = await mergedPdf.save();
                const firstBp = sortedTargets[0];
                const [filterTerm, filterYear] = (selectedFilter && selectedFilter !== 'all' && selectedFilter.includes('|'))
                    ? selectedFilter.split('|')
                    : [firstBp.examTerm, firstBp.academicYear || getCurrentAcademicYear()];
                const examFolder = `${filterTerm} (${filterYear})`;
                const filename = `All_Question_Papers_Merged_${filterYear}.pdf`;

                const saveRes = await fetch(`${apiUrl}/designcraft-qp/save-exam-merged-pdf`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: JSON.stringify({
                        examFolder,
                        examTerm: filterTerm,
                        academicYear: filterYear,
                        filename,
                        pdfBase64: uint8ToBase64(mergedBytes),
                    }),
                });

                const blob = new Blob([new Uint8Array(mergedBytes)], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = filename;
                document.body.appendChild(anchor);
                anchor.click();
                document.body.removeChild(anchor);
                URL.revokeObjectURL(url);

                if (!saveRes.ok) {
                    const errText = await saveRes.text().catch(() => '');
                    throw new Error(`Downloaded, but failed to save to DesignCraft-QP folder (${saveRes.status}): ${errText}`);
                }

                Swal.fire({
                    title: 'வினாத்தாள் ஆல் தயார்!',
                    text: `${builtCount} வினாத்தாள்கள் (${mergedPdf.getPageCount()} இரட்டைப் பக்கங்கள்) மெர்ஜ் செய்யப்பட்டு DesignCraft-QP\\${examFolder}\\${filename} இல் சேமிக்கப்பட்டது.`,
                    icon: failedCount === 0 ? 'success' : 'warning',
                });
                return;
            }

            Swal.fire({
                title: failedCount === 0 ? 'வினாத்தாள்கள் உருவாக்கப்பட்டன!' : 'Completed with Warnings',
                text: `${builtCount} வினாத்தாள் PDF கோப்புகள் DesignCraft-QP\\<Exam>\\Set\\Class\\Subject கோப்புகளில் சேமிக்கப்பட்டன.${failedCount > 0 ? ` (${failedCount} failed${lastError ? `: ${lastError}` : ''})` : ''}`,
                icon: failedCount === 0 ? 'success' : 'warning',
            });
        } catch (err) {
            console.error('Bulk question paper action failed:', err);
            Swal.fire('Failed', err instanceof Error ? err.message : 'Please try again.', 'error');
        }
    };

    const handleProceedBulkAction = async () => {
        switch (selectedBulkAction) {
            case 'qp':
                await runBulkQuestionPapers(false);
                break;
            case 'answerkey':
                await runBulkSaveToStandardFolders('answerkey');
                break;
            case 'reports':
                await runBulkSaveToStandardFolders('reports');
                break;
            case 'qp-all':
                await runBulkQuestionPapers(true);
                break;
            case 'answerkey-all':
                await runBulkExamMergedPdf('answerkey');
                break;
            case 'reports-all':
                await runBulkExamMergedPdf('reports');
                break;
            case 'bulk-zip':
                await handleBulkExamExportClick();
                break;
            case 'confirm-all':
                await handleBulkConfirmAll();
                break;
            default:
                break;
        }
    };

    const handleBulkConfirmAll = async () => {
        const targets = filteredBlueprints.filter(bp => !(bp.isConfirmed && (bp.isQuestionConfirmed || bp.isAnswerKeyConfirmed)));

        if (targets.length === 0) {
            Swal.fire('Already Confirmed', 'Every question paper in the selected exam is already confirmed.', 'info');
            return;
        }

        const result = await Swal.fire({
            title: 'Confirm All Question Papers?',
            text: `This will confirm the pattern, questions and answer key for ${targets.length} question paper(s) in the selected exam, even if the teacher has not entered them.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: '#16a34a',
            cancelButtonColor: '#64748b',
            confirmButtonText: 'Yes, confirm all'
        });

        if (!result.isConfirmed) return;

        Swal.fire({
            title: 'Confirming...',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        try {
            await bulkConfirmBlueprints(targets.map(bp => bp.id));
            await loadData();
            Swal.fire('Confirmed', `${targets.length} question paper(s) confirmed successfully.`, 'success');
        } catch (error) {
            console.error('Bulk confirm failed:', error);
            Swal.fire('Error', 'Failed to confirm question papers. Please try again.', 'error');
        }
    };

    const handleDelete = async (ids: string[]) => {
        const msg = ids.length > 1 
            ? `These ${ids.length} question papers will be permanently deleted!`
            : "This question paper will be permanently deleted!";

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
                for (const id of ids) {
                    await deleteBlueprint(id);
                }
                await loadData();
                Swal.fire("Deleted", "Question paper(s) removed successfully.", "success");
            }
        });
    };

    const handleToggleLock = async (ids: string[], isLocking?: boolean) => {
        const group = blueprints.filter(b => ids.includes(b.id));
        if (group.length > 1) {
            const options: Record<string, string> = { 'all': 'All Teachers / அனைத்து ஆசிரியர்களும்' };
            group.forEach(b => {
                const name = getUserName(b.ownerId || (b as any).userId, b.ownerName);
                options[b.id] = name;
            });

            const { value: selection } = await Swal.fire({
                title: 'Lock / Unlock Selection',
                text: 'Select teacher or apply to all:',
                input: 'select',
                inputOptions: options,
                inputPlaceholder: 'Choose...',
                showCancelButton: true,
                confirmButtonColor: '#2563eb'
            });

            if (!selection) return;
            
            const targetIds = selection === 'all' ? ids : [selection];
            for (const id of targetIds) {
                await toggleBlueprintLock(id);
            }
        } else {
            for (const id of ids) {
                await toggleBlueprintLock(id);
            }
        }
        await loadData();
        Swal.fire("Success", "Lock status updated.", "success");
    };

    const handleToggleHidden = async (ids: string[]) => {
        for (const id of ids) {
            await toggleBlueprintHidden(id);
        }
        await loadData();
    };

    const handleBulkToggleHidden = async () => {
        if (isBulkTogglingHidden) return;
        const ids = filteredBlueprints.map(bp => bp.id);
        if (ids.length === 0) {
            Swal.fire('No Papers', 'Hide/Show செய்ய question papers இல்லை.', 'info');
            return;
        }
        const anyVisible = filteredBlueprints.some(bp => !bp.isHidden);
        const actionLabel = anyVisible ? 'Hide' : 'Show';
        const actionLabelTa = anyVisible ? 'ஹைட்' : 'ஷோ';
        const result = await Swal.fire({
            title: `${actionLabel} All Question Papers?`,
            text: `தேர்ந்தெடுக்கப்பட்ட exam-ல் உள்ள ${ids.length} question paper(s)-ஐ ${actionLabelTa} செய்யலாமா?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: anyVisible ? '#475569' : '#0284c7',
            confirmButtonText: `Yes, ${actionLabel} All`,
            cancelButtonText: 'Cancel'
        });
        if (!result.isConfirmed) return;

        // Make all hidden or all visible (one-click bulk action)
        const targetHidden = anyVisible; // if any visible -> hide all, else show all
        const targets = filteredBlueprints.filter(bp => !!bp.isHidden !== targetHidden);
        if (targets.length === 0) {
            Swal.fire('Already Updated', `All ${ids.length} question paper(s) are already ${targetHidden ? 'hidden' : 'shown'}.`, 'info');
            return;
        }

        setIsBulkTogglingHidden(true);
        Swal.fire({
            title: `${targetHidden ? 'Hiding' : 'Showing'} Question Papers...`,
            html: `
                <div class="mt-2 space-y-2.5 text-left">
                    <div class="flex items-center justify-between text-xs font-semibold text-slate-600">
                        <span id="bulk-toggle-status-text">0 / ${targets.length} processing...</span>
                        <span id="bulk-toggle-percent-text">0%</span>
                    </div>
                    <div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                        <div id="bulk-toggle-progress-bar" class="h-full ${targetHidden ? 'bg-slate-600' : 'bg-sky-600'} rounded-full transition-all duration-300 ease-out" style="width: 0%"></div>
                    </div>
                    <p id="bulk-toggle-item-text" class="text-[11px] text-slate-400 truncate">Starting background update...</p>
                </div>
            `,
            allowOutsideClick: false,
            allowEscapeKey: false,
            showConfirmButton: false,
            didOpen: () => {
                Swal.showLoading();
            }
        });

        try {
            const container = Swal.getHtmlContainer();
            if (container) {
                const statusEl = container.querySelector('#bulk-toggle-status-text');
                const percentEl = container.querySelector('#bulk-toggle-percent-text');
                const barEl = container.querySelector('#bulk-toggle-progress-bar') as HTMLElement | null;
                const itemEl = container.querySelector('#bulk-toggle-item-text');
                if (statusEl) statusEl.textContent = `${targets.length} / ${targets.length} updating...`;
                if (percentEl) percentEl.textContent = '50%';
                if (barEl) barEl.style.width = '50%';
                if (itemEl) itemEl.textContent = `Applying bulk ${targetHidden ? 'hide' : 'show'}...`;
            }
            await bulkSetBlueprintsHidden(targets.map(bp => bp.id), targetHidden);
            if (container) {
                const percentEl = container.querySelector('#bulk-toggle-percent-text');
                const barEl = container.querySelector('#bulk-toggle-progress-bar') as HTMLElement | null;
                const itemEl = container.querySelector('#bulk-toggle-item-text');
                if (percentEl) percentEl.textContent = '100%';
                if (barEl) barEl.style.width = '100%';
                if (itemEl) itemEl.textContent = 'Refreshing list...';
            }
            await loadData();
            Swal.fire('Updated', `${targets.length} question paper(s) ${targetHidden ? 'hidden' : 'shown'} successfully.`, 'success');
        } catch (error) {
            console.error('Bulk toggle hidden failed:', error);
            Swal.fire('Error', 'Failed to update question paper visibility. Please try again.', 'error');
        } finally {
            setIsBulkTogglingHidden(false);
        }
    };

    const handleUpdateSet = async (ids: string[], currentSet: string) => {
        const { value: selectedSet } = await Swal.fire({
            title: 'Update Question Set / தொகுப்பை மாற்றுக',
            text: 'Select the new set for the selected question paper(s):',
            input: 'select',
            inputOptions: {
                'SET A': 'SET A',
                'SET B': 'SET B',
                'SET C': 'SET C',
                'SET D': 'SET D',
                'GENERAL': 'GENERAL SET'
            },
            inputValue: currentSet || 'SET A',
            showCancelButton: true,
            confirmButtonColor: '#2563eb',
            cancelButtonColor: '#64748b',
            confirmButtonText: 'Update Set',
            inputValidator: (value) => {
                if (!value) {
                    return 'You must select a set!';
                }
            }
        });

        if (selectedSet) {
            try {
                Swal.fire({
                    title: 'Updating Set...',
                    allowOutsideClick: false,
                    didOpen: () => {
                        Swal.showLoading();
                    }
                });

                for (const id of ids) {
                    const bp = blueprints.find(b => b.id === id);
                    if (bp) {
                        const updatedBp = { ...bp, setId: selectedSet };
                        await saveBlueprint(updatedBp);
                    }
                }

                await loadData();
                Swal.fire("Success", "Question set updated successfully.", "success");
            } catch (error) {
                console.error("Error updating set:", error);
                Swal.fire("Error", "Failed to update set. Please try again.", "error");
            }
        }
    };

    const hasAnyConfirmation = (bp: Blueprint) =>
        !!(bp.isConfirmed || bp.isQuestionConfirmed || bp.isAnswerKeyConfirmed || Object.values(bp.confirmedReports || {}).some(Boolean));

    const handleResetConfirmation = async (ids: string[]) => {
        const group = blueprints.filter(b => ids.includes(b.id));
        let targetIds = ids;

        if (group.length > 1) {
            const options: Record<string, string> = { 'all': 'All Teachers / அனைத்து ஆசிரியர்களும்' };
            group.forEach(b => {
                const name = getUserName(b.ownerId || (b as any).userId, b.ownerName);
                options[b.id] = name;
            });

            const { value: selection } = await Swal.fire({
                title: 'Reset Confirmation Selection',
                text: 'Choose teacher to reset or select All:',
                input: 'select',
                inputOptions: options,
                inputPlaceholder: 'Choose...',
                showCancelButton: true,
                confirmButtonColor: '#f59e0b'
            });

            if (!selection) return;
            targetIds = selection === 'all' ? ids : [selection];
        } else {
            const result = await Swal.fire({
                title: "Reset Confirmation?",
                text: "This will reset blueprint and question paper confirmations so they can be edited and confirmed again without losing any data. Continue?",
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#f59e0b",
                cancelButtonColor: "#64748b",
                confirmButtonText: "Yes, reset it"
            });
            if (!result.isConfirmed) return;
        }

        setResettingBlueprintIds(prev => new Set([...prev, ...targetIds]));
        try {
            for (const id of targetIds) {
                await resetBlueprintConfirmation(id);
            }
            await loadData();
            await Swal.fire("Reset", "Confirmation has been reset successfully.", "success");
        } catch (error) {
            console.error("Error resetting confirmation:", error);
            await Swal.fire("Error", "Failed to reset confirmation. Please try again.", "error");
        } finally {
            setResettingBlueprintIds(prev => {
                const next = new Set(prev);
                targetIds.forEach(id => next.delete(id));
                return next;
            });
        }
    };

    const handleRemoveShare = async (bpId: string, userId: string) => {
        Swal.fire({
            title: "Remove Sharing?",
            text: "This user will lose access to this paper.",
            icon: "question",
            showCancelButton: true,
            confirmButtonColor: "#d33",
            cancelButtonColor: "#3085d6",
            confirmButtonText: "Yes, remove"
        }).then(async (result) => {
            if (result.isConfirmed) {
                await removeShare(bpId, userId);
                await loadData();
                setLoadingShared(true);
                try {
                    setSharedUsers(await getSharedWithUsers(bpId));
                    Swal.fire("Removed", "User access removed.", "success");
                } finally {
                    setLoadingShared(false);
                }
            }
        });
    };

    const handleAddShare = async (bpId: string, toUserId: string) => {
        const bp = blueprints.find(b => b.id === bpId);
        if (!bp) return;

        const fromUserId = bp.ownerId || '1';

        const success = await shareBlueprint(bpId, fromUserId, toUserId);
        if (success) {
            await loadData();
            setLoadingShared(true);
            try {
                setSharedUsers(await getSharedWithUsers(bpId));
            } finally {
                setLoadingShared(false);
            }
            setUserSearchTerm('');
            Swal.fire("Shared", "Paper shared successfully!", "success");
        } else {
            Swal.fire("Error", "Could not share. User might already have access.", "error");
        }
    };

    const getUserName = (userId?: string, fallbackName?: string) => {
        if (!userId) return fallbackName || 'Unknown';
        const user = users.find(u => u.id === userId);
        return user ? user.name : (fallbackName || 'Unknown');
    };

    const resolveBlueprintTeacherName = (bp: Blueprint) =>
        getUserName(bp.ownerId || (bp as any).userId, bp.ownerName);

    const filterOptions = React.useMemo(() => {
        if (managedExams.length > 0) {
            return Array.from(
                new Set(
                    managedExams
                        .filter(e => e.isActive)
                        .map(e => getExamSelectionKey(e.examTerm, e.academicYear || getCurrentAcademicYear()))
                )
            ).sort();
        }
        return Array.from(new Set(blueprints.map(bp => getExamSelectionKey(bp.examTerm, bp.academicYear || getCurrentAcademicYear())))).sort();
    }, [managedExams, blueprints]);

    const filteredBlueprints = blueprints.filter(bp => {
        if (!selectedFilter) return false;

        const searchTokens = searchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean);
        let matchesSearch = true;
        if (searchTokens.length > 0) {
            const ownerName = resolveBlueprintTeacherName(bp).toLowerCase();
            const paperName = (bp.questionPaperTypeName || '').toLowerCase();
            const subject = (bp.subject || '').toLowerCase();
            const classStr = `class ${bp.classLevel} ${bp.classLevel}`.toLowerCase();
            const setStr = `set ${bp.setId || ''} ${bp.setId || ''}`.toLowerCase();
            const searchableText = `${ownerName} ${paperName} ${subject} ${classStr} ${setStr} ${(bp.id || '').toLowerCase()}`;
            matchesSearch = searchTokens.every(token => searchableText.includes(token));
        }

        const currentBpFilter = getExamSelectionKey(bp.examTerm, bp.academicYear || getCurrentAcademicYear());
        const matchesFilter = selectedFilter === 'all' || currentBpFilter === selectedFilter;

        return matchesSearch && matchesFilter;
    });

    const groupedBlueprints = React.useMemo(() => {
        const groups: Record<string, Blueprint[]> = {};

        filteredBlueprints.forEach(bp => {
            // Group by core paper configuration
            const key = `${bp.classLevel}|${bp.subject}|${bp.questionPaperTypeId}|${bp.examTerm}|${bp.academicYear || getCurrentAcademicYear()}|${bp.setId || 'SET A'}`;
            if (!groups[key]) groups[key] = [];
            groups[key].push(bp);
        });

        return Object.values(groups).sort((a, b) => {
            const firstA = a[0];
            const firstB = b[0];

            // 1. Sort by Class Level
            const classA = firstA.classLevel === 'SSLC' ? 11 : parseInt(firstA.classLevel as string) || 0;
            const classB = firstB.classLevel === 'SSLC' ? 11 : parseInt(firstB.classLevel as string) || 0;
            if (classA !== classB) return classA - classB;

            // 2. Sort by Subject (AT before BT)
            const getSubjectType = (s: string) => s.includes('BT') ? 1 : 0;
            const typeA = getSubjectType(firstA.subject);
            const typeB = getSubjectType(firstB.subject);
            if (typeA !== typeB) return typeA - typeB;
            
            if (firstA.subject !== firstB.subject) return firstA.subject.localeCompare(firstB.subject);

            // 3. Sort by Set
            const setA = (firstA.setId || '').toUpperCase();
            const setB = (firstB.setId || '').toUpperCase();
            return setA.localeCompare(setB);
        });
    }, [filteredBlueprints]);

    const totalPages = Math.max(1, Math.ceil(groupedBlueprints.length / pageSize));

    useEffect(() => {
        if (!loading && currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [loading, currentPage, totalPages]);

    const paginatedGroupedBlueprints = React.useMemo(() => {
        const startIndex = (currentPage - 1) * pageSize;
        return groupedBlueprints.slice(startIndex, startIndex + pageSize);
    }, [groupedBlueprints, currentPage, pageSize]);

    const pendingConfirmCount = React.useMemo(
        () => filteredBlueprints.filter(bp => !(bp.isConfirmed && (bp.isQuestionConfirmed || bp.isAnswerKeyConfirmed))).length,
        [filteredBlueprints]
    );

    const confirmedGroupCount = React.useMemo(
        () => groupedBlueprints.filter(group => group.every(b => b.isConfirmed)).length,
        [groupedBlueprints]
    );

    const getClassBadgeClasses = (level: string | number) => {
        const normalized = String(level || '').trim().toUpperCase();
        if (normalized === '8') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
        if (normalized === '9') return 'bg-blue-50 text-blue-700 border-blue-200';
        if (normalized === '10') return 'bg-violet-50 text-violet-700 border-violet-200';
        if (normalized === 'SSLC') return 'bg-amber-50 text-amber-800 border-amber-200';
        return 'bg-slate-100 text-slate-700 border-slate-200';
    };

    const activeShareBp = blueprints.find(b => b.id === selectedShareBp);

    return (
        <div className="space-y-4 sm:space-y-6">
            <div className="flex flex-col gap-3.5 sm:gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
                {/* Title & Utility Controls Row */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">User Question Papers</h2>
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-100">
                                {groupedBlueprints.length} {groupedBlueprints.length === 1 ? 'Paper' : 'Papers'}
                            </span>
                            {groupedBlueprints.length > 0 && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-100">
                                    <CheckCircle size={11} />
                                    {confirmedGroupCount}/{groupedBlueprints.length} Confirmed
                                </span>
                            )}
                        </div>
                        <p className="text-xs sm:text-sm font-medium text-gray-500 mt-1">Manage and monitor question papers created by all users</p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={handleBulkToggleHidden}
                            disabled={isBulkTogglingHidden}
                            className={`h-10 px-3.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border shadow-xs active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${filteredBlueprints.some(bp => !bp.isHidden)
                                ? 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'}`}
                            title={filteredBlueprints.some(bp => !bp.isHidden) ? 'Hide all question papers' : 'Show all question papers'}
                        >
                            {isBulkTogglingHidden ? (
                                <Loader2 size={15} className="animate-spin" />
                            ) : filteredBlueprints.some(bp => !bp.isHidden) ? (
                                <EyeOff size={15} />
                            ) : (
                                <Eye size={15} />
                            )}
                            <span>
                                {isBulkTogglingHidden
                                    ? (filteredBlueprints.some(bp => !bp.isHidden) ? 'Hiding...' : 'Showing...')
                                    : (filteredBlueprints.some(bp => !bp.isHidden) ? 'Hide All' : 'Show All')}
                            </span>
                        </button>
                        <div className="flex items-center gap-1 bg-slate-100/80 border border-slate-200/80 rounded-xl p-1">
                            <button
                                type="button"
                                onClick={() => setViewMode('grid')}
                                className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${viewMode === 'grid' ? 'bg-white text-indigo-700 shadow-xs border border-indigo-100' : 'text-gray-500 hover:text-gray-700'}`}
                                title="Grid view"
                                aria-pressed={viewMode === 'grid'}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
                                <span>Grid</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('list')}
                                className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${viewMode === 'list' ? 'bg-white text-indigo-700 shadow-xs border border-indigo-100' : 'text-gray-500 hover:text-gray-700'}`}
                                title="List view"
                                aria-pressed={viewMode === 'list'}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
                                <span>List</span>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Filter, Webmaster Action & Search Row */}
                <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 pt-3 border-t border-slate-100">
                    <div className="w-full lg:w-64 shrink-0">
                        <select
                            value={selectedFilter}
                            onChange={(e) => setSelectedFilter(e.target.value)}
                            className="appearance-none w-full h-11 px-3.5 pr-9 border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-indigo-50 focus:border-indigo-300 bg-slate-50/70 text-xs sm:text-sm font-bold text-gray-700 transition-all cursor-pointer"
                        >
                            <option value="">Select Exam</option>
                            <option value="all">All Exams & Years</option>
                            {filterOptions.map(opt => {
                                const [term, year] = opt.split('|');
                                return (
                                    <option key={opt} value={opt}>
                                        {term} ({year})
                                    </option>
                                );
                            })}
                        </select>
                    </div>

                    {user.role === 'WEBMASTER' && (
                        <div className="flex items-center gap-2 w-full lg:w-auto shrink-0">
                            <select
                                value={selectedBulkAction}
                                onChange={(e) => setSelectedBulkAction(e.target.value)}
                                aria-label="Bulk Action"
                                className="flex-1 lg:flex-none lg:w-60 h-11 px-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-indigo-50 focus:border-indigo-300 bg-slate-50/70 text-xs sm:text-sm font-bold text-gray-700 transition-all cursor-pointer"
                            >
                                <optgroup label="Set / Class / Subject கோப்புகள்">
                                    <option value="qp">1. வினாத்தாள்</option>
                                    <option value="answerkey">2. ஆன்சர்கீ</option>
                                    <option value="reports">3. ரிப்போர்ட்</option>
                                </optgroup>
                                <optgroup label="தேர்வு கோப்பு மெர்ஜ் (2·4·6)">
                                    <option value="qp-all">4. வினாத்தாள் ஆல் (2·4·6)</option>
                                    <option value="answerkey-all">5. ஆன்சர்கீ ஆல் (2·4·6)</option>
                                    <option value="reports-all">6. ரிப்போர்ட் ஆல் (2·4·6)</option>
                                </optgroup>
                                <optgroup label="மற்றவை / Other">
                                    <option value="bulk-zip">Bulk Print (ZIP)</option>
                                    <option value="confirm-all">
                                        Confirm All {pendingConfirmCount > 0 ? `(${pendingConfirmCount})` : '(Done)'}
                                    </option>
                                </optgroup>
                            </select>

                            <button
                                type="button"
                                onClick={handleProceedBulkAction}
                                className="h-11 px-4 sm:px-5 bg-gradient-to-br from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl font-bold text-xs sm:text-sm shadow-xs hover:shadow-sm transition-all active:scale-95 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                                title="தேர்ந்தெடுத்த செயலை செயல்படுத்தவும்"
                            >
                                <span>Proceed</span>
                                <ChevronRight size={15} className="shrink-0" />
                            </button>
                        </div>
                    )}

                    {/* Search Input (inline after Proceed on Desktop, next row on Mobile) */}
                    <div className="relative min-w-0 w-full lg:flex-1">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16} />
                        <input
                            type="text"
                            placeholder="Search by subject, class, teacher, or set..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full h-11 pl-10 pr-9 border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-indigo-50 focus:border-indigo-300 bg-slate-50/70 text-xs sm:text-sm font-medium text-gray-800 placeholder:text-gray-400 transition-all"
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm('')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200/80 text-slate-600 hover:bg-slate-300 flex items-center justify-center transition-colors"
                                aria-label="Clear search"
                            >
                                <X size={13} />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Mobile & Tablet Native App Card/List View */}
            <div className={`${viewMode === 'list' ? 'flex flex-col' : 'grid grid-cols-1 sm:grid-cols-2'} lg:hidden gap-2.5`}>
                {loading ? (
                    <CardSkeleton count={4} />
                ) : paginatedGroupedBlueprints.length > 0 ? (
                    paginatedGroupedBlueprints.map((group) => {
                        const bp = group[0];
                        const ids = group.map(b => b.id);
                        const allConfirmed = group.every(b => b.isConfirmed);
                        const anyConfirmed = group.some(hasAnyConfirmation);
                        const anyLocked = group.some(b => b.isLocked);
                        const anyHidden = group.some(b => b.isHidden);
                        const setLabel = (() => { const sVal = bp.setId || 'A'; if (sVal.startsWith('SET')) return sVal; if (sVal === 'GENERAL') return 'GENERAL'; return `SET ${sVal}`; })();
                        const teacherNames = group.map(b => users.find(u => u.id === b.ownerId)).filter((u) => !!u && (u as any).role !== 'ADMIN').map(u => (u as any).name).filter((v,i,a)=>a.indexOf(v)===i).join(', ') || '—';
                        const compactActions = (
                            <div className="flex items-center gap-1.5 shrink-0">
                                {user.role === 'WEBMASTER' && <button onClick={() => handleBulkPrint(bp)} className="w-9 h-9 flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 active:scale-95 transition-transform" title="Bulk Print"><FileText size={15} /></button>}
                                <button onClick={() => onEditBlueprint(bp)} className={`w-9 h-9 flex items-center justify-center rounded-xl border active:scale-95 transition-transform ${allConfirmed ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-blue-200 bg-blue-50 text-blue-600'}`} title="Edit"><Edit2 size={15} /></button>
                                <button onClick={() => handleToggleLock(ids)} className={`w-9 h-9 flex items-center justify-center rounded-xl border active:scale-95 transition-transform ${anyLocked ? 'border-amber-200 bg-amber-50 text-amber-600' : 'border-slate-200 bg-white text-slate-500'}`} title="Lock/Unlock">{anyLocked ? <Lock size={15} /> : <Unlock size={15} />}</button>
                                <button onClick={() => handleToggleHidden(ids)} className={`w-9 h-9 flex items-center justify-center rounded-xl border active:scale-95 transition-transform ${anyHidden ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-slate-200 bg-white text-slate-500'}`} title="Show/Hide">{anyHidden ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                                {anyConfirmed && <button onClick={() => handleResetConfirmation(ids)} disabled={ids.some(id => resettingBlueprintIds.has(id))} className="w-9 h-9 flex items-center justify-center rounded-xl border border-orange-200 bg-orange-50 text-orange-500 disabled:opacity-50 active:scale-95 transition-transform" title="Reset Confirmation">{ids.some(id => resettingBlueprintIds.has(id)) ? <Loader2 size={15} className="animate-spin" /> : <RotateCcw size={15} />}</button>}
                                <button onClick={() => handleDelete(ids)} className="w-9 h-9 flex items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-500 active:scale-95 transition-transform" title="Delete"><Trash2 size={15} /></button>
                            </div>
                        );

                        if (viewMode === 'list') {
                            return (
                                <div key={bp.id} className="bg-white rounded-2xl border border-slate-200/80 p-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] flex flex-col gap-2.5">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <span className={`px-2 py-1 rounded-xl border text-[11px] font-black uppercase shrink-0 ${getClassBadgeClasses(bp.classLevel)}`}>
                                                {bp.classLevel === 'SSLC' ? 'SSLC' : `C${bp.classLevel}`}
                                            </span>
                                            <div className="min-w-0">
                                                <div className="text-xs font-black text-slate-900 uppercase truncate">{bp.subject}</div>
                                                <div className="text-[11px] font-medium text-slate-500 truncate">{bp.questionPaperTypeName || bp.examTerm}</div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')} className="px-2 py-1 rounded-lg bg-purple-50 text-purple-700 text-[9px] font-black uppercase border border-purple-200/80 shrink-0 active:scale-95 transition-transform" title="Change set">{setLabel}</button>
                                            <span className={`px-2 py-1 rounded-full text-[9px] font-black uppercase shrink-0 ${allConfirmed ? 'bg-emerald-100 text-emerald-700' : group.some(b => b.isBlueprintSaved || b.isConfirmed) ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'}`}>{allConfirmed ? 'Completed' : group.some(b => b.isBlueprintSaved || b.isConfirmed) ? 'Pending' : 'Not Started'}</span>
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                                        <div className="min-w-0 flex items-center gap-2 text-[11px] text-slate-500">
                                            <button onClick={() => setSelectedShareBp(bp.id)} className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold shrink-0 ${bp.sharedWith?.length ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'}`}>
                                                <Share2 size={10} /> {bp.sharedWith?.length || 0}
                                            </button>
                                            <span className="truncate font-medium">{teacherNames}</span>
                                        </div>
                                        {compactActions}
                                    </div>
                                </div>
                            );
                        }

                        return (
                            <div key={bp.id} className="bg-white rounded-2xl shadow-[0_2px_12px_rgba(15,23,42,0.04)] border border-slate-200/80 p-3.5 flex flex-col gap-2.5 transition-all">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2.5 min-w-0">
                                        <div className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 ${getClassBadgeClasses(bp.classLevel)}`}>
                                            <span className="text-xs font-black leading-none">{bp.classLevel === 'SSLC' ? 'SSLC' : bp.classLevel}</span>
                                            {bp.classLevel !== 'SSLC' && <span className="text-[7px] font-extrabold uppercase tracking-wider opacity-75 mt-0.5">CLS</span>}
                                        </div>
                                        <div className="min-w-0">
                                            <div className="font-black text-slate-900 text-xs uppercase truncate">{bp.subject}</div>
                                            <div className="text-[11px] font-medium text-slate-500 truncate mt-0.5">{bp.questionPaperTypeName || bp.examTerm}</div>
                                            <div className="text-[10px] font-semibold text-slate-400 mt-0.5 truncate">{teacherNames} • {new Date(bp.createdAt).toLocaleDateString('en-GB')}</div>
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-end gap-1 shrink-0">
                                        <button onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')} className="px-2 py-0.5 rounded-lg bg-purple-50 text-purple-700 text-[9px] font-black uppercase border border-purple-200/80 flex items-center gap-1 active:scale-95 transition-transform" title="Set">{setLabel}</button>
                                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${allConfirmed ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{allConfirmed ? 'Confirmed' : 'Draft'}</span>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                                    <button onClick={() => setSelectedShareBp(bp.id)} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[10px] font-bold active:scale-95 transition-transform ${bp.sharedWith?.length ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'}`}>
                                        <Share2 size={11} /> {bp.sharedWith?.length || 0}
                                    </button>
                                    {compactActions}
                                </div>
                            </div>
                        );
                    })
                ) : (
                    <div className="col-span-full bg-white rounded-2xl border-2 border-dashed border-gray-100 p-12 text-center text-gray-400">
                        <FileText size={48} className="mx-auto opacity-20 mb-3" />
                        <p className="font-bold uppercase tracking-widest text-xs">No question papers found</p>
                    </div>
                )}
            </div>

            {/* Mobile Pagination Controls */}
            {!loading && groupedBlueprints.length > 0 && (
                <div className="lg:hidden bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex flex-col items-center gap-4">
                    {/* Page Size & Info */}
                    <div className="flex flex-col sm:flex-row items-center gap-3 w-full justify-between">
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
                            Showing {groupedBlueprints.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to{' '}
                            {Math.min(currentPage * pageSize, groupedBlueprints.length)} of {groupedBlueprints.length} entries
                        </span>
                    </div>

                    {/* Page Navigation */}
                    {totalPages > 1 && (
                        <div className="flex items-center gap-1.5 w-full justify-center">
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
            )}


            {/* Desktop View - List/Table or Grid (Shown on large screens) */}
            {viewMode === 'list' ? (
            <div className="hidden lg:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="overflow-x-auto scrollbar-hide">
                    {loading ? (
                        <div className="p-6">
                            <TableRowSkeleton columns={6} rows={10} />
                        </div>
                    ) : (
                        <table className="w-full text-left border-collapse table-fixed min-w-[1100px]">
                            <thead>
                                <tr className="bg-gray-50/50 border-b border-gray-100">
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[21%]">Paper Details</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[9%] text-center">Question Set</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[15%]">Assigned Teachers</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[9%]">Sharing</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[16%] text-center">Status</th>
                                    <th className="px-3 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[30%] text-center">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {paginatedGroupedBlueprints.length > 0 ? (
                                    paginatedGroupedBlueprints.map((group) => {
                                        const bp = group[0];
                                        const ids = group.map(b => b.id);
                                        const allConfirmed = group.every(b => b.isConfirmed);
                                        const anyConfirmed = group.some(hasAnyConfirmation);
                                        const anyLocked = group.some(b => b.isLocked);
                                        const anyHidden = group.some(b => b.isHidden);

                                        return (
                                            <tr key={bp.id} className="hover:bg-blue-50/20 transition-colors group">
                                                <td className="px-6 py-5">
                                                    <div className="flex items-start gap-3">
                                                        <div className="p-2.5 bg-blue-50 rounded-xl text-blue-600 mt-0.5 group-hover:scale-110 transition-transform">
                                                            <FileText size={20} />
                                                        </div>
                                                        <div className="flex flex-col gap-1 overflow-hidden">
                                                            <div className="flex items-center gap-2">
                                                                <span className="font-black text-blue-700 text-sm uppercase tracking-tight">Class {bp.classLevel}</span>
                                                            </div>
                                                            <div className="font-black text-gray-900 text-xs uppercase truncate" title={bp.subject}>{bp.subject}</div>
                                                            <div className="flex flex-col gap-1 mt-0.5">
                                                                <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest truncate">{bp.questionPaperTypeName}</div>
                                                                <div className="text-[9px] font-bold text-gray-500 bg-gray-50 px-2 py-0.5 rounded border border-gray-100 w-fit">
                                                                    {bp.examTerm} | {bp.academicYear}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-5 text-center">
                                                    <button 
                                                        onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')}
                                                        className="px-3 py-1.5 rounded bg-purple-50 hover:bg-purple-100 text-purple-600 text-[10px] font-black uppercase border border-purple-100 inline-flex items-center justify-center gap-1.5 transition-all group/set cursor-pointer hover:shadow-sm"
                                                        title="Click to update Set / தொகுப்பை மாற்றுக"
                                                    >
                                                        {(() => {
                                                            const s = bp.setId || 'A';
                                                            if (s.startsWith('SET')) return s;
                                                            if (s === 'GENERAL') return 'GENERAL SET';
                                                            return `SET ${s}`;
                                                        })()}
                                                        <Edit2 size={11} className="opacity-40 group-hover/set:opacity-100 transition-opacity" />
                                                    </button>
                                                </td>
                                                <td className="px-6 py-5">
                                                    <div className="flex flex-col gap-2 max-h-32 overflow-y-auto pr-2 custom-scrollbar">
                                                        {(() => {
                                                            const teacherBlueprints = group.filter(b => {
                                                                const u = users.find(user => user.id === b.ownerId);
                                                                // Only show non-admin users as teachers
                                                                return u && u.role !== 'ADMIN';
                                                            });
                                                            
                                                            if (teacherBlueprints.length === 0) {
                                                                return <span className="text-[10px] text-gray-400 italic font-medium">No Teacher Assigned</span>;
                                                            }

                                                            return teacherBlueprints.map(b => {
                                                                const user = users.find(u => u.id === b.ownerId);
                                                                return (
                                                                    <div key={b.id} className="flex items-center gap-2">
                                                                        <div className="w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 group-hover:bg-blue-100 group-hover:text-blue-600 transition-colors shrink-0">
                                                                            <UserIcon size={12} />
                                                                        </div>
                                                                        <div className="overflow-hidden">
                                                                            <div className="text-xs font-bold text-gray-800 truncate">{user?.name || b.ownerName || <span className="italic text-gray-400">Unknown</span>}</div>
                                                                            <div className="text-[8px] text-gray-400 flex items-center gap-1">
                                                                                <Calendar size={8} /> {new Date(b.createdAt).toLocaleDateString()}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            });
                                                        })()}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-5">
                                                    <button
                                                        onClick={() => setSelectedShareBp(bp.id)}
                                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all ${bp.sharedWith?.length ? 'bg-blue-100 text-blue-800 hover:shadow-md hover:shadow-blue-100' : 'bg-gray-50 text-gray-400 hover:bg-gray-100'}`}
                                                    >
                                                        <Share2 size={12} />
                                                        {bp.sharedWith?.length ? `${bp.sharedWith.length} Users` : 'Not Shared'}
                                                    </button>
                                                </td>
                                                <td className="px-6 py-5">
                                                    <div className="flex flex-col items-center gap-1.5">
                                                        {group.map(b => {
                                                            const user = users.find(u => u.id === b.ownerId);
                                                            // Never show admin users in the status column
                                                            if (!user || user.role === 'ADMIN') return null;
                                                            const displayName = user.name;
                                                            return (
                                                                <div key={b.id} className="w-full flex flex-col gap-1 mb-2 last:mb-0 border-b border-gray-50 pb-2 last:border-0">
                                                                    {b.isConfirmed ? (
                                                                        <span className="inline-flex items-center px-2 py-1 rounded-lg text-[9px] font-black bg-green-100 text-green-700 gap-1 uppercase w-full justify-center tracking-tighter">
                                                                            <CheckCircle size={10} /> {displayName}: Completed
                                                                        </span>
                                                                    ) : b.isBlueprintSaved ? (
                                                                        <span className="inline-flex items-center px-2 py-1 rounded-lg text-[9px] font-black bg-amber-100 text-amber-700 gap-1 uppercase w-full justify-center tracking-tighter">
                                                                            <Clock size={10} /> {displayName}: Pending
                                                                        </span>
                                                                    ) : (
                                                                        <span className="inline-flex items-center px-2 py-1 rounded-lg text-[9px] font-black bg-gray-100 text-gray-500 gap-1 uppercase w-full justify-center tracking-tighter">
                                                                            <Clock size={10} /> {displayName}: Not Started
                                                                        </span>
                                                                    )}
                                                                    <div className="flex gap-1 w-full">
                                                                        {b.isLocked ? (
                                                                            <span className="flex-1 inline-flex items-center py-0.5 rounded-md text-[8px] font-black bg-gray-800 text-white gap-1 uppercase justify-center"><Lock size={8} /> Locked</span>
                                                                        ) : (
                                                                            <span className="flex-1 inline-flex items-center py-0.5 rounded-md text-[8px] font-black bg-blue-50 text-blue-600 gap-1 uppercase justify-center"><Unlock size={8} /> Unlocked</span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-5">
                                                    <div className="flex items-center justify-center gap-1.5 min-w-[252px]">
                                                        {user.role === 'WEBMASTER' && <button onClick={() => handleBulkPrint(bp)} className="w-9 h-9 flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 hover:border-rose-300 shadow-sm transition-all shrink-0" title="Bulk Print / Save Consolidated PDF"><FileText size={16} /></button>}
                                                        <button onClick={() => onEditBlueprint(bp)} className="w-9 h-9 flex items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 hover:border-blue-300 shadow-sm transition-all shrink-0" title="View/Edit"><Edit2 size={16} /></button>
                                                        <button onClick={() => handleToggleLock(ids)} className={`w-9 h-9 flex items-center justify-center rounded-lg border shadow-sm transition-all shrink-0 ${anyLocked ? 'border-amber-200 bg-amber-50 text-amber-600 hover:bg-amber-100 hover:border-amber-300' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 hover:border-slate-300'}`} title="Lock/Unlock">{anyLocked ? <Lock size={16} /> : <Unlock size={16} />}</button>
                                                        <button onClick={() => handleToggleHidden(ids)} className={`w-9 h-9 flex items-center justify-center rounded-lg border shadow-sm transition-all shrink-0 ${anyHidden ? 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600 hover:border-slate-300' : 'border-sky-200 bg-sky-50 text-sky-600 hover:bg-sky-100 hover:border-sky-300'}`} title="Show/Hide">{anyHidden ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                                                        <button onClick={() => handleResetConfirmation(ids)} disabled={!anyConfirmed || ids.some(id => resettingBlueprintIds.has(id))} className={`w-9 h-9 flex items-center justify-center rounded-lg border shadow-sm transition-all shrink-0 ${anyConfirmed ? 'border-orange-200 bg-orange-50 text-orange-600 hover:bg-orange-100 hover:border-orange-300' : 'border-slate-200 bg-slate-50 text-slate-300 opacity-60 pointer-events-none'} disabled:opacity-50`} title="Reset Confirmation">{ids.some(id => resettingBlueprintIds.has(id)) ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />}</button>
                                                        <button onClick={() => handleDelete(ids)} className="w-9 h-9 flex items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-500 hover:bg-red-100 hover:border-red-300 hover:text-red-700 shadow-sm transition-all shrink-0" title="Delete"><Trash2 size={16} /></button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan={6} className="px-6 py-20 text-center text-gray-400">
                                            <FileText size={48} className="mx-auto opacity-10 mb-2" />
                                            <p className="font-black uppercase tracking-widest text-xs italic">No matching papers</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    )}
                </div>

                {/* Desktop Pagination Controls */}
                {!loading && groupedBlueprints.length > 0 && (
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
                                Showing {groupedBlueprints.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to{' '}
                                {Math.min(currentPage * pageSize, groupedBlueprints.length)} of {groupedBlueprints.length} entries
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
                )}
            </div>
            ) : (
            <div className="hidden lg:block">
                {loading ? (
                    <div className="p-6 bg-white rounded-2xl border border-gray-100"><CardSkeleton count={4} /></div>
                ) : paginatedGroupedBlueprints.length > 0 ? (
                    <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                        {paginatedGroupedBlueprints.map((group) => {
                            const bp = group[0];
                            const ids = group.map(b => b.id);
                            const allConfirmed = group.every(b => b.isConfirmed);
                            const anyConfirmed = group.some(hasAnyConfirmation);
                            const anyLocked = group.some(b => b.isLocked);
                            const anyHidden = group.some(b => b.isHidden);
                            return (
                                <div key={bp.id} className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex flex-col gap-4 hover:shadow-md transition-all">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-start gap-3 min-w-0">
                                            <div className="p-2 bg-blue-50 rounded-lg text-blue-600 shrink-0"><FileText size={20} /></div>
                                            <div className="min-w-0">
                                                <div className="font-black text-blue-700 text-sm uppercase tracking-tight">Class {bp.classLevel}</div>
                                                <div className="font-black text-gray-900 text-xs mt-1 uppercase line-clamp-2">{bp.subject}</div>
                                                <div className="text-[11px] text-gray-500 font-semibold mt-1 line-clamp-2">{bp.questionPaperTypeName || bp.examTerm}</div>
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <button onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')} className="px-1.5 py-0.5 rounded bg-purple-50 hover:bg-purple-100 text-purple-600 text-[9px] font-black uppercase border border-purple-100 flex items-center gap-1 transition-all cursor-pointer" title="Click to update Set / தொகுப்பை மாற்றுக">
                                                <span>{bp.setId || 'SET A'}</span><Edit2 size={8} />
                                            </button>
                                            <span className="text-[10px] font-mono text-gray-400">#{bp.id.substring(0, 6)}</span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-y-3 py-3 border-y border-gray-50">
                                        <div className="flex items-center gap-2 text-gray-600">
                                            <UserIcon size={14} className="text-gray-400" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Assigned Teacher</span>
                                                <span className="text-xs font-bold truncate">
                                                    {(() => {
                                                        const teacherItems = group.filter(b => {
                                                            const oid = b.ownerId || (b as any).userId;
                                                            const u = oid ? users.find(usr => usr.id === oid) : undefined;
                                                            return u ? u.role !== 'ADMIN' : Boolean(b.ownerName);
                                                        });
                                                        const sourceGroup = teacherItems.length > 0 ? teacherItems : group;
                                                        const names = Array.from(new Set(sourceGroup.map(b => resolveBlueprintTeacherName(b)).filter(n => n && n !== 'Unknown')));
                                                        return names.length > 0 ? names.join(', ') : (teacherItems.length === 0 ? 'No Teacher Assigned' : 'Unknown');
                                                    })()}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 text-gray-600">
                                            <Calendar size={14} className="text-gray-400" />
                                            <div className="flex flex-col">
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Created</span>
                                                <span className="text-xs font-bold">{new Date(bp.createdAt).toLocaleDateString('en-GB')}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 text-gray-600">
                                            <Clock size={14} className="text-gray-400" />
                                            <div className="flex flex-col">
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Last Updated</span>
                                                <span className="text-xs font-bold">{(() => {
                                                    const latestTimestamp = group
                                                        .map(b => b.updatedAt || (b as any).lastModified || b.createdAt)
                                                        .filter(Boolean)
                                                        .map(val => new Date(val as string).getTime())
                                                        .filter(ts => Number.isFinite(ts))
                                                        .sort((a, b) => b - a)[0];
                                                    return latestTimestamp
                                                        ? new Date(latestTimestamp).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
                                                        : 'N/A';
                                                })()}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-start gap-2">
                                            <div className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${allConfirmed ? 'bg-green-100 text-green-700' : anyConfirmed ? 'bg-orange-100 text-orange-700' : group.some(b => b.isBlueprintSaved) ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>{allConfirmed ? 'Completed' : anyConfirmed ? 'Partial' : group.some(b => b.isBlueprintSaved) ? 'Pending' : 'Not Started'}</div>
                                            <div className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${anyLocked ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>{anyLocked ? 'Locked' : 'Open'}</div>
                                            {anyHidden && <div className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-gray-200 text-gray-700">Hidden</div>}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-2">
                                        <button onClick={() => setSelectedShareBp(bp.id)} className="flex items-center gap-1.5 px-3 py-2 bg-blue-50 text-blue-600 rounded-xl text-xs font-bold hover:bg-blue-100 transition-all" title="Share">
                                            <Share2 size={16} /><span>Share</span>
                                        </button>
                                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                            <button onClick={() => onEditBlueprint(bp)} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${allConfirmed ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'}`} title="Edit"><Edit2 size={16} strokeWidth={2.25} /></button>
                                            <button onClick={() => handleToggleLock(ids)} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${anyLocked ? 'border-red-200 bg-red-50 text-red-600 hover:bg-red-100' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700'}`} title={anyLocked ? "Unlock" : "Lock"}>{anyLocked ? <Lock size={16} strokeWidth={2.25} /> : <Unlock size={16} strokeWidth={2.25} />}</button>
                                            <button onClick={() => handleToggleHidden(ids)} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${anyHidden ? 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100' : 'border-slate-200 bg-white text-slate-500 hover:border-sky-200 hover:bg-sky-50 hover:text-sky-700'}`} title={anyHidden ? "Show" : "Hide"}>{anyHidden ? <EyeOff size={16} strokeWidth={2.25} /> : <Eye size={16} strokeWidth={2.25} />}</button>
                                            {(user.role === 'ADMIN' || user.role === 'WEBMASTER') && anyConfirmed && (
                                                <button onClick={() => handleResetConfirmation(ids)} disabled={ids.some(id => resettingBlueprintIds.has(id))} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${ids.some(id => resettingBlueprintIds.has(id)) ? 'cursor-not-allowed border-orange-100 bg-orange-50 text-orange-300' : 'border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100'}`} title="Reset Confirmation">{ids.some(id => resettingBlueprintIds.has(id)) ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} strokeWidth={2.25} />}</button>
                                            )}
                                            <button onClick={() => handleDelete(ids)} className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-all active:scale-95 hover:bg-rose-100" title="Delete"><Trash2 size={16} strokeWidth={2.25} /></button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border-2 border-dashed border-gray-100 p-12 text-center text-gray-400">
                        <FileText size={48} className="mx-auto opacity-20 mb-3" />
                        <p className="font-bold uppercase tracking-widest text-xs">No question papers found</p>
                    </div>
                )}

                {/* Desktop Grid Pagination */}
                {!loading && groupedBlueprints.length > 0 && (
                    <div className="mt-4 bg-white px-6 py-4 rounded-2xl border border-gray-100 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">Rows per page:</span>
                            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }} className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-xs font-black text-gray-700 focus:outline-none shadow-sm cursor-pointer">
                                {[6, 12, 18, 24, 30].map(size => (<option key={size} value={size}>{size}</option>))}
                            </select>
                        </div>
                        <span className="text-xs font-bold text-gray-500">Showing {groupedBlueprints.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, groupedBlueprints.length)} of {groupedBlueprints.length} entries</span>
                        {totalPages > 1 && (
                            <div className="flex items-center gap-1.5 w-full sm:w-auto justify-center sm:justify-end">
                                <button onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))} disabled={currentPage === 1} className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 transition-all shadow-sm active:scale-95 shrink-0"><ChevronLeft size={16} strokeWidth={2.5} /></button>
                                {Array.from({ length: totalPages }).map((_, idx) => {
                                    const pageNum = idx + 1;
                                    const isFirst = pageNum === 1; const isLast = pageNum === totalPages; const isWithinRange = Math.abs(pageNum - currentPage) <= 1;
                                    if (isFirst || isLast || isWithinRange) {
                                        return <button key={pageNum} onClick={() => setCurrentPage(pageNum)} className={`w-9 h-9 rounded-xl font-black text-xs transition-all shadow-sm active:scale-95 shrink-0 ${currentPage === pageNum ? 'bg-blue-600 text-white border border-blue-600 shadow-blue-100' : 'bg-white text-gray-600 hover:bg-blue-50/20 border border-gray-100'}`}>{pageNum}</button>;
                                    } else if ((pageNum === 2 && currentPage > 3) || (pageNum === totalPages - 1 && currentPage < totalPages - 2)) {
                                        return <span key={pageNum} className="text-gray-400 text-xs px-1 select-none">...</span>;
                                    }
                                    return null;
                                })}
                                <button onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))} disabled={currentPage === totalPages} className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 transition-all shadow-sm active:scale-95 shrink-0"><ChevronRight size={16} strokeWidth={2.5} /></button>
                            </div>
                        )}
                    </div>
                )}
            </div>
            )}


            {/* Sharing Details Modal (Native Bottom Sheet on Mobile) */}
            {selectedShareBp && activeShareBp && (
                <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[88vh] sm:max-h-[90vh]">
                        <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-gray-50/50">
                            <span className="w-10 h-1 rounded-full bg-slate-300" />
                        </div>
                        <div className="px-5 py-4 sm:p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 flex-shrink-0">
                            <div>
                                <h3 className="text-lg font-bold text-gray-900">Sharing Management</h3>
                                <p className="text-xs text-gray-500">Managing for: {activeShareBp.questionPaperTypeName}</p>
                            </div>
                            <button
                                onClick={() => setSelectedShareBp(null)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* Current Shared Users */}
                            <div>
                                <h4 className="text-sm font-bold text-gray-700 mb-4 flex items-center gap-2">
                                    <Share2 size={16} /> Currently Shared With / தற்போது பகிரப்பட்டது
                                </h4>
                                <div className="space-y-3">
                                    {loadingShared ? (
                                        <div className="text-center py-10 bg-gray-50 rounded-xl border border-gray-100 flex flex-col items-center justify-center">
                                            <Loader2 size={24} className="text-blue-600 animate-spin mb-2" />
                                            <p className="text-xs text-gray-500">Loading shared users...</p>
                                        </div>
                                    ) : sharedUsers.length > 0 ? (
                                        sharedUsers.map(user => (
                                            <div key={user.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-100 group hover:border-blue-200 hover:bg-blue-50/30 transition-all">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-bold text-sm">
                                                        {user.name?.charAt(0) || '?'}
                                                    </div>
                                                    <div className="overflow-hidden">
                                                        <div className="text-xs font-bold text-gray-900 truncate">{user.name || user.username}</div>
                                                        <div className="text-[10px] text-gray-500 truncate">@{user.username}</div>
                                                    </div>
                                                </div>
                                                <button
                                                    onClick={() => handleRemoveShare(selectedShareBp, user.id)}
                                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                    title="Remove Access"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="text-center py-10 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                                            <Share2 size={32} className="mx-auto text-gray-200 mb-2" />
                                            <p className="text-xs text-gray-500 italic">Not shared with anyone</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                            {/* Share with New Users */}
                            <div>
                                <h4 className="text-sm font-bold text-gray-700 mb-4 flex items-center gap-2">
                                    <UserPlus size={16} /> Share With New Users / புதிய பயனருடன் பகிர
                                </h4>
                                <div className="relative mb-4">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search users..."
                                        value={userSearchTerm}
                                        onChange={(e) => setUserSearchTerm(e.target.value)}
                                        className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                                    />
                                </div>
                                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                    {users
                                        .filter(u =>
                                            u.id !== activeShareBp.ownerId &&
                                            !activeShareBp.sharedWith?.includes(u.id) &&
                                            (u.name.toLowerCase().includes(userSearchTerm.toLowerCase()) ||
                                                u.username.toLowerCase().includes(userSearchTerm.toLowerCase()))
                                        )
                                        .map(user => (
                                            <button
                                                key={user.id}
                                                onClick={() => handleAddShare(selectedShareBp, user.id)}
                                                className="w-full flex items-center justify-between p-3 border border-gray-100 rounded-xl hover:border-blue-500 hover:bg-blue-50/20 transition-all text-left group"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 font-bold text-sm group-hover:bg-blue-100 group-hover:text-blue-700">
                                                        {user.name.charAt(0)}
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-bold text-gray-800">{user.name}</div>
                                                        <div className="text-[10px] text-gray-500">{user.username}</div>
                                                    </div>
                                                </div>
                                                <Plus size={16} className="text-gray-400 group-hover:text-blue-600" />
                                            </button>
                                        ))
                                    }
                                    {userSearchTerm && users.filter(u =>
                                        u.id !== activeShareBp.ownerId &&
                                        !activeShareBp.sharedWith?.includes(u.id) &&
                                        (u.name.toLowerCase().includes(userSearchTerm.toLowerCase()) ||
                                            u.username.toLowerCase().includes(userSearchTerm.toLowerCase()))
                                    ).length === 0 && (
                                            <p className="text-xs text-center text-gray-400 py-4 italic">No matching users found</p>
                                        )}
                                </div>
                            </div>
                        </div>

                        <div className="p-4 pb-[max(16px,env(safe-area-inset-bottom))] bg-gray-50 border-t border-gray-100 text-right flex-shrink-0">
                            <button
                                onClick={() => setSelectedShareBp(null)}
                                className="px-6 py-2 bg-white border border-gray-200 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-100 transition-colors shadow-sm"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminQuestionPaperManager;
