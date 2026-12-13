import React, { useState, useEffect } from 'react';
import Swal from 'sweetalert2';
import {
    Trash2, Plus, Save, Settings2, Percent, CheckCircle, Sparkles
} from 'lucide-react';
import {
    ClassLevel, SubjectType, ExamTerm, ExamConfiguration, Curriculum, UnitWeightage, ManagedExam
} from '../types';
import {
    getExamConfigs, saveExamConfigs, getCurriculum, getManagedExams
} from '../services/db';

import { LoadingSkeleton } from './LoadingSkeleton';

const normalizeClassLevel = (value: unknown) => value === 'SSLC'
    ? 'SSLC'
    : Number.isFinite(Number(value)) ? String(Number(value)) : String(value ?? '').trim();

const isSameExamConfigScope = (config: ExamConfiguration, cls: ClassLevel, subject: SubjectType, term: ExamTerm) =>
    normalizeClassLevel(config.classLevel) === normalizeClassLevel(cls) &&
    String(config.subject).trim() === String(subject).trim() &&
    String(config.term).trim() === String(term).trim();

const CARD_ACCENTS = [
    { bar: 'from-blue-500 to-indigo-500', badge: 'bg-blue-600 text-white shadow-blue-200', fill: 'bg-blue-500', glow: 'hover:border-blue-300 hover:shadow-blue-100/60' },
    { bar: 'from-violet-500 to-purple-500', badge: 'bg-violet-600 text-white shadow-violet-200', fill: 'bg-violet-500', glow: 'hover:border-violet-300 hover:shadow-violet-100/60' },
    { bar: 'from-emerald-500 to-teal-500', badge: 'bg-emerald-600 text-white shadow-emerald-200', fill: 'bg-emerald-500', glow: 'hover:border-emerald-300 hover:shadow-emerald-100/60' },
    { bar: 'from-amber-500 to-orange-500', badge: 'bg-amber-500 text-white shadow-amber-200', fill: 'bg-amber-500', glow: 'hover:border-amber-300 hover:shadow-amber-100/60' },
    { bar: 'from-cyan-500 to-sky-500', badge: 'bg-cyan-600 text-white shadow-cyan-200', fill: 'bg-cyan-500', glow: 'hover:border-cyan-300 hover:shadow-cyan-100/60' },
];

const AdminExamConfigManager = () => {
    const [configs, setConfigs] = useState<ExamConfiguration[]>([]);
    const [selectedClass, setSelectedClass] = useState<ClassLevel>(ClassLevel._10);
    const [selectedSubject, setSelectedSubject] = useState<SubjectType>(SubjectType.TAMIL_AT);
    const [selectedTerm, setSelectedTerm] = useState<ExamTerm>(ExamTerm.FIRST);
    const [currentConfig, setCurrentConfig] = useState<ExamConfiguration | null>(null);
    const [curriculum, setCurriculum] = useState<Curriculum | null>(null);
    const [loading, setLoading] = useState(true);
    const [inputDrafts, setInputDrafts] = useState<Record<string, string>>({});
    const [managedExams, setManagedExams] = useState<ManagedExam[]>([]);

    const activeTermOptions = React.useMemo(() => {
        const allTerms = [
            ...Object.values(ExamTerm),
            ...managedExams.map(e => e.examTerm as ExamTerm).filter(Boolean),
        ];
        return Array.from(new Set(allTerms));
    }, [managedExams]);

    useEffect(() => {
        if (activeTermOptions.length > 0 && !activeTermOptions.includes(selectedTerm)) {
            setSelectedTerm(activeTermOptions[0]);
        }
    }, [activeTermOptions, selectedTerm]);

    const roundPct = (val: number) => Math.round(val * 100) / 100;

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            try {
                const [data, exams] = await Promise.all([
                    getExamConfigs(),
                    getManagedExams().catch(() => [])
                ]);
                setConfigs(data);
                setManagedExams(exams || []);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, []);

    useEffect(() => {
        const load = async () => {
            const cur = await getCurriculum(selectedClass, selectedSubject);
            setCurriculum(cur || null);
        };
        load();
    }, [selectedClass, selectedSubject]);

    useEffect(() => {
        const matching = configs.filter(c => isSameExamConfigScope(c, selectedClass, selectedSubject, selectedTerm));
        const found = matching[matching.length - 1];
        setInputDrafts({});
        if (found) {
            setCurrentConfig({ ...found });
        } else {
            setCurrentConfig({
                id: `temp-${Date.now()}`,
                classLevel: selectedClass,
                subject: selectedSubject,
                term: selectedTerm,
                weightages: []
            });
        }
    }, [selectedClass, selectedSubject, selectedTerm, configs]);

    const handleSave = async () => {
        if (!currentConfig) return;
        const totalPercent = roundPct(currentConfig.weightages.reduce((sum, w) => sum + (Number(w.percentage) || 0), 0));
        if (Math.abs(totalPercent - 100) > 0.01) {
            Swal.fire("Validation Error", "Total weightage must be exactly 100%", "warning");
            return;
        }
        for (const w of currentConfig.weightages) {
            const pct = roundPct(Number(w.percentage) || 0);
            const minP = w.minPercentage !== undefined ? roundPct(Number(w.minPercentage)) : 0;
            const maxP = w.maxPercentage !== undefined ? roundPct(Number(w.maxPercentage)) : 100;
            if (minP < 0 || maxP > 100 || minP > maxP) {
                Swal.fire("Validation Error", `Unit ${w.unitNumber}: Min (${minP}%) - Max (${maxP}%) வரம்பு தவறானது.`, "warning");
                return;
            }
            if (pct < minP - 0.01 || pct > maxP + 0.01) {
                Swal.fire("Validation Error", `Unit ${w.unitNumber}: ${pct}% என்பது Min (${minP}%) - Max (${maxP}%) வரம்பிற்குள் இருக்க வேண்டும்.`, "warning");
                return;
            }
        }

        const cleanedWeightages = currentConfig.weightages.map(w => ({
            unitNumber: Number(w.unitNumber),
            percentage: roundPct(Number(w.percentage) || 0),
            ...(w.minPercentage !== undefined ? { minPercentage: roundPct(Number(w.minPercentage)) } : {}),
            ...(w.maxPercentage !== undefined ? { maxPercentage: roundPct(Number(w.maxPercentage)) } : {}),
        }));

        const matching = configs.filter(c => isSameExamConfigScope(c, currentConfig.classLevel, currentConfig.subject, currentConfig.term));
        const existing = matching[matching.length - 1];
        const configToSave = { ...currentConfig, weightages: cleanedWeightages, id: existing?.id || Math.random().toString(36).substr(2, 9) };
        const newConfigs = configs.filter(c => !isSameExamConfigScope(c, currentConfig.classLevel, currentConfig.subject, currentConfig.term));
        newConfigs.push(configToSave);
        setConfigs(newConfigs);
        await saveExamConfigs(newConfigs);
        Swal.fire("Saved", "Configuration Saved!", "success");
    };

    const addWeightage = () => {
        if (!currentConfig) return;
        setCurrentConfig({ ...currentConfig, weightages: [...currentConfig.weightages, { unitNumber: currentConfig.weightages.length + 1, percentage: 0 }] });
    };

    const updateWeightage = (idx: number, field: keyof UnitWeightage, val: number | undefined) => {
        if (!currentConfig) return;
        const newW = [...currentConfig.weightages];
        newW[idx] = { ...newW[idx], [field]: val };
        setCurrentConfig({ ...currentConfig, weightages: newW });
    };

    const handleNumericDraftChange = (idx: number, field: 'unitNumber' | 'percentage' | 'minPercentage' | 'maxPercentage', rawValue: string) => {
        const draftKey = `${idx}-${field}`;
        setInputDrafts(prev => ({ ...prev, [draftKey]: rawValue }));

        if (rawValue.trim() === '') {
            updateWeightage(idx, field, field === 'minPercentage' || field === 'maxPercentage' ? undefined : 0);
            return;
        }
        const parsed = field === 'unitNumber' ? parseInt(rawValue, 10) : parseFloat(rawValue);
        if (Number.isFinite(parsed)) {
            const clamped = field === 'unitNumber'
                ? Math.max(1, parsed)
                : roundPct(Math.max(0, Math.min(100, parsed)));
            updateWeightage(idx, field, clamped);
        }
    };

    const getInputDisplayValue = (idx: number, field: 'unitNumber' | 'percentage' | 'minPercentage' | 'maxPercentage', modelVal: number | undefined): string => {
        const draftKey = `${idx}-${field}`;
        if (draftKey in inputDrafts) return inputDrafts[draftKey];
        if (modelVal === undefined || Number.isNaN(modelVal)) return '';
        return String(modelVal);
    };

    const clearInputDraft = (idx: number, field: 'unitNumber' | 'percentage' | 'minPercentage' | 'maxPercentage') => {
        const draftKey = `${idx}-${field}`;
        setInputDrafts(prev => {
            if (!(draftKey in prev)) return prev;
            const next = { ...prev };
            delete next[draftKey];
            return next;
        });
    };

    const removeWeightage = (idx: number) => {
        if (!currentConfig) return;
        setInputDrafts({});
        const newW = currentConfig.weightages.filter((_, i) => i !== idx);
        setCurrentConfig({ ...currentConfig, weightages: newW });
    };

    const totalPercent = roundPct(currentConfig?.weightages.reduce((sum, w) => sum + (Number(w.percentage) || 0), 0) || 0);
    const isBalanced = Math.abs(totalPercent - 100) <= 0.01;

    return (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-12">
            {/* Compact Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100">
                <div>
                    <h2 className="text-xl sm:text-2xl font-black text-gray-900 font-display tracking-tight flex items-center gap-2">
                        Exam Weightage
                        <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 border border-indigo-100">
                            Blueprint
                        </span>
                    </h2>
                    <p className="text-xs text-gray-400 font-medium">Define unit mark distribution per term</p>
                </div>
                <div className={`px-3 py-1.5 rounded-xl font-black text-xs border flex items-center gap-1.5 transition-all font-['Times_New_Roman'] ${isBalanced ? 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-sm' : 'bg-red-50 text-red-600 border-red-200'}`}>
                    <Percent size={13} />
                    Total: {totalPercent}%
                </div>
            </div>

            {/* Compact Single-Row Selection Controls (Class, Subject, Exam in one row on all screens) */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-1.5 sm:p-2 grid grid-cols-3 gap-1.5 sm:gap-2 items-center">
                <div className="bg-slate-50/80 hover:bg-blue-50/50 rounded-lg px-2 sm:px-2.5 py-1 transition-colors border border-transparent hover:border-blue-100 min-w-0">
                    <label className="text-[9px] font-black text-gray-400 uppercase tracking-wider block leading-none mb-0.5">Class</label>
                    <select 
                        value={selectedClass} 
                        onChange={(e) => setSelectedClass(parseInt(e.target.value, 10) as ClassLevel)} 
                        className="w-full !h-6 !min-h-0 !py-0 !px-0 bg-transparent border-none font-bold text-xs sm:text-sm text-gray-800 outline-none cursor-pointer truncate font-['Times_New_Roman'] leading-tight"
                    >
                        {Object.values(ClassLevel).filter(v => typeof v === 'number').map(v => <option key={v} value={v}>Class {v}</option>)}
                    </select>
                </div>

                <div className="bg-slate-50/80 hover:bg-blue-50/50 rounded-lg px-2 sm:px-2.5 py-1 transition-colors border border-transparent hover:border-blue-100 min-w-0">
                    <label className="text-[9px] font-black text-gray-400 uppercase tracking-wider block leading-none mb-0.5">Subject</label>
                    <select 
                        value={selectedSubject} 
                        onChange={(e) => setSelectedSubject(e.target.value as SubjectType)} 
                        className="w-full !h-6 !min-h-0 !py-0 !px-0 bg-transparent border-none font-bold text-xs sm:text-sm text-gray-800 outline-none cursor-pointer truncate font-['TAU-Paalai'] leading-tight"
                    >
                        {Object.values(SubjectType).map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                </div>

                <div className="bg-slate-50/80 hover:bg-blue-50/50 rounded-lg px-2 sm:px-2.5 py-1 transition-colors border border-transparent hover:border-blue-100 min-w-0">
                    <label className="text-[9px] font-black text-gray-400 uppercase tracking-wider block leading-none mb-0.5">Exam</label>
                    <select 
                        value={selectedTerm} 
                        onChange={(e) => setSelectedTerm(e.target.value as ExamTerm)} 
                        className="w-full !h-6 !min-h-0 !py-0 !px-0 bg-transparent border-none font-bold text-xs sm:text-sm text-gray-800 outline-none cursor-pointer truncate leading-tight"
                    >
                        {activeTermOptions.map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                </div>
            </div>

            {/* Main Configuration Card */}
            <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                {loading ? (
                    <div className="p-5">
                        <LoadingSkeleton count={4} height="64px" />
                    </div>
                ) : (
                    <>
                        {/* Compact Sub-header with Progress Meter */}
                        <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-gradient-to-r from-slate-50/90 via-white to-blue-50/40">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                    <div className="p-2 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-200/70">
                                        <Settings2 size={16} />
                                    </div>
                                    <div>
                                        <h3 className="font-bold text-sm text-gray-800 font-display leading-tight">Unit Weightage Allocation</h3>
                                        <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">
                                            {currentConfig?.weightages.length || 0} Units Configured
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={addWeightage}
                                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white border border-blue-100 text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95"
                                >
                                    <Plus size={14} /> Add Unit
                                </button>
                            </div>
                            {/* Overall 100% Allocation Bar */}
                            <div className="mt-3 h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                                <div 
                                    className={`h-full transition-all duration-500 rounded-full ${isBalanced ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : totalPercent > 100 ? 'bg-red-500' : 'bg-gradient-to-r from-blue-500 to-indigo-500'}`}
                                    style={{ width: `${Math.min(totalPercent, 100)}%` }}
                                />
                            </div>
                        </div>

                        <div className="p-3.5 sm:p-5">
                            {currentConfig?.weightages.length === 0 ? (
                                <div className="text-center py-10 bg-gray-50/60 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center gap-3 group">
                                    <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-gray-300 group-hover:scale-110 group-hover:text-blue-500 transition-all shadow-sm">
                                        <Sparkles size={22} />
                                    </div>
                                    <div>
                                        <p className="font-bold text-sm text-gray-600">No unit rules defined</p>
                                        <p className="text-[11px] text-gray-400 mt-0.5">Tap "Add Unit" to allocate weightage.</p>
                                    </div>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
                                    {currentConfig?.weightages.map((w, idx) => {
                                        const unitInfo = curriculum?.units.find(u => u.unitNumber === w.unitNumber);
                                        const accent = CARD_ACCENTS[idx % CARD_ACCENTS.length];
                                        const pct = Math.max(0, Math.min(100, Number(w.percentage) || 0));

                                        return (
                                            <div 
                                                key={idx} 
                                                className={`relative overflow-hidden rounded-2xl border border-gray-100 bg-white p-3 sm:p-3.5 shadow-sm hover:shadow-md transition-all duration-300 group ${accent.glow}`}
                                            >
                                                {/* Subtle Decorative Dot-Grid & Radial Glow Pattern */}
                                                <div 
                                                    className="pointer-events-none absolute inset-0 opacity-[0.35]"
                                                    style={{
                                                        backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
                                                        backgroundSize: '14px 14px'
                                                    }}
                                                />
                                                <div className={`pointer-events-none absolute -right-8 -top-8 w-24 h-24 rounded-full bg-gradient-to-br ${accent.bar} opacity-[0.08] blur-xl`} />

                                                {/* Left Accent Strip */}
                                                <div className={`absolute left-0 top-0 bottom-0 w-1 bg-gradient-to-b ${accent.bar}`} />

                                                <div className="relative flex items-center gap-2.5 sm:gap-3 pl-1.5">
                                                    {/* Compact Unit Number Pill */}
                                                    <div className={`w-9 h-9 rounded-lg flex flex-col items-center justify-center shrink-0 shadow-sm ${accent.badge}`}>
                                                        <span className="text-[7px] font-black uppercase tracking-wider opacity-80 leading-none">Unit</span>
                                                        <input
                                                            type="number"
                                                            value={getInputDisplayValue(idx, 'unitNumber', w.unitNumber)}
                                                            onChange={(e) => handleNumericDraftChange(idx, 'unitNumber', e.target.value)}
                                                            onBlur={() => clearInputDraft(idx, 'unitNumber')}
                                                            className="bg-transparent w-full !h-4 !min-h-0 !p-0 text-center outline-none font-black text-xs leading-tight font-['Times_New_Roman'] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                        />
                                                    </div>

                                                    {/* Unit Title & Progress */}
                                                    <div className="flex-1 min-w-0">
                                                        <p className="font-bold text-gray-800 text-xs sm:text-sm truncate font-['TAU-Paalai']">
                                                            {unitInfo?.name || `Custom Unit ${w.unitNumber}`}
                                                        </p>
                                                        <div className="mt-1.5 flex items-center gap-2">
                                                            <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                                                <div 
                                                                    className={`h-full rounded-full transition-all duration-300 ${accent.fill}`}
                                                                    style={{ width: `${pct}%` }}
                                                                />
                                                            </div>
                                                            <span className="text-[10px] font-bold text-gray-400 font-['Times_New_Roman'] shrink-0">
                                                                {pct}%
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {/* Right Side: Compact % Input + Red Delete Button */}
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <div className="flex items-center bg-white/90 border border-gray-200 rounded-md px-1.5 py-0 h-6 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-100 transition-all">
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                max="100"
                                                                step="any"
                                                                placeholder="0"
                                                                className="bg-transparent !w-7 !h-4 !min-h-0 !p-0 text-center font-black text-[11px] text-gray-800 outline-none font-['Times_New_Roman'] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                                value={getInputDisplayValue(idx, 'percentage', w.percentage)}
                                                                onChange={(e) => handleNumericDraftChange(idx, 'percentage', e.target.value)}
                                                                onBlur={() => clearInputDraft(idx, 'percentage')}
                                                                aria-label={`Unit ${w.unitNumber} Percentage`}
                                                            />
                                                            <span className="font-black text-gray-400 text-[10px] select-none">%</span>
                                                        </div>

                                                        <button
                                                            onClick={() => removeWeightage(idx)}
                                                            className="w-6 h-6 flex items-center justify-center rounded-md bg-red-50 text-red-500 border border-red-100 hover:bg-red-500 hover:text-white hover:border-red-500 active:scale-95 transition-all shrink-0"
                                                            title="Delete Rule"
                                                            aria-label="Delete Rule"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Bottom Row: Compact Min / Max Range */}
                                                <div className="mt-2 pt-1.5 border-t border-gray-100 pl-1.5 flex items-center gap-1.5 text-[10px] text-gray-500">
                                                    <span className="font-semibold">Min:</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="100"
                                                        step="any"
                                                        placeholder="0"
                                                        value={getInputDisplayValue(idx, 'minPercentage', w.minPercentage)}
                                                        onChange={(e) => handleNumericDraftChange(idx, 'minPercentage', e.target.value)}
                                                        onBlur={() => clearInputDraft(idx, 'minPercentage')}
                                                        className="!w-9 !h-5 !min-h-0 !py-0 !px-1 rounded border border-gray-200 bg-white/90 text-center font-bold text-[11px] text-gray-700 outline-none focus:border-blue-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                        aria-label={`Unit ${w.unitNumber} Min Percentage`}
                                                    />
                                                    <span>%</span>
                                                    <span className="font-semibold ml-1">Max:</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="100"
                                                        step="any"
                                                        placeholder="100"
                                                        value={getInputDisplayValue(idx, 'maxPercentage', w.maxPercentage)}
                                                        onChange={(e) => handleNumericDraftChange(idx, 'maxPercentage', e.target.value)}
                                                        onBlur={() => clearInputDraft(idx, 'maxPercentage')}
                                                        className="!w-9 !h-5 !min-h-0 !py-0 !px-1 rounded border border-gray-200 bg-white/90 text-center font-bold text-[11px] text-gray-700 outline-none focus:border-blue-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                        aria-label={`Unit ${w.unitNumber} Max Percentage`}
                                                    />
                                                    <span>%</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Compact Footer Save Bar */}
                            <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-3">
                                <div className="flex items-center gap-2">
                                    {isBalanced ? (
                                        <span className="inline-flex items-center gap-1.5 text-emerald-600 text-[11px] font-bold uppercase tracking-wider bg-emerald-50 px-3 py-1 rounded-full">
                                            <CheckCircle size={13} /> Ready to Save (100%)
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1.5 text-red-500 text-[11px] font-bold uppercase tracking-wider bg-red-50 px-3 py-1 rounded-full">
                                            Total must equal 100% ({100 - totalPercent > 0 ? `${100 - totalPercent}% left` : `${totalPercent - 100}% over`})
                                        </span>
                                    )}
                                </div>

                                <button
                                    onClick={handleSave}
                                    className="w-full sm:w-auto px-6 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-bold text-sm rounded-xl shadow-lg shadow-blue-100 hover:from-blue-700 hover:to-indigo-700 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-35 disabled:grayscale disabled:pointer-events-none"
                                    disabled={!isBalanced}
                                >
                                    <Save size={16} />
                                    Save Configuration
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default AdminExamConfigManager;
