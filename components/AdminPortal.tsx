
import React, { useState, useEffect, useRef } from 'react';
import Swal from 'sweetalert2';
import {
    LayoutDashboard, BookOpen, Settings, FileType, List, Users, Menu, X, LogOut, FileText, ChevronLeft, ChevronRight, Save, Download, ClipboardList, RefreshCw, CheckCircle, Sliders, Book, CalendarDays, Bot
} from 'lucide-react';

import { User, Blueprint, ClassLevel, SubjectType, ExamTerm, BlueprintItem, Curriculum, QuestionPaperType, Discourse, KnowledgeLevel } from '../types';
import AdminDashboard from './AdminDashboard';
import AdminCurriculumManager from './AdminCurriculumManager';
import AdminExamConfigManager from './AdminExamConfigManager';
import AdminPaperTypeManager from './AdminPaperTypeManager';
import AdminUserManager from './AdminUserManager';
import AdminDiscourseManager from './AdminDiscourseManager';
import AdminQuestionPaperManager from './AdminQuestionPaperManager';
import AdminQuestionConsolidator from './AdminQuestionConsolidator';
import AdminAssignmentManager from './AdminAssignmentManager';
import AdminTeacherDetailsView from './AdminTeacherDetailsView';
import AdminAppSettingsManager from './AdminAppSettingsManager';
import AdminDictionaryManager from './AdminDictionaryManager';
import { AdminGrammarRulesManager } from './AdminGrammarRulesManager';
import AdminManageExams from './AdminManageExams';
import TextbookViewer from './TextbookViewer';
import AdminAutomationManager from './AdminAutomationManager';
import { getCurriculum, getQuestionPaperTypes, saveBlueprint, getDB, initDB, filterCurriculumByTerm, getDiscourses, getBlueprintById, generateBlueprintTemplate, getUsers } from '../services/db';
import UniversalBlueprintView from './UniversalBlueprintView';
import { useExport } from '@/hooks/useExport';
import { ensureBlueprintItemsHaveQNo } from '../utils/reportCalculations';

const GraduationCap = ({ size, className }: { size: number, className?: string }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
);

const AdminPortal = ({ user, onLogout }: { user: User, onLogout: () => void }) => {
    const { handleDownloadPDF: exportPDF, handleDownloadWord: exportWord } = useExport();
    const [activeTab, setActiveTab] = useState<'dashboard' | 'curriculum' | 'config' | 'papertype' | 'users' | 'discourses' | 'blueprints' | 'consolidated' | 'assignment' | 'teacher_details' | 'settings' | 'dictionary' | 'grammar_rules' | 'manage_exams' | 'textbook' | 'automation'>(() => {
        const saved = localStorage.getItem('admin_active_tab');
        // Migrate old 'reports' tab to dashboard
        if (saved === 'reports') return 'dashboard';
        return (saved as any) || 'dashboard';
    });
    const [isSidebarOpen, setSidebarOpen] = useState(false);
    const [isDesktopCollapsed, setDesktopCollapsed] = useState(() => {
        const saved = localStorage.getItem('admin_sidebar_collapsed');
        return saved === 'true';
    });

    useEffect(() => {
        localStorage.setItem('admin_active_tab', activeTab);
    }, [activeTab]);

    useEffect(() => {
        localStorage.setItem('admin_sidebar_collapsed', String(isDesktopCollapsed));
    }, [isDesktopCollapsed]);

    // Viewing/Editing Paper State
    const [viewingBlueprint, setViewingBlueprint] = useState<Blueprint | null>(null);
    const [curriculum, setCurriculum] = useState<Curriculum | null>(null);
    const [paperTypes, setPaperTypes] = useState<QuestionPaperType[]>([]);
    const [discourses, setDiscourses] = useState<Discourse[]>([]);
    const [users, setUsers] = useState<User[]>([]);
    const [isSaving, setIsSaving] = useState(false);
    const [isUserMenuOpen, setUserMenuOpen] = useState(false);
    const blueprintRef = useRef<Blueprint | null>(null);
    const userMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!isUserMenuOpen) return;
        const handleClickOutside = (event: MouseEvent | TouchEvent) => {
            if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
                setUserMenuOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setUserMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isUserMenuOpen]);

    useEffect(() => {
        blueprintRef.current = viewingBlueprint;
    }, [viewingBlueprint]);

    useEffect(() => {
        const load = async () => {
            const [types, disc, allUsers] = await Promise.all([
                getQuestionPaperTypes(),
                getDiscourses(),
                getUsers().catch(() => [] as User[])
            ]);
            setPaperTypes(types);
            setDiscourses(disc);
            setUsers(allUsers);
        };
        load();
    }, []);

    useEffect(() => {
        const load = async () => {
            if (viewingBlueprint) {
                const cur = await getCurriculum(viewingBlueprint.classLevel, viewingBlueprint.subject);
                const db = getDB() || await initDB();
                setCurriculum(filterCurriculumByTerm(db, cur, viewingBlueprint.examTerm));
            } else {
                setCurriculum(null);
            }
        };
        load();
    }, [viewingBlueprint]);

    const handleEditBlueprint = async (bp: Blueprint) => {
        try {
            const fullBp = await getBlueprintById(bp.id);
            if (fullBp) {
                const db = getDB() || await initDB();
                const paperType = paperTypes.find(p => p.id === fullBp.questionPaperTypeId);
                const cur = db.curriculums.find(c => c.classLevel === fullBp.classLevel && c.subject === fullBp.subject);
                const filteredCur = filterCurriculumByTerm(db, cur, fullBp.examTerm);
                
                const bpWithQNo = {
                    ...fullBp,
                    items: ensureBlueprintItemsHaveQNo(fullBp.items, filteredCur || null, paperType)
                };
                setViewingBlueprint(bpWithQNo);
            } else {
                Swal.fire("Error", "Could not load full blueprint data", "error");
            }
        } catch (error) {
            console.error("Failed to load blueprint:", error);
            Swal.fire("Error", "Failed to load blueprint details", "error");
        }
    };

    const handleSaveBlueprint = async () => {
        const latestBlueprint = blueprintRef.current;
        if (!latestBlueprint) return;
        setIsSaving(true);
        try {
            await saveBlueprint(latestBlueprint);
            Swal.fire("Saved", "Blueprint saved successfully!", "success");
        } finally {
            setIsSaving(false);
        }
    };

    const handleConfirmBlueprint = async () => {
        if (!viewingBlueprint) return;
        const previous = viewingBlueprint;
        const confirmed = { ...previous, isConfirmed: true };
        setViewingBlueprint(confirmed);
        setIsSaving(true);
        try {
            await saveBlueprint(confirmed);
            await Swal.fire("Confirmed", "Blueprint pattern confirmed successfully!", "success");
        } catch (error) {
            setViewingBlueprint(previous);
            const reason = error instanceof Error ? error.message : 'Could not save blueprint confirmation.';
            await Swal.fire('Confirmation failed', reason, 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleConfirmQuestions = async () => {
        if (!viewingBlueprint) return;
        const confirmed = { ...viewingBlueprint, isQuestionConfirmed: true, isAnswerKeyConfirmed: true };
        setViewingBlueprint(confirmed);
        setIsSaving(true);
        try {
            await saveBlueprint(confirmed);
            Swal.fire("Confirmed", "Question Paper & Answer Key confirmed successfully!", "success");
        } finally {
            setIsSaving(false);
        }
    };

    const handleConfirmAnswerKey = handleConfirmQuestions;

    const handleConfirmReport = async (reportId: string) => {
        if (!viewingBlueprint || user.role !== 'WEBMASTER') return;
        const previous = viewingBlueprint;
        const confirmed = {
            ...previous,
            confirmedReports: { ...(previous.confirmedReports || {}), [reportId]: true },
        };
        setViewingBlueprint(confirmed);
        setIsSaving(true);
        try {
            await saveBlueprint(confirmed);
            const reportName = reportId.replace('report', 'Report ');
            await Swal.fire('Confirmed', `${reportName} confirmed successfully.`, 'success');
        } catch (error) {
            setViewingBlueprint(previous);
            const reason = error instanceof Error ? error.message : 'Could not save confirmation.';
            await Swal.fire('Confirmation failed', reason, 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const updateItemField = (id: string, field: keyof BlueprintItem | Partial<BlueprintItem>, val?: any) => {
        setViewingBlueprint(prev => {
            if (!prev) return prev;
            const newItems = prev.items.map(item => {
                if (item.id !== id) return item;
                let updated = { ...item };
                if (typeof field === 'object' && field !== null) {
                    updated = { ...updated, ...field };
                } else {
                    updated = { ...updated, [field as keyof BlueprintItem]: val };
                }

                const qCount = typeof field === 'object' && field !== null && 'questionCount' in field
                    ? (field as any).questionCount
                    : (field === 'questionCount' ? val : undefined);
                if (qCount !== undefined) {
                    updated.totalMarks = updated.marksPerQuestion * (Number(qCount) || 0);
                }

                if (updated.hasInternalChoice) {
                    const isKLevelChanged = (typeof field === 'object' && field !== null ? 'knowledgeLevel' in field : field === 'knowledgeLevel');
                    const isKLevelBChanged = (typeof field === 'object' && field !== null ? 'knowledgeLevelB' in field : field === 'knowledgeLevelB');

                    if (isKLevelChanged) {
                        updated.knowledgeLevelB = (typeof field === 'object' && field !== null ? (field as any).knowledgeLevel : val) as KnowledgeLevel;
                    } else if (isKLevelBChanged) {
                        updated.knowledgeLevelB = updated.knowledgeLevel;
                    } else {
                        updated.knowledgeLevelB = updated.knowledgeLevelB || updated.knowledgeLevel;
                    }
                    updated.unitIdB = updated.unitId;
                    updated.subUnitIdB = updated.subUnitIdB || updated.subUnitId;
                    updated.itemFormatB = updated.itemFormatB || updated.itemFormat;
                } else {
                    updated.unitIdB = undefined;
                    updated.subUnitIdB = undefined;
                    updated.knowledgeLevelB = undefined;
                    updated.cognitiveProcessB = undefined;
                    updated.itemFormatB = undefined;
                }
                return updated;
            });
            return { ...prev, items: newItems };
        });
    };

    const handleDownloadPDF = (type: string = 'all') => exportPDF(viewingBlueprint, curriculum, type, true);
    const handleDownloadWord = (type: string = 'all') => exportWord(viewingBlueprint, curriculum, discourses, type);

    const handleMoveItem = (itemId: string, newUnitId: string, newSectionId: string, newSubUnitId?: string) => {
        if (!viewingBlueprint || !curriculum) return;
        const newUnit = curriculum.units.find(u => u.id === newUnitId);
        if (!newUnit) return;
        
        const updatedItems = viewingBlueprint.items.map(item => {
            if (item.id === itemId) {
                return {
                    ...item,
                    unitId: newUnitId,
                    subUnitId: newSubUnitId || newUnit.subUnits[0]?.id || 'unknown',
                    unitIdB: item.hasInternalChoice ? newUnitId : undefined,
                    subUnitIdB: item.hasInternalChoice ? (item.unitId === newUnitId ? (item.subUnitIdB || item.subUnitId || newSubUnitId || newUnit.subUnits[0]?.id || 'unknown') : (newSubUnitId || newUnit.subUnits[0]?.id || 'unknown')) : undefined,
                };
            }
            return item;
        });
        setViewingBlueprint({ ...viewingBlueprint, items: updatedItems });
    };

    const handleRegenerateBlueprint = async () => {
        if (!viewingBlueprint || !curriculum) return;

        const result = await Swal.fire({
            title: 'Reset Blueprint?',
            text: "This will regenerate all items according to unit weightages and strict KL targets (12/20/8). Existing questions will be lost.",
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#3085d6',
            confirmButtonText: 'Yes, Reset it!'
        });

        if (result.isConfirmed) {
            try {
                const db = getDB() || await initDB();
                const newItems = generateBlueprintTemplate(
                    db, 
                    curriculum, 
                    viewingBlueprint.examTerm, 
                    viewingBlueprint.questionPaperTypeId,
                    viewingBlueprint.weightages
                );
                
                if (newItems.length > 0) {
                    setViewingBlueprint({ ...viewingBlueprint, items: newItems });
                    Swal.fire("Success", "Blueprint has been reset and optimized.", "success");
                } else {
                    Swal.fire("Error", "Failed to generate blueprint template. Check configuration.", "error");
                }
            } catch (err) {
                console.error(err);
                Swal.fire("Exact allocation unavailable", err instanceof Error ? err.message : String(err), "error");
            }
        }
    };

    const renderContent = () => {
        if (viewingBlueprint && curriculum) {
            const ownerUser = users.find(u => u.id === viewingBlueprint.ownerId);
            return (
                <UniversalBlueprintView
                    blueprint={viewingBlueprint}
                    curriculum={curriculum}
                    paperType={paperTypes.find(p => p.id === viewingBlueprint.questionPaperTypeId)}
                    discourses={discourses}
                    isAdmin={true}
                    isWebmaster={user.role === 'WEBMASTER'}
                    teacherName={ownerUser?.name || viewingBlueprint.ownerName}
                    teacherPen={ownerUser?.pen}
                    teacherSchool={ownerUser?.schoolName}
                    teacherMobile={ownerUser?.phoneNumber || ownerUser?.mobile}
                    onBack={() => setViewingBlueprint(null)}
                    onUpdateItemField={updateItemField}
                    onMoveItem={handleMoveItem} 
                    onSave={handleSaveBlueprint}
                    onRegenerate={handleRegenerateBlueprint} 
                    onConfirm={handleConfirmBlueprint}
                    onConfirmQuestions={handleConfirmQuestions}
                    onConfirmAnswerKey={handleConfirmAnswerKey}
                    onConfirmReport={handleConfirmReport}
                    onDownloadPDF={handleDownloadPDF}
                    onDownloadWord={handleDownloadWord}
                    onUpdateReportSettings={(s, p) => setViewingBlueprint(prev => prev ? { ...prev, reportSettings: s, perReportSettings: p } : null)}
                    onSaveSettings={handleSaveBlueprint}
                    isSaving={isSaving}
                />
            );
        }

        switch (activeTab) {
            case 'dashboard': return <AdminDashboard user={user} onEditBlueprint={handleEditBlueprint} />;
            case 'curriculum': return <AdminCurriculumManager />;
            case 'config': return <AdminExamConfigManager />;
            case 'papertype': return <AdminPaperTypeManager />;
            case 'users': return <AdminUserManager />;
            case 'discourses': return <AdminDiscourseManager />;
            case 'blueprints': return <AdminQuestionPaperManager user={user} onEditBlueprint={handleEditBlueprint} />;
            case 'consolidated': return <AdminQuestionConsolidator />;
            case 'assignment': return <AdminAssignmentManager />;
            case 'teacher_details': return <AdminTeacherDetailsView />;
            case 'settings': return <AdminAppSettingsManager />;
            case 'dictionary': return <AdminDictionaryManager />;
            case 'grammar_rules': return <AdminGrammarRulesManager onBack={() => setActiveTab('dashboard')} />;
            case 'manage_exams': return <AdminManageExams />;
            case 'textbook': return <TextbookViewer />;
            case 'automation': return <AdminAutomationManager />;
        }
    };

    const navItems = [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'manage_exams', label: 'Manage Exams', icon: CalendarDays },
        { id: 'blueprints', label: 'Blue Print Config', icon: FileText },
        ...(user.role === 'WEBMASTER' ? [{ id: 'consolidated', label: 'Consolidated QP', icon: ClipboardList }] : []),
        ...(user.role === 'WEBMASTER' ? [{ id: 'automation', label: 'Automation', icon: Bot }] : []),
        { id: 'curriculum', label: 'Curriculum', icon: BookOpen },
        { id: 'textbook', label: 'Textbook', icon: BookOpen },
        { id: 'config', label: 'Weightage Config', icon: Sliders },
        { id: 'papertype', label: 'Question Types', icon: FileType },
        { id: 'discourses', label: 'Discourses', icon: List },
        ...(user.role === 'WEBMASTER' ? [{ id: 'dictionary', label: 'Tamil Dictionary', icon: Book }] : []),
        { id: 'grammar_rules', label: 'Grammar Rules', icon: CheckCircle },
        { id: 'assignment', label: 'QP Assignments', icon: RefreshCw },
        ...(user.role === 'WEBMASTER' ? [{ id: 'teacher_details', label: 'Teacher DB', icon: GraduationCap }] : []),
        { id: 'users', label: 'Users', icon: Users },
        ...(user.role === 'WEBMASTER' ? [{ id: 'settings', label: 'App Settings', icon: Settings }] : []),
    ];

    const activeNavItem = navItems.find(item => item.id === activeTab);

    return (
        <div className="flex h-[100dvh] bg-white overflow-hidden admin-native-shell">
            {/* Mobile Sidebar Overlay */}
            {isSidebarOpen && (
                <div 
                    className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] lg:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Sidebar */}
            <aside className={`
                fixed inset-y-0 left-0 z-50 bg-white border-r border-slate-200/80 rounded-r-3xl lg:rounded-none shadow-2xl lg:shadow-none transform transition-all duration-300 lg:translate-x-0 lg:static
                ${isDesktopCollapsed ? 'lg:w-20' : 'lg:w-72'}
                w-72
                ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
            `}>
                <div className="flex flex-col h-full overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:pt-0 lg:pb-0">
                    <div className={`p-5 sm:p-6 flex items-center justify-between transition-all duration-300 ${isDesktopCollapsed ? 'lg:flex-col lg:gap-4 lg:px-4' : ''}`}>
                        <div className={`flex items-center gap-3 ${isDesktopCollapsed ? 'lg:flex-col lg:gap-2' : ''}`}>
                            <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center shadow-lg shadow-indigo-100 overflow-hidden border border-gray-50 shrink-0 p-0.5">
                                <img src="/img/Logo_512.png" alt="Logo" className="w-full h-full object-cover rounded-[10px]" />
                            </div>
                            <div className={`transition-all duration-300 ${isDesktopCollapsed ? 'lg:hidden' : 'block'}`}>
                                <h1 className="font-black text-gray-900 tracking-tight leading-none">
                                    {user.role === 'WEBMASTER' ? 'WEBMASTER' : 'ADMIN'}
                                </h1>
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">Control Center</p>
                            </div>
                        </div>
                        <button className="lg:hidden w-9 h-9 flex items-center justify-center rounded-xl bg-slate-100 text-slate-500" onClick={() => setSidebarOpen(false)}>
                            <X size={18} />
                        </button>
                        <button 
                            className="hidden lg:flex p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all" 
                            onClick={() => setDesktopCollapsed(!isDesktopCollapsed)}
                            title={isDesktopCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
                        >
                            {isDesktopCollapsed ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
                        </button>
                    </div>

                    <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto custom-scrollbar">
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = activeTab === item.id || (item.id === 'blueprints' && viewingBlueprint);
                            
                            return (
                                <button
                                    key={item.id}
                                    onClick={() => {
                                        setActiveTab(item.id as any);
                                        setSidebarOpen(false);
                                        setViewingBlueprint(null);
                                    }}
                                    className={`
                                        w-full min-h-[44px] flex items-center px-4 py-2.5 gap-3.5 rounded-xl transition-all duration-200 group relative
                                        ${isDesktopCollapsed ? 'lg:justify-center lg:px-0 lg:py-3 lg:gap-0' : ''}
                                        ${isActive
                                            ? 'bg-indigo-50 text-indigo-700 shadow-xs' 
                                            : 'text-gray-600 hover:bg-slate-50 hover:text-gray-900'}
                                    `}
                                    title={isDesktopCollapsed ? item.label : undefined}
                                >
                                    {isActive && (
                                        <div className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-indigo-600 rounded-r-full ${isDesktopCollapsed ? 'lg:left-0' : ''}`} />
                                    )}
                                    <Icon size={18} className={`${isActive ? 'text-indigo-600' : 'text-gray-400 group-hover:text-gray-600'} shrink-0`} />
                                    <span className={`text-sm ${isActive ? 'font-black' : 'font-bold'} transition-all duration-300 truncate ${isDesktopCollapsed ? 'lg:hidden' : 'block'}`}>{item.label}</span>
                                    {isActive && (
                                        <div className={`ml-auto w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse shrink-0 ${isDesktopCollapsed ? 'lg:hidden' : ''}`} />
                                    )}
                                </button>
                            );
                        })}
                    </nav>

                    <div className={`p-4 border-t border-gray-100 transition-all duration-300 ${isDesktopCollapsed ? 'lg:p-2' : ''}`}>
                        <div className={`bg-slate-50 rounded-2xl p-3.5 flex items-center gap-3 transition-all duration-300 ${isDesktopCollapsed ? 'lg:flex-col lg:p-2 lg:gap-2' : ''}`}>
                            <div 
                                className="w-10 h-10 rounded-full bg-white border border-gray-100 flex items-center justify-center text-indigo-600 font-bold text-sm shrink-0"
                                title={isDesktopCollapsed ? user.name : undefined}
                            >
                                {user.name.charAt(0)}
                            </div>
                            <div className={`flex-1 overflow-hidden transition-all duration-300 ${isDesktopCollapsed ? 'lg:hidden' : 'block'}`}>
                                <p className="text-sm font-bold text-gray-900 truncate">{user.name}</p>
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest truncate">
                                    {user.role === 'WEBMASTER' ? 'Webmaster' : 'System Admin'}
                                </p>
                            </div>
                            <button 
                                type="button"
                                onClick={onLogout}
                                className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all shrink-0 cursor-pointer"
                                title="Logout"
                                aria-label="Logout"
                            >
                                <LogOut size={18} />
                            </button>
                        </div>
                    </div>
                </div>
            </aside>

            {/* Right Column: Fixed Header + Scrollable Content */}
            <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden bg-white">
                {/* Fixed Native Header (Mobile & Desktop) */}
                <header className={`${viewingBlueprint ? 'hidden md:block' : ''} shrink-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 pt-[env(safe-area-inset-top)] no-print`}>
                    <div className="h-14 sm:h-16 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <button 
                                className="lg:hidden w-10 h-10 flex items-center justify-center rounded-xl bg-slate-100/90 text-slate-700 shrink-0"
                                onClick={() => setSidebarOpen(true)}
                                aria-label="Open navigation menu"
                            >
                                <Menu size={20} />
                            </button>
                            <div className="w-8 h-8 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-sm shadow-indigo-200 shrink-0">
                                {activeNavItem ? <activeNavItem.icon size={15} /> : <Settings size={15} />}
                            </div>
                            <div className="min-w-0">
                                <span className="block font-black text-slate-900 tracking-tight text-sm sm:text-base leading-tight truncate">
                                    {viewingBlueprint ? 'Question Paper Editor' : (activeNavItem?.label || 'Admin Panel')}
                                </span>
                                <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider leading-tight">
                                    {user.role === 'WEBMASTER' ? 'Webmaster Portal' : 'Admin Portal'}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-100">
                                {user.role === 'WEBMASTER' ? 'WEBMASTER' : 'ADMIN'}
                            </span>
                            <div className="relative" ref={userMenuRef}>
                                <button
                                    type="button"
                                    onClick={() => setUserMenuOpen(prev => !prev)}
                                    aria-haspopup="menu"
                                    aria-expanded={isUserMenuOpen}
                                    aria-label="User menu"
                                    title={user.name}
                                    className="flex items-center gap-2 bg-slate-50 hover:bg-slate-100 border border-slate-200/70 rounded-full p-1 md:pl-3 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                >
                                    <span className="hidden md:inline text-xs font-bold text-slate-700 max-w-[140px] truncate">{user.name}</span>
                                    <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center text-white font-black text-xs shrink-0">
                                        {user.name.charAt(0)}
                                    </div>
                                </button>

                                {isUserMenuOpen && (
                                    <div
                                        role="menu"
                                        aria-label="User options"
                                        className="absolute right-0 mt-2 w-52 bg-white rounded-2xl shadow-lg border border-slate-200/80 py-1.5 z-50"
                                    >
                                        <div className="px-3.5 py-2 border-b border-slate-100">
                                            <p className="text-xs font-bold text-slate-900 truncate">{user.name}</p>
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                                                {user.role === 'WEBMASTER' ? 'Webmaster' : 'System Admin'}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                setUserMenuOpen(false);
                                                onLogout();
                                            }}
                                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                        >
                                            <LogOut size={14} />
                                            <span>Logout</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </header>

                {/* Scrollable Body */}
                <main className="flex-1 min-w-0 overflow-y-auto custom-scrollbar bg-[#f4f5f9] lg:bg-[#f8fafc] overscroll-y-contain">
                    <div className={`${activeTab === 'consolidated' ? 'w-full min-h-full' : viewingBlueprint ? 'max-w-7xl mx-auto sm:p-4 lg:p-10 p-0.5' : 'max-w-7xl mx-auto p-3 sm:p-5 lg:p-10 pb-[calc(20px+env(safe-area-inset-bottom))] lg:pb-10'}`}>
                        {renderContent()}
                    </div>
                </main>
            </div>

            <style>{`
                .custom-scrollbar::-webkit-scrollbar { width: 4px; }
                .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
                .custom-scrollbar::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 10px; }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #cbd5e1; }

                html.tm-keyboard-open .admin-native-shell {
                    position: fixed !important;
                    left: 0 !important;
                    right: 0 !important;
                    top: var(--vv-offset-top, 0px) !important;
                    bottom: auto !important;
                    height: var(--vv-height, 100dvh) !important;
                    z-index: 30;
                }
                html.tm-keyboard-open .admin-native-shell main {
                    padding-bottom: 24px;
                }
                
                @media print {
                    .no-print { display: none !important; }
                    
                    html, body, #root, .admin-native-shell, .admin-native-shell > div {
                        position: static !important;
                        height: auto !important;
                        overflow: visible !important;
                        display: block !important;
                    }
                    
                    main { 
                        display: block !important;
                        height: auto !important;
                        overflow: visible !important; 
                        padding: 0 !important;
                        margin: 0 !important;
                        width: 100% !important;
                    }

                    .max-w-7xl {
                        max-width: none !important;
                        width: 100% !important;
                        padding: 0 !important;
                        margin: 0 !important;
                    }

                    aside {
                        display: none !important;
                    }
                }
            `}</style>
        </div>
    );
};

export default AdminPortal;
