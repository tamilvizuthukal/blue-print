import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, RotateCcw, Save, Scale, AlertTriangle, ArrowRight } from 'lucide-react';
import { Blueprint, Curriculum, QuestionPaperType, UnitWeightage } from '../types';
import { getDB, getTermConfiguration } from '../services/db';
import { allocateWithRoundedFallback, computeRoundedUnitTargets } from '../utils/exactWeightageAllocator';
import { normalizeWeightagePct, validateUnitWeightages } from '../utils/weightageValidation';

interface WeightageConfigViewProps {
    blueprint: Blueprint;
    curriculum: Curriculum;
    paperType?: QuestionPaperType;
    isSaving?: boolean;
    readOnly?: boolean;
    onSaveWeightages: (weightages: UnitWeightage[], shouldRegenerate: boolean) => Promise<void>;
    onBack?: () => void;
}

const normalizePct = (val: number) => Math.round(val * 100) / 100;

export const WeightageConfigView: React.FC<WeightageConfigViewProps> = ({
    blueprint,
    curriculum,
    paperType,
    isSaving = false,
    readOnly = false,
    onSaveWeightages,
    onBack
}) => {
    const db = getDB();

    const adminExamConfig = useMemo(() => {
        if (!db?.examConfigs) return undefined;
        const normClass = (v: unknown) => {
            if (v === 'SSLC') return 'SSLC';
            const n = Number(v);
            return Number.isFinite(n) ? String(n) : String(v ?? '').trim();
        };
        const matches = db.examConfigs.filter(
            c =>
                normClass(c.classLevel) === normClass(blueprint.classLevel) &&
                String(c.subject).trim() === String(curriculum.subject).trim() &&
                String(c.term).trim() === String(blueprint.examTerm).trim()
        );
        return matches[matches.length - 1];
    }, [db, blueprint.classLevel, curriculum.subject, blueprint.examTerm]);

    const adminDefaults = useMemo<UnitWeightage[]>(() => {
        const raw = db
            ? getTermConfiguration(db, blueprint.examTerm, curriculum.subject, curriculum.classLevel)
            : [];
        return curriculum.units.map(unit => {
            const found = raw.find(w => w.u === unit.unitNumber);
            return {
                unitNumber: unit.unitNumber,
                percentage: found ? normalizePct(found.w * 100) : 0,
                preferredMarks: [],
                preferredSubUnitMarks: {},
            };
        });
    }, [db, blueprint.examTerm, curriculum.subject, curriculum.classLevel, curriculum.units]);

    const preferenceMarksList = useMemo(() => {
        if (paperType?.sections && paperType.sections.length > 0) {
            return Array.from(
                new Set(paperType.sections.map(s => Number(s.marks)).filter(m => Number.isFinite(m) && m > 0))
            ).sort((a, b) => a - b);
        }
        return [1, 2, 3, 5, 6];
    }, [paperType]);

    const currentEffective = useMemo<UnitWeightage[]>(() => {
        const allowedSet = new Set(preferenceMarksList);
        const buildSavedSubPrefs = (saved?: UnitWeightage): Record<string, number[]> => {
            if (!saved?.preferredSubUnitMarks || Object.keys(saved.preferredSubUnitMarks).length === 0) {
                return {};
            }
            const cleaned: Record<string, number[]> = {};
            for (const [suId, marks] of Object.entries(saved.preferredSubUnitMarks)) {
                const valid = Array.isArray(marks)
                    ? marks.map(Number).filter(n => Number.isFinite(n) && n > 0 && allowedSet.has(n))
                    : [];
                if (valid.length > 0) cleaned[suId] = Array.from(new Set(valid)).sort((a, b) => a - b);
            }
            return cleaned;
        };

        if (blueprint.weightages && blueprint.weightages.length > 0) {
            const savedMapped = curriculum.units.map(unit => {
                const found = blueprint.weightages!.find(w => Number(w.unitNumber) === unit.unitNumber);
                const subPrefs = buildSavedSubPrefs(found);
                const unionMarks = Object.values(subPrefs).flat().sort((a, b) => a - b);
                return {
                    unitNumber: unit.unitNumber,
                    percentage: found ? normalizePct(Number(found.percentage)) : 0,
                    preferredMarks: unionMarks,
                    preferredSubUnitMarks: subPrefs,
                };
            });
            if (adminExamConfig?.weightages && adminDefaults.some(d => d.percentage > 0)) {
                const savedValid = validateUnitWeightages({
                    classLevel: blueprint.classLevel,
                    subject: curriculum.subject,
                    examTerm: blueprint.examTerm,
                    units: curriculum.units,
                    weightages: savedMapped,
                    adminWeightages: adminExamConfig.weightages,
                });
                if (!savedValid.ok) {
                    const adminValid = validateUnitWeightages({
                        classLevel: blueprint.classLevel,
                        subject: curriculum.subject,
                        examTerm: blueprint.examTerm,
                        units: curriculum.units,
                        weightages: adminDefaults,
                        adminWeightages: adminExamConfig.weightages,
                    });
                    if (adminValid.ok) return adminDefaults;
                }
            }
            return savedMapped;
        }
        return adminDefaults;
    }, [blueprint.weightages, blueprint.classLevel, blueprint.examTerm, curriculum.subject, curriculum.units, adminDefaults, adminExamConfig, preferenceMarksList]);

    const [draft, setDraft] = useState<UnitWeightage[]>(currentEffective);
    const [pctDrafts, setPctDrafts] = useState<Record<number, string>>({});
    const [errorMsg, setErrorMsg] = useState<string>('');

    useEffect(() => {
        setDraft(currentEffective);
        setPctDrafts({});
        setErrorMsg('');
    }, [blueprint.id, currentEffective]);

    const ruleValidation = useMemo(
        () =>
            validateUnitWeightages({
                classLevel: blueprint.classLevel,
                subject: curriculum.subject,
                examTerm: blueprint.examTerm,
                units: curriculum.units,
                weightages: draft,
                adminWeightages: adminExamConfig?.weightages,
            }),
        [blueprint.classLevel, curriculum.subject, blueprint.examTerm, curriculum.units, draft, adminExamConfig]
    );

    const totalPercentage = ruleValidation.totalPercentage;
    const isTotalValid = Math.abs(totalPercentage - 100) <= 0.01;

    const serializeSubPrefs = (map?: Record<string, number[]>) => {
        if (!map) return '';
        return Object.keys(map)
            .sort()
            .map(k => `${k}:${[...(map[k] || [])].sort((a, b) => a - b).join('+')}`)
            .filter(s => !s.endsWith(':'))
            .join('|');
    };

    const hasChangedFromEffective = useMemo(() => {
        if (!blueprint.weightages || blueprint.weightages.length === 0) return true;
        return draft.some(d => {
            const prev = blueprint.weightages!.find(e => Number(e.unitNumber) === d.unitNumber);
            if (Math.abs((Number(d.percentage) || 0) - (prev ? Number(prev.percentage) : 0)) > 0.001) return true;
            const dPref = [...(d.preferredMarks || [])].sort((a, b) => a - b).join(',');
            const pPref = [...(prev?.preferredMarks || [])].sort((a, b) => a - b).join(',');
            if (dPref !== pPref) return true;
            return serializeSubPrefs(d.preferredSubUnitMarks) !== serializeSubPrefs(prev?.preferredSubUnitMarks);
        });
    }, [draft, blueprint.weightages]);

    const unitMaxMarkMap = useMemo(() => {
        const map: Record<number, number> = {};
        const positive = draft.filter(w => Number(w.percentage) > 0);
        if (positive.length > 0 && blueprint.totalMarks > 0) {
            const targets = computeRoundedUnitTargets(
                blueprint.totalMarks,
                positive.map(w => ({
                    id: String(w.unitNumber),
                    fraction: Number(w.percentage) / 100,
                }))
            );
            targets.forEach(t => {
                map[Number(t.id)] = t.maxAllowed;
            });
        }
        curriculum.units.forEach(u => {
            if (!(u.unitNumber in map)) {
                const entry = draft.find(w => w.unitNumber === u.unitNumber);
                const pct = entry ? Number(entry.percentage) || 0 : 0;
                map[u.unitNumber] = Math.round((blueprint.totalMarks * pct) / 100);
            }
        });
        return map;
    }, [draft, blueprint.totalMarks, curriculum.units]);

    const globalSelectedMarkCounts = useMemo(() => {
        const counts: Record<number, number> = {};
        for (const item of draft) {
            for (const marks of Object.values(item.preferredSubUnitMarks || {})) {
                for (const m of marks) {
                    const num = Number(m);
                    if (Number.isFinite(num) && num > 0) {
                        counts[num] = (counts[num] || 0) + 1;
                    }
                }
            }
        }
        return counts;
    }, [draft]);

    const sectionCountByMark = useMemo(() => {
        const map: Record<number, number> = {};
        for (const s of paperType?.sections || []) {
            map[s.marks] = (map[s.marks] || 0) + (Number(s.count) || 0);
        }
        return map;
    }, [paperType]);

    const allocationCheck = useMemo(() => {
        if (!ruleValidation.ok) {
            return {
                ok: false,
                reason: ruleValidation.summary,
                reasons: ruleValidation.reasons
            };
        }

        // Validate Preference limits per unit and per mark section
        const prefErrors: string[] = [];
        for (const item of draft) {
            const selectedTotal = Object.values(item.preferredSubUnitMarks || {})
                .flat()
                .reduce((sum, m) => sum + (Number(m) || 0), 0);
            const maxAllowed = unitMaxMarkMap[item.unitNumber] ?? 0;
            if (selectedTotal > maxAllowed) {
                prefErrors.push(
                    `அலகு ${item.unitNumber}: தேர்வு செய்யப்பட்ட Preference (${selectedTotal} Mark) அதிகபட்ச மதிப்பெண்ணை (${maxAllowed} Mark) விட அதிகமாக உள்ளது.`
                );
            }
        }
        if (paperType) {
            for (const [markStr, count] of Object.entries(globalSelectedMarkCounts)) {
                const mark = Number(markStr);
                const maxCount = sectionCountByMark[mark] ?? 0;
                if (count > maxCount) {
                    prefErrors.push(
                        `${mark}M பிரிவில் அதிகபட்சம் ${maxCount} வினாக்கள் மட்டுமே அனுமதிக்கப்படும் (தற்போது ${count} தேர்வு செய்யப்பட்டுள்ளது).`
                    );
                }
            }
        }
        if (prefErrors.length > 0) {
            return {
                ok: false,
                reason: prefErrors[0],
                reasons: prefErrors
            };
        }

        if (!paperType) return { ok: true, reason: '', reasons: [] as string[] };

        const positive = draft.filter(w => Number(w.percentage) > 0);
        if (positive.length === 0) {
            const msg = 'குறைந்தது ஒரு யூனிட்டுக்காவது வெய்டேஜ் 0%-க்கு மேல் இருக்க வேண்டும்.';
            return { ok: false, reason: msg, reasons: [msg] };
        }

        const tokenPool: { mark: number; sectionId: string }[] = [];
        paperType.sections.forEach(section => {
            for (let i = 0; i < section.count; i++) {
                tokenPool.push({ mark: section.marks, sectionId: section.id });
            }
        });

        const roundedTargets = computeRoundedUnitTargets(
            paperType.totalMarks,
            positive.map(w => {
                const unit = curriculum.units.find(u => u.unitNumber === w.unitNumber);
                return {
                    id: unit ? unit.id : String(w.unitNumber),
                    fraction: Number(w.percentage) / 100,
                };
            })
        ).map((rt, idx) => ({
            ...rt,
            preferredMarks: Object.values(positive[idx].preferredSubUnitMarks || {}).flat(),
        }));

        const key = `${paperType.id}:${paperType.totalMarks}:${paperType.sections.map(s => `${s.id}:${s.marks}:${s.count}`).sort().join(';')}|${positive.map(w => `${w.unitNumber}:${w.percentage / 100}`).sort().join(',')}`;
        const alloc = allocateWithRoundedFallback(tokenPool, roundedTargets, key);
        if (!alloc) {
            const msg = 'இந்த Paper Type மற்றும் Weightage அளவுக்கு exact மதிப்பெண் பிரிப்பு சாத்தியமில்லை. சதவீதத்தை மாற்றவும்.';
            return {
                ok: false,
                reason: msg,
                reasons: [msg]
            };
        }
        return { ok: true, reason: '', reasons: [] as string[] };
    }, [ruleValidation, draft, paperType, curriculum.units, unitMaxMarkMap, globalSelectedMarkCounts, sectionCountByMark]);

    const handleTogglePreferredSubUnitMark = (unitNumber: number, subUnitId: string, mark: number) => {
        if (readOnly || isSaving) return;
        const maxUnitMark = unitMaxMarkMap[unitNumber] ?? 0;
        if (maxUnitMark < mark) {
            setErrorMsg(`அலகு ${unitNumber}: குறைந்தபட்சம் ${mark} Mark தேவை.`);
            return;
        }

        setDraft(prev => {
            const targetItem = prev.find(d => d.unitNumber === unitNumber);
            const alreadySelected = (targetItem?.preferredSubUnitMarks?.[subUnitId] || []).includes(mark);

            // Clicking an already-selected (Green) button unselects it (no color)
            if (alreadySelected) {
                return prev.map(item => {
                    if (item.unitNumber !== unitNumber) return item;
                    const currentMap = { ...(item.preferredSubUnitMarks || {}) };
                    const nextList = (currentMap[subUnitId] || []).filter(m => m !== mark);
                    if (nextList.length > 0) {
                        currentMap[subUnitId] = nextList;
                    } else {
                        delete currentMap[subUnitId];
                    }
                    return {
                        ...item,
                        preferredMarks: Object.values(currentMap).flat().sort((a, b) => a - b),
                        preferredSubUnitMarks: currentMap,
                    };
                });
            }

            // Clicking an unselected button selects it (Green)
            const currentSelectedTotal = Object.values(targetItem?.preferredSubUnitMarks || {})
                .flat()
                .reduce((sum, m) => sum + (Number(m) || 0), 0);
            if (currentSelectedTotal + mark > maxUnitMark) {
                setErrorMsg(`அலகு ${unitNumber}: அதிகபட்சம் ${maxUnitMark} Mark வரை மட்டுமே தேர்வு செய்ய முடியும்.`);
                return prev;
            }
            if (paperType) {
                const maxSectionCount = sectionCountByMark[mark] ?? 0;
                const currentGlobalCount = prev.reduce(
                    (sum, it) => sum + Object.values(it.preferredSubUnitMarks || {}).flat().filter(m => m === mark).length,
                    0
                );
                if (currentGlobalCount + 1 > maxSectionCount) {
                    setErrorMsg(`${mark}M பிரிவில் அதிகபட்சம் ${maxSectionCount} வினாக்கள் மட்டுமே தேர்வு செய்ய முடியும்.`);
                    return prev;
                }
            }

            return prev.map(item => {
                if (item.unitNumber !== unitNumber) return item;
                const currentMap = { ...(item.preferredSubUnitMarks || {}) };
                currentMap[subUnitId] = [...(currentMap[subUnitId] || []), mark].sort((a, b) => a - b);
                return {
                    ...item,
                    preferredMarks: Object.values(currentMap).flat().sort((a, b) => a - b),
                    preferredSubUnitMarks: currentMap,
                };
            });
        });
        setErrorMsg('');
    };

    const handleChangePercentage = (unitNumber: number, rawValue: string) => {
        setPctDrafts(prev => ({ ...prev, [unitNumber]: rawValue }));
        if (rawValue.trim() === '') {
            setDraft(prev =>
                prev.map(item =>
                    item.unitNumber === unitNumber
                        ? { ...item, percentage: 0, preferredMarks: [], preferredSubUnitMarks: {} }
                        : item
                )
            );
            setErrorMsg('');
            return;
        }
        const parsed = parseFloat(rawValue);
        if (!Number.isFinite(parsed)) return;
        const boundMax = ruleValidation.unitBounds[unitNumber]?.max ?? 100;
        const safeValue = normalizeWeightagePct(Math.max(0, Math.min(boundMax, parsed)));
        const maxPossibleMarks = Math.ceil((blueprint.totalMarks * safeValue) / 100);
        setDraft(prev =>
            prev.map(item => {
                if (item.unitNumber !== unitNumber) return item;
                const filteredSubMap: Record<string, number[]> = {};
                for (const [suId, marks] of Object.entries(item.preferredSubUnitMarks || {})) {
                    const kept = marks.filter(m => m <= maxPossibleMarks);
                    if (kept.length > 0) filteredSubMap[suId] = kept;
                }
                return {
                    ...item,
                    percentage: safeValue,
                    preferredMarks: Array.from(new Set(Object.values(filteredSubMap).flat())).sort((a, b) => a - b),
                    preferredSubUnitMarks: filteredSubMap,
                };
            })
        );
        setErrorMsg('');
    };

    const handleResetToAdmin = () => {
        setDraft(adminDefaults);
        setPctDrafts({});
        setErrorMsg('');
    };

    const handleSave = async () => {
        if (!allocationCheck.ok) {
            setErrorMsg(allocationCheck.reason);
            return;
        }
        const cleaned = draft.map(w => {
            const subMap = w.preferredSubUnitMarks || {};
            const hasSubMap = Object.keys(subMap).length > 0;
            return {
                unitNumber: w.unitNumber,
                percentage: normalizePct(Number(w.percentage) || 0),
                ...(w.preferredMarks && w.preferredMarks.length > 0
                    ? { preferredMarks: [...w.preferredMarks].sort((a, b) => a - b) }
                    : {}),
                ...(hasSubMap ? { preferredSubUnitMarks: subMap } : {})
            };
        });
        await onSaveWeightages(cleaned, hasChangedFromEffective);
    };

    return (
        <div className="max-w-3xl mx-auto p-3 sm:p-6 space-y-5">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="flex items-center gap-3">
                    {onBack && (
                        <button
                            type="button"
                            onClick={onBack}
                            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition"
                            aria-label="பின்செல்"
                        >
                            <ArrowLeft size={18} />
                        </button>
                    )}
                    <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                        <Scale size={22} />
                    </div>
                    <div>
                        <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">Weightage Config</h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            வகுப்பு {blueprint.classLevel} · {blueprint.subject} · {blueprint.examTerm} · மொத்த மதிப்பெண்: {blueprint.totalMarks}
                        </p>
                    </div>
                </div>

                {blueprint.isWeightageConfigured && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200">
                        <CheckCircle2 size={14} /> சேமிக்கப்பட்டது
                    </span>
                )}
            </div>

            {/* Paper Type Section Counts Strip (அ & ஆ counted together as 1 question) */}
            {paperType && paperType.sections.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2 text-[11px] font-bold text-slate-700">
                    <span className="text-slate-500 mr-1">{paperType.name}:</span>
                    {[...paperType.sections]
                        .sort((a, b) => a.marks - b.marks)
                        .map(s => (
                            <span
                                key={s.id}
                                className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800"
                            >
                                {s.marks}M: {s.count}Q
                                {s.optionCount ? ` (OR:${s.optionCount})` : ''}
                            </span>
                        ))}
                </div>
            )}

            {/* Info banner & Active Rule */}
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3.5 text-xs sm:text-sm text-indigo-900 leading-relaxed space-y-1.5">
                <div>
                    Admin வழங்கிய இயல்புநிலை யூனிட் வெய்டேஜ் கீழே காட்டப்பட்டுள்ளது. தேவைப்பட்டால் அனுமதிக்கப்பட்ட வரம்பிற்குள் சதவீதத்தை மாற்றி அமைத்து <strong>சேமிக்கவும்</strong>. சேமித்த பிறகு <strong>Blue Print</strong> பக்கத்திற்குச் செல்லும்.
                </div>
                <div className="font-bold text-indigo-800 bg-white/70 border border-indigo-100 rounded-xl px-3 py-2 whitespace-pre-line">
                    {(() => {
                        const desc = ruleValidation.ruleDescription || '';
                        const formatted = desc
                            .replace(/:\s*முதல் பருவம்/u, ':\nமுதல் பருவம்')
                            .replace(/,\s*இரண்டாம் பருவம்/u, '\nஇரண்டாம் பருவம்')
                            .replace(/,\s*மூன்றாம் பருவம்/u, '\nமூன்றாம் பருவம்');
                        return `விதிமுறை: ${formatted}`;
                    })()}
                </div>
            </div>

            {ruleValidation.sslcBtCounts && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div
                        className={`rounded-xl border p-3 text-xs font-bold flex items-center justify-between ${
                            ruleValidation.sslcBtCounts.count35 === 2
                                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                                : 'border-rose-200 bg-rose-50/70 text-rose-800'
                        }`}
                    >
                        <span>35% உள்ள அலகுகள் (தேவை: 2)</span>
                        <span className="font-black">{ruleValidation.sslcBtCounts.count35} / 2</span>
                    </div>
                    <div
                        className={`rounded-xl border p-3 text-xs font-bold flex items-center justify-between ${
                            ruleValidation.sslcBtCounts.count30 === 1
                                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                                : 'border-rose-200 bg-rose-50/70 text-rose-800'
                        }`}
                    >
                        <span>30% உள்ள அலகுகள் (தேவை: 1)</span>
                        <span className="font-black">{ruleValidation.sslcBtCounts.count30} / 1</span>
                    </div>
                </div>
            )}

            {readOnly && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-800 font-medium">
                    இந்த தேர்வு நிர்வாகியால் பூட்டப்பட்டுள்ளது (Locked). வெய்டேஜை மாற்ற முடியாது.
                </div>
            )}

            {/* Units Table / Cards */}
            <div className="space-y-3">
                {curriculum.units.map(unit => {
                    const currentItem = draft.find(w => w.unitNumber === unit.unitNumber);
                    const pct = currentItem ? currentItem.percentage : 0;
                    const adminItem = adminDefaults.find(w => w.unitNumber === unit.unitNumber);
                    const adminPct = adminItem ? adminItem.percentage : 0;
                    const targetMarks = normalizePct((blueprint.totalMarks * pct) / 100);
                    const bound = ruleValidation.unitBounds[unit.unitNumber] || { min: 0, max: 100 };
                    const isUnitWithinBound =
                        bound.requiredExact !== undefined
                            ? Math.abs(pct - bound.requiredExact) <= 0.01
                            : pct >= bound.min - 0.01 && pct <= bound.max + 0.01;

                    return (
                        <div
                            key={unit.id}
                            className={`rounded-2xl border p-3.5 sm:p-4 shadow-xs flex flex-col gap-3 ${
                                isUnitWithinBound ? 'border-slate-200 bg-white' : 'border-rose-300 bg-rose-50/30'
                            }`}
                        >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">
                                            அலகு {unit.unitNumber}
                                        </span>
                                        {bound.termLabel && (
                                            <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-bold border border-indigo-100">
                                                {bound.termLabel}
                                            </span>
                                        )}
                                        <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100 whitespace-nowrap">
                                            Default: {adminPct}%
                                        </span>
                                        <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100 whitespace-nowrap">
                                            {bound.requiredExact !== undefined
                                                ? `Exact: ${bound.requiredExact}%`
                                                : `Range: ${bound.min}% - ${bound.max}%`}
                                        </span>
                                    </div>
                                    <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-1.5 break-words">
                                        {unit.name}
                                    </h3>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                    <div className="text-right">
                                        <div className="text-sm font-extrabold text-indigo-700 whitespace-nowrap">{targetMarks} Mark</div>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="number"
                                            min={0}
                                            max={bound.max}
                                            step="any"
                                            placeholder="0"
                                            disabled={readOnly || isSaving || bound.max === 0}
                                            value={unit.unitNumber in pctDrafts ? pctDrafts[unit.unitNumber] : pct}
                                            onChange={e => handleChangePercentage(unit.unitNumber, e.target.value)}
                                            onBlur={() => setPctDrafts(prev => {
                                                if (!(unit.unitNumber in prev)) return prev;
                                                const next = { ...prev };
                                                delete next[unit.unitNumber];
                                                return next;
                                            })}
                                            className={`w-20 text-center font-extrabold text-sm sm:text-base border rounded-xl py-2 px-2 focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500 ${
                                                isUnitWithinBound
                                                    ? 'border-slate-300 focus:ring-indigo-500'
                                                    : 'border-rose-400 bg-rose-50 text-rose-700 focus:ring-rose-500'
                                            }`}
                                            aria-label={`அலகு ${unit.unitNumber} வெய்டேஜ் சதவீதம்`}
                                        />
                                        <span className="text-sm font-bold text-slate-500">%</span>
                                    </div>
                                </div>
                            </div>

                            <div className="pt-2.5 border-t border-slate-200/80 space-y-2">
                                {(() => {
                                    const maxUnitMark = unitMaxMarkMap[unit.unitNumber] ?? Math.round(targetMarks);
                                    const selectedTotal = Object.values(currentItem?.preferredSubUnitMarks || {})
                                        .flat()
                                        .reduce((sum, m) => sum + (Number(m) || 0), 0);
                                    const isExactMatch = selectedTotal === maxUnitMark;
                                    const isOver = selectedTotal > maxUnitMark;
                                    return (
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <span className="text-[11px] font-bold text-slate-500">Preference :</span>
                                            <span
                                                className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full border ${
                                                    isOver
                                                        ? 'bg-rose-50 text-rose-700 border-rose-300'
                                                        : isExactMatch
                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                        : selectedTotal > 0
                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                        : 'bg-slate-50 text-slate-500 border-slate-200'
                                                }`}
                                            >
                                                Selected: {selectedTotal} / {targetMarks} Mark
                                            </span>
                                        </div>
                                    );
                                })()}
                                <div className="space-y-1.5">
                                    {(unit.subUnits || []).map(su => {
                                        const maxUnitMark = unitMaxMarkMap[unit.unitNumber] ?? Math.round(targetMarks);
                                        const subPrefs = currentItem?.preferredSubUnitMarks?.[su.id] || [];
                                        return (
                                            <div
                                                key={su.id}
                                                className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 border border-slate-100 rounded-xl px-2.5 py-1.5"
                                            >
                                                <span className="text-xs font-semibold text-slate-700 truncate min-w-0 flex-1">
                                                    {su.name}
                                                </span>
                                                <div className="flex items-center gap-1 flex-wrap shrink-0">
                                                    {preferenceMarksList.map(mark => {
                                                        const isSelected = subPrefs.includes(mark);
                                                        const label = `${mark}M`;
                                                        const isDisabled = readOnly || isSaving || maxUnitMark < mark;
                                                        return (
                                                            <button
                                                                key={mark}
                                                                type="button"
                                                                disabled={isDisabled}
                                                                onClick={() => handleTogglePreferredSubUnitMark(unit.unitNumber, su.id, mark)}
                                                                title={
                                                                    maxUnitMark < mark
                                                                        ? `குறைந்தபட்சம் ${mark} Mark தேவை`
                                                                        : isSelected
                                                                        ? `${su.name}: ${label} தேர்வு செய்யப்பட்டது (மீண்டும் கிளிக் செய்தால் நீங்கும்)`
                                                                        : `${su.name} பாடத்தில் ${label} தேர்வு செய்யவும்`
                                                                }
                                                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                                                    isSelected
                                                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200'
                                                                }`}
                                                            >
                                                                {label}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Total Summary & Validation */}
            <div
                className={`rounded-2xl border p-4 flex flex-col gap-3 ${
                    allocationCheck.ok
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-rose-200 bg-rose-50/80'
                }`}
            >
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-slate-500">மொத்த வெய்டேஜ்</div>
                        <div className={`text-xl font-black ${isTotalValid ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {totalPercentage}% <span className="text-xs font-semibold text-slate-500">/ 100%</span>
                        </div>
                    </div>
                    {allocationCheck.ok && (
                        <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-emerald-700">
                            <CheckCircle2 size={16} /> அனைத்து வெய்டேஜ் விதிமுறைகளும் சரியாக உள்ளன.
                        </div>
                    )}
                </div>

                {!allocationCheck.ok && (
                    <div className="space-y-1.5 border-t border-rose-200/70 pt-2.5">
                        {(allocationCheck.reasons.length > 0 ? allocationCheck.reasons : [errorMsg || allocationCheck.reason]).map((reason, idx) => (
                            <div key={idx} className="flex items-start gap-2 text-xs sm:text-sm font-semibold text-rose-700">
                                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                                <span>{reason}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {!readOnly ? (
                    <button
                        type="button"
                        onClick={handleResetToAdmin}
                        disabled={isSaving}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold hover:bg-slate-50 transition disabled:opacity-50"
                    >
                        <RotateCcw size={15} />
                        Admin இயல்புநிலைக்கு மீட்டமை
                    </button>
                ) : (
                    <div />
                )}

                <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={readOnly || isSaving || !allocationCheck.ok}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs sm:text-sm font-extrabold shadow-sm hover:bg-indigo-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    <Save size={16} />
                    <span>{isSaving ? 'சேமிக்கப்படுகிறது...' : 'சேமித்து Blue Print-க்குச் செல்'}</span>
                    <ArrowRight size={16} />
                </button>
            </div>
        </div>
    );
};

export default WeightageConfigView;
