import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import Swal from 'sweetalert2';
import {
    Bot,
    CheckCircle2,
    AlertCircle,
    RefreshCw,
    Search,
    FileText,
    KeyRound,
    BarChart3,
    ExternalLink,
    Download,
    Loader2,
    Layers,
    Filter,
    XCircle,
    Terminal,
    Zap,
} from 'lucide-react';
import { Blueprint, ManagedExam, QuestionPaperType, User } from '../types';
import {
    getBlueprints,
    getUsers,
    getManagedExams,
    getQuestionPaperTypes,
    getCurriculum,
    getCurrentAcademicYear,
    isBlueprintExamActive,
} from '../services/db';
import { getDefaultExamSelection, getExamSelectionKey } from '../utils/examSelection';
import {
    formatStandardExamPaths,
    formatStandardClassFolder,
    formatStandardSetFolder,
    buildStandardPaperBaseName,
    buildTeacherDetailsText,
} from '../utils/folderFormat';
import { buildDesignCraftTextExportPayload } from '../utils/designcraftExport';
import {
    generateAnswerKeyPDF,
    generateReport1PDF,
    generateReport2PDF,
    generateReport3PDF,
} from '../services/pdfExportService';

interface FolderItemStatus {
    folderPath: string;
    relDir: string;
    txtExists: boolean;
    dcExists: boolean;
    qpPdfExists: boolean;
    qpPdfName: string | null;
    qpPdfRelPath: string | null;
    answerKeyPdfExists: boolean;
    answerKeyPdfName: string | null;
    answerKeyPdfRelPath: string | null;
    report1Exists: boolean;
    report1Name: string | null;
    report1RelPath: string | null;
    report2Exists: boolean;
    report2Name: string | null;
    report2RelPath: string | null;
    report3Exists: boolean;
    report3Name: string | null;
    report3RelPath: string | null;
    reportsAllExist: boolean;
}

const getApiBaseUrl = () => {
    const isLocal = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
    return isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
};

const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const res = String(reader.result || '');
            resolve(res.includes(',') ? res.split(',')[1] : res);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });

const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

const hasQuestionPaperCreated = (bp: Blueprint): boolean =>
    Boolean(
        bp.isQuestionsSaved ||
        bp.items?.some(
            item =>
                (item.questionText && item.questionText.replace(/<[^>]*>/g, '').trim() !== '') ||
                (item.questionTextB && item.questionTextB.replace(/<[^>]*>/g, '').trim() !== '')
        )
    );

const hasAnswerKeyCreated = (bp: Blueprint): boolean =>
    Boolean(
        bp.isQuestionsSaved ||
        bp.items?.some(
            item =>
                (item.answerText && item.answerText.replace(/<[^>]*>/g, '').trim() !== '') ||
                (item.answerTextB && item.answerTextB.replace(/<[^>]*>/g, '').trim() !== '') ||
                item.discourseId ||
                item.discourseIdB ||
                (item.structuredAnswers && item.structuredAnswers.length > 0) ||
                (item.structuredAnswersB && item.structuredAnswersB.length > 0)
        )
    );

const AdminAutomationManager: React.FC = () => {
    const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
    const [users, setUsers] = useState<User[]>([]);
    const [managedExams, setManagedExams] = useState<ManagedExam[]>([]);
    const [paperTypes, setPaperTypes] = useState<QuestionPaperType[]>([]);
    const [loading, setLoading] = useState(true);
    const [checkingFolders, setCheckingFolders] = useState(false);
    const [cliStatus, setCliStatus] = useState<{ available: boolean; reason?: string } | null>(null);
    const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(
        () => localStorage.getItem('adminAutomationAutoSync') === 'true'
    );
    const autoSyncRunningRef = useRef(false);

    const [selectedExamKey, setSelectedExamKey] = useState<string>(
        () => localStorage.getItem('adminAutomationSelectedExam') || ''
    );
    const [classFilter, setClassFilter] = useState<string>('all');
    const [subjectFilter, setSubjectFilter] = useState<string>('all');
    const [setFilter, setSetFilter] = useState<string>('all');
    const [qpStatusFilter, setQpStatusFilter] = useState<'all' | 'confirmed' | 'pending' | 'not_created'>('all');
    const [searchTerm, setSearchTerm] = useState<string>('');

    const [folderStatuses, setFolderStatuses] = useState<Record<string, FolderItemStatus>>({});
    const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
    const [bulkProgress, setBulkProgress] = useState<{ label: string; current: number; total: number } | null>(null);

    const checkCliStatus = useCallback(async () => {
        try {
            const apiUrl = getApiBaseUrl();
            const token = localStorage.getItem('blueprint_token');
            const res = await fetch(`${apiUrl}/designcraft-qp/cli-status`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            if (res.ok) {
                const data = await res.json();
                setCliStatus({ available: Boolean(data?.available), reason: data?.reason });
            } else {
                setCliStatus({ available: false, reason: `HTTP ${res.status}` });
            }
        } catch {
            setCliStatus({ available: false, reason: 'Local server offline' });
        }
    }, []);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [rawBlueprints, allUsers, examsData, typesData] = await Promise.all([
                getBlueprints('all'),
                getUsers(),
                getManagedExams().catch(() => []),
                getQuestionPaperTypes().catch(() => []),
                checkCliStatus(),
            ]);
            setManagedExams(examsData || []);
            setUsers(allUsers || []);
            setPaperTypes(typesData || []);

            const activeBps = (rawBlueprints || []).filter(bp =>
                isBlueprintExamActive(bp, examsData, { includeHidden: true })
            );
            setBlueprints(activeBps);

            if (!selectedExamKey || selectedExamKey === 'all') {
                if (examsData && examsData.length > 0) {
                    const activeExam = examsData.find(e => e.isActive) || examsData[0];
                    setSelectedExamKey(getExamSelectionKey(activeExam.examTerm, activeExam.academicYear || getCurrentAcademicYear()));
                } else if (activeBps.length > 0) {
                    const sorted = [...activeBps].sort(
                        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                    );
                    const latest = sorted[0];
                    setSelectedExamKey(getExamSelectionKey(latest.examTerm, latest.academicYear || getCurrentAcademicYear()));
                } else {
                    const def = getDefaultExamSelection();
                    setSelectedExamKey(getExamSelectionKey(def.examTerm, def.academicYear));
                }
            }
        } catch (err) {
            console.error('Failed to load automation data:', err);
            Swal.fire('Error', 'Failed to load exams and blueprints.', 'error');
        } finally {
            setLoading(false);
        }
    }, [selectedExamKey, checkCliStatus]);

    useEffect(() => {
        loadData();
    }, []);

    useEffect(() => {
        if (selectedExamKey) {
            localStorage.setItem('adminAutomationSelectedExam', selectedExamKey);
        }
    }, [selectedExamKey]);

    useEffect(() => {
        localStorage.setItem('adminAutomationAutoSync', String(autoSyncEnabled));
    }, [autoSyncEnabled]);

    const examOptions = useMemo(() => {
        const map = new Map<string, { key: string; label: string; term: string; year: string }>();
        (managedExams || []).forEach(ex => {
            const year = ex.academicYear || getCurrentAcademicYear();
            const key = getExamSelectionKey(ex.examTerm, year);
            if (!map.has(key)) {
                map.set(key, {
                    key,
                    label: ex.name || `${ex.examTerm} (${year})`,
                    term: String(ex.examTerm),
                    year,
                });
            }
        });
        blueprints.forEach(bp => {
            const year = bp.academicYear || getCurrentAcademicYear();
            const key = getExamSelectionKey(bp.examTerm, year);
            if (!map.has(key)) {
                map.set(key, {
                    key,
                    label: `${bp.examTerm} (${year})`,
                    term: String(bp.examTerm),
                    year,
                });
            }
        });
        return Array.from(map.values());
    }, [managedExams, blueprints]);

    const selectedExamMeta = useMemo(
        () => examOptions.find(e => e.key === selectedExamKey) || examOptions[0] || null,
        [examOptions, selectedExamKey]
    );

    const examBlueprints = useMemo(() => {
        if (!selectedExamKey) return blueprints;
        return blueprints.filter(bp => {
            const key = getExamSelectionKey(bp.examTerm, bp.academicYear || getCurrentAcademicYear());
            return key === selectedExamKey;
        });
    }, [blueprints, selectedExamKey]);

    const classOptions = useMemo(() => {
        const set = new Set<string>();
        examBlueprints.forEach(bp => set.add(formatStandardClassFolder(bp.classLevel)));
        return Array.from(set).sort((a, b) => {
            const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
            const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
            return na - nb;
        });
    }, [examBlueprints]);

    const subjectOptions = useMemo(() => {
        const set = new Set<string>();
        examBlueprints.forEach(bp => {
            const sub = String(bp.subject || '').trim();
            if (sub) set.add(sub);
        });
        return Array.from(set).sort();
    }, [examBlueprints]);

    const setOptions = useMemo(() => {
        const set = new Set<string>();
        examBlueprints.forEach(bp => set.add(formatStandardSetFolder(bp)));
        return Array.from(set).sort();
    }, [examBlueprints]);

    const filteredBlueprints = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return examBlueprints
            .filter(bp => {
                if (classFilter !== 'all' && formatStandardClassFolder(bp.classLevel) !== classFilter) return false;
                if (subjectFilter !== 'all' && String(bp.subject || '').trim() !== subjectFilter) return false;
                if (setFilter !== 'all' && formatStandardSetFolder(bp) !== setFilter) return false;
                const created = hasQuestionPaperCreated(bp);
                const confirmed = Boolean(bp.isQuestionConfirmed || bp.isAnswerKeyConfirmed);
                if (qpStatusFilter === 'confirmed' && !confirmed) return false;
                if (qpStatusFilter === 'pending' && (!created || confirmed)) return false;
                if (qpStatusFilter === 'not_created' && created) return false;
                if (q) {
                    const teacher = users.find(u => u.id === bp.ownerId);
                    const haystack = [
                        teacher?.name,
                        teacher?.pen,
                        bp.ownerName,
                        bp.classLevel,
                        bp.subject,
                        bp.setId,
                        bp.questionPaperTypeName,
                        formatStandardSetFolder(bp),
                        formatStandardClassFolder(bp.classLevel),
                    ]
                        .filter(Boolean)
                        .join(' ')
                        .toLowerCase();
                    if (!haystack.includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => {
                const setCmp = formatStandardSetFolder(a).localeCompare(formatStandardSetFolder(b));
                if (setCmp !== 0) return setCmp;
                const clsA = parseInt(String(a.classLevel).replace(/\D/g, ''), 10) || 0;
                const clsB = parseInt(String(b.classLevel).replace(/\D/g, ''), 10) || 0;
                if (clsA !== clsB) return clsA - clsB;
                return String(a.subject || '').localeCompare(String(b.subject || ''));
            });
    }, [examBlueprints, classFilter, subjectFilter, setFilter, qpStatusFilter, searchTerm, users]);

    const refreshFolderStatuses = useCallback(async (
        targetList?: Blueprint[],
        options?: { silent?: boolean; merge?: boolean }
    ): Promise<Record<string, FolderItemStatus>> => {
        const list = targetList || examBlueprints;
        if (list.length === 0) {
            if (!options?.merge) setFolderStatuses({});
            return {};
        }
        if (!options?.silent) setCheckingFolders(true);
        try {
            const apiUrl = getApiBaseUrl();
            const token = localStorage.getItem('blueprint_token');
            const examName = selectedExamMeta?.label || `${list[0].examTerm} (${list[0].academicYear || getCurrentAcademicYear()})`;
            const items = list.map(bp => {
                const teacher = users.find(u => u.id === bp.ownerId);
                const pt = paperTypes.find(t => t.id === bp.questionPaperTypeId);
                const paths = formatStandardExamPaths(bp, examName);
                return {
                    id: bp.id,
                    setFolder: paths.setFolder,
                    classFolder: paths.classFolder,
                    subjectFolder: paths.subjectFolder,
                    baseFilename: buildStandardPaperBaseName(bp, teacher, pt),
                };
            });

            const res = await fetch(`${apiUrl}/designcraft-qp/folder-status`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({
                    examFolder: examName,
                    examTerm: selectedExamMeta?.term || list[0].examTerm,
                    academicYear: selectedExamMeta?.year || list[0].academicYear || getCurrentAcademicYear(),
                    items,
                }),
            });

            if (res.ok) {
                const data = await res.json();
                if (data?.success && data.statuses) {
                    if (options?.merge) {
                        setFolderStatuses(prev => ({ ...prev, ...data.statuses }));
                    } else {
                        setFolderStatuses(data.statuses);
                    }
                    return data.statuses;
                }
            }
        } catch (err) {
            console.warn('Could not check DesignCraft folder statuses:', err);
        } finally {
            if (!options?.silent) setCheckingFolders(false);
        }
        return {};
    }, [examBlueprints, selectedExamMeta, users, paperTypes]);

    useEffect(() => {
        if (!loading && examBlueprints.length > 0) {
            refreshFolderStatuses(examBlueprints);
        } else if (!loading) {
            setFolderStatuses({});
        }
    }, [loading, examBlueprints, refreshFolderStatuses]);

    const handleViewPdf = async (relPath: string | null | undefined) => {
        if (!relPath) return;
        try {
            const apiUrl = getApiBaseUrl();
            const token = localStorage.getItem('blueprint_token');
            const res = await fetch(`${apiUrl}/designcraft-qp/view-pdf?relPath=${encodeURIComponent(relPath)}`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
            });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            window.open(url, '_blank', 'noopener,noreferrer');
        } catch (err) {
            Swal.fire('PDF Open Failed', err instanceof Error ? err.message : 'Unable to open PDF', 'error');
        }
    };

    const buildSingleQuestionPaper = useCallback(async (bp: Blueprint, silent = false) => {
        const apiUrl = getApiBaseUrl();
        const token = localStorage.getItem('blueprint_token');
        const examName = selectedExamMeta?.label || `${bp.examTerm} (${bp.academicYear || getCurrentAcademicYear()})`;
        const paths = formatStandardExamPaths(bp, examName);
        const { filename, text } = buildDesignCraftTextExportPayload(bp, users, paperTypes);
        const teacher = users.find(u => u.id === bp.ownerId);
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
            throw new Error(data?.error || data?.reason || `HTTP ${res.status}`);
        }
        if (!silent) {
            await refreshFolderStatuses([bp], { silent: true, merge: true });
            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: `DesignCraft + PDF Updated (${paths.subjectFolder})`,
                timer: 2500,
                showConfirmButton: false,
            });
        }
        return data;
    }, [selectedExamMeta, users, paperTypes, refreshFolderStatuses]);

    const buildSingleAnswerKey = useCallback(async (bp: Blueprint, downloadInBrowser = true, silent = false) => {
        const cur = await getCurriculum(bp.classLevel, bp.subject);
        if (!cur) {
            throw new Error(`Curriculum not found for Class ${bp.classLevel} ${bp.subject}`);
        }
        const { blob } = await generateAnswerKeyPDF(bp, cur, true);
        const pdfBase64 = await blobToBase64(blob);
        const teacher = users.find(u => u.id === bp.ownerId);
        const pt = paperTypes.find(t => t.id === bp.questionPaperTypeId);
        const examName = selectedExamMeta?.label || `${bp.examTerm} (${bp.academicYear || getCurrentAcademicYear()})`;
        const paths = formatStandardExamPaths(bp, examName);
        const baseName = buildStandardPaperBaseName(bp, teacher, pt);
        const filename = `${baseName}_AnswerKey.pdf`;
        const teacherDetailsText = buildTeacherDetailsText(bp, teacher);

        const apiUrl = getApiBaseUrl();
        const token = localStorage.getItem('blueprint_token');
        const res = await fetch(`${apiUrl}/designcraft-qp/save-answer-key`, {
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
                pdfBase64,
                teacherDetailsText,
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
            throw new Error(data?.error || data?.reason || `HTTP ${res.status}`);
        }
        if (downloadInBrowser) {
            triggerBlobDownload(blob, filename);
        }
        if (!silent) {
            await refreshFolderStatuses([bp], { silent: true, merge: true });
            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: `Answer Key PDF Saved (${paths.subjectFolder})`,
                timer: 2500,
                showConfirmButton: false,
            });
        }
    }, [selectedExamMeta, users, paperTypes, refreshFolderStatuses]);

    const buildSingleReports = useCallback(async (bp: Blueprint, silent = false) => {
        const cur = await getCurriculum(bp.classLevel, bp.subject);
        if (!cur) {
            throw new Error(`Curriculum not found for Class ${bp.classLevel} ${bp.subject}`);
        }
        const examName = selectedExamMeta?.label || `${bp.examTerm} (${bp.academicYear || getCurrentAcademicYear()})`;
        const paths = formatStandardExamPaths(bp, examName);
        const teacher = users.find(u => u.id === bp.ownerId);
        const teacherDetailsText = buildTeacherDetailsText(bp, teacher);
        const apiUrl = getApiBaseUrl();
        const token = localStorage.getItem('blueprint_token');

        const generators = [
            { name: 'Report1.pdf', fn: generateReport1PDF },
            { name: 'Report2.pdf', fn: generateReport2PDF },
            { name: 'Report3.pdf', fn: generateReport3PDF },
        ];

        for (const gen of generators) {
            const { blob } = await gen.fn(bp, cur, true);
            const pdfBase64 = await blobToBase64(blob);
            const res = await fetch(`${apiUrl}/designcraft-qp/save-report-pdf`, {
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
                    filename: gen.name,
                    pdfBase64,
                    teacherDetailsText,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) {
                throw new Error(data?.error || data?.reason || `Failed saving ${gen.name}`);
            }
        }

        if (!silent) {
            await refreshFolderStatuses([bp], { silent: true, merge: true });
            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: `Reports 1, 2, 3 Updated (${paths.subjectFolder})`,
                timer: 2500,
                showConfirmButton: false,
            });
        }
    }, [selectedExamMeta, refreshFolderStatuses]);

    // Auto-Sync Agent: when enabled, automatically builds any missing QP / Answer Key / Reports for created papers
    const runAutoSyncMissing = useCallback(async () => {
        if (!autoSyncEnabled || autoSyncRunningRef.current || bulkProgress || busyActionKey) return;
        if (!cliStatus?.available || examBlueprints.length === 0) return;

        const missingTasks: Array<{ label: string; run: () => Promise<void> }> = [];
        for (const bp of examBlueprints) {
            const st = folderStatuses[bp.id];
            if (!st) continue;
            if (hasQuestionPaperCreated(bp) && !st.qpPdfExists) {
                missingTasks.push({ label: `Auto QP: ${bp.subject}`, run: () => buildSingleQuestionPaper(bp, true) });
            }
            if (hasAnswerKeyCreated(bp) && !st.answerKeyPdfExists) {
                missingTasks.push({ label: `Auto Answer Key: ${bp.subject}`, run: () => buildSingleAnswerKey(bp, false, true) });
            }
            if (!st.reportsAllExist) {
                missingTasks.push({ label: `Auto Reports: ${bp.subject}`, run: () => buildSingleReports(bp, true) });
            }
        }

        if (missingTasks.length === 0) return;
        autoSyncRunningRef.current = true;
        try {
            for (let i = 0; i < missingTasks.length; i += 1) {
                setBulkProgress({ label: `Auto-Sync (${missingTasks[i].label})`, current: i + 1, total: missingTasks.length });
                try {
                    await missingTasks[i].run();
                } catch (err) {
                    console.error('Auto-sync task failed:', err);
                }
            }
            await refreshFolderStatuses();
        } finally {
            setBulkProgress(null);
            autoSyncRunningRef.current = false;
        }
    }, [
        autoSyncEnabled,
        cliStatus,
        examBlueprints,
        folderStatuses,
        bulkProgress,
        busyActionKey,
        buildSingleQuestionPaper,
        buildSingleAnswerKey,
        buildSingleReports,
        refreshFolderStatuses,
    ]);

    useEffect(() => {
        if (autoSyncEnabled && Object.keys(folderStatuses).length > 0) {
            runAutoSyncMissing();
        }
    }, [autoSyncEnabled, folderStatuses, runAutoSyncMissing]);

    const runSingleAction = async (key: string, fn: () => Promise<void>) => {
        if (busyActionKey || bulkProgress) return;
        setBusyActionKey(key);
        try {
            await fn();
        } catch (err) {
            console.error('Automation action failed:', err);
            Swal.fire('Action Failed', err instanceof Error ? err.message : 'Something went wrong', 'error');
        } finally {
            setBusyActionKey(null);
        }
    };

    const handleBulkUpdateQPs = async () => {
        const targets = filteredBlueprints.filter(hasQuestionPaperCreated);
        if (targets.length === 0) {
            Swal.fire('No Papers', 'No created question papers found in the current filter.', 'info');
            return;
        }
        const confirm = await Swal.fire({
            title: 'Update All QPs in DesignCraft?',
            text: `${targets.length} question paper(s) will be built and exported as .designcraft + .pdf.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Yes, Update All',
            cancelButtonText: 'Cancel',
            confirmButtonColor: '#4f46e5',
        });
        if (!confirm.isConfirmed) return;

        let ok = 0;
        let fail = 0;
        for (let i = 0; i < targets.length; i += 1) {
            setBulkProgress({ label: 'DesignCraft QP Update', current: i + 1, total: targets.length });
            try {
                await buildSingleQuestionPaper(targets[i], true);
                ok += 1;
            } catch (e) {
                console.error(e);
                fail += 1;
            }
        }
        setBulkProgress(null);
        await refreshFolderStatuses();
        Swal.fire('Completed!', `${ok} Question Paper PDF(s) updated.${fail > 0 ? ` (${fail} failed)` : ''}`, fail > 0 ? 'warning' : 'success');
    };

    const handleBulkUpdateAnswerKeys = async () => {
        const targets = filteredBlueprints.filter(hasAnswerKeyCreated);
        if (targets.length === 0) {
            Swal.fire('No Answer Keys', 'No answer keys found in the current filter.', 'info');
            return;
        }
        const confirm = await Swal.fire({
            title: 'Update All Answer Key PDFs?',
            text: `${targets.length} Answer Key PDF(s) will be generated and saved into their respective folders.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Yes, Save All',
            cancelButtonText: 'Cancel',
            confirmButtonColor: '#d97706',
        });
        if (!confirm.isConfirmed) return;

        let ok = 0;
        let fail = 0;
        for (let i = 0; i < targets.length; i += 1) {
            setBulkProgress({ label: 'Answer Key PDF', current: i + 1, total: targets.length });
            try {
                await buildSingleAnswerKey(targets[i], false, true);
                ok += 1;
            } catch (e) {
                console.error(e);
                fail += 1;
            }
        }
        setBulkProgress(null);
        await refreshFolderStatuses();
        Swal.fire('Completed!', `${ok} Answer Key PDF(s) saved.${fail > 0 ? ` (${fail} failed)` : ''}`, fail > 0 ? 'warning' : 'success');
    };

    const handleBulkUpdateReports = async () => {
        const targets = filteredBlueprints;
        if (targets.length === 0) {
            Swal.fire('No Papers', 'No papers found in the current filter.', 'info');
            return;
        }
        const confirm = await Swal.fire({
            title: 'Update All Reports (1, 2, 3)?',
            text: `Report 1, 2, 3 PDFs will be generated and saved for ${targets.length} paper(s).`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Yes, Update All',
            cancelButtonText: 'Cancel',
            confirmButtonColor: '#059669',
        });
        if (!confirm.isConfirmed) return;

        let ok = 0;
        let fail = 0;
        for (let i = 0; i < targets.length; i += 1) {
            setBulkProgress({ label: 'Reports 1, 2, 3 PDF', current: i + 1, total: targets.length });
            try {
                await buildSingleReports(targets[i], true);
                ok += 1;
            } catch (e) {
                console.error(e);
                fail += 1;
            }
        }
        setBulkProgress(null);
        await refreshFolderStatuses();
        Swal.fire('Completed!', `Reports updated for ${ok} paper(s).${fail > 0 ? ` (${fail} failed)` : ''}`, fail > 0 ? 'warning' : 'success');
    };

    const stats = useMemo(() => {
        const total = filteredBlueprints.length;
        let qpCreated = 0;
        let qpPdfReady = 0;
        let akPdfReady = 0;
        let reportsReady = 0;
        filteredBlueprints.forEach(bp => {
            if (hasQuestionPaperCreated(bp)) qpCreated += 1;
            const st = folderStatuses[bp.id];
            if (st?.qpPdfExists) qpPdfReady += 1;
            if (st?.answerKeyPdfExists) akPdfReady += 1;
            if (st?.reportsAllExist) reportsReady += 1;
        });
        return {
            total,
            qpCreated,
            qpNotCreated: total - qpCreated,
            qpPdfReady,
            akPdfReady,
            reportsReady,
        };
    }, [filteredBlueprints, folderStatuses]);

    return (
        <div className="space-y-6 animate-fade-in">
            {/* Header */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                        <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-100 shrink-0">
                            <Bot size={24} />
                        </div>
                        <div>
                            <h2 className="text-xl font-black text-slate-900 tracking-tight">
                                Webmaster Automation Center
                            </h2>
                            <p className="text-xs text-slate-500 font-medium mt-0.5">
                                Manage DesignCraft Question Papers (.designcraft + .pdf), Answer Key PDFs, and Reports 1-3 per Exam
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-2">
                                <span
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                                        cliStatus?.available
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-amber-50 text-amber-700 border-amber-200'
                                    }`}
                                >
                                    <Terminal size={12} />
                                    {cliStatus?.available ? 'DesignCraft CLI: Ready' : `CLI Status: ${cliStatus?.reason || 'Checking...'}`}
                                </span>

                                <button
                                    type="button"
                                    onClick={() => setAutoSyncEnabled(v => !v)}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                                        autoSyncEnabled
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                    title="Automatically build any missing PDFs in the background when papers are ready"
                                >
                                    <Zap size={12} />
                                    <span>Auto-Sync Missing: {autoSyncEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Exam Selector + Refresh */}
                    <div className="flex flex-wrap items-center gap-2.5">
                        <select
                            value={selectedExamKey}
                            onChange={e => {
                                setSelectedExamKey(e.target.value);
                                setClassFilter('all');
                                setSubjectFilter('all');
                                setSetFilter('all');
                            }}
                            className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[230px]"
                        >
                            {examOptions.map(opt => (
                                <option key={opt.key} value={opt.key}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>

                        <button
                            onClick={() => {
                                checkCliStatus();
                                refreshFolderStatuses();
                            }}
                            disabled={checkingFolders || loading}
                            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all disabled:opacity-50"
                            title="Re-scan folder files and CLI status"
                        >
                            <RefreshCw size={15} className={checkingFolders ? 'animate-spin text-indigo-600' : ''} />
                            <span>Refresh</span>
                        </button>
                    </div>
                </div>

                {/* Stats Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5 pt-5 border-t border-slate-100">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                        <div className="text-[11px] font-bold text-slate-500">Total Papers</div>
                        <div className="text-xl font-black text-slate-900 mt-0.5">{stats.total}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
                        <div className="text-[11px] font-bold text-emerald-700">QP Created</div>
                        <div className="text-xl font-black text-emerald-800 mt-0.5">{stats.qpCreated}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-100">
                        <div className="text-[11px] font-bold text-rose-700">Not Created</div>
                        <div className="text-xl font-black text-rose-800 mt-0.5">{stats.qpNotCreated}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100">
                        <div className="text-[11px] font-bold text-indigo-700">DesignCraft PDF</div>
                        <div className="text-xl font-black text-indigo-800 mt-0.5">{stats.qpPdfReady} / {stats.total}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-100">
                        <div className="text-[11px] font-bold text-amber-700">Answer Key PDF</div>
                        <div className="text-xl font-black text-amber-800 mt-0.5">{stats.akPdfReady} / {stats.total}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-100">
                        <div className="text-[11px] font-bold text-teal-700">Reports (1,2,3)</div>
                        <div className="text-xl font-black text-teal-800 mt-0.5">{stats.reportsReady} / {stats.total}</div>
                    </div>
                </div>
            </div>

            {/* Filters & Bulk Actions */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            placeholder="Search by teacher, class, subject, or set..."
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <Filter size={15} className="text-slate-400 hidden sm:block" />
                        <select
                            value={classFilter}
                            onChange={e => setClassFilter(e.target.value)}
                            className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            <option value="all">All Classes</option>
                            {classOptions.map(c => (
                                <option key={c} value={c}>{c}</option>
                            ))}
                        </select>

                        <select
                            value={subjectFilter}
                            onChange={e => setSubjectFilter(e.target.value)}
                            className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            <option value="all">All Subjects</option>
                            {subjectOptions.map(s => (
                                <option key={s} value={s}>{s}</option>
                            ))}
                        </select>

                        <select
                            value={setFilter}
                            onChange={e => setSetFilter(e.target.value)}
                            className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            <option value="all">All Sets</option>
                            {setOptions.map(s => (
                                <option key={s} value={s}>{s}</option>
                            ))}
                        </select>

                        <select
                            value={qpStatusFilter}
                            onChange={e => setQpStatusFilter(e.target.value as any)}
                            className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            <option value="all">All Status</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="pending">Pending</option>
                            <option value="not_created">Not Created</option>
                        </select>
                    </div>
                </div>

                {/* Bulk Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <button
                            onClick={handleBulkUpdateQPs}
                            disabled={!!bulkProgress || !!busyActionKey}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-all disabled:opacity-50"
                        >
                            <FileText size={15} />
                            <span>Update All QP (DesignCraft + PDF)</span>
                        </button>
                        <button
                            onClick={handleBulkUpdateAnswerKeys}
                            disabled={!!bulkProgress || !!busyActionKey}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs transition-all disabled:opacity-50"
                        >
                            <KeyRound size={15} />
                            <span>Update All Answer Key PDF</span>
                        </button>
                        <button
                            onClick={handleBulkUpdateReports}
                            disabled={!!bulkProgress || !!busyActionKey}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-all disabled:opacity-50"
                        >
                            <BarChart3 size={15} />
                            <span>Update All Reports (1, 2, 3)</span>
                        </button>
                    </div>

                    {bulkProgress && (
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold">
                            <Loader2 size={14} className="animate-spin" />
                            <span>{bulkProgress.label}: {bulkProgress.current} / {bulkProgress.total}</span>
                        </div>
                    )}
                </div>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden relative">
                {/* Smooth top progress bar when checking folders or running bulk/auto-sync */}
                {(checkingFolders || bulkProgress) && (
                    <div className="w-full bg-indigo-50 border-b border-indigo-100 px-4 py-2 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-indigo-700">
                            <Loader2 size={14} className="animate-spin text-indigo-600" />
                            <span>
                                {bulkProgress
                                    ? `${bulkProgress.label} (${bulkProgress.current} / ${bulkProgress.total})`
                                    : 'Refreshing folder status...'}
                            </span>
                        </div>
                        {bulkProgress ? (
                            <div className="w-40 h-2 bg-indigo-200/70 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                                    style={{ width: `${Math.round((bulkProgress.current / bulkProgress.total) * 100)}%` }}
                                />
                            </div>
                        ) : (
                            <div className="w-32 h-1.5 bg-indigo-200/70 rounded-full overflow-hidden">
                                <div className="h-full w-1/2 bg-indigo-600 rounded-full animate-pulse" />
                            </div>
                        )}
                    </div>
                )}
                {loading ? (
                    <div className="p-12 flex flex-col items-center justify-center text-slate-400 gap-3">
                        <Loader2 size={28} className="animate-spin text-indigo-600" />
                        <span className="text-sm font-bold">Loading exam papers...</span>
                    </div>
                ) : filteredBlueprints.length === 0 ? (
                    <div className="p-12 text-center text-slate-400">
                        <Layers size={36} className="mx-auto mb-2 opacity-40" />
                        <p className="text-sm font-bold">No papers match the selected filters.</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-black uppercase tracking-wider text-slate-500">
                                    <th className="py-3.5 px-4">Set / Subject / Teacher / Status</th>
                                    <th className="py-3.5 px-4">DesignCraft QP (.pdf)</th>
                                    <th className="py-3.5 px-4">Answer Key (.pdf)</th>
                                    <th className="py-3.5 px-4">Reports (1, 2, 3)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                                {filteredBlueprints.map(bp => {
                                    const teacher = users.find(u => u.id === bp.ownerId);
                                    const qpCreated = hasQuestionPaperCreated(bp);
                                    const qpConfirmed = Boolean(bp.isQuestionConfirmed || bp.isAnswerKeyConfirmed);
                                    const akCreated = hasAnswerKeyCreated(bp);
                                    const st = folderStatuses[bp.id];
                                    const paths = formatStandardExamPaths(bp, selectedExamMeta?.label);

                                    const isQpBusy = busyActionKey === `qp-${bp.id}`;
                                    const isAkBusy = busyActionKey === `ak-${bp.id}`;
                                    const isRepBusy = busyActionKey === `rep-${bp.id}`;
                                    const isRowBusy = isQpBusy || isAkBusy || isRepBusy;

                                    return (
                                        <tr
                                            key={bp.id}
                                            className={`transition-colors ${isRowBusy ? 'bg-indigo-50/40' : 'hover:bg-slate-50/70'}`}
                                        >
                                            {/* Combined Set / Subject / Teacher / Status */}
                                            <td className="py-3.5 px-4 align-top">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-xs font-black">
                                                        {paths.setFolder}
                                                    </span>
                                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-xs font-bold">
                                                        {paths.subjectFolder}
                                                    </span>
                                                    {qpConfirmed ? (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                                                            <CheckCircle2 size={11} />
                                                            Confirmed
                                                        </span>
                                                    ) : qpCreated ? (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold">
                                                            <AlertCircle size={11} />
                                                            Pending
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                                                            <XCircle size={11} />
                                                            Not Created
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-xs font-semibold text-slate-600 mt-1.5">
                                                    {teacher?.name || bp.ownerName || 'Teacher'}
                                                </div>
                                            </td>

                                            {/* DesignCraft QP PDF */}
                                            <td className="py-3.5 px-4 align-top">
                                                {!qpCreated ? (
                                                    <span className="text-xs text-slate-400 font-medium">No QP</span>
                                                ) : (
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {st?.qpPdfExists ? (
                                                            <button
                                                                onClick={() => handleViewPdf(st.qpPdfRelPath)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors"
                                                                title={st.qpPdfName || 'Open PDF'}
                                                            >
                                                                <CheckCircle2 size={12} />
                                                                <span>Available</span>
                                                                <ExternalLink size={11} />
                                                            </button>
                                                        ) : (
                                                            <button
                                                                onClick={() => runSingleAction(`qp-${bp.id}`, () => buildSingleQuestionPaper(bp))}
                                                                disabled={isQpBusy || !!bulkProgress}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors disabled:opacity-50"
                                                            >
                                                                {isQpBusy ? <Loader2 size={12} className="animate-spin" /> : <AlertCircle size={12} />}
                                                                <span>Missing · Create</span>
                                                            </button>
                                                        )}

                                                        <button
                                                            onClick={() => runSingleAction(`qp-${bp.id}`, () => buildSingleQuestionPaper(bp))}
                                                            disabled={isQpBusy || !!bulkProgress}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-colors disabled:opacity-60"
                                                            title="Rebuild in DesignCraft & export PDF"
                                                        >
                                                            {isQpBusy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                                                            <span>{isQpBusy ? 'Building...' : 'Update'}</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </td>

                                            {/* Answer Key PDF */}
                                            <td className="py-3.5 px-4 align-top">
                                                {!akCreated ? (
                                                    <span className="text-xs text-slate-400 font-medium">No Answer Key</span>
                                                ) : (
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {st?.answerKeyPdfExists ? (
                                                            <button
                                                                onClick={() => handleViewPdf(st.answerKeyPdfRelPath)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors"
                                                                title={st.answerKeyPdfName || 'Open Answer Key PDF'}
                                                            >
                                                                <CheckCircle2 size={12} />
                                                                <span>Available</span>
                                                                <ExternalLink size={11} />
                                                            </button>
                                                        ) : (
                                                            <button
                                                                onClick={() => runSingleAction(`ak-${bp.id}`, () => buildSingleAnswerKey(bp, true))}
                                                                disabled={isAkBusy || !!bulkProgress}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition-colors disabled:opacity-50"
                                                            >
                                                                {isAkBusy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                                                                <span>Missing · Create</span>
                                                            </button>
                                                        )}

                                                        <button
                                                            onClick={() => runSingleAction(`ak-${bp.id}`, () => buildSingleAnswerKey(bp, true))}
                                                            disabled={isAkBusy || !!bulkProgress}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors disabled:opacity-60"
                                                            title="Download & save Answer Key PDF to folder"
                                                        >
                                                            {isAkBusy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                                                            <span>{isAkBusy ? 'Saving...' : 'Update'}</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </td>

                                            {/* Reports 1, 2, 3 */}
                                            <td className="py-3.5 px-4 align-top">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {st?.reportsAllExist ? (
                                                        <div className="inline-flex items-center gap-1">
                                                            {[
                                                                { label: 'R1', rel: st.report1RelPath },
                                                                { label: 'R2', rel: st.report2RelPath },
                                                                { label: 'R3', rel: st.report3RelPath },
                                                            ].map(r => (
                                                                <button
                                                                    key={r.label}
                                                                    onClick={() => handleViewPdf(r.rel)}
                                                                    className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold"
                                                                    title={`Open ${r.label} PDF`}
                                                                >
                                                                    {r.label} ✓
                                                                </button>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <button
                                                            onClick={() => runSingleAction(`rep-${bp.id}`, () => buildSingleReports(bp))}
                                                            disabled={isRepBusy || !!bulkProgress}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors disabled:opacity-50"
                                                        >
                                                            {isRepBusy ? <Loader2 size={12} className="animate-spin" /> : <AlertCircle size={12} />}
                                                            <span>
                                                                {[
                                                                    st?.report1Exists ? 'R1✓' : 'R1✗',
                                                                    st?.report2Exists ? 'R2✓' : 'R2✗',
                                                                    st?.report3Exists ? 'R3✓' : 'R3✗',
                                                                ].join(' ')} · Create
                                                            </span>
                                                        </button>
                                                    )}

                                                    <button
                                                        onClick={() => runSingleAction(`rep-${bp.id}`, () => buildSingleReports(bp))}
                                                        disabled={isRepBusy || !!bulkProgress}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-colors disabled:opacity-60"
                                                        title="Regenerate Report 1, 2, 3 in folder"
                                                    >
                                                        {isRepBusy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                                                        <span>{isRepBusy ? 'Updating...' : 'Update'}</span>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};

export default AdminAutomationManager;
