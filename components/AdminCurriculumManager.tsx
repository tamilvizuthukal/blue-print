import React, { useState, useEffect, useRef } from 'react';
import Swal from 'sweetalert2';
import {
    Trash2, Plus, X, BookOpen, Layers, Search, ChevronRight, ChevronDown,
    Edit3, Save, CheckCircle2, AlertCircle, PanelLeft, Check
} from 'lucide-react';
import {
    ClassLevel, SubjectType, Curriculum, Unit, SubUnit
} from '../types';
import {
    getCurriculum, saveCurriculum
} from '../services/db';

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

    const addSubUnit = (unitId: string) => {
        if (!curriculum) return;
        saveCurr({
            ...curriculum, units: curriculum.units.map(u => u.id === unitId ? {
                ...u, subUnits: [...u.subUnits, { id: Math.random().toString(36).substr(2, 9), name: '', learningOutcomes: '' }]
            } : u)
        });
    };

    const updateSubUnit = (unitId: string, sId: string, field: keyof SubUnit, val: string) => {
        if (!curriculum) return;
        scheduleSave({
            ...curriculum, units: curriculum.units.map(u => u.id === unitId ? {
                ...u, subUnits: u.subUnits.map(s => s.id === sId ? { ...s, [field]: val } : s)
            } : u)
        });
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
                                <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-[10px] font-black uppercase tracking-tighter opacity-60">
                                        {u.subUnits.length} Chapters
                                    </span>
                                    {u.learningOutcomes && (
                                        <span className="text-[10px] text-emerald-600 font-bold truncate">
                                            • LO added
                                        </span>
                                    )}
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

                    {/* Chapters / Subunits */}
                    <section className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-3">
                                <div className="w-1.5 h-5 bg-purple-500 rounded-full"></div>
                                <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                    <Layers size={12} /> Chapters & Detailed LOs
                                </h3>
                            </div>
                            <button 
                                onClick={() => addSubUnit(activeUnit.id)}
                                className="flex items-center gap-1.5 px-3 py-2 bg-purple-50 hover:bg-purple-100 active:scale-95 text-purple-600 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all"
                            >
                                <Plus size={13} /> Add Chapter
                            </button>
                        </div>

                        <div className="grid grid-cols-1 gap-3">
                            {activeUnit.subUnits.map((sub, sIdx) => (
                                <div key={sub.id} className="bg-white rounded-[1.5rem] border-2 border-gray-100 p-3.5 sm:p-4 hover:border-purple-200 hover:shadow-lg hover:shadow-purple-500/5 transition-all group/item flex flex-col gap-3">
                                    <div className="flex items-center gap-2.5 sm:gap-3">
                                        <span className="flex-shrink-0 w-7 h-7 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center font-black text-[10px]">
                                            {(sIdx + 1).toString().padStart(2, '0')}
                                        </span>
                                        <input 
                                            type="text"
                                            value={sub.name}
                                            onChange={(e) => updateSubUnit(activeUnit.id, sub.id, 'name', e.target.value)}
                                            className="flex-1 min-w-0 text-sm sm:text-base font-bold text-gray-900 bg-transparent border-none focus:ring-0 p-0 tamil-font"
                                            placeholder="Chapter Title..."
                                        />
                                        <button 
                                            onClick={() => deleteSubUnit(activeUnit.id, sub.id)}
                                            className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-xl transition-colors opacity-100 lg:opacity-0 lg:group-hover/item:opacity-100 shrink-0"
                                            title="Remove Chapter"
                                        >
                                            <X size={16} />
                                        </button>
                                    </div>
                                    <textarea 
                                        value={sub.learningOutcomes || ''}
                                        onChange={(e) => updateSubUnit(activeUnit.id, sub.id, 'learningOutcomes', e.target.value)}
                                        className="w-full text-xs sm:text-sm text-gray-600 bg-gray-50/60 rounded-xl p-3 border border-transparent focus:border-purple-200 focus:bg-white focus:ring-2 focus:ring-purple-100 outline-none transition-all tamil-font resize-none min-h-[68px]"
                                        placeholder="Learning outcomes specific to this chapter..."
                                    />
                                </div>
                            ))}
                            
                            {activeUnit.subUnits.length === 0 && (
                                <div 
                                    onClick={() => addSubUnit(activeUnit.id)}
                                    className="py-10 border-2 border-dashed border-gray-200 rounded-[1.5rem] flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-gray-50 hover:border-purple-200 transition-all group"
                                >
                                    <div className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center text-gray-400 group-hover:text-purple-500 transition-colors">
                                        <Plus size={18} />
                                    </div>
                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">No chapters yet. Tap to add.</p>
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
