mod morph_fst;

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use unicode_normalization::UnicodeNormalization;
use wasm_bindgen::prelude::*;

const PULLI: char = '\u{0BCD}';

const TAMIL_SUFFIXES: &[&str] = &[
    "களோடு", "களுடன்", "களை", "களால்", "களுக்கு", "களின்", "களில்", "களது",
    "ங்கள்", "க்கள்", "கள்",
    "ைவிட", "ைப்பற்றி", "ைப்போல",
    "ாகவோ", "ாவது", "ானவை", "ானவன்", "ானவள்", "ானவர்", "ானதை", "ாகிய",
    "ையே", "ோடிருந்து", "ோடு", "டன்", "உடன்", "ஆல்", "இல்", "இடம்", "இருந்து",
    "க்கு", "க்காக", "ின்", "து", "உடைய", "ஐ", "துவரை", "வரை",
    "உம்", "ஏ", "ஓ", "தான்", "மட்டும்", "கூட",
];

const VOWEL_SIGN_SUFFIXES: &[&str] = &[
    "\u{0BBF}ருந்து", // -இருந்து
    "\u{0BBF}டம்",    // -இடம்
    "\u{0BC1}டன்",    // -உடன்
    "\u{0BCB}டு",     // -ஓடு
    "\u{0BC1}க்கு",   // -உக்கு
    "\u{0BBE}ல்",     // -ஆல்
    "\u{0BBF}ல்",     // -இல்
    "\u{0BBF}ன்",     // -இன்
    "\u{0BC1}ம்",     // -உம்
    "\u{0BC8}",       // -ஐ
];

const SANDHI_CONSONANTS: &[&str] = &["க்", "ச்", "த்", "ப்"];

#[inline]
fn is_tamil_combining_sign(c: char) -> bool {
    ('\u{0BBE}'..='\u{0BCD}').contains(&c) || c == '\u{0BD7}'
}

#[inline]
fn is_tamil_char(c: char) -> bool {
    ('\u{0B80}'..='\u{0BFF}').contains(&c)
}

#[wasm_bindgen]
pub fn get_tamil_letter_count(word: &str) -> usize {
    let mut count = 0usize;
    for c in word.chars() {
        if is_tamil_char(c) && !is_tamil_combining_sign(c) {
            count += 1;
        }
    }
    count
}

fn are_phonetically_close(a: char, b: char) -> bool {
    const GROUPS: &[&str] = &[
        "லளழ",
        "நணன",
        "ரற",
        "கசடதபற",
        "அஆ",
        "இஈ",
        "உஊ",
        "எஏ",
        "ஒஓ",
        "\u{0BBF}\u{0BC0}",
        "\u{0BC1}\u{0BC2}",
        "\u{0BC6}\u{0BC7}",
        "\u{0BCA}\u{0BCB}",
    ];
    for g in GROUPS {
        if g.contains(a) && g.contains(b) {
            return true;
        }
    }
    false
}

fn weighted_edit_distance(a: &str, b: &str) -> f64 {
    let ac: Vec<char> = a.chars().collect();
    let bc: Vec<char> = b.chars().collect();
    let la = ac.len();
    let lb = bc.len();
    if la == 0 {
        return lb as f64;
    }
    if lb == 0 {
        return la as f64;
    }

    let mut prev: Vec<f64> = (0..=lb).map(|j| j as f64).collect();
    let mut curr: Vec<f64> = vec![0.0; lb + 1];

    for i in 1..=la {
        let ca = ac[i - 1];
        curr[0] = i as f64;
        for j in 1..=lb {
            let cb = bc[j - 1];
            let sub_cost = if ca == cb {
                0.0
            } else if are_phonetically_close(ca, cb) {
                0.4
            } else {
                1.0
            };
            let ins_cost = if cb == PULLI { 0.45 } else { 1.0 };
            let del_cost = if ca == PULLI { 0.45 } else { 1.0 };
            let d = (prev[j] + del_cost)
                .min(curr[j - 1] + ins_cost)
                .min(prev[j - 1] + sub_cost);
            curr[j] = d;
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[lb]
}

fn similarity_score(a: &str, b: &str) -> f64 {
    let max_len = a.chars().count().max(b.chars().count());
    if max_len == 0 {
        return 1.0;
    }
    let dist = weighted_edit_distance(a, b);
    (1.0 - dist / (max_len as f64)).max(0.0)
}

fn get_trigrams(word: &str) -> Vec<String> {
    let padded: Vec<char> = format!("^{}$", word).chars().collect();
    if padded.len() < 3 {
        return vec![padded.into_iter().collect()];
    }
    padded
        .windows(3)
        .map(|w| w.iter().collect::<String>())
        .collect()
}

fn expand_stem_candidates(stem: &str) -> Vec<String> {
    let mut out = Vec::with_capacity(6);
    out.push(stem.to_string());
    out.push(format!("{}ம்", stem));
    out.push(format!("{}ு", stem));

    if let Some(prefix) = stem.strip_suffix("த்த்") {
        if prefix.chars().count() >= 1 {
            out.push(format!("{}ம்", prefix));
        }
    } else if let Some(prefix) = stem.strip_suffix("த்த") {
        if prefix.chars().count() >= 1 {
            out.push(format!("{}ம்", prefix));
        }
    } else if let Some(prefix) = stem.strip_suffix("த்") {
        if prefix.chars().count() >= 1 {
            out.push(format!("{}ம்", prefix));
            out.push(prefix.to_string());
        }
    }

    if let Some(prefix) = stem.strip_suffix("ய்").or_else(|| stem.strip_suffix("வ்")) {
        out.push(prefix.to_string());
    }
    out
}

#[derive(Serialize)]
struct CheckWordsResult {
    misspelled: Vec<String>,
}

#[derive(Serialize)]
struct SuggestResult {
    suggestions: Vec<String>,
}

#[derive(Serialize)]
struct SearchResult {
    words: Vec<String>,
    total: usize,
    page: usize,
    limit: usize,
}

#[wasm_bindgen]
pub struct TamilDictionaryIndex {
    words_set: HashSet<String>,
    sorted_words: Vec<String>,
    dirty: bool,
    grapheme_len_cache: HashMap<String, usize>,
    trigram_index: HashMap<String, Vec<String>>,
    first_char_index: HashMap<char, Vec<String>>,
}

#[wasm_bindgen]
impl TamilDictionaryIndex {
    #[wasm_bindgen(constructor)]
    pub fn new() -> TamilDictionaryIndex {
        TamilDictionaryIndex {
            words_set: HashSet::new(),
            sorted_words: Vec::new(),
            dirty: false,
            grapheme_len_cache: HashMap::new(),
            trigram_index: HashMap::new(),
            first_char_index: HashMap::new(),
        }
    }

    fn index_word(&mut self, w: String) {
        if self.words_set.contains(&w) {
            return;
        }
        let g_len = get_tamil_letter_count(&w);
        self.grapheme_len_cache.insert(w.clone(), g_len);
        if let Some(first) = w.chars().next() {
            self.first_char_index
                .entry(first)
                .or_default()
                .push(w.clone());
        }
        for tg in get_trigrams(&w) {
            self.trigram_index.entry(tg).or_default().push(w.clone());
        }
        self.words_set.insert(w);
        self.dirty = true;
    }

    fn ensure_sorted(&mut self) {
        if self.dirty {
            let mut list: Vec<String> = self.words_set.iter().cloned().collect();
            list.sort();
            self.sorted_words = list;
            self.dirty = false;
        }
    }

    pub fn init_words(&mut self, words_json: &str) -> usize {
        self.words_set.clear();
        self.sorted_words.clear();
        self.grapheme_len_cache.clear();
        self.trigram_index.clear();
        self.first_char_index.clear();

        if let Ok(words) = serde_json::from_str::<Vec<String>>(words_json) {
            for raw in words {
                let norm: String = raw.nfc().collect::<String>().trim().to_string();
                if !norm.is_empty() {
                    self.index_word(norm);
                }
            }
        }
        self.ensure_sorted();
        self.words_set.len()
    }

    pub fn add_words(&mut self, words_json: &str) -> usize {
        let mut added = 0usize;
        if let Ok(words) = serde_json::from_str::<Vec<String>>(words_json) {
            for raw in words {
                let norm: String = raw.nfc().collect::<String>().trim().to_string();
                if !norm.is_empty() && !self.words_set.contains(&norm) {
                    self.index_word(norm);
                    added += 1;
                }
            }
        }
        added
    }

    pub fn remove_words(&mut self, words_json: &str) -> usize {
        let mut removed = 0usize;
        if let Ok(words) = serde_json::from_str::<Vec<String>>(words_json) {
            for raw in words {
                let norm: String = raw.nfc().collect::<String>().trim().to_string();
                if self.words_set.remove(&norm) {
                    self.grapheme_len_cache.remove(&norm);
                    removed += 1;
                    self.dirty = true;
                }
            }
        }
        removed
    }

    pub fn size(&self) -> usize {
        self.words_set.len()
    }

    fn is_valid_word(&self, word: &str) -> bool {
        let w: String = word.nfc().collect::<String>().trim().to_string();
        if w.is_empty() || w.chars().count() <= 1 {
            return true;
        }
        if self.words_set.contains(&w) {
            return true;
        }

        for sc in SANDHI_CONSONANTS {
            if let Some(base) = w.strip_suffix(sc) {
                if base.chars().count() > 1 && self.words_set.contains(base) {
                    return true;
                }
            }
        }

        for suffix in TAMIL_SUFFIXES {
            if let Some(root) = w.strip_suffix(suffix) {
                if root.chars().count() > 1 {
                    for cand in expand_stem_candidates(root) {
                        if self.words_set.contains(&cand) {
                            return true;
                        }
                    }
                    for sc in SANDHI_CONSONANTS {
                        if let Some(stripped) = root.strip_suffix(sc) {
                            if stripped.chars().count() > 1 && self.words_set.contains(stripped) {
                                return true;
                            }
                        }
                    }
                }
            }
        }

        for vsuf in VOWEL_SIGN_SUFFIXES {
            if let Some(base_cons) = w.strip_suffix(vsuf) {
                if base_cons.chars().count() > 1 {
                    let with_pulli = format!("{}{}", base_cons, PULLI);
                    let mut chars_vec: Vec<char> = base_cons.chars().collect();
                    chars_vec.pop();
                    let dropped_last: String = chars_vec.into_iter().collect();
                    for stem in [with_pulli.as_str(), dropped_last.as_str(), base_cons] {
                        if !stem.is_empty() {
                            for cand in expand_stem_candidates(stem) {
                                if self.words_set.contains(&cand) {
                                    return true;
                                }
                            }
                        }
                    }
                }
            }
        }

        // FST Morphological parse fallback (handles multi-suffix agglutination & irregular verbs)
        let fst_res = morph_fst::analyze_tamil_morphology(&w, Some(&self.words_set));
        if let Some(best) = fst_res.best {
            if best.in_dictionary {
                return true;
            }
        }

        false
    }

    pub fn analyze_morphology(&self, word: &str) -> String {
        let res = morph_fst::analyze_tamil_morphology(word, Some(&self.words_set));
        serde_json::to_string(&res).unwrap_or_else(|_| "{\"word\":\"\",\"best\":null,\"candidates\":[]}".into())
    }

    pub fn batch_analyze_morphology(&self, words_json: &str) -> String {
        if let Ok(words) = serde_json::from_str::<Vec<String>>(words_json) {
            let results: Vec<morph_fst::MorphAnalysisResponse> = words
                .iter()
                .map(|w| morph_fst::analyze_tamil_morphology(w, Some(&self.words_set)))
                .collect();
            return serde_json::to_string(&results).unwrap_or_else(|_| "[]".into());
        }
        "[]".into()
    }

    pub fn evaluate_sandhi_with_context(
        &self,
        prev_word: &str,
        next_word: &str,
        custom_rules_json: &str,
    ) -> String {
        evaluate_sandhi_with_context_internal(
            prev_word,
            next_word,
            custom_rules_json,
            Some(&self.words_set),
        )
    }

    pub fn check_sentence_grammar(&self, sentence: &str, custom_rules_json: &str) -> String {
        check_sentence_grammar_internal(sentence, custom_rules_json, Some(&self.words_set))
    }

    pub fn check_words(&self, words_json: &str) -> String {
        let mut misspelled = Vec::new();
        let mut seen = HashSet::new();
        if let Ok(words) = serde_json::from_str::<Vec<String>>(words_json) {
            for raw in words {
                let norm: String = raw.nfc().collect::<String>().trim().to_string();
                if norm.is_empty() || !seen.insert(norm.clone()) {
                    continue;
                }
                if !self.is_valid_word(&norm) {
                    misspelled.push(norm);
                }
            }
        }
        serde_json::to_string(&CheckWordsResult { misspelled }).unwrap_or_else(|_| "{\"misspelled\":[]}".into())
    }

    pub fn suggest(&self, word: &str, limit: usize) -> String {
        let query: String = word.nfc().collect::<String>().trim().to_string();
        if query.is_empty() {
            return "{\"suggestions\":[]}".into();
        }
        let q_len = query.chars().count();
        let q_g_len = get_tamil_letter_count(&query);
        let mut candidates: HashSet<String> = HashSet::new();

        // 1. Trigram candidate retrieval
        let mut tg_counts: HashMap<&str, usize> = HashMap::new();
        for tg in get_trigrams(&query) {
            if let Some(bucket) = self.trigram_index.get(&tg) {
                for w in bucket {
                    if self.words_set.contains(w) {
                        let w_len = w.chars().count();
                        if w_len.abs_diff(q_len) <= 4 {
                            *tg_counts.entry(w.as_str()).or_insert(0) += 1;
                        }
                    }
                }
            }
        }
        if !tg_counts.is_empty() {
            let mut ranked: Vec<(&str, usize)> = tg_counts.into_iter().collect();
            ranked.sort_by(|a, b| b.1.cmp(&a.1));
            for (w, _) in ranked.into_iter().take(250) {
                candidates.insert(w.to_string());
            }
        }

        // 2. Short-word fallback
        if q_g_len <= 2 {
            if let Some(first) = query.chars().next() {
                if let Some(bucket) = self.first_char_index.get(&first) {
                    for w in bucket {
                        if self.words_set.contains(w)
                            && *self.grapheme_len_cache.get(w).unwrap_or(&99) <= 3
                        {
                            candidates.insert(w.clone());
                        }
                    }
                }
            }
        }

        // 3. Suffix & sandhi variants
        for suffix in TAMIL_SUFFIXES {
            if let Some(root) = query.strip_suffix(suffix) {
                if root.chars().count() > 1 {
                    if self.words_set.contains(root) {
                        candidates.insert(root.to_string());
                    }
                    let am = format!("{}ம்", root);
                    if self.words_set.contains(&am) {
                        candidates.insert(am);
                    }
                }
            }
        }
        for sc in SANDHI_CONSONANTS {
            if let Some(stripped) = query.strip_suffix(sc) {
                if self.words_set.contains(stripped) {
                    candidates.insert(stripped.to_string());
                }
            }
            let cand = format!("{}{}", query, sc);
            if self.words_set.contains(&cand) {
                candidates.insert(cand);
            }
        }

        let min_sim = if q_g_len <= 2 { 0.45 } else { 0.68 };
        let mut scored: Vec<(f64, String)> = Vec::new();
        for w in candidates {
            if w == query {
                continue;
            }
            let sim = similarity_score(&query, &w);
            if sim >= min_sim {
                scored.push((sim, w));
            }
        }
        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.1.cmp(&b.1))
        });

        let suggestions: Vec<String> = scored.into_iter().take(limit).map(|(_, w)| w).collect();
        serde_json::to_string(&SuggestResult { suggestions }).unwrap_or_else(|_| "{\"suggestions\":[]}".into())
    }

    pub fn search(
        &mut self,
        query: &str,
        page: usize,
        limit: usize,
        match_case: bool,
        match_whole_word: bool,
    ) -> String {
        self.ensure_sorted();
        let q = query.nfc().collect::<String>().trim().to_string();

        // Parse *N / *N+ / *N= / prefix*N
        let mut length_filter: Option<(String, usize, bool)> = None;
        if let Some(star_pos) = q.rfind('*') {
            let prefix = q[..star_pos].trim().to_string();
            let rest = &q[star_pos + 1..];
            let (digits_str, modifier) = if let Some(d) = rest.strip_suffix('+') {
                (d, Some('+'))
            } else if let Some(d) = rest.strip_suffix('=') {
                (d, Some('='))
            } else {
                (rest, None)
            };
            if !digits_str.is_empty() && digits_str.chars().all(|c| c.is_ascii_digit()) {
                if let Ok(req_len) = digits_str.parse::<usize>() {
                    let is_at_least = match modifier {
                        Some('+') => true,
                        Some('=') => false,
                        _ => req_len >= 7,
                    };
                    length_filter = Some((prefix, req_len, is_at_least));
                }
            }
        }

        let filtered: Vec<String> = if let Some((prefix, req_len, is_at_least)) = length_filter {
            let prefix_cmp = if match_case { prefix.clone() } else { prefix.to_lowercase() };
            self.sorted_words
                .iter()
                .filter(|w| {
                    if !prefix_cmp.is_empty() {
                        let hay = if match_case { (*w).clone() } else { w.to_lowercase() };
                        if !hay.contains(&prefix_cmp) {
                            return false;
                        }
                    }
                    let gl = *self.grapheme_len_cache.get(*w).unwrap_or(&0);
                    if is_at_least { gl >= req_len } else { gl == req_len }
                })
                .cloned()
                .collect()
        } else if !q.is_empty() {
            let q_cmp = if match_case { q.clone() } else { q.to_lowercase() };
            self.sorted_words
                .iter()
                .filter(|w| {
                    let hay = if match_case { (*w).clone() } else { w.to_lowercase() };
                    if match_whole_word {
                        hay == q_cmp
                    } else {
                        hay.contains(&q_cmp)
                    }
                })
                .cloned()
                .collect()
        } else {
            self.sorted_words.clone()
        };

        let total = filtered.len();
        let p = page.max(1);
        let lim = limit.max(1);
        let start = (p - 1) * lim;
        let words: Vec<String> = filtered.into_iter().skip(start).take(lim).collect();
        serde_json::to_string(&SearchResult {
            words,
            total,
            page: p,
            limit: lim,
        })
        .unwrap_or_else(|_| "{\"words\":[],\"total\":0,\"page\":1,\"limit\":100}".into())
    }
}

// ============================================================================
// Sandhi & Marabu Grammar Engine (WASM)
// ============================================================================

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomSandhiRuleInput {
    preceding_word: String,
    succeeding_word: String,
    behavior: String,
    #[serde(default)]
    reason: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SandhiCheckOutput {
    pub decision: String, // "migum" | "migathu" | "marabu" | "agreement" | "none"
    pub rule_id: String,
    pub rule_title: String,
    pub explanation: String,
    pub reason: String,
    pub source_reference: String,
    pub example: String,
    pub suggestion: String,
    pub prev_grammar_tag: String,
    pub next_grammar_tag: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SentenceGrammarIssue {
    pub index: usize,
    pub word: String,
    pub next_word: String,
    pub decision: String,
    pub rule_id: String,
    pub rule_title: String,
    pub reason: String,
    pub source_reference: String,
    pub example: String,
    pub suggestion: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SentenceGrammarResult {
    pub sentence: String,
    pub tokens: Vec<String>,
    pub issues: Vec<SentenceGrammarIssue>,
    pub morphologies: Vec<morph_fst::MorphAnalysisResponse>,
    pub grammar_profiles: Vec<morph_fst::WordGrammarProfile>,
    pub corrected_sentence: String,
}

const SUTTU_VINA_MIGUM: &[&str] = &[
    "அ", "இ", "உ", "எ", "அந்த", "இந்த", "உந்த", "எந்த",
    "அப்படி", "இப்படி", "எப்படி", "அங்கு", "இங்கு", "எங்கு",
    "ஆங்கு", "ஈங்கு", "யாங்கு", "ஆண்டு", "ஈண்டு", "யாண்டு",
    "அத்துணை", "இத்துணை", "எத்துணை",
];

const SUTTU_MIGAATHU: &[&str] = &[
    "அது", "இது", "உது", "எது", "யாது", "அஃது", "இஃது",
    "அவை", "இவை", "எவை", "யாவை", "அங்கே", "இங்கே", "எங்கே",
    "அத்தனை", "இத்தனை", "எத்தனை", "அவ்வளவு", "இவ்வளவு", "எவ்வளவு",
    "அத்தகைய", "இத்தகைய", "எத்தகைய", "அவ்வாறு", "இவ்வாறு", "எவ்வாறு",
    "அப்போது", "இப்போது", "எப்போது", "அன்று", "இன்று", "என்று", "ஒவ்வொரு",
];

const SPECIAL_MIGUM: &[&str] = &[
    "இனி", "தனி", "மற்ற", "மற்றை", "மற்று", "பொது", "நடு", "முழு", "திரு", "புது",
    "பசு", "பழ", "அரை", "பாதி", "சிறப்பு", "கடைசி", "சின்ன", "அடுத்த",
    "என", "ஆக", "மிக", "இன்றி", "அன்றி", "பற்றி", "போல", "முன்னர்", "பின்னர்",
    "கடு", "விள", "இரா", "தாரா", "ஆமா", "சால", "தவ", "கழி",
];

const MAKARAM_KETTA: &[&str] = &[
    "மர", "வட்ட", "பழ", "குள", "நில", "இலக்கிய", "வாக்கிய", "முக்கிய",
    "ஐக்கிய", "ஆரோக்கிய", "பாக்கிய", "எல்லா", "பண", "குண", "தள", "கால", "மன",
    "மத", "சமூக", "நகர", "வணிக", "அழக", "பயண", "தங்க", "வண்ண",
    "புத்தக", "பாட", "நாடக", "சிற்ப", "ஓவிய", "காவிய", "கணித", "சரித்திர",
    "விஞ்ஞான", "தர்ம", "அற", "ஞான", "வேத", "தேச", "குடும்ப", "சங்க",
];

const ADHIKA_MIGAATHU: &[&str] = &["அதிக"];

const EN_MIGUM: &[&str] = &["எட்டு", "பத்து"];
const EN_MIGAATHU: &[&str] = &[
    "ஒன்று", "இரண்டு", "மூன்று", "நான்கு", "ஐந்து", "ஆறு", "ஏழு", "ஒன்பது",
    "நூறு", "ஆயிரம்", "கோடி", "ஒரு", "ஓர்", "இரு", "ஈர்", "அறு", "எழு",
    "பல", "சில", "ஒரே",
];
const DIRECTIONAL_NOUNS: &[&str] = &["கிழக்கு", "மேற்கு", "வடக்கு", "தெற்கு"];
const TAMIL_MONTHS: &[&str] = &[
    "சித்திரை", "வைகாசி", "ஆனி", "ஆடி", "ஆவணி", "புரட்டாசி",
    "ஐப்பசி", "கார்த்திகை", "மார்கழி", "தை", "மாசி", "பங்குனி",
];

fn initial_sandhi_consonant(next_word: &str) -> Option<&'static str> {
    let mut chars = next_word.chars();
    let first = chars.next()?;
    let second = chars.next();
    if second == Some(PULLI) {
        return None; // Bare consonant, not uyirmey
    }
    match first {
        'க' => Some("க்"),
        'ச' => Some("ச்"),
        'த' => Some("த்"),
        'ப' => Some("ப்"),
        _ => None,
    }
}

fn check_marabu_word(word: &str) -> Option<(&'static str, &'static str, &'static str)> {
    match word {
        "சுவற்றில்" => Some(("சுவரில்", "'சுவர் + இல்' என்பது 'சுவரில்' எனப் புணரும்; 'சுவற்றில்' என்பது வழூஉச்சொல்.", "சுவரில் எழுதாதே")),
        "முயர்ச்சி" => Some(("முயற்சி", "'முயற்சி' என்பதே இலக்கணச் சரியான வடிவம்.", "விடாமுயற்சி வெற்றி தரும்")),
        "விடாமுயர்ச்சி" => Some(("விடாமுயற்சி", "'விடாமுயற்சி' என்பதே இலக்கணச் சரியான வடிவம்.", "விடாமுயற்சி வெற்றி தரும்")),
        "பதட்டம்" => Some(("பதற்றம்", "'பதற்றம்' என்பதே சரியான தமிழ் வடிவம்.", "பதற்றம் வேண்டாம்")),
        "உத்திரவு" => Some(("உத்தரவு", "'உத்தரவு' என்பதே சரியான எழுத்து வடிவம்.", "அரசு உத்தரவு")),
        "சிலவு" => Some(("செலவு", "'செலவு' என்பதே சரியான இலக்கண வடிவம்.", "வரவு செலவு")),
        "அருகாமையில்" => Some(("அருகில்", "'அருகாமை' என்றால் 'அருகில் இல்லாமை'; 'அருகில்' என்பதே சரி.", "பள்ளியின் அருகில்")),
        "அருகாமை" => Some(("அருகு", "'அருகாமை' என்றால் 'அருகில் இல்லாமை'; 'அருகு' என்பதே சரி.", "வீட்டின் அருகு")),
        "கோடாலி" => Some(("கோடரி", "'கோடரி' என்பதே இலக்கணச் சரியான சொல்.", "கோடரி கொண்டு வெட்டினான்")),
        "தலகாணி" => Some(("தலையணை", "'தலையணை' என்பதே சரியான தமிழ் வடிவம்.", "பஞ்சுத் தலையணை")),
        "கத்திரிக்காய்" => Some(("கத்தரிக்காய்", "'கத்தரிக்காய்' என்பதே சரியான எழுத்து வடிவம்.", "கத்தரிக்காய் கூட்டு")),
        "வாழக்காய்" => Some(("வாழைக்காய்", "'வாழைக்காய்' என்பதே சரியான எழுத்து வடிவம்.", "வாழைக்காய் வறுவல்")),
        "நஞ்சை" => Some(("நன்செய்", "'நன்செய்' என்பதே இலக்கணச் சரியான வடிவம்.", "நன்செய் நிலம்")),
        "புஞ்சை" => Some(("புன்செய்", "'புன்செய்' என்பதே இலக்கணச் சரியான வடிவம்.", "புன்செய் பயிர்")),
        "தாவாரம்" => Some(("தாழ்வாரம்", "'தாழ்வாரம்' என்பதே சரியான தமிழ் வடிவம்.", "வீட்டுத் தாழ்வாரம்")),
        _ => None,
    }
}

fn check_dannagaram_word(word: &str) -> Option<(String, &'static str, &'static str)> {
    // டகர வர்க்க எழுத்துக்கள் (ட, டா, டி, டீ, டு, டூ, டெ, டே, டை, டொ, டோ, டௌ) முன் 'ண்' மட்டுமே வரும்; 'ன்' வராது.
    if !word.contains("ன்ட") {
        return None;
    }
    const LOANWORDS: &[&str] = &[
        "இன்டர்நெட்", "இன்டர்வியூ", "பிரின்டர்", "சென்டர்", "கமென்ட்",
        "கன்டெய்னர்", "கன்டென்ட்", "சிலின்டர்", "பென்டிரைவ்", "டென்ட்", "என்டர்",
    ];
    if LOANWORDS.contains(&word) {
        return None;
    }
    let fixed = word.replace("ன்ட", "ண்ட");
    if fixed == word {
        return None;
    }
    Some((
        fixed,
        "தமிழ் இலக்கணப் (மயங்கொலி மற்றும் புணர்ச்சி) விதிப்படி, டகர வர்க்க எழுத்துக்களான ட, டா, டி, டீ, டு, டூ, டெ, டே, டை, டொ, டோ, டௌ ஆகியவற்றிற்கு முன்னால் எப்போதும் மூச்சுச் சுழியான டண்ணகரம் (ண்) மட்டுமே வரும்; ரன்னகரம் (ன்) வராது.",
        "மாட்டிக்கொண்டேன் (சரி) / மாட்டிக்கொன்டேன் (தவறு), கண்டேன், உண்டேன், நண்டு, வண்டு, தொண்டை",
    ))
}

fn expected_png_for_subject(agr: &str) -> (&'static str, &'static str) {
    match agr {
        "1s" => ("ேன்", "நான் படித்தேன்"),
        "1p" => ("ோம்", "நாம் படித்தோம்"),
        "2s" => ("ஆய்", "நீ படித்தாய்"),
        "2p" => ("ீர்கள்", "நீங்கள் படித்தீர்கள்"),
        "3ms" => ("ான்", "அவன் படித்தான்"),
        "3fs" => ("ாள்", "அவள் படித்தாள்"),
        "3hp" => ("ார்கள்", "அவர்கள் படித்தார்கள்"),
        "3ns" => ("து", "அது வந்தது"),
        "3np" => ("ன", "அவை வந்தன"),
        _ => ("", ""),
    }
}

fn suggest_verb_agreement_fix(verb_word: &str, expected_agr: &str) -> String {
    const ENDINGS: &[&str] = &[
        "கிறார்கள்", "கின்றன", "கிறேன்", "கிறோம்", "கிறாய்", "கிறீர்கள்",
        "கிறான்", "கிறாள்", "கிறார்", "கிறது",
        "ார்கள்", "ீர்கள்", "ேன்", "ோம்", "ாய்", "ீர்", "ான்", "ாள்", "ார்",
    ];
    let present_ending = |agr: &str| -> Option<&'static str> {
        match agr {
            "1s" => Some("கிறேன்"),
            "1p" => Some("கிறோம்"),
            "2s" => Some("கிறாய்"),
            "2p" => Some("கிறீர்கள்"),
            "3ms" => Some("கிறான்"),
            "3fs" => Some("கிறாள்"),
            "3hp" => Some("கிறார்கள்"),
            "3ns" => Some("கிறது"),
            "3np" => Some("கின்றன"),
            _ => None,
        }
    };
    let other_ending = |agr: &str| -> Option<&'static str> {
        match agr {
            "1s" => Some("ேன்"),
            "1p" => Some("ோம்"),
            "2s" => Some("ாய்"),
            "2p" => Some("ீர்கள்"),
            "3ms" => Some("ான்"),
            "3fs" => Some("ாள்"),
            "3hp" => Some("ார்கள்"),
            "3ns" => Some("து"),
            "3np" => Some("ன"),
            _ => None,
        }
    };
    for end in ENDINGS {
        if let Some(stem) = verb_word.strip_suffix(end) {
            if end.starts_with("கிற") || end.starts_with("கின்") {
                if let Some(rep) = present_ending(expected_agr) {
                    return format!("{}{}", stem, rep);
                }
            } else if let Some(rep) = other_ending(expected_agr) {
                return format!("{}{}", stem, rep);
            }
        }
    }
    String::new()
}

pub fn evaluate_sandhi_with_context_internal(
    prev_word: &str,
    next_word: &str,
    custom_rules_json: &str,
    dict_opt: Option<&HashSet<String>>,
) -> String {
    let prev = prev_word.nfc().collect::<String>().trim().to_string();
    let next = next_word.nfc().collect::<String>().trim().to_string();
    if prev.is_empty() || next.is_empty() {
        return "null".into();
    }

    if let Some((sugg, reason, example)) = check_marabu_word(&prev) {
        return serde_json::to_string(&SandhiCheckOutput {
            decision: "marabu".into(),
            rule_id: "marabu_vazhuu".into(),
            rule_title: "மரபுப் பிழை / வழூஉச்சொல் திருத்தம்".into(),
            explanation: reason.into(),
            reason: reason.into(),
            source_reference: "தொல்காப்பியம் மரபியல்".into(),
            example: example.into(),
            suggestion: sugg.into(),
            prev_grammar_tag: "marabu_vazhuu".into(),
            next_grammar_tag: String::new(),
        })
        .unwrap_or_else(|_| "null".into());
    }

    if let Some((sugg, reason, example)) = check_dannagaram_word(&prev) {
        return serde_json::to_string(&SandhiCheckOutput {
            decision: "marabu".into(),
            rule_id: "mayangoli_dannagaram".into(),
            rule_title: "மயங்கொலி மற்றும் புணர்ச்சி விதி — டண்ணகரம் (ண் + ட)".into(),
            explanation: reason.into(),
            reason: reason.into(),
            source_reference: "தமிழ் இலக்கணம் (மயங்கொலி மற்றும் புணர்ச்சி)".into(),
            example: example.into(),
            suggestion: sugg,
            prev_grammar_tag: "mayangoli_dannagaram".into(),
            next_grammar_tag: String::new(),
        })
        .unwrap_or_else(|_| "null".into());
    }

    if morph_fst::is_literary_title_or_author(&prev, "", &next)
        || morph_fst::is_literary_title_or_author(&next, &prev, "")
    {
        return serde_json::to_string(&SandhiCheckOutput {
            decision: "none".into(),
            rule_id: "literary_author_skip".into(),
            rule_title: "கவிதை, கதை, நூல் & ஆசிரியர் பெயர்கள் — ஒற்றுப்பிழை தவிர்ப்பு".into(),
            explanation: "நூல்/கவிதை/கதைத் தலைப்பு அல்லது ஆசிரியர் பெயர் என்பதால் சந்திப் பிழை தவிர்க்கப்பட்டது.".into(),
            reason: "நூல்/கவிதை/கதைத் தலைப்பு அல்லது ஆசிரியர் பெயர் என்பதால் சந்திப் பிழை தவிர்க்கப்பட்டது.".into(),
            source_reference: "இலக்கிய மரபு".into(),
            example: "பாரதியார் கவிதை, 'பொன்னியின் செல்வன்' என்ற நூல்".into(),
            suggestion: String::new(),
            prev_grammar_tag: "literary_or_author".into(),
            next_grammar_tag: "literary_or_author".into(),
        })
        .unwrap_or_else(|_| "null".into());
    }

    let Some(sandhi_c) = initial_sandhi_consonant(&next) else {
        return "null".into();
    };

    let (base_prev, has_attached) = if let Some(b) = prev.strip_suffix(sandhi_c) {
        if b.chars().count() > 1 {
            (b.to_string(), true)
        } else {
            (prev.clone(), false)
        }
    } else {
        (prev.clone(), false)
    };

    let next_profile = morph_fst::classify_word_grammar(&next, dict_opt);
    let next_tag = next_profile.grammar_tag.clone();

    // 1. Custom Sandhi Rules
    if !custom_rules_json.is_empty() && custom_rules_json != "[]" {
        if let Ok(rules) = serde_json::from_str::<Vec<CustomSandhiRuleInput>>(custom_rules_json) {
            for r in rules {
                if base_prev == r.preceding_word
                    && (r.succeeding_word == "*" || next.starts_with(&r.succeeding_word))
                {
                    let is_double = r.behavior == "double";
                    let sugg = if is_double && !has_attached {
                        format!("{}{}", base_prev, sandhi_c)
                    } else if !is_double && has_attached {
                        base_prev.clone()
                    } else {
                        String::new()
                    };
                    let reason_str = if r.reason.is_empty() {
                        format!("'{}' + '{}' தனிப்பயன் சந்தி விதி.", base_prev, next)
                    } else {
                        r.reason
                    };
                    return serde_json::to_string(&SandhiCheckOutput {
                        decision: if is_double { "migum" } else { "migathu" }.into(),
                        rule_id: "custom_sandhi".into(),
                        rule_title: if is_double {
                            "தனிப்பயன் சந்தி விதி (மிகும்)"
                        } else {
                            "தனிப்பயன் சந்தி விதி (மிகாது)"
                        }
                        .into(),
                        explanation: reason_str.clone(),
                        reason: reason_str,
                        source_reference: "தனிப்பயன் விதி".into(),
                        example: if is_double {
                            format!("{}{} {}", base_prev, sandhi_c, next)
                        } else {
                            format!("{} {}", base_prev, next)
                        },
                        suggestion: sugg,
                        prev_grammar_tag: "custom".into(),
                        next_grammar_tag: next_tag,
                    })
                    .unwrap_or_else(|_| "null".into());
                }
            }
        }
    }

    // Helper to build output
    let build = |decision: &str,
                 rule_id: &str,
                 title: &str,
                 exp: String,
                 src: &str,
                 ex: &str,
                 prev_tag: &str|
     -> String {
        let expected_sandhi = if sandhi_c.ends_with(PULLI) {
            sandhi_c.to_string()
        } else {
            format!("{}{}", sandhi_c, PULLI)
        };
        let sandhi_with_pulli = &expected_sandhi;
        let sugg = if decision == "migum" {
            if !has_attached || !prev.ends_with(&expected_sandhi) {
                format!("{}{}", base_prev, sandhi_with_pulli)
            } else {
                String::new()
            }
        } else if decision == "migathu" && has_attached {
            base_prev.clone()
        } else {
            String::new()
        };
        let sugg = if sugg == prev { String::new() } else { sugg };
        serde_json::to_string(&SandhiCheckOutput {
            decision: decision.into(),
            rule_id: rule_id.into(),
            rule_title: title.into(),
            explanation: exp.clone(),
            reason: exp,
            source_reference: src.into(),
            example: ex.into(),
            suggestion: sugg,
            prev_grammar_tag: prev_tag.into(),
            next_grammar_tag: next_tag.clone(),
        })
        .unwrap_or_else(|_| "null".into())
    };

    // Phase 11 Sync: Next-word particle exceptions (போன்றவை, போன்ற, போல, முதலியவை, பற்றி, குறித்து)
    if matches!(
        next.as_str(),
        "போன்ற" | "போன்றவை" | "போன்றவற்றை" | "போல" | "முதலியவை" | "ஆகியவை" | "பற்றி" | "குறித்து" | "தொடர்பாக" | "என்று"
    ) {
        return build(
            "migathu",
            "next_idaichol_migaathu",
            "பின்வரும் இடைச்சொல் / சொல்லுருபு (வல்லினம் மிகா இடம்)",
            format!("'{}' என்ற சொல்லைத் தொடர்ந்து '{}' வரும்போது வல்லினம் மிகாது.", base_prev, next),
            "நன்னூல் 166",
            "பாவை விளக்கு போன்றவை, கல்வி பற்றிப் பேசினார்",
            "next_idaichol",
        );
    }

    // Phase 11 Sync: Base nominative '-ஐ' nouns (பறவை, கட்டுரை, கதை, மலை...), time adverbs (நேற்று, இன்று...), and base '-க்கு' nouns (விளக்கு)
    if matches!(
        base_prev.as_str(),
        "பறவை" | "கட்டுரை" | "கதை" | "மலை" | "கலை" | "தலை" | "வலை" | "சிலை" | "நிலை" | "இலை" | "மழை" | "விளக்கு"
            | "நேற்று" | "இன்று" | "அன்று" | "இப்போது" | "அப்போது" | "எப்போது" | "முன்பு" | "பின்பு"
    ) {
        return build(
            "migathu",
            "idaichol_migaathu",
            "பெயர்ச்சொல் / கால இடைச்சொல் (வல்லினம் மிகா இடம்)",
            format!("'{}' என்ற சொல்லின் பின் வல்லினம் மிகாது.", base_prev),
            "நன்னூல் 166",
            "பறவை பறந்தது, நேற்று வந்தான்",
            "base_noun_or_time_adverb",
        );
    }

    // Phase 11 Sync: Negative peyarecham (-ஆத) does not double (வராத துன்பம் -> வராதத் துன்பம் error)
    if base_prev.ends_with("ஆத") || base_prev.ends_with("ாத") {
        return build(
            "migathu",
            "peyarecham_migaathu",
            "எதிர்மறைப் பெயரெச்சம் (-ஆத — வல்லினம் மிகா இடம்)",
            format!("ஈறுகெடாத எதிர்மறைப் பெயரெச்சம் ('{}') அடுத்து வல்லினம் மிகாது.", base_prev),
            "நன்னூல் 166",
            "வராத துன்பம், செய்யாத செயல்",
            "negative_peyarecham",
        );
    }

    // Phase 11 Sync: உணவுப் பழக்கம் (thogai_migum)
    if base_prev == "உணவு" && next.starts_with("பழக்க") {
        return build(
            "migum",
            "thogai_migum",
            "நான்காம் வேற்றுமைத் தொகை / பண்புத்தொகை (வல்லினம் மிகும்)",
            "'உணவு + பழக்கம்' என்பது 'உணவுப் பழக்கம்' என வல்லினம் மிகும்.".into(),
            "நன்னூல் 165",
            "நல்ல உணவுப் பழக்கம்",
            "thogai_migum",
        );
    }

    if SUTTU_MIGAATHU.contains(&base_prev.as_str()) {
        return build(
            "migathu",
            "suttu_pronoun_migaathu",
            "சுட்டு / வினாச் சொல் (வல்லினம் மிகா இடம்)",
            format!("'{}' என்ற சுட்டு/வினாச் சொல்லின் பின் வல்லினம் மிகாது.", base_prev),
            "நன்னூல் 166",
            "அது கண்டேன், எத்தனை பழம்",
            "suttu_vina_pronoun",
        );
    }

    if EN_MIGAATHU.contains(&base_prev.as_str()) {
        return build(
            "migathu",
            "en_migaathu",
            "எண்ணுப்பெயர் (வல்லினம் மிகா இடம்)",
            format!("'எட்டு', 'பத்து' தவிர்த்த '{}' எண்ணுப்பெயரின் பின் வல்லினம் மிகாது.", base_prev),
            "நன்னூல் 166",
            "இரண்டு புத்தகம், பல கதைகள்",
            "ennuppeyar",
        );
    }

    if SUTTU_VINA_MIGUM.contains(&base_prev.as_str()) {
        return build(
            "migum",
            "suttu_vina_migum",
            "சுட்டு / வினா விதி (வல்லினம் மிகும்)",
            format!("'{}' என்ற சுட்டு/வினாச் சொல்லின் பின் வல்லினம் ({}) மிகும்.", base_prev, sandhi_c),
            "நன்னூல் 165",
            "அந்தப் பையன், எப்படிச் செய்தாய்",
            "suttu_vina_adj",
        );
    }

    if EN_MIGUM.contains(&base_prev.as_str()) {
        return build(
            "migum",
            "en_migum",
            "எண்ணுப்பெயர் விதி (எட்டு, பத்து — வல்லினம் மிகும்)",
            format!("'{}' என்ற எண்ணுப்பெயரின் பின் வல்லினம் ({}) மிகும்.", base_prev, sandhi_c),
            "தொல்காப்பியம் / நன்னூல் 165",
            "எட்டுத் தொகை, பத்துப் பாட்டு",
            "ennuppeyar_8_10",
        );
    }

    if DIRECTIONAL_NOUNS.contains(&base_prev.as_str()) {
        return build(
            "migum",
            "van_thodar_migum",
            "திசைப்பெயர் / வன்தொடர்க் குற்றியலுகரம் (வல்லினம் மிகும்)",
            format!("'{}' என்ற திசைப்பெயரின் பின் வல்லினம் ({}) மிகும்.", base_prev, sandhi_c),
            "தொல்காப்பியம் / நன்னூல் 165",
            "கிழக்குப் பக்கம், மேற்குத் தொடர்ச்சி",
            "directional_noun",
        );
    }

    if SPECIAL_MIGUM.contains(&base_prev.as_str()) || TAMIL_MONTHS.contains(&base_prev.as_str()) {
        return build(
            "migum",
            "uri_idaichol_migum",
            "சிறப்புச் சொல் / உரிச்சொல் / தமிழ் மாதம் (வல்லினம் மிகும்)",
            format!("'{}' என்ற சொல்லின் பின் வல்லினம் ({}) மிகும்.", base_prev, sandhi_c),
            "நன்னூல் 165",
            "தனித் தமிழ், சாலச் சிறந்தது, சித்திரைத் திருவிழா",
            "special_or_month",
        );
    }

    if ADHIKA_MIGAATHU.contains(&base_prev.as_str()) {
        return build(
            "migathu",
            "adhika_exception_migathu",
            "குறிப்புப் பெயரெச்சம் — 'அதிக' (வல்லினம் மிகா இடம்)",
            "'அதிக' என்ற சொல்லின் பின் வல்லினம் மிகாது (எ.கா: அதிக பலம், அதிக பிரயாசம்).".into(),
            "தமிழ் வழக்கு / விவிலியப் பொதுவழக்கு",
            "அதிக பலம், அதிக பிரயாசம்",
            "adhika_exception",
        );
    }

    if MAKARAM_KETTA.contains(&base_prev.as_str()) {
        return build(
            "migum",
            "makaram_ketta_migum",
            "மகர ஈறு கெட்டு வல்லினம் மிகுதல்",
            format!("'{}ம்' மகரம் கெட்டு வல்லினம் ({}) மிகும்.", base_prev, sandhi_c),
            "தொல்காப்பியம் புள்ளிமயங்கியல் / நன்னூல் 219",
            "மரப் பெட்டி, புத்தகப் பை, இலக்கியச் சுவை",
            "makaram_ketta",
        );
    }

    // 2. Context-aware FST State-Machine Transducer evaluation
    let prev_profile = morph_fst::classify_word_grammar(&base_prev, dict_opt);
    if prev_profile.sandhi_expectation == "migum" || prev_profile.sandhi_expectation == "migathu" {
        return build(
            &prev_profile.sandhi_expectation,
            &prev_profile.rule_id,
            &prev_profile.rule_title,
            prev_profile.reason,
            &prev_profile.source_reference,
            &prev_profile.example,
            &prev_profile.grammar_tag,
        );
    }

    // 3. Consonant-ending (மெய்யீறு) cannot take doubled vallinam (except ய்/ர்/ழ்)
    if base_prev.ends_with(PULLI)
        && !base_prev.ends_with("ய்")
        && !base_prev.ends_with("ர்")
        && !base_prev.ends_with("ழ்")
    {
        return build(
            "migathu",
            "meyyeeru_migaathu",
            "மெய்யீற்றுச் சொல் (வல்லினம் மிகா இடம்)",
            format!("'{}' மெய்யெழுத்தில் முடிவதால் அடுத்த வல்லினம் ({}) மிகாது.", base_prev, sandhi_c),
            "நன்னூல் 166",
            "மரம் பெரியது, அவன் சென்றான்",
            "meyyeeru",
        );
    }

    "null".into()
}

pub fn check_sentence_grammar_internal(
    sentence: &str,
    custom_rules_json: &str,
    dict_opt: Option<&HashSet<String>>,
) -> String {
    let norm_sentence = sentence.nfc().collect::<String>();
    let unstripped_tokens: Vec<String> = norm_sentence
        .split_whitespace()
        .map(|s| s.to_string())
        .filter(|s| !s.trim_matches(|c: char| ".,!?;:'\"()[]{}“”‘’".contains(c)).is_empty())
        .collect();
    let raw_tokens: Vec<String> = unstripped_tokens
        .iter()
        .map(|s| s.trim_matches(|c: char| ".,!?;:'\"()[]{}“”‘’".contains(c)).to_string())
        .collect();

    if raw_tokens.is_empty() {
        return serde_json::to_string(&SentenceGrammarResult {
            sentence: norm_sentence,
            tokens: vec![],
            issues: vec![],
            morphologies: vec![],
            grammar_profiles: vec![],
            corrected_sentence: String::new(),
        })
        .unwrap_or_else(|_| "{}".into());
    }

    let morphologies: Vec<morph_fst::MorphAnalysisResponse> = raw_tokens
        .iter()
        .map(|t| morph_fst::analyze_tamil_morphology(t, dict_opt))
        .collect();

    let grammar_profiles: Vec<morph_fst::WordGrammarProfile> = raw_tokens
        .iter()
        .map(|t| morph_fst::classify_word_grammar(t, dict_opt))
        .collect();

    let mut issues: Vec<SentenceGrammarIssue> = Vec::new();
    let mut corrected_tokens = raw_tokens.clone();

    // 1. Word-level Marabu checks (including final token)
    for (i, tok) in raw_tokens.iter().enumerate() {
        if let Some((sugg, reason, example)) = check_marabu_word(tok) {
            issues.push(SentenceGrammarIssue {
                index: i,
                word: tok.clone(),
                next_word: raw_tokens.get(i + 1).cloned().unwrap_or_default(),
                decision: "marabu".into(),
                rule_id: "marabu_vazhuu".into(),
                rule_title: "மரபுப் பிழை / வழூஉச்சொல் திருத்தம்".into(),
                reason: reason.into(),
                source_reference: "தொல்காப்பியம் மரபியல்".into(),
                example: example.into(),
                suggestion: sugg.into(),
            });
            corrected_tokens[i] = sugg.into();
        }
    }

    // 2. Pairwise Sandhi + FST Context Checks + Uyir-Mey (ஒரு/ஓர், அது/அஃது)
    for i in 0..raw_tokens.len().saturating_sub(1) {
        let prev_unstripped = &unstripped_tokens[i];
        if prev_unstripped.ends_with(',')
            || prev_unstripped.ends_with('.')
            || prev_unstripped.ends_with(';')
            || prev_unstripped.ends_with(':')
            || prev_unstripped.ends_with('?')
            || prev_unstripped.ends_with('!')
        {
            continue;
        }
        let prev_tok = &raw_tokens[i];
        let next_tok = &raw_tokens[i + 1];

        // Uyir-Sandhi: ஒரு/ஓர், இரு/ஈர், அது/அஃது
        if let Some(next_first) = next_tok.chars().next() {
            let is_uyir = matches!(
                next_first,
                'அ' | 'ஆ' | 'இ' | 'ஈ' | 'உ' | 'ஊ' | 'எ' | 'ஏ' | 'ஐ' | 'ஒ' | 'ஓ' | 'ஔ'
            );
            let is_uyirmey_or_consonant = ('\u{0B95}'..='\u{0BB9}').contains(&next_first);
            let uyir_fix = match (prev_tok.as_str(), is_uyir, is_uyirmey_or_consonant) {
                ("ஒரு", true, _) => Some(("ஓர்", "உயிரெழுத்துச் சொல்லுக்கு முன் 'ஓர்' வர வேண்டும்.")),
                ("ஓர்", false, true) => Some(("ஒரு", "மெய்யெழுத்துச் சொல்லுக்கு முன் 'ஒரு' வர வேண்டும்.")),
                ("இரு", true, _) => Some(("ஈர்", "உயிரெழுத்துச் சொல்லுக்கு முன் 'ஈர்' வர வேண்டும்.")),
                ("ஈர்", false, true) => Some(("இரு", "மெய்யெழுத்துச் சொல்லுக்கு முன் 'இரு' வர வேண்டும்.")),
                ("அது", true, _) => Some(("அஃது", "உயிரெழுத்துச் சொல்லுக்கு முன் 'அஃது' வர வேண்டும்.")),
                ("அஃது", false, true) => Some(("அது", "மெய்யெழுத்துச் சொல்லுக்கு முன் 'அது' வர வேண்டும்.")),
                _ => None,
            };
            if let Some((sugg, reason)) = uyir_fix {
                issues.push(SentenceGrammarIssue {
                    index: i,
                    word: prev_tok.clone(),
                    next_word: next_tok.clone(),
                    decision: "uyir_sandhi".into(),
                    rule_id: "uyir_sandhi".into(),
                    rule_title: "உயிர்-மெய் மரபு விதி".into(),
                    reason: reason.into(),
                    source_reference: "நன்னூல்".into(),
                    example: format!("{} {}", sugg, next_tok),
                    suggestion: sugg.into(),
                });
                corrected_tokens[i] = sugg.into();
                continue;
            }
        }
        let prev_ctx = if i > 0 { unstripped_tokens[i - 1].as_str() } else { "" };
        let next_ctx = unstripped_tokens.get(i + 2).map(|s| s.as_str()).unwrap_or("");
        if morph_fst::is_literary_title_or_author(&unstripped_tokens[i], prev_ctx, &unstripped_tokens[i + 1])
            || morph_fst::is_literary_title_or_author(&unstripped_tokens[i + 1], &unstripped_tokens[i], next_ctx)
        {
            continue;
        }
        let raw_json = evaluate_sandhi_with_context_internal(
            prev_tok,
            next_tok,
            custom_rules_json,
            dict_opt,
        );
        if raw_json != "null" {
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw_json) {
                let decision = parsed["decision"].as_str().unwrap_or("none");
                let sugg = parsed["suggestion"].as_str().unwrap_or("");
                if !sugg.is_empty() && decision != "marabu" {
                    issues.push(SentenceGrammarIssue {
                        index: i,
                        word: prev_tok.clone(),
                        next_word: next_tok.clone(),
                        decision: decision.into(),
                        rule_id: parsed["ruleId"].as_str().unwrap_or("").into(),
                        rule_title: parsed["ruleTitle"].as_str().unwrap_or("").into(),
                        reason: parsed["reason"].as_str().unwrap_or("").into(),
                        source_reference: parsed["sourceReference"].as_str().unwrap_or("").into(),
                        example: parsed["example"].as_str().unwrap_or("").into(),
                        suggestion: sugg.into(),
                    });
                    corrected_tokens[i] = sugg.into();
                }
            }
        }
    }

    // 3. Subject-Verb Agreement (எழுவாய் - பயனிலை இயைபு: திணை, பால், எண், இடம்)
    let mut active_subject: Option<(usize, &str)> = None;
    for (i, prof) in grammar_profiles.iter().enumerate() {
        if let Some(ref s_agr) = prof.subject_agreement {
            let new_is_neuter = matches!(s_agr.as_str(), "3ns" | "3np");
            let keep_existing_human = matches!(
                active_subject,
                Some((_, prev)) if !matches!(prev, "3ns" | "3np") && new_is_neuter
            );
            if !keep_existing_human {
                active_subject = Some((i, s_agr.as_str()));
            }
        } else if let Some(ref v_agr) = prof.verb_agreement {
            if let Some((subj_idx, s_agr)) = active_subject {
                let v_is_1st_or_2nd = matches!(v_agr.as_str(), "1s" | "1p" | "2s" | "2p");
                let s_is_1st_or_2nd = matches!(s_agr, "1s" | "1p" | "2s" | "2p");
                let honorific_ok =
                    matches!(s_agr, "3ms" | "3fs" | "3hs") && matches!(v_agr.as_str(), "3hs" | "3hp");
                let pro_drop_skip = v_is_1st_or_2nd && !s_is_1st_or_2nd;
                if s_agr != v_agr.as_str() && !pro_drop_skip && !honorific_ok {
                    let (_expected_end, ex) = expected_png_for_subject(s_agr);
                    let sugg = suggest_verb_agreement_fix(&raw_tokens[i], s_agr);
                    issues.push(SentenceGrammarIssue {
                        index: i,
                        word: raw_tokens[i].clone(),
                        next_word: String::new(),
                        decision: "agreement".into(),
                        rule_id: "ezhuvai_payanilai_agreement".into(),
                        rule_title: "எழுவாய் - பயனிலை இயைபுப் பிழை (திணை/பால்/எண்/இடம்)".into(),
                        reason: format!(
                            "'{}' என்ற எழுவாய்க்கு '{}' என்ற வினைமுற்று பால்/எண்/இடம் இயைபில் பொருந்தவில்லை.",
                            raw_tokens[subj_idx], raw_tokens[i]
                        ),
                        source_reference: "தொல்காப்பியம் சொல்லதிகாரம் / நன்னூல் 351".into(),
                        example: ex.into(),
                        suggestion: sugg.clone(),
                    });
                    if !sugg.is_empty() {
                        corrected_tokens[i] = sugg;
                    }
                }
                active_subject = None;
            }
        }
    }

    let corrected_sentence = corrected_tokens.join(" ");
    serde_json::to_string(&SentenceGrammarResult {
        sentence: norm_sentence,
        tokens: raw_tokens,
        issues,
        morphologies,
        grammar_profiles,
        corrected_sentence,
    })
    .unwrap_or_else(|_| "{}".into())
}

#[wasm_bindgen]
pub fn evaluate_sandhi_pair_wasm(
    prev_word: &str,
    next_word: &str,
    custom_rules_json: &str,
) -> String {
    evaluate_sandhi_with_context_internal(prev_word, next_word, custom_rules_json, None)
}

#[wasm_bindgen]
pub fn evaluate_sandhi_with_context_wasm(
    prev_word: &str,
    next_word: &str,
    custom_rules_json: &str,
) -> String {
    evaluate_sandhi_with_context_internal(prev_word, next_word, custom_rules_json, None)
}

#[wasm_bindgen]
pub fn check_sentence_grammar_wasm(sentence: &str, custom_rules_json: &str) -> String {
    check_sentence_grammar_internal(sentence, custom_rules_json, None)
}

#[wasm_bindgen]
pub fn analyze_tamil_morphology_wasm(word: &str) -> String {
    let res = morph_fst::analyze_tamil_morphology(word, None);
    serde_json::to_string(&res).unwrap_or_else(|_| "{\"word\":\"\",\"best\":null,\"candidates\":[]}".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_dictionary_and_inflections() {
        let mut idx = TamilDictionaryIndex::new();
        idx.init_words(r#"["வணக்கம்","தமிழ்","பள்ளி","மாணவர்","புத்தகம்","பாடம்"]"#);
        let chk = idx.check_words(r#"["வணக்கம்","புத்தகத்தை","தமிழ்ழ"]"#);
        assert!(chk.contains("தமிழ்ழ"));
        assert!(!chk.contains("புத்தகத்தை"));

        let sug = idx.suggest("புதகம்", 3);
        assert!(sug.contains("புத்தகம்"));

        let srch = idx.search("*4", 1, 10, false, false);
        assert!(srch.contains("மாணவர்"));
    }

    #[test]
    fn test_sandhi_and_marabu() {
        let res = evaluate_sandhi_pair_wasm("அந்த", "பையன்", "[]");
        assert!(res.contains("\"decision\":\"migum\""));
        assert!(res.contains("அந்தப்"));

        let marabu = evaluate_sandhi_pair_wasm("சுவற்றில்", "எழுதாதே", "[]");
        assert!(marabu.contains("சுவரில்"));
    }

    #[test]
    fn test_context_aware_sandhi_fst() {
        let mut idx = TamilDictionaryIndex::new();
        idx.init_words(r#"["புத்தகம்","பள்ளி","படி","பார்","மரம்","செல்","சுவர்"]"#);

        // 2nd case (ஐ) -> migum
        let acc = idx.evaluate_sandhi_with_context("புத்தகத்தை", "படி", "[]");
        assert!(acc.contains("\"decision\":\"migum\""), "acc: {}", acc);
        assert!(acc.contains("புத்தகத்தைப்"));

        // 4th case (கு) -> migum
        let dat = idx.evaluate_sandhi_with_context("பள்ளிக்கு", "சென்றான்", "[]");
        assert!(dat.contains("\"decision\":\"migum\""), "dat: {}", dat);
        assert!(dat.contains("பள்ளிக்குச்"));

        // 7th case (இல்) -> migathu (over-doubled correction)
        let loc = idx.evaluate_sandhi_with_context("மரத்தில்ப்", "பழம்", "[]");
        assert!(loc.contains("\"decision\":\"migathu\""), "loc: {}", loc);
        assert!(loc.contains("\"suggestion\":\"மரத்தில்\""));

        // Orezhuthu -> migum
        let ore = evaluate_sandhi_with_context_wasm("தீ", "பிடித்தது", "[]");
        assert!(ore.contains("\"decision\":\"migum\""), "ore: {}", ore);
        assert!(ore.contains("தீப்"));

        // Menthodar vinaiyecham -> migathu
        let men = evaluate_sandhi_with_context_wasm("வந்துப்", "பார்த்தான்", "[]");
        assert!(men.contains("\"decision\":\"migathu\""), "men: {}", men);
        assert!(men.contains("\"suggestion\":\"வந்து\""));

        // Vanthodar vinaiyecham -> migum
        let van = evaluate_sandhi_with_context_wasm("படித்து", "பார்த்தான்", "[]");
        assert!(van.contains("\"decision\":\"migum\""), "van: {}", van);
        assert!(van.contains("படித்துப்"));

        // Bible corpus findings: அதிக -> migathu, நீ -> migathu, -ஆக -> migum
        let adhika = evaluate_sandhi_with_context_wasm("அதிகப்", "பலம்", "[]");
        assert!(adhika.contains("\"decision\":\"migathu\""), "adhika: {}", adhika);
        assert!(adhika.contains("\"suggestion\":\"அதிக\""));

        let nee = evaluate_sandhi_with_context_wasm("நீப்", "போகிறாய்", "[]");
        assert!(nee.contains("\"decision\":\"migathu\""), "nee: {}", nee);
        assert!(nee.contains("\"suggestion\":\"நீ\""));

        let aaga = evaluate_sandhi_with_context_wasm("உண்மையாக", "சொன்னார்", "[]");
        assert!(aaga.contains("\"decision\":\"migum\""), "aaga: {}", aaga);
        assert!(aaga.contains("உண்மையாகச்"));
    }

    #[test]
    fn test_sentence_grammar_and_agreement() {
        let mut idx = TamilDictionaryIndex::new();
        idx.init_words(r#"["நான்","புத்தகம்","படி","பள்ளி","செல்"]"#);

        // Missing sandhi + subject-verb agreement error
        let res = idx.check_sentence_grammar("நான் புத்தகத்தை படித்தான்", "[]");
        assert!(res.contains("புத்தகத்தைப்"), "res: {}", res);
        assert!(res.contains("ezhuvai_payanilai_agreement"), "res: {}", res);
        assert!(res.contains("படித்தேன்"), "res: {}", res);
    }

    #[test]
    fn test_literary_title_and_author_skip() {
        // Quoted title skips sandhi
        let q = evaluate_sandhi_with_context_wasm("\"புதிய\"", "பாதை", "[]");
        assert!(q.contains("\"decision\":\"none\""), "q: {}", q);

        // Tamil initialed author name skips sandhi
        let init_name = evaluate_sandhi_with_context_wasm("தி.ஜா", "கதைகள்", "[]");
        assert!(init_name.contains("\"decision\":\"none\""), "init_name: {}", init_name);

        // Known author / classic & intro keyword skips sandhi
        let author = evaluate_sandhi_with_context_wasm("பாரதியார்", "கவிதை", "[]");
        assert!(author.contains("\"decision\":\"none\""), "author: {}", author);

        // Following literary marker ("என்ற நூல்") in sentence skips sandhi
        let sent = check_sentence_grammar_wasm("அந்த ‘மணிமேகலை’ என்ற நூல் சிறந்தது", "[]");
        assert!(!sent.contains("\"decision\":\"migum\""), "sent: {}", sent);

        // Two-part Tamil personal names must never get sandhi/otru added
        let person = evaluate_sandhi_with_context_wasm("கலைவை", "சண்முகம்", "[]");
        assert!(person.contains("\"decision\":\"none\""), "person: {}", person);

        let person_sent = check_sentence_grammar_wasm("கலைவை சண்முகம் மற்றும் மதுரை முத்து வந்தார்கள்", "[]");
        assert!(!person_sent.contains("கலைவைச்"), "person_sent: {}", person_sent);
        assert!(!person_sent.contains("மதுரைம்") && !person_sent.contains("\"decision\":\"migum\""), "person_sent: {}", person_sent);
    }
}
