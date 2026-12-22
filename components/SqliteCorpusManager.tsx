import React, { useEffect, useState } from 'react';
import Swal from 'sweetalert2';
import {
  ArrowLeft,
  Database,
  Edit2,
  Plus,
  Search,
  Trash2,
  X,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Play,
  Loader2,
} from 'lucide-react';
import {
  SqliteCorpusEntry,
  SqliteCorpusStats,
  addSqliteCorpusEntry,
  deleteSqliteCorpusEntry,
  getSqliteCorpusStats,
  searchSqliteCorpus,
  startNlpService,
  updateSqliteCorpusEntry,
} from '../services/db';

interface SqliteCorpusManagerProps {
  onBack: () => void;
}

const SOURCE_OPTIONS = [
  { value: '', label: 'அனைத்துத் தொகுப்புகளும் (All Sources)' },
  { value: 'ADMIN_CUSTOM', label: 'ADMIN_CUSTOM (புதிதாகச் சேர்த்தவை)' },
  { value: 'ISOLATED_ERRORS', label: 'ISOLATED_ERRORS (8.85M)' },
  { value: 'RWE_NWE', label: 'RWE_NWE (666K)' },
  { value: 'RWE_SE', label: 'RWE_SE (2.7K)' },
  { value: 'SE_NWE', label: 'SE_NWE (134K)' },
  { value: 'SE_RWE_NWE', label: 'SE_RWE_NWE (495K)' },
];

const ERROR_TYPE_OPTIONS = [
  'ADMIN_CUSTOM',
  'RWE_M',
  'RWE_KN',
  'SE_VA',
  'SE_VD',
  'NWE_SUB',
  'RWE_M+SE_VA',
  'RWE_M+SE_VD',
];

const SqliteCorpusManager: React.FC<SqliteCorpusManagerProps> = ({ onBack }) => {
  const [stats, setStats] = useState<SqliteCorpusStats | null>(null);
  const [entries, setEntries] = useState<SqliteCorpusEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [startingService, setStartingService] = useState(false);

  const [query, setQuery] = useState('');
  const [sourceFile, setSourceFile] = useState('');
  const [errorType, setErrorType] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<SqliteCorpusEntry | null>(null);
  const [errTextInput, setErrTextInput] = useState('');
  const [corrTextInput, setCorrTextInput] = useState('');
  const [errorTypeInput, setErrorTypeInput] = useState('ADMIN_CUSTOM');
  const [editDistInput, setEditDistInput] = useState(1);
  const [saving, setSaving] = useState(false);

  const loadData = async (overridePage?: number) => {
    const activePage = overridePage ?? page;
    setLoading(true);
    setOfflineError(null);
    try {
      const [statsRes, listRes] = await Promise.all([
        getSqliteCorpusStats(),
        searchSqliteCorpus({
          q: query,
          source_file: sourceFile,
          error_type: errorType,
          page: activePage,
          limit: 50,
        }),
      ]);
      setStats(statsRes);
      setEntries(listRes.entries || []);
      setHasMore(Boolean(listRes.has_more));
    } catch (err: any) {
      setOfflineError(err?.message || 'Python NLP சேவை (127.0.0.1:8001) இயங்கவில்லை.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [page, sourceFile]);

  const handleStartService = async () => {
    setStartingService(true);
    try {
      const res = await startNlpService();
      await loadData();
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: res?.message || 'Python NLP சேவை தொடங்கப்பட்டது.',
        showConfirmButton: false,
        timer: 2500,
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'சேவையைத் தொடங்க முடியவில்லை',
        text: err?.message || 'Python NLP சேவையைத் தொடங்குவதில் சிக்கல் ஏற்பட்டது.',
      });
    } finally {
      setStartingService(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadData(1);
  };

  const openAddModal = () => {
    setEditingEntry(null);
    setErrTextInput('');
    setCorrTextInput('');
    setErrorTypeInput('ADMIN_CUSTOM');
    setEditDistInput(1);
    setIsModalOpen(true);
  };

  const openEditModal = (entry: SqliteCorpusEntry) => {
    setEditingEntry(entry);
    setErrTextInput(entry.err_text);
    setCorrTextInput(entry.corr_text);
    setErrorTypeInput(entry.error_type || 'ADMIN_CUSTOM');
    setEditDistInput(entry.edit_dist ?? 1);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!errTextInput.trim() || !corrTextInput.trim()) return;
    setSaving(true);
    try {
      if (editingEntry) {
        await updateSqliteCorpusEntry(editingEntry.id, {
          err_text: errTextInput.trim(),
          corr_text: corrTextInput.trim(),
          error_type: errorTypeInput.trim() || 'ADMIN_CUSTOM',
          edit_dist: Number(editDistInput) || 1,
        });
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'success',
          title: 'தரவு திருத்தப்பட்டது.',
          showConfirmButton: false,
          timer: 2000,
        });
      } else {
        const res = await addSqliteCorpusEntry({
          err_text: errTextInput.trim(),
          corr_text: corrTextInput.trim(),
          error_type: errorTypeInput.trim() || 'ADMIN_CUSTOM',
          edit_dist: Number(editDistInput) || 1,
          source_file: 'ADMIN_CUSTOM',
        });
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: res.added ? 'success' : 'info',
          title: res.added
            ? 'புதிய பிழைத்திருத்தத் தரவு சேர்க்கப்பட்டது.'
            : 'இந்தத் தரவு ஏற்கனவே SQLite தொகுப்பில் உள்ளது.',
          showConfirmButton: false,
          timer: 2200,
        });
      }
      setIsModalOpen(false);
      await loadData();
    } catch (err: any) {
      Swal.fire('பிழை', err?.message || 'சேமிப்பதில் சிக்கல் ஏற்பட்டது.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entry: SqliteCorpusEntry) => {
    const confirm = await Swal.fire({
      title: 'தரவை நீக்கவா?',
      text: `"${entry.err_text}" → "${entry.corr_text}"`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      confirmButtonText: 'நீக்கு',
      cancelButtonText: 'ரத்து',
    });
    if (!confirm.isConfirmed) return;

    try {
      await deleteSqliteCorpusEntry(entry.id);
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'தரவு நீக்கப்பட்டது.',
        showConfirmButton: false,
        timer: 1800,
      });
      await loadData();
    } catch (err: any) {
      Swal.fire('பிழை', err?.message || 'நீக்குவதில் சிக்கல் ஏற்பட்டது.', 'error');
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-100 pb-5">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 transition"
            title="திரும்புக"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
              <Database className="text-indigo-600" size={24} />
              SQLite பிழைத்திருத்தத் தொகுப்பு (spell_corpus.sqlite)
            </h1>
            <p className="text-sm font-semibold text-gray-400 mt-0.5">
              10.15M தமிழ் பிழைத்திருத்த வாக்கியத் தொகுப்பில் தேட, சேர்க்க, திருத்த மற்றும் நீக்க.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-xs font-bold text-gray-700 transition"
          >
            <RefreshCw size={14} />
            புதுப்பி
          </button>
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white shadow-sm transition"
          >
            <Plus size={15} />
            புதிய தரவு சேர்
          </button>
        </div>
      </div>

      {offlineError && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-900">
          <div className="flex items-start gap-3">
            <AlertCircle size={18} className="shrink-0 mt-0.5 text-amber-600" />
            <div className="text-xs font-semibold space-y-1">
              <p className="font-bold">{offlineError}</p>
              <p>
                இதை இயக்க: <code className="px-1.5 py-0.5 bg-amber-100 rounded">uvicorn nlp_service.app:app --host 127.0.0.1 --port 8001</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleStartService}
            disabled={startingService}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-60 shrink-0"
          >
            {startingService ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            <span>{startingService ? 'தொடங்குகிறது...' : 'சேவையைத் தொடங்கு'}</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
          <div className="text-xs font-bold text-gray-400">மொத்தப் பதிவுகள்</div>
          <div className="text-2xl font-black text-gray-900 mt-1">
            {stats?.total_rows?.toLocaleString() || '0'}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
          <div className="text-xs font-bold text-gray-400">SQLite கோப்பு அளவு</div>
          <div className="text-2xl font-black text-indigo-600 mt-1">
            {stats?.size_mb ? `${stats.size_mb} MB` : '0 MB'}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
          <div className="text-xs font-bold text-gray-400">தற்போதைய பக்கம்</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">பக்கம் {page}</div>
        </div>
      </div>

      <form onSubmit={handleSearchSubmit} className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="வாக்கியம் அல்லது சொல்லைத் தேடுக (எ.கா: ஆரம் ஒரு கருவி)..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-gray-900 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={sourceFile}
          onChange={(e) => {
            setSourceFile(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-slate-100 bg-white dark:bg-slate-800 focus:border-indigo-500 focus:outline-none"
        >
          {SOURCE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100">
              {opt.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={errorType}
          onChange={(e) => setErrorType(e.target.value)}
          placeholder="Error Type (RWE_KN...)"
          className="px-3 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-gray-900 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500 w-full md:w-44 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-gray-900 hover:bg-black text-white text-xs font-bold transition"
        >
          தேடு
        </button>
      </form>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100 text-[11px] font-black text-gray-500 uppercase">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">பிழை வாக்கியம் (Error)</th>
                <th className="py-3 px-4">சரியான வாக்கியம் (Corrected)</th>
                <th className="py-3 px-4">வகை / தொகுப்பு</th>
                <th className="py-3 px-4 text-right">செயல்கள்</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-gray-400 font-semibold">
                    ஏற்றுகிறது...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-gray-400 font-semibold">
                    தரவுகள் எதுவும் கிடைக்கவில்லை.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-gray-50/70 transition">
                    <td className="py-3 px-4 font-mono text-xs text-gray-400">{entry.id}</td>
                    <td className="py-3 px-4 font-medium text-rose-700">{entry.err_text}</td>
                    <td className="py-3 px-4 font-semibold text-emerald-700">{entry.corr_text}</td>
                    <td className="py-3 px-4">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-bold mr-1">
                        {entry.error_type}
                      </span>
                      <span className="text-[11px] text-gray-400 font-semibold">{entry.source_file}</span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => openEditModal(entry)}
                        className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition mr-1"
                        title="திருத்து"
                      >
                        <Edit2 size={15} />
                      </button>
                      <button
                        onClick={() => handleDelete(entry)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition"
                        title="நீக்கு"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-gray-50/50">
          <button
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-700 disabled:opacity-40"
          >
            <ChevronLeft size={14} /> முந்தையது
          </button>
          <span className="text-xs font-bold text-gray-500">பக்கம் {page}</span>
          <button
            disabled={!hasMore || loading}
            onClick={() => setPage((p) => p + 1)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-700 disabled:opacity-40"
          >
            அடுத்தது <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-slate-700 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-800">
              <h3 className="text-base font-black text-gray-900 dark:text-slate-100">
                {editingEntry ? `தரவைத் திருத்து (#${editingEntry.id})` : 'புதிய பிழைத்திருத்தத் தரவு சேர்'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-600 dark:text-slate-300 mb-1">பிழை வாக்கியம் (Error Text)</label>
                <textarea
                  rows={2}
                  required
                  value={errTextInput}
                  onChange={(e) => setErrTextInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-gray-900 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  placeholder="எ.கா: ஆரம் ஒரு கருவி"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 dark:text-slate-300 mb-1">சரியான வாக்கியம் (Corrected Text)</label>
                <textarea
                  rows={2}
                  required
                  value={corrTextInput}
                  onChange={(e) => setCorrTextInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-gray-900 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  placeholder="எ.கா: அரம் ஒரு கருவி"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-slate-300 mb-1">Error Type</label>
                  <select
                    value={errorTypeInput}
                    onChange={(e) => setErrorTypeInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {ERROR_TYPE_OPTIONS.map((t) => (
                      <option key={t} value={t} className="bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100">
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 dark:text-slate-300 mb-1">Edit Distance</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={editDistInput}
                    onChange={(e) => setEditDistInput(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-gray-900 dark:text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800"
                >
                  ரத்து
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white disabled:opacity-50"
                >
                  {saving ? 'சேமிக்கிறது...' : 'சேமி'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SqliteCorpusManager;
