import React, { useState, useEffect } from 'react';
import Swal from 'sweetalert2';
import {
    FileText, Lock, Unlock, Eye, EyeOff, Search, Trash2, User as UserIcon, Calendar, BookOpen, Clock, Share2, X, Plus, UserPlus, Edit2, CheckCircle, RotateCcw, Loader2, ChevronLeft, ChevronRight, Download
} from 'lucide-react';
import { Blueprint, User, ExamTerm } from '../types';
import { getBlueprints, getUsers, deleteBlueprint, toggleBlueprintLock, toggleBlueprintHidden, getSharedWithUsers, removeShare, shareBlueprint, resetBlueprintConfirmation, saveBlueprint, getCurrentAcademicYear, getCurriculum } from '../services/db';
import { runBulkExportAndMerge, runBulkExamExport, runBulkExamExportAndMerge } from '../services/pdfExportService';

interface AdminQuestionPaperManagerProps {
    user: User;
    onEditBlueprint: (bp: Blueprint) => void;
}

import { TableRowSkeleton, CardSkeleton } from './LoadingSkeleton';

const AdminQuestionPaperManager = ({ user, onEditBlueprint }: AdminQuestionPaperManagerProps) => {
    const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
    const [users, setUsers] = useState<User[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedFilter, setSelectedFilter] = useState<string>('');
    const [selectedShareBp, setSelectedShareBp] = useState<string | null>(null);
    const [userSearchTerm, setUserSearchTerm] = useState('');
    const [sharedUsers, setSharedUsers] = useState<User[]>([]);
    const [loadingShared, setLoadingShared] = useState(false);
    const [resettingBlueprintIds, setResettingBlueprintIds] = useState<Set<string>>(() => new Set());
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(5);
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
        const saved = localStorage.getItem('adminQpViewMode');
        return saved === 'list' || saved === 'grid' ? saved : 'grid';
    });

    useEffect(() => {
        loadData();
    }, []);

    useEffect(() => {
        localStorage.setItem('adminQpViewMode', viewMode);
    }, [viewMode]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, selectedFilter, blueprints.length]);

    useEffect(() => {
        const loadSharedUsers = async () => {
            if (!selectedShareBp) {
                setSharedUsers([]);
                return;
            }
            setLoadingShared(true);
            try {
                const data = await getSharedWithUsers(selectedShareBp);
                setSharedUsers(data);
            } catch (error) {
                console.error("Error loading shared users:", error);
            } finally {
                setLoadingShared(false);
            }
        };
        loadSharedUsers();
    }, [selectedShareBp]);

    const loadData = async () => {
        setLoading(true);
        try {
            const [allBlueprints, allUsers] = await Promise.all([
                getBlueprints('all'),
                getUsers()
            ]);
            setBlueprints(allBlueprints);
            setUsers(allUsers);

            // Auto-select the latest created exam if no filter is selected
            if (!selectedFilter && allBlueprints.length > 0) {
                const sorted = [...allBlueprints].sort((a, b) => 
                    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                );
                const latest = sorted[0];
                const filterStr = `${latest.examTerm}|${latest.academicYear || getCurrentAcademicYear()}`;
                setSelectedFilter(filterStr);
            }
        } finally {
            setLoading(false);
        }
    };

    const handleBulkPrint = async (bp: Blueprint) => {
        try {
            Swal.fire({
                title: 'Loading Curriculum…',
                text: 'Please wait...',
                allowOutsideClick: false,
                didOpen: () => { Swal.showLoading(); }
            });
            const cur = await getCurriculum(bp.classLevel, bp.subject);
            if (!cur) {
                Swal.fire('Error', 'Curriculum not found for this class and subject.', 'error');
                return;
            }
            Swal.close();
            await runBulkExportAndMerge(bp, cur, true);
        } catch (error) {
            console.error("Bulk print failed:", error);
            Swal.fire('Error', 'Failed to load curriculum or run export.', 'error');
        }
    };

    const handleBulkExamExportClick = async () => {
        await runBulkExamExport(selectedFilter, blueprints);
    };

    const handleBulkExamExportMergeClick = async () => {
        await runBulkExamExportAndMerge(selectedFilter, blueprints);
    };

    const handleBulkConfirmAll = async () => {
        const targets = filteredBlueprints.filter(bp => !(bp.isConfirmed && bp.isQuestionConfirmed && bp.isAnswerKeyConfirmed));

        if (targets.length === 0) {
            Swal.fire('Already Confirmed', 'Every question paper in the selected exam is already confirmed.', 'info');
            return;
        }

        const result = await Swal.fire({
            title: 'Confirm All Question Papers?',
            text: `This will confirm the pattern, questions and answer key for ${targets.length} question paper(s) in the selected exam, even if the teacher has not entered them.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: '#16a34a',
            cancelButtonColor: '#64748b',
            confirmButtonText: 'Yes, confirm all'
        });

        if (!result.isConfirmed) return;

        Swal.fire({
            title: 'Confirming...',
            allowOutsideClick: false,
            didOpen: () => { Swal.showLoading(); }
        });

        try {
            for (const bp of targets) {
                await saveBlueprint({ ...bp, isConfirmed: true, isQuestionConfirmed: true, isAnswerKeyConfirmed: true });
            }
            await loadData();
            Swal.fire('Confirmed', `${targets.length} question paper(s) confirmed successfully.`, 'success');
        } catch (error) {
            console.error('Bulk confirm failed:', error);
            Swal.fire('Error', 'Failed to confirm question papers. Please try again.', 'error');
        }
    };

    const handleDelete = async (ids: string[]) => {
        const msg = ids.length > 1 
            ? `These ${ids.length} question papers will be permanently deleted!`
            : "This question paper will be permanently deleted!";

        Swal.fire({
            title: "Are you sure?",
            text: msg,
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#d33",
            cancelButtonColor: "#3085d6",
            confirmButtonText: "Yes, delete it!"
        }).then(async (result) => {
            if (result.isConfirmed) {
                for (const id of ids) {
                    await deleteBlueprint(id);
                }
                await loadData();
                Swal.fire("Deleted", "Question paper(s) removed successfully.", "success");
            }
        });
    };

    const handleToggleLock = async (ids: string[], isLocking?: boolean) => {
        const group = blueprints.filter(b => ids.includes(b.id));
        if (group.length > 1) {
            const options: Record<string, string> = { 'all': 'All Teachers / அனைத்து ஆசிரியர்களும்' };
            group.forEach(b => {
                const name = getUserName(b.ownerId);
                options[b.id] = name;
            });

            const { value: selection } = await Swal.fire({
                title: 'Lock / Unlock Selection',
                text: 'Select teacher or apply to all:',
                input: 'select',
                inputOptions: options,
                inputPlaceholder: 'Choose...',
                showCancelButton: true,
                confirmButtonColor: '#2563eb'
            });

            if (!selection) return;
            
            const targetIds = selection === 'all' ? ids : [selection];
            for (const id of targetIds) {
                await toggleBlueprintLock(id);
            }
        } else {
            for (const id of ids) {
                await toggleBlueprintLock(id);
            }
        }
        await loadData();
        Swal.fire("Success", "Lock status updated.", "success");
    };

    const handleToggleHidden = async (ids: string[]) => {
        for (const id of ids) {
            await toggleBlueprintHidden(id);
        }
        await loadData();
    };

    const handleBulkToggleHidden = async () => {
        const ids = filteredBlueprints.map(bp => bp.id);
        if (ids.length === 0) {
            Swal.fire('No Papers', 'Hide/Show செய்ய question papers இல்லை.', 'info');
            return;
        }
        const anyVisible = filteredBlueprints.some(bp => !bp.isHidden);
        const actionLabel = anyVisible ? 'Hide' : 'Show';
        const actionLabelTa = anyVisible ? 'ஹைட்' : 'ஷோ';
        const result = await Swal.fire({
            title: `${actionLabel} All Question Papers?`,
            text: `தேர்ந்தெடுக்கப்பட்ட exam-ல் உள்ள ${ids.length} question paper(s)-ஐ ${actionLabelTa} செய்யலாமா?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: anyVisible ? '#475569' : '#0284c7',
            confirmButtonText: `Yes, ${actionLabel} All`,
            cancelButtonText: 'Cancel'
        });
        if (!result.isConfirmed) return;
        // Make all hidden or all visible (one-click bulk action)
        const targetHidden = anyVisible; // if any visible -> hide all, else show all
        for (const bp of filteredBlueprints) {
            const currentlyHidden = !!bp.isHidden;
            if (currentlyHidden !== targetHidden) {
                await toggleBlueprintHidden(bp.id);
            }
        }
        await loadData();
        Swal.fire('Updated', `${ids.length} question paper(s) ${targetHidden ? 'hidden' : 'shown'} successfully.`, 'success');
    };

    const handleUpdateSet = async (ids: string[], currentSet: string) => {
        const { value: selectedSet } = await Swal.fire({
            title: 'Update Question Set / தொகுப்பை மாற்றுக',
            text: 'Select the new set for the selected question paper(s):',
            input: 'select',
            inputOptions: {
                'SET A': 'SET A',
                'SET B': 'SET B',
                'SET C': 'SET C',
                'SET D': 'SET D',
                'GENERAL': 'GENERAL SET'
            },
            inputValue: currentSet || 'SET A',
            showCancelButton: true,
            confirmButtonColor: '#2563eb',
            cancelButtonColor: '#64748b',
            confirmButtonText: 'Update Set',
            inputValidator: (value) => {
                if (!value) {
                    return 'You must select a set!';
                }
            }
        });

        if (selectedSet) {
            try {
                Swal.fire({
                    title: 'Updating Set...',
                    allowOutsideClick: false,
                    didOpen: () => {
                        Swal.showLoading();
                    }
                });

                for (const id of ids) {
                    const bp = blueprints.find(b => b.id === id);
                    if (bp) {
                        const updatedBp = { ...bp, setId: selectedSet };
                        await saveBlueprint(updatedBp);
                    }
                }

                await loadData();
                Swal.fire("Success", "Question set updated successfully.", "success");
            } catch (error) {
                console.error("Error updating set:", error);
                Swal.fire("Error", "Failed to update set. Please try again.", "error");
            }
        }
    };

    const handleResetConfirmation = async (ids: string[]) => {
        const group = blueprints.filter(b => ids.includes(b.id));
        let targetIds = ids;

        if (group.length > 1) {
            const options: Record<string, string> = { 'all': 'All Teachers / அனைத்து ஆசிரியர்களும்' };
            group.forEach(b => {
                const name = getUserName(b.ownerId);
                options[b.id] = name;
            });

            const { value: selection } = await Swal.fire({
                title: 'Reset Confirmation Selection',
                text: 'Choose teacher to reset or select All:',
                input: 'select',
                inputOptions: options,
                inputPlaceholder: 'Choose...',
                showCancelButton: true,
                confirmButtonColor: '#f59e0b'
            });

            if (!selection) return;
            targetIds = selection === 'all' ? ids : [selection];
        } else {
            const result = await Swal.fire({
                title: "Reset Confirmation?",
                text: "This will allow the user to edit the pattern again. Continue?",
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#f59e0b",
                cancelButtonColor: "#64748b",
                confirmButtonText: "Yes, reset it"
            });
            if (!result.isConfirmed) return;
        }

        setResettingBlueprintIds(prev => new Set([...prev, ...targetIds]));
        try {
            for (const id of targetIds) {
                await resetBlueprintConfirmation(id);
            }
            await loadData();
            await Swal.fire("Reset", "Confirmation has been reset successfully.", "success");
        } catch (error) {
            console.error("Error resetting confirmation:", error);
            await Swal.fire("Error", "Failed to reset confirmation. Please try again.", "error");
        } finally {
            setResettingBlueprintIds(prev => {
                const next = new Set(prev);
                targetIds.forEach(id => next.delete(id));
                return next;
            });
        }
    };

    const handleRemoveShare = async (bpId: string, userId: string) => {
        Swal.fire({
            title: "Remove Sharing?",
            text: "This user will lose access to this paper.",
            icon: "question",
            showCancelButton: true,
            confirmButtonColor: "#d33",
            cancelButtonColor: "#3085d6",
            confirmButtonText: "Yes, remove"
        }).then(async (result) => {
            if (result.isConfirmed) {
                await removeShare(bpId, userId);
                await loadData();
                setLoadingShared(true);
                try {
                    setSharedUsers(await getSharedWithUsers(bpId));
                    Swal.fire("Removed", "User access removed.", "success");
                } finally {
                    setLoadingShared(false);
                }
            }
        });
    };

    const handleAddShare = async (bpId: string, toUserId: string) => {
        const bp = blueprints.find(b => b.id === bpId);
        if (!bp) return;

        const fromUserId = bp.ownerId || '1';

        const success = await shareBlueprint(bpId, fromUserId, toUserId);
        if (success) {
            await loadData();
            setLoadingShared(true);
            try {
                setSharedUsers(await getSharedWithUsers(bpId));
            } finally {
                setLoadingShared(false);
            }
            setUserSearchTerm('');
            Swal.fire("Shared", "Paper shared successfully!", "success");
        } else {
            Swal.fire("Error", "Could not share. User might already have access.", "error");
        }
    };

    const getUserName = (userId?: string) => {
        if (!userId) return 'Unknown';
        const user = users.find(u => u.id === userId);
        return user ? user.name : 'Unknown';
    };

    const filterOptions = Array.from(new Set(blueprints.map(bp => `${bp.examTerm}|${bp.academicYear || getCurrentAcademicYear()}`))).sort();

    const filteredBlueprints = blueprints.filter(bp => {
        if (!selectedFilter) return false;

        const ownerName = getUserName(bp.ownerId).toLowerCase();
        const paperName = bp.questionPaperTypeName.toLowerCase();
        const subject = bp.subject.toLowerCase();
        const search = searchTerm.toLowerCase();

        const matchesSearch = ownerName.includes(search) ||
            paperName.includes(search) ||
            subject.includes(search) ||
            bp.classLevel.toString().includes(search) ||
            (bp.setId || '').toLowerCase().includes(search);

        const currentBpFilter = `${bp.examTerm}|${bp.academicYear || getCurrentAcademicYear()}`;
        const matchesFilter = selectedFilter === 'all' || currentBpFilter === selectedFilter;

        return matchesSearch && matchesFilter;
    });

    const groupedBlueprints = React.useMemo(() => {
        const groups: Record<string, Blueprint[]> = {};

        filteredBlueprints.forEach(bp => {
            // Group by core paper configuration
            const key = `${bp.classLevel}|${bp.subject}|${bp.questionPaperTypeId}|${bp.examTerm}|${bp.academicYear || getCurrentAcademicYear()}|${bp.setId || 'SET A'}`;
            if (!groups[key]) groups[key] = [];
            groups[key].push(bp);
        });

        return Object.values(groups).sort((a, b) => {
            const firstA = a[0];
            const firstB = b[0];

            // 1. Sort by Class Level
            const classA = firstA.classLevel === 'SSLC' ? 11 : parseInt(firstA.classLevel as string) || 0;
            const classB = firstB.classLevel === 'SSLC' ? 11 : parseInt(firstB.classLevel as string) || 0;
            if (classA !== classB) return classA - classB;

            // 2. Sort by Subject (AT before BT)
            const getSubjectType = (s: string) => s.includes('BT') ? 1 : 0;
            const typeA = getSubjectType(firstA.subject);
            const typeB = getSubjectType(firstB.subject);
            if (typeA !== typeB) return typeA - typeB;
            
            if (firstA.subject !== firstB.subject) return firstA.subject.localeCompare(firstB.subject);

            // 3. Sort by Set
            const setA = (firstA.setId || '').toUpperCase();
            const setB = (firstB.setId || '').toUpperCase();
            return setA.localeCompare(setB);
        });
    }, [filteredBlueprints]);

    const totalPages = Math.max(1, Math.ceil(groupedBlueprints.length / pageSize));

    const paginatedGroupedBlueprints = React.useMemo(() => {
        const startIndex = (currentPage - 1) * pageSize;
        return groupedBlueprints.slice(startIndex, startIndex + pageSize);
    }, [groupedBlueprints, currentPage, pageSize]);

    const activeShareBp = blueprints.find(b => b.id === selectedShareBp);

    return (
        <div className="space-y-6">
            <div className="flex flex-col gap-4 bg-white p-6 rounded-2xl border border-gray-100 shadow-sm">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 tracking-tight">User Question Papers</h2>
                    <p className="text-sm font-medium text-gray-500 mt-1 italic">Manage and monitor question papers created by all users</p>
                </div>

                <div className="grid grid-cols-2 lg:flex lg:flex-wrap lg:items-center gap-2 sm:gap-3 pt-2 border-t border-gray-50">
                    <div className="col-span-1 min-w-0 lg:min-w-[240px] lg:w-auto">
                        <select
                            value={selectedFilter}
                            onChange={(e) => setSelectedFilter(e.target.value)}
                            className="w-full px-3 sm:px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-blue-50 bg-gray-50/50 text-xs sm:text-sm font-bold text-gray-700 transition-all cursor-pointer"
                        >
                            <option value="">Select Exam</option>
                            <option value="all">All Exams & Years</option>
                            {filterOptions.map(opt => {
                                const [term, year] = opt.split('|');
                                return (
                                    <option key={opt} value={opt}>
                                        {term} ({year})
                                    </option>
                                );
                            })}
                        </select>
                    </div>

                    <div className="relative col-span-1 min-w-0 lg:w-80">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                        <input
                            type="text"
                            placeholder="Search papers..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-blue-50 bg-gray-50/50 text-xs sm:text-sm font-medium transition-all"
                        />
                    </div>

                    <div className="col-span-2 lg:col-span-1 flex items-center justify-end gap-2 lg:ml-auto">
                        <button
                            type="button"
                            onClick={handleBulkToggleHidden}
                            className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border shadow-sm ${filteredBlueprints.some(bp => !bp.isHidden)
                                ? 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'}`}
                            title={filteredBlueprints.some(bp => !bp.isHidden) ? 'Hide all question papers' : 'Show all question papers'}
                        >
                            {filteredBlueprints.some(bp => !bp.isHidden) ? <EyeOff size={14} /> : <Eye size={14} />}
                            <span className="hidden sm:inline">{filteredBlueprints.some(bp => !bp.isHidden) ? 'Hide All' : 'Show All'}</span>
                            <span className="sm:hidden">{filteredBlueprints.some(bp => !bp.isHidden) ? 'Hide' : 'Show'}</span>
                        </button>
                        <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-xl p-1">
                            <button
                                type="button"
                                onClick={() => setViewMode('grid')}
                                className={`px-2.5 sm:px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${viewMode === 'grid' ? 'bg-white text-blue-700 shadow-sm border border-blue-100' : 'text-gray-500 hover:text-gray-700'}`}
                                title="Grid view"
                                aria-pressed={viewMode === 'grid'}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
                                <span className="hidden sm:inline">Grid</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('list')}
                                className={`px-2.5 sm:px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${viewMode === 'list' ? 'bg-white text-blue-700 shadow-sm border border-blue-100' : 'text-gray-500 hover:text-gray-700'}`}
                                title="List view"
                                aria-pressed={viewMode === 'list'}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
                                <span className="hidden sm:inline">List</span>
                            </button>
                        </div>
                    </div>

                    {user.role === 'WEBMASTER' && (
                        <>
                            <button
                                onClick={handleBulkExamExportClick}
                                className="w-full sm:w-auto px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-sm shadow-md transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                                title="Bulk Print / Export selected Exam PDFs as ZIP"
                            >
                                <Download size={16} />
                                <span>Bulk Print</span>
                            </button>

                            <button
                                onClick={handleBulkExamExportMergeClick}
                                className="w-full sm:w-auto px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-sm shadow-md transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                                title="Bulk Print / Merge selected Exam PDFs into a Single PDF"
                            >
                                <FileText size={16} />
                                <span>Bulk Print Merge</span>
                            </button>

                            <button
                                onClick={handleBulkConfirmAll}
                                className="w-full sm:w-auto px-5 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-xl font-bold text-sm shadow-md transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                                title="Confirm all question papers for the selected exam"
                            >
                                <CheckCircle size={16} />
                                <span>Confirm All</span>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Mobile & Tablet Card View - optimized for smaller screens */}
            <div className={`${viewMode === 'list' ? 'flex flex-col' : 'grid grid-cols-1 sm:grid-cols-2'} lg:hidden gap-2`}>
                {loading ? (
                    <CardSkeleton count={4} />
                ) : paginatedGroupedBlueprints.length > 0 ? (
                    paginatedGroupedBlueprints.map((group) => {
                        const bp = group[0];
                        const ids = group.map(b => b.id);
                        const allConfirmed = group.every(b => b.isConfirmed);
                        const anyConfirmed = group.some(b => b.isConfirmed);
                        const anyLocked = group.some(b => b.isLocked);
                        const anyHidden = group.some(b => b.isHidden);
                        const setLabel = (() => { const sVal = bp.setId || 'A'; if (sVal.startsWith('SET')) return sVal; if (sVal === 'GENERAL') return 'GENERAL'; return `SET ${sVal}`; })();
                        const teacherNames = group.map(b => users.find(u => u.id === b.ownerId)).filter((u) => !!u && (u as any).role !== 'ADMIN').map(u => (u as any).name).filter((v,i,a)=>a.indexOf(v)===i).join(', ') || '—';
                        const compactActions = (
                            <div className="flex items-center gap-1 shrink-0">
                                {user.role === 'WEBMASTER' && <button onClick={() => handleBulkPrint(bp)} className="w-7 h-7 flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600" title="Bulk Print"><FileText size={13} /></button>}
                                <button onClick={() => onEditBlueprint(bp)} className={`w-7 h-7 flex items-center justify-center rounded-lg border ${allConfirmed ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-blue-200 bg-blue-50 text-blue-600'}`} title="Edit"><Edit2 size={13} /></button>
                                <button onClick={() => handleToggleLock(ids)} className={`w-7 h-7 flex items-center justify-center rounded-lg border ${anyLocked ? 'border-amber-200 bg-amber-50 text-amber-600' : 'border-slate-200 bg-white text-slate-500'}`} title="Lock/Unlock">{anyLocked ? <Lock size={13} /> : <Unlock size={13} />}</button>
                                <button onClick={() => handleToggleHidden(ids)} className={`w-7 h-7 flex items-center justify-center rounded-lg border ${anyHidden ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-slate-200 bg-white text-slate-500'}`} title="Show/Hide">{anyHidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                                {anyConfirmed && <button onClick={() => handleResetConfirmation(ids)} disabled={ids.some(id => resettingBlueprintIds.has(id))} className="w-7 h-7 flex items-center justify-center rounded-lg border border-orange-200 bg-orange-50 text-orange-500 disabled:opacity-50" title="Reset Confirmation">{ids.some(id => resettingBlueprintIds.has(id)) ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}</button>}
                                <button onClick={() => handleDelete(ids)} className="w-7 h-7 flex items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-500" title="Delete"><Trash2 size={13} /></button>
                            </div>
                        );

                        if (viewMode === 'list') {
                            return (
                                <div key={bp.id} className="bg-white rounded-xl border border-gray-100 px-3 py-2 shadow-sm">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="text-[11px] font-black text-blue-700 uppercase shrink-0">C{bp.classLevel}</span>
                                            <span className="text-[11px] font-black text-gray-900 uppercase truncate">{bp.subject}</span>
                                            <span className="text-[10px] text-gray-400 truncate">{bp.questionPaperTypeName || bp.examTerm}</span>
                                            <button onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')} className="ml-auto px-1.5 py-0.5 rounded bg-purple-50 text-purple-600 text-[8px] font-black uppercase border border-purple-100 shrink-0" title="Change set">{setLabel}</button>
                                            <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase shrink-0 ${allConfirmed ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{allConfirmed ? 'OK' : 'Draft'}</span>
                                        </div>
                                        <div className="mt-1 flex items-center gap-2 min-w-0">
                                            <div className="min-w-0 flex-1 text-[10px] text-gray-500 truncate">
                                                <span className="truncate">{teacherNames}</span>
                                                <span className="mx-1 text-gray-300">•</span>
                                                <span className="text-gray-400 shrink-0">{new Date(bp.createdAt).toLocaleDateString('en-GB')}</span>
                                            </div>
                                            {compactActions}
                                        </div>
                                    </div>
                                </div>
                            );
                        }

                        return (
                            <div key={bp.id} className="bg-white rounded-xl shadow-sm border border-gray-100 p-3 flex flex-col gap-2 hover:shadow-md transition-all">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="font-black text-blue-700 text-[11px] uppercase tracking-tight shrink-0">C{bp.classLevel}</span>
                                            <span className="font-black text-gray-900 text-[11px] uppercase truncate">{bp.subject}</span>
                                        </div>
                                        <div className="text-[9px] font-medium text-gray-500 truncate mt-0.5">{bp.questionPaperTypeName || bp.examTerm}</div>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')} className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-600 text-[8px] font-black uppercase border border-purple-100 flex items-center gap-1" title="Set">{setLabel}</button>
                                        <span className={`px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase ${allConfirmed ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{allConfirmed ? 'OK' : 'Draft'}</span>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[10px] text-gray-500">
                                    <span className="truncate min-w-0">{teacherNames}</span>
                                    <span className="shrink-0 text-gray-400">{new Date(bp.createdAt).toLocaleDateString('en-GB')}</span>
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100">
                                    <button onClick={() => setSelectedShareBp(bp.id)} className={`flex items-center gap-1 px-2 py-1 rounded-full text-[9px] font-bold ${bp.sharedWith?.length ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-500'}`}>
                                        <Share2 size={9} /> {bp.sharedWith?.length || 0}
                                    </button>
                                    {compactActions}
                                </div>
                            </div>
                        );
                    })
                ) : (
                    <div className="col-span-full bg-white rounded-2xl border-2 border-dashed border-gray-100 p-12 text-center text-gray-400">
                        <FileText size={48} className="mx-auto opacity-20 mb-3" />
                        <p className="font-bold uppercase tracking-widest text-xs">No question papers found</p>
                    </div>
                )}
            </div>

            {/* Mobile Pagination Controls */}
            {!loading && groupedBlueprints.length > 0 && (
                <div className="lg:hidden bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex flex-col items-center gap-4">
                    {/* Page Size & Info */}
                    <div className="flex flex-col sm:flex-row items-center gap-3 w-full justify-between">
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">Rows per page:</span>
                            <select
                                value={pageSize}
                                onChange={(e) => {
                                    setPageSize(Number(e.target.value));
                                    setCurrentPage(1);
                                }}
                                className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-xs font-black text-gray-700 focus:outline-none shadow-sm cursor-pointer"
                            >
                                {[5, 10, 15, 20, 25].map(size => (
                                    <option key={size} value={size}>{size}</option>
                                ))}
                            </select>
                        </div>
                        <span className="text-xs font-bold text-gray-500">
                            Showing {groupedBlueprints.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to{' '}
                            {Math.min(currentPage * pageSize, groupedBlueprints.length)} of {groupedBlueprints.length} entries
                        </span>
                    </div>

                    {/* Page Navigation */}
                    {totalPages > 1 && (
                        <div className="flex items-center gap-1.5 w-full justify-center">
                            <button
                                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                                disabled={currentPage === 1}
                                className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 disabled:hover:text-gray-500 transition-all shadow-sm active:scale-95 shrink-0"
                            >
                                <ChevronLeft size={16} strokeWidth={2.5} />
                            </button>

                            {/* Direct Page Links */}
                            {Array.from({ length: totalPages }).map((_, idx) => {
                                const pageNum = idx + 1;
                                const isFirst = pageNum === 1;
                                const isLast = pageNum === totalPages;
                                const isWithinRange = Math.abs(pageNum - currentPage) <= 1;

                                if (isFirst || isLast || isWithinRange) {
                                    return (
                                        <button
                                            key={pageNum}
                                            onClick={() => setCurrentPage(pageNum)}
                                            className={`w-9 h-9 rounded-xl font-black text-xs transition-all shadow-sm active:scale-95 shrink-0 ${
                                                currentPage === pageNum
                                                    ? 'bg-blue-600 text-white border border-blue-600 shadow-blue-100'
                                                    : 'bg-white text-gray-600 hover:bg-blue-50/20 border border-gray-100'
                                            }`}
                                        >
                                            {pageNum}
                                        </button>
                                    );
                                } else if (
                                    (pageNum === 2 && currentPage > 3) ||
                                    (pageNum === totalPages - 1 && currentPage < totalPages - 2)
                                ) {
                                    return <span key={pageNum} className="text-gray-400 text-xs px-1 select-none">...</span>;
                                }
                                return null;
                            })}

                            <button
                                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                                disabled={currentPage === totalPages}
                                className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 disabled:hover:text-gray-500 transition-all shadow-sm active:scale-95 shrink-0"
                            >
                                <ChevronRight size={16} strokeWidth={2.5} />
                            </button>
                        </div>
                    )}
                </div>
            )}


            {/* Desktop View - List/Table or Grid (Shown on large screens) */}
            {viewMode === 'list' ? (
            <div className="hidden lg:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="overflow-x-auto scrollbar-hide">
                    {loading ? (
                        <div className="p-6">
                            <TableRowSkeleton columns={6} rows={10} />
                        </div>
                    ) : (
                        <table className="w-full text-left border-collapse table-fixed min-w-[1100px]">
                            <thead>
                                <tr className="bg-gray-50/50 border-b border-gray-100">
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[21%]">Paper Details</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[9%] text-center">Question Set</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[15%]">Assigned Teachers</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[9%]">Sharing</th>
                                    <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[16%] text-center">Status</th>
                                    <th className="px-3 py-4 text-xs font-black text-gray-400 uppercase tracking-widest w-[30%] text-center">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {paginatedGroupedBlueprints.length > 0 ? (
                                    paginatedGroupedBlueprints.map((group) => {
                                        const bp = group[0];
                                        const ids = group.map(b => b.id);
                                        const allConfirmed = group.every(b => b.isConfirmed);
                                        const anyConfirmed = group.some(b => b.isConfirmed);
                                        const anyLocked = group.some(b => b.isLocked);
                                        const anyHidden = group.some(b => b.isHidden);

                                        return (
                                            <tr key={bp.id} className="hover:bg-blue-50/20 transition-colors group">
                                                <td className="px-6 py-5">
                                                    <div className="flex items-start gap-3">
                                                        <div className="p-2.5 bg-blue-50 rounded-xl text-blue-600 mt-0.5 group-hover:scale-110 transition-transform">
                                                            <FileText size={20} />
                                                        </div>
                                                        <div className="flex flex-col gap-1 overflow-hidden">
                                                            <div className="flex items-center gap-2">
                                                                <span className="font-black text-blue-700 text-sm uppercase tracking-tight">Class {bp.classLevel}</span>
                                                            </div>
                                                            <div className="font-black text-gray-900 text-xs uppercase truncate" title={bp.subject}>{bp.subject}</div>
                                                            <div className="flex flex-col gap-1 mt-0.5">
                                                                <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest truncate">{bp.questionPaperTypeName}</div>
                                                                <div className="text-[9px] font-bold text-gray-500 bg-gray-50 px-2 py-0.5 rounded border border-gray-100 w-fit">
                                                                    {bp.examTerm} | {bp.academicYear}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-5 text-center">
                                                    <button 
                                                        onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')}
                                                        className="px-3 py-1.5 rounded bg-purple-50 hover:bg-purple-100 text-purple-600 text-[10px] font-black uppercase border border-purple-100 inline-flex items-center justify-center gap-1.5 transition-all group/set cursor-pointer hover:shadow-sm"
                                                        title="Click to update Set / தொகுப்பை மாற்றுக"
                                                    >
                                                        {(() => {
                                                            const s = bp.setId || 'A';
                                                            if (s.startsWith('SET')) return s;
                                                            if (s === 'GENERAL') return 'GENERAL SET';
                                                            return `SET ${s}`;
                                                        })()}
                                                        <Edit2 size={11} className="opacity-40 group-hover/set:opacity-100 transition-opacity" />
                                                    </button>
                                                </td>
                                                <td className="px-6 py-5">
                                                    <div className="flex flex-col gap-2 max-h-32 overflow-y-auto pr-2 custom-scrollbar">
                                                        {(() => {
                                                            const teacherBlueprints = group.filter(b => {
                                                                const u = users.find(user => user.id === b.ownerId);
                                                                // Only show non-admin users as teachers
                                                                return u && u.role !== 'ADMIN';
                                                            });
                                                            
                                                            if (teacherBlueprints.length === 0) {
                                                                return <span className="text-[10px] text-gray-400 italic font-medium">No Teacher Assigned</span>;
                                                            }

                                                            return teacherBlueprints.map(b => {
                                                                const user = users.find(u => u.id === b.ownerId);
                                                                return (
                                                                    <div key={b.id} className="flex items-center gap-2">
                                                                        <div className="w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 group-hover:bg-blue-100 group-hover:text-blue-600 transition-colors shrink-0">
                                                                            <UserIcon size={12} />
                                                                        </div>
                                                                        <div className="overflow-hidden">
                                                                            <div className="text-xs font-bold text-gray-800 truncate">{user?.name || <span className="italic text-gray-400">Unknown</span>}</div>
                                                                            <div className="text-[8px] text-gray-400 flex items-center gap-1">
                                                                                <Calendar size={8} /> {new Date(b.createdAt).toLocaleDateString()}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            });
                                                        })()}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-5">
                                                    <button
                                                        onClick={() => setSelectedShareBp(bp.id)}
                                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all ${bp.sharedWith?.length ? 'bg-blue-100 text-blue-800 hover:shadow-md hover:shadow-blue-100' : 'bg-gray-50 text-gray-400 hover:bg-gray-100'}`}
                                                    >
                                                        <Share2 size={12} />
                                                        {bp.sharedWith?.length ? `${bp.sharedWith.length} Users` : 'Not Shared'}
                                                    </button>
                                                </td>
                                                <td className="px-6 py-5">
                                                    <div className="flex flex-col items-center gap-1.5">
                                                        {group.map(b => {
                                                            const user = users.find(u => u.id === b.ownerId);
                                                            // Never show admin users in the status column
                                                            if (!user || user.role === 'ADMIN') return null;
                                                            const displayName = user.name;
                                                            return (
                                                                <div key={b.id} className="w-full flex flex-col gap-1 mb-2 last:mb-0 border-b border-gray-50 pb-2 last:border-0">
                                                                    {b.isConfirmed ? (
                                                                        <span className="inline-flex items-center px-2 py-1 rounded-lg text-[9px] font-black bg-green-100 text-green-700 gap-1 uppercase w-full justify-center tracking-tighter">
                                                                            <CheckCircle size={10} /> {displayName}: Confirmed
                                                                        </span>
                                                                    ) : (
                                                                        <span className="inline-flex items-center px-2 py-1 rounded-lg text-[9px] font-black bg-amber-100 text-amber-700 gap-1 uppercase w-full justify-center tracking-tighter">
                                                                            <Clock size={10} /> {displayName}: Draft
                                                                        </span>
                                                                    )}
                                                                    <div className="flex gap-1 w-full">
                                                                        {b.isLocked ? (
                                                                            <span className="flex-1 inline-flex items-center py-0.5 rounded-md text-[8px] font-black bg-gray-800 text-white gap-1 uppercase justify-center"><Lock size={8} /> Locked</span>
                                                                        ) : (
                                                                            <span className="flex-1 inline-flex items-center py-0.5 rounded-md text-[8px] font-black bg-blue-50 text-blue-600 gap-1 uppercase justify-center"><Unlock size={8} /> Unlocked</span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-5">
                                                    <div className="flex items-center justify-center gap-1.5 min-w-[252px]">
                                                        {user.role === 'WEBMASTER' && <button onClick={() => handleBulkPrint(bp)} className="w-9 h-9 flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 hover:border-rose-300 shadow-sm transition-all shrink-0" title="Bulk Print / Save Consolidated PDF"><FileText size={16} /></button>}
                                                        <button onClick={() => onEditBlueprint(bp)} className="w-9 h-9 flex items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 hover:border-blue-300 shadow-sm transition-all shrink-0" title="View/Edit"><Edit2 size={16} /></button>
                                                        <button onClick={() => handleToggleLock(ids)} className={`w-9 h-9 flex items-center justify-center rounded-lg border shadow-sm transition-all shrink-0 ${anyLocked ? 'border-amber-200 bg-amber-50 text-amber-600 hover:bg-amber-100 hover:border-amber-300' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 hover:border-slate-300'}`} title="Lock/Unlock">{anyLocked ? <Lock size={16} /> : <Unlock size={16} />}</button>
                                                        <button onClick={() => handleToggleHidden(ids)} className={`w-9 h-9 flex items-center justify-center rounded-lg border shadow-sm transition-all shrink-0 ${anyHidden ? 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600 hover:border-slate-300' : 'border-sky-200 bg-sky-50 text-sky-600 hover:bg-sky-100 hover:border-sky-300'}`} title="Show/Hide">{anyHidden ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                                                        <button onClick={() => handleResetConfirmation(ids)} disabled={!anyConfirmed || ids.some(id => resettingBlueprintIds.has(id))} className={`w-9 h-9 flex items-center justify-center rounded-lg border shadow-sm transition-all shrink-0 ${anyConfirmed ? 'border-orange-200 bg-orange-50 text-orange-600 hover:bg-orange-100 hover:border-orange-300' : 'border-slate-200 bg-slate-50 text-slate-300 opacity-60 pointer-events-none'} disabled:opacity-50`} title="Reset Confirmation">{ids.some(id => resettingBlueprintIds.has(id)) ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />}</button>
                                                        <button onClick={() => handleDelete(ids)} className="w-9 h-9 flex items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-500 hover:bg-red-100 hover:border-red-300 hover:text-red-700 shadow-sm transition-all shrink-0" title="Delete"><Trash2 size={16} /></button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan={6} className="px-6 py-20 text-center text-gray-400">
                                            <FileText size={48} className="mx-auto opacity-10 mb-2" />
                                            <p className="font-black uppercase tracking-widest text-xs italic">No matching papers</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    )}
                </div>

                {/* Desktop Pagination Controls */}
                {!loading && groupedBlueprints.length > 0 && (
                    <div className="px-6 py-4 border-t border-gray-50 bg-gray-50/20 flex flex-col sm:flex-row items-center justify-between gap-4">
                        {/* Page Size & Info */}
                        <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
                            <div className="flex items-center gap-2">
                                <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">Rows per page:</span>
                                <select
                                    value={pageSize}
                                    onChange={(e) => {
                                        setPageSize(Number(e.target.value));
                                        setCurrentPage(1);
                                    }}
                                    className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-xs font-black text-gray-700 focus:outline-none shadow-sm cursor-pointer"
                                >
                                    {[5, 10, 15, 20, 25].map(size => (
                                        <option key={size} value={size}>{size}</option>
                                    ))}
                                </select>
                            </div>
                            <span className="text-xs font-bold text-gray-500">
                                Showing {groupedBlueprints.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to{' '}
                                {Math.min(currentPage * pageSize, groupedBlueprints.length)} of {groupedBlueprints.length} entries
                            </span>
                        </div>

                        {/* Page Navigation */}
                        {totalPages > 1 && (
                            <div className="flex items-center gap-1.5 w-full sm:w-auto justify-center sm:justify-end">
                                <button
                                    onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                                    disabled={currentPage === 1}
                                    className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 disabled:hover:text-gray-500 transition-all shadow-sm active:scale-95 shrink-0"
                                >
                                    <ChevronLeft size={16} strokeWidth={2.5} />
                                </button>

                                {/* Direct Page Links */}
                                {Array.from({ length: totalPages }).map((_, idx) => {
                                    const pageNum = idx + 1;
                                    const isFirst = pageNum === 1;
                                    const isLast = pageNum === totalPages;
                                    const isWithinRange = Math.abs(pageNum - currentPage) <= 1;

                                    if (isFirst || isLast || isWithinRange) {
                                        return (
                                            <button
                                                key={pageNum}
                                                onClick={() => setCurrentPage(pageNum)}
                                                className={`w-9 h-9 rounded-xl font-black text-xs transition-all shadow-sm active:scale-95 shrink-0 ${
                                                    currentPage === pageNum
                                                        ? 'bg-blue-600 text-white border border-blue-600 shadow-blue-100'
                                                        : 'bg-white text-gray-600 hover:bg-blue-50/20 border border-gray-100'
                                                }`}
                                            >
                                                {pageNum}
                                            </button>
                                        );
                                    } else if (
                                        (pageNum === 2 && currentPage > 3) ||
                                        (pageNum === totalPages - 1 && currentPage < totalPages - 2)
                                    ) {
                                        return <span key={pageNum} className="text-gray-400 text-xs px-1 select-none">...</span>;
                                    }
                                    return null;
                                })}

                                <button
                                    onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                                    disabled={currentPage === totalPages}
                                    className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 disabled:hover:text-gray-500 transition-all shadow-sm active:scale-95 shrink-0"
                                >
                                    <ChevronRight size={16} strokeWidth={2.5} />
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
            ) : (
            <div className="hidden lg:block">
                {loading ? (
                    <div className="p-6 bg-white rounded-2xl border border-gray-100"><CardSkeleton count={4} /></div>
                ) : paginatedGroupedBlueprints.length > 0 ? (
                    <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-4">
                        {paginatedGroupedBlueprints.map((group) => {
                            const bp = group[0];
                            const ids = group.map(b => b.id);
                            const allConfirmed = group.every(b => b.isConfirmed);
                            const anyConfirmed = group.some(b => b.isConfirmed);
                            const anyLocked = group.some(b => b.isLocked);
                            const anyHidden = group.some(b => b.isHidden);
                            return (
                                <div key={bp.id} className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex flex-col gap-4 hover:shadow-md transition-all">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-start gap-3 min-w-0">
                                            <div className="p-2 bg-blue-50 rounded-lg text-blue-600 shrink-0"><FileText size={20} /></div>
                                            <div className="min-w-0">
                                                <div className="font-black text-blue-700 text-sm uppercase tracking-tight">Class {bp.classLevel}</div>
                                                <div className="font-black text-gray-900 text-xs mt-1 uppercase line-clamp-2">{bp.subject}</div>
                                                <div className="text-[11px] text-gray-500 font-semibold mt-1 line-clamp-2">{bp.questionPaperTypeName || bp.examTerm}</div>
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <button onClick={() => handleUpdateSet(ids, bp.setId || 'SET A')} className="px-1.5 py-0.5 rounded bg-purple-50 hover:bg-purple-100 text-purple-600 text-[9px] font-black uppercase border border-purple-100 flex items-center gap-1 transition-all cursor-pointer" title="Click to update Set / தொகுப்பை மாற்றுக">
                                                <span>{bp.setId || 'SET A'}</span><Edit2 size={8} />
                                            </button>
                                            <span className="text-[10px] font-mono text-gray-400">#{bp.id.substring(0, 6)}</span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-y-3 py-3 border-y border-gray-50">
                                        <div className="flex items-center gap-2 text-gray-600">
                                            <UserIcon size={14} className="text-gray-400" />
                                            <div className="flex flex-col min-w-0">
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Assigned Teacher</span>
                                                <span className="text-xs font-bold truncate">{group.map(b => users.find(u => u.id === (b as any).userId)?.name || 'Unknown').filter((v, i, a) => a.indexOf(v) === i).join(', ')}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 text-gray-600">
                                            <Calendar size={14} className="text-gray-400" />
                                            <div className="flex flex-col">
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Created</span>
                                                <span className="text-xs font-bold">{new Date(bp.createdAt).toLocaleDateString('en-GB')}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 text-gray-600">
                                            <Clock size={14} className="text-gray-400" />
                                            <div className="flex flex-col">
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">Last Updated</span>
                                                <span className="text-xs font-bold">{(bp as any).lastModified ? new Date((bp as any).lastModified).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : 'N/A'}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-start gap-2">
                                            <div className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${allConfirmed ? 'bg-green-100 text-green-700' : anyConfirmed ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-600'}`}>{allConfirmed ? 'Confirmed' : anyConfirmed ? 'Partial' : 'Draft'}</div>
                                            <div className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${anyLocked ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>{anyLocked ? 'Locked' : 'Open'}</div>
                                            {anyHidden && <div className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-gray-200 text-gray-700">Hidden</div>}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-2">
                                        <button onClick={() => setSelectedShareBp(bp.id)} className="flex items-center gap-1.5 px-3 py-2 bg-blue-50 text-blue-600 rounded-xl text-xs font-bold hover:bg-blue-100 transition-all" title="Share">
                                            <Share2 size={16} /><span>Share</span>
                                        </button>
                                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                            <button onClick={() => onEditBlueprint(bp)} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${allConfirmed ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'}`} title="Edit"><Edit2 size={16} strokeWidth={2.25} /></button>
                                            <button onClick={() => handleToggleLock(ids)} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${anyLocked ? 'border-red-200 bg-red-50 text-red-600 hover:bg-red-100' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700'}`} title={anyLocked ? "Unlock" : "Lock"}>{anyLocked ? <Lock size={16} strokeWidth={2.25} /> : <Unlock size={16} strokeWidth={2.25} />}</button>
                                            <button onClick={() => handleToggleHidden(ids)} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${anyHidden ? 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100' : 'border-slate-200 bg-white text-slate-500 hover:border-sky-200 hover:bg-sky-50 hover:text-sky-700'}`} title={anyHidden ? "Show" : "Hide"}>{anyHidden ? <EyeOff size={16} strokeWidth={2.25} /> : <Eye size={16} strokeWidth={2.25} />}</button>
                                            {(user.role === 'ADMIN' || user.role === 'WEBMASTER') && anyConfirmed && (
                                                <button onClick={() => handleResetConfirmation(ids)} disabled={ids.some(id => resettingBlueprintIds.has(id))} className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-all active:scale-95 ${ids.some(id => resettingBlueprintIds.has(id)) ? 'cursor-not-allowed border-orange-100 bg-orange-50 text-orange-300' : 'border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100'}`} title="Reset Confirmation">{ids.some(id => resettingBlueprintIds.has(id)) ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} strokeWidth={2.25} />}</button>
                                            )}
                                            <button onClick={() => handleDelete(ids)} className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-all active:scale-95 hover:bg-rose-100" title="Delete"><Trash2 size={16} strokeWidth={2.25} /></button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="bg-white rounded-2xl border-2 border-dashed border-gray-100 p-12 text-center text-gray-400">
                        <FileText size={48} className="mx-auto opacity-20 mb-3" />
                        <p className="font-bold uppercase tracking-widest text-xs">No question papers found</p>
                    </div>
                )}

                {/* Desktop Grid Pagination */}
                {!loading && groupedBlueprints.length > 0 && (
                    <div className="mt-4 bg-white px-6 py-4 rounded-2xl border border-gray-100 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                            <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">Rows per page:</span>
                            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }} className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-xs font-black text-gray-700 focus:outline-none shadow-sm cursor-pointer">
                                {[5, 10, 15, 20, 25].map(size => (<option key={size} value={size}>{size}</option>))}
                            </select>
                        </div>
                        <span className="text-xs font-bold text-gray-500">Showing {groupedBlueprints.length === 0 ? 0 : (currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, groupedBlueprints.length)} of {groupedBlueprints.length} entries</span>
                        {totalPages > 1 && (
                            <div className="flex items-center gap-1.5 w-full sm:w-auto justify-center sm:justify-end">
                                <button onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))} disabled={currentPage === 1} className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 transition-all shadow-sm active:scale-95 shrink-0"><ChevronLeft size={16} strokeWidth={2.5} /></button>
                                {Array.from({ length: totalPages }).map((_, idx) => {
                                    const pageNum = idx + 1;
                                    const isFirst = pageNum === 1; const isLast = pageNum === totalPages; const isWithinRange = Math.abs(pageNum - currentPage) <= 1;
                                    if (isFirst || isLast || isWithinRange) {
                                        return <button key={pageNum} onClick={() => setCurrentPage(pageNum)} className={`w-9 h-9 rounded-xl font-black text-xs transition-all shadow-sm active:scale-95 shrink-0 ${currentPage === pageNum ? 'bg-blue-600 text-white border border-blue-600 shadow-blue-100' : 'bg-white text-gray-600 hover:bg-blue-50/20 border border-gray-100'}`}>{pageNum}</button>;
                                    } else if ((pageNum === 2 && currentPage > 3) || (pageNum === totalPages - 1 && currentPage < totalPages - 2)) {
                                        return <span key={pageNum} className="text-gray-400 text-xs px-1 select-none">...</span>;
                                    }
                                    return null;
                                })}
                                <button onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))} disabled={currentPage === totalPages} className="w-9 h-9 flex items-center justify-center bg-white border border-gray-100 rounded-xl text-gray-500 hover:text-blue-600 disabled:opacity-40 transition-all shadow-sm active:scale-95 shrink-0"><ChevronRight size={16} strokeWidth={2.5} /></button>
                            </div>
                        )}
                    </div>
                )}
            </div>
            )}


            {/* Sharing Details Modal */}
            {selectedShareBp && activeShareBp && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
                        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 flex-shrink-0">
                            <div>
                                <h3 className="text-lg font-bold text-gray-900">Sharing Management</h3>
                                <p className="text-xs text-gray-500">Managing for: {activeShareBp.questionPaperTypeName}</p>
                            </div>
                            <button
                                onClick={() => setSelectedShareBp(null)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 gap-6">
                            {/* Current Shared Users */}
                            <div>
                                <h4 className="text-sm font-bold text-gray-700 mb-4 flex items-center gap-2">
                                    <Share2 size={16} /> Currently Shared With / தற்போது பகிரப்பட்டது
                                </h4>
                                <div className="space-y-3">
                                    {loadingShared ? (
                                        <div className="text-center py-10 bg-gray-50 rounded-xl border border-gray-100 flex flex-col items-center justify-center">
                                            <Loader2 size={24} className="text-blue-600 animate-spin mb-2" />
                                            <p className="text-xs text-gray-500">Loading shared users...</p>
                                        </div>
                                    ) : sharedUsers.length > 0 ? (
                                        sharedUsers.map(user => (
                                            <div key={user.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-100 group hover:border-blue-200 hover:bg-blue-50/30 transition-all">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-bold text-sm">
                                                        {user.name?.charAt(0) || '?'}
                                                    </div>
                                                    <div className="overflow-hidden">
                                                        <div className="text-xs font-bold text-gray-900 truncate">{user.name || user.username}</div>
                                                        <div className="text-[10px] text-gray-500 truncate">@{user.username}</div>
                                                    </div>
                                                </div>
                                                <button
                                                    onClick={() => handleRemoveShare(selectedShareBp, user.id)}
                                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                    title="Remove Access"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="text-center py-10 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                                            <Share2 size={32} className="mx-auto text-gray-200 mb-2" />
                                            <p className="text-xs text-gray-500 italic">Not shared with anyone</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                            {/* Share with New Users */}
                            <div>
                                <h4 className="text-sm font-bold text-gray-700 mb-4 flex items-center gap-2">
                                    <UserPlus size={16} /> Share With New Users / புதிய பயனருடன் பகிர
                                </h4>
                                <div className="relative mb-4">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                                    <input
                                        type="text"
                                        placeholder="Search users..."
                                        value={userSearchTerm}
                                        onChange={(e) => setUserSearchTerm(e.target.value)}
                                        className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                                    />
                                </div>
                                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                                    {users
                                        .filter(u =>
                                            u.id !== activeShareBp.ownerId &&
                                            !activeShareBp.sharedWith?.includes(u.id) &&
                                            (u.name.toLowerCase().includes(userSearchTerm.toLowerCase()) ||
                                                u.username.toLowerCase().includes(userSearchTerm.toLowerCase()))
                                        )
                                        .map(user => (
                                            <button
                                                key={user.id}
                                                onClick={() => handleAddShare(selectedShareBp, user.id)}
                                                className="w-full flex items-center justify-between p-3 border border-gray-100 rounded-xl hover:border-blue-500 hover:bg-blue-50/20 transition-all text-left group"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 font-bold text-sm group-hover:bg-blue-100 group-hover:text-blue-700">
                                                        {user.name.charAt(0)}
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-bold text-gray-800">{user.name}</div>
                                                        <div className="text-[10px] text-gray-500">{user.username}</div>
                                                    </div>
                                                </div>
                                                <Plus size={16} className="text-gray-400 group-hover:text-blue-600" />
                                            </button>
                                        ))
                                    }
                                    {userSearchTerm && users.filter(u =>
                                        u.id !== activeShareBp.ownerId &&
                                        !activeShareBp.sharedWith?.includes(u.id) &&
                                        (u.name.toLowerCase().includes(userSearchTerm.toLowerCase()) ||
                                            u.username.toLowerCase().includes(userSearchTerm.toLowerCase()))
                                    ).length === 0 && (
                                            <p className="text-xs text-center text-gray-400 py-4 italic">No matching users found</p>
                                        )}
                                </div>
                            </div>
                        </div>

                        <div className="p-4 bg-gray-50 border-t border-gray-100 text-right flex-shrink-0">
                            <button
                                onClick={() => setSelectedShareBp(null)}
                                className="px-6 py-2 bg-white border border-gray-200 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-100 transition-colors shadow-sm"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminQuestionPaperManager;
