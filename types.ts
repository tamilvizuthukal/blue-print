// Removed duplicate SchoolType string type definition


export type District = 
    "Thiruvananthapuram" | "Kollam" | "Pathanamthitta" | "Alappuzha" | 
    "Kottayam" | "Idukki" | "Ernakulam" | "Thrissur" | 
    "Palakkad" | "Malappuram" | "Kozhikode" | "Wayanad" | 
    "Kannur" | "Kasaragod";

export enum Role {
  ADMIN = 'ADMIN',
  USER = 'USER',
  WEBMASTER = 'WEBMASTER'
}

export type UserRole = Role;

export enum ClassLevel {
  _8 = 8,
  _9 = 9,
  _10 = 10,
  _SSLC = 'SSLC',
}

export type ClassGrade = ClassLevel;

export enum SubjectType {
  TAMIL_AT = 'Tamil AT',
  TAMIL_BT = 'Tamil BT'
}

export type Subject = SubjectType;

export enum ExamTerm {
  FIRST = 'First Term Summative',
  SECOND = 'Second Term Summative',
  THIRD = 'Third Term Summative',
  SSLC = 'SSLC Exam'
}

export enum KnowledgeLevel {
  BASIC = 'Basic',
  AVERAGE = 'Average',
  PROFOUND = 'Profound'
}

export interface KnowledgeLevelOption {
  id: string;
  code: string;
  name: string;
}

export enum CognitiveProcess {
  CP1 = 'CP₁ Conceptual Clarity',
  CP2 = 'CP₂ Application Skill',
  CP3 = 'CP₃ Computational Thinking',
  CP4 = 'CP₄ Analytical Thinking',
  CP5 = 'CP₅ Critical Thinking',
  CP6 = 'CP₆ Creative Thinking',
  CP7 = 'CP₇ Values/Attitudes'
}

export interface CognitiveLevel {
  id: string;
  code: string;
  name: string;
  color?: string;
}

export enum DifficultyLevel {
  EASY = 'Easy',
  MEDIUM = 'Medium',
  HARD = 'Hard'
}

export enum ItemFormat {
  SR1 = 'SR1 (MCI)', 
  SR2 = 'SR2 (MI)',  
  CRS1 = 'CRS1 (VSA)', 
  CRS2 = 'CRS2 (SA)', 
  CRL1 = 'CRL1 - Essay (SE)',
  CRL2 = 'CRL2 - Essay (E)',
  CRL = 'CRL (E)'    
}

export interface ItemFormatOption {
  id: string;
  code: string;
  name: string;
  type: string;
  abbreviation: string;
}

// Interface for components that treat ClassLevel as an object (SettingsManager, etc.)
export interface ExtendedClassLevel {
  id: string;
  name: string;
  subjects: Curriculum[];
}

export enum QuestionType {
  SR1 = 'SR1',
  SR2 = 'SR2',
  CRS1 = 'CRS1',
  CRS2 = 'CRS2',
  CRS3 = 'CRS3',
  CRL = 'CRL'
}

/** Content layout is independent from the assessment/question format above. */
export type QuestionContentType = 'text' | 'match_pairs' | 'profile_table' | 'word_sun' | 'multiple_choice' | 'passage_qa';
export interface MatchPairItem { id: string; text: string; }
export interface MatchAnswerMapping { leftId: string; rightId: string; }
export type MatchLabelStyle = 'ta' | '1' | 'a' | 'A' | 'i' | 'none';
export interface ProfileRow { id: string; label: string; value: string; }
export interface WordSunNode { id: string; text: string; position: number; isBlank?: boolean; }
export interface MultipleChoiceOption { id: string; text: string; }
export interface PassageQAQuestionItem { id: string; qNo: string; text: string; marks: string; }
export interface StructuredQuestionContent {
  type: QuestionContentType;
  matchPairs?: { prompt?: string; leftTitle: string; rightTitle: string; leftLabelStyle?: MatchLabelStyle; rightLabelStyle?: MatchLabelStyle; leftItems: MatchPairItem[]; rightItems: MatchPairItem[]; answerMappings: MatchAnswerMapping[] };
  profileTable?: { prompt?: string; rows: ProfileRow[]; bordered: boolean };
  wordSun?: { prompt?: string; centerText: string; nodes: WordSunNode[] };
  multipleChoice?: { prompt: string; options: MultipleChoiceOption[]; correctOptionId: string; correctOptionIds?: string[]; selectionMode?: 'single' | 'multiple'; optionsPerLine?: 1 | 2 };
  passageQA?: { prompt?: string; passage: string; questions: PassageQAQuestionItem[] };
}

export enum SchoolType {
  GOVERNMENT = 'Government',
  AIDED = 'Aided',
  PRIVATE = 'Private'
}

export interface Lesson {
  id: string;
  name: string;
  learningOutcomes?: string;
  learningOutcomeList?: string[];
  loSource?: string;
}

export interface SubUnit {
  id: string;
  name: string;
  learningOutcomes?: string; // Added field for Learning Outcomes (LOs)
  learningOutcomeList?: string[]; // Individual LOs for blueprint selection
  lessons?: Lesson[]; // Textbook lessons under this sub unit
  loSource?: string;
}

export interface MarkBasedLO {
  id: string;
  marks: number; // 1 to 6
  assessmentType?: string;
  text: string;
}

export interface Unit {
  id: string;
  unitNumber: number;
  name: string;
  subUnits: SubUnit[];
  learningOutcomes?: string; // Added field for Learning Outcomes (LOs)
  markBasedLos?: MarkBasedLO[]; // Mark-wise (1M to 6M) multi-level LOs
}

export interface AnswerMark {
  answer: string;
  mark: string;
}

export interface Curriculum {
  id: string; // Added for UI management
  name: string; // Added for UI management
  classLevel: ClassLevel;
  subject: SubjectType;
  units: Unit[];
}

export interface BlueprintItem {
  id: string;
  unitId: string;
  subUnitId: string;
  knowledgeLevel: KnowledgeLevel;
  cognitiveProcess: CognitiveProcess;
  itemFormat: ItemFormat;
  questionCount: number;
  marksPerQuestion: number;
  totalMarks: number;
  sectionId?: string; // To link back to paper type section
  qNo?: string; // Manual Question Number
  questionText?: string; // Added
  questionContent?: StructuredQuestionContent;
  questionContentB?: StructuredQuestionContent;
  answerText?: string;   // Added
  questionType?: QuestionType; // Added new field
  /** Mobile teacher editor mode; optional so older saved blueprints remain compatible. */
  mobileQuestionMode?: 'multiple_choice' | 'match_pairs' | 'choose_statements' | 'paragraph' | 'fill_blank' | 'short_note' | 'biography_to_profile';
  /** Same question subtype for internal-choice option B. */
  mobileQuestionModeB?: 'multiple_choice' | 'match_pairs' | 'choose_statements' | 'paragraph' | 'fill_blank' | 'short_note' | 'biography_to_profile';
  mobileQuestionTextMode?: 'paragraph' | 'table' | 'list' | 'split_list';
  mobileQuestionTextModeB?: 'paragraph' | 'table' | 'list' | 'split_list';
  questionPrompt?: string;
  questionPromptB?: string;
  /** Mobile teacher answer editor mode; optional for backward compatibility. */
  mobileAnswerMode?: 'paragraph' | 'table' | 'list' | 'split_list';
  hasInternalChoice?: boolean; // Toggle for "Either/Or" options
  unitIdB?: string;
  subUnitIdB?: string;
  lessonId?: string;
  lessonIdB?: string;
  learningOutcome?: string;
  learningOutcomeB?: string;
  selectionSource?: 'user' | 'system';
  choiceSelectionSource?: 'user' | 'system';
  questionTextB?: string; // For Option B
  answerTextB?: string;   // For Option B
  structuredAnswers?: AnswerMark[]; // New structured answer field
  structuredAnswersB?: AnswerMark[]; // New structured answer field for Option B
  structuredQuestions?: AnswerMark[]; // New structured field for Question
  structuredQuestionsB?: AnswerMark[]; // New structured field for Question B
  knowledgeLevelB?: KnowledgeLevel; // Metadata for Option B
  cognitiveProcessB?: CognitiveProcess; // Metadata for Option B
  itemFormatB?: ItemFormat; // Metadata for Option B
  marksPerQuestionB?: number;
  time?: number; // Time in minutes
  timeB?: number;
  enableWriteContent?: boolean;
  enableDiscourse?: boolean;
  enableInputAnswer?: boolean;
  enableFurtherInfo?: boolean;
  furtherInfo?: string;
  enableWriteContentB?: boolean;
  enableDiscourseB?: boolean;
  enableInputAnswerB?: boolean;
  enableFurtherInfoB?: boolean;
  furtherInfoB?: string;
  discourseId?: string;
  discourseIdB?: string;
  answerBlocks?: any[];
  answerBlocksB?: any[];
  questionBlocks?: any[];
  questionBlocksB?: any[];
  mobileAnswerModeB?: 'paragraph' | 'table' | 'list' | 'split_list';
  furtherInfoBlocks?: any[];
  furtherInfoBlocksB?: any[];
  answerPrompt?: string;
  answerPromptB?: string;

  // Aliases for compatibility with older components
  numQuestions?: number;
  marksPerItem?: number;
  cognitiveId?: string;
  formatId?: string;
  knowledgeId?: string;
}

export interface BlueprintEntry extends BlueprintItem {
  // Can be used interchangeably or with specific UI flags
}

export interface QuestionPatternSection {
  id: string;
  marks: number;
  count: number;
  maxQuestions?: number; // Added for compatibility with AnalysisReport
  instruction?: string; // Direction for the user (e.g., 'Answer any 5')
  massViewHeader?: string; // Optional header for Mass View
  optionCount?: number; // Number of questions in this section that should have internal choice
  timePerQuestion?: number; // New field for time allocation per question
}

export interface QuestionPaperType {
  id: string;
  name: string;
  totalMarks: number; // Computed from sections
  description: string;
  sections: QuestionPatternSection[];
  questionTypes?: QuestionPatternSection[]; // Alias for compatibility
}

export type PaperType = QuestionPaperType;

export interface ReportSettings {
  fontSizeBody: number; // Alias for English font size
  fontSizeTitle: number;
  fontSizeTamil: number;
  fontSizeEnglish?: number; // Explicit English font size
  lineHeight: number;
  rowHeight: number;
  columnWidths: Record<string, number>;
  showLogo: boolean;
  compactMode: boolean;
  fontFamily: string;
  fontFamilyEnglish?: string;
  headerFontStyle?: string;
  orientation?: 'p' | 'l'; // p = portrait, l = landscape
  paperSize?: 'A4' | 'Legal';
  contentFontSize?: number; // Legacy, will migrate to fontSizeTamil
  otherFontSize?: number; // Legacy, will migrate to fontSizeEnglish
}

export interface Blueprint {
  id: string;
  examTerm: ExamTerm;
  classLevel: ClassLevel;
  subject: SubjectType;
  questionPaperTypeId: string;
  questionPaperTypeName: string;
  totalMarks: number;
  items: BlueprintItem[];
  createdAt: string;
  updatedAt?: string;
  setId?: string;
  academicYear?: string;
  ownerId?: string; // User ID of the creator
  ownerName?: string; // Display name of the creator/sharer
  sharedWith?: string[]; // Array of user IDs who have access
  isLocked?: boolean; // Admin can lock a blueprint
  isHidden?: boolean; // Admin can hide a blueprint from the user
  isConfirmed?: boolean; // User has confirmed the pattern
  isWeightageConfigured?: boolean; // User has saved weightage config at least once
  isBlueprintSaved?: boolean; // User has saved the blueprint matrix
  isQuestionsSaved?: boolean; // User has saved the question paper
  isQuestionConfirmed?: boolean; // User has confirmed the questions
  isAnswerKeyConfirmed?: boolean; // User has confirmed the answer key
  weightages?: UnitWeightage[]; // User-customized unit weightages for this blueprint
  confirmedReports?: Record<string, boolean>; // Webmaster-confirmed report tabs (report1, report2, report3)
  reportSettings?: ReportSettings; // Global fallback
  perReportSettings?: Record<string, ReportSettings>; // Per report (report1, report2, etc.)
  isAdminAssigned?: boolean; // New field to track if assigned by admin
  massViewHeader?: string; // Content for the consolidated editor
  questionPaperLayout?: Record<string, any>; // Saved Mass View per-question spacing & page break overrides
  examType?: string; // Added for compatibility
  maxScore?: number; // Added for compatibility
}

export type SavedBlueprint = Blueprint;

export interface SharedBlueprint {
  id: string;
  blueprintId: string;
  ownerId: string;
  sharedWithUserId: string;
  sharedAt: string;
  canEdit: boolean;
}

export interface User {
  id: string;
  username: string;
  password?: string; // For simple auth demo
  role: Role;
  name: string;
  fullName?: string; // Added for compatibility
  status?: 'active' | 'blocked'; // Added status field
  
  // Profile fields
  pen?: string;
  designation?: string;
  mobile?: string;
  phoneNumber?: string; // Ally with UserProfile for now
  email?: string;
  emailPersonal?: string;
  emailSchool?: string;
  hmName?: string;
  hmMobile?: string;
  district?: string;
  educationalDistrict?: string;
  subdistrict?: string;
  brcName?: string;
  schoolCode?: string;
  schoolName?: string;
  schoolType?: SchoolType;
  accountNo?: string;
  bankAccountNumber?: string; // Align with UserProfile
  bankName?: string;
  branch?: string;
  bankBranch?: string; // Align with UserProfile
  ifscCode?: string;
  bankIfsc?: string; // Align with UserProfile
  
  // New details
  dob?: string;
  joinDate?: string;
  retirementDate?: string;
  experience?: string;
  basicPay?: number;
  salaryScale?: string;
  pensionScheme?: 'Statutory' | 'NPS';
  staffId?: string;
  bpMatrixGuideDismissed?: boolean;
}

// Configuration for Exam Weightage
export interface UnitWeightage {
  unitNumber: number;
  percentage: number; // 0 to 100
  minPercentage?: number;
  maxPercentage?: number;
  preferredMarks?: number[]; // Preferred question marks (e.g. [3, 5, 6]) for this unit
  preferredSubUnitMarks?: Record<string, number[]>; // Sub-unit ID -> preferred marks (e.g. { su1: [6] })
  preferredChoiceSubUnitMarks?: Record<string, number[]>; // Sub-unit ID -> preferred internal choice (OR) marks
}

export interface ExamConfiguration {
  id: string;
  classLevel: ClassLevel;
  subject: SubjectType;
  term: ExamTerm;
  weightages: UnitWeightage[];
}

export interface DiscourseScores {
  point: string;
  marks: number;
}

export interface Discourse {
  id: string;
  subject: SubjectType;
  marks: number;
  name: string;
  description: string;
  cognitiveProcess?: CognitiveProcess; // Added cognitive process
  rubrics: DiscourseScores[];
  aiPrompt?: string;
}

// Master Data definition (for dynamic labels if needed)
export interface MasterDataCode {
  code: string;
  name: string;
  description: string;
}

export interface SystemSettings {
  cognitiveProcesses: MasterDataCode[];
  knowledgeLevels: MasterDataCode[];
  itemFormats: MasterDataCode[];
}

export interface DictionaryWord {
  word: string;
  isCustom: boolean;
}

export interface DictionaryResponse {
  words: DictionaryWord[];
  total: number;
  page: number;
  limit: number;
}

export interface GrammarRule {
  id: string;
  category: string;
  ruleCode: string;
  ruleName: string;
  description: string;
  isEnabled: boolean;
  priority: number;
}

export interface GrammarSettingsResponse {
  globalEnabled: boolean;
  categoryStates: { [category: string]: boolean };
  rules: GrammarRule[];
}

export interface DatasetAnalysisResult {
  totalExtractedCount: number;
  uniqueCount: number;
  matchCount: number;
  unknownCount: number;
  unknownWords: string[];
}

export interface BulkAddResponse {
  success: boolean;
  selectedCount: number;
  addedCount: number;
  skippedCount: number;
  failedCount: number;
}

// System Words (correct_grammar & alert)
export interface SystemWord {
  word: string;
  type: 'correct_grammar' | 'alert';
  addedBy?: string;
  note?: string;
}

export interface SystemWordsResponse {
  words: SystemWord[];
  total: number;
  page: number;
  limit: number;
}

// Snapshot returned by /system-words/snapshot (no auth required)
export interface SystemWordsSnapshot {
  correctGrammarWords: string[];  // இலக்கணப் பிழையாக காட்டக்கூடாத வார்த்தைகள்
  alertWords: string[];           // ஆரஞ்சு நிறத்தில் காட்டவேண்டிய வார்த்தைகள்
  customSandhiRules: CustomSandhiRule[]; // கஸ்டம் சந்தி விதிகள்
}

export interface CustomSandhiRule {
  _id: string;
  precedingWord: string;
  succeedingWord: string;
  behavior: 'double' | 'no-double';
  reason?: string;
}

export interface ManagedExam {
  id: string;
  name: string;
  academicYear: string;
  examTerm: ExamTerm | string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type GrammarExplanationCategory = 'மிகும்' | 'மிகா' | 'புணர்ச்சி' | 'எழுத்து' | 'தொடர்';

export interface GrammarExplanation {
  ruleId: string;
  ruleTitle: string;
  category: GrammarExplanationCategory;
  explanation: string;
  example?: string;
  word1Pos?: string;
  word2Pos?: string;
  confidence?: 'certain' | 'contextual' | 'ambiguous';
}

export interface WordPosInfo {
  word: string;
  baseWord: string;
  pos: string;
  posLabelTamil: string;
  subType?: string;
  subTypeTamil?: string;
  nextWord?: string;
  nextPos?: string;
  nextPosLabelTamil?: string;
  caseNumber?: 2 | 3 | 4 | 5 | 6 | 7;
  caseOrCompound?: string;
  ugaramType?: string;
  morphReason?: string;
}

export interface WordAnalysis {
  index: number;
  original: string;
  cleaned: string;
  status: 'correct' | 'grammar-add' | 'grammar-del' | 'grammar-error' | 'spelling-error';
  suggestion?: string;
  reasons: string[];
  detailedReasons?: GrammarExplanation[];
  posInfo?: WordPosInfo;
  ruleId?: string;
  sandhiDecision?: 'migum' | 'migathu' | 'none';
  mergeWithNext?: boolean;
}
