import React, { useEffect, useMemo, useState } from 'react';
import Swal from 'sweetalert2';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  Edit2,
  Eye,
  EyeOff,
  FolderArchive,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { Blueprint, ExamTerm, ManagedExam } from '../types';
import {
  deleteManagedExam,
  getBlueprints,
  getCurrentAcademicYear,
  getManagedExams,
  saveManagedExam,
  setAcademicYearExamsActive,
  syncManagedExams,
  restoreTermExams,
  toggleManagedExamActive,
} from '../services/db';

const TERM_OPTIONS = [
  ExamTerm.FIRST,
  ExamTerm.SECOND,
  ExamTerm.THIRD,
  ExamTerm.SSLC,
];

const AdminManageExams: React.FC = () => {
  const defaultYear = getCurrentAcademicYear();
  const [exams, setExams] = useState<ManagedExam[]>([]);
  const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Create form state
  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [examTerm, setExamTerm] = useState<string>(ExamTerm.FIRST);
  const [name, setName] = useState(`${ExamTerm.FIRST} (${defaultYear})`);
  const [nameEdited, setNameEdited] = useState(false);
  const [isActive, setIsActive] = useState(true);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editTerm, setEditTerm] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Filters
  const [filterYear, setFilterYear] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ACTIVE' | 'HIDDEN'>('ACTIVE');

  const loadData = async () => {
    setLoading(true);
    try {
      let [examList, bpList] = await Promise.all([
        getManagedExams(),
        getBlueprints('all').catch(() => [] as Blueprint[]),
      ]);
      // Ensure standard 2026-27 terms + existing blueprint exams are synced if missing
      const hasAllStandardCurrent = TERM_OPTIONS.every(term =>
        examList.some(
          e => e.academicYear.trim() === defaultYear && e.examTerm.trim().toLowerCase() === term.toLowerCase()
        )
      );
      if (!hasAllStandardCurrent) {
        examList = await syncManagedExams().catch(() => examList);
      }
      setExams(examList);
      setBlueprints(bpList);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (!nameEdited) {
      setName(`${examTerm} (${academicYear})`);
    }
  }, [examTerm, academicYear, nameEdited]);

  const blueprintCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const bp of blueprints) {
      const key = `${String(bp.academicYear || '').trim().toLowerCase()}|${String(bp.examTerm || '').trim().toLowerCase()}`;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [blueprints]);

  const unindexedBlueprintExams = useMemo(() => {
    const existingKeys = new Set(
      exams.map(e => `${e.academicYear.trim().toLowerCase()}|${e.examTerm.trim().toLowerCase()}`)
    );
    const missing = new Map<string, { academicYear: string; examTerm: string; count: number }>();
    for (const bp of blueprints) {
      const yr = String(bp.academicYear || defaultYear).trim();
      const term = String(bp.examTerm || '').trim();
      if (!term) continue;
      const key = `${yr.toLowerCase()}|${term.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        const cur = missing.get(key);
        missing.set(key, { academicYear: yr, examTerm: term, count: (cur?.count || 0) + 1 });
      }
    }
    return [...missing.values()];
  }, [blueprints, exams, defaultYear]);

  const academicYears = useMemo(() => {
    const set = new Set<string>([defaultYear]);
    exams.forEach(e => {
      if (e.academicYear) set.add(e.academicYear);
    });
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [exams, defaultYear]);

  const filteredExams = useMemo(() => {
    return exams.filter(e => {
      if (filterYear !== 'ALL' && e.academicYear !== filterYear) return false;
      if (filterStatus === 'ACTIVE' && !e.isActive) return false;
      if (filterStatus === 'HIDDEN' && e.isActive) return false;
      return true;
    });
  }, [exams, filterYear, filterStatus]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanYear = academicYear.trim();
    const cleanTerm = examTerm.trim();
    if (!cleanName || !cleanYear || !cleanTerm) {
      await Swal.fire('Missing Details', 'Exam name, Academic Year, and Exam Term are required.', 'warning');
      return;
    }
    const duplicate = exams.find(
      x => x.academicYear.trim().toLowerCase() === cleanYear.toLowerCase() &&
        x.examTerm.trim().toLowerCase() === cleanTerm.toLowerCase()
    );
    if (duplicate) {
      await Swal.fire('Already Exists', `"${cleanTerm}" for ${cleanYear} already exists.`, 'info');
      return;
    }

    setSaving(true);
    try {
      const created = await saveManagedExam({
        name: cleanName,
        academicYear: cleanYear,
        examTerm: cleanTerm,
        isActive,
      });
      setExams(prev => [created, ...prev]);
      setNameEdited(false);
      setShowCreateModal(false);
      await Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: 'Exam created', timer: 1600, showConfirmButton: false });
    } catch (err) {
      await Swal.fire('Error', err instanceof Error ? err.message : 'Failed to create exam', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (exam: ManagedExam) => {
    try {
      const updated = await toggleManagedExamActive(exam.id, !exam.isActive);
      setExams(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      await Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: updated.isActive ? 'Exam activated (Visible)' : 'Exam hidden (Archived)',
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (err) {
      await Swal.fire('Error', err instanceof Error ? err.message : 'Failed to update exam status', 'error');
    }
  };

  const handleDelete = async (exam: ManagedExam) => {
    const key = `${exam.academicYear.trim().toLowerCase()}|${exam.examTerm.trim().toLowerCase()}`;
    const linkedCount = blueprintCountMap.get(key) || 0;
    const res = await Swal.fire({
      title: `Delete "${exam.name}"?`,
      text: linkedCount > 0
        ? `${linkedCount} blueprint(s) exist for ${exam.academicYear} (${exam.examTerm}). Deleting this entry will remove it from Manage Exams.`
        : 'This exam entry will be permanently removed.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      confirmButtonText: 'Delete',
      cancelButtonText: 'Cancel',
    });
    if (!res.isConfirmed) return;

    try {
      await deleteManagedExam(exam.id);
      setExams(prev => prev.filter(item => item.id !== exam.id));
      await Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: 'Exam deleted', timer: 1500, showConfirmButton: false });
    } catch (err) {
      await Swal.fire('Error', err instanceof Error ? err.message : 'Failed to delete exam', 'error');
    }
  };

  const handleYearVisibility = async (yr: string, nextActive: boolean) => {
    const actionLabel = nextActive ? 'Activate (Show)' : 'Hide (Archive)';
    const res = await Swal.fire({
      title: `${actionLabel} all exams in ${yr}?`,
      text: nextActive
        ? `All exams in ${yr} will appear in exam lists.`
        : `All exams in ${yr} will be hidden from exam lists.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: actionLabel,
      cancelButtonText: 'Cancel',
    });
    if (!res.isConfirmed) return;

    try {
      const updated = await setAcademicYearExamsActive(yr, nextActive);
      setExams(updated);
      await Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: `${yr} exams updated`, timer: 1600, showConfirmButton: false });
    } catch (err) {
      await Swal.fire('Error', err instanceof Error ? err.message : 'Failed to update year visibility', 'error');
    }
  };

  const startEdit = (exam: ManagedExam) => {
    setEditingId(exam.id);
    setEditName(exam.name);
    setEditYear(exam.academicYear);
    setEditTerm(exam.examTerm);
    setEditActive(exam.isActive);
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  const handleSaveEdit = async (examId: string) => {
    const cleanName = editName.trim();
    const cleanYear = editYear.trim();
    const cleanTerm = editTerm.trim();
    if (!cleanName || !cleanYear || !cleanTerm) {
      await Swal.fire('Missing Details', 'Exam name, Academic Year, and Exam Term are required.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const updated = await saveManagedExam({
        id: examId,
        name: cleanName,
        academicYear: cleanYear,
        examTerm: cleanTerm,
        isActive: editActive,
      });
      setExams(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      setEditingId(null);
      await Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: 'Exam updated', timer: 1500, showConfirmButton: false });
    } catch (err) {
      await Swal.fire('Error', err instanceof Error ? err.message : 'Failed to update exam', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreFirstAndSecond = async () => {
    setSaving(true);
    try {
      const list = await restoreTermExams();
      setExams(list);
      await Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'First & Second Term exams restored',
        timer: 1800,
        showConfirmButton: false
      });
    } catch (err) {
      await Swal.fire('Error', err instanceof Error ? err.message : 'Failed to restore exams', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleImportExisting = async () => {
    setSaving(true);
    try {
      const synced = await syncManagedExams();
      setExams(synced);
      await Swal.fire('Synced', 'All current (2026-27) and past exams synced.', 'success');
    } catch (err) {
      await Swal.fire('Error', err instanceof Error ? err.message : 'Failed to sync exams', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeCount = exams.filter(e => e.isActive).length;
  const hiddenCount = exams.filter(e => !e.isActive).length;

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-100">
            <CalendarDays size={22} />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Manage Exams</h2>
            <p className="text-xs text-slate-500 font-medium">
              Create, delete, hide completed academic year exams, or re-activate them. Only active exams appear in exam lists.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto">
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap shrink-0">
            Active: {activeCount}
          </span>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
            Hidden: {hiddenCount}
          </span>
          <button
            type="button"
            onClick={handleRestoreFirstAndSecond}
            disabled={saving}
            className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Restore First Term & Second Term exams without data loss"
          >
            <Eye size={12} /> Restore Term 1 & 2
          </button>
          <button
            type="button"
            onClick={handleImportExisting}
            disabled={saving}
            className="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw size={12} /> Sync Exams
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={13} /> Create
          </button>
        </div>
      </div>

      {/* Sync existing blueprints prompt if needed */}
      {unindexedBlueprintExams.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-amber-900">
            <strong>{unindexedBlueprintExams.length}</strong> existing exam group(s) found in saved blueprints (
            {unindexedBlueprintExams.map(u => `${u.examTerm} ${u.academicYear}`).join(', ')}). Import them so they can be managed here.
          </div>
          <button
            type="button"
            onClick={handleRestoreFirstAndSecond}
            disabled={saving}
            className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Restore First Term & Second Term exams without data loss"
          >
            <Eye size={12} /> Restore Term 1 & 2
          </button>
          <button
            type="button"
            onClick={handleImportExisting}
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} /> Import Existing Exams
          </button>
        </div>
      )}

      {/* Create Exam Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-base font-extrabold text-slate-800">
                <Plus size={18} className="text-indigo-600" />
                <span>Create New Exam</span>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Academic Year</label>
                <input
                  type="text"
                  value={academicYear}
                  onChange={e => setAcademicYear(e.target.value)}
                  placeholder="2026-27"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Exam Term</label>
                <select
                  value={examTerm}
                  onChange={e => setExamTerm(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-800 bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                >
                  {TERM_OPTIONS.map(term => (
                    <option key={term} value={term}>{term}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Exam Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={e => {
                    setName(e.target.value);
                    setNameEdited(true);
                  }}
                  placeholder="First Term Summative (2026-27)"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={e => setIsActive(e.target.checked)}
                  className="rounded text-indigo-600"
                />
                <span>Active</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="py-2 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <Plus size={16} /> Create
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Filter & Academic Year Bulk Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-nowrap">
          <select
            value={filterYear}
            onChange={e => setFilterYear(e.target.value)}
            className="appearance-none rounded-xl border border-slate-200 !px-2.5 !py-1 !min-h-0 text-[11px] font-bold text-slate-700 bg-white outline-none w-auto shrink-0 cursor-pointer"
          >
            <option value="ALL">All Academic Years</option>
            {academicYears.map(yr => (
              <option key={yr} value={yr}>{yr}</option>
            ))}
          </select>
          <div className="inline-flex items-center rounded-xl border border-slate-200 p-0.5 bg-slate-50 shrink-0">
            {(['ALL', 'ACTIVE', 'HIDDEN'] as const).map(st => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  filterStatus === st ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {st === 'ALL' ? 'All' : st === 'ACTIVE' ? 'Active' : 'Hidden'}
              </button>
            ))}
          </div>
        </div>

        {filterYear !== 'ALL' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleYearVisibility(filterYear, false)}
              className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <FolderArchive size={14} /> Hide All {filterYear}
            </button>
            <button
              type="button"
              onClick={() => handleYearVisibility(filterYear, true)}
              className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <CheckCircle2 size={14} /> Activate All {filterYear}
            </button>
          </div>
        )}
      </div>

      {/* Exam List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm font-semibold text-slate-400">
          Loading managed exams...
        </div>
      ) : filteredExams.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center space-y-2">
          <CalendarDays size={32} className="mx-auto text-slate-300" />
          <p className="text-sm font-bold text-slate-600">No exams found</p>
          <p className="text-xs text-slate-400">Create an exam above to control which academic year exams appear in lists.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredExams.map(exam => {
            const key = `${exam.academicYear.trim().toLowerCase()}|${exam.examTerm.trim().toLowerCase()}`;
            const count = blueprintCountMap.get(key) || 0;
            const isEditing = editingId === exam.id;

            if (isEditing) {
              return (
                <div key={exam.id} className="rounded-2xl border-2 border-indigo-300 bg-indigo-50/30 p-4 shadow-xs space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Exam Name</label>
                      <input
                        type="text"
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Academic Year</label>
                      <input
                        type="text"
                        value={editYear}
                        onChange={e => setEditYear(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Exam Term</label>
                      <select
                        value={TERM_OPTIONS.includes(editTerm as ExamTerm) ? editTerm : '__CUSTOM__'}
                        onChange={e => {
                          if (e.target.value !== '__CUSTOM__') setEditTerm(e.target.value);
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                      >
                        {TERM_OPTIONS.map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                        {!TERM_OPTIONS.includes(editTerm as ExamTerm) && (
                          <option value="__CUSTOM__">{editTerm}</option>
                        )}
                      </select>
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editActive}
                          onChange={e => setEditActive(e.target.checked)}
                          className="rounded text-indigo-600"
                        />
                        <span>Active (Visible)</span>
                      </label>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <X size={14} /> Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(exam.id)}
                      disabled={saving}
                      className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Check size={14} /> Save
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={exam.id}
                className={`rounded-2xl border p-4 bg-white shadow-xs flex items-center justify-between gap-3 transition ${
                  exam.isActive ? 'border-slate-200' : 'border-slate-200/70 bg-slate-50/70 opacity-85'
                }`}
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 text-[11px] font-extrabold">
                      {exam.academicYear}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        exam.isActive
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {exam.isActive ? 'Active' : 'Hidden'}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {count} paper{count === 1 ? '' : 's'}
                    </span>
                  </div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">{exam.name}</h3>
                  <p className="text-xs text-slate-500 font-medium truncate">{exam.examTerm}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(exam)}
                    title="Edit exam"
                    className="w-9 h-9 rounded-xl border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center transition cursor-pointer"
                  >
                    <Edit2 size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggle(exam)}
                    title={exam.isActive ? 'Hide exam' : 'Activate / Show exam'}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                      exam.isActive
                        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    {exam.isActive ? <EyeOff size={15} /> : <Eye size={15} />}
                    <span>{exam.isActive ? 'Hide' : 'Show'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(exam)}
                    title="Delete exam"
                    className="w-9 h-9 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 flex items-center justify-center transition cursor-pointer"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AdminManageExams;
