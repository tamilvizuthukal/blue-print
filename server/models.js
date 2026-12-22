const mongoose = require('mongoose');

// Helper to disable strict:false and ensure data integrity
const schemaOptions = { strict: true, timestamps: true };

const userSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['ADMIN', 'USER', 'WEBMASTER'], default: 'USER' },
  name: { type: String, required: true },
  email: String,
  phoneNumber: String,
  pen: String,
  designation: String,
  dob: String,
  joinDate: String,
  retirementDate: String,
  experience: String,
  schoolName: String,
  schoolCode: String,
  emailSchool: { type: String, trim: true, lowercase: true },
  status: { type: String, enum: ['active', 'blocked'], default: 'active' },
  district: String,
  educationalDistrict: String,
  subdistrict: String,
  bankAccountNumber: String,
  bankIfsc: String,
  bankName: String,
  bankBranch: String,
  pensionScheme: String,
  basicPay: Number,
  staffId: String,
  brcName: String,
  schoolType: String,
  lastActive: Date,
  bpMatrixGuideDismissed: { type: Boolean, default: false }
}, schemaOptions);
userSchema.index({ role: 1, status: 1 });

const curriculumSchema = new mongoose.Schema({
  classLevel: { type: mongoose.Schema.Types.Mixed, required: true },
  subject: { type: String, required: true },
  units: [{
    id: String,
    unitNumber: Number,
    name: String,
    subUnits: Array,
    learningOutcomes: String
  }]
}, schemaOptions);
curriculumSchema.index({ classLevel: 1, subject: 1 });

const examConfigSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  classLevel: mongoose.Schema.Types.Mixed,
  subject: String,
  term: String,
  weightages: Array
}, schemaOptions);

const blueprintSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  examTerm: String,
  classLevel: mongoose.Schema.Types.Mixed,
  subject: String,
  questionPaperTypeId: String,
  questionPaperTypeName: String,
  totalMarks: Number,
  items: Array,
  createdAt: String,
  setId: String,
  academicYear: String,
  ownerId: { type: String, required: true },
  sharedWith: [String],
  isLocked: { type: Boolean, default: false },
  isHidden: { type: Boolean, default: false },
  isConfirmed: { type: Boolean, default: false },
  isWeightageConfigured: { type: Boolean, default: false },
  isBlueprintSaved: { type: Boolean, default: false },
  isQuestionsSaved: { type: Boolean, default: false },
  isQuestionConfirmed: { type: Boolean, default: false },
  isAnswerKeyConfirmed: { type: Boolean, default: false },
  confirmedReports: { type: mongoose.Schema.Types.Mixed, default: {} },
  weightages: Array,
  isAdminAssigned: { type: Boolean, default: false },
  massViewHeader: String,
  reportSettings: mongoose.Schema.Types.Mixed,
  perReportSettings: mongoose.Schema.Types.Mixed,
  questionPaperLayout: mongoose.Schema.Types.Mixed
}, schemaOptions);
blueprintSchema.index({ ownerId: 1, academicYear: 1, examTerm: 1 });
blueprintSchema.index({ examTerm: 1, academicYear: 1 });
blueprintSchema.index({ sharedWith: 1 });

const paperTypeSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: String,
  totalMarks: Number,
  description: String,
  sections: Array
}, schemaOptions);

const discourseSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  subject: String,
  marks: Number,
  name: String,
  description: String,
  cognitiveProcess: String,
  rubrics: Array,
  aiPrompt: String
}, schemaOptions);
discourseSchema.index({ subject: 1, marks: 1 });

const systemSettingsSchema = new mongoose.Schema({
  cognitiveProcesses: Array,
  knowledgeLevels: Array,
  itemFormats: Array
}, schemaOptions);

const sharedBlueprintSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  blueprintId: String,
  ownerId: String,
  sharedWithUserId: String,
  sharedAt: String,
  canEdit: Boolean
}, schemaOptions);
sharedBlueprintSchema.index({ sharedWithUserId: 1, blueprintId: 1 });
sharedBlueprintSchema.index({ blueprintId: 1, sharedWithUserId: 1 });

const grammarRuleSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  category: { type: String, required: true },
  ruleCode: { type: String, required: true, unique: true },
  ruleName: { type: String, required: true },
  description: String,
  isEnabled: { type: Boolean, default: true },
  priority: { type: Number, default: 1 }
}, schemaOptions);

const grammarSettingsSchema = new mongoose.Schema({
  globalEnabled: { type: Boolean, default: true },
  categoryStates: { type: mongoose.Schema.Types.Mixed, default: {} } // Map of category code -> boolean
}, schemaOptions);

const appSettingsSchema = new mongoose.Schema({
  geminiApiKey: { type: String, default: '' },
  ollamaEndpoint: { type: String, default: 'http://127.0.0.1:11434' },
  ollamaModel: { type: String, default: 'gemma3:12b' },
  academicYear: { type: String, default: '2026-27' },
  enablePublicSpellCheck: { type: Boolean, default: true }
}, schemaOptions);

const dictionaryWordSchema = new mongoose.Schema({
  word: { type: String, required: true, unique: true },
  isCustom: { type: Number, default: 1 },
  status: { type: String, enum: ['approved', 'pending', 'rejected'], default: 'approved' },
  source: { type: String, enum: ['standard', 'admin', 'user', 'auto_extracted'], default: 'standard' },
  approvalWeight: { type: Number, default: 1.0, min: 0, max: 1 },
  occurrences: { type: Number, default: 1 },
  submittedBy: { type: String, default: 'system' },
  submittedByRole: { type: String, enum: ['ADMIN', 'USER', 'WEBMASTER', 'SYSTEM'], default: 'ADMIN' },
  reviewedBy: { type: String, default: null },
  reviewedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '' },
  morphologicalInfo: { type: mongoose.Schema.Types.Mixed, default: null }
}, schemaOptions);
dictionaryWordSchema.index({ status: 1, approvalWeight: -1 });

// System Words: correct_grammar = இலக்கணப் பிழையாக காட்டாதது | alert = ஆரஞ்சு நிறம் காட்டுவது
const systemWordSchema = new mongoose.Schema({
  word: { type: String, required: true, unique: true },
  type: {
    type: String,
    enum: ['correct_grammar', 'alert'],
    required: true
  },
  addedBy: { type: String, default: 'admin' },
  note: { type: String, default: '' }
}, schemaOptions);

// Custom Sandhi Overrides
const customSandhiRuleSchema = new mongoose.Schema({
  precedingWord: { type: String, required: true, trim: true },
  succeedingWord: { type: String, required: true, trim: true },
  behavior: {
    type: String,
    enum: ['double', 'no-double'],
    required: true
  },
  reason: { type: String, default: '' },
  status: { type: String, enum: ['approved', 'pending', 'rejected'], default: 'approved' },
  source: { type: String, enum: ['admin', 'user', 'auto_extracted'], default: 'admin' },
  approvalWeight: { type: Number, default: 1.0, min: 0, max: 1 },
  occurrences: { type: Number, default: 1 },
  submittedBy: { type: String, default: 'admin' },
  submittedByRole: { type: String, enum: ['ADMIN', 'USER', 'WEBMASTER', 'SYSTEM'], default: 'ADMIN' },
  reviewedBy: { type: String, default: null },
  reviewedAt: { type: Date, default: null }
}, schemaOptions);

// Compound index to guarantee uniqueness of the preceding + succeeding pair
customSandhiRuleSchema.index({ precedingWord: 1, succeedingWord: 1 }, { unique: true });
customSandhiRuleSchema.index({ status: 1, approvalWeight: -1 });

// Learned / User-Submitted / Auto-Extracted Grammar Rules with Approval & Weight
const learnedGrammarRuleSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  pattern: { type: String, required: true, trim: true },
  suggestion: { type: String, required: true, trim: true },
  category: { type: String, default: 'grammar' },
  errorCode: { type: String, default: null },
  contextWords: { type: [String], default: [] },
  explanation: { type: String, default: '' },
  status: { type: String, enum: ['approved', 'pending', 'rejected'], default: 'pending' },
  source: { type: String, enum: ['admin', 'user', 'auto_extracted'], default: 'auto_extracted' },
  approvalWeight: { type: Number, default: 0.5, min: 0, max: 1 },
  occurrences: { type: Number, default: 1 },
  acceptedCount: { type: Number, default: 0 },
  rejectedCount: { type: Number, default: 0 },
  submittedBy: { type: String, default: 'system' },
  submittedByRole: { type: String, enum: ['ADMIN', 'USER', 'WEBMASTER', 'SYSTEM'], default: 'SYSTEM' },
  reviewedBy: { type: String, default: null },
  reviewedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '' }
}, schemaOptions);
learnedGrammarRuleSchema.index({ pattern: 1, suggestion: 1 }, { unique: true });
learnedGrammarRuleSchema.index({ status: 1, approvalWeight: -1 });

const managedExamSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true, trim: true },
  academicYear: { type: String, required: true, trim: true },
  examTerm: { type: String, required: true, trim: true },
  isActive: { type: Boolean, default: true }
}, schemaOptions);
managedExamSchema.index({ academicYear: -1, createdAt: -1 });
managedExamSchema.index({ examTerm: 1, academicYear: 1 });

module.exports = {
  User: mongoose.models.User || mongoose.model('User', userSchema),
  Curriculum: mongoose.models.Curriculum || mongoose.model('Curriculum', curriculumSchema),
  ExamConfig: mongoose.models.ExamConfig || mongoose.model('ExamConfig', examConfigSchema),
  Blueprint: mongoose.models.Blueprint || mongoose.model('Blueprint', blueprintSchema),
  PaperType: mongoose.models.PaperType || mongoose.model('PaperType', paperTypeSchema),
  Discourse: mongoose.models.Discourse || mongoose.model('Discourse', discourseSchema),
  SystemSettings: mongoose.models.SystemSettings || mongoose.model('SystemSettings', systemSettingsSchema),
  SharedBlueprint: mongoose.models.SharedBlueprint || mongoose.model('SharedBlueprint', sharedBlueprintSchema),
  AppSettings: mongoose.models.AppSettings || mongoose.model('AppSettings', appSettingsSchema),
  DictionaryWord: mongoose.models.DictionaryWord || mongoose.model('DictionaryWord', dictionaryWordSchema),
  GrammarRule: mongoose.models.GrammarRule || mongoose.model('GrammarRule', grammarRuleSchema),
  GrammarSettings: mongoose.models.GrammarSettings || mongoose.model('GrammarSettings', grammarSettingsSchema),
  SystemWord: mongoose.models.SystemWord || mongoose.model('SystemWord', systemWordSchema),
  CustomSandhiRule: mongoose.models.CustomSandhiRule || mongoose.model('CustomSandhiRule', customSandhiRuleSchema),
  LearnedGrammarRule: mongoose.models.LearnedGrammarRule || mongoose.model('LearnedGrammarRule', learnedGrammarRuleSchema),
  ManagedExam: mongoose.models.ManagedExam || mongoose.model('ManagedExam', managedExamSchema)
};

