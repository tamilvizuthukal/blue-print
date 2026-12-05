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
    FileText,
    Grid2X2,
    PencilLine,
    ChartNoAxesCombined,
    Scale,
    Lock
} from 'lucide-react';
import { BlueprintMatrix } from './BlueprintMatrix';
import { QuestionEntryForm } from './QuestionEntryForm';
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
    const onPageChangeRef = useRef(onPageChange);
    onPageChangeRef.current = onPageChange;
    useEffect(() => {
        onPageChangeRef.current?.(activePage);
    }, [activePage]);
    const [activeEntryCategory, setActiveEntryCategory] = useState<'question' | 'answer'>('question');
    const [collapseQuestionTabs, setCollapseQuestionTabs] = useState(true);
    useEffect(() => {
        if (!blueprint) return;
        
        const isTextEmpty = (html?: string) => {
            if (!html) return true;
            if (html.includes('<img')) return false;
            const clean = html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
            return clean === '';
        };

        const hasQuestionStarted = blueprint.items.some(item => 
            (item.questionText && !isTextEmpty(item.questionText)) ||
            (item.hasInternalChoice && item.questionTextB && !isTextEmpty(item.questionTextB))
        );

        const hasAnswerStarted = blueprint.items.some(item => 
            (item.answerText && !isTextEmpty(item.answerText)) ||
            (item.hasInternalChoice && item.answerTextB && !isTextEmpty(item.answerTextB)) ||
            item.discourseId || 
            item.discourseIdB || 
            (item.structuredAnswers && item.structuredAnswers.length > 0) ||
            (item.structuredAnswersB && item.structuredAnswersB.length > 0) ||
            (item.furtherInfo && item.furtherInfo.trim() !== '') ||
            (item.furtherInfoB && item.furtherInfoB.trim() !== '')
        );

        const Toast = Swal.mixin({
            toast: true,
            position: 'top-end',
            showConfirmButton: false,
            timer: 4500,
            timerProgressBar: true
        });

        // 1. Question Paper Alert
        let qIcon: 'success' | 'warning' | 'error' = 'error';
        let qText = '';
        if (blueprint.isQuestionConfirmed) {
            qIcon = 'success';
            qText = 'Question Paper Confirmed';
        } else if (hasQuestionStarted) {
            qIcon = 'warning';
            qText = 'Question Paper Pending';
        } else {
            qIcon = 'error';
            qText = 'Question Paper Not Started Yet! Please start quickly.';
        }

        // 2. Answer Key Alert
        let aIcon: 'success' | 'warning' | 'error' = 'error';
        let aText = '';
        if (blueprint.isAnswerKeyConfirmed) {
            aIcon = 'success';
            aText = 'Answer Key Confirmed';
        } else if (hasAnswerStarted) {
            aIcon = 'warning';
            aText = 'Answer Key Pending';
        } else {
            aIcon = 'error';
            aText = 'Answer Key Not Started Yet! Please start quickly.';
        }

        // Trigger toasts
        Toast.fire({
            icon: qIcon,
            title: qText,
            background: qIcon === 'success' ? '#f0fdf4' : qIcon === 'warning' ? '#fffbeb' : '#fef2f2',
            color: qIcon === 'success' ? '#166534' : qIcon === 'warning' ? '#92400e' : '#991b1b',
        });

        const timer = setTimeout(() => {
            Toast.fire({
                icon: aIcon,
                title: aText,
                background: aIcon === 'success' ? '#f0fdf4' : aIcon === 'warning' ? '#fffbeb' : '#fef2f2',
                color: aIcon === 'success' ? '#166534' : aIcon === 'warning' ? '#92400e' : '#991b1b',
            });
        }, 800);

        return () => clearTimeout(timer);
    }, [blueprint.id, blueprint.isQuestionConfirmed, blueprint.isAnswerKeyConfirmed]);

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
        <div className="space-y-6">
            {/* Content Area */}
            {activeMode === 'Home' ? <main className="tm-exam-home py-2">
                <div className="tm-exam-hero"><div className="tm-hero-icon"><Grid2X2 size={27}/></div><h1>{blueprint.questionPaperTypeName}</h1><p>{blueprint.examTerm}</p><div className="tm-hero-badges"><span>வகுப்பு {blueprint.classLevel}</span><span>{blueprint.subject}</span><span>{blueprint.totalMarks} மதிப்பெண்கள்</span><span>{blueprint.setId || 'Set A'}</span></div></div>
                <div className="tm-section-title"><div><h2>எதைத் திறக்க வேண்டும்?</h2><p>தேர்வின் பணிப்பகுதி</p></div></div>
                <div className="tm-feature-grid">
                    <button className="tm-feature-card tm-weightage-feature" onClick={() => setActivePage('Weightage')}><span className="tm-feature-icon"><Scale size={23}/></span><strong>Weightage Config</strong><small>யூனிட் வெய்டேஜ் மற்றும் மதிப்பெண்</small>{isWeightageDone && <span className="tm-feature-confirmation">உறுதி</span>}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-blueprint-feature" disabled={!canOpenBlueprint} onClick={() => canOpenBlueprint && setActivePage('Matrix')}><span className="tm-feature-icon"><Grid2X2 size={23}/></span><strong>Blue Print</strong><small>மேட்ரிக்ஸ் மற்றும் weightage</small>{!canOpenBlueprint ? <span className="tm-feature-locked"><Lock size={11}/> வெய்டேஜ் சேமிக்கவும்</span> : blueprint.isConfirmed ? <span className="tm-feature-confirmation">உறுதி</span> : null}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-question-feature" disabled={!canOpenQuestions} onClick={() => canOpenQuestions && setActivePage('Questions')}><span className="tm-feature-icon"><PencilLine size={23}/></span><strong>Question Paper</strong><small>வினா மற்றும் விடை திருத்தம்</small>{!canOpenQuestions ? <span className="tm-feature-locked"><Lock size={11}/> Blue Print சேமிக்கவும்</span> : blueprint.isAnswerKeyConfirmed ? <span className="tm-feature-confirmation">உறுதி</span> : null}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-report-feature" disabled={!canOpenReports} onClick={() => canOpenReports && setActivePage('Reports')}><span className="tm-feature-icon"><FileText size={23}/></span><strong>Reports View</strong><small>Report மற்றும் Answer Key</small>{!canOpenReports && <span className="tm-feature-locked"><Lock size={11}/> கொஸ்டின் சேமிக்கவும்</span>}<span aria-hidden="true">›</span></button>
                    <button className="tm-feature-card tm-analysis-feature" onClick={() => setActivePage('Analysis')}><span className="tm-feature-icon"><ChartNoAxesCombined size={23}/></span><strong>Analysis</strong><small>மதிப்பெண் மற்றும் நிறைவு நிலை</small><span aria-hidden="true">›</span></button>
                </div>
            </main> : <div className={`bg-white rounded-2xl shadow-sm border border-gray-100 ${activeMode === 'Reports' ? 'p-0 border-none bg-transparent shadow-none' : activeMode === 'Questions' ? 'p-0' : activeMode === 'Matrix' ? 'sm:p-6 p-1 border-none sm:border-solid shadow-sm sm:shadow-md' : 'p-6'}`}>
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

                {activeMode === 'Questions' && canOpenQuestions && (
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
                    />
                )}
                {activeMode === 'Reports' && !canOpenReports && <div className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm font-semibold text-amber-800">Reports பக்கத்தைத் திறக்க முதலில் Question Paper-ஐ சேமிக்கவும்.</div>}
                {activeMode === 'Analysis' && <AnalysisScreen blueprint={blueprint} curriculum={curriculum} paperType={paperType} onGoQuestions={() => canOpenQuestions && setActivePage('Questions')} />}
            </div>}
        </div>
    );
});

UniversalBlueprintView.displayName = 'UniversalBlueprintView';

export default UniversalBlueprintView;
