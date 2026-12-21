import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, RotateCcw, Save, Scale, AlertTriangle, ArrowRight } from 'lucide-react';
import Swal from 'sweetalert2';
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
                preferredChoiceSubUnitMarks: {},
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
        const buildSavedSubPrefs = (map?: Record<string, number[]>): Record<string, number[]> => {
            if (!map || Object.keys(map).length === 0) {
                return {};
            }
            const cleaned: Record<string, number[]> = {};
            for (const [suId, marks] of Object.entries(map)) {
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
                const subPrefs = buildSavedSubPrefs(found?.preferredSubUnitMarks);
                const choicePrefs = buildSavedSubPrefs(found?.preferredChoiceSubUnitMarks);
                const unionMarks = Object.values(subPrefs).flat().sort((a, b) => a - b);
                return {
                    unitNumber: unit.unitNumber,
                    percentage: found ? normalizePct(Number(found.percentage)) : 0,
                    preferredMarks: unionMarks,
                    preferredSubUnitMarks: subPrefs,
                    preferredChoiceSubUnitMarks: choicePrefs,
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
    const [choiceModeUnit, setChoiceModeUnit] = useState<Record<number, boolean>>({});
    const [errorMsg, setErrorMsg] = useState<string>('');
    const stableAllocRef = useRef<{ key: string; alloc: NonNullable<ReturnType<typeof allocateWithRoundedFallback>> } | null>(null);

    useEffect(() => {
        setDraft(currentEffective);
        setPctDrafts({});
        setChoiceModeUnit({});
        setErrorMsg('');
        stableAllocRef.current = null;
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
            if (serializeSubPrefs(d.preferredSubUnitMarks) !== serializeSubPrefs(prev?.preferredSubUnitMarks)) return true;
            return serializeSubPrefs(d.preferredChoiceSubUnitMarks) !== serializeSubPrefs(prev?.preferredChoiceSubUnitMarks);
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

    const globalChoiceMarkCounts = useMemo(() => {
        const counts: Record<number, number> = {};
        for (const item of draft) {
            for (const marks of Object.values(item.preferredChoiceSubUnitMarks || {})) {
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

    const sectionOptionCountByMark = useMemo(() => {
        const map: Record<number, number> = {};
        for (const s of paperType?.sections || []) {
            const opt = Number(s.optionCount) || 0;
            if (opt > 0) map[s.marks] = (map[s.marks] || 0) + opt;
        }
        return map;
    }, [paperType]);

    const hasAnyORSection = useMemo(
        () => Object.values(sectionOptionCountByMark).some(c => c > 0),
        [sectionOptionCountByMark]
    );

    const allORMarksFilled = useMemo(() => {
        const orEntries = Object.entries(sectionOptionCountByMark).filter(([, opt]) => opt > 0);
        if (orEntries.length === 0) return false;
        return orEntries.every(([markStr, opt]) => (globalChoiceMarkCounts[Number(markStr)] || 0) >= opt);
    }, [sectionOptionCountByMark, globalChoiceMarkCounts]);

    useEffect(() => {
        if (!allORMarksFilled) return;
        setChoiceModeUnit(prev => {
            let changed = false;
            const next = { ...prev };
            for (const [uStr, active] of Object.entries(prev)) {
                if (!active) continue;
                const uNum = Number(uStr);
                const item = draft.find(d => d.unitNumber === uNum);
                const hasChoice = Object.values(item?.preferredChoiceSubUnitMarks || {}).flat().length > 0;
                if (!hasChoice) {
                    next[uNum] = false;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [allORMarksFilled, draft]);

    const getEffectiveUnitMarksList = (item?: UnitWeightage): number[] => {
        if (!item) return [];
        const regCounts = new Map<number, number>();
        const choiceCounts = new Map<number, number>();
        for (const marks of Object.values(item.preferredSubUnitMarks || {})) {
            for (const m of marks) {
                const n = Number(m);
                if (Number.isFinite(n) && n > 0) regCounts.set(n, (regCounts.get(n) || 0) + 1);
            }
        }
        for (const marks of Object.values(item.preferredChoiceSubUnitMarks || {})) {
            for (const m of marks) {
                const n = Number(m);
                if (Number.isFinite(n) && n > 0) choiceCounts.set(n, (choiceCounts.get(n) || 0) + 1);
            }
        }
        const list: number[] = [];
        for (const m of new Set([...regCounts.keys(), ...choiceCounts.keys()])) {
            const needed = Math.max(regCounts.get(m) || 0, choiceCounts.get(m) || 0);
            for (let i = 0; i < needed; i++) list.push(m);
        }
        return list.sort((a, b) => a - b);
    };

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
        const globalEffectiveCounts: Record<number, number> = {};
        for (const item of draft) {
            const effectiveList = getEffectiveUnitMarksList(item);
            const effectiveTotal = effectiveList.reduce((sum, m) => sum + m, 0);
            for (const m of effectiveList) {
                globalEffectiveCounts[m] = (globalEffectiveCounts[m] || 0) + 1;
            }
            const maxAllowed = unitMaxMarkMap[item.unitNumber] ?? 0;
            if (effectiveTotal > maxAllowed) {
                prefErrors.push(
                    `அலகு ${item.unitNumber}: தேர்வு செய்யப்பட்ட Preference (${effectiveTotal} Mark) அதிகபட்ச மதிப்பெண்ணை (${maxAllowed} Mark) விட அதிகமாக உள்ளது.`
                );
            }
        }
        if (paperType) {
            for (const [markStr, count] of Object.entries(globalEffectiveCounts)) {
                const mark = Number(markStr);
                const maxCount = sectionCountByMark[mark] ?? 0;
                if (count > maxCount) {
                    prefErrors.push(
                        `${mark}M பிரிவில் அதிகபட்சம் ${maxCount} வினாக்கள் மட்டுமே அனுமதிக்கப்படும் (தற்போது ${count} தேர்வு செய்யப்பட்டுள்ளது).`
                    );
                }
            }
            for (const [markStr, count] of Object.entries(globalChoiceMarkCounts)) {
                const mark = Number(markStr);
                const maxOpt = sectionOptionCountByMark[mark] ?? 0;
                if (count > maxOpt) {
                    prefErrors.push(
                        `${mark}M பிரிவில் அதிகபட்சம் ${maxOpt} Internal Choice (OR) மட்டுமே அனுமதிக்கப்படும் (தற்போது ${count} தேர்வு செய்யப்பட்டுள்ளது).`
                    );
                }
            }
        }
        if (prefErrors.length > 0) {
            return {
                ok: false,
                reason: prefErrors[0],
                reasons: prefErrors,
                alloc: null as ReturnType<typeof allocateWithRoundedFallback>
            };
        }

        if (!paperType) return { ok: true, reason: '', reasons: [] as string[], alloc: null as ReturnType<typeof allocateWithRoundedFallback> };

        const positive = draft.filter(w => Number(w.percentage) > 0);
        if (positive.length === 0) {
            const msg = 'குறைந்தது ஒரு யூனிட்டுக்காவது வெய்டேஜ் 0%-க்கு மேல் இருக்க வேண்டும்.';
            return { ok: false, reason: msg, reasons: [msg], alloc: null as ReturnType<typeof allocateWithRoundedFallback> };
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
            preferredMarks: getEffectiveUnitMarksList(positive[idx]),
        }));

        const key = `${paperType.id}:${paperType.totalMarks}:${paperType.sections.map(s => `${s.id}:${s.marks}:${s.count}`).sort().join(';')}|${positive.map(w => `${w.unitNumber}:${w.percentage / 100}`).sort().join(',')}`;

        const canReuseStable = (() => {
            const cached = stableAllocRef.current;
            if (!cached || cached.key !== key) return false;
            return roundedTargets.every(rt => {
                const entry = cached.alloc.find(a => a.unitId === rt.id);
                if (!entry) return false;
                const availCounts = new Map<number, number>();
                entry.tokens.forEach(t => availCounts.set(t.mark, (availCounts.get(t.mark) || 0) + 1));
                const reqCounts = new Map<number, number>();
                (rt.preferredMarks || []).forEach(m => reqCounts.set(m, (reqCounts.get(m) || 0) + 1));
                for (const [m, c] of reqCounts.entries()) {
                    if ((availCounts.get(m) || 0) < c) return false;
                }
                return true;
            });
        })();

        const alloc = canReuseStable
            ? stableAllocRef.current!.alloc
            : allocateWithRoundedFallback(tokenPool, roundedTargets, key, true);

        if (!alloc) {
            const msg = 'இந்த Paper Type மற்றும் Weightage அளவுக்கு exact மதிப்பெண் பிரிப்பு சாத்தியமில்லை. சதவீதத்தை மாற்றவும்.';
            return {
                ok: false,
                reason: msg,
                reasons: [msg],
                alloc: null as ReturnType<typeof allocateWithRoundedFallback>
            };
        }
        if (!canReuseStable) {
            stableAllocRef.current = { key, alloc };
        }
        return { ok: true, reason: '', reasons: [] as string[], alloc };
    }, [ruleValidation, draft, paperType, curriculum.units, unitMaxMarkMap, globalChoiceMarkCounts, sectionCountByMark, sectionOptionCountByMark]);

    type SubUnitMarkPreview = { user: number; system: number; userChoice: number; systemChoice: number; optionA: number };
    const previewSubUnitMap = useMemo(() => {
        const map: Record<string, SubUnitMarkPreview> = {};
        const addCount = (unitNumber: number, suId: string, mark: number, field: keyof SubUnitMarkPreview) => {
            const k = `${unitNumber}:${suId}:${mark}`;
            if (!map[k]) map[k] = { user: 0, system: 0, userChoice: 0, systemChoice: 0, optionA: 0 };
            map[k][field] += 1;
        };

        if (!hasChangedFromEffective && blueprint.items && blueprint.items.length > 0 && allocationCheck.ok) {
            for (const item of blueprint.items) {
                const unit = curriculum.units.find(u => u.id === item.unitId);
                if (!unit) continue;
                const draftItem = draft.find(d => d.unitNumber === unit.unitNumber);
                const mark = Number(item.marksPerQuestion) || 0;
                const isUser =
                    item.selectionSource === 'user' ||
                    (item.selectionSource !== 'system' &&
                        (draftItem?.preferredSubUnitMarks?.[item.subUnitId] || []).includes(mark));
                addCount(unit.unitNumber, item.subUnitId, mark, isUser ? 'user' : 'system');

                if (item.hasInternalChoice) {
                    addCount(unit.unitNumber, item.subUnitId, mark, 'optionA');
                    const suB = item.subUnitIdB || item.subUnitId;
                    const isUserChoice =
                        item.choiceSelectionSource === 'user' ||
                        (item.choiceSelectionSource !== 'system' &&
                            (draftItem?.preferredChoiceSubUnitMarks?.[suB] || []).includes(mark));
                    addCount(unit.unitNumber, suB, mark, isUserChoice ? 'userChoice' : 'systemChoice');
                }
            }
            return map;
        }

        if (!allocationCheck.ok || !allocationCheck.alloc || !paperType) {
            for (const item of draft) {
                for (const [suId, marks] of Object.entries(item.preferredSubUnitMarks || {})) {
                    for (const m of marks) addCount(item.unitNumber, suId, Number(m), 'user');
                }
                for (const [suId, marks] of Object.entries(item.preferredChoiceSubUnitMarks || {})) {
                    for (const m of marks) addCount(item.unitNumber, suId, Number(m), 'userChoice');
                }
            }
            return map;
        }

        type PreviewToken = { unitNumber: number; unitId: string; subUnitId: string; mark: number; sectionId: string; isUser: boolean; hasOR: boolean };
        const previewItems: PreviewToken[] = [];

        for (const alloc of allocationCheck.alloc) {
            const unit = curriculum.units.find(u => u.id === alloc.unitId || String(u.unitNumber) === alloc.unitId);
            if (!unit) continue;
            const draftItem = draft.find(d => d.unitNumber === unit.unitNumber);
            const remainingUserPrefs: Record<string, number[]> = {};
            for (const [suId, marks] of Object.entries(draftItem?.preferredSubUnitMarks || {})) {
                remainingUserPrefs[suId] = [...marks];
            }
            const choicePrefs = draftItem?.preferredChoiceSubUnitMarks || {};
            const suDeficits: Record<string, number> = {};
            unit.subUnits.forEach(su => { suDeficits[su.id] = 0; });

            const orderedTokens = [...alloc.tokens].sort((a, b) => b.mark - a.mark);
            for (const token of orderedTokens) {
                let chosenSuId = unit.subUnits[0]?.id || 'general';
                let isUser = false;
                if (unit.subUnits.length > 0) {
                    const userCandidates = unit.subUnits.filter(su => remainingUserPrefs[su.id]?.includes(token.mark));
                    if (userCandidates.length > 0) {
                        isUser = true;
                        chosenSuId = userCandidates.reduce((best, su) =>
                            (suDeficits[su.id] || 0) < (suDeficits[best.id] || 0) ? su : best
                        ).id;
                        const idx = remainingUserPrefs[chosenSuId].indexOf(token.mark);
                        if (idx >= 0) remainingUserPrefs[chosenSuId].splice(idx, 1);
                    } else {
                        const nonChoice = unit.subUnits.filter(su => !(choicePrefs[su.id] || []).includes(token.mark));
                        const pool = nonChoice.length > 0 ? nonChoice : unit.subUnits;
                        chosenSuId = pool.reduce((best, su) =>
                            (suDeficits[su.id] || 0) < (suDeficits[best.id] || 0) ? su : best
                        ).id;
                    }
                }
                suDeficits[chosenSuId] = (suDeficits[chosenSuId] || 0) + token.mark;
                addCount(unit.unitNumber, chosenSuId, token.mark, isUser ? 'user' : 'system');
                previewItems.push({
                    unitNumber: unit.unitNumber,
                    unitId: unit.id,
                    subUnitId: chosenSuId,
                    mark: token.mark,
                    sectionId: token.sectionId,
                    isUser,
                    hasOR: false,
                });
            }
        }

        const usedOrUnitIds = new Set<string>();
        const usedOrSubUnitIds = new Set<string>();
        const sectionsWithOR = paperType.sections
            .filter(s => (s.optionCount || 0) > 0)
            .sort((a, b) => b.marks - a.marks);

        for (const s of sectionsWithOR) {
            const sectionItems = previewItems.filter(i => i.sectionId === s.id);
            const requiredORCount = Math.min(s.optionCount || 0, sectionItems.length);
            let assignedOR = 0;

            for (const draftItem of draft) {
                for (const [choiceSuId, marks] of Object.entries(draftItem.preferredChoiceSubUnitMarks || {})) {
                    for (const m of marks) {
                        if (m !== s.marks || assignedOR >= requiredORCount) continue;
                        const candidates = sectionItems.filter(it => it.unitNumber === draftItem.unitNumber && !it.hasOR);
                        const picked =
                            candidates.find(it => it.subUnitId !== choiceSuId && it.isUser) ||
                            candidates.find(it => it.subUnitId !== choiceSuId) ||
                            candidates[0];
                        if (picked) {
                            picked.hasOR = true;
                            addCount(picked.unitNumber, picked.subUnitId, picked.mark, 'optionA');
                            addCount(draftItem.unitNumber, choiceSuId, m, 'userChoice');
                            usedOrUnitIds.add(picked.unitId);
                            usedOrSubUnitIds.add(picked.subUnitId);
                            usedOrSubUnitIds.add(choiceSuId);
                            assignedOR++;
                        }
                    }
                }
            }

            while (assignedOR < requiredORCount) {
                const remaining = sectionItems.filter(i => !i.hasOR);
                if (remaining.length === 0) break;
                const picked =
                    remaining.find(i => !usedOrUnitIds.has(i.unitId) && !usedOrSubUnitIds.has(i.subUnitId)) ||
                    remaining.find(i => !usedOrSubUnitIds.has(i.subUnitId)) ||
                    remaining[0];
                picked.hasOR = true;
                addCount(picked.unitNumber, picked.subUnitId, picked.mark, 'optionA');
                const unitObj = curriculum.units.find(u => u.id === picked.unitId);
                const otherSus = (unitObj?.subUnits || []).filter(su => su.id !== picked.subUnitId);
                const suB = otherSus.find(su => !usedOrSubUnitIds.has(su.id))?.id || otherSus[0]?.id || picked.subUnitId;
                addCount(picked.unitNumber, suB, picked.mark, 'systemChoice');
                usedOrUnitIds.add(picked.unitId);
                usedOrSubUnitIds.add(picked.subUnitId);
                usedOrSubUnitIds.add(suB);
                assignedOR++;
            }
        }

        return map;
    }, [hasChangedFromEffective, blueprint.items, allocationCheck, paperType, curriculum.units, draft]);

    const handleTogglePreferredSubUnitMark = (unitNumber: number, subUnitId: string, mark: number) => {
        if (readOnly || isSaving) return;
        const maxUnitMark = unitMaxMarkMap[unitNumber] ?? 0;
        if (maxUnitMark < mark) {
            setErrorMsg(`அலகு ${unitNumber}: குறைந்தபட்சம் ${mark} Mark தேவை.`);
            return;
        }

        const isChoiceMode = Boolean(choiceModeUnit[unitNumber]);

        if (isChoiceMode) {
            const maxOpt = sectionOptionCountByMark[mark] ?? 0;
            if (paperType && maxOpt <= 0) {
                setErrorMsg(`${mark}M பிரிவில் Internal Choice (OR) அனுமதிக்கப்படவில்லை.`);
                return;
            }

            setDraft(prev => {
                const targetItem = prev.find(d => d.unitNumber === unitNumber);
                const alreadyChoice = (targetItem?.preferredChoiceSubUnitMarks?.[subUnitId] || []).includes(mark);

                if (alreadyChoice) {
                    return prev.map(item => {
                        if (item.unitNumber !== unitNumber) return item;
                        const nextChoiceMap = { ...(item.preferredChoiceSubUnitMarks || {}) };
                        const nextList = (nextChoiceMap[subUnitId] || []).filter(m => m !== mark);
                        if (nextList.length > 0) nextChoiceMap[subUnitId] = nextList;
                        else delete nextChoiceMap[subUnitId];
                        return { ...item, preferredChoiceSubUnitMarks: nextChoiceMap };
                    });
                }

                if (paperType) {
                    const currentGlobalChoice = prev.reduce(
                        (sum, it) => sum + Object.values(it.preferredChoiceSubUnitMarks || {}).flat().filter(m => m === mark).length,
                        0
                    );
                    if (currentGlobalChoice + 1 > maxOpt) {
                        setErrorMsg(`${mark}M பிரிவில் அதிகபட்சம் ${maxOpt} Internal Choice (OR) மட்டுமே தேர்வு செய்ய முடியும்.`);
                        return prev;
                    }
                }

                // Check if this unit needs an additional mark slot for this choice
                const regCount = Object.values(targetItem?.preferredSubUnitMarks || {}).flat().filter(m => m === mark).length;
                const choiceCount = Object.values(targetItem?.preferredChoiceSubUnitMarks || {}).flat().filter(m => m === mark).length;
                const wasRegularSameSubUnit = (targetItem?.preferredSubUnitMarks?.[subUnitId] || []).includes(mark);
                const effectiveRegAfter = wasRegularSameSubUnit ? regCount - 1 : regCount;
                const needsNewMarkSlot = choiceCount + 1 > effectiveRegAfter;

                if (needsNewMarkSlot) {
                    const currentEffectiveTotal = getEffectiveUnitMarksList(targetItem).reduce((s, m) => s + m, 0) - (wasRegularSameSubUnit ? mark : 0);
                    if (currentEffectiveTotal + mark > maxUnitMark) {
                        setErrorMsg(`அலகு ${unitNumber}: அதிகபட்சம் ${maxUnitMark} Mark வரை மட்டுமே தேர்வு செய்ய முடியும்.`);
                        return prev;
                    }
                    if (paperType) {
                        const maxSectionCount = sectionCountByMark[mark] ?? 0;
                        const currentGlobalEffective = prev.reduce(
                            (sum, it) => sum + getEffectiveUnitMarksList(it).filter(m => m === mark).length,
                            0
                        ) - (wasRegularSameSubUnit ? 1 : 0);
                        if (currentGlobalEffective + 1 > maxSectionCount) {
                            setErrorMsg(`${mark}M பிரிவில் அதிகபட்சம் ${maxSectionCount} வினாக்கள் மட்டுமே தேர்வு செய்ய முடியும்.`);
                            return prev;
                        }
                    }
                }

                return prev.map(item => {
                    if (item.unitNumber !== unitNumber) return item;
                    const nextChoiceMap = { ...(item.preferredChoiceSubUnitMarks || {}) };
                    nextChoiceMap[subUnitId] = [...(nextChoiceMap[subUnitId] || []), mark].sort((a, b) => a - b);

                    const nextSubMap = { ...(item.preferredSubUnitMarks || {}) };
                    if (wasRegularSameSubUnit) {
                        const filtered = (nextSubMap[subUnitId] || []).filter(m => m !== mark);
                        if (filtered.length > 0) nextSubMap[subUnitId] = filtered;
                        else delete nextSubMap[subUnitId];
                    }

                    return {
                        ...item,
                        preferredMarks: Object.values(nextSubMap).flat().sort((a, b) => a - b),
                        preferredSubUnitMarks: nextSubMap,
                        preferredChoiceSubUnitMarks: nextChoiceMap,
                    };
                });
            });
            setErrorMsg('');
            return;
        }

        setDraft(prev => {
            const targetItem = prev.find(d => d.unitNumber === unitNumber);
            const alreadyChoice = (targetItem?.preferredChoiceSubUnitMarks?.[subUnitId] || []).includes(mark);

            // Direct click on a Choice-marked button removes the Choice mark
            if (alreadyChoice) {
                return prev.map(item => {
                    if (item.unitNumber !== unitNumber) return item;
                    const nextChoiceMap = { ...(item.preferredChoiceSubUnitMarks || {}) };
                    const nextList = (nextChoiceMap[subUnitId] || []).filter(m => m !== mark);
                    if (nextList.length > 0) nextChoiceMap[subUnitId] = nextList;
                    else delete nextChoiceMap[subUnitId];
                    return { ...item, preferredChoiceSubUnitMarks: nextChoiceMap };
                });
            }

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

            // Clicking an unselected (or System Blue) button selects it as User-selected (Green)
            const regCount = Object.values(targetItem?.preferredSubUnitMarks || {}).flat().filter(m => m === mark).length;
            const choiceCount = Object.values(targetItem?.preferredChoiceSubUnitMarks || {}).flat().filter(m => m === mark).length;
            const coveredByChoice = regCount < choiceCount;

            if (!coveredByChoice) {
                const currentEffectiveTotal = getEffectiveUnitMarksList(targetItem).reduce((sum, m) => sum + m, 0);
                if (currentEffectiveTotal + mark > maxUnitMark) {
                    setErrorMsg(`அலகு ${unitNumber}: அதிகபட்சம் ${maxUnitMark} Mark வரை மட்டுமே தேர்வு செய்ய முடியும்.`);
                    return prev;
                }
                if (paperType) {
                    const maxSectionCount = sectionCountByMark[mark] ?? 0;
                    const currentGlobalEffective = prev.reduce(
                        (sum, it) => sum + getEffectiveUnitMarksList(it).filter(m => m === mark).length,
                        0
                    );
                    if (currentGlobalEffective + 1 > maxSectionCount) {
                        setErrorMsg(`${mark}M பிரிவில் அதிகபட்சம் ${maxSectionCount} வினாக்கள் மட்டுமே தேர்வு செய்ய முடியும்.`);
                        return prev;
                    }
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
                        ? { ...item, percentage: 0, preferredMarks: [], preferredSubUnitMarks: {}, preferredChoiceSubUnitMarks: {} }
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
                const filteredChoiceMap: Record<string, number[]> = {};
                for (const [suId, marks] of Object.entries(item.preferredChoiceSubUnitMarks || {})) {
                    const kept = marks.filter(m => m <= maxPossibleMarks);
                    if (kept.length > 0) filteredChoiceMap[suId] = kept;
                }
                return {
                    ...item,
                    percentage: safeValue,
                    preferredMarks: Array.from(new Set(Object.values(filteredSubMap).flat())).sort((a, b) => a - b),
                    preferredSubUnitMarks: filteredSubMap,
                    preferredChoiceSubUnitMarks: filteredChoiceMap,
                };
            })
        );
        setErrorMsg('');
    };

    const handleResetToAdmin = () => {
        setDraft(adminDefaults);
        setPctDrafts({});
        setChoiceModeUnit({});
        setErrorMsg('');
        stableAllocRef.current = null;
    };

    const handleResetSelections = async () => {
        const result = await Swal.fire({
            title: 'Reset All Selections?',
            text: 'If you do this, all selections saved so far will be cleared and you will need to configure them afresh. Do you understand and want to proceed?',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#e11d48',
            cancelButtonColor: '#64748b',
            confirmButtonText: 'OK',
            cancelButtonText: 'Cancel',
        });
        if (!result.isConfirmed) return;

        setDraft(prev =>
            prev.map(item => ({
                ...item,
                preferredMarks: [],
                preferredSubUnitMarks: {},
                preferredChoiceSubUnitMarks: {},
            }))
        );
        setChoiceModeUnit({});
        setErrorMsg('');
        stableAllocRef.current = null;
    };

    const handleSave = async () => {
        if (!allocationCheck.ok) {
            setErrorMsg(allocationCheck.reason);
            return;
        }
        const cleaned = draft.map(w => {
            const subMap = w.preferredSubUnitMarks || {};
            const hasSubMap = Object.keys(subMap).length > 0;
            const choiceMap = w.preferredChoiceSubUnitMarks || {};
            const hasChoiceMap = Object.keys(choiceMap).length > 0;
            return {
                unitNumber: w.unitNumber,
                percentage: normalizePct(Number(w.percentage) || 0),
                ...(w.preferredMarks && w.preferredMarks.length > 0
                    ? { preferredMarks: [...w.preferredMarks].sort((a, b) => a - b) }
                    : {}),
                ...(hasSubMap ? { preferredSubUnitMarks: subMap } : {}),
                ...(hasChoiceMap ? { preferredChoiceSubUnitMarks: choiceMap } : {})
            };
        });
        await onSaveWeightages(cleaned, hasChangedFromEffective);
    };

    return (
        <div className="wc-dark-scope max-w-3xl mx-auto p-3 sm:p-6 space-y-5">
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

            {/* Color Legend */}
            <div className="flex flex-wrap items-center gap-3 bg-white border border-slate-200 rounded-2xl px-3.5 py-2 text-[11px] font-bold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-full bg-emerald-600 inline-block" />
                    யூசர் தேர்வு (User)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-full bg-indigo-600 inline-block" />
                    சிஸ்டம் தேர்வு (System)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" />
                    இன்டர்னல் சாய்ஸ் (அ / ஆ)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-full bg-white border border-slate-300 inline-block" />
                    தேர்வு செய்யப்படாதது
                </span>
            </div>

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
                                    const isChoiceMode = Boolean(choiceModeUnit[unit.unitNumber]);
                                    const unitHasChoice = Object.values(currentItem?.preferredChoiceSubUnitMarks || {}).flat().length > 0;
                                    const canSelectAnyRemainingOR = Object.entries(sectionOptionCountByMark).some(([mStr, opt]) => {
                                        const m = Number(mStr);
                                        return opt > 0 && maxUnitMark >= m && (globalChoiceMarkCounts[m] || 0) < opt;
                                    });
                                    const isChoiceBtnDisabled = isSaving || (!unitHasChoice && !isChoiceMode && !canSelectAnyRemainingOR);
                                    const showChoiceButton = hasAnyORSection && !readOnly;
                                    return (
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-[11px] font-bold text-slate-500">Preference :</span>
                                                {showChoiceButton && (
                                                    <button
                                                        type="button"
                                                        disabled={isChoiceBtnDisabled}
                                                        onClick={() =>
                                                            setChoiceModeUnit(prev => ({
                                                                ...prev,
                                                                [unit.unitNumber]: !prev[unit.unitNumber],
                                                            }))
                                                        }
                                                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200 ${
                                                            isChoiceMode
                                                                ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                                                                : 'bg-amber-50 text-amber-700 border-amber-300 hover:bg-amber-100'
                                                        }`}
                                                        title={
                                                            isChoiceBtnDisabled
                                                                ? 'இந்த அலகில் சாய்ஸ் (OR) தேர்வு செய்ய அனுமதி இல்லை'
                                                                : 'இன்டர்னல் சாய்ஸ் (OR) வினா தேர்வு செய்ய இதை கிளிக் செய்யவும்'
                                                        }
                                                    >
                                                        {isChoiceMode ? 'சாய்ஸ் (OR) ✓' : 'சாய்ஸ் (OR)'}
                                                    </button>
                                                )}
                                                {isChoiceMode && (
                                                    <span className="text-[10px] font-bold text-amber-700">
                                                        சாய்ஸ் நிலை: கீழே உள்ள மதிப்பெண்ணை கிளிக் செய்யவும்
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-wrap">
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
                                        </div>
                                    );
                                })()}
                                <div className="space-y-1.5">
                                    {(unit.subUnits || []).map(su => {
                                        const maxUnitMark = unitMaxMarkMap[unit.unitNumber] ?? Math.round(targetMarks);
                                        const subPrefs = currentItem?.preferredSubUnitMarks?.[su.id] || [];
                                        const choicePrefs = currentItem?.preferredChoiceSubUnitMarks?.[su.id] || [];
                                        const isChoiceMode = Boolean(choiceModeUnit[unit.unitNumber]);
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
                                                        const isUserSelected = subPrefs.includes(mark);
                                                        const isUserChoice = choicePrefs.includes(mark);
                                                        const preview = previewSubUnitMap[`${unit.unitNumber}:${su.id}:${mark}`];
                                                        const isSystemChoice = !isUserChoice && (preview?.systemChoice || 0) > 0;
                                                        const isSystemSelected = !isUserSelected && !isUserChoice && !isSystemChoice && (preview?.system || 0) > 0;
                                                        const isAnyChoice = isUserChoice || isSystemChoice;
                                                        const hasOptionA = (preview?.optionA || 0) > 0;
                                                        const regCount = (preview?.user || 0) + (preview?.system || 0);
                                                        const label = `${mark}M`;
                                                        const maxOptForMark = sectionOptionCountByMark[mark] ?? 0;
                                                        const choiceNotAllowed = isChoiceMode && paperType && maxOptForMark <= 0;
                                                        const choiceQuotaFull = isChoiceMode && paperType && maxOptForMark > 0 && (globalChoiceMarkCounts[mark] || 0) >= maxOptForMark && !isUserChoice;

                                                        const unitRegForMark = Object.values(currentItem?.preferredSubUnitMarks || {}).flat().filter(m => m === mark).length;
                                                        const unitChoiceForMark = Object.values(currentItem?.preferredChoiceSubUnitMarks || {}).flat().filter(m => m === mark).length;
                                                        const coveredByChoice = !isChoiceMode && unitRegForMark < unitChoiceForMark;

                                                        const unitEffectiveTotal = getEffectiveUnitMarksList(currentItem).reduce((s, m) => s + m, 0);
                                                        const remainingUnitMarks = maxUnitMark - unitEffectiveTotal;
                                                        const unitMarkFull =
                                                            !isUserSelected &&
                                                            !isUserChoice &&
                                                            !coveredByChoice &&
                                                            (!isChoiceMode || unitChoiceForMark >= unitRegForMark) &&
                                                            mark > remainingUnitMarks;

                                                        const maxSectionCount = sectionCountByMark[mark] ?? 0;
                                                        const globalEffectiveForMark = draft.reduce(
                                                            (sum, it) => sum + getEffectiveUnitMarksList(it).filter(m => m === mark).length,
                                                            0
                                                        );
                                                        const sectionMarkFull =
                                                            Boolean(paperType) &&
                                                            !isUserSelected &&
                                                            !isUserChoice &&
                                                            !coveredByChoice &&
                                                            (!isChoiceMode || unitChoiceForMark >= unitRegForMark) &&
                                                            globalEffectiveForMark >= maxSectionCount;

                                                        const isDisabled =
                                                            readOnly ||
                                                            isSaving ||
                                                            maxUnitMark < mark ||
                                                            Boolean(choiceNotAllowed) ||
                                                            Boolean(choiceQuotaFull) ||
                                                            unitMarkFull ||
                                                            sectionMarkFull;

                                                        let btnStyle = 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200';
                                                        if (isUserSelected && isAnyChoice) {
                                                            btnStyle = 'bg-emerald-600 text-white border-amber-400 ring-2 ring-amber-400 shadow-xs';
                                                        } else if (isUserSelected) {
                                                            btnStyle = 'bg-emerald-600 text-white border-emerald-600 shadow-xs';
                                                        } else if (isAnyChoice) {
                                                            btnStyle = 'bg-amber-500 text-white border-amber-600 shadow-xs';
                                                        } else if (isSystemSelected) {
                                                            btnStyle = 'bg-indigo-600 text-white border-indigo-600 shadow-xs';
                                                        }

                                                        return (
                                                            <button
                                                                key={mark}
                                                                type="button"
                                                                disabled={isDisabled}
                                                                onClick={() => handleTogglePreferredSubUnitMark(unit.unitNumber, su.id, mark)}
                                                                title={
                                                                    maxUnitMark < mark
                                                                        ? `குறைந்தபட்சம் ${mark} Mark தேவை`
                                                                        : choiceNotAllowed
                                                                        ? `${mark}M பிரிவில் Internal Choice இல்லை`
                                                                        : choiceQuotaFull
                                                                        ? `${mark}M பிரிவுக்கான சாய்ஸ் ஏற்கனவே முழுமையாக அமைக்கப்பட்டது`
                                                                        : unitMarkFull
                                                                        ? `அலகு ${unit.unitNumber}: மீதமுள்ள மதிப்பெண் (${Math.max(0, remainingUnitMarks)}M) போதாது`
                                                                        : sectionMarkFull
                                                                        ? `${mark}M பிரிவுக்கான வினாக்கள் (${maxSectionCount}Q) முழுமையாகத் தேர்வு செய்யப்பட்டுவிட்டன`
                                                                        : isUserSelected
                                                                        ? `${su.name}: ${label} யூசர் தேர்வு (மீண்டும் கிளிக் செய்தால் நீங்கும்)`
                                                                        : isUserChoice
                                                                        ? `${su.name}: ${label} இன்டர்னல் சாய்ஸ் (OR)`
                                                                        : isSystemChoice
                                                                        ? `${su.name}: ${label} சிஸ்டம் இன்டர்னல் சாய்ஸ் (OR)`
                                                                        : isSystemSelected
                                                                        ? `${su.name}: ${label} சிஸ்டம் தேர்வு (கிளிக் செய்தால் யூசர் தேர்வாக மாறும்)`
                                                                        : isChoiceMode
                                                                        ? `${su.name} பாடத்தில் ${label} இன்டர்னல் சாய்ஸ் (OR) தேர்வு செய்யவும்`
                                                                        : `${su.name} பாடத்தில் ${label} தேர்வு செய்யவும்`
                                                                }
                                                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${btnStyle}`}
                                                            >
                                                                {label}
                                                                {hasOptionA ? ' அ' : ''}
                                                                {isAnyChoice ? ' ஆ' : ''}
                                                                {regCount > 1 ? ` ×${regCount}` : ''}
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
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleResetToAdmin}
                            disabled={isSaving}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold hover:bg-slate-50 transition disabled:opacity-50"
                            title="Admin இயல்புநிலைக்கு மீட்டமை"
                        >
                            <RotateCcw size={15} />
                            Default
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleResetSelections()}
                            disabled={isSaving}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs sm:text-sm font-bold hover:bg-rose-100 transition disabled:opacity-50"
                            title="அனைத்து தேர்வுகளையும் நீக்கு"
                        >
                            <RotateCcw size={15} />
                            Reset
                        </button>
                    </div>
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
                    <span>{isSaving ? 'Saving...' : 'Save'}</span>
                    <ArrowRight size={16} />
                </button>
            </div>
        </div>
    );
};

export default WeightageConfigView;
