import React, { useState, useEffect, useRef } from 'react';
import Swal from 'sweetalert2';
import { Discourse, SubjectType, CognitiveProcess, DiscourseScores } from '@/types';
import { getDiscourses, saveDiscourses, deleteDiscourse } from '@/services/db';
import { Plus, Trash2, Edit2, X, Search, FileText, Printer, Download, Loader2, Sparkles } from 'lucide-react';

import { TableRowSkeleton, CardSkeleton } from './LoadingSkeleton';

const AdminDiscourseManager: React.FC = () => {
    const [discourses, setDiscourses] = useState<Discourse[]>([]);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingDiscourse, setEditingDiscourse] = useState<Discourse | null>(null);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterSubject, setFilterSubject] = useState<string>(SubjectType.TAMIL_AT);
    const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
    const [pdfSubjectFilter, setPdfSubjectFilter] = useState<'ALL' | SubjectType>('ALL');
    const [isDiscoursesOnlyPdfOpen, setIsDiscoursesOnlyPdfOpen] = useState(false);
    const [discoursesOnlyPdfFilter, setDiscoursesOnlyPdfFilter] = useState<'ALL' | SubjectType>('ALL');
    const [isDownloadingPdf, setIsDownloadingPdf] = useState<'spec' | 'list' | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const specPdfRef = useRef<HTMLDivElement>(null);
    const listPdfRef = useRef<HTMLDivElement>(null);

    const formatMarkString = (m: number) => {
        const s = m.toString();
        if (s.endsWith('.5')) {
            const whole = s.split('.')[0];
            return whole === '0' ? '½' : `${whole}½`;
        }
        return s;
    };



    const [formData, setFormData] = useState<Partial<Discourse>>({
        name: '',
        subject: SubjectType.TAMIL_AT,
        marks: 5,
        rubrics: [],
        cognitiveProcess: CognitiveProcess.CP1,
        aiPrompt: ''
    });

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        setLoading(true);
        try {
            const data = await getDiscourses();
            setDiscourses(data);
        } catch (error) {
            console.error('Error loading discourses:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        if (isSaving) return;
        if (!formData.name) return Swal.fire("Required", "Discourse name is required", "warning");
        setIsSaving(true);

        try {
            const all = await getDiscourses();
            if (editingDiscourse) {
                await saveDiscourses(all.map(d => d.id === editingDiscourse.id ? { ...formData, id: d.id } as Discourse : d));
            } else {
                const newDiscourse = {
                    ...formData,
                    id: Math.random().toString(36).substr(2, 9),
                    description: formData.description || ''
                } as Discourse;
                await saveDiscourses([...all, newDiscourse]);
            }
            setIsSaving(false);
            Swal.fire("Saved", "Discourse saved successfully", "success");
            setIsFormOpen(false);
            setEditingDiscourse(null);
            resetForm();
            loadData();
        } catch (error) {
            console.error('Error saving discourse:', error);
            Swal.fire("Error", "Error saving discourse. Please check your connection.", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleEdit = (d: Discourse) => {
        setEditingDiscourse(d);
        setFormData({ ...d });
        setIsFormOpen(true);
    };

    const handleDelete = async (id: string) => {
        Swal.fire({
            title: "Are you sure?",
            text: "You won't be able to revert this!",
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#d33",
            cancelButtonColor: "#3085d6",
            confirmButtonText: "Yes, delete it!"
        }).then(async (result) => {
            if (result.isConfirmed) {
                try {
                    await deleteDiscourse(id);
                    setDiscourses(prev => prev.filter(d => d.id !== id));
                    Swal.fire("Deleted", "Discourse has been removed", "success");
                    loadData();
                } catch (error) {
                    Swal.fire("Error", `Failed to delete discourse: ${error instanceof Error ? error.message : 'Unknown error'}`, "error");
                }
            }
        });
    };

    const resetForm = () => {
        setFormData({
            name: '',
            subject: SubjectType.TAMIL_AT,
            marks: 5,
            rubrics: [],
            cognitiveProcess: CognitiveProcess.CP1,
            aiPrompt: ''
        });
    };

    const addRubric = () => {
        const newRubric: DiscourseScores = { point: '', marks: 1 };
        setFormData({
            ...formData,
            rubrics: [...(formData.rubrics || []), newRubric]
        });
    };

    const removeRubric = (index: number) => {
        const updated = [...(formData.rubrics || [])];
        updated.splice(index, 1);
        setFormData({ ...formData, rubrics: updated });
    };

    const updateRubric = (index: number, field: keyof DiscourseScores, value: string | number) => {
        const updated = [...(formData.rubrics || [])];
        updated[index] = { ...updated[index], [field]: value } as DiscourseScores;
        setFormData({ ...formData, rubrics: updated });
    };

    const filteredDiscourses = discourses.filter(d => {
        const matchesSearch = d.name.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesSubject = d.subject === filterSubject;
        return matchesSearch && matchesSubject;
    });

    // Grouping and Sorting Logic
    const groupedDiscourses = filteredDiscourses.reduce((groups, d) => {
        const markKey = d.marks;
        if (!groups[markKey]) {
            groups[markKey] = [];
        }
        groups[markKey].push(d);
        return groups;
    }, {} as Record<number, Discourse[]>);

    // Sort marks keys numerically
    const sortedMarkKeys = Object.keys(groupedDiscourses)
        .map(Number)
        .sort((a, b) => a - b);

    // Sort discourses within each group alphabetically by name
    sortedMarkKeys.forEach(key => {
        groupedDiscourses[key].sort((a, b) => a.name.localeCompare(b.name, 'ta'));
    });

    const waitForFonts = async () => {
        try {
            // @ts-ignore
            if (document.fonts?.ready) await (document.fonts as any).ready;
        } catch {
            // ignore
        }
    };

    const downloadPdfFromElement = async (
        element: HTMLElement,
        filename: string,
        format: 'a4' | 'a6',
        kind: 'spec' | 'list'
    ) => {
        setIsDownloadingPdf(kind);
        try {
            await waitForFonts();
            // Let loading UI render before heavy capture work (reduces "frozen" feel).
            await new Promise((resolve) => setTimeout(resolve, 100));

            // html2canvas-pro supports modern CSS colors (oklch) used by Tailwind/shadcn tokens.
            // @ts-ignore
            const html2canvasModule: any = await import('html2canvas-pro');
            const html2canvas = html2canvasModule?.default || html2canvasModule;
            // @ts-ignore
            const jspdfModule: any = await import('jspdf');
            const JsPDFCtor = jspdfModule?.jsPDF || jspdfModule?.default?.jsPDF || jspdfModule?.default;
            if (!html2canvas || !JsPDFCtor) throw new Error('PDF libraries failed to load');

            const mm = { a4: { w: 210, h: 297, margin: 10 }, a6: { w: 105, h: 148, margin: 0 } }[format];
            const contentWmm = mm.w - mm.margin * 2;
            const contentHmm = mm.h - mm.margin * 2;

            const pdf = new JsPDFCtor({ orientation: 'portrait', unit: 'mm', format, compress: true });

            if (kind === 'list') {
                const subjectNodes = Array.from(element.querySelectorAll('[data-subject-page]')) as HTMLElement[];
                const targets = subjectNodes.length > 0 ? subjectNodes : [element];

                for (let i = 0; i < targets.length; i++) {
                    const targetNode = targets[i];
                    const canvas = await html2canvas(targetNode, {
                        scale: 2,
                        useCORS: true,
                        allowTaint: true,
                        backgroundColor: '#ffffff',
                        logging: false,
                        scrollX: 0,
                        scrollY: -window.scrollY,
                        windowWidth: Math.max(targetNode.scrollWidth, targetNode.offsetWidth, 420),
                        onclone: (clonedDoc: Document) => {
                            const cloned = clonedDoc.querySelector(`[data-subject-page-idx="${i}"]`) as HTMLElement | null;
                            if (cloned) {
                                cloned.style.width = '105mm';
                                cloned.style.maxWidth = '105mm';
                                cloned.style.margin = '0';
                                cloned.style.boxShadow = 'none';
                                cloned.style.borderRadius = '0';
                                cloned.style.border = 'none';
                                cloned.style.overflow = 'visible';

                                // Keep vertical single-column list compact to fit full-width 105mm x 148mm
                                const maxAllowedHeight = cloned.offsetWidth * (contentHmm / contentWmm);
                                if (cloned.scrollHeight > maxAllowedHeight) {
                                    const bodyEl = cloned.querySelector('.discourse-page-body') as HTMLElement | null;
                                    if (bodyEl) {
                                        bodyEl.style.padding = '5px 10px 5px 24px';
                                    }
                                    cloned.querySelectorAll('.discourse-mark-card').forEach((el) => {
                                        (el as HTMLElement).style.padding = '3px 5px';
                                    });
                                    cloned.querySelectorAll('.discourse-item-row').forEach((el) => {
                                        const row = el as HTMLElement;
                                        row.style.fontSize = '9px';
                                        row.style.lineHeight = '1.15';
                                        row.style.padding = '1.5px 4px';
                                    });
                                }
                            }
                            if (clonedDoc.body) clonedDoc.body.style.background = '#ffffff';
                        }
                    });

                    // Full-bleed edge-to-edge width (105mm), strictly 1 A6 page per subject
                    const fitScale = Math.min(contentWmm / canvas.width, contentHmm / canvas.height);
                    const drawW = canvas.width * fitScale;
                    const drawH = canvas.height * fitScale;
                    const offsetX = (contentWmm - drawW) / 2;

                    if (i > 0) pdf.addPage(format, 'portrait');
                    const imgData = canvas.toDataURL('image/jpeg', 0.98);
                    pdf.addImage(imgData, 'JPEG', offsetX, 0, drawW, drawH, undefined, 'FAST');
                }

                pdf.save(filename);
                return;
            }

            const captureWidth = Math.max(element.scrollWidth, element.offsetWidth, 900);
            const canvas = await html2canvas(element, {
                scale: 2,
                useCORS: true,
                allowTaint: true,
                backgroundColor: '#ffffff',
                logging: false,
                scrollX: 0,
                scrollY: -window.scrollY,
                windowWidth: captureWidth,
                onclone: (clonedDoc: Document) => {
                    const cloned = clonedDoc.querySelector('[data-pdf-target="spec"]') as HTMLElement | null;
                    if (cloned) {
                        cloned.style.maxWidth = '210mm';
                        cloned.style.width = '210mm';
                        cloned.style.margin = '0 auto';
                        cloned.style.boxShadow = 'none';
                        cloned.style.borderRadius = '0';
                        cloned.style.overflow = 'visible';
                        cloned.style.position = 'relative';
                    }
                    const body = clonedDoc.body as HTMLElement;
                    if (body) body.style.background = '#ffffff';
                }
            });

            const imgWmm = contentWmm;
            const pxPerMm = canvas.width / imgWmm;
            const pageHeightPx = Math.floor(contentHmm * pxPerMm);

            // Collect avoid-break regions and forced page breaks in canvas pixels.
            const elRect = element.getBoundingClientRect();
            const ratio = canvas.width / Math.max(element.offsetWidth, 1);
            const avoidRanges = Array.from(element.querySelectorAll('.avoid-break'))
                .map((node) => {
                    const r = (node as HTMLElement).getBoundingClientRect();
                    const top = Math.max(0, Math.floor((r.top - elRect.top) * ratio));
                    const bottom = Math.min(canvas.height, Math.ceil((r.bottom - elRect.top) * ratio));
                    return { top, bottom };
                })
                .filter((r) => r.bottom - r.top > 2 && r.bottom <= canvas.height);

            const forcedBreaks = Array.from(element.querySelectorAll('.subject-page-break'))
                .map((node) => {
                    const r = (node as HTMLElement).getBoundingClientRect();
                    return Math.max(0, Math.floor((r.top - elRect.top) * ratio));
                })
                .filter((y) => y > 10 && y < canvas.height - 10)
                .sort((a, b) => a - b);

            let y = 0;
            let pageIndex = 0;
            while (y < canvas.height - 1) {
                let nextY = Math.min(y + pageHeightPx, canvas.height);
                const forced = forcedBreaks.find((by) => by > y + 20 && by < nextY - 20);
                if (forced) {
                    nextY = forced;
                } else if (nextY < canvas.height) {
                    // If we cut through an avoid-break block, move break upward to block start.
                    const hit = avoidRanges.find((r) => r.top < nextY - 6 && r.bottom > nextY + 6 && r.top > y + 20);
                    if (hit) {
                        nextY = hit.top;
                    }
                    // Guard against tiny/negative progress.
                    if (nextY <= y + 50) nextY = Math.min(y + pageHeightPx, canvas.height);
                }

                const sliceH = Math.max(1, nextY - y);
                const pageCanvas = document.createElement('canvas');
                pageCanvas.width = canvas.width;
                pageCanvas.height = sliceH;
                const ctx = pageCanvas.getContext('2d');
                if (!ctx) throw new Error('Canvas context unavailable');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
                ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);

                const imgData = pageCanvas.toDataURL('image/jpeg', 0.98);
                const sliceHmm = sliceH / pxPerMm;
                if (pageIndex > 0) pdf.addPage(format, 'portrait');
                pdf.addImage(imgData, 'JPEG', mm.margin, mm.margin, imgWmm, sliceHmm, undefined, 'FAST');

                y = nextY;
                pageIndex += 1;
                if (pageIndex > 300) break; // safety guard
            }

            pdf.save(filename);
        } catch (error) {
            console.error('PDF download failed:', error);
            const message = error instanceof Error ? error.message : 'Unknown error';
            Swal.fire('PDF Error', `PDF உருவாக்க முடியவில்லை. (${message})`, 'error');
        } finally {
            setIsDownloadingPdf(null);
        }
    };

    const handleDownloadSpecPdf = async () => {
        if (!specPdfRef.current) return;
        const subjectLabel = pdfSubjectFilter === 'ALL' ? 'Tamil_AT_BT' : pdfSubjectFilter.replace(/\s+/g, '_');
        const date = new Date().toISOString().slice(0, 10);
        await downloadPdfFromElement(
            specPdfRef.current,
            `Discourses_ValuePoints_${subjectLabel}_${date}.pdf`,
            'a4',
            'spec'
        );
    };

    const handleDownloadListPdf = async () => {
        const subjectLabel = discoursesOnlyPdfFilter === 'ALL' ? 'Tamil_AT_BT' : discoursesOnlyPdfFilter.replace(/\s+/g, '_');
        const date = new Date().toISOString().slice(0, 10);
        const filename = `Discourses_List_${subjectLabel}_${date}.pdf`;

        // Capture the exact same preview layout. If preview isn't mounted yet, mount hidden modal, capture, then restore.
        if (listPdfRef.current) {
            await downloadPdfFromElement(listPdfRef.current, filename, 'a6', 'list');
            return;
        }

        const wasOpen = isDiscoursesOnlyPdfOpen;
        if (!wasOpen) setIsDiscoursesOnlyPdfOpen(true);
        try {
            await waitForFonts();
            for (let i = 0; i < 40; i++) {
                if (listPdfRef.current) break;
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            if (!listPdfRef.current) throw new Error('Preview not ready');
            await new Promise((resolve) => setTimeout(resolve, 180));
            await downloadPdfFromElement(listPdfRef.current, filename, 'a6', 'list');
        } finally {
            if (!wasOpen) setIsDiscoursesOnlyPdfOpen(false);
        }
    };
    const formatMark = (m: number) => {
        const s = m.toString();
        let result = s;
        if (s.endsWith('.5')) {
            const whole = s.split('.')[0];
            result = whole === '0' ? '½' : `${whole}½`;
        }
        return <span className="english-font" style={{ fontFamily: "'Times New Roman', serif" }}>{result}</span>;
    };

    const renderMixedText = (text: string | undefined | null) => {
        if (!text) return '-';
        // Split by Tamil characters vs others (English/Numbers/Symbols)
        const segments = text.toString().split(/([அ-ஹ\u0B80-\u0BFF]+)/);

        return segments.map((seg, i) => {
            if (!seg) return null;
            const isTamil = /[அ-ஹ\u0B80-\u0BFF]/.test(seg);
            return (
                <span
                    key={i}
                    className={isTamil ? "tamil-font" : "english-font"}
                    style={{
                        fontFamily: isTamil ? `'TAU-Paalai', 'Latha', serif` : `'Times New Roman', serif`,
                        fontSize: isTamil ? 'inherit' : 'inherit',
                        lineHeight: isTamil ? '1.4' : '1.2'
                    }}
                >
                    {seg}
                </span>
            );
        });
    };

    if (loading) return (
        <div className="p-4 lg:p-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
                <div className="h-10 w-64 bg-gray-200 animate-pulse rounded-lg"></div>
                <div className="flex gap-2 w-full md:w-auto">
                    <div className="h-10 w-48 bg-gray-100 animate-pulse rounded-lg"></div>
                    <div className="h-10 w-24 bg-gray-100 animate-pulse rounded-lg"></div>
                    <div className="h-10 w-32 bg-gray-100 animate-pulse rounded-lg"></div>
                </div>
            </div>
            <CardSkeleton count={6} />
        </div>
    );

    return (
        <>
            <div className={`p-4 lg:p-6 ${(isPdfModalOpen || isDiscoursesOnlyPdfOpen) ? 'no-print' : ''}`}>
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 md:gap-4 mb-6">
                <h2 className="text-xl sm:text-2xl font-bold text-gray-800">Discourse & Rubrics Manager</h2>
                <div className="flex flex-col md:flex-row gap-2 w-full md:w-auto md:items-center">
                    <div className="relative w-full md:w-64 md:shrink-0">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                        <input
                            type="text"
                            placeholder="Search discourses..."
                            className="pl-9 pr-3 py-2 border rounded-lg w-full text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
                        <select
                            className="border px-2 py-2 rounded-lg bg-white font-bold text-blue-700 text-[11px] md:text-sm w-full md:w-auto"
                            value={filterSubject}
                            onChange={e => setFilterSubject(e.target.value)}
                        >
                            <option value={SubjectType.TAMIL_AT}>Tamil AT</option>
                            <option value={SubjectType.TAMIL_BT}>Tamil BT</option>
                        </select>

                        <button
                            onClick={() => setIsPdfModalOpen(true)}
                            className="group relative overflow-hidden bg-gradient-to-r from-rose-600 via-red-600 to-orange-500 text-white px-2.5 py-2 md:px-4 md:py-2.5 rounded-lg md:rounded-xl flex items-center justify-center min-h-11 md:min-h-0 shadow-md shadow-red-200 hover:shadow-red-300 md:hover:-translate-y-0.5 font-bold transition-all gap-1.5 md:gap-2 text-[11px] md:text-sm border border-white/20 whitespace-nowrap"
                            title="Export all Tamil AT and Tamil BT Discourses and Value Points to PDF"
                        >
                            <span className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                            <span className="absolute -left-6 top-0 h-full w-10 bg-white/20 rotate-12 group-hover:translate-x-[220px] transition-transform duration-700" />
                            <FileText size={16} className="relative shrink-0" />
                            <span className="relative">Export PDF</span>
                            <Sparkles size={14} className="relative opacity-80 hidden sm:block" />
                        </button>

                        <button
                            onClick={handleDownloadListPdf}
                            disabled={isDownloadingPdf === 'list'}
                            className="group relative overflow-hidden bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-500 text-white px-2.5 py-2 md:px-4 md:py-2.5 rounded-lg md:rounded-xl flex items-center justify-center min-h-11 md:min-h-0 shadow-md shadow-emerald-200 hover:shadow-emerald-300 md:hover:-translate-y-0.5 font-bold transition-all gap-1.5 md:gap-2 text-[11px] md:text-sm border border-white/20 whitespace-nowrap disabled:opacity-70 disabled:cursor-not-allowed"
                            title="Tamil AT / Tamil BT discourses மட்டும் PDF ஆக உருவாக்க"
                        >
                            <span className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                            <span className="absolute -left-6 top-0 h-full w-10 bg-white/20 rotate-12 group-hover:translate-x-[260px] transition-transform duration-700" />
                            {isDownloadingPdf === 'list' ? <Loader2 size={16} className="relative shrink-0 animate-spin" /> : <Printer size={16} className="relative shrink-0" />}
                            <span className="relative">{isDownloadingPdf === 'list' ? 'PDF...' : 'Discourses PDF'}</span>
                            <Sparkles size={14} className="relative opacity-80 hidden sm:block" />
                        </button>

                        <button
                            onClick={() => {
                                resetForm();
                                setEditingDiscourse(null);
                                setIsFormOpen(true);
                            }}
                            className="bg-blue-600 text-white px-2.5 py-2 md:px-4 md:py-2.5 rounded-lg md:rounded-xl flex items-center justify-center min-h-11 md:min-h-0 shadow hover:bg-blue-700 font-bold text-[11px] md:text-sm gap-1.5 md:gap-2 whitespace-nowrap transition-all active:scale-95"
                        >
                            <Plus size={16} className="shrink-0" /> New Discourse
                        </button>
                    </div>
                </div>
            </div>

            {isFormOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
                        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 flex-shrink-0">
                            <h3 className="text-lg font-bold text-gray-900">{editingDiscourse ? 'Edit Discourse' : 'New Discourse'}</h3>
                            <button
                                onClick={() => setIsFormOpen(false)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Subject</label>
                                    <select
                                        className="border w-full p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all font-bold"
                                        value={formData.subject}
                                        onChange={e => setFormData({ ...formData, subject: e.target.value as SubjectType })}
                                    >
                                        <option value={SubjectType.TAMIL_AT}>Tamil AT</option>
                                        <option value={SubjectType.TAMIL_BT}>Tamil BT</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Marks Category</label>
                                    <select
                                        className="border w-full p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                        value={isNaN(formData.marks) ? '' : formData.marks}
                                        onChange={e => setFormData({ ...formData, marks: parseInt(e.target.value) || 0 })}
                                    >
                                        <option value="1">1 Mark</option>
                                        <option value="2">2 Marks</option>
                                        <option value="3">3 Marks</option>
                                        <option value="5">5 Marks</option>
                                        <option value="6">6 Marks</option>
                                        <option value="8">8 Marks</option>
                                        <option value="10">10 Marks</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Cognitive Process</label>
                                    <select
                                        className="border w-full p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                        value={formData.cognitiveProcess || ''}
                                        onChange={e => setFormData({ ...formData, cognitiveProcess: e.target.value as CognitiveProcess })}
                                    >
                                        <option value="">-- Select --</option>
                                        {Object.entries(CognitiveProcess).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </div>
                                <div className="col-span-full">
                                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Discourse Name</label>
                                    <input
                                        className="border w-full p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                        value={formData.name}
                                        onChange={e => setFormData({ ...formData, name: e.target.value })}
                                        placeholder="e.g. Essay, Letter, Diary Entry"
                                    />
                                </div>
                                <div className="col-span-full">
                                    <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">AI விடை வடிவமைப்பு புராம்ப்ட் (AI Answer Prompt Template)</label>
                                    <textarea
                                        className="border w-full p-2 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all text-sm font-bold text-slate-800"
                                        value={formData.aiPrompt || ''}
                                        onChange={e => setFormData({ ...formData, aiPrompt: e.target.value })}
                                        placeholder="இந்த டிஸ்கோர்ஸுக்கு விடை எவ்வாறு அமையவேண்டும் என்பதற்கான புராம்ப்ட் (எ.கா: மூன்று பத்திகளில் விடையை அமைக்கவும், ஒவ்வொன்றிற்கும் தகுந்த தலைப்பு வழங்கவும்...)"
                                        rows={3}
                                    />
                                </div>
                            </div>

                            <div className="bg-gray-50 p-5 rounded-2xl border border-gray-100">
                                <div className="flex justify-between items-center mb-4">
                                    <h4 className="font-bold text-gray-700 text-sm">Evaluation Rubrics (Optional)</h4>
                                    <button onClick={addRubric} className="text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-full flex items-center transition-all">
                                        <Plus size={14} className="mr-1" /> Add Point
                                    </button>
                                </div>

                                <div className="space-y-3">
                                    {(formData.rubrics || []).map((r, idx) => (
                                        <div key={idx} className="flex gap-2 items-start group">
                                            <div className="flex-1">
                                                <input
                                                    className="border w-full p-2 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                                    placeholder="Point / Description"
                                                    value={r.point}
                                                    onChange={e => updateRubric(idx, 'point', e.target.value)}
                                                />
                                            </div>
                                            <div className="w-24">
                                                <input
                                                    type="number"
                                                    className="border w-full p-2 rounded-lg text-sm text-center focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                                    placeholder="Marks"
                                                    step="0.5"
                                                    value={isNaN(r.marks) ? '' : r.marks}
                                                    onChange={e => updateRubric(idx, 'marks', parseFloat(e.target.value) || 0)}
                                                />
                                            </div>
                                            <button
                                                onClick={() => removeRubric(idx)}
                                                className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors mt-0.5"
                                            >
                                                <X size={16} />
                                            </button>
                                        </div>
                                    ))}
                                    {(!formData.rubrics || formData.rubrics.length === 0) && (
                                        <div className="text-center py-6 bg-white rounded-xl border border-dashed border-gray-200">
                                            <p className="text-xs text-gray-400">No rubric points added yet</p>
                                        </div>
                                    )}
                                </div>

                                {(formData.rubrics || []).length > 0 && (
                                    <div className="mt-4 pt-3 border-t border-gray-200 flex justify-end items-center gap-2">
                                        <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Rubric:</span>
                                        <span className={`text-sm font-black px-3 py-1 rounded-full ${(formData.rubrics || []).reduce((sum, r) => sum + r.marks, 0) === formData.marks
                                                ? 'bg-green-100 text-green-700'
                                                : 'bg-amber-100 text-amber-700'
                                            }`}>
                                            {formatMark((formData.rubrics || []).reduce((sum, r) => sum + r.marks, 0))} / {formData.marks}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="p-6 bg-gray-50 border-t border-gray-100 flex justify-end gap-3 flex-shrink-0">
                            <button
                                onClick={() => setIsFormOpen(false)}
                                className="px-6 py-2 bg-white border border-gray-200 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-100 transition-all shadow-sm"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleSave}
                                disabled={isSaving}
                                className="px-8 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 transition-all shadow-md shadow-blue-100 inline-flex items-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                            >
                                {isSaving && <Loader2 size={16} className="animate-spin" />}
                                <span>{isSaving ? 'Saving...' : 'Save Discourse'}</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div className="space-y-8">
                {sortedMarkKeys.map(markKey => (
                    <div key={markKey} className="space-y-4">
                        <div className="flex items-center gap-4">
                            <h3 className="text-xl font-black text-blue-800 bg-blue-50 px-6 py-2 rounded-2xl border border-blue-100 shadow-sm flex items-center gap-2">
                                <span className="english-font" style={{ fontFamily: "'Times New Roman', serif" }}>{markKey}</span>
                                <span>Marks Category</span>
                            </h3>
                            <div className="h-px flex-1 bg-gradient-to-r from-blue-100 to-transparent"></div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {groupedDiscourses[markKey].map(d => {
                                const totalRubricMarks = d.rubrics?.reduce((sum, r) => sum + r.marks, 0) || 0;
                                return (
                                    <div key={d.id} className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 hover:shadow-xl hover:border-blue-200 transition-all flex flex-col justify-between group">
                                        <div>
                                            <div className="flex justify-between items-start mb-3">
                                                <div className="flex-1">
                                                    <h3 className="font-bold text-gray-900 text-lg leading-tight group-hover:text-blue-700 transition-colors">{renderMixedText(d.name)}</h3>
                                                    <div className="flex items-center flex-nowrap gap-2 mt-2">
                                                        <span className="shrink-0 text-[10px] font-black uppercase tracking-widest bg-blue-50 text-blue-600 px-2 py-1 rounded-lg border border-blue-100">{d.subject}</span>
                                                        {d.cognitiveProcess && (
                                                            <span className="shrink-0 text-[10px] font-black uppercase tracking-widest bg-purple-50 text-purple-600 px-2 py-1 rounded-lg border border-purple-100">{d.cognitiveProcess}</span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex gap-1 -mr-2 -mt-1 shrink-0">
                                                    <button onClick={() => handleEdit(d)} className="p-2 text-blue-600 hover:text-blue-700 hover:bg-blue-50 rounded-xl transition-all" title="Edit Discourse" aria-label="Edit Discourse">
                                                        <Edit2 size={18} />
                                                    </button>
                                                    <button onClick={() => handleDelete(d.id)} className="p-2 text-red-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all" title="Delete Discourse" aria-label="Delete Discourse">
                                                        <Trash2 size={18} />
                                                    </button>
                                                </div>
                                            </div>

                                            {d.aiPrompt && (
                                                <div className="mt-3 pt-3 border-t border-gray-50 space-y-1 bg-indigo-50/20 p-2.5 rounded-xl border border-indigo-100/50 text-left">
                                                    <p className="text-[9px] font-black text-indigo-500 uppercase tracking-widest">AI Answer Prompt</p>
                                                    <p className="text-xs font-bold text-indigo-950/80 leading-relaxed line-clamp-2" title={d.aiPrompt}>
                                                        {d.aiPrompt}
                                                    </p>
                                                </div>
                                            )}

                                            {d.rubrics && d.rubrics.length > 0 && (
                                                <div className="mt-3 pt-3 border-t border-gray-50 space-y-2">
                                                    <p className="text-[10px] font-black text-gray-300 uppercase tracking-widest">Evaluation Criteria (Rubrics)</p>
                                                    <ul className="space-y-1">
                                                        {d.rubrics.slice(0, 5).map((r, i) => (
                                                            <li key={i} className="flex justify-between items-start text-sm text-gray-600 bg-gray-50/50 px-2 py-1 rounded-lg border border-transparent hover:border-gray-100 hover:bg-white transition-all">
                                                                <span className="flex-1 leading-relaxed pr-2">{renderMixedText(r.point)}</span>
                                                                <b className="text-gray-900 english-font bg-white px-2 py-0.5 rounded-md shadow-sm border border-gray-100">{formatMark(r.marks)}</b>
                                                            </li>
                                                        ))}
                                                        {d.rubrics.length > 5 && (
                                                            <li className="text-[11px] italic text-blue-500 font-bold pl-2 flex items-center gap-1">
                                                                <Plus size={10} />
                                                                <span>{d.rubrics.length - 5} More Criteria Defined</span>
                                                            </li>
                                                        )}
                                                    </ul>
                                                </div>
                                            )}
                                        </div>

                                        <div className="mt-1 pt-0 border-t border-gray-50 flex justify-between items-center">
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] font-black text-gray-300 uppercase tracking-widest">Validation:</span>
                                                <div className={`h-2 w-2 rounded-full ${totalRubricMarks === d.marks ? 'bg-green-500' : 'bg-amber-500 animate-pulse'}`}></div>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest mr-1">Total Marks</span>
                                                <span className={`text-sm font-black px-4 py-1.5 rounded-xl border ${totalRubricMarks === d.marks
                                                        ? 'bg-green-50 text-green-700 border-green-100'
                                                        : 'bg-amber-50 text-amber-700 border-amber-100'
                                                    }`}>
                                                    {formatMark(d.marks)}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ))}

                {filteredDiscourses.length === 0 && (
                    <div className="py-32 text-center bg-gray-50/50 rounded-[2.5rem] border-2 border-dashed border-gray-200 flex flex-col items-center justify-center gap-4">
                        <div className="p-4 bg-white rounded-2xl shadow-xl shadow-gray-200/50 text-gray-300">
                            <Search size={48} />
                        </div>
                        <div>
                            <p className="text-xl font-bold text-gray-800">No Discourses Found</p>
                            <p className="text-gray-400 mt-1 italic font-medium">Try adjusting your search or subject filter.</p>
                        </div>
                    </div>
                )}
            </div>
            </div>

            {isDiscoursesOnlyPdfOpen && (
                <div className="fixed inset-0 z-[100] flex flex-col bg-slate-900/80 backdrop-blur-md p-2 md:p-6 overflow-hidden discourse-pdf-modal-container">
                    <style>{`
                        @page {
                            size: A6 portrait;
                            margin: 0mm;
                        }
                        @media print {
                            .no-print { display: none !important; }
                            html, body, #root, main, .discourse-pdf-modal-container, .discourse-pdf-scroll-area {
                                position: static !important;
                                inset: auto !important;
                                background: white !important;
                                padding: 0 !important;
                                margin: 0 !important;
                                overflow: visible !important;
                                width: 100% !important;
                                height: auto !important;
                                display: block !important;
                                box-shadow: none !important;
                                border: none !important;
                            }
                            .printable-pdf-document {
                                position: static !important;
                                box-shadow: none !important;
                                border: none !important;
                                width: 100% !important;
                                max-width: 100% !important;
                                padding: 0 !important;
                                margin: 0 !important;
                                display: block !important;
                            }
                            .avoid-break { page-break-inside: avoid !important; break-inside: avoid !important; }
                            .subject-page-break { page-break-before: always; break-before: page; }
                        }
                    `}</style>

                    <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-900 text-white px-6 py-4 rounded-t-2xl flex flex-wrap justify-between items-center gap-4 no-print border-b border-emerald-400/20 shadow-xl shrink-0">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-xl bg-emerald-400/15 border border-emerald-300/20 shadow-inner">
                                <FileText className="text-emerald-300" size={24} />
                            </div>
                            <div>
                                <h3 className="text-lg font-black tracking-wide">Discourses Only PDF</h3>
                                <p className="text-xs text-emerald-100/80">Tamil AT / Tamil BT வடிவங்கள் மட்டும் • மதிப்பெண் வாரியாக • நேரடி PDF பதிவிறக்கம்</p>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 flex-wrap">
                            <div className="flex items-center gap-2 bg-white/10 backdrop-blur px-3 py-2 rounded-xl border border-white/15 shadow-sm">
                                <span className="text-xs font-bold text-emerald-100">Subject</span>
                                <select
                                    className="bg-slate-900/60 text-white font-bold text-xs px-2 py-1 rounded-lg outline-none border border-emerald-300/20 cursor-pointer"
                                    value={discoursesOnlyPdfFilter}
                                    onChange={e => setDiscoursesOnlyPdfFilter(e.target.value as any)}
                                >
                                    <option value="ALL">ALL (Tamil AT & Tamil BT)</option>
                                    <option value={SubjectType.TAMIL_AT}>Tamil AT Only</option>
                                    <option value={SubjectType.TAMIL_BT}>Tamil BT Only</option>
                                </select>
                            </div>

                            <button
                                onClick={handleDownloadListPdf}
                                disabled={isDownloadingPdf === 'list'}
                                className="group relative overflow-hidden bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 disabled:opacity-70 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-xl flex items-center gap-2 font-black text-sm shadow-lg shadow-emerald-900/30 transition-all cursor-pointer border border-white/20"
                            >
                                <span className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                                {isDownloadingPdf === 'list' ? <Loader2 size={18} className="animate-spin relative" /> : <Download size={18} className="relative" />}
                                <span className="relative">{isDownloadingPdf === 'list' ? 'PDF உருவாகிறது...' : 'Download PDF'}</span>
                            </button>

                            <button
                                onClick={() => window.print()}
                                className="bg-white/10 hover:bg-white/15 text-emerald-50 px-4 py-2.5 rounded-xl flex items-center gap-2 font-bold text-sm border border-white/15 transition-all cursor-pointer"
                                title="Browser print dialog (optional)"
                            >
                                <Printer size={16} /> Print
                            </button>

                            <button
                                onClick={() => setIsDiscoursesOnlyPdfOpen(false)}
                                className="p-2 text-emerald-100/80 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer border border-transparent hover:border-white/10"
                                title="Close"
                            >
                                <X size={20} />
                            </button>
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto bg-[radial-gradient(circle_at_top,_#d1fae5_0%,_#e2e8f0_35%,_#cbd5e1_100%)] p-3 md:p-6 rounded-b-2xl discourse-pdf-scroll-area">
                        <div ref={listPdfRef} data-pdf-target="list" className="printable-pdf-document max-w-[105mm] mx-auto space-y-5 text-slate-900">
                            {[SubjectType.TAMIL_AT, SubjectType.TAMIL_BT]
                                .filter(s => discoursesOnlyPdfFilter === 'ALL' || discoursesOnlyPdfFilter === s)
                                .map((subj, subjIdx) => {
                                    const subjDiscourses = discourses.filter(d => d.subject === subj);
                                    if (subjDiscourses.length === 0) return null;

                                    const grouped = subjDiscourses.reduce((groups, d) => {
                                        const markKey = d.marks;
                                        if (!groups[markKey]) groups[markKey] = [];
                                        groups[markKey].push(d);
                                        return groups;
                                    }, {} as Record<number, Discourse[]>);

                                    const sortedMarks = Object.keys(grouped).map(Number).sort((a, b) => a - b);
                                    sortedMarks.forEach(key => {
                                        grouped[key].sort((a, b) => a.name.localeCompare(b.name, 'ta'));
                                    });

                                    const isAT = subj === SubjectType.TAMIL_AT;
                                    const subjLabel = isAT ? 'Tamil AT - வடிவங்கள்' : 'Tamil BT - வடிவங்கள்';
                                    const heroGrad = isAT ? 'from-slate-900 via-emerald-900 to-teal-800' : 'from-slate-900 via-indigo-900 to-cyan-800';
                                    const accentBar = isAT ? 'from-amber-400 via-emerald-400 to-teal-400' : 'from-amber-400 via-cyan-400 to-indigo-400';
                                    const stripBg = isAT ? 'bg-emerald-500' : 'bg-indigo-500';
                                    const badgeCls = isAT ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200';
                                    const cardBorder = isAT ? 'border-emerald-100' : 'border-indigo-100';

                                    let runningNo = 0;

                                    return (
                                        <div
                                            key={subj}
                                            data-subject-page
                                            data-subject-page-idx={subjIdx}
                                            className={`${subjIdx > 0 ? 'subject-page-break' : ''} bg-white rounded-2xl shadow-2xl border ${cardBorder} overflow-hidden relative`}
                                        >
                                            {/* Subtle Dot-Grid Pattern */}
                                            <div
                                                className="pointer-events-none absolute inset-0 opacity-[0.28]"
                                                style={{
                                                    backgroundImage: 'radial-gradient(#94a3b8 0.8px, transparent 0.8px)',
                                                    backgroundSize: '12px 12px'
                                                }}
                                            />

                                            {/* Edge-to-Edge Top Banner Header */}
                                            <div className={`relative w-full overflow-hidden bg-gradient-to-r ${heroGrad} text-white px-3.5 py-2`}>
                                                <div className="absolute -right-6 -top-8 w-24 h-24 rounded-full bg-white/10 blur-xl pointer-events-none" />
                                                <div className={`absolute bottom-0 left-0 right-0 h-[3px] bg-gradient-to-r ${accentBar}`} />
                                                <div className="relative flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <div className="w-6 h-6 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
                                                            <Sparkles size={13} className="text-amber-300" />
                                                        </div>
                                                        <h1
                                                            className="font-black tracking-wide truncate text-white"
                                                            style={{ fontFamily: "'Times New Roman', 'TAU-Paalai', 'Latha', serif", fontSize: '13.5px' }}
                                                        >
                                                            {subjLabel}
                                                        </h1>
                                                    </div>
                                                    <span className="shrink-0 text-[9.5px] font-black px-2 py-0.5 rounded-full bg-white/15 border border-white/25" style={{ fontFamily: "'Times New Roman', serif" }}>
                                                        {subjDiscourses.length}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Compact Single-Column Vertical List */}
                                            <div className="relative pl-6 pr-3 py-2 space-y-1 discourse-page-body">
                                                {sortedMarks.map(markKey => (
                                                    <div key={markKey} className="avoid-break rounded-lg border border-slate-200/85 bg-white/95 p-1 shadow-xs discourse-mark-card">
                                                        <div className="flex items-center gap-1.5 mb-0.5 pb-0.5 border-b border-slate-100">
                                                            <div className={`w-1 h-3 rounded-full ${stripBg}`} />
                                                            <h2
                                                                className="font-black text-slate-800"
                                                                style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Latha', serif", fontSize: '10px' }}
                                                            >
                                                                {markKey} மதிப்பெண் வினா வகைகள்
                                                            </h2>
                                                            <span className={`ml-auto text-[8px] px-1.5 py-0 rounded-full border font-bold ${badgeCls}`} style={{ fontFamily: "'Times New Roman', serif" }}>
                                                                {grouped[markKey].length}
                                                            </span>
                                                        </div>
                                                        <div className="space-y-0.5 discourse-items-list">
                                                            {grouped[markKey].map((d, idx) => {
                                                                runningNo += 1;
                                                                return (
                                                                    <div
                                                                        key={d.id || `${markKey}-${idx}`}
                                                                        className="flex gap-1.5 items-center text-slate-900 bg-slate-50/70 rounded px-1.5 py-[2px] border border-slate-100/80 discourse-item-row"
                                                                        style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Latha', serif", fontSize: '9.8px', lineHeight: '1.22' }}
                                                                    >
                                                                        <span className={`shrink-0 w-3.5 h-3.5 rounded border text-[8px] font-black flex items-center justify-center ${badgeCls}`} style={{ fontFamily: "'Times New Roman', serif" }}>
                                                                            {runningNo.toString().padStart(2, '0')}
                                                                        </span>
                                                                        <span className="min-w-0 font-semibold">{d.name}</span>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>
                    </div>
                </div>
            )}

            {isPdfModalOpen && (
                <div className="fixed inset-0 z-[100] flex flex-col bg-slate-900/80 backdrop-blur-md p-2 md:p-6 overflow-hidden discourse-pdf-modal-container">
                    <style>{`
                        @page {
                            size: A4 portrait;
                            margin: 10mm 12mm 10mm 12mm;
                        }
                        @media print {
                            .no-print {
                                display: none !important;
                            }
                            html, body, #root, main, .discourse-pdf-modal-container, .discourse-pdf-scroll-area {
                                position: static !important;
                                inset: auto !important;
                                background: white !important;
                                padding: 0 !important;
                                margin: 0 !important;
                                overflow: visible !important;
                                width: 100% !important;
                                height: auto !important;
                                display: block !important;
                                box-shadow: none !important;
                                border: none !important;
                            }
                            .printable-pdf-document {
                                position: static !important;
                                box-shadow: none !important;
                                border: none !important;
                                width: 100% !important;
                                max-width: 100% !important;
                                padding: 0 !important;
                                margin: 0 !important;
                                display: block !important;
                            }
                            .avoid-break {
                                page-break-inside: avoid !important;
                                break-inside: avoid !important;
                            }
                            .avoid-break-after, h1, h2, h3, h4, .mark-category-header, .subject-banner {
                                page-break-after: avoid !important;
                                break-after: avoid !important;
                            }
                            table {
                                page-break-inside: auto;
                                border-collapse: collapse !important;
                                width: 100% !important;
                            }
                            tr {
                                page-break-inside: avoid !important;
                                break-inside: avoid !important;
                            }
                            thead {
                                display: table-header-group;
                            }
                        }
                    `}</style>

                    {/* Toolbar Header (no-print) */}
                    <div className="bg-gradient-to-r from-slate-950 via-rose-950 to-orange-900 text-white px-6 py-4 rounded-t-2xl flex flex-wrap justify-between items-center gap-4 no-print border-b border-rose-300/20 shadow-xl shrink-0">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-xl bg-rose-400/15 border border-rose-200/20 shadow-inner">
                                <FileText className="text-rose-200" size={24} />
                            </div>
                            <div>
                                <h3 className="text-lg font-black tracking-wide">Discourses & Value Points Specification PDF</h3>
                                <p className="text-xs text-rose-100/80">Tamil AT & Tamil BT Master Discourses with Rubrics & Value Points • நேரடி பதிவிறக்கம்</p>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 flex-wrap">
                            <div className="flex items-center gap-2 bg-white/10 backdrop-blur px-3 py-2 rounded-xl border border-white/15 shadow-sm">
                                <span className="text-xs font-bold text-rose-100">Filter Subject</span>
                                <select
                                    className="bg-slate-900/60 text-white font-bold text-xs px-2 py-1 rounded-lg outline-none border border-rose-200/20 cursor-pointer"
                                    value={pdfSubjectFilter}
                                    onChange={e => setPdfSubjectFilter(e.target.value as any)}
                                >
                                    <option value="ALL">ALL (Tamil AT & Tamil BT)</option>
                                    <option value={SubjectType.TAMIL_AT}>Tamil AT Only</option>
                                    <option value={SubjectType.TAMIL_BT}>Tamil BT Only</option>
                                </select>
                            </div>

                            <button
                                onClick={handleDownloadSpecPdf}
                                disabled={isDownloadingPdf === 'spec'}
                                className="group relative overflow-hidden bg-gradient-to-r from-rose-500 via-red-500 to-orange-500 hover:from-rose-400 hover:via-red-400 hover:to-orange-400 disabled:opacity-70 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-xl flex items-center gap-2 font-black text-sm shadow-lg shadow-rose-950/30 transition-all cursor-pointer border border-white/20"
                            >
                                <span className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                                {isDownloadingPdf === 'spec' ? <Loader2 size={18} className="animate-spin relative" /> : <Download size={18} className="relative" />}
                                <span className="relative">{isDownloadingPdf === 'spec' ? 'PDF உருவாகிறது...' : 'Download PDF (A4)'}</span>
                            </button>

                            <button
                                onClick={() => window.print()}
                                className="bg-white/10 hover:bg-white/15 text-rose-50 px-4 py-2.5 rounded-xl flex items-center gap-2 font-bold text-sm border border-white/15 transition-all cursor-pointer"
                                title="Browser print dialog (optional)"
                            >
                                <Printer size={16} /> Print
                            </button>

                            <button
                                onClick={() => setIsPdfModalOpen(false)}
                                className="p-2 text-rose-100/80 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer border border-transparent hover:border-white/10"
                                title="Close"
                            >
                                <X size={20} />
                            </button>
                        </div>
                    </div>

                    {/* Scrollable Document Container */}
                    <div className="flex-1 overflow-y-auto bg-[radial-gradient(circle_at_top,_#ffe4e6_0%,_#fde68a_18%,_#e2e8f0_45%,_#cbd5e1_100%)] p-3 md:p-6 rounded-b-2xl discourse-pdf-scroll-area">
                        <div ref={specPdfRef} data-pdf-target="spec" className="printable-pdf-document bg-white p-6 md:p-8 max-w-[210mm] mx-auto shadow-2xl rounded-2xl text-slate-900 border border-rose-100 relative overflow-hidden">
                            <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-rose-500 via-orange-400 to-amber-400" />
                            <div className="absolute -top-16 -right-16 w-40 h-40 rounded-full bg-rose-100 blur-3xl opacity-70 pointer-events-none" />
                            <div className="absolute top-24 -left-10 w-28 h-28 rounded-full bg-amber-100 blur-2xl opacity-70 pointer-events-none" />
                            
                            {/* Document Header */}
                            <div className="text-center border-b-2 border-slate-800 pb-4 mb-5 avoid-break-after relative">
                                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-50 border border-rose-100 text-rose-700 text-[10px] font-black uppercase tracking-[0.2em] mb-3" style={{ fontFamily: "'Times New Roman', serif" }}>
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                                    Tamil Vizuthukal • Specification
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                </div>
                                <h1
                                    className="text-xl md:text-2xl font-black mb-1 text-slate-900 leading-snug"
                                    style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Latha', 'Tamil Sangam MN', serif", fontSize: '16pt' }}
                                >
                                    தமிழ் AT & தமிழ் BT - வினாக்களின் வகைகள் மற்றும் மதிப்பெண் பகிர்வு
                                </h1>
                                <h2
                                    className="text-[11px] font-black text-slate-600 tracking-widest uppercase font-serif"
                                    style={{ fontFamily: "'Times New Roman', serif" }}
                                >
                                    Master Discourses & Evaluation Rubrics (Value Points) Specification
                                </h2>
                                <div
                                    className="flex flex-wrap justify-between items-center gap-2 text-[11px] font-semibold text-slate-600 mt-3 pt-2 border-t border-slate-200"
                                    style={{ fontFamily: "'Times New Roman', serif" }}
                                >
                                    <span className="px-2 py-1 rounded-md bg-slate-50 border border-slate-200">Date Generated: {new Date().toLocaleDateString('en-GB')}</span>
                                    <span className="px-2 py-1 rounded-md bg-rose-50 border border-rose-100 text-rose-700">Subject: {pdfSubjectFilter === 'ALL' ? 'Tamil AT & Tamil BT' : pdfSubjectFilter}</span>
                                    <span className="px-2 py-1 rounded-md bg-amber-50 border border-amber-100 text-amber-700">Tamil Vizuthukal Assessment Engine</span>
                                </div>
                            </div>

                            {/* Render Subjects */}
                            {[SubjectType.TAMIL_AT, SubjectType.TAMIL_BT]
                                .filter(s => pdfSubjectFilter === 'ALL' || pdfSubjectFilter === s)
                                .map(subj => {
                                    const subjDiscourses = discourses.filter(d => d.subject === subj);
                                    if (subjDiscourses.length === 0) return null;

                                    const grouped = subjDiscourses.reduce((groups, d) => {
                                        const markKey = d.marks;
                                        if (!groups[markKey]) groups[markKey] = [];
                                        groups[markKey].push(d);
                                        return groups;
                                    }, {} as Record<number, Discourse[]>);

                                    const sortedMarks = Object.keys(grouped).map(Number).sort((a, b) => a - b);
                                    sortedMarks.forEach(key => {
                                        grouped[key].sort((a, b) => a.name.localeCompare(b.name, 'ta'));
                                    });

                                    return (
                                        <div key={subj} className="mb-6">
                                            {/* Subject Banner */}
                                            <div className="relative overflow-hidden bg-gradient-to-r from-slate-900 via-rose-800 to-amber-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm mb-4 flex justify-between items-center border border-rose-200/30 shadow-md avoid-break-after subject-banner">
                                                <div className="absolute inset-0 opacity-20 bg-[linear-gradient(120deg,transparent_0%,rgba(255,255,255,0.5)_45%,transparent_60%)]" />
                                                <span className="relative" style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Latha', serif", fontSize: '14pt' }}>
                                                    பாடப்பிரிவு: {subj === SubjectType.TAMIL_AT ? 'தமிழ் AT (Tamil AT)' : 'தமிழ் BT (Tamil BT)'}
                                                </span>
                                                <span className="relative text-[11px] uppercase tracking-widest bg-white/15 border border-white/20 px-2.5 py-1 rounded-lg backdrop-blur-sm" style={{ fontFamily: "'Times New Roman', serif" }}>
                                                    {subjDiscourses.length} Discourses
                                                </span>
                                            </div>

                                            {/* Marks Categories */}
                                            {sortedMarks.map(markKey => (
                                                <div key={markKey} className="mb-5 space-y-3">
                                                    <div className="flex items-center gap-2 border-b border-rose-200 pb-1.5 avoid-break-after mark-category-header">
                                                        <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-rose-500 to-amber-500 text-white flex items-center justify-center text-xs font-black shadow-sm" style={{ fontFamily: "'Times New Roman', serif" }}>
                                                            {markKey}
                                                        </div>
                                                        <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                                                            <span style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Latha', serif", fontSize: '13pt' }}>மதிப்பெண் வினா வகைகள்</span>
                                                            <span className="text-[11px] text-rose-700 font-bold px-2 py-0.5 rounded-full bg-rose-50 border border-rose-100" style={{ fontFamily: "'Times New Roman', serif" }}>({markKey} Marks Category)</span>
                                                        </h3>
                                                    </div>

                                                    {grouped[markKey].map((d, dIdx) => {
                                                        const totalRubricMarks = d.rubrics?.reduce((sum, r) => sum + (r.marks || 0), 0) || 0;

                                                        return (
                                                            <div key={d.id || dIdx} className="border border-slate-300 rounded-lg p-2.5 mb-3 avoid-break bg-white shadow-none">
                                                                <div className="flex justify-between items-center bg-slate-100/90 px-3 py-1 rounded border border-slate-200 mb-2 gap-3">
                                                                    <h4
                                                                        className="font-bold text-slate-900 text-sm leading-snug"
                                                                        style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Latha', serif", fontSize: '14px' }}
                                                                    >
                                                                        {dIdx + 1}. {d.name}
                                                                    </h4>
                                                                    <div className="text-right shrink-0 flex items-center gap-1.5">
                                                                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider" style={{ fontFamily: "'Times New Roman', serif" }}>Marks:</span>
                                                                        <span className="text-xs font-black bg-white px-2.5 py-0.5 rounded border border-slate-300 inline-block text-slate-900" style={{ fontFamily: "'Times New Roman', serif" }}>
                                                                            {formatMarkString(d.marks)}
                                                                        </span>
                                                                    </div>
                                                                </div>

                                                                {/* Evaluation Criteria Table */}
                                                                {d.rubrics && d.rubrics.length > 0 ? (
                                                                    <div className="overflow-hidden mt-1">
                                                                        <table className="w-full text-left border-collapse bg-white border border-slate-300 rounded text-xs table-fixed">
                                                                            <thead>
                                                                                <tr className="bg-slate-100 border-b border-slate-300 text-slate-800">
                                                                                    <th className="py-1 px-2 border-r border-slate-300 text-center w-10 font-bold" style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', serif", fontSize: '12px' }}>வ.எண்</th>
                                                                                    <th className="py-1 px-2.5 border-r border-slate-300 font-bold" style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', serif", fontSize: '12px' }}>மதிப்பீட்டுப் புள்ளிகள் (Value Points / Rubric Criteria)</th>
                                                                                    <th className="py-1 px-2 text-center w-24 font-bold" style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', serif", fontSize: '12px' }}>மதிப்பெண்</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {d.rubrics.map((r, rIdx) => (
                                                                                    <tr key={rIdx} className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                                                                                        <td className="py-1 px-2 border-r border-slate-200 text-center font-bold text-slate-600 font-mono text-[11px]" style={{ fontFamily: "'Times New Roman', serif" }}>
                                                                                            {rIdx + 1}
                                                                                        </td>
                                                                                        <td className="py-1 px-2.5 border-r border-slate-200 text-slate-900 leading-snug" style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Latha', serif", fontSize: '14px' }}>
                                                                                            {r.point}
                                                                                        </td>
                                                                                        <td className="py-1 px-2 text-center font-bold font-serif text-slate-900 text-xs" style={{ fontFamily: "'Times New Roman', serif" }}>
                                                                                            {formatMarkString(r.marks)}
                                                                                        </td>
                                                                                    </tr>
                                                                                ))}
                                                                            </tbody>
                                                                            <tfoot>
                                                                                <tr className="bg-slate-50 font-bold border-t border-slate-300">
                                                                                    <td colSpan={2} className="py-1 px-2.5 text-right border-r border-slate-300 text-slate-700" style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', serif", fontSize: '13px' }}>
                                                                                        மொத்த மதிப்பீட்டுப் புள்ளிகள் (Total Rubric Sum):
                                                                                    </td>
                                                                                    <td className={`py-1 px-2 text-center font-serif text-xs font-black ${totalRubricMarks === d.marks ? 'text-green-700 bg-green-50' : 'text-amber-700 bg-amber-50'}`} style={{ fontFamily: "'Times New Roman', serif" }}>
                                                                                        {formatMarkString(totalRubricMarks)} / {formatMarkString(d.marks)}
                                                                                    </td>
                                                                                </tr>
                                                                            </tfoot>
                                                                        </table>
                                                                    </div>
                                                                ) : (
                                                                    <div className="p-2 bg-white border border-dashed border-slate-300 rounded text-center mt-1">
                                                                        <p className="text-[11px] italic text-slate-400" style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', serif" }}>
                                                                            (மதிப்பீட்டுப் புள்ளிகள் எதுவும் சேர்க்கப்படவில்லை - No evaluation value points defined)
                                                                        </p>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ))}
                                        </div>
                                    );
                                })}

                            {/* Document Footer */}
                            <div className="mt-8 pt-4 border-t-2 border-slate-900 flex justify-between items-center text-[11px] text-slate-500" style={{ fontFamily: "'Times New Roman', serif" }}>
                                <span>End of Specification Document</span>
                                <span>Tamil Vizuthukal - Discourse & Rubrics Manager</span>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default AdminDiscourseManager;

