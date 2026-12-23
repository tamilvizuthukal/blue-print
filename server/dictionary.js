const path = require('path');
const fs = require('fs');
const wasmBridge = require('./wasmBridge');
const pythonBridge = require('./pythonBridge');
const { classifyOovEntity } = require('./oovProtection');

const SKIPPED_GRAMMAR_TEMP_DIR = path.join(__dirname, 'data');
const SKIPPED_GRAMMAR_TEMP_FILE = path.join(SKIPPED_GRAMMAR_TEMP_DIR, 'skipped_grammar_temp.json');

// Suffixes for basic Tamil stemming/stripping to avoid false positive spelling errors
const TAMIL_SUFFIXES = [
  'களோடு', 'களுடன்', 'களை', 'களால்', 'களுக்கு', 'களின்', 'களில்', 'களது',
  'ங்கள்', 'க்கள்', 'கள்',
  'ைவிட', 'ைப்பற்றி', 'ைப்போல',
  'ாகவோ', 'ாவது', 'ானவை', 'ானவன்', 'ானவள்', 'ானவர்', 'ானதை', 'ாகிய',
  'ையே', 'ோடிருந்து', 'ோடு', 'டன்', 'உடன்', 'ஆல்', 'இல்', 'இடம்', 'இருந்து',
  'க்கு', 'க்காக', 'ின்', 'து', 'உடைய', 'ஐ', 'துவரை', 'வரை',
  'உம்', 'ஏ', 'ஓ', 'தான்', 'மட்டும்', 'கூட'
];

// In-memory caches for fast, synchronous lookups
const dictionarySet = new Set();
const customWordsSet = new Set();

// System Words in-memory caches
// correctGrammarWordsSet: இலக்கணப் பிழையாக காட்டக்கூடாத வார்த்தைகள்
// alertWordsSet: ஆரஞ்சு நிறத்தில் காட்டவேண்டிய வார்த்தைகள்
const correctGrammarWordsSet = new Set();
const alertWordsSet = new Set();
let customSandhiRulesCache = [];
const verifiedWordsCache = new Set();
const customSandhiWordsSet = new Set();

// In-memory Word Frequency & Bigram Pattern Index for Word Prediction & Match Scoring
const wordFrequencyMap = new Map(); // word -> occurrence weight
const bigramNextMap = new Map();    // prevWord -> Map<nextWord, count>
const bigramPrevMap = new Map();    // nextWord -> Map<prevWord, count>
const MAX_BIGRAM_KEYS = 40000;
let datasetPatternsLoaded = false;

function recordDatasetTextPatterns(text, weight = 1) {
  if (!text || typeof text !== 'string') return;
  const tokens = extractTamilWords(text).map(w => w.normalize('NFC'));
  if (tokens.length === 0) return;

  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    wordFrequencyMap.set(w, (wordFrequencyMap.get(w) || 0) + weight);

    if (i > 0) {
      const prev = tokens[i - 1];
      if (prev !== w) {
        if (bigramNextMap.size < MAX_BIGRAM_KEYS || bigramNextMap.has(prev)) {
          let nextMap = bigramNextMap.get(prev);
          if (!nextMap) {
            nextMap = new Map();
            bigramNextMap.set(prev, nextMap);
          }
          nextMap.set(w, (nextMap.get(w) || 0) + weight);
        }
        if (bigramPrevMap.size < MAX_BIGRAM_KEYS || bigramPrevMap.has(w)) {
          let prevMap = bigramPrevMap.get(w);
          if (!prevMap) {
            prevMap = new Map();
            bigramPrevMap.set(w, prevMap);
          }
          prevMap.set(prev, (prevMap.get(prev) || 0) + weight);
        }
      }
    }
  }
}

function loadDatasetPatternsFromFiles() {
  if (datasetPatternsLoaded) return;
  datasetPatternsLoaded = true;
  try {
    const grammarDatasetPath = path.join(__dirname, 'data', 'tamil_grammar_dataset.json');
    if (fs.existsSync(grammarDatasetPath)) {
      const raw = fs.readFileSync(grammarDatasetPath, 'utf8');
      const parsed = JSON.parse(raw);
      const rules = Array.isArray(parsed?.rules) ? parsed.rules : [];
      for (const rule of rules) {
        if (Array.isArray(rule?.examples)) {
          for (const ex of rule.examples) {
            if (ex?.phrase) recordDatasetTextPatterns(ex.phrase, 2);
            if (ex?.verse) recordDatasetTextPatterns(ex.verse, 1);
          }
        }
      }
    }
  } catch (err) {
    console.warn('Could not index tamil_grammar_dataset.json patterns:', err.message);
  }

  try {
    const sandhiRulesPath = path.join(__dirname, 'data', 'auto_learned_sandhi_rules.json');
    if (fs.existsSync(sandhiRulesPath)) {
      const raw = fs.readFileSync(sandhiRulesPath, 'utf8');
      const parsed = JSON.parse(raw);
      const entries = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.rules) ? parsed.rules : []);
      for (const entry of entries) {
        const p = (entry?.precedingWord || '').normalize('NFC').trim();
        const s = (entry?.succeedingWord || '').normalize('NFC').trim();
        if (p && s) {
          recordDatasetTextPatterns(`${p} ${s}`, 2);
        }
      }
    }
  } catch (err) {
    console.warn('Could not index auto_learned_sandhi_rules.json patterns:', err.message);
  }
}

let isDbInitialized = false;
let isSeeding = false;
let dbInitPromise = null;

// Standard words from grammar checker rules
const ssol = "கடைசி,சின்ன,வேண்டா,ஏற்று,எல்லா,அந்த,எந்த,இந்த,அப்படி,அங்கு,எங்கு,இங்கு,ஆங்கு,ஈங்கு,யாங்கு,இப்படி,எப்படி,ஈண்டு,ஆண்டு,யாண்டு,எத்துணை,அத்துணை,இத்துணை,தனி,என,முன்னர்,பின்னர்,அரை,பாதி,இன்றி,அன்றி,மற்றை,சிறப்பு,நடு,புது,பொது,பசு,திரு,முழு,விழு,என்னை,நம்மை,எம்மை,உன்னை,நின்னை,உம்மை,உங்களை,தன்னை,தம்மை,தங்களை,அவளை,அவனை,இவரை,அவரை,அதனை,இதனை,எதனை,அவற்றை,இவற்றை,எவற்றை,என்பதை,அதை,இதை,எதை,தமிழை,வில்லை,பொருத்து,எனக்கு,எனக்காக,நமக்காக,எமக்காக,உனக்கு,நினக்கு,உனக்காக,நினைக்காக,உமக்கு,உங்களுக்கு,உமக்காக,உங்களுக்காக,தனக்கு,தனக்காக,தமக்கு,தமக்காக,தங்களுக்கு,அவற்கு,அவட்கு,அவர்க்கு,தங்களுக்காக,அதற்கு,இதற்கு,எதற்கு,அவற்றிற்கு,இவற்றிற்கு,எவற்றிற்கு,நிறைய,குறைய,முக்கிய,அடுத்த,சரிவர,அதிக,வாக்கிய,ஐக்கிய,இலக்கிய,ஆரோக்கிய,பாக்கிய,அற்று".split(",");
const nsol = "நன்கு,கடந்து,நடந்து,தொடர்ந்து,வரை,நேற்று,வெகு,இனி,நல்ல,கரிய,அரிய,பழைய,இனிய,இளைய,மூத்த,அங்க,அங்கே,இங்க,இங்கே,ஏதோ,நீங்க,இவரு,நீ,உங்களது,இவரது,அவரது,எனது,உனது,நினது,தமது,தனது,அது,எது,இது,உது,நமது,எமது,உமது,ஏது,ஏன்,யாது,அவை,எவை,இவை,யாவை,அத்தனை,எத்தனை,இத்தனை,அவ்வளவு,எவ்வளவு,இவ்வளவு,இத்தகைய,அத்தகைய,எத்தகைய,எது,என்பது,பண்டு,முந்து,அன்று,நாளை,இன்று,என்று,அன்றைய,நேற்றைய,நாளைய,இன்றைய,என்றைய,முந்தைய,பிந்தைய,அவ்வாறு,இவ்வாறு,எவ்வாறு,ஒன்று,இரண்டு,மூன்று,நான்கு,ஐந்து,ஆறு,ஏழு,ஒன்பது,நூறு,ஒரு,ஓர்,இரு,அறு,எழு,பல,சில,என்ன,சிறு,முது,மறு,என்ற,புகழ்,கண்டு,செய்து,சரியான,என்றோ,அன்ன,ஒரே,இல்லாத,செல்லாத,காணாத,ஓடாத,அம்மா,அப்பா,தம்பி,தங்கை,அக்கா,அண்ணன்,அண்ணா,தாத்தா,பாட்டி,தோழி,நண்பர்,மனைவி,தந்தை,மாமா,என்னோடு,தன்னொடு,அல்லது,அல்லாது,அல்ல,இதோ,அதோ,மேதகு,மாண்புமிகு,டாக்டர்,பலர்,சிலர்,சும்மா,முதலிய,சரி,பிற,அக்கறை,நன்றி,முடியாது,ஆகிய,இரவு,தவறு,உங்க,சிறந்த".split(",");
const nvarusol = "சரியா,பாணம்,குரு,சார்".split(",");
const cssol = "தெரு,அணு,வரி".split(",");
const nvaru = "தெய்வ,தேசிய,பாணி,சுவாமி,சக்தி,தினம்".split(",");
const extraWords = [
  'வணக்கம்', 'மாணவர்', 'ஆசிரியர்', 'பள்ளி', 'வகுப்பு', 'புத்தகம்', 'பாடம்', 'தேர்வு', 
  'கேள்வி', 'பதில்', 'விடை', 'வினா', 'தமிழ்', 'ஆங்கிலம்', 'கணிதம்', 'அறிவியல்', 
  'சமூகவியல்', 'மதிப்பெண்', 'காலம்', 'நேரம்', 'நாள்', 'வாரம்', 'மாதம்', 'வருடம்', 
  'நாடு', 'நகரம்', 'கிராமம்', 'மக்கள்', 'அரசு', 'கல்வி', 'பயிற்சி', 'பயன்', 'வாழ்த்து'
];

// Lazy database initialization to prevent blocking imports on Vercel
async function ensureDbInitialized() {
  if (isDbInitialized) return;
  if (dbInitPromise) return dbInitPromise;
  
  dbInitPromise = (async () => {
    const loadedFromDb = await initDb();
    if (loadedFromDb) {
      isDbInitialized = true;
      // Trigger background seeding of words from database models asynchronously
      seedDictionary().catch(err => console.error('Dictionary background seeding failed:', err.message));
    } else {
      // Allow retry on subsequent request if MongoDB was not yet ready
      dbInitPromise = null;
    }
  })();
  
  return dbInitPromise;
}

async function initDb() {
  console.log('Initializing Tamil Dictionary cache...');
  dictionarySet.clear();
  customWordsSet.clear();

  // Load static standard words into memory
  ssol.forEach(w => dictionarySet.add(w.trim()));
  nsol.forEach(w => dictionarySet.add(w.trim()));
  nvarusol.forEach(w => dictionarySet.add(w.trim()));
  cssol.forEach(w => dictionarySet.add(w.trim()));
  nvaru.forEach(w => dictionarySet.add(w.trim()));
  extraWords.forEach(w => dictionarySet.add(w.trim()));

  const { DictionaryWord, SystemWord } = require('./models');

  try {
    // If MongoDB doesn't have standard words yet (clean install), seed them once
    const totalInDb = await DictionaryWord.countDocuments();
    if (totalInDb === 0) {
      console.log('Seeding standard Tamil words to MongoDB for search/management...');
      const bulkOps = Array.from(dictionarySet).map(w => ({
        updateOne: {
          filter: { word: w },
          update: { word: w, isCustom: 0 },
          upsert: true
        }
      }));
      if (bulkOps.length > 0) {
        await DictionaryWord.bulkWrite(bulkOps);
      }
      console.log(`Standard ${bulkOps.length} words seeded to MongoDB successfully.`);
    }

    // Load only approved standard words (isCustom: 0) from MongoDB to cache
    const standardDbWords = await DictionaryWord.find({
      isCustom: 0,
      status: { $ne: 'rejected' },
    }).lean();
    console.log(`Loading ${standardDbWords.length} standard words from MongoDB to memory cache...`);
    
    for (const r of standardDbWords) {
      dictionarySet.add(r.word);
      const occ = typeof r.occurrences === 'number' && r.occurrences > 0 ? r.occurrences : 1;
      wordFrequencyMap.set(r.word, Math.max(wordFrequencyMap.get(r.word) || 0, occ));
    }

    loadDatasetPatternsFromFiles();

    console.log(`Tamil Dictionary cache loaded with ${dictionarySet.size} total words.`);
    const dictWordsArr = Array.from(dictionarySet);
    const wasmRes = wasmBridge.initWords(dictWordsArr);
    if (wasmRes) {
      console.log(`Rust WASM Proofreader index initialized with ${wasmRes.count} words.`);
    }
    // Initialize persistent Python proofreading index asynchronously as secondary fallback
    pythonBridge.initWords(dictWordsArr).then((res) => {
      if (res) console.log(`Python Proofreader index initialized with ${res.count} words.`);
    }).catch(() => {});
  } catch (err) {
    console.error('Failed to load words from MongoDB to cache:', err.message);
    return false;
  }

  // Load system words (correct_grammar & alert) into in-memory caches
  try {
    const allSystemWords = await SystemWord.find({}).lean();
    correctGrammarWordsSet.clear();
    alertWordsSet.clear();
    for (const sw of allSystemWords) {
      if (sw.type === 'correct_grammar') {
        correctGrammarWordsSet.add(sw.word);
      } else if (sw.type === 'alert') {
        alertWordsSet.add(sw.word);
      }
    }
    console.log(`System Words cache: ${correctGrammarWordsSet.size} correct_grammar, ${alertWordsSet.size} alert words loaded.`);
  } catch (err) {
    console.error('Failed to load system words from MongoDB to cache:', err.message);
  }

  // Load custom sandhi rules into cache
  try {
    const { CustomSandhiRule } = require('./models');
    customSandhiRulesCache = await CustomSandhiRule.find({}).lean();
    console.log(`Custom Sandhi Rules cache: ${customSandhiRulesCache.length} rules loaded.`);
    customSandhiWordsSet.clear();
    for (const rule of customSandhiRulesCache) {
      customSandhiWordsSet.add(rule.precedingWord);
      customSandhiWordsSet.add(rule.succeedingWord);
      recordDatasetTextPatterns(`${rule.precedingWord} ${rule.succeedingWord}`, 3);
    }
  } catch (err) {
    console.error('Failed to load custom sandhi rules from MongoDB to cache:', err.message);
  }
  return true;
}

// Extract Tamil words from any text string
function extractTamilWords(text) {
  if (!text) return [];
  // Remove HTML tags
  const cleanText = text.replace(/<[^>]*>/g, ' ');
  // Match only Tamil Unicode characters U+0B80 to U+0BFF
  const matches = cleanText.match(/[\u0B80-\u0BFF]+/g);
  if (!matches) return [];
  return matches
    .map(w => w.trim())
    .filter(w => w.length > 1);
}

// Seed the database with words extracted from Curriculum and Blueprints in MongoDB
async function seedDictionary() {
  if (isSeeding) return;
  isSeeding = true;
  console.log('Extracting new Tamil words from Curriculum/Blueprints to seed...');
  
  const { Curriculum, Blueprint, DictionaryWord } = require('./models');
  const extractedWords = new Set();

  try {
    // Extract words from Curriculum
    const curricula = await Curriculum.find({}).lean();
    for (const c of curricula) {
      if (c.subject) {
        extractTamilWords(c.subject).forEach(w => extractedWords.add(w));
        recordDatasetTextPatterns(c.subject, 2);
      }
      if (c.units) {
        for (const u of c.units) {
          if (u.name) {
            extractTamilWords(u.name).forEach(w => extractedWords.add(w));
            recordDatasetTextPatterns(u.name, 2);
          }
          if (u.learningOutcomes) {
            extractTamilWords(u.learningOutcomes).forEach(w => extractedWords.add(w));
            recordDatasetTextPatterns(u.learningOutcomes, 2);
          }
          if (u.subUnits) {
            u.subUnits.forEach(su => {
              if (su.name) {
                extractTamilWords(su.name).forEach(w => extractedWords.add(w));
                recordDatasetTextPatterns(su.name, 2);
              }
            });
          }
        }
      }
    }

    // Extract words from Blueprints (questions/answers)
    const blueprints = await Blueprint.find({}).lean();
    for (const bp of blueprints) {
      if (bp.subject) {
        extractTamilWords(bp.subject).forEach(w => extractedWords.add(w));
        recordDatasetTextPatterns(bp.subject, 2);
      }
      if (bp.items) {
        for (const item of bp.items) {
          if (item.questionText) { extractTamilWords(item.questionText).forEach(w => extractedWords.add(w)); recordDatasetTextPatterns(item.questionText, 2); }
          if (item.questionTextB) { extractTamilWords(item.questionTextB).forEach(w => extractedWords.add(w)); recordDatasetTextPatterns(item.questionTextB, 2); }
          if (item.answerText) { extractTamilWords(item.answerText).forEach(w => extractedWords.add(w)); recordDatasetTextPatterns(item.answerText, 2); }
          if (item.answerTextB) { extractTamilWords(item.answerTextB).forEach(w => extractedWords.add(w)); recordDatasetTextPatterns(item.answerTextB, 2); }
          if (item.furtherInfo) { extractTamilWords(item.furtherInfo).forEach(w => extractedWords.add(w)); recordDatasetTextPatterns(item.furtherInfo, 1); }
          if (item.furtherInfoB) { extractTamilWords(item.furtherInfoB).forEach(w => extractedWords.add(w)); recordDatasetTextPatterns(item.furtherInfoB, 1); }
        }
      }
    }
  } catch (mongoErr) {
    console.warn('Could not extract words from MongoDB models (maybe not connected yet or empty). Skipping background seed.', mongoErr.message);
    isSeeding = false;
    return;
  }

  // Filter only new words that are not in the dictionarySet cache
  const wordsToInsert = Array.from(extractedWords).filter(w => w.length > 1 && !dictionarySet.has(w));
  if (wordsToInsert.length > 0) {
    console.log(`Seeding ${wordsToInsert.length} new words from Curriculum/Blueprints to MongoDB...`);
    try {
      const bulkOps = wordsToInsert.map(w => ({
        updateOne: {
          filter: { word: w },
          update: { word: w, isCustom: 0 },
          upsert: true
        }
      }));
      await DictionaryWord.bulkWrite(bulkOps);
      
      // Update cache
      for (const w of wordsToInsert) {
        dictionarySet.add(w);
      }
      console.log(`Seeding complete. Added ${wordsToInsert.length} new words to MongoDB and cache.`);
    } catch (err) {
      console.error('Failed to seed extracted words to MongoDB:', err.message);
    }
  } else {
    console.log('No new words to seed from database models.');
  }
  isSeeding = false;
}

function getWordCandidateRoots(w) {
  const candidates = new Set();
  const baseForms = [w];

  // Note: Tamil consonant+pulli ('க்', 'ச்', 'த்', 'ப்') is 2 UTF-16 code units!
  const lastTwo = w.slice(-2);
  if (['க்', 'ச்', 'த்', 'ப்'].includes(lastTwo) && w.length > 3) {
    baseForms.push(w.slice(0, -2));
  }

  for (const form of baseForms) {
    candidates.add(form);

    // Suffix matching on both original word and sandhi-stripped word
    const matchedSuffixes = TAMIL_SUFFIXES.filter(suffix => form.endsWith(suffix) && form.length > suffix.length + 1);
    for (const suffix of matchedSuffixes) {
      const root = form.slice(0, -suffix.length);
      candidates.add(root);
      candidates.add(root + 'ம்');
    }
  }

  return Array.from(candidates);
}

// Public API
async function checkSpellingOfText(text, options = {}) {
  await ensureDbInitialized();
  const words = extractTamilWords(text);
  if (words.length === 0) return [];

  // Get unique list of words to check
  const uniqueWords = [...new Set(words)];
  
  // Find which words are already resolved in-memory
  const unresolvedWords = [];
  for (const word of uniqueWords) {
    const candidates = getWordCandidateRoots(word);
    const isValid = candidates.some(cand => dictionarySet.has(cand) || verifiedWordsCache.has(cand) || customSandhiWordsSet.has(cand));
    if (!isValid) {
      unresolvedWords.push(word);
    }
  }

  // If there are unresolved words, query MongoDB in bulk
  if (unresolvedWords.length > 0) {
    // Generate all candidates for unresolved words
    const allCandidatesList = [];
    const uniqueCandidatesSet = new Set();
    
    for (const word of unresolvedWords) {
      const candidates = getWordCandidateRoots(word);
      for (const cand of candidates) {
        if (!uniqueCandidatesSet.has(cand)) {
          uniqueCandidatesSet.add(cand);
          allCandidatesList.push(cand);
        }
      }
    }

    try {
      const { DictionaryWord } = require('./models');
      // Query candidate roots from DB in bulk
      const foundDbDocs = await DictionaryWord.find({ word: { $in: allCandidatesList } }).select('word').lean();
      
      // Clear cache if it grows too large to prevent memory leak
      if (verifiedWordsCache.size > 100000) {
        verifiedWordsCache.clear();
      }

      // Add found words to the verifiedWordsCache and Python index
      const newlyFoundWords = [];
      for (const doc of foundDbDocs) {
        verifiedWordsCache.add(doc.word);
        newlyFoundWords.push(doc.word);
      }
      if (newlyFoundWords.length > 0) {
        wasmBridge.addWords(newlyFoundWords);
        pythonBridge.addWords(newlyFoundWords).catch(() => {});
      }
    } catch (err) {
      console.error('Spelling check DB query failed:', err.message);
    }
  }

  // 1. Primary: Ultra-fast in-process Rust WASM proofreading query
  if (wasmBridge.isReady()) {
    const wasmRes = wasmBridge.checkWords(uniqueWords);
    if (wasmRes && Array.isArray(wasmRes.misspelled)) {
      const wasmMisspelledSet = new Set(wasmRes.misspelled);
      const finalErrors = [];
      for (let idx = 0; idx < words.length; idx++) {
        const word = words[idx];
        if (wasmMisspelledSet.has(word)) {
          const candidates = getWordCandidateRoots(word);
          const isKnownInJs = candidates.some(cand => dictionarySet.has(cand) || verifiedWordsCache.has(cand) || customSandhiWordsSet.has(cand));
          if (!isKnownInJs) {
            const protection = options.strictDictionaryMode
              ? { protected: false, reason: null }
              : classifyOovEntity(word, words[idx - 1] || '', words[idx + 1] || '');
            if (!protection.protected) {
              finalErrors.push(word);
            }
          }
        }
      }
      return [...new Set(finalErrors)];
    }
  }

  // 2. Secondary: Fast Python proofreading query (with JS fallback)
  if (pythonBridge.ready) {
    // Ensure verifiedWordsCache / customSandhiWordsSet are also known
    const pyRes = await pythonBridge.checkWords(uniqueWords);
    if (pyRes && Array.isArray(pyRes.misspelled)) {
      const pyMisspelledSet = new Set(pyRes.misspelled);
      const finalErrors = [];
      for (let idx = 0; idx < words.length; idx++) {
        const word = words[idx];
        if (pyMisspelledSet.has(word)) {
          const candidates = getWordCandidateRoots(word);
          const isKnownInJs = candidates.some(cand => dictionarySet.has(cand) || verifiedWordsCache.has(cand) || customSandhiWordsSet.has(cand));
          if (!isKnownInJs) {
            const protection = options.strictDictionaryMode
              ? { protected: false, reason: null }
              : classifyOovEntity(word, words[idx - 1] || '', words[idx + 1] || '');
            if (!protection.protected) {
              finalErrors.push(word);
            }
          }
        }
      }
      return [...new Set(finalErrors)];
    }
  }

  // JS fallback: determine the final spelling errors
  const spellingErrors = [];
  for (let idx = 0; idx < words.length; idx++) {
    const word = words[idx];
    const candidates = getWordCandidateRoots(word);
    const isValid = candidates.some(cand => dictionarySet.has(cand) || verifiedWordsCache.has(cand) || customSandhiWordsSet.has(cand));
    if (!isValid) {
      const protection = options.strictDictionaryMode
        ? { protected: false, reason: null }
        : classifyOovEntity(word, words[idx - 1] || '', words[idx + 1] || '');
      if (!protection.protected) {
        spellingErrors.push(word);
      }
    }
  }

  return [...new Set(spellingErrors)];
}

async function addWordToDictionary(word, isCustom = 1, meta = {}) {
  await ensureDbInitialized();
  if (!word || typeof word !== 'string') throw new Error('Invalid word');
  
  const cleanWord = (word.normalize('NFC').match(/[\u0B80-\u0BFF]+/g) || []).join(' ').trim().normalize('NFC');
  if (cleanWord.length <= 1) throw new Error('Word too short');

  const { DictionaryWord } = require('./models');

  const status = meta.status || 'approved';
  const source = meta.source || (isCustom === 0 ? 'standard' : 'admin');
  const approvalWeight = typeof meta.approvalWeight === 'number' ? meta.approvalWeight : (status === 'approved' ? 1.0 : 0.5);

  const existingDoc = await DictionaryWord.findOne({ word: cleanWord }).select('_id').lean();
  await DictionaryWord.findOneAndUpdate(
    { word: cleanWord },
    {
      word: cleanWord,
      isCustom,
      status,
      source,
      approvalWeight,
      ...(meta.submittedBy ? { submittedBy: meta.submittedBy } : {}),
      ...(meta.submittedByRole ? { submittedByRole: meta.submittedByRole } : {}),
    },
    { upsert: true, new: true }
  );

  const wasAdded = !existingDoc;

  // Only add approved words to live caches, WASM index, and Python index
  if (status === 'approved') {
    dictionarySet.add(cleanWord);
    verifiedWordsCache.add(cleanWord);
    wordFrequencyMap.set(cleanWord, (wordFrequencyMap.get(cleanWord) || 0) + 1);
    if (isCustom === 1) {
      customWordsSet.add(cleanWord);
    }
    wasmBridge.addWords([cleanWord]);
    pythonBridge.addWords([cleanWord]).catch(() => {});
  }

  console.log(`Added word to dictionary: "${cleanWord}" (isCustom: ${isCustom}, status: ${status}, weight: ${approvalWeight})`);
  return { word: cleanWord, added: wasAdded, status, approvalWeight };
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getTamilLetterCount(word) {
  if (!word) return 0;
  const matches = word.match(/[\u0B80-\u0BFF][\u0BBE-\u0BCD\u0BD7]*/g);
  return matches ? matches.length : 0;
}

async function getWords({ query, isCustom, page = 1, limit = 100, matchCase = false, matchWholeWord = false, useRegex = false }) {
  await ensureDbInitialized();
  const { DictionaryWord } = require('./models');
  
  const filter = {};
  if (isCustom !== undefined && isCustom !== '') {
    filter.isCustom = Number(isCustom);
  }

  // Check if query contains Tamil letter count filter like *5 or *7 or *7+ or prefix*5
  const lengthMatch = query ? query.trim().match(/^(.*?)\*(\d+)([\+=])?$/) : null;

  if (lengthMatch) {
    const textPrefix = lengthMatch[1].trim();
    const reqLen = parseInt(lengthMatch[2], 10);
    const modifier = lengthMatch[3];
    
    // Default rule: for N >= 7, treat as N or more (7, 8, 9...); for N < 7, treat as exact N letters
    let isAtLeast = false;
    if (modifier === '+') {
      isAtLeast = true;
    } else if (modifier === '=') {
      isAtLeast = false;
    } else {
      isAtLeast = reqLen >= 7;
    }

    if (textPrefix) {
      const flags = matchCase ? '' : 'i';
      let pattern = escapeRegExp(textPrefix);
      filter.word = { $regex: pattern, $options: flags };
    }

    // Retrieve candidate records from DB
    const candidates = await DictionaryWord.find(filter).sort({ word: 1 }).lean();

    // Filter by Tamil letter count (grapheme clusters)
    const filteredRows = candidates.filter(r => {
      const len = getTamilLetterCount(r.word);
      return isAtLeast ? len >= reqLen : len === reqLen;
    });

    const total = filteredRows.length;
    const skip = (Number(page) - 1) * Number(limit);
    const pagedRows = filteredRows.slice(skip, skip + Number(limit));

    return {
      words: pagedRows.map(r => ({ word: r.word, isCustom: r.isCustom === 1 })),
      total,
      page: Number(page),
      limit: Number(limit)
    };
  }

  if (query) {
    let queryObj = {};
    if (useRegex) {
      const flags = matchCase ? '' : 'i';
      let pattern = query;
      if (matchWholeWord) {
        pattern = `^${pattern}$`;
      }
      queryObj = { $regex: pattern, $options: flags };
    } else {
      let pattern = escapeRegExp(query);
      if (matchWholeWord) {
        pattern = `^${pattern}$`;
      }
      const flags = matchCase ? '' : 'i';
      queryObj = { $regex: pattern, $options: flags };
    }
    filter.word = queryObj;
  }

  const total = await DictionaryWord.countDocuments(filter);
  const skip = (Number(page) - 1) * Number(limit);
  
  const rows = await DictionaryWord.find(filter)
    .sort({ word: 1 })
    .skip(skip)
    .limit(Number(limit))
    .lean();

  return {
    words: rows.map(r => ({ word: r.word, isCustom: r.isCustom === 1 })),
    total,
    page: Number(page),
    limit: Number(limit)
  };
}

async function updateWordInDictionary(oldWord, newWord, isCustom = 1) {
  await ensureDbInitialized();
  if (!newWord || typeof newWord !== 'string') throw new Error('Invalid new word');
  const cleanNewWord = (newWord.match(/[\u0B80-\u0BFF]+/g) || []).join(' ').trim();
  if (cleanNewWord.length <= 1) throw new Error('Word too short');

  const { DictionaryWord } = require('./models');

  const doc = await DictionaryWord.findOneAndUpdate(
    { word: oldWord },
    { word: cleanNewWord, isCustom },
    { new: true }
  );

  if (doc) {
    // Update cache and Python index
    dictionarySet.delete(oldWord);
    dictionarySet.add(cleanNewWord);
    if (isCustom === 1) {
      customWordsSet.delete(oldWord);
      customWordsSet.add(cleanNewWord);
    }
    wasmBridge.removeWords([oldWord]);
    wasmBridge.addWords([cleanNewWord]);
    pythonBridge.removeWords([oldWord]).catch(() => {});
    pythonBridge.addWords([cleanNewWord]).catch(() => {});
    return { word: cleanNewWord, updated: true };
  }
  return { word: cleanNewWord, updated: false };
}

async function deleteWordFromDictionary(word) {
  await ensureDbInitialized();
  const cleanWord = (word || '').normalize('NFC').trim();
  if (!cleanWord) {
    return { success: false, deleted: false, message: 'Word is empty' };
  }
  const { DictionaryWord } = require('./models');
  const res = await DictionaryWord.deleteOne({ word: cleanWord });
  const wasInCache = dictionarySet.has(cleanWord) || customWordsSet.has(cleanWord) || verifiedWordsCache.has(cleanWord);

  if (res.deletedCount > 0 || wasInCache) {
    dictionarySet.delete(cleanWord);
    customWordsSet.delete(cleanWord);
    verifiedWordsCache.delete(cleanWord);
    wordFrequencyMap.delete(cleanWord);
    wasmBridge.removeWords([cleanWord]);
    pythonBridge.removeWords([cleanWord]).catch(() => {});
    return { success: true, deleted: true, word: cleanWord };
  }
  return { success: false, deleted: false, word: cleanWord, message: 'Word not found in database' };
}

async function importWordsToDictionary(words, isCustom = 1) {
  await ensureDbInitialized();
  if (!Array.isArray(words)) throw new Error('Words must be an array');
  
  const { DictionaryWord } = require('./models');

  // 1. Clean words to keep only valid Tamil characters
  const cleaned = words
    .map(w => (w || '').toString().match(/[\u0B80-\u0BFF]+/g) || [])
    .map(arr => arr.join(' ').trim())
    .filter(w => w.length > 1);

  // 2. Remove duplicate words from the input itself
  const uniqueInputWords = [...new Set(cleaned)];

  if (uniqueInputWords.length === 0) {
    return { success: true, count: 0, skipped: words.length };
  }

  // 3. Filter out words that already exist in our cache
  const wordsToInsert = uniqueInputWords.filter(w => !dictionarySet.has(w));
  const alreadyExistCount = uniqueInputWords.length - wordsToInsert.length;
  const invalidOrDuplicateInputCount = words.length - uniqueInputWords.length;
  const totalSkipped = alreadyExistCount + invalidOrDuplicateInputCount;

  if (wordsToInsert.length === 0) {
    return { 
      success: true, 
      count: 0, 
      skipped: totalSkipped 
    };
  }

  // 4. Insert into MongoDB
  const bulkOps = wordsToInsert.map(w => ({
    updateOne: {
      filter: { word: w },
      update: { word: w, isCustom },
      upsert: true
    }
  }));

  await DictionaryWord.bulkWrite(bulkOps);

  // 5. Update cache
  for (const w of wordsToInsert) {
    dictionarySet.add(w);
    if (isCustom === 1) {
      customWordsSet.add(w);
    }
  }

  return {
    success: true,
    count: wordsToInsert.length,
    skipped: totalSkipped
  };
}

const TAMIL_VOWELS = new Set([
  'அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'
]);

// Trailing sandhi otru consonants (க், ச், த், ப்) should not appear as unknown dictionary words
const TRAILING_OTRU_REGEX = /(?:க்|ச்|த்|ப்)$/;
const DB_BATCH_QUERY_SIZE = 5000;

async function findExactWordsInDbBatch(words) {
  if (!Array.isArray(words) || words.length === 0) return new Set();
  const { DictionaryWord } = require('./models');
  const foundSet = new Set();

  for (let i = 0; i < words.length; i += DB_BATCH_QUERY_SIZE) {
    const batch = words.slice(i, i + DB_BATCH_QUERY_SIZE);
    const docs = await DictionaryWord.find({ word: { $in: batch } })
      .select('word -_id')
      .lean();
    for (const doc of docs) {
      if (doc && doc.word) {
        foundSet.add(doc.word);
      }
    }
  }
  return foundSet;
}

async function analyzeDataset(text) {
  await ensureDbInitialized();
  if (!text) {
    return {
      totalExtractedCount: 0,
      uniqueCount: 0,
      matchCount: 0,
      unknownCount: 0,
      unknownWords: []
    };
  }
  
  // Step 1 - Text Processing
  // Normalize using NFC and remove invalid surrogate sequences
  let cleaned = text.normalize('NFC');
  cleaned = cleaned.replace(/[\uD800-\uDBFF][^\uDC00-\uDFFF]|[^\uD800-\uDBFF][\uDFFF]/g, '');
  
  // Replace HTML tags with spaces
  cleaned = cleaned.replace(/<[^>]*>/g, ' ');
  
  // Replace control characters with spaces
  cleaned = cleaned.replace(/[\x00-\x1F\x7F-\x9F]/g, ' ');
  
  // Split by whitespace to extract raw tokens
  const rawTokens = cleaned.split(/\s+/);
  const extractedWords = [];
  
  // Regex to strip leading and trailing boundary symbols, punctuation, quotes, brackets
  const boundaryRegex = /^[.,;:?!'"“‘’()\[\]{}_\-/\\|*+=<>@#$%^&~]+|[.,;:?!'"“‘’()\[\]{}_\-/\\|*+=<>@#$%^&~]+$/g;

  for (let token of rawTokens) {
    token = token.trim();
    if (!token) continue;
    
    // Strip leading and trailing boundary punctuation
    let cleanWord = token;
    let prevLength;
    do {
      prevLength = cleanWord.length;
      cleanWord = cleanWord.replace(boundaryRegex, '');
    } while (cleanWord.length !== prevLength);

    if (!cleanWord) continue;

    // Filter words that contain apostrophes or any non-Tamil symbols/characters
    const hasNonTamilChars = /[^\u0B80-\u0BFF]/.test(cleanWord);
    if (hasNonTamilChars) {
      continue;
    }

    // Filter out Tamil numbers, digits, and symbols/abbreviations
    const hasTamilDigitsOrSymbols = /[\u0BE6-\u0BFA]/.test(cleanWord);
    if (hasTamilDigitsOrSymbols) {
      continue;
    }

    // Filter standalone independent vowels: அ, ஆ, இ, ஈ, உ, ஊ, எ, ஏ, ஐ, ஒ, ஓ, ஔ
    if (TAMIL_VOWELS.has(cleanWord)) {
      continue;
    }

    extractedWords.push(cleanWord);
  }
  
  const totalExtractedCount = extractedWords.length;
  
  // Step 3 - Duplicate Removal
  const uniqueWords = [...new Set(extractedWords)];
  const uniqueCount = uniqueWords.length;
  
  // Step 4 - Dictionary Validation (Exact in-memory + single batch $in MongoDB query, no N+1)
  // Also exclude unknown words ending with trailing sandhi otru (க், ச், த், ப்).
  const dbLookupCandidates = [];
  let matchCount = 0;

  for (const w of uniqueWords) {
    if (dictionarySet.has(w) || customWordsSet.has(w) || verifiedWordsCache.has(w)) {
      matchCount++;
    } else if (!TRAILING_OTRU_REGEX.test(w)) {
      dbLookupCandidates.push(w);
    }
  }

  const unknownWords = [];
  if (dbLookupCandidates.length > 0) {
    const dbMatchedSet = await findExactWordsInDbBatch(dbLookupCandidates);
    if (verifiedWordsCache.size > 100000) {
      verifiedWordsCache.clear();
    }
    for (const w of dbLookupCandidates) {
      if (dbMatchedSet.has(w)) {
        matchCount++;
        verifiedWordsCache.add(w);
      } else {
        unknownWords.push(w);
      }
    }
  }

  const unknownCount = unknownWords.length;
  
  return {
    totalExtractedCount,
    uniqueCount,
    matchCount,
    unknownCount,
    unknownWords
  };
}

async function bulkInsertWords(words, isCustom = 1) {
  await ensureDbInitialized();
  if (!Array.isArray(words)) throw new Error('Words must be an array');
  
  const { DictionaryWord } = require('./models');
  
  const selectedCount = words.length;
  let addedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  
  // 1. Normalize data: Unicode NFC normalization, space trimming
  const normalizedWords = [];
  for (const w of words) {
    const norm = (w || '').toString().normalize('NFC').trim();
    // Safe Insert: Skip invalid entries, Tamil symbols/numbers, and standalone vowels automatically
    const isValid = norm.length >= 1 && 
                    /^[\u0B80-\u0BFF]+$/.test(norm) && 
                    !/[\u0BE6-\u0BFA]/.test(norm) && 
                    !TAMIL_VOWELS.has(norm) &&
                    !TRAILING_OTRU_REGEX.test(norm);
    if (!isValid) {
      failedCount++;
    } else {
      normalizedWords.push(norm);
    }
  }
    
  // 2. Duplicate checking in the input itself
  const uniqueInputWords = [...new Set(normalizedWords)];
  const inputDuplicatesCount = normalizedWords.length - uniqueInputWords.length;
  skippedCount += inputDuplicatesCount;
  
  if (uniqueInputWords.length === 0) {
    return {
      success: true,
      selectedCount,
      addedCount,
      skippedCount,
      failedCount
    };
  }
  
  // 3. Filter out words already existing in cache/database (Batch exact $in check, no N+1)
  const pendingDbCheck = [];
  for (const w of uniqueInputWords) {
    if (dictionarySet.has(w) || customWordsSet.has(w) || verifiedWordsCache.has(w)) {
      skippedCount++;
    } else {
      pendingDbCheck.push(w);
    }
  }

  const existingInDbSet = await findExactWordsInDbBatch(pendingDbCheck);
  const wordsToInsert = [];
  for (const w of pendingDbCheck) {
    if (existingInDbSet.has(w)) {
      skippedCount++;
      verifiedWordsCache.add(w);
    } else {
      wordsToInsert.push(w);
    }
  }
  
  if (wordsToInsert.length === 0) {
    return {
      success: true,
      selectedCount,
      addedCount,
      skippedCount,
      failedCount
    };
  }
  
  // 4. Batch database operations: insert new words using bulkWrite
  try {
    const bulkOps = wordsToInsert.map(w => ({
      updateOne: {
        filter: { word: w },
        update: { word: w, isCustom },
        upsert: true
      }
    }));
    
    await DictionaryWord.bulkWrite(bulkOps);
    
    // Update cache
    for (const w of wordsToInsert) {
      dictionarySet.add(w);
      if (isCustom === 1) {
        customWordsSet.add(w);
      }
    }
    
    addedCount = wordsToInsert.length;
  } catch (err) {
    console.error('Failed to bulk insert words:', err);
    failedCount += wordsToInsert.length;
    return {
      success: false,
      error: err.message,
      selectedCount,
      addedCount: 0,
      skippedCount: selectedCount - failedCount,
      failedCount
    };
  }
  
  return {
    success: true,
    selectedCount,
    addedCount,
    skippedCount,
    failedCount
  };
}

function levenshteinDistance(a, b) {
  const matrix = [];
  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          Math.min(
            matrix[i][j - 1] + 1, // insertion
            matrix[i - 1][j] + 1  // deletion
          )
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

function getSimilarity(a, b) {
  const distance = levenshteinDistance(a, b);
  const maxLength = Math.max(a.length, b.length);
  if (maxLength === 0) return 1.0;
  return 1.0 - distance / maxLength;
}

// Phonetic confusion groups in Tamil for weighted similarity scoring
const TAMIL_PHONETIC_GROUPS = [
  new Set(['ல', 'ள', 'ழ']),
  new Set(['ர', 'ற']),
  new Set(['ந', 'ன', 'ண']),
  new Set(['அ', 'ஆ']),
  new Set(['இ', 'ஈ']),
  new Set(['உ', 'ஊ']),
  new Set(['எ', 'ஏ']),
  new Set(['ஒ', 'ஓ']),
  new Set(['\u0BBE', '\u0BBF', '\u0BC0', '\u0BC1', '\u0BC2', '\u0BC6', '\u0BC7', '\u0BC8', '\u0BCA', '\u0BCB']),
];

function getTamilWeightedSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1.0;
  const lenA = a.length;
  const lenB = b.length;
  const dp = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    const chA = a.charAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const chB = b.charAt(j - 1);
      if (chA === chB) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        const isPhoneticPair = TAMIL_PHONETIC_GROUPS.some(g => g.has(chA) && g.has(chB));
        const subCost = isPhoneticPair ? 0.35 : 1.0;
        dp[i][j] = Math.min(
          dp[i - 1][j - 1] + subCost,
          dp[i - 1][j] + 0.9,
          dp[i][j - 1] + 0.9
        );
      }
    }
  }
  const maxLen = Math.max(lenA, lenB);
  return maxLen === 0 ? 1.0 : Math.max(0, 1.0 - dp[lenA][lenB] / maxLen);
}

function getWordStructurePatternScore(query, candidate, cleanPrev = '', cleanNext = '') {
  let score = 0;
  const candFreq = wordFrequencyMap.get(candidate) || 0;
  if (candFreq > 0) {
    // Log-normalized dataset frequency (0 to 0.45)
    score += Math.min(0.45, (Math.log10(candFreq + 1) / 3.0) * 0.45);
  }

  // Suffix & grammatical length alignment (0 to 0.35)
  if (query) {
    const qSuffix = TAMIL_SUFFIXES.find(s => query.endsWith(s));
    const cSuffix = TAMIL_SUFFIXES.find(s => candidate.endsWith(s));
    if (qSuffix && cSuffix && qSuffix === cSuffix) {
      score += 0.30;
    } else if (Math.abs(getTamilGrammaticalLength(query) - getTamilGrammaticalLength(candidate)) <= 1) {
      score += 0.18;
    }
    if (query.charAt(0) === candidate.charAt(0)) {
      score += 0.05;
    }
  } else if (candidate.length >= 2) {
    score += 0.20;
  }

  // Sandhi / custom rule compatibility with neighboring words (0 to 0.20)
  if (cleanPrev || cleanNext) {
    const hasSandhiRule = customSandhiRulesCache.some(
      r => (cleanPrev && r.precedingWord === cleanPrev && r.succeedingWord === candidate) ||
           (cleanNext && r.precedingWord === candidate && r.succeedingWord === cleanNext)
    );
    if (hasSandhiRule) {
      score += 0.20;
    } else if (cleanPrev) {
      const prevEndsSandhi = /[\u0B95\u0B9A\u0BA4\u0BAA]\u0BCD$/.test(cleanPrev);
      const candStartsStop = /^[\u0B95\u0B9A\u0BA4\u0BAA]/.test(candidate);
      if (prevEndsSandhi && candStartsStop) {
        score += 0.15;
      }
    }
  }

  return Math.min(1.0, score);
}

function getDatasetContextScore(candidate, cleanPrev = '', cleanNext = '') {
  let ctxScore = 0;
  if (cleanPrev) {
    const nextMap = bigramNextMap.get(cleanPrev);
    if (nextMap && nextMap.has(candidate)) {
      let total = 0;
      for (const c of nextMap.values()) total += c;
      const prob = total > 0 ? nextMap.get(candidate) / total : 0;
      ctxScore = Math.max(ctxScore, Math.min(1.0, 0.45 + 0.55 * Math.sqrt(prob)));
    }
  }
  if (cleanNext) {
    const prevMap = bigramPrevMap.get(cleanNext);
    if (prevMap && prevMap.has(candidate)) {
      let total = 0;
      for (const c of prevMap.values()) total += c;
      const prob = total > 0 ? prevMap.get(candidate) / total : 0;
      ctxScore = Math.max(ctxScore, Math.min(1.0, 0.45 + 0.55 * Math.sqrt(prob)));
    }
  }
  return ctxScore;
}

function getTamilGrammaticalLength(w) {
  if (!w) return 0;
  // Strip combining vowel signs (U+0BBE to U+0BCC) and pulli (U+0BCD)
  const clean = w.replace(/[\u0BBE-\u0BCD]/g, '');
  return clean.length;
}

function splitTamilGraphemes(w) {
  if (!w) return [];
  const norm = String(w).normalize('NFC');
  return norm.match(/[\u0B80-\u0BFF][\u0BBE-\u0BCD\u0BD7]*/g) || [];
}

/**
 * Computes positional grapheme match score for 2, 3, 4, 5, 6+ letter Tamil words.
 * - For N graphemes: keeps N-1 positions fixed and allows 1 grapheme change (e.g. for 3: 1&3 fixed -> 2 changed, 1&2 fixed -> 3 changed, 2&3 fixed -> 1 changed)
 * - Allows adjacent grapheme transposition (e.g. 1, 3, 2)
 * - Allows 1 grapheme insertion/deletion (e.g. missing/extra மெய்யெழுத்து)
 */
function getPositionalMatchScore(qG, cG) {
  const n = qG.length;
  const m = cG.length;
  if (n < 2 || m < 2) return 0;

  if (n === m) {
    const diffIdx = [];
    for (let i = 0; i < n; i++) {
      if (qG[i] !== cG[i]) diffIdx.push(i);
      if (diffIdx.length > 2) return 0;
    }
    if (diffIdx.length === 1) {
      const k = diffIdx[0];
      if (n === 3 && k === 1) return 0.97; // 1, 3 fixed, 2 changed
      if (k > 0) return 0.95; // 1st fixed, another position changed
      return 0.91; // 2..N fixed, 1st changed
    }
    if (diffIdx.length === 2) {
      const [i, j] = diffIdx;
      if (j === i + 1 && qG[i] === cG[j] && qG[j] === cG[i]) {
        return 0.90; // Adjacent swap (e.g. 1, 3, 2)
      }
      if (n >= 5 && qG[0] === cG[0] && qG[n - 1] === cG[m - 1]) {
        return 0.86; // Ends match for 5-6+ letter words with 2 inner changes
      }
      if (n === 3 && qG[0] === cG[0]) {
        // 3-letter word: 1st grapheme matches and at least base consonant matches on 2nd or 3rd
        const base = (g) => g.replace(/[\u0BBE-\u0BCD\u0BD7]/g, '');
        if (base(qG[1]) === base(cG[1]) || base(qG[2]) === base(cG[2])) {
          return 0.84;
        }
        return 0.78;
      }
    }
    return 0;
  }

  if (Math.abs(n - m) === 1) {
    const shorter = n < m ? qG : cG;
    const longer = n < m ? cG : qG;
    let si = 0;
    let li = 0;
    let skipped = false;
    while (si < shorter.length && li < longer.length) {
      if (shorter[si] === longer[li]) {
        si++;
        li++;
      } else if (!skipped) {
        skipped = true;
        li++;
      } else {
        break;
      }
    }
    if (si === shorter.length) {
      return qG[0] === cG[0] ? 0.96 : 0.91;
    }
    // For 2 & 3 letter words: if 1st grapheme matches and remaining length is <= 3, allow close 2/3-letter match
    if (n <= 3 && m <= 3 && qG[0] === cG[0]) {
      return 0.80;
    }
  }

  return 0;
}

function findPositionalGraphemeMatches(query, dictSet, maxMatches = 30) {
  const qG = splitTamilGraphemes(query);
  const n = qG.length;
  const matches = new Map();
  if (n < 2) return matches;

  for (const cand of dictSet) {
    if (!cand || cand === query) continue;
    const cG = splitTamilGraphemes(cand);
    if (Math.abs(cG.length - n) > 1) continue;
    // Fast pre-check: at least first or last grapheme must match (or second for length 2-3)
    if (cG[0] !== qG[0] && cG[cG.length - 1] !== qG[n - 1]) continue;

    const score = getPositionalMatchScore(qG, cG);
    if (score > 0) {
      matches.set(cand, score);
      if (matches.size >= maxMatches * 2) break;
    }
  }
  return matches;
}

async function getScoredSpellingSuggestions(word, options = {}) {
  await ensureDbInitialized();
  if (!word) return [];
  const query = String(word).normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
  if (query.length === 0) return [];

  const cleanPrev = String(options.prevWord || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
  const cleanNext = String(options.nextWord || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
  const limit = Math.max(1, Math.min(20, Number(options.limit) || 8));

  const candidateSet = new Set();
  const pulliFixSet = new Set();

  // 0a. Missing / extra pulli (்) single-edit candidates (e.g., போககை -> போக்கை, படடு -> பட்டு)
  for (let i = 0; i < query.length; i++) {
    const code = query.charCodeAt(i);
    const nextCode = i + 1 < query.length ? query.charCodeAt(i + 1) : 0;
    const isTamilConsonant = code >= 0x0B95 && code <= 0x0BB9;
    const hasModifier = nextCode === 0x0BCD || (nextCode >= 0x0BBE && nextCode <= 0x0BCC);
    if (isTamilConsonant && !hasModifier) {
      const withPulli = query.slice(0, i + 1) + '\u0BCD' + query.slice(i + 1);
      if (dictionarySet.has(withPulli)) {
        candidateSet.add(withPulli);
        pulliFixSet.add(withPulli);
      }
    }
    if (code === 0x0BCD) {
      const withoutPulli = query.slice(0, i) + query.slice(i + 1);
      if (dictionarySet.has(withoutPulli)) {
        candidateSet.add(withoutPulli);
        pulliFixSet.add(withoutPulli);
      }
    }
  }

  // 0b. Positional grapheme matches for 2, 3, 4, 5, 6+ letter Tamil words
  const positionalMap = findPositionalGraphemeMatches(query, dictionarySet, limit * 3);
  for (const cand of positionalMap.keys()) {
    candidateSet.add(cand);
  }

  // 0. Deterministic phonotactic cluster & verb-suffix fix (e.g., கொன்டேண்/கொண்டேண் -> கொண்டேன்)
  const phonoFix = query
    .replace(/ன்(ட[\u0BBE-\u0BCD\u0BD7]?)/g, 'ண்$1')
    .replace(/ண்(ற[\u0BBE-\u0BCD\u0BD7]?)/g, 'ன்$1')
    .replace(/ன்(த[\u0BBE-\u0BCD\u0BD7]?)/g, 'ந்$1')
    .replace(/ம்([க])/g, 'ங்$1')
    .replace(/(ண்ட|ன்ற|ந்த|த்த|ட்ட|ய்த|கிற|கின்ற)ேண்$/g, '$1ேன்');
  if (phonoFix !== query && dictionarySet.has(phonoFix)) {
    candidateSet.add(phonoFix);
  }

  // 1. Primary: Rust WASM trigram + phonetically-weighted Tamil edit distance
  if (wasmBridge.isReady()) {
    const wasmRes = wasmBridge.suggest(query, 12);
    if (wasmRes && Array.isArray(wasmRes.suggestions)) {
      for (const s of wasmRes.suggestions) {
        if (s) candidateSet.add(String(s).normalize('NFC').trim());
      }
    }
  }

  // 2. Secondary: Fast Python trigram + phonetically-weighted Tamil edit distance query
  if (candidateSet.size < 6 && pythonBridge.ready) {
    const pyRes = await pythonBridge.suggest(query, 12);
    if (pyRes && Array.isArray(pyRes.suggestions)) {
      for (const s of pyRes.suggestions) {
        if (s) candidateSet.add(String(s).normalize('NFC').trim());
      }
    }
  }

  // 3. JS fallback & dataset bigram context candidates
  const queryGrammarLen = getTamilGrammaticalLength(query);
  const queryFirstChar = query.charAt(0);
  const queryLen = query.length;

  if (candidateSet.size < 10) {
    for (const dbWord of dictionarySet) {
      if (Math.abs(dbWord.length - queryLen) <= 3) {
        const sim = getTamilWeightedSimilarity(query, dbWord);
        if (sim >= 0.72) {
          candidateSet.add(dbWord);
        } else if (queryGrammarLen <= 3 && getTamilGrammaticalLength(dbWord) <= 3 && sim >= 0.45) {
          candidateSet.add(dbWord);
        }
      }
      if (candidateSet.size >= 30) break;
    }
  }

  if (queryGrammarLen <= 3 && candidateSet.size === 0) {
    for (const dbWord of dictionarySet) {
      if (candidateSet.size >= 10) break;
      if (getTamilGrammaticalLength(dbWord) <= 3 && dbWord.charAt(0) === queryFirstChar) {
        candidateSet.add(dbWord);
      }
    }
  }

  // Suffix & sandhi candidates
  for (const suffix of TAMIL_SUFFIXES) {
    if (query.endsWith(suffix) && query.length > suffix.length + 1) {
      const root = query.slice(0, -suffix.length);
      if (dictionarySet.has(root)) candidateSet.add(root);
      if (dictionarySet.has(root + 'ம்')) candidateSet.add(root + 'ம்');
    }
  }
  const sandhiChars = ['க்', 'ச்', 'த்', 'ப்'];
  const lastChar = query.slice(-2);
  if (sandhiChars.includes(lastChar) && query.length > 3) {
    const stripped = query.slice(0, -2);
    if (dictionarySet.has(stripped)) candidateSet.add(stripped);
  }
  for (const sc of sandhiChars) {
    const candidate = query + sc;
    if (dictionarySet.has(candidate)) candidateSet.add(candidate);
  }

  // Context bigram candidates that resemble the misspelled word
  if (cleanPrev && bigramNextMap.has(cleanPrev)) {
    for (const nextCand of bigramNextMap.get(cleanPrev).keys()) {
      if (getTamilWeightedSimilarity(query, nextCand) >= 0.5) {
        candidateSet.add(nextCand);
      }
    }
  }
  if (cleanNext && bigramPrevMap.has(cleanNext)) {
    for (const prevCand of bigramPrevMap.get(cleanNext).keys()) {
      if (getTamilWeightedSimilarity(query, prevCand) >= 0.5) {
        candidateSet.add(prevCand);
      }
    }
  }

  // Score every candidate combining phonetic/character similarity + dataset word patterns + context prediction
  const scored = [];
  for (const cand of candidateSet) {
    if (!cand || cand === query) continue;
    let simScore = getTamilWeightedSimilarity(query, cand);
    if (pulliFixSet.has(cand)) {
      simScore = Math.max(simScore, 0.98);
    } else if (cand === phonoFix && phonoFix !== query) {
      simScore = Math.max(simScore, 0.96);
    }
    const posScore = positionalMap.get(cand) || 0;
    if (posScore > 0) {
      simScore = Math.max(simScore, posScore);
    }
    const patternScore = getWordStructurePatternScore(query, cand, cleanPrev, cleanNext);
    const contextScore = getDatasetContextScore(cand, cleanPrev, cleanNext);

    const combined = contextScore > 0
      ? (simScore * 0.62 + patternScore * 0.18 + contextScore * 0.20)
      : (simScore * 0.78 + patternScore * 0.22);

    const percentage = Math.max(1, Math.min(99, Math.round(combined * 100)));
    scored.push({
      word: cand,
      percentage,
      similarityScore: Math.round(simScore * 100),
      patternScore: Math.round(patternScore * 100),
      contextScore: Math.round(contextScore * 100),
    });
  }

  scored.sort((a, b) =>
    b.percentage - a.percentage ||
    b.similarityScore - a.similarityScore ||
    b.contextScore - a.contextScore ||
    b.patternScore - a.patternScore
  );

  // Filter out weak/unrelated noise so only genuinely close positional matches are returned
  if (positionalMap.size > 0 || pulliFixSet.size > 0) {
    const positionalFiltered = scored.filter(
      (item) => positionalMap.has(item.word) || pulliFixSet.has(item.word) || item.similarityScore >= 85
    );
    if (positionalFiltered.length > 0) {
      return positionalFiltered.slice(0, limit);
    }
  }

  const topSim = scored[0]?.similarityScore ?? 0;
  const minSim = topSim >= 85 ? 72 : 60;
  const minPct = topSim >= 85 ? 70 : 58;
  const closeMatches = scored.filter(
    (item) => item.similarityScore >= minSim && item.percentage >= minPct
  );

  return (closeMatches.length > 0 ? closeMatches : scored).slice(0, limit);
}

async function getSpellingSuggestions(word, options = {}) {
  const scored = await getScoredSpellingSuggestions(word, options);
  return scored.map(item => item.word);
}

async function predictNextWords({ prevWord = '', prefix = '', limit = 6 } = {}) {
  await ensureDbInitialized();
  const cleanPrev = String(prevWord || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
  const cleanPrefix = String(prefix || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
  const maxResults = Math.max(1, Math.min(15, Number(limit) || 6));

  if (!cleanPrev && !cleanPrefix) return [];

  const candidateScores = new Map(); // word -> { bigramProb, freqScore, patternScore, prefixScore, source }

  // 1. Bigram predictions following cleanPrev in dataset
  if (cleanPrev && bigramNextMap.has(cleanPrev)) {
    const nextMap = bigramNextMap.get(cleanPrev);
    let totalCount = 0;
    for (const c of nextMap.values()) totalCount += c;

    for (const [nextW, cnt] of nextMap.entries()) {
      if (cleanPrefix && !nextW.startsWith(cleanPrefix)) continue;
      if (!dictionarySet.has(nextW) && !verifiedWordsCache.has(nextW)) continue;
      const prob = totalCount > 0 ? cnt / totalCount : 0;
      const bigramScore = Math.min(1.0, 0.35 + 0.65 * Math.sqrt(prob));
      candidateScores.set(nextW, {
        bigramScore,
        source: 'bigram',
      });
    }
  }

  // 2. Prefix-based dictionary & dataset word structure completion
  if (cleanPrefix && cleanPrefix.length >= 1) {
    let checked = 0;
    for (const dbWord of dictionarySet) {
      if (dbWord.startsWith(cleanPrefix) && dbWord !== cleanPrefix) {
        if (!candidateScores.has(dbWord)) {
          candidateScores.set(dbWord, {
            bigramScore: 0,
            source: 'pattern',
          });
        }
        checked++;
        if (checked >= 80 && candidateScores.size >= 40) break;
      }
    }
  }

  // 3. Fallback: custom sandhi rules succeedingWord if prevWord matches
  if (cleanPrev) {
    for (const rule of customSandhiRulesCache) {
      if (rule.precedingWord === cleanPrev && rule.succeedingWord) {
        const w = rule.succeedingWord;
        if (!cleanPrefix || w.startsWith(cleanPrefix)) {
          const existing = candidateScores.get(w);
          candidateScores.set(w, {
            bigramScore: Math.max(existing?.bigramScore || 0, 0.75),
            source: 'pattern',
          });
        }
      }
    }
  }

  const results = [];
  for (const [cand, info] of candidateScores.entries()) {
    const patternScore = getWordStructurePatternScore(cleanPrefix, cand, cleanPrev, '');
    const prefixScore = cleanPrefix
      ? Math.min(1.0, cleanPrefix.length / Math.max(1, cand.length))
      : 0;

    let combined;
    if (cleanPrev && cleanPrefix) {
      combined = info.bigramScore * 0.45 + patternScore * 0.30 + prefixScore * 0.25;
    } else if (cleanPrev) {
      combined = info.bigramScore * 0.65 + patternScore * 0.35;
    } else {
      combined = prefixScore * 0.55 + patternScore * 0.45;
    }

    const percentage = Math.max(1, Math.min(99, Math.round(combined * 100)));
    results.push({
      word: cand,
      percentage,
      source: info.source,
    });
  }

  results.sort((a, b) => b.percentage - a.percentage || a.word.localeCompare(b.word));
  return results.slice(0, maxResults);
}

// ===================================================================
// System Words CRUD — correct_grammar & alert
// ===================================================================

/**
 * SystemWord-ஐ reload செய்யும் helper — add/delete/update-க்கு பிறகு cache refresh
 */
async function reloadSystemWordsCache() {
  try {
    const { SystemWord } = require('./models');
    const allSystemWords = await SystemWord.find({}).lean();
    correctGrammarWordsSet.clear();
    alertWordsSet.clear();
    for (const sw of allSystemWords) {
      if (sw.type === 'correct_grammar') {
        correctGrammarWordsSet.add(sw.word);
      } else if (sw.type === 'alert') {
        alertWordsSet.add(sw.word);
      }
    }
  } catch (err) {
    console.error('Failed to reload system words cache:', err.message);
  }
}

async function getSystemWords({ type, query, page = 1, limit = 100 } = {}) {
  const { SystemWord } = require('./models');
  const filter = {};
  if (type) filter.type = type;
  if (query) {
    filter.word = { $regex: escapeRegExp(query), $options: 'i' };
  }
  const total = await SystemWord.countDocuments(filter);
  const skip = (Number(page) - 1) * Number(limit);
  const rows = await SystemWord.find(filter)
    .sort({ type: 1, word: 1 })
    .skip(skip)
    .limit(Number(limit))
    .lean();
  return {
    words: rows.map(r => ({ word: r.word, type: r.type, addedBy: r.addedBy, note: r.note })),
    total,
    page: Number(page),
    limit: Number(limit)
  };
}

async function addSystemWord(word, type, addedBy = 'admin', note = '') {
  if (!word || typeof word !== 'string') throw new Error('Invalid word');
  if (!['correct_grammar', 'alert'].includes(type)) throw new Error('Invalid type. Use correct_grammar or alert');

  const cleanWord = word.normalize('NFC').trim();
  if (!cleanWord) throw new Error('Word cannot be empty');

  const { SystemWord } = require('./models');
  const doc = await SystemWord.findOneAndUpdate(
    { word: cleanWord },
    { word: cleanWord, type, addedBy, note },
    { upsert: true, new: true, rawResult: true }
  );

  const wasAdded = doc.lastErrorObject ? !doc.lastErrorObject.updatedExisting : true;

  // Update in-memory cache
  if (type === 'correct_grammar') {
    correctGrammarWordsSet.add(cleanWord);
    alertWordsSet.delete(cleanWord);
  } else if (type === 'alert') {
    alertWordsSet.add(cleanWord);
    correctGrammarWordsSet.delete(cleanWord);
  }

  console.log(`System word added: "${cleanWord}" type=${type}`);
  return { word: cleanWord, type, added: wasAdded };
}

async function deleteSystemWord(word) {
  const { SystemWord } = require('./models');
  const res = await SystemWord.deleteOne({ word });

  if (res.deletedCount > 0) {
    correctGrammarWordsSet.delete(word);
    alertWordsSet.delete(word);
    return { success: true, deleted: true };
  }
  return { success: true, deleted: false };
}

async function updateSystemWord(oldWord, newWord, type, note = '') {
  if (!['correct_grammar', 'alert'].includes(type)) throw new Error('Invalid type');
  const cleanNewWord = (newWord || '').normalize('NFC').trim();
  if (!cleanNewWord) throw new Error('New word cannot be empty');

  const { SystemWord } = require('./models');
  const doc = await SystemWord.findOneAndUpdate(
    { word: oldWord },
    { word: cleanNewWord, type, note },
    { new: true }
  );

  if (doc) {
    // Update cache: remove old, add new
    correctGrammarWordsSet.delete(oldWord);
    alertWordsSet.delete(oldWord);
    if (type === 'correct_grammar') {
      correctGrammarWordsSet.add(cleanNewWord);
    } else {
      alertWordsSet.add(cleanNewWord);
    }
    return { word: cleanNewWord, type, updated: true };
  }
  return { word: cleanNewWord, type, updated: false };
}

/**
 * Frontend-க்கு system words-ஐ அனுப்ப: correctGrammarWords[] & alertWords[]
 */
async function getSystemWordsSnapshot() {
  await ensureDbInitialized();
  return {
    correctGrammarWords: Array.from(correctGrammarWordsSet),
    alertWords: Array.from(alertWordsSet),
    customSandhiRules: customSandhiRulesCache
  };
}

async function reloadCustomSandhiRulesCache() {
  try {
    const { CustomSandhiRule } = require('./models');
    customSandhiRulesCache = await CustomSandhiRule.find({}).lean();
    customSandhiWordsSet.clear();
    for (const rule of customSandhiRulesCache) {
      customSandhiWordsSet.add(rule.precedingWord);
      customSandhiWordsSet.add(rule.succeedingWord);
      recordDatasetTextPatterns(`${rule.precedingWord} ${rule.succeedingWord}`, 3);
    }
  } catch (err) {
    console.error('Failed to reload custom sandhi rules cache:', err.message);
  }
}

async function getCustomSandhiRules() {
  await ensureDbInitialized();
  return customSandhiRulesCache;
}

async function addCustomSandhiRule(precedingWord, succeedingWord, behavior, reason) {
  await ensureDbInitialized();
  const cleanPreceding = (precedingWord || '').normalize('NFC').trim();
  const cleanSucceeding = (succeedingWord || '').normalize('NFC').trim();
  if (!cleanPreceding || !cleanSucceeding) {
    throw new Error('Preceding and succeeding words cannot be empty');
  }
  const { CustomSandhiRule } = require('./models');
  const doc = await CustomSandhiRule.findOneAndUpdate(
    { precedingWord: cleanPreceding, succeedingWord: cleanSucceeding },
    { precedingWord: cleanPreceding, succeedingWord: cleanSucceeding, behavior, reason: (reason || '').trim() },
    { upsert: true, new: true }
  ).lean();
  await reloadCustomSandhiRulesCache();
  return doc;
}

async function updateCustomSandhiRule(id, precedingWord, succeedingWord, behavior, reason) {
  await ensureDbInitialized();
  const cleanPreceding = (precedingWord || '').normalize('NFC').trim();
  const cleanSucceeding = (succeedingWord || '').normalize('NFC').trim();
  if (!cleanPreceding || !cleanSucceeding) {
    throw new Error('Preceding and succeeding words cannot be empty');
  }
  const { CustomSandhiRule } = require('./models');
  const doc = await CustomSandhiRule.findByIdAndUpdate(
    id,
    { precedingWord: cleanPreceding, succeedingWord: cleanSucceeding, behavior, reason: (reason || '').trim() },
    { new: true }
  ).lean();
  await reloadCustomSandhiRulesCache();
  return doc;
}

async function deleteCustomSandhiRule(id) {
  await ensureDbInitialized();
  const { CustomSandhiRule } = require('./models');
  const result = await CustomSandhiRule.findByIdAndDelete(id);
  await reloadCustomSandhiRulesCache();
  return { success: !!result };
}

// ===================================================================
// Skipped Grammar Words Temporary File -> Accurate Rule -> Removal
// ===================================================================

function _readSkippedTempFile() {
  try {
    if (!fs.existsSync(SKIPPED_GRAMMAR_TEMP_FILE)) return [];
    const raw = fs.readFileSync(SKIPPED_GRAMMAR_TEMP_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Failed to read skipped grammar temp file:', err.message);
    return [];
  }
}

function _writeSkippedTempFile(items) {
  if (!fs.existsSync(SKIPPED_GRAMMAR_TEMP_DIR)) {
    fs.mkdirSync(SKIPPED_GRAMMAR_TEMP_DIR, { recursive: true });
  }
  fs.writeFileSync(SKIPPED_GRAMMAR_TEMP_FILE, JSON.stringify(items, null, 2), 'utf8');
}

function _stripTrailingSandhiForBase(w) {
  if (!w) return '';
  const clean = w.normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
  for (const sc of ['க்', 'ச்', 'த்', 'ப்']) {
    if (clean.endsWith(sc) && clean.length > sc.length + 1) {
      return clean.slice(0, -sc.length);
    }
  }
  return clean;
}

async function _synthesizeRuleFromSkippedItem(entry) {
  const rawWord = (entry.word || '').normalize('NFC').trim();
  const cleanWord = rawWord.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
  const cleanNext = (entry.nextWord || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();

  if (!cleanWord) {
    throw new Error('Skipped word is empty');
  }

  const decision = entry.sandhiDecision;
  const isSandhiSkip = Boolean(cleanNext && (decision === 'migum' || decision === 'migathu'));

  if (isSandhiSkip) {
    const basePrev = decision === 'migathu' ? _stripTrailingSandhiForBase(cleanWord) : cleanWord;
    const behavior = decision === 'migum' ? 'no-double' : 'double';
    const note =
      entry.reason ||
      (behavior === 'no-double'
        ? `Auto-rule from skipped grammar: '${basePrev} ${cleanNext}' இடையே வல்லினம் மிகாது.`
        : `Auto-rule from skipped grammar: '${basePrev} ${cleanNext}' இடையே வல்லினம் மிகும்.`);
    const rule = await addCustomSandhiRule(basePrev, cleanNext, behavior, note);
    return { ruleType: 'custom_sandhi', rule };
  }

  const note = entry.reason || `Auto-rule from skipped grammar (${entry.ruleId || 'general'})`;
  await addSystemWord(cleanWord, 'correct_grammar', note);
  return { ruleType: 'correct_grammar', word: cleanWord };
}

async function saveSkippedGrammarWordAndCreateRule(payload) {
  await ensureDbInitialized();
  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    word: (payload?.word || '').normalize('NFC').trim(),
    nextWord: (payload?.nextWord || '').normalize('NFC').trim(),
    ruleId: payload?.ruleId || '',
    sandhiDecision: payload?.sandhiDecision || 'none',
    suggestion: payload?.suggestion || '',
    sentence: payload?.sentence || '',
    reason: payload?.reason || '',
    createdAt: new Date().toISOString(),
  };

  if (!entry.word) {
    throw new Error('Word is required');
  }

  // 1. Save to temporary file
  const tempItems = _readSkippedTempFile();
  tempItems.push(entry);
  _writeSkippedTempFile(tempItems);

  // 2. Synthesize & save accurate rule, then remove from temporary file
  try {
    const created = await _synthesizeRuleFromSkippedItem(entry);
    const remaining = _readSkippedTempFile().filter((item) => item.id !== entry.id);
    _writeSkippedTempFile(remaining);
    return {
      success: true,
      tempSaved: true,
      ruleCreated: true,
      tempRemoved: true,
      remainingTempCount: remaining.length,
      ...created,
    };
  } catch (err) {
    return {
      success: false,
      tempSaved: true,
      ruleCreated: false,
      tempRemoved: false,
      error: err.message,
    };
  }
}

function getSkippedGrammarTempWords() {
  return _readSkippedTempFile();
}

async function processPendingSkippedGrammarWords() {
  await ensureDbInitialized();
  const tempItems = _readSkippedTempFile();
  if (tempItems.length === 0) {
    return { processed: 0, remaining: 0, results: [] };
  }
  const results = [];
  const remaining = [];
  for (const entry of tempItems) {
    try {
      const created = await _synthesizeRuleFromSkippedItem(entry);
      results.push({ id: entry.id, word: entry.word, success: true, ...created });
    } catch (err) {
      remaining.push(entry);
      results.push({ id: entry.id, word: entry.word, success: false, error: err.message });
    }
  }
  _writeSkippedTempFile(remaining);
  return {
    processed: results.filter((r) => r.success).length,
    remaining: remaining.length,
    results,
  };
}

module.exports = {
  initDb: () => ensureDbInitialized(),
  seedDictionary: () => Promise.resolve(), // Executed automatically inside ensureDbInitialized
  checkSpellingOfText,
  addWordToDictionary,
  extractTamilWords,
  getTamilLetterCount,
  getWords,
  updateWordInDictionary,
  deleteWordFromDictionary,
  importWordsToDictionary,
  analyzeDataset,
  bulkInsertWords,
  getSpellingSuggestions,
  getScoredSpellingSuggestions,
  predictNextWords,
  splitTamilGraphemes,
  findPositionalGraphemeMatches,
  // System Words exports
  getSystemWords,
  addSystemWord,
  deleteSystemWord,
  updateSystemWord,
  getSystemWordsSnapshot,
  reloadSystemWordsCache,
  // Custom Sandhi Overrides
  getCustomSandhiRules,
  addCustomSandhiRule,
  updateCustomSandhiRule,
  deleteCustomSandhiRule,
  // Skipped Grammar Temp -> Accurate Rule -> Removal
  saveSkippedGrammarWordAndCreateRule,
  getSkippedGrammarTempWords,
  processPendingSkippedGrammarWords
};
