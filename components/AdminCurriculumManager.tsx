import React, { useState, useEffect, useRef } from 'react';
import Swal from 'sweetalert2';
import {
    Trash2, Plus, X, BookOpen, Layers, Search, ChevronRight, ChevronDown, ChevronUp,
    Edit3, Save, CheckCircle2, AlertCircle, PanelLeft, Check, FileText, Sparkles, Filter
} from 'lucide-react';
import {
    ClassLevel, SubjectType, Curriculum, Unit, SubUnit, Lesson, MarkBasedLO, Discourse
} from '../types';
import {
    getCurriculum, saveCurriculum, getDiscourses
} from '../services/db';
import {
    LO_MARK_LEVELS,
    getFormsForMark,
    generateDefaultMarkBasedLosForUnit,
    mergeMarkBasedLos,
    filterMarkBasedLos,
} from '../utils/curriculumLoTemplates';

import { LoadingSkeleton } from './LoadingSkeleton';

const AdminCurriculumManager = () => {
    const [selectedClass, setSelectedClass] = useState<ClassLevel>(ClassLevel._10);
    const [selectedSubject, setSelectedSubject] = useState<SubjectType>(SubjectType.TAMIL_AT);
    const [curriculum, setCurriculum] = useState<Curriculum | null>(null);
    const [loading, setLoading] = useState(true);
    const [activeUnitId, setActiveUnitId] = useState<string | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [justSaved, setJustSaved] = useState(false);

    // Mobile-specific states: Bottom Sheet Editor & Inner Slide-over Unit Drawer
    const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
    const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
    const [expandedSubUnits, setExpandedSubUnits] = useState<Record<string, boolean>>({});
    const [selectedMarkFilter, setSelectedMarkFilter] = useState<number | 'all'>('all');
    const [selectedFormFilter, setSelectedFormFilter] = useState<string>('all');
    const [allDiscourses, setAllDiscourses] = useState<Discourse[]>([]);

    useEffect(() => {
        getDiscourses()
            .then((data) => {
                if (Array.isArray(data)) setAllDiscourses(data);
            })
            .catch(() => {});
    }, []);

    const subjectDiscourses = React.useMemo(() => {
        const bySubj = allDiscourses.filter((d) => d.subject === selectedSubject);
        return bySubj.length > 0 ? bySubj : allDiscourses;
    }, [allDiscourses, selectedSubject]);

    const toggleSubUnitExpanded = (subId: string) => {
        setExpandedSubUnits(prev => ({ ...prev, [subId]: prev[subId] === false ? true : false }));
    };

    const isSubUnitExpanded = (subId: string) => expandedSubUnits[subId] !== false;

    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latestCurriculumRef = useRef<Curriculum | null>(null);

    useEffect(() => {
        latestCurriculumRef.current = curriculum;
    }, [curriculum]);

    useEffect(() => {
        return () => {
            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        };
    }, []);

    useEffect(() => {
        const load = async () => {
            if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
            setLoading(true);
            setHasUnsavedChanges(false);
            setIsMobileSheetOpen(false);
            setIsMobileDrawerOpen(false);
            try {
                const data = await getCurriculum(selectedClass, selectedSubject);
                const curr = data || {
                    id: `curr_${Date.now()}`,
                    name: `${selectedSubject} - ${selectedClass}`,
                    classLevel: selectedClass,
                    subject: selectedSubject,
                    units: []
                };
                setCurriculum(curr);
                latestCurriculumRef.current = curr;
                if (curr.units.length > 0) {
                    setActiveUnitId(curr.units[0].id);
                } else {
                    setActiveUnitId(null);
                }
            } finally {
                setLoading(false);
            }
        };
        load();
    }, [selectedClass, selectedSubject]);

    const activeUnit = curriculum?.units.find(u => u.id === activeUnitId);

    const persistCurriculum = async (curr: Curriculum) => {
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        setIsSaving(true);
        try {
            await saveCurriculum(curr);
            setHasUnsavedChanges(false);
            setJustSaved(true);
            setTimeout(() => setJustSaved(false), 1800);
        } finally {
            setTimeout(() => setIsSaving(false), 300);
        }
    };

    // Immediate save for structural actions or explicit Save button
    const saveCurr = async (curr: Curriculum) => {
        setCurriculum(curr);
        latestCurriculumRef.current = curr;
        await persistCurriculum(curr);
    };

    // Debounced save for typing so mobile keyboards stay lag-free
    const scheduleSave = (curr: Curriculum) => {
        setCurriculum(curr);
        latestCurriculumRef.current = curr;
        setHasUnsavedChanges(true);
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
            if (latestCurriculumRef.current) {
                persistCurriculum(latestCurriculumRef.current);
            }
        }, 700);
    };

    const flushPendingSave = async () => {
        if (hasUnsavedChanges && latestCurriculumRef.current) {
            await persistCurriculum(latestCurriculumRef.current);
        }
    };

    const handleSelectUnit = (unitId: string, openSheet = false) => {
        setActiveUnitId(unitId);
        setIsMobileDrawerOpen(false);
        if (openSheet) {
            setIsMobileSheetOpen(true);
        }
    };

    const handleCloseMobileSheet = async () => {
        await flushPendingSave();
        setIsMobileDrawerOpen(false);
        setIsMobileSheetOpen(false);
    };

    const handleAddUnit = () => {
        if (!curriculum) return;
        const newUnit: Unit = {
            id: Math.random().toString(36).substr(2, 9),
            unitNumber: curriculum.units.length + 1,
            name: 'New Unit',
            subUnits: [],
            learningOutcomes: ''
        };
        const updated = { ...curriculum, units: [...curriculum.units, newUnit] };
        saveCurr(updated);
        setActiveUnitId(newUnit.id);
        setIsMobileDrawerOpen(false);
        setIsMobileSheetOpen(true);
    };

    const updateUnit = (id: string, field: keyof Unit, val: any) => {
        if (!curriculum) return;
        scheduleSave({ ...curriculum, units: curriculum.units.map(u => u.id === id ? { ...u, [field]: val } : u) });
    };

    const addMarkBasedLo = (unitId: string, defaultMarks?: number) => {
        if (!curriculum) return;
        const marks = defaultMarks ?? (selectedMarkFilter === 'all' ? 1 : selectedMarkFilter);
        const validForms = getFormsForMark(marks, subjectDiscourses);
        const defaultForm =
            selectedFormFilter !== 'all' && validForms.includes(selectedFormFilter)
                ? selectedFormFilter
                : validForms[0] || '';
        const newLo: MarkBasedLO = {
            id: `mlo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            marks,
            assessmentType: defaultForm,
            text: '',
        };
        const updated: Curriculum = {
            ...curriculum,
            units: curriculum.units.map(u =>
                u.id === unitId ? { ...u, markBasedLos: [...(u.markBasedLos || []), newLo] } : u
            ),
        };
        saveCurr(updated);
    };

    const updateMarkBasedLo = (unitId: string, loId: string, patch: Partial<MarkBasedLO>, immediate = false) => {
        if (!curriculum) return;
        const updated: Curriculum = {
            ...curriculum,
            units: curriculum.units.map(u =>
                u.id === unitId
                    ? {
                        ...u,
                        markBasedLos: (u.markBasedLos || []).map(lo =>
                            lo.id === loId ? { ...lo, ...patch } : lo
                        ),
                    }
                    : u
            ),
        };
        if (immediate) saveCurr(updated);
        else scheduleSave(updated);
    };

    const removeMarkBasedLo = (unitId: string, loId: string) => {
        if (!curriculum) return;
        const updated: Curriculum = {
            ...curriculum,
            units: curriculum.units.map(u =>
                u.id === unitId
                    ? { ...u, markBasedLos: (u.markBasedLos || []).filter(lo => lo.id !== loId) }
                    : u
            ),
        };
        saveCurr(updated);
    };

    const applyDefaultMarkLosToUnit = (unitId: string) => {
        if (!curriculum) return;
        const updated: Curriculum = {
            ...curriculum,
            units: curriculum.units.map(u => {
                if (u.id !== unitId) return u;
                const generated = generateDefaultMarkBasedLosForUnit(u.name, subjectDiscourses);
                return {
                    ...u,
                    markBasedLos: mergeMarkBasedLos(u.markBasedLos || [], generated),
                };
            }),
        };
        saveCurr(updated);
    };

    const applyDefaultMarkLosToAllUnits = () => {
        if (!curriculum) return;
        const updated: Curriculum = {
            ...curriculum,
            units: curriculum.units.map(u => {
                const generated = generateDefaultMarkBasedLosForUnit(u.name, subjectDiscourses);
                return {
                    ...u,
                    markBasedLos: mergeMarkBasedLos(u.markBasedLos || [], generated),
                };
            }),
        };
        saveCurr(updated);
    };

    const getLessonLoList = (lesson: Lesson): string[] => {
        if (Array.isArray(lesson.learningOutcomeList)) {
            return lesson.learningOutcomeList;
        }
        const raw = (lesson.learningOutcomes || '').trim();
        if (!raw) return [];
        return raw.split(/\r?\n+/).map(line => line.trim()).filter(Boolean);
    };

    const getLessonLoCount = (lesson: Lesson): number =>
        getLessonLoList(lesson).filter(item => item.trim().length > 0).length;

    const getSubUnitLoList = (sub: SubUnit): string[] => {
        if (Array.isArray(sub.learningOutcomeList)) {
            return sub.learningOutcomeList;
        }
        const raw = (sub.learningOutcomes || '').trim();
        if (!raw) return [];
        return raw.split(/\r?\n+/).map(line => line.trim()).filter(Boolean);
    };

    const getSubUnitLoCount = (sub: SubUnit): number => {
        const direct = getSubUnitLoList(sub).filter(item => item.trim().length > 0).length;
        const fromLessons = (sub.lessons || []).reduce((sum, l) => sum + getLessonLoCount(l), 0);
        return direct + fromLessons;
    };

    const addSubUnit = (unitId: string) => {
        if (!curriculum) return;
        const newId = Math.random().toString(36).substr(2, 9);
        setExpandedSubUnits(prev => ({ ...prev, [newId]: true }));
        saveCurr({
            ...curriculum, units: curriculum.units.map(u => u.id === unitId ? {
                ...u, subUnits: [...u.subUnits, { id: newId, name: '', learningOutcomes: '', learningOutcomeList: [], lessons: [] }]
            } : u)
        });
    };

    const updateSubUnit = (unitId: string, sId: string, field: keyof SubUnit, val: any) => {
        if (!curriculum) return;
        scheduleSave({
            ...curriculum, units: curriculum.units.map(u => u.id === unitId ? {
                ...u, subUnits: u.subUnits.map(s => s.id === sId ? { ...s, [field]: val } : s)
            } : u)
        });
    };

    const syncSubUnitOutcomes = (sub: SubUnit, nextDirectList: string[], nextLessons: Lesson[]): string => {
        const directClean = nextDirectList.map(item => item.trim()).filter(Boolean);
        const lessonClean = nextLessons.flatMap(l => getLessonLoList(l).map(item => item.trim()).filter(Boolean));
        return Array.from(new Set([...directClean, ...lessonClean])).join('\n');
    };

    const updateSubUnitLoList = (unitId: string, sId: string, nextList: string[], immediate = false) => {
        if (!curriculum) return;
        const nextCurriculum = {
            ...curriculum,
            units: curriculum.units.map(u => u.id === unitId ? {
                ...u,
                subUnits: u.subUnits.map(s => s.id === sId ? {
                    ...s,
                    learningOutcomeList: nextList,
                    learningOutcomes: syncSubUnitOutcomes(s, nextList, s.lessons || []),
                } : s)
            } : u)
        };
        if (immediate) saveCurr(nextCurriculum);
        else scheduleSave(nextCurriculum);
    };

    const addSubUnitLo = (unitId: string, sId: string) => {
        if (!curriculum) return;
        const unit = curriculum.units.find(u => u.id === unitId);
        const sub = unit?.subUnits.find(s => s.id === sId);
        if (!sub) return;
        const current = getSubUnitLoList(sub);
        updateSubUnitLoList(unitId, sId, [...current, ''], true);
    };

    const removeSubUnitLo = (unitId: string, sId: string, index: number) => {
        if (!curriculum) return;
        const unit = curriculum.units.find(u => u.id === unitId);
        const sub = unit?.subUnits.find(s => s.id === sId);
        if (!sub) return;
        const current = getSubUnitLoList(sub);
        updateSubUnitLoList(unitId, sId, current.filter((_, i) => i !== index), true);
    };

    const addLesson = (unitId: string, sId: string) => {
        if (!curriculum) return;
        const newLesson: Lesson = {
            id: Math.random().toString(36).substr(2, 9),
            name: '',
            learningOutcomes: '',
            learningOutcomeList: [],
        };
        saveCurr({
            ...curriculum,
            units: curriculum.units.map(u => u.id === unitId ? {
                ...u,
                subUnits: u.subUnits.map(s => s.id === sId ? {
                    ...s,
                    lessons: [...(s.lessons || []), newLesson],
                } : s)
            } : u)
        });
    };

    const updateLesson = (unitId: string, sId: string, lId: string, field: keyof Lesson, val: any) => {
        if (!curriculum) return;
        scheduleSave({
            ...curriculum,
            units: curriculum.units.map(u => u.id === unitId ? {
                ...u,
                subUnits: u.subUnits.map(s => s.id === sId ? {
                    ...s,
                    lessons: (s.lessons || []).map(l => l.id === lId ? { ...l, [field]: val } : l),
                } : s)
            } : u)
        });
    };

    const deleteLesson = (unitId: string, sId: string, lId: string) => {
        if (!curriculum) return;
        saveCurr({
            ...curriculum,
            units: curriculum.units.map(u => u.id === unitId ? {
                ...u,
                subUnits: u.subUnits.map(s => {
                    if (s.id !== sId) return s;
                    const nextLessons = (s.lessons || []).filter(l => l.id !== lId);
                    return {
                        ...s,
                        lessons: nextLessons,
                        learningOutcomes: syncSubUnitOutcomes(s, getSubUnitLoList(s), nextLessons),
                    };
                })
            } : u)
        });
    };

    const updateLessonLoList = (unitId: string, sId: string, lId: string, nextList: string[], immediate = false) => {
        if (!curriculum) return;
        const joined = nextList.map(item => item.trim()).filter(Boolean).join('\n');
        const nextCurriculum = {
            ...curriculum,
            units: curriculum.units.map(u => u.id === unitId ? {
                ...u,
                subUnits: u.subUnits.map(s => {
                    if (s.id !== sId) return s;
                    const nextLessons = (s.lessons || []).map(l => l.id === lId ? {
                        ...l,
                        learningOutcomeList: nextList,
                        learningOutcomes: joined,
                    } : l);
                    return {
                        ...s,
                        lessons: nextLessons,
                        learningOutcomes: syncSubUnitOutcomes(s, getSubUnitLoList(s), nextLessons),
                    };
                })
            } : u)
        };
        if (immediate) saveCurr(nextCurriculum);
        else scheduleSave(nextCurriculum);
    };

    const addLessonLo = (unitId: string, sId: string, lId: string) => {
        if (!curriculum) return;
        const sub = curriculum.units.find(u => u.id === unitId)?.subUnits.find(s => s.id === sId);
        const lesson = sub?.lessons?.find(l => l.id === lId);
        if (!lesson) return;
        updateLessonLoList(unitId, sId, lId, [...getLessonLoList(lesson), ''], true);
    };

    const removeLessonLo = (unitId: string, sId: string, lId: string, index: number) => {
        if (!curriculum) return;
        const sub = curriculum.units.find(u => u.id === unitId)?.subUnits.find(s => s.id === sId);
        const lesson = sub?.lessons?.find(l => l.id === lId);
        if (!lesson) return;
        updateLessonLoList(unitId, sId, lId, getLessonLoList(lesson).filter((_, i) => i !== index), true);
    };

    const deleteSubUnit = (unitId: string, sId: string) => {
        if (!curriculum) return;
        const updated = {
            ...curriculum,
            units: curriculum.units.map(u => u.id === unitId ? {
                ...u, subUnits: u.subUnits.filter(s => s.id !== sId)
            } : u)
        };
        saveCurr(updated);
    };

    const deleteUnit = (id: string) => {
        Swal.fire({
            title: "Delete Unit?",
            text: "This will remove all associated subunits and data.",
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#ef4444",
            confirmButtonText: "Yes, delete it"
        }).then(result => {
            if (result.isConfirmed && curriculum) {
                const updatedUnits = curriculum.units.filter(u => u.id !== id);
                saveCurr({ ...curriculum, units: updatedUnits });
                if (activeUnitId === id) {
                    setActiveUnitId(updatedUnits[0]?.id || null);
                    if (updatedUnits.length === 0) {
                        setIsMobileSheetOpen(false);
                    }
                }
            }
        });
    };

    const filteredUnits = curriculum?.units.filter(u =>
        u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.unitNumber.toString().includes(searchTerm)
    ) || [];

    const renderSaveBadge = () => {
        if (isSaving) {
            return (
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-blue-600 animate-pulse bg-blue-50 px-2.5 py-1 rounded-full shrink-0">
                    <Save size={12} /> Saving...
                </span>
            );
        }
        if (justSaved) {
            return (
                <span className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full shrink-0">
                    <CheckCircle2 size={12} /> Saved
                </span>
            );
        }
        if (hasUnsavedChanges) {
            return (
                <span className="flex items-center gap-1 text-[11px] font-bold text-amber-600 bg-amber-50 px-2.5 py-1 rounded-full shrink-0">
                    Unsaved
                </span>
            );
        }
        return null;
    };

    const renderUnitListContent = (onItemSelect: (unitId: string) => void) => (
        <>
            <div className="p-3.5 sm:p-4 border-b border-gray-50 space-y-3">
                <div className="relative">
                    <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        type="text"
                        placeholder="Search units..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-gray-50 border-none rounded-2xl py-2.5 sm:py-3 pl-11 pr-4 text-sm font-medium focus:ring-2 focus:ring-blue-500/10 transition-all"
                    />
                </div>
                <button
                    onClick={handleAddUnit}
                    className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-blue-100 flex items-center justify-center gap-2 transition-all active:scale-95"
                >
                    <Plus size={16} /> Add New Unit
                </button>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
                {loading ? (
                    <LoadingSkeleton count={5} height="60px" />
                ) : filteredUnits.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                        <AlertCircle size={32} className="text-gray-200 mb-2" />
                        <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">No units found</p>
                    </div>
                ) : (
                    filteredUnits.map((u) => (
                        <button
                            key={u.id}
                            onClick={() => onItemSelect(u.id)}
                            className={`
                                w-full flex items-center gap-3.5 p-3.5 sm:p-4 rounded-[1.5rem] transition-all duration-300 group text-left
                                ${activeUnitId === u.id
                                    ? 'bg-blue-50 text-blue-600 shadow-sm ring-1 ring-blue-100'
                                    : 'hover:bg-gray-50 active:bg-gray-100 text-gray-500 hover:text-gray-900'}
                            `}
                        >
                            <span className={`
                                flex-shrink-0 w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm
                                ${activeUnitId === u.id ? 'bg-blue-600 text-white shadow-lg shadow-blue-100' : 'bg-gray-100 text-gray-500 group-hover:bg-white'}
                            `}>
                                {u.unitNumber}
                            </span>
                            <div className="flex-1 overflow-hidden">
                                <p className={`text-sm font-bold truncate ${activeUnitId === u.id ? 'text-blue-900' : 'text-gray-800'} tamil-font`}>
                                    {u.name || 'Untitled Unit'}
                                </p>
                                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                    <span className="text-[10px] font-black uppercase tracking-tighter opacity-60">
                                        {u.subUnits.length} {u.subUnits.length === 1 ? 'Sub Unit' : 'Sub Units'}
                                    </span>
                                    {(() => {
                                        const suCount = u.subUnits.length;
                                        const suWithLo = u.subUnits.filter(s => getSubUnitLoCount(s) > 0).length;
                                        const totalLo = u.subUnits.reduce((sum, s) => sum + getSubUnitLoCount(s), 0);
                                        const hasUnitLo = Boolean((u.learningOutcomes || '').trim());
                                        if (suCount > 0 && suWithLo === suCount) {
                                            return (
                                                <span className="text-[10px] text-emerald-600 font-bold truncate">
                                                    • {totalLo} LOs ({suWithLo}/{suCount} Sub)
                                                </span>
                                            );
                                        }
                                        if (suWithLo > 0) {
                                            return (
                                                <span className="text-[10px] text-amber-600 font-bold truncate">
                                                    • {totalLo} LOs ({suWithLo}/{suCount} Sub)
                                                </span>
                                            );
                                        }
                                        if (hasUnitLo) {
                                            return (
                                                <span className="text-[10px] text-amber-600 font-bold truncate" title="Only unit-level LO is set; sub units have no LOs yet.">
                                                    • Unit LO only (0/{suCount} Sub)
                                                </span>
                                            );
                                        }
                                        return (
                                            <span className="text-[10px] text-gray-400 font-bold truncate">
                                                • No LOs
                                            </span>
                                        );
                                    })()}
                                </div>
                            </div>
                            <ChevronRight size={16} className={`shrink-0 transition-transform duration-300 ${activeUnitId === u.id ? 'translate-x-1 opacity-100' : 'opacity-40 lg:opacity-0'}`} />
                        </button>
                    ))
                )}
            </div>
        </>
    );

    const renderUnitEditorBody = () => {
        if (!activeUnit) {
            return (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
                    <div className="w-20 h-20 bg-blue-50 rounded-[2rem] flex items-center justify-center text-blue-200 mb-6">
                        <BookOpen size={40} />
                    </div>
                    <h3 className="text-xl font-black text-gray-900 mb-2">Select a Unit</h3>
                    <p className="text-gray-400 max-w-xs text-xs font-bold uppercase tracking-widest leading-relaxed">Choose a unit to start designing</p>
                </div>
            );
        }

        return (
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6">
                <div className="max-w-5xl space-y-6 pb-4">
                    {/* Unit Title Card on Mobile */}
                    <div className="lg:hidden bg-gray-50/70 rounded-2xl p-4 border border-gray-100 space-y-1.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-blue-600 uppercase tracking-widest">
                                Unit {activeUnit.unitNumber} Title
                            </span>
                            <button
                                onClick={() => deleteUnit(activeUnit.id)}
                                className="flex items-center gap-1 text-[11px] font-bold text-red-500 hover:bg-red-50 px-2 py-1 rounded-lg transition-colors"
                            >
                                <Trash2 size={13} /> Delete
                            </button>
                        </div>
                        <input
                            type="text"
                            value={activeUnit.name}
                            onChange={(e) => updateUnit(activeUnit.id, 'name', e.target.value)}
                            className="w-full text-lg font-black text-gray-900 bg-white rounded-xl px-3.5 py-2.5 border border-gray-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none tamil-font"
                            placeholder="Enter Unit Name..."
                        />
                    </div>

                    {/* Learning Outcomes */}
                    <section className="space-y-3">
                        <div className="flex items-center gap-3">
                            <div className="w-1.5 h-5 bg-blue-500 rounded-full"></div>
                            <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                <BookOpen size={12} /> Unit Learning Outcomes
                            </h3>
                        </div>
                        <div className="relative group">
                            <textarea
                                className="w-full text-sm sm:text-base border-2 border-gray-100 rounded-[1.5rem] p-4 sm:p-5 bg-gray-50/30 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-50 outline-none resize-none min-h-[120px] transition-all font-medium text-gray-700 leading-relaxed tamil-font"
                                value={activeUnit.learningOutcomes || ''}
                                onChange={(e) => updateUnit(activeUnit.id, 'learningOutcomes', e.target.value)}
                                placeholder="What should students achieve by the end of this unit?"
                            />
                            <Edit3 size={14} className="absolute right-4 sm:right-5 top-4 sm:top-5 text-gray-300 group-focus-within:text-blue-500 transition-colors pointer-events-none" />
                        </div>
                    </section>

                    {/* Mark-Wise Multi-Level Learning Outcomes (1M - 6M) with Filter */}
                    {(() => {
                        const allMarkLos = activeUnit.markBasedLos || [];
                        const availableForms = getFormsForMark(selectedMarkFilter, subjectDiscourses);
                        const filteredMarkLos = filterMarkBasedLos(allMarkLos, selectedMarkFilter, selectedFormFilter);
                        return (
                            <section className="space-y-3 bg-gradient-to-br from-emerald-50/40 via-white to-blue-50/30 rounded-[1.5rem] border-2 border-emerald-100/80 p-4 sm:p-5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-3">
                                        <div className="w-1.5 h-5 bg-emerald-500 rounded-full"></div>
                                        <div>
                                            <h3 className="text-[10px] font-black text-emerald-700 uppercase tracking-widest flex items-center gap-1.5">
                                                <Filter size={12} /> மதிப்பெண் &amp; வடிவம் வாரியான LOs (1, 2, 3, 5, 6 மதிப்பெண்கள்)
                                            </h3>
                                            <p className="text-[11px] text-gray-500 tamil-font mt-0.5">
                                                1M–2M வினா வடிவங்கள் மற்றும் 3M, 5M, 6M கொடுக்கப்பட்ட வடிவங்களின்படி பில்டர் செய்து அமைக்கவும்
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <button
                                            type="button"
                                            onClick={() => applyDefaultMarkLosToUnit(activeUnit.id)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black tracking-wide transition-colors cursor-pointer shadow-sm"
                                            title="இந்த அலகிற்கு 1, 2, 3, 5, 6 மதிப்பெண் வடிவ LOs-களைச் சேர்க்கவும்"
                                        >
                                            <Sparkles size={12} /> இவ்வலகிற்கு LOs அமை
                                        </button>
                                        <button
                                            type="button"
                                            onClick={applyDefaultMarkLosToAllUnits}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-[10px] font-black tracking-wide transition-colors cursor-pointer"
                                            title="அனைத்து அலகுகளுக்கும் 1, 2, 3, 5, 6 மதிப்பெண் வடிவ LOs-களைச் சேர்க்கவும்"
                                        >
                                            அனைத்து அலகுகளுக்கும்
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => addMarkBasedLo(activeUnit.id)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-[10px] font-black tracking-wide transition-colors cursor-pointer"
                                        >
                                            <Plus size={12} /> LO சேர்
                                        </button>
                                    </div>
                                </div>

                                {/* Mark Filter Pills */}
                                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedMarkFilter('all');
                                            setSelectedFormFilter('all');
                                        }}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                            selectedMarkFilter === 'all'
                                                ? 'bg-emerald-600 text-white shadow-sm'
                                                : 'bg-white text-gray-600 border border-gray-200 hover:border-emerald-300'
                                        }`}
                                    >
                                        அனைத்தும் ({allMarkLos.length})
                                    </button>
                                    {LO_MARK_LEVELS.map((m) => {
                                        const count = allMarkLos.filter((lo) => lo.marks === m).length;
                                        const active = selectedMarkFilter === m;
                                        return (
                                            <button
                                                key={m}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMarkFilter(m);
                                                    setSelectedFormFilter('all');
                                                }}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                                    active
                                                        ? 'bg-emerald-600 text-white shadow-sm'
                                                        : 'bg-white text-gray-600 border border-gray-200 hover:border-emerald-300'
                                                }`}
                                            >
                                                {m} மதிப்பெண் ({count})
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Form / Discourse Filter Pills */}
                                {availableForms.length > 0 && (
                                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                        <span className="text-[10px] font-black text-blue-700 uppercase tracking-wider mr-1">
                                            வடிவம்:
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setSelectedFormFilter('all')}
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                                                selectedFormFilter === 'all'
                                                    ? 'bg-blue-600 text-white shadow-xs'
                                                    : 'bg-white text-gray-600 border border-gray-200 hover:border-blue-300'
                                            }`}
                                        >
                                            அனைத்து வடிவங்கள்
                                        </button>
                                        {availableForms.map((formName) => {
                                            const formCount = allMarkLos.filter(
                                                (lo) =>
                                                    (selectedMarkFilter === 'all' || lo.marks === selectedMarkFilter) &&
                                                    (lo.assessmentType || '').trim() === formName
                                            ).length;
                                            const active = selectedFormFilter === formName;
                                            return (
                                                <button
                                                    key={formName}
                                                    type="button"
                                                    onClick={() => setSelectedFormFilter(formName)}
                                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer tamil-font ${
                                                        active
                                                            ? 'bg-blue-600 text-white shadow-xs'
                                                            : 'bg-white text-gray-600 border border-gray-200 hover:border-blue-300'
                                                    }`}
                                                >
                                                    {formName} ({formCount})
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}

                                {/* Filtered Mark-Based LOs List */}
                                {filteredMarkLos.length === 0 ? (
                                    <div className="py-5 px-4 rounded-xl border border-dashed border-emerald-200 bg-white/70 text-center space-y-2">
                                        <p className="text-xs text-gray-500 tamil-font">
                                            {selectedMarkFilter === 'all'
                                                ? 'இந்த அலகிற்கு 1M–6M மதிப்பெண் வாரியான LOs இன்னும் அமைக்கப்படவில்லை.'
                                                : `${selectedMarkFilter} மதிப்பெண்ணிற்கான LOs இந்த அலகில் இல்லை.`}
                                        </p>
                                        <div className="flex items-center justify-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => applyDefaultMarkLosToUnit(activeUnit.id)}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                                            >
                                                <Sparkles size={12} /> 1M–6M LOs தானாக அமைக்கவும்
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => addMarkBasedLo(activeUnit.id)}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                                            >
                                                <Plus size={12} /> புதிய LO சேர்
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {filteredMarkLos.map((lo, idx) => (
                                            <div
                                                key={lo.id}
                                                className="flex flex-col sm:flex-row sm:items-center gap-2 bg-white rounded-xl p-2.5 border border-emerald-100 shadow-xs"
                                            >
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <span className="w-5 text-right text-[10px] font-bold text-emerald-600">
                                                        {idx + 1}.
                                                    </span>
                                                    <select
                                                        value={lo.marks}
                                                        onChange={(e) =>
                                                            updateMarkBasedLo(activeUnit.id, lo.id, { marks: Number(e.target.value) }, true)
                                                        }
                                                        aria-label="Mark Level"
                                                        className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-black cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-200"
                                                    >
                                                        {LO_MARK_LEVELS.map((m) => (
                                                            <option key={m} value={m}>
                                                                {m}M
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <select
                                                        value={lo.assessmentType || ''}
                                                        onChange={(e) =>
                                                            updateMarkBasedLo(activeUnit.id, lo.id, { assessmentType: e.target.value }, true)
                                                        }
                                                        aria-label="Assessment Category"
                                                        className="px-2 py-1 rounded-lg bg-blue-50/70 text-blue-900 border border-blue-100 text-[11px] font-bold cursor-pointer max-w-[210px] truncate tamil-font focus:outline-none focus:ring-2 focus:ring-blue-200"
                                                    >
                                                        <option value="">வடிவம் தேர்வு...</option>
                                                        {Array.from(
                                                            new Set([
                                                                ...getFormsForMark(lo.marks, subjectDiscourses),
                                                                ...(lo.assessmentType ? [lo.assessmentType] : []),
                                                            ])
                                                        ).map((cat) => (
                                                            <option key={cat} value={cat}>
                                                                {cat}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <input
                                                    type="text"
                                                    value={lo.text}
                                                    onChange={(e) =>
                                                        updateMarkBasedLo(activeUnit.id, lo.id, { text: e.target.value }, false)
                                                    }
                                                    placeholder={`${lo.marks} மதிப்பெண் கற்றல் விளைவு (LO)...`}
                                                    className="flex-1 min-w-0 text-xs text-gray-800 bg-gray-50/70 rounded-lg px-2.5 py-1.5 border border-gray-100 focus:border-emerald-300 focus:bg-white focus:ring-2 focus:ring-emerald-100 outline-none tamil-font"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => removeMarkBasedLo(activeUnit.id, lo.id)}
                                                    className="p-1 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors self-end sm:self-center shrink-0 cursor-pointer"
                                                    title="Remove LO"
                                                    aria-label={`Remove Mark LO ${idx + 1}`}
                                                >
                                                    <X size={14} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>
                        );
                    })()}

                    {/* Sub Units, Lessons & LOs */}
                    <section className="space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-3">
                                <div className="w-1.5 h-5 bg-purple-500 rounded-full"></div>
                                <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                    <Layers size={12} /> Sub Units, Lessons &amp; LOs
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => addSubUnit(activeUnit.id)}
                                className="flex items-center gap-1.5 px-3 py-2 min-h-[38px] lg:min-h-0 bg-purple-50 hover:bg-purple-100 active:scale-95 text-purple-600 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer"
                            >
                                <Plus size={13} /> Add Sub Unit
                            </button>
                        </div>

                        <div className="grid grid-cols-1 gap-3">
                            {activeUnit.subUnits.map((sub, sIdx) => {
                                const expanded = isSubUnitExpanded(sub.id);
                                const loList = getSubUnitLoList(sub);
                                const directFilledCount = loList.filter(item => item.trim().length > 0).length;
                                const lessons = sub.lessons || [];
                                const totalSubLoCount = getSubUnitLoCount(sub);
                                return (
                                    <div key={sub.id} className="bg-white rounded-[1.5rem] border-2 border-gray-100 p-3.5 sm:p-4 hover:border-purple-200 hover:shadow-lg hover:shadow-purple-500/5 transition-all group/item flex flex-col gap-3">
                                        <div className="flex items-center gap-2 sm:gap-3">
                                            <button
                                                type="button"
                                                onClick={() => toggleSubUnitExpanded(sub.id)}
                                                className="flex-shrink-0 w-8 h-8 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-600 flex items-center justify-center font-black text-[10px] transition-colors cursor-pointer"
                                                title={expanded ? 'Collapse Sub Unit' : 'Expand Sub Unit'}
                                                aria-label={expanded ? 'Collapse Sub Unit' : 'Expand Sub Unit'}
                                            >
                                                {(sIdx + 1).toString().padStart(2, '0')}
                                            </button>
                                            <input
                                                type="text"
                                                value={sub.name}
                                                onChange={(e) => updateSubUnit(activeUnit.id, sub.id, 'name', e.target.value)}
                                                className="flex-1 min-w-0 text-sm sm:text-base font-bold text-gray-900 bg-transparent border-none focus:ring-0 p-0 tamil-font"
                                                placeholder="Sub Unit Title..."
                                            />
                                            <span className={`hidden sm:inline-flex shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${totalSubLoCount > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                                                {totalSubLoCount} LOs{lessons.length > 0 ? ` · ${lessons.length} Lessons` : ''}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => toggleSubUnitExpanded(sub.id)}
                                                className="p-2 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded-xl transition-colors shrink-0 cursor-pointer"
                                                aria-label="Toggle Sub Unit"
                                            >
                                                {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => deleteSubUnit(activeUnit.id, sub.id)}
                                                className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-xl transition-colors opacity-100 lg:opacity-0 lg:group-hover/item:opacity-100 shrink-0 cursor-pointer"
                                                title="Remove Sub Unit"
                                            >
                                                <X size={16} />
                                            </button>
                                        </div>

                                        {sub.loSource && (
                                            <div className="text-[10px] text-slate-500 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-100 inline-flex items-center gap-1.5 w-fit max-w-full">
                                                <FileText size={11} className="shrink-0 text-slate-400" />
                                                <span className="truncate">Source: {sub.loSource}</span>
                                            </div>
                                        )}

                                        {expanded && (
                                            <div className="space-y-4 pt-1 border-t border-gray-50">
                                                {/* Sub Unit Direct LOs */}
                                                <div className="space-y-2">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-[10px] font-black uppercase tracking-widest text-purple-600/80">
                                                            Sub Unit LOs ({directFilledCount})
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => addSubUnitLo(activeUnit.id, sub.id)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] lg:min-h-0 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer"
                                                        >
                                                            <Plus size={12} /> Add LO
                                                        </button>
                                                    </div>
                                                    {loList.length === 0 ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => addSubUnitLo(activeUnit.id, sub.id)}
                                                            className="w-full py-2.5 px-3 rounded-xl border border-dashed border-gray-200 hover:border-purple-300 hover:bg-purple-50/40 text-left text-xs text-gray-400 font-medium transition-colors cursor-pointer"
                                                        >
                                                            No sub unit LOs added yet. Click &ldquo;+ Add LO&rdquo; to add from the teacher handbook.
                                                        </button>
                                                    ) : (
                                                        <div className="space-y-1">
                                                            {loList.map((loText, loIdx) => (
                                                                <div key={`${sub.id}-lo-${loIdx}`} className="flex items-center gap-1.5">
                                                                    <span className="shrink-0 w-4 text-right text-[10px] font-bold text-purple-500">
                                                                        {loIdx + 1}.
                                                                    </span>
                                                                    <input
                                                                        type="text"
                                                                        value={loText}
                                                                        onChange={(e) => {
                                                                            const next = loList.map((entry, idx) => idx === loIdx ? e.target.value : entry);
                                                                            updateSubUnitLoList(activeUnit.id, sub.id, next, false);
                                                                        }}
                                                                        className="flex-1 min-w-0 text-[11px] sm:text-xs text-gray-800 bg-gray-50/70 rounded-lg px-2.5 py-1.5 border border-gray-100 focus:border-purple-300 focus:bg-white focus:ring-2 focus:ring-purple-100 outline-none transition-all tamil-font leading-snug"
                                                                        placeholder={`LO ${loIdx + 1} (சுருக்கமாக)...`}
                                                                    />
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => removeSubUnitLo(activeUnit.id, sub.id, loIdx)}
                                                                        className="p-1 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors shrink-0 cursor-pointer"
                                                                        title="Remove LO"
                                                                        aria-label={`Remove LO ${loIdx + 1}`}
                                                                    >
                                                                        <X size={13} />
                                                                    </button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Lessons under Sub Unit */}
                                                <div className="space-y-2.5 pl-2 sm:pl-3 border-l-2 border-indigo-100">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600/80 flex items-center gap-1.5">
                                                            <BookOpen size={11} /> Lessons ({lessons.length})
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => addLesson(activeUnit.id, sub.id)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] lg:min-h-0 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer"
                                                        >
                                                            <Plus size={12} /> Add Lesson
                                                        </button>
                                                    </div>

                                                    {lessons.length === 0 ? (
                                                        <p className="text-[11px] text-gray-400 italic px-1">
                                                            No lessons added under this sub unit yet.
                                                        </p>
                                                    ) : (
                                                        <div className="space-y-2.5">
                                                            {lessons.map((lesson, lIdx) => {
                                                                const lessonLos = getLessonLoList(lesson);
                                                                const lessonFilled = lessonLos.filter(x => x.trim().length > 0).length;
                                                                return (
                                                                    <div key={lesson.id} className="rounded-xl border border-indigo-100/80 bg-indigo-50/30 p-3 space-y-2">
                                                                        <div className="flex items-center gap-2">
                                                                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 font-black text-[10px]">
                                                                                L{lIdx + 1}
                                                                            </span>
                                                                            <input
                                                                                type="text"
                                                                                value={lesson.name}
                                                                                onChange={(e) => updateLesson(activeUnit.id, sub.id, lesson.id, 'name', e.target.value)}
                                                                                className="flex-1 min-w-0 text-xs sm:text-sm font-bold text-slate-800 bg-transparent border-none focus:ring-0 p-0 tamil-font"
                                                                                placeholder="Lesson Title..."
                                                                            />
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => addLessonLo(activeUnit.id, sub.id, lesson.id)}
                                                                                className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer"
                                                                                title="Add LO to Lesson"
                                                                            >
                                                                                <Plus size={11} /> LO ({lessonFilled})
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => deleteLesson(activeUnit.id, sub.id, lesson.id)}
                                                                                className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg shrink-0 cursor-pointer"
                                                                                title="Remove Lesson"
                                                                            >
                                                                                <X size={14} />
                                                                            </button>
                                                                        </div>
                                                                        {lessonLos.length > 0 && (
                                                                            <div className="space-y-1">
                                                                                {lessonLos.map((loText, loIdx) => (
                                                                                    <div key={`${lesson.id}-lo-${loIdx}`} className="flex items-center gap-1.5">
                                                                                        <span className="shrink-0 w-4 text-right text-[10px] font-bold text-indigo-500">
                                                                                            {loIdx + 1}.
                                                                                        </span>
                                                                                        <input
                                                                                            type="text"
                                                                                            value={loText}
                                                                                            onChange={(e) => {
                                                                                                const next = lessonLos.map((entry, idx) => idx === loIdx ? e.target.value : entry);
                                                                                                updateLessonLoList(activeUnit.id, sub.id, lesson.id, next, false);
                                                                                            }}
                                                                                            className="flex-1 min-w-0 text-[11px] sm:text-xs text-gray-800 bg-white rounded-md px-2 py-1 border border-indigo-100 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100 outline-none tamil-font leading-snug"
                                                                                            placeholder={`Lesson LO ${loIdx + 1}...`}
                                                                                        />
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => removeLessonLo(activeUnit.id, sub.id, lesson.id, loIdx)}
                                                                                            className="p-1 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md shrink-0 cursor-pointer"
                                                                                            title="Remove Lesson LO"
                                                                                        >
                                                                                            <X size={12} />
                                                                                        </button>
                                                                                    </div>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {activeUnit.subUnits.length === 0 && (
                                <div
                                    onClick={() => addSubUnit(activeUnit.id)}
                                    className="py-10 border-2 border-dashed border-gray-200 rounded-[1.5rem] flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-gray-50 hover:border-purple-200 transition-all group"
                                >
                                    <div className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center text-gray-400 group-hover:text-purple-500 transition-colors">
                                        <Plus size={18} />
                                    </div>
                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">No sub units yet. Tap to add.</p>
                                </div>
                            )}
                        </div>
                    </section>
                </div>
            </div>
        );
    };

    return (
        <div className="flex flex-col h-[calc(100dvh-110px)] lg:h-[calc(100vh-120px)] animate-in fade-in duration-500 relative">
            {/* Header Area */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4 mb-4 lg:mb-6">
                <div className="flex items-start sm:items-center justify-between gap-2">
                    <div>
                        <h2 className="text-xl sm:text-2xl lg:text-3xl font-black text-gray-900 tracking-tight flex flex-wrap items-center gap-2.5">
                            Curriculum Designer
                            {renderSaveBadge()}
                        </h2>
                        <p className="text-[11px] sm:text-xs font-bold text-gray-400 uppercase tracking-widest mt-0.5 sm:mt-1">Structure & Learning Outcomes</p>
                    </div>
                </div>

                {/* Class & Subject Selectors */}
                <div className="grid grid-cols-2 lg:flex items-center gap-2 lg:gap-3 bg-white p-1.5 rounded-2xl shadow-sm border border-gray-100">
                    <div className="flex items-center justify-center px-3 py-2 lg:py-1.5 bg-gray-50 rounded-xl">
                        <select
                            value={selectedClass}
                            onChange={(e) => {
                                const val = e.target.value;
                                setSelectedClass(isNaN(parseInt(val)) ? val as ClassLevel : parseInt(val) as ClassLevel);
                            }}
                            className="w-full bg-transparent border-none focus:ring-0 text-xs font-black text-gray-700 cursor-pointer uppercase tracking-wider"
                        >
                            {Object.values(ClassLevel)
                                .filter(v => typeof v === 'number')
                                .map(v => <option key={v} value={v}>{`Class ${v}`}</option>)
                            }
                        </select>
                    </div>
                    <div className="hidden lg:block w-px h-6 bg-gray-100"></div>
                    <div className="flex items-center justify-center px-3 py-2 lg:py-1.5 bg-gray-50 rounded-xl">
                        <select
                            value={selectedSubject}
                            onChange={(e) => setSelectedSubject(e.target.value as SubjectType)}
                            className="w-full bg-transparent border-none focus:ring-0 text-xs font-black text-gray-700 cursor-pointer uppercase tracking-wider"
                        >
                            {Object.values(SubjectType).map(v => <option key={v} value={v}>{v}</option>)}
                        </select>
                    </div>
                </div>

                {/* Mobile Quick-Jump Unit Dropdown + Open Editor Bar */}
                {!loading && curriculum && curriculum.units.length > 0 && (
                    <div className="flex lg:hidden items-center gap-1.5 bg-white p-1 rounded-xl border border-gray-100 shadow-sm">
                        <div className="flex-1 flex items-center gap-1.5 bg-blue-50/70 px-2 py-1 rounded-lg min-w-0">
                            <BookOpen size={13} className="text-blue-600 shrink-0" />
                            <select
                                value={activeUnitId || ''}
                                onChange={(e) => handleSelectUnit(e.target.value, true)}
                                className="w-full !h-6 !min-h-0 !py-0 !px-0 bg-transparent border-none focus:ring-0 text-[11px] font-bold text-blue-900 truncate tamil-font leading-tight"
                            >
                                {curriculum.units.map(u => (
                                    <option key={u.id} value={u.id}>
                                        {`Unit ${u.unitNumber}: ${u.name || 'Untitled Unit'}`}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <button
                            onClick={() => activeUnitId && setIsMobileSheetOpen(true)}
                            className="px-2.5 py-1 h-7 bg-blue-600 text-white rounded-lg text-[11px] font-black uppercase tracking-wider shrink-0 active:scale-95 transition-transform"
                        >
                            Edit
                        </button>
                    </div>
                )}
            </div>

            {/* Main Split Area (Desktop: 2-column | Mobile: Full-screen Native Unit List) */}
            <div className="flex-1 flex gap-6 overflow-hidden min-h-0">
                {/* Unit List (Desktop Sidebar & Mobile Full-Screen Master List) */}
                <div className="w-full lg:w-80 flex flex-col bg-white rounded-[1.75rem] lg:rounded-[2.5rem] border border-gray-100 shadow-sm overflow-hidden">
                    {renderUnitListContent((unitId) => {
                        const isMobile = window.innerWidth < 1024;
                        handleSelectUnit(unitId, isMobile);
                    })}
                </div>

                {/* Desktop Main Content Area */}
                <div className="hidden lg:flex flex-1 flex-col bg-white rounded-[2.5rem] border border-gray-100 shadow-sm overflow-hidden">
                    {activeUnit ? (
                        <div className="flex flex-col h-full">
                            {/* Desktop Content Header */}
                            <div className="px-8 py-6 border-b border-gray-50 flex items-center justify-between bg-white sticky top-0 z-10">
                                <div className="flex items-center gap-4 flex-1 min-w-0">
                                    <div className="w-12 h-12 bg-blue-50 rounded-2xl flex items-center justify-center text-blue-600 font-black text-xl shrink-0">
                                        {activeUnit.unitNumber}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <input
                                            type="text"
                                            value={activeUnit.name}
                                            onChange={(e) => updateUnit(activeUnit.id, 'name', e.target.value)}
                                            className="w-full text-2xl font-black text-gray-900 bg-transparent border-none focus:ring-0 p-0 tamil-font"
                                            placeholder="Enter Unit Name..."
                                        />
                                        <p className="text-[10px] font-black text-blue-500 uppercase tracking-[0.2em] mt-1">Editing Curriculum Unit</p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <button
                                        onClick={() => flushPendingSave()}
                                        disabled={!hasUnsavedChanges && !isSaving}
                                        className={`flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all ${
                                            hasUnsavedChanges
                                                ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-md shadow-blue-100'
                                                : 'bg-gray-50 text-gray-400 cursor-default'
                                        }`}
                                    >
                                        <Save size={15} /> Save
                                    </button>
                                    <button
                                        onClick={() => deleteUnit(activeUnit.id)}
                                        className="p-3 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-2xl transition-all"
                                        title="Delete Unit"
                                    >
                                        <Trash2 size={20} />
                                    </button>
                                </div>
                            </div>

                            {renderUnitEditorBody()}
                        </div>
                    ) : (
                        renderUnitEditorBody()
                    )}
                </div>
            </div>

            {/* Mobile Full-Height Native Bottom Sheet Editor + Inner Slide-over Unit Drawer */}
            {isMobileSheetOpen && (
                <div
                    className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-slate-900/45 backdrop-blur-[2px] animate-in fade-in duration-200"
                    onClick={handleCloseMobileSheet}
                >
                    <div
                        className="relative w-full h-[94dvh] bg-white rounded-t-[2rem] shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-bottom duration-300"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Native Drag Handle */}
                        <div className="flex justify-center pt-2.5 pb-1 bg-white shrink-0">
                            <div className="w-10 h-1.5 rounded-full bg-gray-200" />
                        </div>

                        {/* Bottom Sheet Sticky Header */}
                        <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between gap-2 bg-white shrink-0">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                                <button
                                    onClick={() => setIsMobileDrawerOpen(true)}
                                    className="p-2.5 bg-gray-100 hover:bg-gray-200 active:scale-95 text-gray-700 rounded-xl transition-all shrink-0"
                                    title="Open Unit List Drawer"
                                    aria-label="Open Unit List Drawer"
                                >
                                    <PanelLeft size={18} />
                                </button>

                                {/* Unit Switcher Dropdown inside Sheet */}
                                {curriculum && curriculum.units.length > 0 && (
                                    <div className="flex-1 min-w-0 bg-blue-50/80 rounded-lg px-2 py-1 flex items-center gap-1.5">
                                        <span className="w-4 h-4 rounded bg-blue-600 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                                            {activeUnit?.unitNumber || '-'}
                                        </span>
                                        <select
                                            value={activeUnitId || ''}
                                            onChange={(e) => handleSelectUnit(e.target.value, true)}
                                            className="w-full !h-6 !min-h-0 !py-0 !px-0 bg-transparent border-none focus:ring-0 text-[11px] font-bold text-blue-950 truncate tamil-font leading-tight"
                                        >
                                            {curriculum.units.map(u => (
                                                <option key={u.id} value={u.id}>
                                                    {`Unit ${u.unitNumber}: ${u.name || 'Untitled Unit'}`}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                                {renderSaveBadge()}
                                <button
                                    onClick={handleCloseMobileSheet}
                                    className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl transition-colors"
                                    aria-label="Close Editor"
                                >
                                    <ChevronDown size={22} />
                                </button>
                            </div>
                        </div>

                        {/* Scrollable Editor Content */}
                        {renderUnitEditorBody()}

                        {/* Sticky Native Bottom Action Bar */}
                        <div className="px-4 py-3 border-t border-gray-100 bg-white/95 backdrop-blur flex items-center justify-between gap-3 shrink-0">
                            <button
                                onClick={handleCloseMobileSheet}
                                className="px-4 py-3 rounded-2xl bg-gray-100 text-gray-700 text-xs font-black uppercase tracking-wider active:scale-95 transition-transform"
                            >
                                Close
                            </button>
                            <button
                                onClick={async () => {
                                    await flushPendingSave();
                                    setIsMobileDrawerOpen(false);
                                    setIsMobileSheetOpen(false);
                                }}
                                disabled={isSaving}
                                className="flex-1 py-3 px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-black uppercase tracking-widest shadow-lg shadow-blue-200 flex items-center justify-center gap-2 transition-all"
                            >
                                <Check size={16} />
                                {isSaving ? 'Saving...' : hasUnsavedChanges ? 'Save & Done' : 'Done'}
                            </button>
                        </div>

                        {/* Inner Slide-over Unit Sidebar Drawer (opens inside the sheet) */}
                        {isMobileDrawerOpen && (
                            <div
                                className="absolute inset-0 z-20 bg-slate-900/35 backdrop-blur-[1px] flex animate-in fade-in duration-200"
                                onClick={() => setIsMobileDrawerOpen(false)}
                            >
                                <aside
                                    className="w-[82%] max-w-xs h-full bg-white shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-left duration-200"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <div className="px-4 py-3.5 border-b border-gray-100 flex items-center justify-between">
                                        <div>
                                            <h3 className="text-sm font-black text-gray-900">All Units</h3>
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                                                {curriculum?.units.length || 0} Units Available
                                            </p>
                                        </div>
                                        <button
                                            onClick={() => setIsMobileDrawerOpen(false)}
                                            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-xl"
                                            aria-label="Close Drawer"
                                        >
                                            <X size={18} />
                                        </button>
                                    </div>
                                    {renderUnitListContent((unitId) => handleSelectUnit(unitId, true))}
                                </aside>
                            </div>
                        )}
                    </div>
                </div>
            )}

            <style>{`
                .custom-scrollbar::-webkit-scrollbar { width: 6px; }
                .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
                .custom-scrollbar::-webkit-scrollbar-thumb { background: #f1f5f9; border-radius: 20px; }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #e2e8f0; }

                .tamil-font {
                    font-family: 'TAU-Paalai', 'Noto Serif Tamil', serif;
                    line-height: 1.5;
                }
            `}</style>
        </div>
    );
};

export default AdminCurriculumManager;
