import React, { useState, useEffect, useCallback, useImperativeHandle, useRef } from 'react';
import Swal from 'sweetalert2';
import {
    Blueprint,
    Curriculum,
    BlueprintItem,
    QuestionPaperType,
    Discourse,
    UnitWeightage
} from '@/types';
import {
    ArrowLeft,
    FileText,
    GraduationCap,
    Grid2X2,
    PencilLine,
    ChartNoAxesCombined,
    Scale,
    Lock
} from 'lucide-react';
import { BlueprintMatrix } from './BlueprintMatrix';
import { QuestionEntryForm } from './QuestionEntryForm';
import { AdminNativeQuestionEditor } from './AdminNativeQuestionEditor';
import { ReportsView } from './ReportsView';
import { WeightageConfigView } from './WeightageConfigView';
import { SummaryTable } from './SummaryTable';
import { AnalysisScreen } from './TeacherMobileApp';

interface UniversalBlueprintViewProps {
    blueprint: Blueprint;
    curriculum: Curriculum;
    paperType?: QuestionPaperType;
    discourses?: Discourse[];
    onBack: () => void;
    onUpdateItemField: (id: string, field: keyof BlueprintItem, val: any) => void;
    onMoveItem: (itemId: string, newUnitId: string, newSectionId: string, newSubUnitId?: string) => void;
    onSave: () => Promise<void>;
    onRegenerate: () => void;
    onConfirm: () => Promise<void>;
    onConfirmQuestions?: () => Promise<void> | void;
    onConfirmAnswerKey?: () => Promise<void> | void;
    onConfirmReport?: (reportId: string) => Promise<void> | void;
    onDownloadPDF: (type: string) => void;
    onDownloadWord: (type: string) => void;
    onUpdateReportSettings?: (settings: Blueprint['reportSettings'], perReport?: Blueprint['perReportSettings']) => void;
    onSaveSettings?: () => Promise<void>;
    onSaveWeightages?: (weightages: UnitWeightage[], shouldRegenerate: boolean) => Promise<void>;
    onSaveBlueprint?: () => Promise<void>;
    onSaveQuestions?: () => Promise<void>;
    isSaving?: boolean;
    isAdmin?: boolean;
    isWebmaster?: boolean;
    teacherName?: string;
    teacherPen?: string;
    teacherSchool?: string;
    teacherMobile?: string;
    initialPage?: 'home' | 'Weightage' | 'Matrix' | 'Questions' | 'Reports' | 'Analysis';
    onPageChange?: (page: 'home' | 'Weightage' | 'Matrix' | 'Questions' | 'Reports' | 'Analysis') => void;
}

export interface UniversalBlueprintViewHandle {
    /** Returns true if back was handled inside the exam view (navigated to menu). Returns false if already on menu so caller should exit to dashboard. */
    goBack: () => boolean;
    getActivePage: () => 'home' | 'Weightage' | 'Matrix' | 'Questions' | 'Reports' | 'Analysis';
}

const UniversalBlueprintView = React.forwardRef<UniversalBlueprintViewHandle, UniversalBlueprintViewProps>(({
    blueprint,
    curriculum,
    paperType,
    discourses = [],
    isAdmin,
    isWebmaster = false,
    teacherName,
    teacherPen,
    teacherSchool,
    teacherMobile,
    onBack,
    onUpdateItemField,
    onMoveItem,
    onSave,
    onRegenerate,
    onConfirm,
    onConfirmQuestions,
    onConfirmAnswerKey,
    onConfirmReport,
    onDownloadPDF,
    onDownloadWord,
    onUpdateReportSettings,
    onSaveSettings,
    onSaveWeightages,
    onSaveBlueprint,
    onSaveQuestions,
    isSaving = false,
    initialPage = 'home',
    onPageChange
}, ref) => {
    const [activePage, setActivePage] = useState<'home' | 'Weightage' | 'Matrix' | 'Questions' | 'Reports' | 'Analysis'>(initialPage);
    const [activeEntryCategory, setActiveEntryCategory] = useState<'question' | 'answer'>('question');
    const [collapseQuestionTabs] = useState(true);
    const onPageChangeRef = useRef(onPageChange);
    onPageChangeRef.current = onPageChange;
    const prevPageRef = useRef(activePage);
    const handlingPopRef = useRef(false);

    useEffect(() => {
        onPageChangeRef.current?.(activePage);
        const prev = prevPageRef.current;
        prevPageRef.current = activePage;
        if (typeof window !== 'undefined' && prev === 'home' && activePage !== 'home' && !handlingPopRef.current) {
            window.history.pushState({ ...(window.history.state || {}), ubvSubPage: activePage }, '');
        }
        handlingPopRef.current = false;
    }, [activePage]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const onPopState = () => {
            if (prevPageRef.current !== 'home') {
                handlingPopRef.current = true;
                setActivePage('home');
            }
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, []);

    const activeMode = activePage === 'home' ? 'Home' : activePage;

    const isWeightageDone = !!(blueprint.isWeightageConfigured || blueprint.isConfirmed);
    const isBlueprintDone = !!(blueprint.isBlueprintSaved || blueprint.isConfirmed);
    const isQuestionsDone = !!(blueprint.isQuestionsSaved || blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed);

    const canOpenBlueprint = !!isAdmin || isWeightageDone;
    const canOpenQuestions = !!isAdmin || isBlueprintDone;
    const canOpenReports = !!isAdmin || isQuestionsDone;

    const goBack = useCallback((): boolean => {
        if (activePage !== 'home') {
            setActivePage('home');
            return true;
        }
        return false;
    }, [activePage]);

    useImperativeHandle(ref, () => ({ goBack, getActivePage: () => activePage }), [goBack, activePage]);

    return (
        <div className="ubv-dark-scope space-y-6">
            {/* Content Area */}
            {activeMode === 'Home' ? <div className="tm-exam-home max-w-4xl mx-auto px-5 sm:px-8 md:px-10 py-6">
                {(isAdmin || isWebmaster) && (
                    <div className="mb-3 space-y-2.5">
                        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/90 px-3 py-2 shadow-sm">
                            <button
                                type="button"
                                onClick={onBack}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
                            >
                                <ArrowLeft size={15} />
                                <span>QP Home</span>
                            </button>
                        </div>
                        {(teacherName || teacherPen || teacherSchool || teacherMobile) && (
                            <div className="w-full rounded-xl border border-indigo-100 bg-white px-4 py-3 shadow-sm">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    {teacherName && <span className="text-sm font-extrabold text-slate-900 leading-tight">{teacherName}</span>}
                                    {teacherPen && (
                                        <span className="inline-flex items-center rounded-md bg-indigo-50 border border-indigo-100 px-2 py-0.5 text-[11px] font-black tracking-wide text-indigo-700">
                                            PEN: {teacherPen}
                                        </span>
                                    )}
                                </div>
                                {teacherSchool && <div className="mt-1 text-xs font-semibold text-slate-600 leading-snug">{teacherSchool}</div>}
                                {teacherMobile && <div className="mt-1 text-xs font-semibold text-slate-600 leading-snug">Mobile: {teacherMobile}</div>}
                            </div>
                        )}
                    </div>
                )}
                {(() => {
                    const rawClass = String(blueprint.classLevel ?? '').trim();
                    const classNum = rawClass === 'SSLC' ? '11' : rawClass;
                    return (
                        <div className="tm-exam-hero">
                            <div className="tm-hero-class-bg" aria-hidden="true">{classNum}</div>
                            <div className="tm-hero-top-row">
                                <div className="tm-hero-icon"><GraduationCap size={27}/></div>
                                <span className="tm-hero-exam-name">{blueprint.examTerm}</span>
                            </div>
                            <h1 className="tm-hero-subject">{blueprint.subject} · {blueprint.setId || 'Set A'}</h1>
                            <div className="tm-hero-meta-line">
                                <span className="tm-hero-type">{blueprint.questionPaperTypeName}</span>
                                <span className="tm-hero-badge">{blueprint.totalMarks} Mark</span>
                            </div>
                        </div>
                    );
                })()}
                <div className="tm-section-title"><div><h2>What would you like to open?</h2><p>Exam Workspace</p></div></div>
                <div className="tm-feature-grid">
                    <button className="tm-feature-card tm-weightage-feature" onClick={() => setActivePage('Weightage')}><span className="tm-feature-icon"><Scale size={23}/></span><strong>Weightage Config</strong><small>Unit Weightage &amp; Marks</small>{isWeightageDone && <span className="tm-feature-confirmation">Confirmed</span>}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-blueprint-feature" disabled={!canOpenBlueprint} onClick={() => canOpenBlueprint && setActivePage('Matrix')}><span className="tm-feature-icon"><Grid2X2 size={23}/></span><strong>Blue Print</strong><small>Matrix &amp; Weightage</small>{!canOpenBlueprint ? <span className="tm-feature-locked"><Lock size={11}/> Save Weightage First</span> : blueprint.isConfirmed ? <span className="tm-feature-confirmation">Confirmed</span> : null}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-question-feature" disabled={!canOpenQuestions} onClick={() => canOpenQuestions && setActivePage('Questions')}><span className="tm-feature-icon"><PencilLine size={23}/></span><strong>Question Paper</strong><small>Questions &amp; Answers</small>{!canOpenQuestions ? <span className="tm-feature-locked"><Lock size={11}/> Save Blueprint First</span> : (blueprint.isQuestionConfirmed || blueprint.isAnswerKeyConfirmed) ? <span className="tm-feature-confirmation">Confirmed</span> : null}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-report-feature" disabled={!canOpenReports} onClick={() => canOpenReports && setActivePage('Reports')}><span className="tm-feature-icon"><FileText size={23}/></span><strong>Reports View</strong><small>Reports &amp; Answer Key</small>{!canOpenReports && <span className="tm-feature-locked"><Lock size={11}/> Save Questions First</span>}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-analysis-feature" onClick={() => setActivePage('Analysis')}><span className="tm-feature-icon"><ChartNoAxesCombined size={23}/></span><strong>Analysis</strong><small>Marks &amp; Completion</small><span aria-hidden="true">›</span></button>
                </div>
            </div> : <div className={`bg-white rounded-2xl shadow-sm border border-gray-100 ${activeMode === 'Reports' ? 'p-0 border-none bg-transparent shadow-none' : activeMode === 'Questions' ? 'p-0' : activeMode === 'Matrix' ? 'sm:p-6 p-1 border-none sm:border-solid shadow-sm sm:shadow-md' : 'p-6'}`}>
                {activeMode === 'Weightage' && (
                    <WeightageConfigView
                        blueprint={blueprint}
                        curriculum={curriculum}
                        paperType={paperType}
                        isSaving={isSaving}
                        readOnly={!!blueprint.isLocked && !isAdmin}
                        onSaveWeightages={async (weightages, shouldRegenerate) => {
                            if (onSaveWeightages) {
                                await onSaveWeightages(weightages, shouldRegenerate);
                            }
                            setActivePage('Matrix');
                        }}
                        onBack={() => setActivePage('home')}
                    />
                )}

                {activeMode === 'Matrix' && canOpenBlueprint && (
                    <BlueprintMatrix
                        blueprint={blueprint}
                        curriculum={curriculum}
                        onUpdateItem={onUpdateItemField}
                        onMoveItem={onMoveItem}
                        paperType={paperType!}
                        isAdmin={isAdmin}
                        readOnly={blueprint.isConfirmed && !isAdmin}
                        onRegenerate={onRegenerate}
                        onConfirm={onConfirm}
                        onSave={onSaveBlueprint || onSave}
                        isSaving={isSaving}
                        onBack={() => setActivePage('home')}
                    />
                )}

                {activeMode === 'Matrix' && !canOpenBlueprint && <div className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm font-semibold text-amber-800">Blue Print பக்கத்தைத் திறக்க முதலில் Weightage Config-ஐ சேமிக்கவும்.</div>}

                {activeMode === 'Questions' && canOpenQuestions && (isAdmin || isWebmaster) && (
                    <AdminNativeQuestionEditor
                        blueprint={blueprint}
                        curriculum={curriculum}
                        paperType={paperType}
                        discourses={discourses}
                        onUpdateItemField={onUpdateItemField}
                        onSave={onSaveQuestions || onSave}
                        onConfirmAnswerKey={onConfirmAnswerKey}
                        onBack={() => setActivePage('home')}
                        isSaving={isSaving}
                    />
                )}
                {activeMode === 'Questions' && canOpenQuestions && !(isAdmin || isWebmaster) && (
                    <QuestionEntryForm
                        blueprint={blueprint}
                        onUpdateItem={onUpdateItemField}
                        onSave={onSaveQuestions || onSave}
                        isSaving={isSaving}
                        paperType={paperType}
                        isAdmin={isAdmin}
                        onConfirmQuestions={onConfirmQuestions}
                        onConfirmAnswerKey={onConfirmAnswerKey}
                        collapseQuestionTabs={collapseQuestionTabs}
                        activeEntryCategory={activeEntryCategory}
                        onChangeEntryCategory={setActiveEntryCategory}
                    />
                )}
                {activeMode === 'Questions' && !canOpenQuestions && <div className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm font-semibold text-amber-800">வினா மற்றும் விடைப் பக்கத்தைத் திறக்க முதலில் Blue Print-ஐ சேமிக்கவும்.</div>}

                {activeMode === 'Reports' && canOpenReports && (
                    <ReportsView
                        blueprint={blueprint}
                        curriculum={curriculum}
                        discourses={discourses}
                        paperType={paperType}
                        onDownloadPDF={onDownloadPDF}
                        onDownloadWord={onDownloadWord}
                        isAdmin={isAdmin}
                        isWebmaster={isWebmaster}
                        confirmedReports={blueprint.confirmedReports}
                        onConfirmReport={onConfirmReport}
                        onMoveItem={onMoveItem}
                        onUpdateItemField={onUpdateItemField}
                        onUpdateReportSettings={onUpdateReportSettings}
                        onSaveSettings={onSaveSettings}
                        onConfirmAnswerKey={onConfirmAnswerKey}
                        onBack={() => setActivePage('home')}
                    />
                )}
                {activeMode === 'Reports' && !canOpenReports && <div className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm font-semibold text-amber-800">Reports பக்கத்தைத் திறக்க முதலில் Question Paper-ஐ சேமிக்கவும்.</div>}
                {activeMode === 'Analysis' && <AnalysisScreen blueprint={blueprint} curriculum={curriculum} paperType={paperType} onGoQuestions={() => canOpenQuestions && setActivePage('Questions')} onBack={() => setActivePage('home')} />}
            </div>}
        </div>
    );
});

UniversalBlueprintView.displayName = 'UniversalBlueprintView';

export default UniversalBlueprintView;
