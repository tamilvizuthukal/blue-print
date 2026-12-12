import React, { useState, useEffect } from 'react';
import { 
    ChevronLeft, Settings, ToggleLeft, ToggleRight, CheckCircle, 
    AlertCircle, Layers, BookOpen, Edit, FileText, Check, HelpCircle,
    Plus, Trash2, X
} from 'lucide-react';
import Swal from 'sweetalert2';
import { GrammarRule, CustomSandhiRule } from '../types';
import { 
    getGrammarRules, toggleGlobalGrammar, toggleCategoryGrammar, toggleRuleGrammar,
    getCustomSandhiRules, addCustomSandhiRule, updateCustomSandhiRule, deleteCustomSandhiRule,
    getSystemWords, addSystemWord, updateSystemWord, deleteSystemWord, getSystemWordsSnapshot
} from '../services/db';

interface AdminGrammarRulesManagerProps {
    onBack: () => void;
}

const CATEGORIES = [
    { code: 'sandhi', name: 'சந்திப்பிழை (Sandhi Rules)', icon: '✍️' },
    { code: 'singular_plural', name: 'ஒருமை / பன்மை', icon: '👥' },
    { code: 'class', name: 'திணை', icon: '🏺' },
    { code: 'gender', name: 'பால்வகை', icon: '👤' },
    { code: 'tense', name: 'காலவகை', icon: '📅' },
    { code: 'case_suffixes', name: 'வேற்றுமை உருபுகள்', icon: '🏷️' },
    { code: 'finite_verb', name: 'வினைமுற்று', icon: '🎬' },
    { code: 'particle', name: 'இடைச்சொற்கள்', icon: '🔗' },
    { code: 'general', name: 'பொதுவான இலக்கணப் பிழைகள்', icon: '⚠️' }
];

export const AdminGrammarRulesManager: React.FC<AdminGrammarRulesManagerProps> = ({ onBack }) => {
    const [loading, setLoading] = useState(true);
    const [globalEnabled, setGlobalEnabled] = useState(true);
    const [categoryStates, setCategoryStates] = useState<{ [key: string]: boolean }>({});
    const [rules, setRules] = useState<GrammarRule[]>([]);
    const [activeCategory, setActiveCategory] = useState('sandhi');

    const [customSandhiRules, setCustomSandhiRules] = useState<CustomSandhiRule[]>([]);
    const [loadingSandhiRules, setLoadingSandhiRules] = useState(false);
    const [precedingInput, setPrecedingInput] = useState('');
    const [succeedingInput, setSucceedingInput] = useState('');
    const [behaviorInput, setBehaviorInput] = useState<'double' | 'no-double'>('no-double');
    const [reasonInput, setReasonInput] = useState('');
    const [editingRuleId, setEditingRuleId] = useState<string | null>(null);

    // Grammar Exclusions (correct_grammar words)
    const [exclusions, setExclusions] = useState<Array<{ _id?: string; word: string; note?: string }>>([]);
    const [loadingExclusions, setLoadingExclusions] = useState(false);
    const [exclusionSearch, setExclusionSearch] = useState('');
    const [exclusionWordInput, setExclusionWordInput] = useState('');
    const [exclusionNoteInput, setExclusionNoteInput] = useState('');
    const [editingExclusionOldWord, setEditingExclusionOldWord] = useState<string | null>(null);

    useEffect(() => {
        loadSettings();
        loadCustomSandhiRulesList();
        loadExclusions();
    }, []);

    const loadExclusions = async (query = exclusionSearch) => {
        setLoadingExclusions(true);
        try {
            const res = await getSystemWords({ type: 'correct_grammar', query: query.trim(), limit: 200 });
            setExclusions(res.words || []);
        } catch (err) {
            console.error("Failed to load grammar exclusions:", err);
        } finally {
            setLoadingExclusions(false);
        }
    };

    const handleSaveExclusion = async (e: React.FormEvent) => {
        e.preventDefault();
        const word = exclusionWordInput.trim();
        if (!word) {
            Swal.fire("Warning", "தவிர்க்க வேண்டிய வார்த்தையை உள்ளிடவும்.", "warning");
            return;
        }
        try {
            if (editingExclusionOldWord) {
                await updateSystemWord(editingExclusionOldWord, word, 'correct_grammar', exclusionNoteInput.trim());
                Swal.fire({ icon: 'success', title: 'வார்த்தை திருத்தப்பட்டது!', toast: true, position: 'top-end', showConfirmButton: false, timer: 2000 });
                setEditingExclusionOldWord(null);
            } else {
                await addSystemWord(word, 'correct_grammar', exclusionNoteInput.trim());
                Swal.fire({ icon: 'success', title: 'வார்த்தை சேர்க்கப்பட்டது!', toast: true, position: 'top-end', showConfirmButton: false, timer: 2000 });
            }
            setExclusionWordInput('');
            setExclusionNoteInput('');
            await getSystemWordsSnapshot(true);
            await loadExclusions();
            window.dispatchEvent(new CustomEvent('custom-words-updated'));
        } catch (err: any) {
            Swal.fire("Error", err?.message || "சேமிக்க முடியவில்லை.", "error");
        }
    };

    const handleDeleteExclusion = async (word: string) => {
        const result = await Swal.fire({
            title: `'${word}' நீக்கவா?`,
            text: "இந்த வார்த்தை மீண்டும் இலக்கணப் பிழை சரிபார்ப்பில் வரும்.",
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#ef4444',
            confirmButtonText: 'ஆம், நீக்குக',
            cancelButtonText: 'ரத்து'
        });
        if (!result.isConfirmed) return;
        try {
            await deleteSystemWord(word);
            await getSystemWordsSnapshot(true);
            await loadExclusions();
            window.dispatchEvent(new CustomEvent('custom-words-updated'));
            Swal.fire({ icon: 'success', title: 'நீக்கப்பட்டது!', toast: true, position: 'top-end', showConfirmButton: false, timer: 2000 });
        } catch (err: any) {
            Swal.fire("Error", err?.message || "நீக்க முடியவில்லை.", "error");
        }
    };

    const loadCustomSandhiRulesList = async () => {
        setLoadingSandhiRules(true);
        try {
            const list = await getCustomSandhiRules();
            setCustomSandhiRules(list || []);
        } catch (err) {
            console.error("Failed to load custom sandhi rules:", err);
        } finally {
            setLoadingSandhiRules(false);
        }
    };

    const handleAddCustomSandhiRule = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!precedingInput.trim() || !succeedingInput.trim()) {
            Swal.fire("Warning", "நிலைமொழி மற்றும் வருமொழி காலியாக இருக்கக்கூடாது.", "warning");
            return;
        }

        try {
            if (editingRuleId) {
                await updateCustomSandhiRule(
                    editingRuleId,
                    precedingInput.trim(),
                    succeedingInput.trim(),
                    behaviorInput,
                    reasonInput.trim()
                );
                Swal.fire({
                    icon: 'success',
                    title: 'Rule updated successfully!',
                    toast: true,
                    position: 'top-end',
                    showConfirmButton: false,
                    timer: 2000
                });
                setEditingRuleId(null);
            } else {
                await addCustomSandhiRule(
                    precedingInput.trim(),
                    succeedingInput.trim(),
                    behaviorInput,
                    reasonInput.trim()
                );
                Swal.fire({
                    icon: 'success',
                    title: 'Rule added successfully!',
                    toast: true,
                    position: 'top-end',
                    showConfirmButton: false,
                    timer: 2000
                });
            }
            setPrecedingInput('');
            setSucceedingInput('');
            setReasonInput('');
            setBehaviorInput('no-double');
            loadCustomSandhiRulesList();
            window.dispatchEvent(new CustomEvent('custom-words-updated'));
        } catch (err: any) {
            console.error("Failed to save custom rule:", err);
            Swal.fire("Error", err.message || "விதியைச் சேமிக்க முடியவில்லை.", "error");
        }
    };

    const handleEditClick = (rule: CustomSandhiRule) => {
        setEditingRuleId(rule._id || null);
        setPrecedingInput(rule.precedingWord);
        setSucceedingInput(rule.succeedingWord);
        setBehaviorInput(rule.behavior);
        setReasonInput(rule.reason || '');
    };

    const handleCancelEdit = () => {
        setEditingRuleId(null);
        setPrecedingInput('');
        setSucceedingInput('');
        setBehaviorInput('no-double');
        setReasonInput('');
    };

    const handleDeleteCustomSandhiRule = async (id: string) => {
        const confirm = await Swal.fire({
            title: 'உறுதியாக நீக்கலாமா?',
            text: "இந்த கஸ்டம் விதிவிலக்கு விதியை நீக்கப் போகிறீர்கள்.",
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#3085d6',
            cancelButtonColor: '#d33',
            confirmButtonText: 'ஆம், நீக்கு!',
            cancelButtonText: 'ரத்து செய்'
        });

        if (!confirm.isConfirmed) return;

        try {
            await deleteCustomSandhiRule(id);
            Swal.fire({
                icon: 'success',
                title: 'Deleted successfully!',
                toast: true,
                position: 'top-end',
                showConfirmButton: false,
                timer: 2000
            });
            loadCustomSandhiRulesList();
            window.dispatchEvent(new CustomEvent('custom-words-updated'));
        } catch (err) {
            console.error("Failed to delete custom rule:", err);
            Swal.fire("Error", "விதியை நீக்க முடியவில்லை.", "error");
        }
    };

    const loadSettings = async () => {
        setLoading(true);
        try {
            // Force refresh from server when opening settings
            const data = await getGrammarRules(true);
            setGlobalEnabled(data.globalEnabled);
            setCategoryStates(data.categoryStates || {});
            setRules(data.rules || []);
        } catch (err) {
            console.error("Failed to load grammar rules settings:", err);
            Swal.fire("Error", "Failed to load grammar rule configurations.", "error");
        } finally {
            setLoading(false);
        }
    };

    const handleGlobalToggle = async () => {
        const nextState = !globalEnabled;
        setGlobalEnabled(nextState); // Optimistic update
        try {
            const res = await toggleGlobalGrammar(nextState);
            setGlobalEnabled(res.globalEnabled);
            window.dispatchEvent(new CustomEvent('grammar-rules-updated'));
            const Toast = Swal.mixin({
                toast: true,
                position: 'top-end',
                showConfirmButton: false,
                timer: 1500,
                timerProgressBar: true
            });
            Toast.fire({
                icon: 'success',
                title: nextState ? 'Grammar Checking Enabled Globally' : 'Grammar Checking Disabled Globally'
            });
        } catch (err) {
            setGlobalEnabled(!nextState); // Rollback
            console.error(err);
            Swal.fire("Error", "Failed to update global grammar checking setting.", "error");
        }
    };

    const handleCategoryToggle = async (categoryCode: string) => {
        const currentCategoryState = categoryStates[categoryCode] !== false;
        const nextState = !currentCategoryState;
        
        // Optimistic update
        setCategoryStates(prev => ({ ...prev, [categoryCode]: nextState }));
        
        try {
            const res = await toggleCategoryGrammar(categoryCode, nextState);
            setCategoryStates(res.categoryStates || {});
            window.dispatchEvent(new CustomEvent('grammar-rules-updated'));
            const Toast = Swal.mixin({
                toast: true,
                position: 'top-end',
                showConfirmButton: false,
                timer: 1500,
                timerProgressBar: true
            });
            Toast.fire({
                icon: 'success',
                title: nextState ? 'Category Enabled' : 'Category Disabled'
            });
        } catch (err) {
            // Rollback
            setCategoryStates(prev => ({ ...prev, [categoryCode]: currentCategoryState }));
            console.error(err);
            Swal.fire("Error", "Failed to update category setting.", "error");
        }
    };

    const handleRuleToggle = async (ruleId: string, currentEnabled: boolean) => {
        const nextState = !currentEnabled;
        
        // Optimistic update
        setRules(prev => prev.map(r => r.id === ruleId ? { ...r, isEnabled: nextState } : r));

        try {
            const res = await toggleRuleGrammar(ruleId, nextState);
            setRules(prev => prev.map(r => r.id === ruleId ? res.rule : r));
            window.dispatchEvent(new CustomEvent('grammar-rules-updated'));
            const Toast = Swal.mixin({
                toast: true,
                position: 'top-end',
                showConfirmButton: false,
                timer: 1000,
                timerProgressBar: true
            });
            Toast.fire({
                icon: 'success',
                title: nextState ? 'Rule Enabled' : 'Rule Disabled'
            });
        } catch (err) {
            // Rollback
            setRules(prev => prev.map(r => r.id === ruleId ? { ...r, isEnabled: currentEnabled } : r));
            console.error(err);
            Swal.fire("Error", "Failed to update grammar rule setting.", "error");
        }
    };

    const filteredRules = rules.filter(r => r.category === activeCategory);
    const activeCategoryConfig = CATEGORIES.find(c => c.code === activeCategory);
    const isCurrentCategoryEnabled = categoryStates[activeCategory] !== false;

    // Helper to calculate total active rules under a category
    const getActiveRulesCount = (catCode: string) => {
        return rules.filter(r => r.category === catCode && r.isEnabled).length;
    };

    const getTotalRulesCount = (catCode: string) => {
        return rules.filter(r => r.category === catCode).length;
    };

    if (loading) {
        return (
            <div className="p-6 bg-slate-50/50 min-h-screen">
                <div className="flex items-center gap-3 mb-6">
                    <button onClick={onBack} className="p-2 bg-white border border-slate-200 rounded-xl text-slate-500 hover:text-slate-900 transition shadow-sm">
                        <ChevronLeft size={16} />
                    </button>
                    <div className="h-6 w-48 bg-slate-200 rounded animate-pulse" />
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                    <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm h-[500px] animate-pulse" />
                    <div className="lg:col-span-3 bg-white border border-slate-100 rounded-2xl p-6 shadow-sm h-[500px] animate-pulse" />
                </div>
            </div>
        );
    }

    return (
        <div className="p-6 bg-slate-50/50 min-h-screen text-slate-800">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
                <div className="flex items-center gap-4">
                    <button 
                        onClick={onBack} 
                        className="p-2.5 bg-white border border-slate-200 hover:border-slate-300 rounded-xl text-slate-500 hover:text-slate-900 transition shadow-sm hover:shadow"
                        title="Back to Dictionary"
                    >
                        <ChevronLeft size={18} />
                    </button>
                    <div>
                        <h1 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                            <Settings className="text-indigo-600 animate-spin-slow" size={22} />
                            Tamil Grammar Rules Management
                        </h1>
                        <p className="text-xs font-semibold text-slate-400 mt-1">
                            Enable or Disable Grammar Validation Rules used in Tamil Spell Checker and Grammar Engine.
                        </p>
                    </div>
                </div>

                {/* Global Toggle Card */}
                <div className={`flex items-center justify-between gap-6 px-6 py-4 rounded-2xl border transition-all shadow-sm ${
                    globalEnabled 
                    ? 'bg-indigo-50/50 border-indigo-100 text-indigo-900' 
                    : 'bg-slate-100/50 border-slate-200 text-slate-400'
                }`}>
                    <div className="flex items-center gap-3">
                        <BookOpen className={globalEnabled ? 'text-indigo-600' : 'text-slate-400'} size={20} />
                        <div>
                            <p className="text-sm font-black">Grammar checking</p>
                            <p className="text-[10px] font-bold text-slate-400 uppercase mt-0.5">
                                {globalEnabled ? 'Engine Active' : 'Spellcheck Only'}
                            </p>
                        </div>
                    </div>
                    <button 
                        onClick={handleGlobalToggle}
                        className="focus:outline-none transition hover:scale-105"
                    >
                        {globalEnabled ? (
                            <ToggleRight size={38} className="text-indigo-600" />
                        ) : (
                            <ToggleLeft size={38} className="text-slate-300" />
                        )}
                    </button>
                </div>
            </div>

            {/* Main grid */}
            <div className={`grid grid-cols-1 lg:grid-cols-4 gap-6 transition-all ${!globalEnabled ? 'opacity-50 pointer-events-none' : ''}`}>
                
                {/* Left side category panel */}
                <div className="bg-white border border-slate-100 rounded-2xl p-3 shadow-sm h-fit">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-3 mb-3 mt-1">Categories</p>
                    <div className="flex flex-col gap-1.5">
                        {CATEGORIES.map(category => {
                            const isCatActive = activeCategory === category.code;
                            const isCatEnabled = categoryStates[category.code] !== false;
                            const activeRules = getActiveRulesCount(category.code);
                            const totalRules = getTotalRulesCount(category.code);

                            return (
                                <button
                                    key={category.code}
                                    onClick={() => setActiveCategory(category.code)}
                                    className={`w-full text-left px-3.5 py-3 rounded-xl font-bold text-xs flex items-center justify-between transition-all ${
                                        isCatActive 
                                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-100' 
                                        : 'hover:bg-slate-50 text-slate-600 hover:text-slate-900'
                                    }`}
                                >
                                    <div className="flex items-center gap-2.5">
                                        <span className="text-lg">{category.icon}</span>
                                        <span className="truncate max-w-[130px]">{category.name}</span>
                                    </div>
                                    <span className={`px-2 py-0.5 rounded-full font-black text-[9px] ${
                                        isCatActive 
                                        ? 'bg-white/20 text-white' 
                                        : isCatEnabled 
                                            ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' 
                                            : 'bg-slate-100 text-slate-400'
                                    }`}>
                                        {isCatEnabled ? `${activeRules}/${totalRules}` : 'OFF'}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Right side rules display panel */}
                <div className="lg:col-span-3 bg-white border border-slate-100 rounded-2xl p-6 shadow-sm">
                    {activeCategoryConfig && (
                        <div>
                            {/* Category header & Toggle */}
                            <div className="flex items-center justify-between border-b border-slate-50 pb-5 mb-6">
                                <div className="flex items-center gap-3">
                                    <span className="text-2xl">{activeCategoryConfig.icon}</span>
                                    <div>
                                        <h2 className="text-base font-black text-slate-900">{activeCategoryConfig.name}</h2>
                                        <p className="text-xs font-semibold text-slate-400 mt-0.5">
                                            Manage specific validation rules within this category
                                        </p>
                                    </div>
                                </div>

                                <div className={`flex items-center gap-3 px-4 py-2 border rounded-xl shadow-xs transition ${
                                    isCurrentCategoryEnabled 
                                    ? 'bg-emerald-50/30 border-emerald-100 text-emerald-800' 
                                    : 'bg-slate-50 border-slate-200 text-slate-400'
                                }`}>
                                    <span className="text-xs font-bold">Category Status</span>
                                    <button 
                                        onClick={() => handleCategoryToggle(activeCategory)}
                                        className="focus:outline-none transition hover:scale-105"
                                    >
                                        {isCurrentCategoryEnabled ? (
                                            <ToggleRight size={30} className="text-emerald-600" />
                                        ) : (
                                            <ToggleLeft size={30} className="text-slate-300" />
                                        )}
                                    </button>
                                </div>
                            </div>

                            {/* Rules list */}
                            <div className={`flex flex-col gap-4 transition-all ${!isCurrentCategoryEnabled ? 'opacity-40 pointer-events-none' : ''}`}>
                                {filteredRules.length === 0 ? (
                                    <div className="py-12 text-center text-slate-400 font-semibold text-sm">
                                        No specific rules configured under this category.
                                    </div>
                                ) : (
                                    filteredRules.map(rule => {
                                        const isMigumRule = rule.ruleCode.includes('migum') || rule.ruleCode === 'vallinam_miguthal' || rule.ruleCode === 'case_2' || rule.ruleCode === 'case_4' || rule.ruleCode === 'vinaiyecham' || rule.ruleCode === 'mey_sandhi';
                                        const isMigaaRule = rule.ruleCode.includes('migaathu') || rule.ruleCode === 'vallinam_migaamai' || ['case_1', 'case_3', 'case_5', 'case_6', 'case_7', 'case_8', 'therinilai_vinaimutru'].includes(rule.ruleCode);
                                        const descParts = (rule.description || '').split('எ.கா:');
                                        const mainDesc = descParts[0]?.trim();
                                        const exampleText = descParts.length > 1 ? descParts.slice(1).join('எ.கா:').trim() : '';

                                        return (
                                            <div 
                                                key={rule.id}
                                                className={`p-5 rounded-2xl border transition-all flex items-start justify-between gap-6 ${
                                                    rule.isEnabled 
                                                    ? 'bg-white border-slate-100 shadow-sm hover:border-indigo-100' 
                                                    : 'bg-slate-50/50 border-slate-100 text-slate-400'
                                                }`}
                                            >
                                                <div className="flex-1">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <h4 className={`text-sm font-black flex items-center gap-2 ${rule.isEnabled ? 'text-slate-800' : 'text-slate-400'}`}>
                                                            <span className={`w-2 h-2 rounded-full ${rule.isEnabled ? 'bg-indigo-500' : 'bg-slate-300'}`} />
                                                            {rule.ruleName}
                                                        </h4>
                                                        {isMigumRule && (
                                                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                வல்லினம் மிகும்
                                                            </span>
                                                        )}
                                                        {isMigaaRule && (
                                                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                                                வல்லினம் மிகா
                                                            </span>
                                                        )}
                                                        {!isMigumRule && !isMigaaRule && (
                                                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                                புணர்ச்சி & தொடர் விதி
                                                            </span>
                                                        )}
                                                        <span className="text-[10px] font-mono text-slate-400 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-100">
                                                            {rule.ruleCode}
                                                        </span>
                                                    </div>
                                                    <p className={`text-xs font-semibold mt-2 leading-relaxed ${rule.isEnabled ? 'text-slate-600' : 'text-slate-400'}`}>
                                                        {mainDesc || 'Description not configured for this rule.'}
                                                    </p>
                                                    {exampleText && (
                                                        <div className={`mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                                                            rule.isEnabled
                                                                ? 'bg-slate-50 text-slate-700 border-slate-200'
                                                                : 'bg-slate-50/50 text-slate-400 border-slate-100'
                                                        }`}>
                                                            <span className="text-indigo-600 font-black">எ.கா:</span>
                                                            <span>{exampleText}</span>
                                                        </div>
                                                    )}
                                                </div>
                                                <button
                                                    onClick={() => handleRuleToggle(rule.id, rule.isEnabled)}
                                                    className="focus:outline-none transition hover:scale-105 mt-1"
                                                >
                                                    {rule.isEnabled ? (
                                                        <ToggleRight size={32} className="text-indigo-600" />
                                                    ) : (
                                                        <ToggleLeft size={32} className="text-slate-300" />
                                                    )}
                                                </button>
                                            </div>
                                        );
                                    })
                                )}
                            </div>

                            {/* Custom Sandhi Rules Manager Section */}
                            {activeCategory === 'sandhi' && (
                                <div className="mt-10 border-t border-slate-100 pt-8">
                                    <div className="flex items-center gap-2 mb-4">
                                        <BookOpen size={20} className="text-indigo-600" />
                                        <h3 className="text-sm font-black text-slate-800">கற்கும்படியான / கஸ்டம் சந்தி விதிவிலக்குகள் (Custom Sandhi Overrides)</h3>
                                    </div>
                                    <p className="text-xs font-semibold text-slate-400 mb-6 leading-relaxed">
                                        ஏற்கனவே உள்ள இலக்கண விதிகளைத் தாண்டி, குறிப்பிட்ட நிலைமொழி மற்றும் வருமொழி இணைகளுக்கு சந்திப்பை மாற்றி அமைக்க இங்கு புதிய விதிகளைச் சேர்க்கலாம்.
                                    </p>

                                    {/* New rule form */}
                                    <form onSubmit={handleAddCustomSandhiRule} className="bg-slate-50 border border-slate-150 rounded-2xl p-5 mb-6 flex flex-col md:flex-row gap-4 items-end">
                                        <div className="flex-1 min-w-[150px]">
                                            <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">நிலைமொழி (Preceding Word)</label>
                                            <input 
                                                type="text" 
                                                value={precedingInput} 
                                                onChange={(e) => setPrecedingInput(e.target.value)} 
                                                placeholder="எ.கா: உணவு" 
                                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:border-indigo-500" 
                                                required
                                            />
                                        </div>
                                        <div className="flex-1 min-w-[150px]">
                                            <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">வருமொழி (Succeeding Word)</label>
                                            <input 
                                                type="text" 
                                                value={succeedingInput} 
                                                onChange={(e) => setSucceedingInput(e.target.value)} 
                                                placeholder="எ.கா: தேடும்" 
                                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:border-indigo-500" 
                                                required
                                            />
                                        </div>
                                        <div className="w-full md:w-[150px]">
                                            <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">விதிவகை (Behavior)</label>
                                            <select 
                                                value={behaviorInput} 
                                                onChange={(e) => setBehaviorInput(e.target.value as any)} 
                                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:border-indigo-500"
                                            >
                                                <option value="no-double">வலிமிகாது (No Sandhi)</option>
                                                <option value="double">வல்லினம் மிகும் (Double)</option>
                                            </select>
                                        </div>
                                        <div className="flex-1 min-w-[150px]">
                                            <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">காரணம் / விளக்கம் (Reason)</label>
                                            <input 
                                                type="text" 
                                                value={reasonInput} 
                                                onChange={(e) => setReasonInput(e.target.value)} 
                                                placeholder="விளக்கம் (விருப்பம்)" 
                                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:border-indigo-500" 
                                            />
                                        </div>
                                        {editingRuleId ? (
                                            <div className="flex gap-2">
                                                <button 
                                                    type="submit" 
                                                    className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl px-4 py-2 text-xs font-black transition shadow-sm shrink-0 flex items-center gap-1.5 h-[34px]"
                                                >
                                                    <Check size={14} />
                                                    Update
                                                </button>
                                                <button 
                                                    type="button" 
                                                    onClick={handleCancelEdit}
                                                    className="bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl px-4 py-2 text-xs font-black transition shadow-sm shrink-0 flex items-center gap-1.5 h-[34px]"
                                                >
                                                    <X size={14} />
                                                    Cancel
                                                </button>
                                            </div>
                                        ) : (
                                            <button 
                                                type="submit" 
                                                className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-4 py-2 text-xs font-black transition shadow-sm shrink-0 flex items-center gap-1.5 h-[34px]"
                                            >
                                                <Plus size={14} />
                                                Add
                                            </button>
                                        )}
                                    </form>

                                    {/* Existing Rules Table */}
                                    {loadingSandhiRules ? (
                                        <div className="text-center py-6 text-slate-400 text-xs font-bold">விதிகள் ஏற்றப்படுகின்றன...</div>
                                    ) : customSandhiRules.length === 0 ? (
                                        <div className="text-center py-8 text-slate-400 text-xs font-bold border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                                            கஸ்டம் விதிவிலக்குகள் எதுவும் சேர்க்கப்படவில்லை.
                                        </div>
                                    ) : (
                                        <div className="border border-slate-100 rounded-2xl overflow-hidden bg-white shadow-sm">
                                            <table className="w-full text-left border-collapse text-xs">
                                                <thead>
                                                    <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-black">
                                                        <th className="p-3">நிலைமொழி</th>
                                                        <th className="p-3">வருமொழி</th>
                                                        <th className="p-3">விளைவு</th>
                                                        <th className="p-3">விளக்கம்</th>
                                                        <th className="p-3 text-center">செயல்</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {customSandhiRules.map((rule) => (
                                                        <tr key={rule._id} className="border-b border-slate-50 hover:bg-slate-50/50 transition">
                                                            <td className="p-3 font-bold text-slate-800">{rule.precedingWord}</td>
                                                            <td className="p-3 font-bold text-slate-800">{rule.succeedingWord}</td>
                                                            <td className="p-3">
                                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                                    rule.behavior === 'no-double' 
                                                                    ? 'bg-amber-50 text-amber-600 border border-amber-100' 
                                                                    : 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                                                                }`}>
                                                                    {rule.behavior === 'no-double' ? 'வலிமிகாது' : 'வலிமிகும்'}
                                                                </span>
                                                            </td>
                                                            <td className="p-3 font-semibold text-slate-500">{rule.reason || '-'}</td>
                                                            <td className="p-3 text-center flex items-center justify-center gap-1.5">
                                                                <button 
                                                                    onClick={() => handleEditClick(rule)}
                                                                    className="p-1.5 text-slate-400 hover:text-indigo-650 rounded-lg hover:bg-indigo-50 transition"
                                                                    title="திருத்து"
                                                                >
                                                                    <Edit size={14} />
                                                                </button>
                                                                <button 
                                                                    onClick={() => handleDeleteCustomSandhiRule(rule._id)}
                                                                    className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition"
                                                                    title="நீக்கு"
                                                                >
                                                                    <Trash2 size={14} />
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Grammar Exclusions (Ignored Words) Manager Section */}
                            <div className="mt-10 border-t border-slate-100 pt-8">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                                    <div className="flex items-center gap-2">
                                        <CheckCircle size={20} className="text-emerald-600" />
                                        <h3 className="text-sm font-black text-slate-800">
                                            இலக்கணப் பிழைகளிலிருந்து தவிர்க்கப்பட்ட வார்த்தைகள் (Grammar Exclusions)
                                        </h3>
                                    </div>
                                    <input
                                        type="text"
                                        value={exclusionSearch}
                                        onChange={(e) => {
                                            setExclusionSearch(e.target.value);
                                            loadExclusions(e.target.value);
                                        }}
                                        placeholder="வார்த்தை தேடு..."
                                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-emerald-500 w-full sm:w-56"
                                    />
                                </div>
                                <p className="text-xs font-semibold text-slate-400 mb-6 leading-relaxed">
                                    இலக்கணப் பிழைகளாகக் காட்டப்படக் கூடாத வார்த்தைகளை இங்கு சேர்க்கலாம், திருத்தலாம் அல்லது நீக்கலாம்.
                                </p>

                                <form onSubmit={handleSaveExclusion} className="bg-slate-50 border border-slate-150 rounded-2xl p-5 mb-6 flex flex-col md:flex-row gap-4 items-end">
                                    <div className="flex-1 min-w-[180px]">
                                        <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">தவிர்க்க வேண்டிய வார்த்தை (Word)</label>
                                        <input
                                            type="text"
                                            value={exclusionWordInput}
                                            onChange={(e) => setExclusionWordInput(e.target.value)}
                                            placeholder="எ.கா: அகிலாண்டம்"
                                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:border-emerald-500"
                                            required
                                        />
                                    </div>
                                    <div className="flex-1 min-w-[180px]">
                                        <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">குறிப்பு (Note)</label>
                                        <input
                                            type="text"
                                            value={exclusionNoteInput}
                                            onChange={(e) => setExclusionNoteInput(e.target.value)}
                                            placeholder="காரணம் / குறிப்பு (விருப்பம்)"
                                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:border-emerald-500"
                                        />
                                    </div>
                                    {editingExclusionOldWord ? (
                                        <div className="flex gap-2">
                                            <button
                                                type="submit"
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl px-4 py-2 text-xs font-black transition shadow-sm shrink-0 flex items-center gap-1.5 h-[34px]"
                                            >
                                                <Check size={14} />
                                                Update
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingExclusionOldWord(null);
                                                    setExclusionWordInput('');
                                                    setExclusionNoteInput('');
                                                }}
                                                className="bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl px-4 py-2 text-xs font-black transition shadow-sm shrink-0 flex items-center gap-1.5 h-[34px]"
                                            >
                                                <X size={14} />
                                                Cancel
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            type="submit"
                                            className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl px-4 py-2 text-xs font-black transition shadow-sm shrink-0 flex items-center gap-1.5 h-[34px]"
                                        >
                                            <Plus size={14} />
                                            Add
                                        </button>
                                    )}
                                </form>

                                {loadingExclusions ? (
                                    <div className="text-center py-6 text-slate-400 text-xs font-bold">வார்த்தைகள் ஏற்றப்படுகின்றன...</div>
                                ) : exclusions.length === 0 ? (
                                    <div className="text-center py-8 text-slate-400 text-xs font-bold border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                                        தவிர்க்கப்பட்ட வார்த்தைகள் எதுவும் இல்லை.
                                    </div>
                                ) : (
                                    <div className="border border-slate-100 rounded-2xl overflow-hidden bg-white shadow-sm">
                                        <table className="w-full text-left border-collapse text-xs">
                                            <thead>
                                                <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-black">
                                                    <th className="p-3">வார்த்தை</th>
                                                    <th className="p-3">குறிப்பு</th>
                                                    <th className="p-3 text-center">செயல்</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {exclusions.map((item) => (
                                                    <tr key={item._id || item.word} className="border-b border-slate-50 hover:bg-slate-50/50 transition">
                                                        <td className="p-3 font-bold text-slate-800">{item.word}</td>
                                                        <td className="p-3 font-semibold text-slate-500">{item.note || '-'}</td>
                                                        <td className="p-3 text-center flex items-center justify-center gap-1.5">
                                                            <button
                                                                onClick={() => {
                                                                    setEditingExclusionOldWord(item.word);
                                                                    setExclusionWordInput(item.word);
                                                                    setExclusionNoteInput(item.note || '');
                                                                }}
                                                                className="p-1.5 text-slate-400 hover:text-emerald-600 rounded-lg hover:bg-emerald-50 transition"
                                                                title="திருத்து"
                                                            >
                                                                <Edit size={14} />
                                                            </button>
                                                            <button
                                                                onClick={() => handleDeleteExclusion(item.word)}
                                                                className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition"
                                                                title="நீக்கு"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
            
            {/* Global Disabled Overlay Warning */}
            {!globalEnabled && (
                <div className="mt-8 bg-slate-100 border border-slate-200 rounded-2xl p-6 text-center text-slate-500 flex flex-col items-center justify-center gap-3">
                    <AlertCircle size={28} className="text-slate-400" />
                    <h3 className="text-sm font-black">Grammar Engine is Off</h3>
                    <p className="text-xs font-semibold max-w-md text-slate-400 leading-relaxed">
                        The entire grammar correction and suggestion engine is currently disabled. 
                        Only basic spell checking against dictionary terms is active. 
                        Turn it back ON in the header to manage individual categories and rules.
                    </p>
                </div>
            )}
        </div>
    );
};
