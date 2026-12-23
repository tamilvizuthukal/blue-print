import {
  Role, ClassLevel, SubjectType, Unit, Curriculum,
  ExamTerm, KnowledgeLevel, ItemFormat, CognitiveProcess,
  User, ExamConfiguration, SystemSettings, BlueprintItem,
  QuestionType,
  Blueprint,
  QuestionPaperType,
  Discourse,
  SharedBlueprint,
  DictionaryWord,
  DictionaryResponse,
  GrammarRule,
  GrammarSettingsResponse,
  DatasetAnalysisResult,
  BulkAddResponse,
  SystemWord,
  SystemWordsResponse,
  SystemWordsSnapshot,
  CustomSandhiRule,
  UnitWeightage,
  ManagedExam
} from '../types';

import { sortBlueprintItems } from '../utils/reportCalculations';
import {
  allocateWithRoundedFallback,
  computeRoundedUnitTargets,
  selectInternalChoiceCandidates,
} from '../utils/exactWeightageAllocator';
import { partitionMarks } from '../utils/subUnitBalancer';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0']);

const isLocalHostname = (hostname: string) => LOCAL_HOSTNAMES.has(String(hostname || '').toLowerCase());

const isLoopbackUrl = (value: string) => {
  try {
    return isLocalHostname(new URL(value).hostname);
  } catch {
    return false;
  }
};

const resolveApiUrl = () => {
  const envUrl = (import.meta as any)?.env?.VITE_API_URL;
  if (envUrl && typeof envUrl === 'string') {
    return envUrl.trim().replace(/\/$/, '');
  }
  return '/api';
};

const API_URL = resolveApiUrl();

// --- API Implementation ---

export interface DB {
  curriculums: Curriculum[];
  users: User[];
  examConfigs: ExamConfiguration[];
  settings: SystemSettings;
  blueprints: Blueprint[];
  questionPaperTypes: QuestionPaperType[];
  discourses: Discourse[];
  sharedBlueprints: SharedBlueprint[];
  appSettings?: { academicYear: string };
  managedExams?: ManagedExam[];
}

let cachedDB: DB | null = null;

const getAuthHeaders = () => {
  const token = localStorage.getItem('blueprint_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };
};

const handleResponse = async (response: Response) => {
  const contentType = response.headers.get('content-type') || '';
  const rawBody = await response.text();
  const isJson = contentType.toLowerCase().includes('application/json');

  if (response.status === 401) {
    // Only clear storage if it hasn't been cleared yet to avoid redundant updates
    if (localStorage.getItem('blueprint_token')) {
      localStorage.removeItem('blueprint_token');
      localStorage.removeItem('currentUser');
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth-unauthorized'));
    }

    if (isJson) {
      const error = JSON.parse(rawBody || '{}');
      throw new Error(`Unauthorized: ${error.message || error.error || 'Session invalid'}`);
    }
    throw new Error('Unauthorized: Session expired or invalid');
  }

  if (!response.ok) {
    if (isJson) {
      const error = JSON.parse(rawBody || '{}');
      const errorMessage = typeof error.error === 'object' 
        ? (error.error.message || JSON.stringify(error.error)) 
        : (error.error || error.message || `HTTP error! status: ${response.status}`);
      throw new Error(errorMessage);
    }

    throw new Error(
      `Non-JSON error response from ${response.url} (${response.status} ${response.statusText}). ` +
      `Content-Type: ${contentType || 'unknown'}. Body starts with: ${rawBody.slice(0, 120)}`
    );
  }

  if (!isJson) {
    throw new Error(
      `Expected JSON from ${response.url} but received ${contentType || 'unknown'}. ` +
      `Body starts with: ${rawBody.slice(0, 120)}`
    );
  }

  return rawBody ? JSON.parse(rawBody) : null;
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const initDB = async (retries = 5, delay = 2000): Promise<DB> => {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${API_URL}/init`);
      if (res.status === 503 && i < retries - 1) {
        console.warn(`Database initializing (Attempt ${i + 1}/${retries}). Retrying in ${delay}ms...`);
        await wait(delay);
        continue;
      }
      const data = await handleResponse(res);
      cachedDB = data;
      return data;
    } catch (err) {
      if (i === retries - 1) {
        console.error('Database initialization error after retries:', err);
        throw err;
      }
      console.warn(`Fetch error (Attempt ${i + 1}/${retries}). Retrying in ${delay}ms...`);
      await wait(delay);
    }
  }
  throw new Error('Failed to initialize database after multiple retries.');
};

export const validateSession = async (): Promise<User> => {
  const res = await fetch(`${API_URL}/profile`, { headers: getAuthHeaders() });
  return await handleResponse(res);
};

export const getDB = () => cachedDB;

export const getCurrentAcademicYear = () => {
  return cachedDB?.appSettings?.academicYear || '2026-27';
};

export const exportPDF = async (id: string, baseUrl: string, tab: string, mode: string, settings?: any, title?: string): Promise<Blob> => {
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${API_URL}/export/pdf`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id, baseUrl, tab, mode, settings, title })
      });

      if (!res.ok) {
        const errorText = await res.text();
        if (attempt < maxAttempts && [502, 503, 504].includes(res.status)) {
          await new Promise(r => setTimeout(r, attempt * 1200));
          continue;
        }
        throw new Error(`Failed to export PDF: ${res.status} ${errorText}`);
      }

      return await res.blob();
    } catch (err) {
      lastError = err;
      const isNetworkReset = err instanceof TypeError;
      if (attempt < maxAttempts && isNetworkReset) {
        await new Promise(r => setTimeout(r, attempt * 1200));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to export PDF');
};

export const login = async (username: string, password: string): Promise<{ success: boolean, user?: User, error?: string }> => {
  try {
    const res = await fetch(`${API_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    if (!res.ok) {
      const contentType = res.headers.get('content-type') || '';
      const rawBody = await res.text();
      if (contentType.toLowerCase().includes('application/json')) {
        const data = JSON.parse(rawBody || '{}');
        return { success: false, error: data.error || 'Invalid credentials' };
      }
      return {
        success: false,
        error: `Login API returned ${res.status}. Body starts with: ${rawBody.slice(0, 120)}`
      };
    }
    const { token, user } = await handleResponse(res);
    localStorage.setItem('blueprint_token', token);
    localStorage.setItem('currentUser', JSON.stringify(user));
    return { success: true, user };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Server connection failed' };
  }
};

export const logout = () => {
  localStorage.removeItem('blueprint_token');
  localStorage.removeItem('currentUser');
  localStorage.removeItem('admin_active_tab');
  localStorage.removeItem('user_dashboard_view');
  localStorage.removeItem('user_current_blueprint');
  cachedDB = null;
};

export const getHealth = async (): Promise<{ status: string, database: string }> => {
  try {
    const res = await fetch(`${API_URL}/health`);
    return await res.json();
  } catch (err) {
    return { status: 'error', database: 'disconnected' };
  }
};

export const getUsers = async (): Promise<User[]> => {
  const res = await fetch(`${API_URL}/users`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const getShareableUsers = async (blueprintId?: string): Promise<User[]> => {
  const query = blueprintId ? `?blueprintId=${encodeURIComponent(blueprintId)}` : '';
  const res = await fetch(`${API_URL}/share-users${query}`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const saveUsers = async (users: User[]): Promise<void> => {
  await fetch(`${API_URL}/users`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ users })
  }).then(handleResponse);
};

export const deleteUser = async (id: string): Promise<void> => {
  await fetch(`${API_URL}/users?id=${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  }).then(handleResponse);
};

export const heartbeat = async (): Promise<void> => {
  const token = localStorage.getItem('blueprint_token');
  if (!token) return;
  try {
    await fetch(`${API_URL}/heartbeat`, {
      method: 'POST',
      headers: getAuthHeaders()
    });
  } catch (err) {
    console.error('Heartbeat failed', err);
  }
};

export const getLiveUsers = async (): Promise<User[]> => {
  const res = await fetch(`${API_URL}/live-users`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const updateUserProfile = async (profileData: Partial<User>): Promise<User> => {
  const res = await fetch(`${API_URL}/profile`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(profileData)
  });
  return await handleResponse(res);
};

export const getCurriculum = async (cls: ClassLevel, sub: SubjectType): Promise<Curriculum | null> => {
  const res = await fetch(`${API_URL}/curriculums`, { headers: getAuthHeaders() });
  const list: Curriculum[] = await handleResponse(res) || [];
  return list.find(c => c.classLevel === cls && c.subject === sub) || null;
};

export const getFilteredCurriculum = async (cls?: ClassLevel, sub?: SubjectType): Promise<Curriculum[]> => {
  const res = await fetch(`${API_URL}/curriculums`, { headers: getAuthHeaders() });
  const list: Curriculum[] = await handleResponse(res) || [];
  return list.filter(c => (!cls || c.classLevel === cls) && (!sub || c.subject === sub));
};

export const saveCurriculum = async (curriculum: Curriculum): Promise<void> => {
  await fetch(`${API_URL}/curriculums`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(curriculum)
  }).then(handleResponse);
};

export const getExamConfigs = async (): Promise<ExamConfiguration[]> => {
  const res = await fetch(`${API_URL}/exam-configs`, { headers: getAuthHeaders() });
  const configs = await handleResponse(res) || [];
  if (cachedDB) cachedDB = { ...cachedDB, examConfigs: configs };
  return configs;
};

export const saveExamConfigs = async (configs: ExamConfiguration[]): Promise<void> => {
  await fetch(`${API_URL}/exam-configs`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ configs })
  }).then(handleResponse);
  if (cachedDB) cachedDB = { ...cachedDB, examConfigs: configs };
};

export const getSettings = async (): Promise<SystemSettings> => {
  const res = await fetch(`${API_URL}/settings`, { headers: getAuthHeaders() });
  return await handleResponse(res);
};

export const saveSettings = async (settings: SystemSettings): Promise<void> => {
  await fetch(`${API_URL}/settings`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(settings)
  }).then(handleResponse);
};

export interface AppSettings {
  geminiApiKey?: string;
  geminiApiKeyConfigured?: boolean;
  clearGeminiApiKey?: boolean;
  ollamaEndpoint: string;
  ollamaModel: string;
  academicYear: string;
  enablePublicSpellCheck?: boolean;
}

export const getPublicSettings = async (): Promise<{ enablePublicSpellCheck: boolean }> => {
  try {
    const res = await fetch(`${API_URL}/public-settings`, { cache: 'no-store' });
    if (res.ok) {
      return await res.json();
    }
  } catch (e) {}
  return { enablePublicSpellCheck: true };
};

export const getAppSettings = async (): Promise<AppSettings> => {
  const res = await fetch(`${API_URL}/admin/app-settings`, { headers: getAuthHeaders(), cache: 'no-store' });
  return await handleResponse(res);
};

export const saveAppSettings = async (settings: AppSettings): Promise<void> => {
  await fetch(`${API_URL}/admin/app-settings`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(settings)
  }).then(handleResponse);
};

export const getManagedExams = async (): Promise<ManagedExam[]> => {
  const res = await fetch(`${API_URL}/managed-exams`, { headers: getAuthHeaders() });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return cachedDB?.managedExams || [];
  }
  const list = (await handleResponse(res)) || [];
  if (cachedDB) cachedDB = { ...cachedDB, managedExams: list };
  return list;
};

export const saveManagedExam = async (exam: Partial<ManagedExam> & { name: string; academicYear: string; examTerm: string }): Promise<ManagedExam> => {
  const res = await fetch(`${API_URL}/managed-exams`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(exam)
  });
  const saved: ManagedExam = await handleResponse(res);
  if (cachedDB) {
    const existing = cachedDB.managedExams || [];
    const idx = existing.findIndex(e => e.id === saved.id);
    const next = idx >= 0 ? existing.map(e => (e.id === saved.id ? saved : e)) : [saved, ...existing];
    cachedDB = { ...cachedDB, managedExams: next };
  }
  return saved;
};

export const syncManagedExams = async (): Promise<ManagedExam[]> => {
  const res = await fetch(`${API_URL}/managed-exams/sync`, {
    method: 'POST',
    headers: getAuthHeaders()
  });
  const list: ManagedExam[] = (await handleResponse(res)) || [];
  if (cachedDB) cachedDB = { ...cachedDB, managedExams: list };
  return list;
};

export const restoreTermExams = async (): Promise<ManagedExam[]> => {
  const res = await fetch(`${API_URL}/managed-exams/restore-terms`, {
    method: 'POST',
    headers: getAuthHeaders()
  });
  const list: ManagedExam[] = (await handleResponse(res)) || [];
  if (cachedDB) cachedDB = { ...cachedDB, managedExams: list };
  return list;
};

export const toggleManagedExamActive = async (id: string, isActive?: boolean): Promise<ManagedExam> => {
  const res = await fetch(`${API_URL}/managed-exams/${encodeURIComponent(id)}/toggle`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify(typeof isActive === 'boolean' ? { isActive } : {})
  });
  const updated: ManagedExam = await handleResponse(res);
  if (cachedDB) {
    cachedDB = {
      ...cachedDB,
      managedExams: (cachedDB.managedExams || []).map(e => (e.id === updated.id ? updated : e))
    };
  }
  return updated;
};

export const setAcademicYearExamsActive = async (academicYear: string, isActive: boolean): Promise<ManagedExam[]> => {
  const res = await fetch(`${API_URL}/managed-exams/year-visibility`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ academicYear, isActive })
  });
  const list: ManagedExam[] = (await handleResponse(res)) || [];
  if (cachedDB) cachedDB = { ...cachedDB, managedExams: list };
  return list;
};

export const deleteManagedExam = async (id: string): Promise<void> => {
  const res = await fetch(`${API_URL}/managed-exams/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  });
  await handleResponse(res);
  if (cachedDB) {
    cachedDB = {
      ...cachedDB,
      managedExams: (cachedDB.managedExams || []).filter(e => e.id !== id)
    };
  }
};

const normalizeExamYear = (value?: string) => {
  const clean = String(value || '').trim().toLowerCase();
  const m = clean.match(/^(\d{4})\s*[-–/]\s*(\d{2,4})$/);
  if (!m) return clean;
  const end = m[2].length === 4 ? m[2].slice(2) : m[2];
  return `${m[1]}-${end}`;
};

export const isBlueprintExamActive = (
  bp: Pick<Blueprint, 'examTerm' | 'academicYear' | 'isHidden'>,
  managedExams?: ManagedExam[],
  options?: { includeHidden?: boolean }
): boolean => {
  if (!options?.includeHidden && bp.isHidden) return false;
  const list = managedExams ?? cachedDB?.managedExams ?? [];
  if (list.length === 0) return true;
  const norm = (v?: string) => String(v || '').trim().toLowerCase();
  const bpTerm = norm(bp.examTerm);
  const bpYear = normalizeExamYear(bp.academicYear);

  if (bpYear) {
    const exact = list.find(e => normalizeExamYear(e.academicYear) === bpYear && norm(e.examTerm) === bpTerm);
    if (exact) return exact.isActive;
    return false;
  }

  const byTerm = list.filter(e => norm(e.examTerm) === bpTerm);
  if (byTerm.length > 0) return byTerm.some(e => e.isActive);
  return false;
};

export const exportDatabase = async (type: 'blueprints' | 'users' | 'all'): Promise<any> => {
  const res = await fetch(`${API_URL}/admin/export-db?type=${type}`, {
    headers: getAuthHeaders()
  });
  return await handleResponse(res);
};

export const importDatabase = async (type: 'blueprints' | 'users' | 'all', data: any): Promise<{ success: boolean, summary: Record<string, number> }> => {
  const res = await fetch(`${API_URL}/admin/import-db`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ type, data })
  });
  return await handleResponse(res);
};

export interface SpellCheckIssue {
  source: string;
  suggestion: string;
  type: 'spelling' | 'grammar' | 'uncertain';
  confidence: 'high' | 'medium' | 'low';
  explanation: string;
}

export const runSpellCheck = async (text: string): Promise<{ issues: SpellCheckIssue[] }> => {
  const res = await fetch(`${API_URL}/ai/spell-check`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ text })
  });
  const rawData = await handleResponse(res);
  if (rawData && rawData.issues) {
    return rawData; // Direct issues from local Ollama
  }
  try {
    const jsonStr = rawData.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return JSON.parse(jsonStr);
  } catch (e) {
    console.error('Failed to parse spell check response', e, rawData);
    return { issues: [] };
  }
};

export interface ConceptualSuggestion {
  original: string;
  suggestion: string;
  type: 'கருத்துப்பிழை' | 'வாக்கிய மேம்பாடு';
  explanation: string;
}

export interface QuestionReviewInput {
  questionText?: string;
  answerText?: string;
  options?: string[];
  questionTextB?: string;
  answerTextB?: string;
  optionsB?: string[];
  marks?: number;
  marksB?: number;
  time?: number;
  timeB?: number;
  questionType?: string;
  questionTypeB?: string;
  discourseNotes?: string[];
  discourseNotesB?: string[];
}

export interface QuestionReviewSuggestion {
  field: 'questionText' | 'answerText' | 'option' | 'questionTextB' | 'answerTextB' | 'optionB';
  index?: number;
  original: string;
  suggestion: string;
  type: 'spelling' | 'sentence' | 'concept';
  explanation: string;
}

export const callGemini = async (prompt: string): Promise<{ text: string; model: string }> => {
  const res = await fetch(`${API_URL}/gemini`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ prompt })
  });
  return await handleResponse(res);
};

export const reviewQuestionWithGemini = async (input: QuestionReviewInput): Promise<{ suggestions: QuestionReviewSuggestion[] }> => {
  const res = await fetch(`${API_URL}/ai/question-review`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(input)
  });
  return await handleResponse(res);
};

export type AutoFillErrorCode =
  | 'NO_API_KEY'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'AI_ERROR';

export interface AutoFillQuestionRequest {
  questionText: string;
  classLevel?: string;
  subject?: string;
  marks?: number;
  itemFormat?: string;
  questionLayout?: string;
  answerMode?: 'paragraph' | 'list' | 'split_list' | 'table';
  discourseId?: string;
  discourseName?: string;
  unitNumber?: number;
  unitName?: string;
  subUnitName?: string;
  mode?: 'full' | 'answer-only';
}

export interface AutoFillQuestionResponse {
  errorCode?: AutoFillErrorCode;
  error?: string;
  message?: string;
  itemFormat?: string;
  questionLayout?: string;
  options?: string[];
  correctIndex?: number;
  answerText?: string;
  answerTitle?: string;
  answerMode?: 'paragraph' | 'list' | 'split_list' | 'table';
  answerParagraph?: string;
  answerPoints?: string[];
  splitItems?: Array<{ label?: string; text: string }>;
  tableRows?: string[][];
  bioRows?: Array<{ label: string; value: string }>;
  wordSunCenter?: string;
  wordSunNodes?: string[];
  suggestedMarks?: number;
}

export const autoFillQuestionWithAI = async (
  input: AutoFillQuestionRequest
): Promise<AutoFillQuestionResponse> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);
  try {
    const res = await fetch(`${API_URL}/ai/qp-auto-fill`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(input),
      signal: controller.signal
    });

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.toLowerCase().includes('application/json');
    const data = isJson ? await res.json().catch(() => ({})) : {};

    if (res.status === 401 && !data?.errorCode) {
      if (localStorage.getItem('blueprint_token')) {
        localStorage.removeItem('blueprint_token');
        localStorage.removeItem('currentUser');
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('auth-unauthorized'));
      }
      return {
        errorCode: 'AI_ERROR',
        error: data?.message || data?.error || 'Unauthorized',
        message: data?.message || data?.error || 'Unauthorized'
      };
    }

    if (!res.ok) {
      return {
        errorCode: (data?.errorCode as AutoFillErrorCode) || 'AI_ERROR',
        error: data?.error || data?.message || `HTTP ${res.status}`,
        message: data?.message || data?.error || `HTTP ${res.status}`
      };
    }

    return data as AutoFillQuestionResponse;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        errorCode: 'TIMEOUT',
        error: 'Gemini AI பதில் தாமதமாகிறது. கைமுறையாகத் தொடரவும்.',
        message: 'Gemini AI பதில் தாமதமாகிறது. கைமுறையாகத் தொடரவும்.'
      };
    }
    return {
      errorCode: 'AI_ERROR',
      error: err?.message || 'AI error',
      message: err?.message || 'AI error'
    };
  } finally {
    clearTimeout(timeoutId);
  }
};

export const checkConceptualAndSentenceImprovements = async (text: string): Promise<{ suggestions: ConceptualSuggestion[] }> => {
  const res = await fetch(`${API_URL}/ai/conceptual-check`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ text })
  });
  return await handleResponse(res);
};


export const getDictionaryWords = async (params: { 
  query?: string, 
  isCustom?: string | number, 
  page?: number, 
  limit?: number,
  matchCase?: boolean,
  matchWholeWord?: boolean,
  useRegex?: boolean
}): Promise<DictionaryResponse> => {
  const queryParams = new URLSearchParams();
  if (params.query) queryParams.append('query', params.query);
  if (params.isCustom !== undefined && params.isCustom !== '') queryParams.append('isCustom', params.isCustom.toString());
  if (params.page !== undefined) queryParams.append('page', params.page.toString());
  if (params.limit !== undefined) queryParams.append('limit', params.limit.toString());
  if (params.matchCase !== undefined) queryParams.append('matchCase', params.matchCase.toString());
  if (params.matchWholeWord !== undefined) queryParams.append('matchWholeWord', params.matchWholeWord.toString());
  if (params.useRegex !== undefined) queryParams.append('useRegex', params.useRegex.toString());

  const res = await fetch(`${API_URL}/dictionary?${queryParams.toString()}`, {
    headers: getAuthHeaders()
  });
  return await handleResponse(res);
};

export const addDictionaryWord = async (word: string): Promise<{ success: boolean, word: string, added: boolean }> => {
  const res = await fetch(`${API_URL}/dictionary/add`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ word })
  });
  const data = await handleResponse(res);
  if (data?.success && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tamil-dictionary-updated', {
      detail: { action: 'add', word: data.word || word }
    }));
  }
  return data;
};

export const updateDictionaryWord = async (oldWord: string, newWord: string, isCustom: boolean): Promise<{ word: string, updated: boolean }> => {
  const res = await fetch(`${API_URL}/dictionary`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ oldWord, newWord, isCustom: isCustom ? 1 : 0 })
  });
  const data = await handleResponse(res);
  if (data?.updated && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tamil-dictionary-updated', {
      detail: { action: 'delete', word: oldWord }
    }));
    window.dispatchEvent(new CustomEvent('tamil-dictionary-updated', {
      detail: { action: 'add', word: data.word || newWord }
    }));
  }
  return data;
};

export const deleteDictionaryWord = async (word: string): Promise<{ success: boolean, deleted: boolean, word?: string, message?: string }> => {
  const res = await fetch(`${API_URL}/dictionary`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
    body: JSON.stringify({ word })
  });
  const data = await handleResponse(res);
  if (data?.success && data?.deleted && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tamil-dictionary-updated', {
      detail: { action: 'delete', word: data.word || word }
    }));
  }
  return data;
};

export const importDictionaryWords = async (words: string[], isCustom: boolean): Promise<{ success: boolean, count: number, skipped?: number }> => {
  const res = await fetch(`${API_URL}/dictionary/import`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ words, isCustom: isCustom ? 1 : 0 })
  });
  const data = await handleResponse(res);
  if (data?.success && data?.count > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tamil-dictionary-updated', {
      detail: { action: 'bulk-add', words }
    }));
  }
  return data;
};

export const analyzeDataset = async (text: string): Promise<DatasetAnalysisResult> => {
  const res = await fetch(`${API_URL}/dictionary/analyze-dataset`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ text })
  });
  return await handleResponse(res);
};

export const bulkAddDictionaryWords = async (words: string[], isCustom: boolean): Promise<BulkAddResponse> => {
  const res = await fetch(`${API_URL}/dictionary/bulk-add`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ words, isCustom: isCustom ? 1 : 0 })
  });
  return await handleResponse(res);
};

export const generateAIAnswer = async (question: string, marks?: number, promptTemplate?: string): Promise<string> => {
  const res = await fetch(`${API_URL}/ai/generate-answer`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ question, marks, promptTemplate })
  });
  const data = await handleResponse(res);
  return data.answer || '';
};

export const improveAIText = async (text: string): Promise<string> => {
  const res = await fetch(`${API_URL}/ai/improve-text`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ text })
  });
  const data = await handleResponse(res);
  return data.improvedText || '';
};

export const getBlueprints = async (userId: string): Promise<Blueprint[]> => {
  const res = await fetch(`${API_URL}/blueprints/${userId}`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const getBlueprintById = async (id: string): Promise<Blueprint | null> => {
  const res = await fetch(`${API_URL}/blueprints/single/${id}`, { headers: getAuthHeaders() });
  return await handleResponse(res);
};

export const saveBlueprint = async (bp: Blueprint): Promise<void> => {
  await fetch(`${API_URL}/blueprints`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(bp)
  }).then(handleResponse);
};

export const deleteBlueprint = async (id: string): Promise<void> => {
  await fetch(`${API_URL}/blueprints/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  }).then(handleResponse);
};

export const toggleBlueprintLock = async (id: string): Promise<void> => {
  await fetch(`${API_URL}/blueprints/${encodeURIComponent(id)}/toggle-lock`, {
    method: 'PATCH',
    headers: getAuthHeaders()
  }).then(handleResponse);
};

export const toggleBlueprintHidden = async (id: string): Promise<void> => {
  await fetch(`${API_URL}/blueprints/${encodeURIComponent(id)}/toggle-hidden`, {
    method: 'PATCH',
    headers: getAuthHeaders()
  }).then(handleResponse);
};

export const bulkSetBlueprintsHidden = async (ids: string[], isHidden: boolean): Promise<void> => {
  if (ids.length === 0) return;
  await fetch(`${API_URL}/blueprints/bulk-hidden`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ ids, isHidden })
  }).then(handleResponse);
};

export const bulkConfirmBlueprints = async (ids: string[]): Promise<void> => {
  if (ids.length === 0) return;
  await fetch(`${API_URL}/blueprints/bulk-confirm`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ ids })
  }).then(handleResponse);
};

export const resetBlueprintConfirmation = async (id: string): Promise<void> => {
  await fetch(`${API_URL}/blueprints/${encodeURIComponent(id)}/reset-confirmation`, {
    method: 'POST',
    headers: getAuthHeaders()
  }).then(handleResponse);
};

export const getQuestionPaperTypes = async (): Promise<QuestionPaperType[]> => {
  const res = await fetch(`${API_URL}/paper-types`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const saveQuestionPaperTypes = async (types: QuestionPaperType[]): Promise<void> => {
  await fetch(`${API_URL}/paper-types`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ types })
  }).then(handleResponse);
};

export const getDiscourses = async (): Promise<Discourse[]> => {
  const res = await fetch(`${API_URL}/discourses`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const saveDiscourses = async (discourses: Discourse[]): Promise<void> => {
  await fetch(`${API_URL}/discourses`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ discourses })
  }).then(handleResponse);
  if (cachedDB) cachedDB = { ...cachedDB, discourses };
};

export const deleteDiscourse = async (id: string): Promise<void> => {
  const res = await fetch(`${API_URL}/discourses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  });
  if (res.status === 404 || res.status === 405) {
    const all = await getDiscourses();
    await saveDiscourses(all.filter(d => d.id !== id));
    return;
  }
  await handleResponse(res);
  if (cachedDB) {
    cachedDB = { ...cachedDB, discourses: (cachedDB.discourses || []).filter(d => d.id !== id) };
  }
};

export const shareBlueprint = async (blueprintId: string, fromUserId: string, toUserId: string): Promise<boolean> => {
  const share = {
    id: Math.random().toString(36).substr(2, 9),
    blueprintId,
    ownerId: fromUserId,
    sharedWithUserId: toUserId,
    sharedAt: new Date().toISOString(),
    canEdit: true
  };
  const res = await fetch(`${API_URL}/share`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(share)
  });
  return !!(await handleResponse(res));
};

export const removeShare = async (blueprintId: string, userId: string): Promise<boolean> => {
  const res = await fetch(`${API_URL}/share/${blueprintId}/${userId}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  });
  return !!(await handleResponse(res));
};

export const getSharedWithUsers = async (blueprintId: string): Promise<User[]> => {
  const res = await fetch(`${API_URL}/share/${blueprintId}`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const getSharedBlueprints = async (userId: string): Promise<Blueprint[]> => {
  const res = await fetch(`${API_URL}/blueprints/${userId}?type=shared`, { headers: getAuthHeaders() });
  return await handleResponse(res) || [];
};

export const getAllAccessibleBlueprints = async (userId: string): Promise<Blueprint[]> => {
  const [owned, shared] = await Promise.all([
    getBlueprints(userId),
    getSharedBlueprints(userId)
  ]);
  const all = [...owned, ...shared];
  return all.filter((bp, index, self) => index === self.findIndex(b => b.id === bp.id));
};

// --- Logic Helpers ---

export const getTermConfiguration = (
  db: DB,
  term: ExamTerm,
  subject: SubjectType,
  classLevel: ClassLevel,
  customWeightages?: UnitWeightage[]
) => {
  if (customWeightages && customWeightages.length > 0) {
    return customWeightages
      .map(w => ({ u: Number(w.unitNumber), w: Number(w.percentage) / 100 }))
      .filter(w => Number.isFinite(w.u) && Number.isFinite(w.w) && w.w > 0);
  }
  // Mongo may return numeric class levels as strings (the schema uses Mixed),
  // while the UI stores them as numbers. Compare their normalized values so a
  // valid saved config is not mistaken for a missing one during blueprint
  // generation or matrix display.
  const normalizeClass = (value: unknown) => {
    if (value === 'SSLC') return 'SSLC';
    const numeric = Number(value);
    return Number.isFinite(numeric) ? String(numeric) : String(value ?? '').trim();
  };
  const matchingConfigs = db.examConfigs.filter(c =>
    normalizeClass(c.classLevel) === normalizeClass(classLevel) &&
    String(c.subject).trim() === String(subject).trim() &&
    String(c.term).trim() === String(term).trim()
  );
  // Older saves may exist twice when a numeric class level was stored once as
  // a string. Prefer the last matching record (the latest returned by Mongo).
  const config = matchingConfigs[matchingConfigs.length - 1];
  if (!config) return [];
  return (config.weightages || [])
    .map(w => ({ u: Number(w.unitNumber), w: Number(w.percentage) / 100 }))
    .filter(w => Number.isFinite(w.u) && Number.isFinite(w.w) && w.w > 0);
};

export const filterCurriculumByTerm = (db: DB, curriculum: Curriculum | null, term: ExamTerm): Curriculum | null => {
  if (!curriculum) return null;
  const weightages = getTermConfiguration(db, term, curriculum.subject, curriculum.classLevel);
  if (weightages.length === 0) {
    throw new Error(`Exam weightage configuration not found for class ${curriculum.classLevel}, ${curriculum.subject}, ${term}.`);
  }

  const activeUnitNumbers = weightages.map(w => w.u);
  const filtered = {
    ...curriculum,
    units: curriculum.units.filter(unit => activeUnitNumbers.includes(unit.unitNumber))
  };
  if (filtered.units.length !== weightages.length) {
    throw new Error(`Exam weightage references a missing unit for ${curriculum.subject}, class ${curriculum.classLevel}, ${term}.`);
  }
  return filtered;
};

export const getDefaultFormat = (marks: number): ItemFormat => {
  if (marks === 1) return ItemFormat.SR1;
  if (marks === 2) return ItemFormat.CRS1;
  if (marks === 3) return ItemFormat.CRS2;
  if (marks >= 4) return ItemFormat.CRL;
  return ItemFormat.CRS1;
};

export const getDefaultKnowledge = (marks: number): KnowledgeLevel => {
  if (marks === 1) return KnowledgeLevel.BASIC;
  if (marks === 3) return KnowledgeLevel.AVERAGE;
  if (marks === 6) return KnowledgeLevel.PROFOUND;
  // For 2M and 5M, we usually mix, but default to AVERAGE for stability
  return KnowledgeLevel.AVERAGE;
};

const shuffle = <T>(array: T[]): T[] => {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const getAllowedBlueprintCPs = (): CognitiveProcess[] =>
  Object.values(CognitiveProcess).filter(cp => cp !== CognitiveProcess.CP3);

const computeKlTargets = (totalMarks: number): Record<KnowledgeLevel, number> => {
  const exact = [
    { level: KnowledgeLevel.BASIC, value: totalMarks * 0.3 },
    { level: KnowledgeLevel.AVERAGE, value: totalMarks * 0.5 },
    { level: KnowledgeLevel.PROFOUND, value: totalMarks * 0.2 },
  ];
  const result = {
    [KnowledgeLevel.BASIC]: 0,
    [KnowledgeLevel.AVERAGE]: 0,
    [KnowledgeLevel.PROFOUND]: 0,
  } as Record<KnowledgeLevel, number>;
  exact.forEach(entry => { result[entry.level] = Math.floor(entry.value); });
  let remaining = totalMarks - Object.values(result).reduce((sum, v) => sum + v, 0);
  exact
    .sort((a, b) => (b.value - Math.floor(b.value)) - (a.value - Math.floor(a.value)) || a.level.localeCompare(b.level))
    .forEach(entry => {
      if (remaining > 0) {
        result[entry.level] += 1;
        remaining -= 1;
      }
    });
  return result;
};

const assignKnowledgeLevels = (items: BlueprintItem[], targets: Record<KnowledgeLevel, number>): boolean => {
  if (items.length === 0) return true;
  const klOrder = [KnowledgeLevel.BASIC, KnowledgeLevel.AVERAGE, KnowledgeLevel.PROFOUND];
  const shuffledItems = shuffle(items);
  const failedStates = new Set<string>();

  const solve = (idx: number, b: number, a: number, p: number): boolean => {
    if (idx === shuffledItems.length) {
      return b === 0 && a === 0 && p === 0;
    }
    const stateKey = `${idx}|${b}|${a}|${p}`;
    if (failedStates.has(stateKey)) return false;

    const item = shuffledItems[idx];
    const mark = item.totalMarks;
    const options = shuffle(klOrder);

    for (const kl of options) {
      const nb = b - (kl === KnowledgeLevel.BASIC ? mark : 0);
      const na = a - (kl === KnowledgeLevel.AVERAGE ? mark : 0);
      const np = p - (kl === KnowledgeLevel.PROFOUND ? mark : 0);
      if (nb < 0 || na < 0 || np < 0) continue;

      item.knowledgeLevel = kl;
      if (item.hasInternalChoice) item.knowledgeLevelB = kl;
      if (solve(idx + 1, nb, na, np)) return true;
    }

    failedStates.add(stateKey);
    return false;
  };

  if (
    solve(
      0,
      targets[KnowledgeLevel.BASIC] || 0,
      targets[KnowledgeLevel.AVERAGE] || 0,
      targets[KnowledgeLevel.PROFOUND] || 0
    )
  ) {
    return true;
  }

  // Fallback only if an exact partition is mathematically impossible for the given mark tokens.
  const running: Record<KnowledgeLevel, number> = {
    [KnowledgeLevel.BASIC]: 0,
    [KnowledgeLevel.AVERAGE]: 0,
    [KnowledgeLevel.PROFOUND]: 0,
  };
  shuffledItems.forEach(item => {
    const choice = klOrder
      .slice()
      .sort((x, y) => (targets[y] - running[y]) - (targets[x] - running[x]))[0];
    running[choice] += item.totalMarks;
    item.knowledgeLevel = choice;
    if (item.hasInternalChoice) item.knowledgeLevelB = choice;
  });
  return false;
};

export const generateBlueprintTemplate = (
  db: DB,
  curriculum: Curriculum,
  term: ExamTerm,
  paperTypeId: string,
  customWeightages?: UnitWeightage[]
): BlueprintItem[] => {
  const paperType = db.questionPaperTypes.find((p: any) => p.id === paperTypeId);
  if (!paperType) throw new Error(`Question paper type not found: ${paperTypeId}`);

  const weightages = getTermConfiguration(db, term, curriculum.subject, curriculum.classLevel, customWeightages);
  if (weightages.length === 0) {
    throw new Error(`Exam weightage configuration not found for class ${curriculum.classLevel}, ${curriculum.subject}, ${term}.`);
  }

  if (Math.abs(weightages.reduce((sum, w) => sum + w.w, 0) - 1) > 0.000001) {
    throw new Error(`Exam weightage percentages must total 100% for class ${curriculum.classLevel}, ${curriculum.subject}, ${term}.`);
  }

  const prefMap = new Map<number, number[]>();
  const subUnitPrefMap = new Map<number, Record<string, number[]>>();
  const subUnitChoicePrefMap = new Map<number, Record<string, number[]>>();
  for (const cw of customWeightages || []) {
    const unitNum = Number(cw.unitNumber);
    const regCounts = new Map<number, number>();
    const choiceCounts = new Map<number, number>();
    if (cw.preferredSubUnitMarks && typeof cw.preferredSubUnitMarks === 'object') {
      const cleanedSubMap: Record<string, number[]> = {};
      for (const [suId, marks] of Object.entries(cw.preferredSubUnitMarks)) {
        if (!Array.isArray(marks)) continue;
        const validMarks = marks.map(Number).filter(n => Number.isFinite(n) && n > 0);
        if (validMarks.length > 0) {
          cleanedSubMap[suId] = validMarks;
          validMarks.forEach(m => regCounts.set(m, (regCounts.get(m) || 0) + 1));
        }
      }
      if (Object.keys(cleanedSubMap).length > 0) {
        subUnitPrefMap.set(unitNum, cleanedSubMap);
      }
    }
    if (cw.preferredChoiceSubUnitMarks && typeof cw.preferredChoiceSubUnitMarks === 'object') {
      const cleanedChoiceMap: Record<string, number[]> = {};
      for (const [suId, marks] of Object.entries(cw.preferredChoiceSubUnitMarks)) {
        if (!Array.isArray(marks)) continue;
        const validMarks = marks.map(Number).filter(n => Number.isFinite(n) && n > 0);
        if (validMarks.length > 0) {
          cleanedChoiceMap[suId] = validMarks;
          validMarks.forEach(m => choiceCounts.set(m, (choiceCounts.get(m) || 0) + 1));
        }
      }
      if (Object.keys(cleanedChoiceMap).length > 0) {
        subUnitChoicePrefMap.set(unitNum, cleanedChoiceMap);
      }
    }
    const unitMarksList: number[] = [];
    const allMarks = new Set([...regCounts.keys(), ...choiceCounts.keys()]);
    for (const m of allMarks) {
      const needed = Math.max(regCounts.get(m) || 0, choiceCounts.get(m) || 0);
      for (let k = 0; k < needed; k++) unitMarksList.push(m);
    }
    if (unitMarksList.length === 0 && Array.isArray(cw.preferredMarks)) {
      cw.preferredMarks.map(Number).filter(n => Number.isFinite(n) && n > 0).forEach(m => unitMarksList.push(m));
    }
    if (unitMarksList.length > 0) {
      prefMap.set(unitNum, unitMarksList);
    }
  }

  const matchedUnits = weightages.map(w => {
    const unit = curriculum.units.find(u => u.unitNumber === w.u);
    if (!unit) throw new Error(`Exam weightage references missing unit ${w.u} for ${curriculum.subject}, class ${curriculum.classLevel}.`);
    return { unit, fraction: w.w, preferredMarks: prefMap.get(w.u) };
  });

  const roundedTargets = computeRoundedUnitTargets(
    paperType.totalMarks,
    matchedUnits.map(({ unit, fraction }) => ({ id: unit.id, fraction }))
  ).map((rt, idx) => ({
    ...rt,
    preferredMarks: matchedUnits[idx].preferredMarks,
  }));

  const unitTargets: { unit: Unit, target: number }[] = matchedUnits.map(({ unit }, idx) => ({
    unit,
    target: roundedTargets[idx].roundedTarget,
  }));

  const tokenPool: { mark: number, sectionId: string }[] = [];
  paperType.sections.forEach(section => {
    for (let i = 0; i < section.count; i++) tokenPool.push({ mark: section.marks, sectionId: section.id });
  });

  const prefKey = matchedUnits
    .filter(m => m.preferredMarks && m.preferredMarks.length > 0)
    .map(m => `${m.unit.unitNumber}:${m.preferredMarks!.slice().sort().join('+')}`)
    .sort()
    .join(',');

  const exactAllocation = allocateWithRoundedFallback(
    tokenPool,
    roundedTargets,
    `${paperType.id}:${paperType.totalMarks}:${paperType.sections.map(s => `${s.id}:${s.marks}:${s.count}`).sort().join(';')}|${weightages.map(w => `${w.u}:${w.w}`).sort().join(',')}|pref:${prefKey}`
  );
  const unitAllocation = exactAllocation?.map(allocation => ({
    unit: unitTargets.find(target => target.unit.id === allocation.unitId)!.unit,
    tokens: allocation.tokens,
  })) || null;
  if (!unitAllocation) {
    throw new Error('இந்த Paper Type மற்றும் Weightage combination-க்கு exact mark allocation சாத்தியமில்லை. Paper Type question counts/marks அல்லது weightage மாற்றவும்.');
  }

  const items: BlueprintItem[] = [];
  const cpList = getAllowedBlueprintCPs();
  let cpIdx = Math.floor(Math.random() * cpList.length);
  const applyInternalChoiceMetadata = (item: BlueprintItem) => {
    item.hasInternalChoice = true;
    item.unitIdB = item.unitId;
    item.subUnitIdB = item.subUnitId;
    item.knowledgeLevelB = item.knowledgeLevel;
    item.cognitiveProcessB = item.cognitiveProcess;
    item.itemFormatB = item.itemFormat;
  };
  unitAllocation.forEach(alloc => {
    const subUnits = alloc.unit.subUnits;
    const unitSubUnitPrefs = subUnitPrefMap.get(alloc.unit.unitNumber) || {};
    const unitChoicePrefs = subUnitChoicePrefMap.get(alloc.unit.unitNumber) || {};
    const hasSubUnitPrefs = Object.keys(unitSubUnitPrefs).length > 0 || Object.keys(unitChoicePrefs).length > 0;

    // When the teacher has not pinned questions to sub-units, divide the whole
    // marks as evenly as whole numbers allow (3+3+2, 5+2+1, 6+1+1, ...) and
    // randomise among the equally good variants so Reset feels fresh.
    const balancedTokenBins = !hasSubUnitPrefs && subUnits.length > 0
      ? partitionMarks(alloc.tokens.map(token => token.mark), subUnits.length, { randomize: true }).tokenBins
      : null;
    const orderedTokens = balancedTokenBins
      ? alloc.tokens.map((token, index) => ({ token, index }))
      : shuffle(alloc.tokens.map((token, index) => ({ token, index })))
        .sort((a, b) => b.token.mark - a.token.mark);

    const subUnitMarkDeficits: Record<string, number> = {};
    const shuffledSubUnits = shuffle(subUnits);
    shuffledSubUnits.forEach(su => { subUnitMarkDeficits[su.id] = 0; });

    const remainingSubUnitPrefs: Record<string, number[]> = {};
    for (const [suId, marks] of Object.entries(unitSubUnitPrefs)) {
      remainingSubUnitPrefs[suId] = [...marks];
    }

    orderedTokens.forEach(({ token, index }) => {
      let subUnitId = 'general';
      let selectionSource: 'user' | 'system' = 'system';
      if (balancedTokenBins) {
        subUnitId = subUnits[balancedTokenBins[index]]?.id || shuffledSubUnits[0]?.id || subUnitId;
      } else if (shuffledSubUnits.length > 0) {
        const preferredCandidates = shuffledSubUnits.filter(su =>
          remainingSubUnitPrefs[su.id]?.includes(token.mark)
        );
        if (preferredCandidates.length > 0) {
          selectionSource = 'user';
          subUnitId = preferredCandidates[0].id;
          let minPrefMarks = subUnitMarkDeficits[subUnitId] || 0;
          for (const su of preferredCandidates) {
            const currentMarks = subUnitMarkDeficits[su.id] || 0;
            if (currentMarks < minPrefMarks) {
              minPrefMarks = currentMarks;
              subUnitId = su.id;
            }
          }
          const idxToRemove = remainingSubUnitPrefs[subUnitId].indexOf(token.mark);
          if (idxToRemove >= 0) {
            remainingSubUnitPrefs[subUnitId].splice(idxToRemove, 1);
          }
        } else {
          const nonChoiceSubUnits = shuffledSubUnits.filter(
            su => !(unitChoicePrefs[su.id] || []).includes(token.mark)
          );
          const candidatePool = nonChoiceSubUnits.length > 0 ? nonChoiceSubUnits : shuffledSubUnits;
          subUnitId = candidatePool[0].id;
          let minMarks = subUnitMarkDeficits[subUnitId] || 0;

          for (const su of candidatePool) {
            const currentMarks = subUnitMarkDeficits[su.id] || 0;
            if (currentMarks < minMarks) {
              minMarks = currentMarks;
              subUnitId = su.id;
            }
          }
        }
      }
      
      subUnitMarkDeficits[subUnitId] = (subUnitMarkDeficits[subUnitId] || 0) + token.mark;
      

      const cp = cpList[cpIdx % cpList.length];
      cpIdx++;

      items.push({
        id: Math.random().toString(36).substr(2, 9),
        unitId: alloc.unit.id,
        subUnitId: subUnitId,
        marksPerQuestion: token.mark,
        totalMarks: token.mark,
        questionCount: 1,
        sectionId: token.sectionId,
        knowledgeLevel: KnowledgeLevel.BASIC, 
        cognitiveProcess: cp,
        itemFormat: token.mark === 1 ? ItemFormat.CRS1 : getDefaultFormat(token.mark),
        questionType: token.mark === 1 ? QuestionType.SR1 : token.mark === 2 ? QuestionType.CRS1 : token.mark === 3 ? QuestionType.CRS2 : token.mark === 4 ? QuestionType.CRS3 : QuestionType.CRL,
        hasInternalChoice: false,
        selectionSource,
        unitIdB: undefined,
        subUnitIdB: undefined,
        cognitiveProcessB: cp,
        itemFormatB: token.mark === 1 ? ItemFormat.CRS1 : getDefaultFormat(token.mark),
        questionText: '',
        answerText: ''
      });
    });
  });

  // Balance SR1 + SR2 = 10% of totalMarks so SR_FORMAT_WEIGHTAGE_10 is always satisfied when possible.
  const srTargetMarks = Math.round(paperType.totalMarks * 0.1);
  let srRemaining = srTargetMarks;
  const oneMarkItems = shuffle(items.filter(i => i.marksPerQuestion === 1));
  for (const item of oneMarkItems) {
    if (srRemaining >= 1) {
      item.itemFormat = ItemFormat.SR1;
      item.itemFormatB = ItemFormat.SR1;
      srRemaining -= 1;
    }
  }
  if (srRemaining >= 2) {
    const twoMarkItems = shuffle(items.filter(i => i.marksPerQuestion === 2));
    for (const item of twoMarkItems) {
      if (srRemaining >= 2) {
        item.itemFormat = ItemFormat.SR2;
        item.itemFormatB = ItemFormat.SR2;
        srRemaining -= 2;
      }
    }
  }

  // Coordinate OR selection across ALL sections (most-constrained sections first)
  // so AT (max 1/unit, >=3 units) and BT (max 1/sub-unit) rules are respected.
  const usedOrUnitIds = new Set<string>();
  const usedOrSubUnitIds = new Set<string>();
  const weightByUnitId = new Map(unitTargets.map(({ unit, target }) => [unit.id, target]));
  const sectionsWithOR = paperType.sections
    .filter(s => (s.optionCount || 0) > 0)
    .sort((a, b) => {
      const unitsA = new Set(items.filter(i => i.sectionId === a.id).map(i => i.unitId)).size;
      const unitsB = new Set(items.filter(i => i.sectionId === b.id).map(i => i.unitId)).size;
      return unitsA - unitsB || b.marks - a.marks;
    });
  sectionsWithOR.forEach(s => {
    const sectionItems = items.filter(i => i.sectionId === s.id);
    const requiredORCount = Math.min(s.optionCount || 0, sectionItems.length);
    if (requiredORCount <= 0) return;

    const userChosen: { item: BlueprintItem; choiceSubUnitId: string }[] = [];
    for (const [unitNum, choiceMap] of subUnitChoicePrefMap.entries()) {
      const unitObj = unitAllocation.find(a => a.unit.unitNumber === unitNum)?.unit;
      if (!unitObj) continue;
      for (const [choiceSuId, marks] of Object.entries(choiceMap)) {
        for (const m of marks) {
          if (m !== s.marks || userChosen.length >= requiredORCount) continue;
          const usedIds = new Set(userChosen.map(u => u.item.id));
          const candidates = sectionItems.filter(
            it => it.unitId === unitObj.id && !it.hasInternalChoice && !usedIds.has(it.id)
          );
          if (candidates.length === 0) continue;
          const picked =
            candidates.find(it => it.subUnitId !== choiceSuId && it.selectionSource === 'user') ||
            candidates.find(it => it.subUnitId !== choiceSuId) ||
            candidates[0];
          userChosen.push({ item: picked, choiceSubUnitId: choiceSuId });
        }
      }
    }

    userChosen.forEach(({ item, choiceSubUnitId }) => {
      applyInternalChoiceMetadata(item);
      item.subUnitIdB = choiceSubUnitId;
      item.choiceSelectionSource = 'user';
      item.knowledgeLevelB = item.knowledgeLevel;
      item.cognitiveProcessB = cpList[cpIdx % cpList.length];
      item.itemFormatB = item.itemFormat;
      usedOrUnitIds.add(item.unitId);
      usedOrSubUnitIds.add(item.subUnitId);
      if (item.subUnitIdB) usedOrSubUnitIds.add(item.subUnitIdB);
      cpIdx++;
    });

    const remainingORCount = requiredORCount - userChosen.length;
    if (remainingORCount <= 0) return;

    const remainingSectionItems = sectionItems.filter(i => !i.hasInternalChoice);
    const preferredPool = shuffle(remainingSectionItems).filter(
      item => !usedOrUnitIds.has(item.unitId) && !usedOrSubUnitIds.has(item.subUnitId)
    );
    const chosen: BlueprintItem[] = [];
    if (preferredPool.length > 0) {
      chosen.push(...selectInternalChoiceCandidates(preferredPool, remainingORCount, weightByUnitId));
    }
    if (chosen.length < remainingORCount) {
      const chosenIds = new Set(chosen.map(c => c.id));
      const secondaryPool = shuffle(remainingSectionItems).filter(
        item => !chosenIds.has(item.id) && !usedOrSubUnitIds.has(item.subUnitId)
      );
      chosen.push(...selectInternalChoiceCandidates(secondaryPool, remainingORCount - chosen.length, weightByUnitId));
    }
    if (chosen.length < remainingORCount) {
      const chosenIds = new Set(chosen.map(c => c.id));
      const fallbackPool = shuffle(remainingSectionItems).filter(item => !chosenIds.has(item.id));
      chosen.push(...selectInternalChoiceCandidates(fallbackPool, remainingORCount - chosen.length, weightByUnitId));
    }

    chosen.forEach(item => {
      applyInternalChoiceMetadata(item);
      item.choiceSelectionSource = 'system';
      const unit = unitAllocation.find(allocation => allocation.unit.id === item.unitId)?.unit;
      const otherSubUnits = shuffle((unit?.subUnits || []).filter(su => su.id !== item.subUnitId));
      const freshSubUnit = otherSubUnits.find(su => !usedOrSubUnitIds.has(su.id));
      item.subUnitIdB = freshSubUnit?.id || otherSubUnits[0]?.id || item.subUnitId;
      item.knowledgeLevelB = item.knowledgeLevel;
      item.cognitiveProcessB = cpList[cpIdx % cpList.length];
      item.itemFormatB = item.itemFormat;
      usedOrUnitIds.add(item.unitId);
      usedOrSubUnitIds.add(item.subUnitId);
      if (item.subUnitIdB) usedOrSubUnitIds.add(item.subUnitIdB);
      cpIdx++;
    });
  });

  const klTargets = computeKlTargets(paperType.totalMarks);
  assignKnowledgeLevels(items, klTargets);

  items.forEach(item => {
    if (item.hasInternalChoice) {
      item.knowledgeLevelB = item.knowledgeLevel;
      item.itemFormatB = item.itemFormat;
      item.cognitiveProcess = item.cognitiveProcess === CognitiveProcess.CP3 ? cpList[0] : item.cognitiveProcess;
      item.cognitiveProcessB = item.cognitiveProcessB === CognitiveProcess.CP3 ? cpList[1 % cpList.length] : item.cognitiveProcessB;
    }
  });

  // Assign stable question numbers sequentially after sorting by default unit/subunit order
  const sortedTemp = sortBlueprintItems(items, curriculum, paperType);
  return sortedTemp.map((item, idx) => ({
    ...item,
    qNo: String(idx + 1)
  }));
};

export const saveMergedPDF = async (pdfBase64: string, folderName: string, fileName: string, subFolder?: string): Promise<{ success: boolean; path: string }> => {
  const res = await fetch(`${API_URL}/export/save-merged-pdf`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ pdfBase64, folderName, subFolder, fileName })
  });
  
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Failed to save merged PDF: ${res.status} ${errorText}`);
  }
  
  return await res.json();
};

export const checkTamilSpelling = async (text: string): Promise<string[]> => {
  const res = await fetch(`${API_URL}/dictionary/check`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ text })
  });
  const data = await handleResponse(res);
  return data.misspelled || [];
};

export const addTamilWord = async (word: string): Promise<{ success: boolean; word: string; added: boolean }> => {
  const res = await fetch(`${API_URL}/dictionary/add`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ word })
  });
  const data = await handleResponse(res);
  if (data?.success && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tamil-dictionary-updated', {
      detail: { action: 'add', word: data.word || word }
    }));
  }
  return data;
};

export interface ScoredSpellingSuggestion {
  word: string;
  percentage: number;
  similarityScore?: number;
  patternScore?: number;
  contextScore?: number;
}

export interface WordPredictionItem {
  word: string;
  percentage: number;
  source?: 'bigram' | 'pattern' | 'frequency';
}

export const getSpellingSuggestions = async (word: string): Promise<string[]> => {
  const res = await fetch(`${API_URL}/dictionary/suggest?word=${encodeURIComponent(word)}`, {
    headers: getAuthHeaders()
  });
  const data = await handleResponse(res);
  return data.suggestions || [];
};

export const getScoredSpellingSuggestions = async (
  word: string,
  options?: { prevWord?: string; nextWord?: string; limit?: number }
): Promise<ScoredSpellingSuggestion[]> => {
  const params = new URLSearchParams({ word });
  if (options?.prevWord) params.set('prevWord', options.prevWord);
  if (options?.nextWord) params.set('nextWord', options.nextWord);
  if (options?.limit) params.set('limit', String(options.limit));

  const res = await fetch(`${API_URL}/dictionary/suggest?${params.toString()}`, {
    headers: getAuthHeaders()
  });
  const data = await handleResponse(res);
  if (Array.isArray(data.scoredSuggestions)) {
    return data.scoredSuggestions
      .map((s: any) => ({
        word: String(s?.word || ''),
        percentage: Math.max(1, Math.min(100, Number(s?.percentage) || 0)),
        similarityScore: typeof s?.similarityScore === 'number' ? s.similarityScore : undefined,
        patternScore: typeof s?.patternScore === 'number' ? s.patternScore : undefined,
        contextScore: typeof s?.contextScore === 'number' ? s.contextScore : undefined,
      }))
      .filter((s: ScoredSpellingSuggestion) => s.word.length > 0)
      .sort((a: ScoredSpellingSuggestion, b: ScoredSpellingSuggestion) => b.percentage - a.percentage);
  }
  return (data.suggestions || []).map((w: string, idx: number) => ({
    word: w,
    percentage: Math.max(50, 95 - idx * 8),
  }));
};

export const predictTamilNextWords = async (
  options: { prevWord?: string; prefix?: string; limit?: number }
): Promise<WordPredictionItem[]> => {
  const res = await fetch(`${API_URL}/dictionary/predict`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(options || {})
  });
  const data = await handleResponse(res);
  const items: WordPredictionItem[] = Array.isArray(data?.predictions) ? data.predictions : [];
  return items
    .map(p => ({
      word: String(p?.word || ''),
      percentage: Math.max(1, Math.min(100, Number(p?.percentage) || 0)),
      source: p?.source,
    }))
    .filter(p => p.word.length > 0)
    .sort((a, b) => b.percentage - a.percentage);
};

export interface SqliteCorpusEntry {
  id: number;
  source_file: string;
  error_type: string;
  edit_dist: number;
  err_text: string;
  corr_text: string;
}

export interface SqliteCorpusStats {
  available: boolean;
  db_path?: string;
  size_mb?: number;
  total_rows?: number;
  error?: string;
}

export const startNlpService = async (): Promise<{ success: boolean; alreadyRunning?: boolean; started?: boolean; message?: string; error?: string }> => {
  const res = await fetch(`${API_URL}/corpus/start-service`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  return handleResponse(res);
};

export const getSqliteCorpusStats = async (): Promise<SqliteCorpusStats> => {
  const res = await fetch(`${API_URL}/corpus/stats`, { headers: getAuthHeaders() });
  return await handleResponse(res);
};

export const searchSqliteCorpus = async (params: {
  q?: string;
  error_type?: string;
  source_file?: string;
  page?: number;
  limit?: number;
}): Promise<{ entries: SqliteCorpusEntry[]; page: number; limit: number; has_more: boolean }> => {
  const qs = new URLSearchParams({
    q: params.q || '',
    error_type: params.error_type || '',
    source_file: params.source_file || '',
    page: String(params.page || 1),
    limit: String(params.limit || 50),
  });
  const res = await fetch(`${API_URL}/corpus/entries?${qs.toString()}`, {
    headers: getAuthHeaders(),
  });
  return await handleResponse(res);
};

export const addSqliteCorpusEntry = async (payload: {
  err_text: string;
  corr_text: string;
  error_type?: string;
  edit_dist?: number;
  source_file?: string;
}): Promise<{ success: boolean; added: boolean; entry: SqliteCorpusEntry }> => {
  const res = await fetch(`${API_URL}/corpus/entries`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return await handleResponse(res);
};

export const updateSqliteCorpusEntry = async (
  id: number,
  payload: { err_text: string; corr_text: string; error_type?: string; edit_dist?: number }
): Promise<{ success: boolean; updated: boolean; entry?: SqliteCorpusEntry }> => {
  const res = await fetch(`${API_URL}/corpus/entries/${id}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return await handleResponse(res);
};

export const deleteSqliteCorpusEntry = async (
  id: number
): Promise<{ success: boolean; deleted: boolean; id: number }> => {
  const res = await fetch(`${API_URL}/corpus/entries/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  return await handleResponse(res);
};

let cachedGrammarSettings: GrammarSettingsResponse | null = null;

export const getGrammarRules = async (forceRefresh = false): Promise<GrammarSettingsResponse> => {
  if (cachedGrammarSettings && !forceRefresh) {
    return cachedGrammarSettings;
  }
  const res = await fetch(`${API_URL}/grammar-rules`, { headers: getAuthHeaders() });
  const data = await handleResponse(res);
  cachedGrammarSettings = data;
  return data;
};

export const toggleGlobalGrammar = async (enabled: boolean): Promise<{ success: boolean; globalEnabled: boolean }> => {
  const res = await fetch(`${API_URL}/grammar-rules/global`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ enabled })
  });
  const data = await handleResponse(res);
  cachedGrammarSettings = null; // Clear cache
  return data;
};

export const toggleCategoryGrammar = async (categoryCode: string, enabled: boolean): Promise<{ success: boolean; categoryStates: { [category: string]: boolean } }> => {
  const res = await fetch(`${API_URL}/grammar-rules/category/${categoryCode}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ enabled })
  });
  const data = await handleResponse(res);
  cachedGrammarSettings = null; // Clear cache
  return data;
};

export const toggleRuleGrammar = async (id: string, enabled: boolean): Promise<{ success: boolean; rule: GrammarRule }> => {
  const res = await fetch(`${API_URL}/grammar-rules/${id}`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ enabled })
  });
  const data = await handleResponse(res);
  cachedGrammarSettings = null; // Clear cache
  return data;
};

export const skipGrammarWordAndCreateRule = async (payload: {
  word: string;
  nextWord?: string;
  ruleId?: string;
  sandhiDecision?: 'migum' | 'migathu' | 'none';
  suggestion?: string;
  sentence?: string;
  reason?: string;
}): Promise<{
  success: boolean;
  tempSaved?: boolean;
  ruleCreated?: boolean;
  tempRemoved?: boolean;
  ruleType?: 'custom_sandhi' | 'correct_grammar';
  rule?: any;
  word?: string;
  error?: string;
}> => {
  const res = await fetch(`${API_URL}/grammar/skip-word`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload)
  });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = null;
  return data;
};

// =====================================================
// System Words API (correct_grammar & alert)
// =====================================================

let cachedSystemWordsSnapshot: SystemWordsSnapshot | null = null;

/**
 * /system-words/snapshot — auth இல்லாமல் கிடைக்கும்.
 * correctGrammarWords & alertWords arrays திரும்பும்.
 * Cache செய்யப்படும்; forceRefresh=true போட்டால் மீண்டும் fetch செய்யும்.
 */
export const getSystemWordsSnapshot = async (forceRefresh = false): Promise<SystemWordsSnapshot> => {
  if (cachedSystemWordsSnapshot && !forceRefresh) {
    return cachedSystemWordsSnapshot;
  }
  const res = await fetch(`${API_URL}/system-words/snapshot`, { headers: getAuthHeaders() });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = data;
  return data;
};

/** Admin: எல்லா system words-ஐயும் பெறு (paginated) */
export const getSystemWords = async (params: {
  type?: 'correct_grammar' | 'alert';
  query?: string;
  page?: number;
  limit?: number;
} = {}): Promise<SystemWordsResponse> => {
  const q = new URLSearchParams();
  if (params.type) q.set('type', params.type);
  if (params.query) q.set('query', params.query);
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));

  const res = await fetch(`${API_URL}/system-words?${q.toString()}`, {
    headers: getAuthHeaders()
  });
  return await handleResponse(res);
};

/** Admin: புதிய system word சேர்க்கு */
export const addSystemWord = async (
  word: string,
  type: 'correct_grammar' | 'alert',
  note = ''
): Promise<{ success: boolean; word: string; type: string; added: boolean }> => {
  const res = await fetch(`${API_URL}/system-words/add`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ word, type, note })
  });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = null; // Cache invalidate
  return data;
};

/** Admin: system word மாற்று */
export const updateSystemWord = async (
  oldWord: string,
  newWord: string,
  type: 'correct_grammar' | 'alert',
  note = ''
): Promise<{ success: boolean; word: string; type: string; updated: boolean }> => {
  const res = await fetch(`${API_URL}/system-words`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ oldWord, newWord, type, note })
  });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = null;
  return data;
};

/** Admin: system word நீக்கு */
export const deleteSystemWord = async (
  word: string
): Promise<{ success: boolean; deleted: boolean }> => {
  const res = await fetch(`${API_URL}/system-words`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
    body: JSON.stringify({ word })
  });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = null;
  return data;
};

/** Admin: Custom Sandhi Rules பட்டியலைப் பெறு */
export const getCustomSandhiRules = async (): Promise<CustomSandhiRule[]> => {
  const res = await fetch(`${API_URL}/custom-sandhi-rules`, {
    headers: getAuthHeaders()
  });
  return handleResponse(res);
};

/** Admin: Custom Sandhi Rule சேர் */
export const addCustomSandhiRule = async (
  precedingWord: string,
  succeedingWord: string,
  behavior: 'double' | 'no-double',
  reason = ''
): Promise<{ success: boolean; rule: CustomSandhiRule }> => {
  const res = await fetch(`${API_URL}/custom-sandhi-rules`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ precedingWord, succeedingWord, behavior, reason })
  });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = null; // Invalidate snapshot cache
  return data;
};

/** Admin: Custom Sandhi Rule எடிட்/புதுப்பி */
export const updateCustomSandhiRule = async (
  id: string,
  precedingWord: string,
  succeedingWord: string,
  behavior: 'double' | 'no-double',
  reason = ''
): Promise<{ success: boolean; rule: CustomSandhiRule }> => {
  const res = await fetch(`${API_URL}/custom-sandhi-rules/${id}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ precedingWord, succeedingWord, behavior, reason })
  });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = null; // Invalidate snapshot cache
  return data;
};

/** Admin: Custom Sandhi Rule நீக்கு */
export const deleteCustomSandhiRule = async (
  id: string
): Promise<{ success: boolean }> => {
  const res = await fetch(`${API_URL}/custom-sandhi-rules/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  });
  const data = await handleResponse(res);
  cachedSystemWordsSnapshot = null; // Invalidate snapshot cache
  return data;
};


