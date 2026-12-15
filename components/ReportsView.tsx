import React, { useState } from 'react';
import Swal from 'sweetalert2';
import { Blueprint, Curriculum, BlueprintItem, QuestionPaperType, Discourse, ReportSettings } from '@/types';
import { Download, FileText, Settings, X, Check, BarChart3, ChartNoAxesCombined, ClipboardList, ZoomIn, ZoomOut, ArrowLeft, ChevronDown } from 'lucide-react';
import { runBulkExportAndMerge } from '../services/pdfExportService';
import AnswerKeyView from './AnswerKeyView';
import { Report1 } from './Report1';
import { Report2 } from './Report2';
import { Report3 } from './Report3';
import { useReportData } from '@/hooks/useReportData';

interface ReportsViewProps {
    blueprint: Blueprint;
    curriculum: Curriculum;
    discourses?: Discourse[];
    paperType?: QuestionPaperType;
    onDownloadPDF: (tab: string) => void;
    onDownloadWord: (tab: string) => void;
    isAdmin?: boolean;
    isWebmaster?: boolean;
    confirmedReports?: Record<string, boolean>;
    onConfirmReport?: (reportId: string) => Promise<void> | void;
    onUpdateReportSettings?: (settings: Blueprint['reportSettings'], perReport?: Blueprint['perReportSettings']) => void;
    onSaveSettings?: () => Promise<void>;
    onMoveItem?: (itemId: string, newUnitId: string, newSectionId: string, newSubUnitId?: string) => void;
    onUpdateItemField?: (id: string, field: keyof BlueprintItem, val: any) => void;
    onConfirmAnswerKey?: () => void;
    defaultTab?: string;
    fitMobileA4?: boolean;
    onBack?: () => void;
    zoom?: number;
    onZoomChange?: (zoom: number) => void;
    hideToolbarZoom?: boolean;
}

export const ReportsView = ({
    blueprint,
    curriculum,
    discourses = [],
    paperType,
    onDownloadPDF,
    onDownloadWord,
    isAdmin = false,
    isWebmaster = false,
    confirmedReports = {},
    onConfirmReport,
    onUpdateReportSettings,
    onSaveSettings,
    onMoveItem,
    onUpdateItemField,
    onConfirmAnswerKey,
    defaultTab = 'report1',
    fitMobileA4 = false,
    onBack,
    zoom: zoomProp,
    onZoomChange,
    hideToolbarZoom = false
}: ReportsViewProps) => {
    const [activeTab, setActiveTab] = useState(defaultTab);
    const previewViewportRef = React.useRef<HTMLDivElement>(null);
    const [previewViewportWidth, setPreviewViewportWidth] = useState(0);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isSavingSettings, setIsSavingSettings] = useState(false);
    const [isExportingAll, setIsExportingAll] = useState(false);
    const [isConfirmingReport, setIsConfirmingReport] = useState(false);
    const [showMobileActions, setShowMobileActions] = useState(false);
    const [internalZoom, setInternalZoom] = useState(1);
    const userZoom = zoomProp !== undefined ? zoomProp : internalZoom;
    const setUserZoom = (updater: number | ((z: number) => number)) => {
        const next = typeof updater === 'function' ? updater(userZoom) : updater;
        if (onZoomChange) onZoomChange(next);
        else setInternalZoom(next);
    };

    const showAdminActions = isAdmin || isWebmaster;

    React.useEffect(() => {
        if (defaultTab) {
            setActiveTab(defaultTab);
        }
    }, [defaultTab]);

    React.useEffect(() => {
        if (!fitMobileA4 || !previewViewportRef.current) return;
        const viewport = previewViewportRef.current;
        const updateWidth = () => setPreviewViewportWidth(viewport.clientWidth);
        updateWidth();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateWidth);
            return () => window.removeEventListener('resize', updateWidth);
        }
        const observer = new ResizeObserver(updateWidth);
        observer.observe(viewport);
        return () => observer.disconnect();
    }, [fitMobileA4]);

    const reportData = useReportData(blueprint, curriculum, discourses);

    const handleSave = async () => {
        try {
            if (blueprint.perReportSettings) {
                Object.entries(blueprint.perReportSettings).forEach(([tab, s]) => {
                    localStorage.setItem(`bp_settings_${blueprint.id}_${tab}`, JSON.stringify(s));
                });
            }
            localStorage.setItem(`bp_settings_${blueprint.id}_${activeTab}`, JSON.stringify(settings));
        } catch (e) {
            console.error("Failed to save to localStorage", e);
        }

        if (onSaveSettings) {
            setIsSavingSettings(true);
            try {
                await onSaveSettings();
                setIsSettingsOpen(false);
                Swal.fire({
                    title: 'Settings Saved',
                    text: 'Settings have been saved successfully.',
                    icon: 'success',
                    timer: 2000,
                    showConfirmButton: false
                });
            } catch (error) {
                console.error("Failed to save settings:", error);
                Swal.fire("Error", "Failed to save settings to database.", "error");
            } finally {
                setIsSavingSettings(false);
            }
        } else {
            setIsSettingsOpen(false);
            Swal.fire({
                title: 'Settings Applied',
                text: 'Settings applied locally for this session.',
                icon: 'info',
                timer: 1500,
                showConfirmButton: false
            });
        }
    };

    const defaultSettings: ReportSettings = {
        fontFamily: 'TAU-Paalai',
        fontFamilyEnglish: 'Georgia',
        headerFontStyle: 'Syne',
        fontSizeBody: 12,
        fontSizeTamil: 12,
        fontSizeEnglish: 11,
        fontSizeTitle: 14,
        lineHeight: 1.2,
        rowHeight: 35,
        columnWidths: {},
        showLogo: true,
        compactMode: false,
        orientation: 'p',
        paperSize: 'A4',
        contentFontSize: 10,
        otherFontSize: 11
    };

    const getSettingsForTab = (tab: string): ReportSettings => {
        let localSettings: Partial<ReportSettings> = {};
        try {
            const stored = localStorage.getItem(`bp_settings_${blueprint.id}_${tab}`);
            if (stored) localSettings = JSON.parse(stored);
        } catch (e) { }

        const defaultOrient = (tab === 'report2' || tab === 'report3') ? 'l' : 'p';
        const globalOrient = blueprint.reportSettings?.orientation;
        const perReportOrient = localSettings.orientation || blueprint.perReportSettings?.[tab]?.orientation;
        const perReport = blueprint.perReportSettings?.[tab];

        return {
            ...defaultSettings,
            ...blueprint.reportSettings,
            ...localSettings,
            ...perReport,
            orientation: perReportOrient || globalOrient || defaultOrient
        };
    };

    const settings = getSettingsForTab(activeTab);
    const isLandscapeA4 = activeTab === 'report2' || activeTab === 'report3';
    const a4PreviewWidth = isLandscapeA4 ? 1122.52 : 793.7; // A4 @96dpi
    const a4PreviewHeight = isLandscapeA4 ? 793.7 : 1122.52;
    const a4FitScale = previewViewportWidth > 0 ? Math.min(1, (previewViewportWidth - 16) / a4PreviewWidth) : 1;
    const effectiveZoom = a4FitScale * userZoom;

    const handleDownloadWord = (tab: string) => {
        if (onDownloadWord) {
            onDownloadWord(tab === 'answerkey' ? 'answerKey' : tab);
        } else {
            Swal.fire("Error", "Word export is not available in this view.", "error");
        }
    };

    const handleExportAllPDFs = async () => {
        setIsExportingAll(true);
        try {
            await runBulkExportAndMerge(blueprint, curriculum, isAdmin || isWebmaster, true);
        } finally {
            setIsExportingAll(false);
        }
    };

    const handleConfirmReport = async () => {
        if (!onConfirmReport || !['report1', 'report2', 'report3'].includes(activeTab) || confirmedReports[activeTab]) return;
        setIsConfirmingReport(true);
        try {
            await onConfirmReport(activeTab);
        } finally {
            setIsConfirmingReport(false);
        }
    };

    const tabs = [
        { id: 'report1', label: 'Report 1', icon: <FileText size={16} /> },
        { id: 'report2', label: 'Report 2', icon: <BarChart3 size={16} /> },
        { id: 'report3', label: 'Report 3', icon: <ChartNoAxesCombined size={16} /> },
        { id: 'answerkey', label: 'Answer Key', icon: <ClipboardList size={16} /> }
    ];

    const actionButtons = showAdminActions ? (
        <>
            {isWebmaster && activeTab !== 'answerkey' && (
                <button
                    onClick={handleConfirmReport}
                    disabled={isConfirmingReport || !!confirmedReports[activeTab] || !onConfirmReport}
                    title={confirmedReports[activeTab] ? 'This report is confirmed' : `Confirm ${activeTab}`}
                    className={`h-9 md:h-10 border transition-all inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold px-3 shadow-sm ${confirmedReports[activeTab] ? 'bg-emerald-50 text-emerald-700 border-emerald-200 cursor-default' : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 disabled:opacity-60'}`}
                >
                    <Check size={15} />
                    <span>{confirmedReports[activeTab] ? 'Confirmed' : isConfirmingReport ? 'Confirming…' : 'Confirm'}</span>
                </button>
            )}
            {isAdmin && (
                <>
                    <button
                        onClick={() => onDownloadPDF(activeTab)}
                        title="High Quality PDF (Export)"
                        className="h-9 md:h-10 bg-white hover:bg-red-50 text-red-700 border border-red-200 hover:border-red-300 transition-all inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold px-3 shadow-sm"
                    >
                        <Download size={15} />
                        <span>HQ PDF</span>
                    </button>
                    <button
                        onClick={() => handleDownloadWord(activeTab)}
                        title="Export as Word Document"
                        className="h-9 md:h-10 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 hover:border-blue-300 transition-all inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold px-3 shadow-sm"
                    >
                        <FileText size={15} />
                        <span>Word</span>
                    </button>
                    <button
                        onClick={() => { setIsSettingsOpen(true); setShowMobileActions(false); }}
                        title="Report Settings"
                        aria-label="Report Settings"
                        className="h-9 md:h-10 bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 hover:text-slate-900 transition-all rounded-lg inline-flex items-center gap-1.5 px-3 justify-center shadow-sm text-xs font-semibold"
                    >
                        <Settings size={16} />
                        <span>Settings</span>
                    </button>
                </>
            )}
            {(isAdmin || isWebmaster) && (
                <button
                    onClick={handleExportAllPDFs}
                    disabled={isExportingAll}
                    title="Export Report 1, Report 2, Report 3 and Answer Key as one PDF"
                    className={`h-9 md:h-10 ${isExportingAll ? 'bg-rose-400 border-rose-400 cursor-not-allowed' : 'bg-rose-600 hover:bg-rose-700 border-rose-600'} text-white border transition-all inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold px-3 shadow-sm`}
                >
                    <Download size={15} />
                    <span>{isExportingAll ? 'Exporting…' : 'All Reports PDF'}</span>
                </button>
            )}
        </>
    ) : null;

    const zoomControls = !hideToolbarZoom ? (
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm shrink-0" aria-label="Report zoom">
            <button
                type="button"
                onClick={() => setUserZoom(z => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                disabled={userZoom <= 0.5}
                title="Zoom Out"
                aria-label="Zoom Out"
                className="p-1.5 md:p-2 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
            >
                <ZoomOut size={15} />
            </button>
            <button
                type="button"
                onClick={() => setUserZoom(1)}
                title="Reset Zoom"
                className="px-1 md:px-1.5 py-1.5 rounded-md text-[10px] md:text-[11px] font-bold text-slate-700 hover:bg-slate-100 min-w-[38px] md:min-w-[44px] text-center transition-colors cursor-pointer tabular-nums"
            >
                {Math.round(userZoom * 100)}%
            </button>
            <button
                type="button"
                onClick={() => setUserZoom(z => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
                disabled={userZoom >= 2.5}
                title="Zoom In"
                aria-label="Zoom In"
                className="p-1.5 md:p-2 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
            >
                <ZoomIn size={15} />
            </button>
        </div>
    ) : null;

    const isPortalReportView = showAdminActions && !hideToolbarZoom;

    return (
        <div className={`w-full text-black reports-container relative ${isPortalReportView ? 'mt-0' : 'mt-10'}`}>
            <style dangerouslySetInnerHTML={{ __html: `
                @media print {
                    .reports-container {
                        overflow: visible !important;
                        position: static !important;
                        padding: 0 !important;
                        margin: 0 !important;
                    }
                    .reports-visible-content, .reports-visible-content > * { zoom: 1 !important; }
                    .reports-visible-content {
                        overflow: visible !important;
                        height: auto !important;
                    }
                    .sticky {
                        position: static !important;
                    }
                }
                
                @media screen {
                    .landscape {
                        transform: scale(0.9);
                        transform-origin: top center;
                        margin-bottom: -100px;
                    }
                }
            ` }} />
            
            <div className={`reports-toolbar sticky z-30 bg-white/95 backdrop-blur-sm mb-4 no-print border-b border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${isPortalReportView ? 'top-0' : 'top-[72px] md:top-[76px]'}`}>
                {isPortalReportView ? (
                    <div className="px-3 md:px-5 py-2.5 md:py-3">
                        {/* Mobile: native-compact header (admin/webmaster) */}
                        <div className="md:hidden space-y-2">
                            <div className="flex items-center gap-2">
                                {onBack && (
                                    <button
                                        type="button"
                                        onClick={onBack}
                                        title="வினாத்தாள் ஹோம் பக்கத்திற்குத் திரும்பு"
                                        className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 w-10 h-10 shrink-0 shadow-sm"
                                        aria-label="Back"
                                    >
                                        <ArrowLeft size={18} />
                                    </button>
                                )}
                                <div className="min-w-0 flex-1">
                                    <div className="text-[11px] font-extrabold text-slate-800 truncate leading-tight">Reports Preview</div>
                                    <div className="text-[10px] font-semibold text-slate-400 truncate leading-tight">A4 Fixed Preview</div>
                                </div>
                                {zoomControls}
                                {showAdminActions && (
                                    <button
                                        type="button"
                                        onClick={() => setShowMobileActions(v => !v)}
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-2.5 h-10 shrink-0 text-xs font-bold shadow-sm"
                                        aria-expanded={showMobileActions}
                                        aria-controls="mobile-report-actions"
                                        title="Actions"
                                    >
                                        <span>Actions</span>
                                        <ChevronDown size={15} className={`transition-transform ${showMobileActions ? 'rotate-180' : ''}`} />
                                    </button>
                                )}
                            </div>

                            <div className="w-full">
                                <div className="reports-tab-list grid grid-cols-4 gap-1 bg-slate-100/90 p-1 border border-slate-200/80 rounded-xl shadow-inner w-full" role="tablist" aria-label="Report pages">
                                    {tabs.map(tab => (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={activeTab === tab.id}
                                            onClick={() => setActiveTab(tab.id)}
                                            className={`reports-tab-button inline-flex items-center justify-center gap-1 text-center px-1 py-1.5 font-semibold transition-all text-[10px] sm:text-[12px] whitespace-nowrap rounded-lg min-w-0 ${activeTab === tab.id ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'}`}
                                        >
                                            <span className={`reports-tab-icon flex items-center justify-center shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5 ${activeTab === tab.id ? 'text-indigo-600' : 'text-slate-500'}`} aria-hidden="true">{tab.icon}</span>
                                            <span className="reports-tab-label truncate">
                                                {tab.id === 'answerkey' ? (<><span className="hidden min-[390px]:inline">Answer Key</span><span className="min-[390px]:hidden">Ans Key</span></>) : tab.label}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {showAdminActions && showMobileActions && (
                                <div id="mobile-report-actions" className="rounded-xl border border-slate-200 bg-slate-50/80 p-2">
                                    <div className="flex flex-wrap gap-2 items-center">
                                        {actionButtons}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Desktop: compact single-row toolbar */}
                        <div className="hidden md:flex items-center gap-3">
                            <div className="flex items-center gap-2 shrink-0">
                                {onBack && (
                                    <button
                                        type="button"
                                        onClick={onBack}
                                        title="வினாத்தாள் ஹோம் பக்கத்திற்குத் திரும்பு"
                                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 px-3 py-2 text-sm font-semibold transition-all cursor-pointer shadow-sm h-10"
                                    >
                                        <ArrowLeft size={16} className="shrink-0" />
                                        <span>Back</span>
                                    </button>
                                )}
                            </div>

                            <div className="flex-1 flex justify-center min-w-0">
                                <div className="reports-tab-list inline-flex items-center bg-slate-100/90 p-1 border border-slate-200/80 overflow-x-auto rounded-xl shadow-inner max-w-full" role="tablist" aria-label="Report pages">
                                    {tabs.map(tab => (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={activeTab === tab.id}
                                            onClick={() => setActiveTab(tab.id)}
                                            className={`reports-tab-button inline-flex items-center justify-center gap-2 text-center px-3 lg:px-4 py-2 font-semibold transition-all text-[13px] lg:text-sm whitespace-nowrap rounded-lg ${activeTab === tab.id ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'}`}
                                        >
                                            <span className={`reports-tab-icon flex items-center justify-center shrink-0 ${activeTab === tab.id ? 'text-indigo-600' : 'text-slate-500'}`} aria-hidden="true">{tab.icon}</span>
                                            <span className="reports-tab-label">{tab.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                                {zoomControls}
                                {showAdminActions && (
                                    <button
                                        type="button"
                                        onClick={() => setShowMobileActions(v => !v)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 px-3 h-10 text-xs font-semibold shadow-sm"
                                        aria-expanded={showMobileActions}
                                        aria-controls="desktop-report-actions"
                                        title="Show actions"
                                    >
                                        <span>Actions</span>
                                        <ChevronDown size={15} className={`transition-transform ${showMobileActions ? 'rotate-180' : ''}`} />
                                    </button>
                                )}
                            </div>
                        </div>

                        {showAdminActions && showMobileActions && (
                            <div id="desktop-report-actions" className="hidden md:block mt-2.5 pt-2.5 border-t border-slate-200/80">
                                <div className="flex flex-wrap gap-2 items-center justify-end">
                                    {actionButtons}
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="px-3 md:px-5 py-3 md:py-3.5">
                        <div className="flex flex-wrap md:flex-nowrap items-center gap-2.5 md:gap-4">
                            <div className="order-1 flex items-center gap-2 shrink-0">
                                {onBack && (
                                    <button
                                        type="button"
                                        onClick={onBack}
                                        title="வினாத்தாள் ஹோம் பக்கத்திற்குத் திரும்பு"
                                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 px-3 py-2 text-sm font-semibold transition-all cursor-pointer shadow-sm h-10"
                                    >
                                        <ArrowLeft size={16} className="shrink-0" />
                                        <span>Back</span>
                                    </button>
                                )}
                            </div>
                            <div className="order-3 md:order-2 w-full md:w-auto md:flex-1 flex justify-center min-w-0">
                                <div className="reports-tab-list inline-flex items-center bg-slate-100/90 p-1 border border-slate-200/80 overflow-x-auto rounded-xl shadow-inner max-w-full" role="tablist" aria-label="Report pages">
                                    {tabs.map(tab => (
                                        <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}
                                            className={`reports-tab-button inline-flex items-center justify-center gap-2 text-center px-3 md:px-4 py-2 font-semibold transition-all text-[13px] md:text-sm whitespace-nowrap rounded-lg ${activeTab === tab.id ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'}`}>
                                            <span className={`reports-tab-icon flex items-center justify-center shrink-0 ${activeTab === tab.id ? 'text-indigo-600' : 'text-slate-500'}`} aria-hidden="true">{tab.icon}</span>
                                            <span className="reports-tab-label">{tab.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="order-2 md:order-3 ml-auto md:ml-0 flex items-center gap-2 shrink-0 flex-wrap justify-end">
                                {!hideToolbarZoom && (
                                    <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm" aria-label="Report zoom">
                                        <button type="button" onClick={() => setUserZoom(z => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))} disabled={userZoom <= 0.5} title="Zoom Out" aria-label="Zoom Out" className="p-2 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"><ZoomOut size={15} /></button>
                                        <button type="button" onClick={() => setUserZoom(1)} title="Reset Zoom" className="px-1.5 py-1.5 rounded-md text-[11px] font-bold text-slate-700 hover:bg-slate-100 min-w-[44px] text-center transition-colors cursor-pointer tabular-nums">{Math.round(userZoom * 100)}%</button>
                                        <button type="button" onClick={() => setUserZoom(z => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))} disabled={userZoom >= 2.5} title="Zoom In" aria-label="Zoom In" className="p-2 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"><ZoomIn size={15} /></button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            <div ref={previewViewportRef} className={`reports-preview-viewport w-full overflow-auto custom-scrollbar py-2 sm:py-3 ${effectiveZoom > a4FitScale ? 'is-zoomed' : ''}`}>
                <div className="reports-visible-content flex flex-col items-center min-w-full px-2" style={{
                    fontFamily: `${settings.fontFamilyEnglish || 'Georgia'}, ${settings.fontFamily}, serif`,
                    fontSize: `${settings.fontSizeBody}pt`,
                }}>
                    <div
                        className="a4-preview-sheet bg-white shadow-sm ring-1 ring-slate-200/70 mx-auto"
                        style={{
                            width: `${a4PreviewWidth}px`,
                            minWidth: `${a4PreviewWidth}px`,
                            minHeight: `${a4PreviewHeight}px`,
                            zoom: effectiveZoom,
                        }}
                    >
                        {activeTab === 'report3' && <Report3 blueprint={blueprint} data={reportData} />}
                        {activeTab === 'report2' && <Report2 blueprint={blueprint} data={reportData} />}
                        {activeTab === 'report1' && <Report1 blueprint={blueprint} data={reportData} />}
                        {activeTab === 'answerkey' && (
                            <AnswerKeyView blueprint={blueprint} curriculum={curriculum} discourses={discourses} isExportMode={false} settings={getSettingsForTab('answerkey')} onConfirmAnswerKey={onConfirmAnswerKey} />
                        )}
                    </div>
                </div>
            </div>

            {isSettingsOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm no-print">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="bg-gray-50 px-6 py-4 border-b flex justify-between items-center">
                            <h3 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                                <Settings className="text-blue-600" size={20} />
                                Report Settings
                            </h3>
                            <button onClick={() => setIsSettingsOpen(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
                        </div>
                        <div className="p-6 space-y-5">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-gray-700">Paper Size</label>
                                    <select
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-bold"
                                        value={settings.paperSize || 'A4'}
                                        onChange={(e) => {
                                            const newVal = e.target.value as 'A4' | 'Legal';
                                            const updatedSettings = { ...settings, paperSize: newVal };
                                            const newPer = { ...(blueprint.perReportSettings || {}), [activeTab]: updatedSettings };
                                            try { localStorage.setItem(`bp_settings_${blueprint.id}_${activeTab}`, JSON.stringify(updatedSettings)); } catch (err) { }
                                            onUpdateReportSettings && onUpdateReportSettings(blueprint.reportSettings, newPer);
                                        }}
                                    >
                                        <option value="A4">A4</option><option value="Legal">Legal</option>
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-gray-700">Orientation</label>
                                    <select
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-bold"
                                        value={settings.orientation || 'p'}
                                        onChange={(e) => {
                                            const newVal = e.target.value as 'p' | 'l';
                                            const updatedSettings = { ...settings, orientation: newVal };
                                            const newPer = { ...(blueprint.perReportSettings || {}), [activeTab]: updatedSettings };
                                            try { localStorage.setItem(`bp_settings_${blueprint.id}_${activeTab}`, JSON.stringify(updatedSettings)); } catch (err) { }
                                            onUpdateReportSettings && onUpdateReportSettings(blueprint.reportSettings, newPer);
                                        }}
                                    >
                                        <option value="p">Portrait</option><option value="l">Landscape</option>
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-gray-700">Tamil Font</label>
                                    <select
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-bold"
                                        value={settings.fontFamily}
                                        onChange={(e) => {
                                            const updatedSettings = { ...settings, fontFamily: e.target.value };
                                            const newPer = { ...(blueprint.perReportSettings || {}), [activeTab]: updatedSettings };
                                            try { localStorage.setItem(`bp_settings_${blueprint.id}_${activeTab}`, JSON.stringify(updatedSettings)); } catch (err) { }
                                            onUpdateReportSettings && onUpdateReportSettings(blueprint.reportSettings, newPer);
                                        }}
                                    >
                                        <option value="TAU-Paalai">TAU-Paalai</option>
                                        <option value="Latha">Latha</option>
                                        <option value="TAU-Achu">TAU-Achu</option>
                                        <option value="TAU-Ezhil">TAU-Ezhil</option>
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-gray-700">Tamil Font Size</label>
                                    <input
                                        type="number" step="0.5"
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-bold"
                                        value={settings.fontSizeTamil || 12}
                                        onChange={(e) => {
                                            const updatedSettings = { ...settings, fontSizeTamil: parseFloat(e.target.value) };
                                            const newPer = { ...(blueprint.perReportSettings || {}), [activeTab]: updatedSettings };
                                            try { localStorage.setItem(`bp_settings_${blueprint.id}_${activeTab}`, JSON.stringify(updatedSettings)); } catch (err) { }
                                            onUpdateReportSettings && onUpdateReportSettings(blueprint.reportSettings, newPer);
                                        }}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-gray-700">English Font</label>
                                    <select
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-bold"
                                        value={settings.fontFamilyEnglish || 'Times New Roman'}
                                        onChange={(e) => {
                                            const updatedSettings = { ...settings, fontFamilyEnglish: e.target.value };
                                            const newPer = { ...(blueprint.perReportSettings || {}), [activeTab]: updatedSettings };
                                            try { localStorage.setItem(`bp_settings_${blueprint.id}_${activeTab}`, JSON.stringify(updatedSettings)); } catch (err) { }
                                            onUpdateReportSettings && onUpdateReportSettings(blueprint.reportSettings, newPer);
                                        }}
                                    >
                                        <option value="Times New Roman">Times New Roman</option>
                                        <option value="Georgia">Georgia</option>
                                        <option value="Arial">Arial</option>
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-bold text-gray-700">English Font Size</label>
                                    <input
                                        type="number" step="0.5"
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 font-bold"
                                        value={settings.fontSizeEnglish || settings.fontSizeBody || 11}
                                        onChange={(e) => {
                                            const val = parseFloat(e.target.value);
                                            const updatedSettings = { ...settings, fontSizeEnglish: val, fontSizeBody: val };
                                            const newPer = { ...(blueprint.perReportSettings || {}), [activeTab]: updatedSettings };
                                            try { localStorage.setItem(`bp_settings_${blueprint.id}_${activeTab}`, JSON.stringify(updatedSettings)); } catch (err) { }
                                            onUpdateReportSettings && onUpdateReportSettings(blueprint.reportSettings, newPer);
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                        <div className="bg-gray-50 px-6 py-4 flex justify-end gap-3">
                            <button onClick={() => setIsSettingsOpen(false)} className="px-6 py-3 rounded-xl font-bold text-gray-600 hover:bg-gray-200">Cancel</button>
                            <button onClick={handleSave} disabled={isSavingSettings} className="bg-blue-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-blue-700 flex items-center gap-2 transition-all shadow-lg shadow-blue-100 disabled:opacity-50">
                                {isSavingSettings ? 'Saving...' : <><Check size={20} /> Save Settings</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
