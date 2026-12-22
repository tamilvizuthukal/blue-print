use serde::Serialize;
use std::collections::HashSet;
use unicode_normalization::UnicodeNormalization;

const PULLI: char = '\u{0BCD}';

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MorphemeSegment {
    pub form: String,
    pub role: String, // "root" | "sandhi" | "tense" | "plural" | "case" | "png" | "clitic" | "saraiyai" | "suffix"
    pub label: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MorphParseCandidate {
    pub root: String,
    pub pos: String, // "noun" | "verb" | "unknown"
    pub pos_tamil: String,
    pub morphemes: Vec<MorphemeSegment>,
    pub in_dictionary: bool,
    pub score: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MorphAnalysisResponse {
    pub word: String,
    pub best: Option<MorphParseCandidate>,
    pub candidates: Vec<MorphParseCandidate>,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WordGrammarProfile {
    pub word: String,
    pub root: String,
    pub pos: String,
    pub grammar_tag: String,
    pub source_reference: String,
    pub sandhi_expectation: String, // "migum" | "migathu" | "none"
    pub rule_id: String,
    pub rule_title: String,
    pub reason: String,
    pub example: String,
    pub subject_agreement: Option<String>, // e.g. "1s", "1p", "2s", "2p", "3ms", "3fs", "3hp", "3ns", "3np"
    pub verb_agreement: Option<String>,
}

const CLITICS: &[(&str, &str)] = &[
    ("தான்", "தேற்ற இடைச்சொல்"),
    ("மட்டும்", "அளவு இடைச்சொல்"),
    ("கூட", "உம்மை இடைச்சொல்"),
    ("உம்", "முற்றும்மை / எச்சவும்மை"),
    ("\u{0BC1}ம்", "உம் இடைச்சொல்"),
    ("ஏ", "தேற்ற / வினா இடைச்சொல்"),
    ("\u{0BC7}", "ஏ இடைச்சொல்"),
    ("ஓ", "ஐய / வினா இடைச்சொல்"),
    ("\u{0BCB}", "ஓ இடைச்சொல்"),
    ("ஆ", "வினா இடைச்சொல்"),
    ("\u{0BBE}", "ஆ வினா"),
];

const CASE_SUFFIXES: &[(&str, &str)] = &[
    ("இலிருந்து", "5-ஆம் வேற்றுமை (இலிருந்து)"),
    ("\u{0BBF}லிருந்து", "5-ஆம் வேற்றுமை (இலிருந்து)"),
    ("இருந்து", "5-ஆம் வேற்றுமை (இருந்து)"),
    ("\u{0BBF}ருந்து", "5-ஆம் வேற்றுமை (இருந்து)"),
    ("உடைய", "6-ஆம் வேற்றுமை (உடைய)"),
    ("\u{0BC1}டைய", "6-ஆம் வேற்றுமை (உடைய)"),
    ("க்காக", "4-ஆம் வேற்றுமை (க்காக)"),
    ("உக்கு", "4-ஆம் வேற்றுமை (உக்கு)"),
    ("\u{0BC1}க்கு", "4-ஆம் வேற்றுமை (உக்கு)"),
    ("க்கு", "4-ஆம் வேற்றுமை (க்கு)"),
    ("இடம்", "7-ஆம் வேற்றுமை (இடம்)"),
    ("\u{0BBF}டம்", "7-ஆம் வேற்றுமை (இடம்)"),
    ("உடன்", "3-ஆம் வேற்றுமை (உடன்)"),
    ("\u{0BC1}டன்", "3-ஆம் வேற்றுமை (உடன்)"),
    ("ஓடு", "3-ஆம் வேற்றுமை (ஓடு)"),
    ("\u{0BCB}டு", "3-ஆம் வேற்றுமை (ஓடு)"),
    ("ஒடு", "3-ஆம் வேற்றுமை (ஒடு)"),
    ("ஆல்", "3-ஆம் வேற்றுமை (ஆல்)"),
    ("\u{0BBE}ல்", "3-ஆம் வேற்றுமை (ஆல்)"),
    ("ஆன்", "3-ஆம் வேற்றுமை (ஆன்)"),
    ("இல்", "7-ஆம் வேற்றுமை (இல்)"),
    ("\u{0BBF}ல்", "7-ஆம் வேற்றுமை (இல்)"),
    ("இன்", "5/6-ஆம் வேற்றுமை (இன்)"),
    ("\u{0BBF}ன்", "5/6-ஆம் வேற்றுமை (இன்)"),
    ("அது", "6-ஆம் வேற்றுமை (அது)"),
    ("து", "6-ஆம் வேற்றுமை (து)"),
    ("கண்", "7-ஆம் வேற்றுமை (கண்)"),
    ("ஐ", "2-ஆம் வேற்றுமை (ஐ)"),
    ("\u{0BC8}", "2-ஆம் வேற்றுமை (ஐ)"),
];

const PLURAL_SUFFIXES: &[(&str, &str)] = &[
    ("க்கள்", "பன்மை விகுதி (க்கள்)"),
    ("ங்கள்", "பன்மை விகுதி (ங்கள்)"),
    ("கள்", "பன்மை விகுதி (கள்)"),
    ("அர்", "உயர்திணைப் பன்மை (அர்)"),
    ("ஆர்", "உயர்திணைப் பன்மை (ஆர்)"),
];

const PNG_SUFFIXES: &[(&str, &str)] = &[
    ("கிறார்கள்", "நிகழ்காலப் பலர்பால்"),
    ("கின்றன", "நிகழ்காலப் பலவின்பால்"),
    ("கிறேன்", "நிகழ்காலத் தன்மை ஒருமை"),
    ("கிறோம்", "நிகழ்காலத் தன்மை பன்மை"),
    ("கிறாய்", "நிகழ்கால முன்னிலை ஒருமை"),
    ("கிறீர்கள்", "நிகழ்கால முன்னிலை பன்மை"),
    ("கிறான்", "நிகழ்கால ஆண்பால்"),
    ("கிறாள்", "நிகழ்கால பெண்பால்"),
    ("கிறார்", "நிகழ்கால மதிப்பு/பலர்பால்"),
    ("கிறது", "நிகழ்கால ஒன்றன்பால்"),
    ("ார்கள்", "பலர்பால் விகுதி"),
    ("ீர்கள்", "முன்னிலை பன்மை விகுதி"),
    ("ீர்கள்", "முன்னிலை பன்மை விகுதி"),
    ("ேன்", "தன்மை ஒருமை (ஏன்)"),
    ("ோம்", "தன்மை பன்மை (ஓம்)"),
    ("ாய்", "முன்னிலை ஒருமை (ஆய்)"),
    ("ீர்", "முன்னிலை (ஈர்)"),
    ("ான்", "ஆண்பால் ஒருமை (ஆன்)"),
    ("ாள்", "பெண்பால் ஒருமை (ஆள்)"),
    ("ார்", "மதிப்பு/பலர்பால் (ஆர்)"),
    ("அனர்", "பலர்பால் (அனர்)"),
    ("அன", "பலவின்பால் (அன)"),
    ("அது", "ஒன்றன்பால் (அது)"),
];

const PARTICIPIAL_SUFFIXES: &[(&str, &str)] = &[
    ("பவர்கள்", "வினையாலணையும் பெயர் (பன்மை)"),
    ("பவர்", "வினையாலணையும் பெயர்"),
    ("பவன்", "வினையாலணையும் பெயர் (ஆண்)"),
    ("பவள்", "வினையாலணையும் பெயர் (பெண்)"),
    ("வர்கள்", "வினையாலணையும் பெயர் (பன்மை)"),
    ("வர்", "வினையாலணையும் பெயர்"),
    ("வன்", "வினையாலணையும் பெயர் (ஆண்)"),
    ("வள்", "வினையாலணையும் பெயர் (பெண்)"),
    ("வோர்", "வினையாலணையும் பெயர்"),
    ("அவர்", "வினையாலணையும் பெயர்"),
    ("அவன்", "வினையாலணையும் பெயர்"),
    ("அவள்", "வினையாலணையும் பெயர்"),
];

fn strip_clitic_step(w: &str) -> Vec<(String, Option<MorphemeSegment>)> {
    let mut results = vec![(w.to_string(), None)];
    for (suf, label) in CLITICS {
        if let Some(stem) = w.strip_suffix(suf) {
            if stem.chars().count() >= 2 {
                let seg = Some(MorphemeSegment {
                    form: suf.to_string(),
                    role: "clitic".into(),
                    label: (*label).into(),
                });
                if suf.starts_with(|c: char| ('\u{0BBE}'..='\u{0BCD}').contains(&c)) {
                    // Consonant before vowel-sign clitic may have lost pulli (மெய்) OR kutriyalugaram (ு)
                    results.push((format!("{}{}", stem, PULLI), seg.clone()));
                    results.push((format!("{}\u{0BC1}", stem), seg));
                } else {
                    results.push((stem.to_string(), seg));
                }
            }
        }
    }
    results
}

fn expand_noun_stem_fst(stem: &str) -> Vec<(String, Vec<MorphemeSegment>)> {
    let mut out = Vec::new();
    out.push((stem.to_string(), vec![]));

    // 1. மகர ஈறு + அத்து சாரியை: மரம் -> மரத்து -> மரத்த்
    if let Some(prefix) = stem.strip_suffix("த்த்").or_else(|| stem.strip_suffix("த்த")) {
        if prefix.chars().count() >= 2 {
            out.push((
                format!("{}ம்", prefix),
                vec![MorphemeSegment {
                    form: "அத்து".into(),
                    role: "saraiyai".into(),
                    label: "அத்துச் சாரியை (ம் → த்)".into(),
                }],
            ));
        }
    }

    // 2. டு / று இரட்டித்தல்: நாடு -> நாட், ஆறு -> ஆற்
    if let Some(prefix) = stem.strip_suffix("ட்ட்").or_else(|| stem.strip_suffix("ட்")) {
        if prefix.chars().count() >= 1 {
            out.push((
                format!("{}டு", prefix),
                vec![MorphemeSegment {
                    form: "ட்".into(),
                    role: "sandhi".into(),
                    label: "வல்லொற்று இரட்டிப்பு (டு)".into(),
                }],
            ));
        }
    }
    if let Some(prefix) = stem.strip_suffix("ற்ற்").or_else(|| stem.strip_suffix("ற்")) {
        if prefix.chars().count() >= 1 {
            out.push((
                format!("{}று", prefix),
                vec![MorphemeSegment {
                    form: "ற்".into(),
                    role: "sandhi".into(),
                    label: "வல்லொற்று இரட்டிப்பு (று)".into(),
                }],
            ));
        }
    }

    // 3. ல் / ள் இரட்டிப்பு: கல் + ஐ = கல்லை -> கல்ல் -> கல்
    if let Some(prefix) = stem.strip_suffix("ல்ல்") {
        if !prefix.is_empty() {
            out.push((
                format!("{}ல்", prefix),
                vec![MorphemeSegment {
                    form: "ல்".into(),
                    role: "sandhi".into(),
                    label: "தனிக்குறில் முன் ஒற்று இரட்டிப்பு".into(),
                }],
            ));
        }
    }
    if let Some(prefix) = stem.strip_suffix("ள்ள்") {
        if !prefix.is_empty() {
            out.push((
                format!("{}ள்", prefix),
                vec![MorphemeSegment {
                    form: "ள்".into(),
                    role: "sandhi".into(),
                    label: "தனிக்குறில் முன் ஒற்று இரட்டிப்பு".into(),
                }],
            ));
        }
    }

    // 4. உடம்படுமெய்: ய் / வ்
    if let Some(prefix) = stem.strip_suffix("ய்").or_else(|| stem.strip_suffix("வ்")) {
        if prefix.chars().count() >= 2 {
            out.push((
                prefix.to_string(),
                vec![MorphemeSegment {
                    form: stem.chars().rev().take(2).collect::<String>().chars().rev().collect(),
                    role: "sandhi".into(),
                    label: "உடம்படுமெய்".into(),
                }],
            ));
        }
    }

    // 5. குற்றியலுகர ஈறு: stem ending in pulli might be stem + உ
    if stem.ends_with(PULLI) && stem.chars().count() >= 3 {
        let base_no_pulli: String = stem.chars().take(stem.chars().count() - 1).collect();
        out.push((format!("{}ு", base_no_pulli), vec![]));
        out.push((base_no_pulli, vec![]));
    }

    out
}

fn map_irregular_verb_stem(stem: &str) -> Vec<(String, Option<MorphemeSegment>)> {
    let mut out = Vec::new();
    let pairs: &[(&str, &str, &str)] = &[
        ("வந்த்", "வா", "இறந்தகால இடைநிலை (ந்+த்)"),
        ("வருகிற", "வா", "நிகழ்கால இடைநிலை (கிறு)"),
        ("வருவ", "வா", "எதிர்கால இடைநிலை (வ்)"),
        ("தந்த்", "தா", "இறந்தகால இடைநிலை (ந்+த்)"),
        ("தருகிற", "தா", "நிகழ்கால இடைநிலை (கிறு)"),
        ("தருவ", "தா", "எதிர்கால இடைநிலை (வ்)"),
        ("சென்ற்", "செல்", "இறந்தகால இடைநிலை (ற்)"),
        ("நின்ற்", "நில்", "இறந்தகால இடைநிலை (ற்)"),
        ("கண்ட்", "காண்", "இறந்தகால இடைநிலை (ட்)"),
        ("கேட்ட்", "கேள்", "இறந்தகால இடைநிலை (ட்)"),
        ("கேட்", "கேள்", "இறந்தகால இடைநிலை (ட்)"),
        ("கொண்ட்", "கொள்", "இறந்தகால இடைநிலை (ட்)"),
        ("போன்", "போ", "இறந்தகால இடைநிலை (ன்)"),
        ("ஆன்", "ஆகு", "இறந்தகால இடைநிலை (ன்)"),
    ];
    for (pat, root, label) in pairs {
        if stem == *pat || stem.ends_with(pat) {
            let prefix = &stem[..stem.len() - pat.len()];
            let full_root = format!("{}{}", prefix, root);
            out.push((
                full_root,
                Some(MorphemeSegment {
                    form: (*pat).into(),
                    role: "tense".into(),
                    label: (*label).into(),
                }),
            ));
        }
    }
    out
}

fn expand_verb_stem_fst(stem: &str) -> Vec<(String, Vec<MorphemeSegment>)> {
    let mut out = Vec::new();

    for (irr_root, seg) in map_irregular_verb_stem(stem) {
        out.push((irr_root, seg.into_iter().collect()));
    }

    // Standard tense infixes (with pulli and with fused 'அ' before participial/relative suffixes)
    let tense_markers: &[(&str, &str)] = &[
        ("க்கின்ற்", "நிகழ்கால இடைநிலை (க்கின்று)"),
        ("க்கின்ற", "நிகழ்கால இடைநிலை (க்கின்று)"),
        ("க்கிறு", "நிகழ்கால இடைநிலை (க்கிறு)"),
        ("க்கிற்", "நிகழ்கால இடைநிலை (க்கிறு)"),
        ("கின்ற்", "நிகழ்கால இடைநிலை (கின்று)"),
        ("கின்ற", "நிகழ்கால இடைநிலை (கின்று)"),
        ("கிற்", "நிகழ்கால இடைநிலை (கிறு)"),
        ("த்த்", "இறந்தகால இடைநிலை (த்+த்)"),
        ("த்த", "இறந்தகால இடைநிலை (த்+த்)"),
        ("ந்த்", "இறந்தகால இடைநிலை (ந்+த்)"),
        ("ந்த", "இறந்தகால இடைநிலை (ந்+த்)"),
        ("இன்", "இறந்தகால இடைநிலை (இன்)"),
        ("\u{0BBF}ன்", "இறந்தகால இடைநிலை (இன்)"),
        ("ப்ப்", "எதிர்கால இடைநிலை (ப்+ப்)"),
        ("ப்ப", "எதிர்கால இடைநிலை (ப்+ப்)"),
        ("த்", "இறந்தகால இடைநிலை (த்)"),
        ("ட்", "இறந்தகால இடைநிலை (ட்)"),
        ("ற்", "இறந்தகால இடைநிலை (ற்)"),
        ("ப்", "எதிர்கால இடைநிலை (ப்)"),
        ("வ்", "எதிர்கால இடைநிலை (வ்)"),
    ];

    for (tm, label) in tense_markers {
        if let Some(root) = stem.strip_suffix(tm) {
            if root.chars().count() >= 2 {
                let seg = MorphemeSegment {
                    form: (*tm).into(),
                    role: "tense".into(),
                    label: (*label).into(),
                };
                out.push((root.to_string(), vec![seg.clone()]));
                if root.ends_with(PULLI) && root.chars().count() >= 3 {
                    let no_pulli: String = root.chars().take(root.chars().count() - 1).collect();
                    out.push((format!("{}ு", no_pulli), vec![seg.clone()]));
                }
            }
        }
    }

    out.push((stem.to_string(), vec![]));
    out
}

pub fn analyze_tamil_morphology(word: &str, dict_opt: Option<&HashSet<String>>) -> MorphAnalysisResponse {
    let clean: String = word
        .nfc()
        .collect::<String>()
        .trim()
        .trim_matches(|c: char| ".,!?;:'\"()[]{}“”‘’".contains(c))
        .to_string();

    if clean.is_empty() {
        return MorphAnalysisResponse {
            word: clean,
            best: None,
            candidates: vec![],
        };
    }

    let mut candidates: Vec<MorphParseCandidate> = Vec::new();
    let in_dict = |r: &str| -> bool {
        dict_opt.map(|d| d.contains(r)).unwrap_or(false)
    };

    // Exact match check
    if in_dict(&clean) {
        candidates.push(MorphParseCandidate {
            root: clean.clone(),
            pos: "noun".into(),
            pos_tamil: "அடிச்சொல் / பெயர்".into(),
            morphemes: vec![MorphemeSegment {
                form: clean.clone(),
                role: "root".into(),
                label: "வேர்ச்சொல்".into(),
            }],
            in_dictionary: true,
            score: 100.0,
        });
    }

    // FST Path 1: Clitic -> Case -> Plural -> Noun Root
    for (after_clitic, clitic_seg) in strip_clitic_step(&clean) {
        // 1A. Case suffixes
        for (case_suf, case_label) in CASE_SUFFIXES {
            if let Some(before_case) = after_clitic.strip_suffix(case_suf) {
                if before_case.chars().count() < 2 {
                    continue;
                }
                let normalized_before_case = if case_suf.starts_with(|c: char| ('\u{0BBE}'..='\u{0BCD}').contains(&c)) {
                    format!("{}{}", before_case, PULLI)
                } else {
                    before_case.to_string()
                };

                // Check optional plural before case
                let mut plural_steps: Vec<(String, Option<MorphemeSegment>)> =
                    vec![(normalized_before_case.clone(), None)];
                for (pl_suf, pl_label) in PLURAL_SUFFIXES {
                    if let Some(b_pl) = normalized_before_case.strip_suffix(pl_suf) {
                        if b_pl.chars().count() >= 2 {
                            plural_steps.push((
                                b_pl.to_string(),
                                Some(MorphemeSegment {
                                    form: (*pl_suf).into(),
                                    role: "plural".into(),
                                    label: (*pl_label).into(),
                                }),
                            ));
                        }
                    }
                }

                for (stem_cand, pl_seg) in plural_steps {
                    // Also check participial noun inside case+plural (e.g. படித்தவர்களுக்கும் -> படி + த் + த் + அவர் + கள் + உக்கு + உம்)
                    for (part_suf, part_label) in PARTICIPIAL_SUFFIXES {
                        if let Some(v_stem) = stem_cand.strip_suffix(part_suf) {
                            if v_stem.chars().count() >= 2 {
                                for (v_root, v_tense_segs) in expand_verb_stem_fst(v_stem) {
                                    let dict_hit = in_dict(&v_root);
                                    let mut segs = vec![MorphemeSegment {
                                        form: v_root.clone(),
                                        role: "root".into(),
                                        label: "வினை வேர்ச்சொல்".into(),
                                    }];
                                    segs.extend(v_tense_segs);
                                    segs.push(MorphemeSegment {
                                        form: (*part_suf).into(),
                                        role: "suffix".into(),
                                        label: (*part_label).into(),
                                    });
                                    if let Some(ps) = &pl_seg {
                                        segs.push(ps.clone());
                                    }
                                    segs.push(MorphemeSegment {
                                        form: (*case_suf).into(),
                                        role: "case".into(),
                                        label: (*case_label).into(),
                                    });
                                    if let Some(cs) = &clitic_seg {
                                        segs.push(cs.clone());
                                    }
                                    candidates.push(MorphParseCandidate {
                                        root: v_root,
                                        pos: "verb".into(),
                                        pos_tamil: "வினையாலணையும் பெயர்".into(),
                                        morphemes: segs,
                                        in_dictionary: dict_hit,
                                        score: if dict_hit { 98.0 } else { 62.0 },
                                    });
                                }
                            }
                        }
                    }

                    for (n_root, sandhi_segs) in expand_noun_stem_fst(&stem_cand) {
                        let dict_hit = in_dict(&n_root);
                        let mut segs = vec![MorphemeSegment {
                            form: n_root.clone(),
                            role: "root".into(),
                            label: "பெயர் வேர்ச்சொல்".into(),
                        }];
                        segs.extend(sandhi_segs);
                        if let Some(ps) = &pl_seg {
                            segs.push(ps.clone());
                        }
                        segs.push(MorphemeSegment {
                            form: (*case_suf).into(),
                            role: "case".into(),
                            label: (*case_label).into(),
                        });
                        if let Some(cs) = &clitic_seg {
                            segs.push(cs.clone());
                        }
                        candidates.push(MorphParseCandidate {
                            root: n_root,
                            pos: "noun".into(),
                            pos_tamil: "வேற்றுமைப் பெயர்ச்சொல்".into(),
                            morphemes: segs,
                            in_dictionary: dict_hit,
                            score: if dict_hit { 95.0 } else { 58.0 },
                        });
                    }
                }
            }
        }

        // 1B. Plural without case (e.g. மாணவர்கள், மரங்கள்)
        for (pl_suf, pl_label) in PLURAL_SUFFIXES {
            if let Some(b_pl) = after_clitic.strip_suffix(pl_suf) {
                if b_pl.chars().count() >= 2 {
                    let mut root_cands = vec![b_pl.to_string()];
                    if *pl_suf == "ங்கள்" {
                        root_cands.push(format!("{}ம்", b_pl));
                    }
                    for n_root in root_cands {
                        let dict_hit = in_dict(&n_root);
                        let mut segs = vec![MorphemeSegment {
                            form: n_root.clone(),
                            role: "root".into(),
                            label: "பெயர் வேர்ச்சொல்".into(),
                        }];
                        segs.push(MorphemeSegment {
                            form: (*pl_suf).into(),
                            role: "plural".into(),
                            label: (*pl_label).into(),
                        });
                        if let Some(cs) = &clitic_seg {
                            segs.push(cs.clone());
                        }
                        candidates.push(MorphParseCandidate {
                            root: n_root,
                            pos: "noun".into(),
                            pos_tamil: "பன்மைப் பெயர்ச்சொல்".into(),
                            morphemes: segs,
                            in_dictionary: dict_hit,
                            score: if dict_hit { 94.0 } else { 56.0 },
                        });
                    }
                }
            }
        }

        // FST Path 2: Finite Verb (Clitic -> PNG -> Tense -> Verb Root)
        for (png_suf, png_label) in PNG_SUFFIXES {
            if let Some(before_png) = after_clitic.strip_suffix(png_suf) {
                if before_png.chars().count() < 2 {
                    continue;
                }
                let norm_stem = if png_suf.starts_with(|c: char| ('\u{0BBE}'..='\u{0BCD}').contains(&c)) {
                    format!("{}{}", before_png, PULLI)
                } else {
                    before_png.to_string()
                };
                for (v_root, tense_segs) in expand_verb_stem_fst(&norm_stem) {
                    let dict_hit = in_dict(&v_root);
                    let mut segs = vec![MorphemeSegment {
                        form: v_root.clone(),
                        role: "root".into(),
                        label: "வினை வேர்ச்சொல்".into(),
                    }];
                    segs.extend(tense_segs);
                    segs.push(MorphemeSegment {
                        form: (*png_suf).into(),
                        role: "png".into(),
                        label: (*png_label).into(),
                    });
                    if let Some(cs) = &clitic_seg {
                        segs.push(cs.clone());
                    }
                    candidates.push(MorphParseCandidate {
                        root: v_root,
                        pos: "verb".into(),
                        pos_tamil: "வினைமுற்று".into(),
                        morphemes: segs,
                        in_dictionary: dict_hit,
                        score: if dict_hit { 96.0 } else { 60.0 },
                    });
                }
            }
        }
    }

    // Deduplicate by (root, pos) keeping highest score
    candidates.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.morphemes.len().cmp(&a.morphemes.len()))
    });

    let mut seen_pairs = HashSet::new();
    let mut deduped = Vec::new();
    for c in candidates {
        let key = format!("{}:{}", c.root, c.pos);
        if seen_pairs.insert(key) {
            deduped.push(c);
        }
        if deduped.len() >= 6 {
            break;
        }
    }

    let best = deduped.first().cloned();
    MorphAnalysisResponse {
        word: clean,
        best,
        candidates: deduped,
    }
}

const OREZHUTHU_ORUMOZHI: &[&str] = &[
    "தை", "தீ", "பூ", "கை", "பை", "மை", "வா", "போ", "தா",
    "மீ", "வீ", "கோ", "சோ", "நோ", "மா", "பா", "சா",
    "நா", "கா", "ஆ", "ஈ", "ஊ", "ஏ", "ஐ", "ஓ",
];

const EERUKETTA_ETHIRMARAI_LIST: &[&str] = &[
    "செய்யா", "படிக்கா", "அறியா", "மறவா", "தீரா", "மாறா", "நில்லா",
    "கூறா", "செல்லா", "வாழா", "பொய்யா", "ஓயா", "வரா", "தரா",
    "காணா", "கேளா", "அழியா", "நீங்கா", "தவறா", "குறையா", "மங்கா",
];

const VINAIYECHAM_AKARA_LIST: &[&str] = &[
    "வர", "தர", "செய்ய", "சொல்ல", "பார்க்க", "படிக்க", "கொடுக்க",
    "எடுக்க", "கேட்க", "காண", "வாழ", "ஓட", "பாட", "ஆட", "எழுத",
    "நடக்க", "நிற்க", "செல்ல", "உண்ண", "தின்ன", "அறிய", "புரிய",
    "தெரிய", "கற்க", "நம்ப", "விரும்ப", "பேச", "கூற", "நினைக்க",
];

const VINAIYECHAM_IKARA_LIST: &[&str] = &[
    "தேடி", "பாடி", "ஓடி", "ஆடி", "எழுதி", "சொல்லி", "நம்பி", "அஞ்சி",
    "விரும்பி", "ஆகி", "கூறி", "நோக்கி", "தாண்டி", "வாங்கி", "தூக்கி",
    "நடத்தி", "கட்டி", "வெட்டி", "தட்டி", "ஒட்டி", "ஏறி", "இறங்கி",
    "திரும்பி", "சூடி", "கொட்டி", "அள்ளி", "தள்ளி", "போய்", "ஆய்",
];

const VINAIYECHAM_MENTHODAR_MIGAATHU: &[&str] = &[
    "வந்து", "சென்று", "நின்று", "செய்து", "கொண்டு", "கண்டு",
    "அறிந்து", "மகிழ்ந்து", "உணர்ந்து", "தந்து", "என்று", "நடந்து",
    "பறந்து", "விழுந்து", "எழுந்து", "இருந்து", "பிறந்து", "மறந்து",
    "திறந்து", "பணிந்து", "துணிந்து", "அமர்ந்து", "கலந்து", "பிரிந்து",
];

const PEYARECHAM_COMMON: &[&str] = &[
    "நல்ல", "பெரிய", "சிறிய", "பழைய", "புதிய", "கெட்ட", "உள்ள",
    "இல்லாத", "செய்யாத", "படிக்காத", "வந்த", "சென்ற", "படித்த",
    "செய்த", "கண்ட", "கேட்ட", "கொடுத்த", "எடுத்த", "பார்த்த",
    "வரும்", "தரும்", "செய்யும்", "செல்லும்", "நடக்கும்", "இருக்கும்",
];

const VIYANKOL_VERBS: &[&str] = &[
    "வாழ்க", "வளர்க", "ஒழிக", "வெல்க", "பல்க", "சிறக்க", "பொலிக",
];

const LITERARY_INTRO_KEYWORDS: &[&str] = &[
    "நூல்", "கவிதை", "கதை", "சிறுகதை", "பாடல்", "புதினம்",
    "ஆசிரியர்", "கவிஞர்", "புலவர்", "எழுத்தாளர்", "இயற்றியவர்",
    "எழுதியவர்", "நூலாசிரியர்",
];

const LITERARY_FOLLOW_NOUNS: &[&str] = &[
    "நூல்", "கவிதை", "கதை", "சிறுகதை", "பாடல்", "புதினம்",
];

const LITERARY_AUTHOR_SUFFIXES: &[&str] = &[
    "அடிகள்", "ஐயர்", "தாசன்", "முனிவர்", "புலவர்", "கவிஞர்",
];

const LITERARY_AUTHORS_CLASSICS: &[&str] = &[
    "பாரதியார்", "பாரதிதாசன்", "வள்ளுவர்", "திருவள்ளுவர்", "இளங்கோவடிகள்",
    "கம்பர்", "ஔவையார்", "கண்ணதாசன்", "வைரமுத்து", "ஜெயகாந்தன்",
    "புதுமைப்பித்தன்", "சுஜாதா", "கல்கி", "திருக்குறள்", "சிலப்பதிகாரம்",
    "மணிமேகலை", "பத்துப்பாட்டு", "எட்டுத்தொகை", "புறநானூறு",
    "அகநானூறு", "குறுந்தொகை",
];

const TAMIL_PERSONAL_NAMES: &[&str] = &[
    "சண்முகம்", "முருகன்", "கண்ணன்", "குமார்", "ராஜா", "ராஜன்", "ராமன்",
    "சுந்தரம்", "நடராஜன்", "செல்வம்", "செல்வி", "லட்சுமி", "மீனாட்சி",
    "கவிதா", "பிரியா", "கார்த்திக்", "அருண்", "விக்ரம்", "பாலாஜி",
    "வெங்கடேசன்", "சுப்பிரமணியன்", "நாராயணன்", "பழனிசாமி", "சிதம்பரம்",
    "தங்கவேல்", "மணிவண்ணன்", "இளங்கோ", "கலைவை", "பிரகாஷ்", "முத்து",
    "சிவா", "கிருஷ்ணன்", "பெருமாள்", "மகேஷ்", "சுரேஷ்", "ரமேஷ்",
    "தினேஷ்", "சந்திரன்", "சேகர்", "பாபு", "மணி",
];

const TAMIL_PERSONAL_NAME_SUFFIXES: &[&str] = &[
    "குமார்", "ராஜ்", "ராஜன்", "சாமி", "வேல்", "நாதன்", "மூர்த்தி",
    "சுந்தரம்", "செல்வன்", "செல்வி", "அழகன்", "அம்மாள்", "தேவி",
    "நாயகம்", "லிங்கம்", "பாண்டியன்", "ராமன்", "கிருஷ்ணன்", "பெருமாள்",
    "பாலன்", "சண்முகம்", "மணி", "முத்து",
];

fn has_quote_delimiter(s: &str) -> bool {
    let t = s.trim();
    if t.is_empty() {
        return false;
    }
    const QUOTES: &[char] = &['"', '\'', '“', '”', '‘', '’'];
    t.chars().any(|c| QUOTES.contains(&c))
}

fn is_tamil_initialed_name(s: &str) -> bool {
    let clean = s.trim().trim_matches(|c: char| ",;:!?\"'“”‘’()[]{}".contains(c));
    if !clean.contains('.') {
        return false;
    }
    let parts: Vec<&str> = clean.split('.').filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return false;
    }
    let all_tamil = parts
        .iter()
        .all(|p| p.chars().all(|c| ('\u{0B80}'..='\u{0BFF}').contains(&c)));
    if !all_tamil {
        return false;
    }
    // e.g. பி.வி, தி.ஜா, மு.வ, உ.வே.சா
    parts.len() >= 2 && parts.iter().take(parts.len().saturating_sub(1)).all(|p| p.chars().count() <= 3)
}

fn strip_punct_for_literary(s: &str) -> String {
    s.nfc()
        .collect::<String>()
        .trim()
        .trim_matches(|c: char| ".,!?;:'\"()[]{}“”‘’".contains(c))
        .to_string()
}

pub fn is_literary_title_or_author(word: &str, prev_word: &str, next_word: &str) -> bool {
    if has_quote_delimiter(word) {
        return true;
    }
    let w = strip_punct_for_literary(word);
    let p = strip_punct_for_literary(prev_word);
    let n = strip_punct_for_literary(next_word);

    if w.is_empty() {
        return false;
    }

    if is_tamil_initialed_name(word) || is_tamil_initialed_name(&w) {
        return true;
    }

    if LITERARY_INTRO_KEYWORDS.contains(&w.as_str())
        || LITERARY_INTRO_KEYWORDS.contains(&p.as_str())
        || LITERARY_INTRO_KEYWORDS.contains(&n.as_str())
    {
        return true;
    }

    // Following literary markers: என்ற/என்னும் + நூல்/கவிதை/கதை/பாடல்/புதினம்
    if (w == "என்ற" || w == "என்னும்") && LITERARY_FOLLOW_NOUNS.contains(&n.as_str()) {
        return true;
    }
    if (p == "என்ற" || p == "என்னும்") && LITERARY_FOLLOW_NOUNS.contains(&w.as_str()) {
        return true;
    }

    if LITERARY_AUTHORS_CLASSICS.contains(&w.as_str())
        || TAMIL_PERSONAL_NAMES.contains(&w.as_str())
    {
        return true;
    }

    if LITERARY_AUTHOR_SUFFIXES
        .iter()
        .chain(TAMIL_PERSONAL_NAME_SUFFIXES.iter())
        .any(|suf| w.ends_with(suf) && w.chars().count() > suf.chars().count())
    {
        return true;
    }

    false
}

fn subject_agreement_code(word: &str) -> Option<&'static str> {
    match word {
        "நான்" => Some("1s"),
        "நாம்" | "நாங்கள்" => Some("1p"),
        "நீ" => Some("2s"),
        "நீர்" | "நீங்கள்" => Some("2p"),
        "அவன்" | "இவன்" | "எவன்" => Some("3ms"),
        "அவள்" | "இவள்" | "எவள்" => Some("3fs"),
        "அவர்" | "இவர்" | "எவர்" | "அவர்கள்" | "இவர்கள்" | "எவர்கள்"
        | "ஆசிரியர்" | "தலைவர்" | "அமைச்சர்" | "கவிஞர்" | "மருத்துவர்"
        | "பேராசிரியர்" | "மாணவர்" | "அப்பா" | "தந்தை" => Some("3hp"),
        "அம்மா" | "தாய்" | "மகள்" | "சிறுமி" | "மாணவி" => Some("3fs"),
        "அது" | "இது" | "எது" => Some("3ns"),
        "அவை" | "இவை" | "எவை" => Some("3np"),
        _ => None,
    }
}

fn png_agreement_code(png_form: &str) -> Option<&'static str> {
    match png_form {
        "கிறேன்" | "ேன்" => Some("1s"),
        "கிறோம்" | "ோம்" => Some("1p"),
        "கிறாய்" | "ாய்" => Some("2s"),
        "கிறீர்கள்" | "ீர்கள்" | "ீர்" => Some("2p"),
        "கிறான்" | "ான்" => Some("3ms"),
        "கிறாள்" | "ாள்" => Some("3fs"),
        "கிறார்கள்" | "கிறார்" | "ார்கள்" | "ார்" | "அனர்" => Some("3hp"),
        "கிறது" | "து" => Some("3ns"),
        "கின்றன" | "அன" => Some("3np"),
        _ => None,
    }
}

fn is_vanthodar_kutriyalugaram(word: &str) -> bool {
    const ENDINGS: &[&str] = &["க்கு", "ச்சு", "ட்டு", "த்து", "ப்பு", "ற்று"];
    word.chars().count() >= 4 && ENDINGS.iter().any(|e| word.ends_with(e))
}

fn is_menthodar_kutriyalugaram(word: &str) -> bool {
    const ENDINGS: &[&str] = &["ங்கு", "ஞ்சு", "ண்டு", "ந்து", "ம்பு", "ன்று"];
    word.chars().count() >= 4 && ENDINGS.iter().any(|e| word.ends_with(e))
}

pub fn classify_word_grammar(
    word: &str,
    dict_opt: Option<&HashSet<String>>,
) -> WordGrammarProfile {
    let clean: String = word
        .nfc()
        .collect::<String>()
        .trim()
        .trim_matches(|c: char| ".,!?;:'\"()[]{}“”‘’".contains(c))
        .to_string();

    if clean.is_empty() {
        return WordGrammarProfile {
            word: clean,
            root: String::new(),
            pos: "unknown".into(),
            grammar_tag: "empty".into(),
            source_reference: String::new(),
            sandhi_expectation: "none".into(),
            rule_id: String::new(),
            rule_title: String::new(),
            reason: String::new(),
            example: String::new(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    // 1. Orezhuthu Oru Mozhi (single-syllable long-vowel words)
    if OREZHUTHU_ORUMOZHI.contains(&clean.as_str()) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "noun".into(),
            grammar_tag: "orezhuthu".into(),
            source_reference: "நன்னூல் 128, 165".into(),
            sandhi_expectation: "migum".into(),
            rule_id: "orezhuthu_migum".into(),
            rule_title: "ஓரெழுத்து ஒருமொழி (வல்லினம் மிகும்)".into(),
            reason: format!("'{}' என்ற ஓரெழுத்து ஒருமொழியின் பின் வல்லினம் மிகும்.", clean),
            example: "தீப் பிடித்தது, பூப் பறித்தாள், கைத் தலம்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    // 2. Subject pronoun check (எழுவாய்)
    if let Some(agr) = subject_agreement_code(&clean) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "pronoun".into(),
            grammar_tag: "ezhuvai_pronoun".into(),
            source_reference: "நன்னூல் 164".into(),
            sandhi_expectation: "migathu".into(),
            rule_id: "ezhuvai_migaathu".into(),
            rule_title: "எழுவாய்த் தொடர் (வல்லினம் மிகா இடம்)".into(),
            reason: format!("'{}' என்ற எழுவாய்ப் பெயரின் பின் வல்லினம் மிகாது.", clean),
            example: "நான் படித்தேன், அவன் சென்றான், அது பறந்தது".into(),
            subject_agreement: Some(agr.into()),
            verb_agreement: None,
        };
    }

    // 3. Viyankol finite verb
    if VIYANKOL_VERBS.contains(&clean.as_str()) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "verb".into(),
            grammar_tag: "viyankol".into(),
            source_reference: "நன்னூல் 166".into(),
            sandhi_expectation: "migathu".into(),
            rule_id: "viyankol_migaathu".into(),
            rule_title: "வியங்கோள் வினைமுற்று (வல்லினம் மிகா இடம்)".into(),
            reason: format!("'{}' என்ற வியங்கோள் வினைமுற்றின் பின் வல்லினம் மிகாது.", clean),
            example: "வாழ்க தமிழ், வளர்க கலை".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    // 4. Negative adverbial participle (எதிர்மறை வினையெச்சம்: -ஆமல், -ஆது)
    if clean.ends_with("ாமல்") || clean.ends_with("\u{0BBE}மல்") || clean.ends_with("ாது") || clean.ends_with("\u{0BBE}து") {
        if clean.chars().count() >= 4 {
            return WordGrammarProfile {
                word: clean.clone(),
                root: clean.clone(),
                pos: "verb".into(),
                grammar_tag: "ethirmarai_vinaiyecham".into(),
                source_reference: "தொல்காப்பியம் / நன்னூல்".into(),
                sandhi_expectation: "migathu".into(),
                rule_id: "ethirmarai_vinaiyecham_migaathu".into(),
                rule_title: "எதிர்மறை வினையெச்சம் (வல்லினம் மிகா இடம்)".into(),
                reason: format!("'{}' என்ற எதிர்மறை வினையெச்சத்தின் பின் வல்லினம் மிகாது.", clean),
                example: "படிக்காமல் சென்றான், சொல்லாது போனான்".into(),
                subject_agreement: None,
                verb_agreement: None,
            };
        }
    }

    // 5. Eeruketta Ethirmarai Peyarecham (ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம்)
    let is_eeruketta = EERUKETTA_ETHIRMARAI_LIST.contains(&clean.as_str())
        || (clean.ends_with('\u{0BBE}')
            && clean.chars().count() >= 3
            && dict_opt
                .map(|d| d.contains(&format!("{}த", clean)))
                .unwrap_or(false));
    if is_eeruketta {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "verb".into(),
            grammar_tag: "eeruketta_ethirmarai_peyarecham".into(),
            source_reference: "நன்னூல் 165".into(),
            sandhi_expectation: "migum".into(),
            rule_id: "eeruketta_migum".into(),
            rule_title: "ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம் (வல்லினம் மிகும்)".into(),
            reason: format!("'{}' என்ற ஈறுகெட்ட எதிர்மறைப் பெயரெச்சத்தின் பின் வல்லினம் மிகும்.", clean),
            example: "செல்லாக் காசு, அறியாப் பிள்ளை, தீராத் துயரம்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    // 6. Common Peyarecham & Vinaiyecham checks
    if PEYARECHAM_COMMON.contains(&clean.as_str()) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "verb".into(),
            grammar_tag: "peyarecham".into(),
            source_reference: "நன்னூல் 166".into(),
            sandhi_expectation: "migathu".into(),
            rule_id: "peyarecham_migaathu".into(),
            rule_title: "பெயரெச்சத் தொடர் (வல்லினம் மிகா இடம்)".into(),
            reason: format!("'{}' என்ற பெயரெச்சத்தின் பின் வல்லினம் மிகாது.", clean),
            example: "நல்ல பையன், படித்த பெண், வரும் காலம்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    if VINAIYECHAM_MENTHODAR_MIGAATHU.contains(&clean.as_str()) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "verb".into(),
            grammar_tag: "vinaiyecham_menthodar".into(),
            source_reference: "தொல்காப்பியம் / நன்னூல் 166".into(),
            sandhi_expectation: "migathu".into(),
            rule_id: "vinaiyecham_menthodar_migaathu".into(),
            rule_title: "மென்தொடர் / இடைத்தொடர் வினையெச்சம் (வல்லினம் மிகா இடம்)".into(),
            reason: format!("'{}' என்ற மென்தொடர்/இடைத்தொடர் வினையெச்சத்தின் பின் வல்லினம் மிகாது.", clean),
            example: "வந்து போனான், செய்து பார்த்தான், கொண்டு சென்றான்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    if VINAIYECHAM_IKARA_LIST.contains(&clean.as_str()) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "verb".into(),
            grammar_tag: "vinaiyecham_ikara".into(),
            source_reference: "தொல்காப்பியம் / நன்னூல் 165".into(),
            sandhi_expectation: "migum".into(),
            rule_id: "vinaiyecham_ikara_migum".into(),
            rule_title: "இகர ஈற்று வினையெச்சம் / போய்-ஆய் (வல்லினம் மிகும்)".into(),
            reason: format!("'{}' என்ற வினையெச்சத்தின் பின் வல்லினம் மிகும்.", clean),
            example: "தேடிப் பார்த்தான், ஓடிச் சென்றான், போய்ப் பார்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    if VINAIYECHAM_AKARA_LIST.contains(&clean.as_str()) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "verb".into(),
            grammar_tag: "vinaiyecham_akara".into(),
            source_reference: "நன்னூல் 165".into(),
            sandhi_expectation: "migum".into(),
            rule_id: "vinaiyecham_akara_migum".into(),
            rule_title: "அகர ஈற்று வினையெச்சம் — செயவென் எச்சம் (வல்லினம் மிகும்)".into(),
            reason: format!("'{}' என்ற அகர ஈற்று வினையெச்சத்தின் பின் வல்லினம் மிகும்.", clean),
            example: "வரச் சொன்னான், படிக்கத் தொடங்கினான்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    // 6B. Adverbial -ஆக / -மாய் suffixes (92.5%-98.3% doubled in corpus)
    if clean.chars().count() >= 4
        && (clean.ends_with("ாக") || clean.ends_with("ஆக") || clean.ends_with("மாய்"))
        && clean != "ஆக"
    {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "adverb".into(),
            grammar_tag: "vinaiyecham_aaga_aay".into(),
            source_reference: "நன்னூல் 165 / தொல்காப்பியம்".into(),
            sandhi_expectation: "migum".into(),
            rule_id: "vinaiyecham_aaga_aay_migum".into(),
            rule_title: "ஆக / ஆய் ஈற்று வினையடை (வல்லினம் மிகும்)".into(),
            reason: format!("'{}' என்பது -ஆக/-ஆய் ஈற்று வினையடை என்பதால் பின் வல்லினம் மிகும்.", clean),
            example: "முன்பாகப் பேசினார், உண்மையாகச் சொன்னார், விரோதமாய்ப் பேசினான்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    // 7. Run FST morphological transducer
    let morph = analyze_tamil_morphology(&clean, dict_opt);
    if let Some(best) = morph.best {
        let mut has_clitic_migaathu = false;
        let mut case_seg: Option<&MorphemeSegment> = None;
        let mut png_seg: Option<&MorphemeSegment> = None;
        let mut plural_seg: Option<&MorphemeSegment> = None;

        for seg in &best.morphemes {
            match seg.role.as_str() {
                "clitic" => {
                    if seg.form != "தான்" && seg.form != "மட்டும்" && seg.form != "கூட" {
                        has_clitic_migaathu = true;
                    }
                }
                "case" => case_seg = Some(seg),
                "png" => png_seg = Some(seg),
                "plural" => plural_seg = Some(seg),
                _ => {}
            }
        }

        // Clitic (-உம், -ஏ, -ஓ, -ஆ) -> migathu
        if has_clitic_migaathu && case_seg.is_none() {
            return WordGrammarProfile {
                word: clean.clone(),
                root: best.root,
                pos: best.pos,
                grammar_tag: "clitic_idaichol".into(),
                source_reference: "நன்னூல் 166".into(),
                sandhi_expectation: "migathu".into(),
                rule_id: "idaichol_migaathu".into(),
                rule_title: "இடைச்சொல் ஈறு (உம்/ஏ/ஓ/ஆ — வல்லினம் மிகா இடம்)".into(),
                reason: format!("'{}' இடைச்சொல் (உம்/ஏ/ஓ/ஆ) பெற்று வருவதால் வல்லினம் மிகாது.", clean),
                example: "அவனும் சென்றான், நீயே சொல்".into(),
                subject_agreement: None,
                verb_agreement: png_seg.and_then(|p| png_agreement_code(&p.form)).map(str::to_string),
            };
        }

        // Case-based Sandhi (வேற்றுமைப் புணர்ச்சி)
        if let Some(cs) = case_seg {
            if cs.label.contains("2-ஆம் வேற்றுமை") {
                return WordGrammarProfile {
                    word: clean.clone(),
                    root: best.root,
                    pos: "noun".into(),
                    grammar_tag: "case_2_accusative".into(),
                    source_reference: "தொல்காப்பியம் / நன்னூல் 165".into(),
                    sandhi_expectation: "migum".into(),
                    rule_id: "vetrumai_2_migum".into(),
                    rule_title: "2-ஆம் வேற்றுமை விரி (ஐ — வல்லினம் மிகும்)".into(),
                    reason: format!("'{}' இரண்டாம் வேற்றுமை உருபு (ஐ) பெற்றுள்ளதால் பின் வல்லினம் மிகும்.", clean),
                    example: "புத்தகத்தைப் படி, பாடத்தைக் கேள்".into(),
                    subject_agreement: None,
                    verb_agreement: None,
                };
            }
            if cs.label.contains("4-ஆம் வேற்றுமை") {
                return WordGrammarProfile {
                    word: clean.clone(),
                    root: best.root,
                    pos: "noun".into(),
                    grammar_tag: "case_4_dative".into(),
                    source_reference: "தொல்காப்பியம் / நன்னூல் 165".into(),
                    sandhi_expectation: "migum".into(),
                    rule_id: "vetrumai_4_migum".into(),
                    rule_title: "4-ஆம் வேற்றுமை விரி (கு — வல்லினம் மிகும்)".into(),
                    reason: format!("'{}' நான்காம் வேற்றுமை உருபு (கு) பெற்றுள்ளதால் பின் வல்லினம் மிகும்.", clean),
                    example: "பள்ளிக்குச் சென்றான், எனக்குக் கொடு".into(),
                    subject_agreement: None,
                    verb_agreement: None,
                };
            }
            let is_false_6th_vanthodar = cs.form == "து" && is_vanthodar_kutriyalugaram(&clean);
            if !is_false_6th_vanthodar
                && (cs.label.contains("3-ஆம் வேற்றுமை")
                    || cs.label.contains("5-ஆம் வேற்றுமை")
                    || cs.label.contains("6-ஆம் வேற்றுமை")
                    || cs.label.contains("7-ஆம் வேற்றுமை"))
            {
                return WordGrammarProfile {
                    word: clean.clone(),
                    root: best.root,
                    pos: "noun".into(),
                    grammar_tag: "case_3_5_6_7".into(),
                    source_reference: "நன்னூல் 166".into(),
                    sandhi_expectation: "migathu".into(),
                    rule_id: "vetrumai_3_5_6_7_migaathu".into(),
                    rule_title: "3, 5, 6, 7-ஆம் வேற்றுமை (வல்லினம் மிகா இடம்)".into(),
                    reason: format!("'{}' {} பெற்றுள்ளதால் பின் வல்லினம் மிகாது.", clean, cs.label),
                    example: "அவனால் செய்யப்பட்டது, வீட்டில் பார்த்தேன், மரத்திலிருந்து பழம்".into(),
                    subject_agreement: None,
                    verb_agreement: None,
                };
            }
        }

        // Finite verb (வினைமுற்று)
        if let Some(ps) = png_seg {
            let v_agr = png_agreement_code(&ps.form).map(str::to_string);
            return WordGrammarProfile {
                word: clean.clone(),
                root: best.root,
                pos: "verb".into(),
                grammar_tag: "finite_verb".into(),
                source_reference: "நன்னூல் 166".into(),
                sandhi_expectation: "migathu".into(),
                rule_id: "vinaimutru_migaathu".into(),
                rule_title: "வினைமுற்றுத் தொடர் (வல்லினம் மிகா இடம்)".into(),
                reason: format!("'{}' என்பது வினைமுற்று ஆதலால் பின் வல்லினம் மிகாது.", clean),
                example: "படித்தான் பையன், சென்றார்கள் மாணவர்கள்".into(),
                subject_agreement: None,
                verb_agreement: v_agr,
            };
        }

        // Plural noun without 2nd/4th case -> migathu
        if plural_seg.is_some() {
            let is_human_plural = clean.ends_with("ர்கள்")
                || clean.ends_with("மார்கள்")
                || matches!(
                    clean.as_str(),
                    "குழந்தைகள்" | "பிள்ளைகள்" | "பெண்கள்" | "ஆண்கள்" | "மக்கள்" | "அவர்கள்" | "இவர்கள்" | "எவர்கள்"
                );
            return WordGrammarProfile {
                word: clean.clone(),
                root: best.root,
                pos: "noun".into(),
                grammar_tag: "plural_noun".into(),
                source_reference: "நன்னூல் 166".into(),
                sandhi_expectation: "migathu".into(),
                rule_id: "panmai_migaathu".into(),
                rule_title: "பன்மைப் பெயர் (-கள் — வல்லினம் மிகா இடம்)".into(),
                reason: format!("'{}' பன்மை விகுதி (-கள்) பெற்றுள்ளதால் பின் வல்லினம் மிகாது.", clean),
                example: "மாணவர்கள் படித்தார்கள், மரங்கள் பூத்தன".into(),
                subject_agreement: Some(if is_human_plural { "3hp" } else { "3np" }.into()),
                verb_agreement: None,
            };
        }
    }

    // 8. Phonological Kutriyalugaram fallback
    if is_vanthodar_kutriyalugaram(&clean) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "noun".into(),
            grammar_tag: "vanthodar_kutriyalugaram".into(),
            source_reference: "தொல்காப்பியம் குற்றியலுகரப் புணரியல் / நன்னூல் 165".into(),
            sandhi_expectation: "migum".into(),
            rule_id: "van_thodar_migum".into(),
            rule_title: "வன்தொடர்க் குற்றியலுகரம் (வல்லினம் மிகும்)".into(),
            reason: format!("'{}' வன்தொடர்க் குற்றியலுகரச் சொல்லாதலால் பின் வல்லினம் மிகும்.", clean),
            example: "பாட்டுப் பாடினான், எழுத்துப் பிழை, படித்துப் பார்த்தான்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    if is_menthodar_kutriyalugaram(&clean) {
        return WordGrammarProfile {
            word: clean.clone(),
            root: clean.clone(),
            pos: "noun".into(),
            grammar_tag: "menthodar_kutriyalugaram".into(),
            source_reference: "நன்னூல் 166".into(),
            sandhi_expectation: "migathu".into(),
            rule_id: "men_thodar_migaathu".into(),
            rule_title: "மென்தொடர்க் குற்றியலுகரம் (வல்லினம் மிகா இடம்)".into(),
            reason: format!("'{}' மென்தொடர்க் குற்றியலுகரச் சொல்லாதலால் பொதுவாக வல்லினம் மிகாது.", clean),
            example: "மருந்து கொடுத்தான், கரும்பு தின்றான்".into(),
            subject_agreement: None,
            verb_agreement: None,
        };
    }

    WordGrammarProfile {
        word: clean.clone(),
        root: clean,
        pos: "unknown".into(),
        grammar_tag: "general".into(),
        source_reference: String::new(),
        sandhi_expectation: "none".into(),
        rule_id: String::new(),
        rule_title: String::new(),
        reason: String::new(),
        example: String::new(),
        subject_agreement: None,
        verb_agreement: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fst_noun_and_verb_splitting() {
        let mut dict = HashSet::new();
        for w in ["படி", "புத்தகம்", "மரம்", "மாணவர்", "செல்", "வா", "கல்", "நாடு"] {
            dict.insert(w.to_string());
        }

        let res1 = analyze_tamil_morphology("படித்தவர்களுக்கும்", Some(&dict));
        assert_eq!(res1.best.as_ref().unwrap().root, "படி");
        assert!(res1.best.as_ref().unwrap().in_dictionary);

        let res2 = analyze_tamil_morphology("மரத்திலிருந்து", Some(&dict));
        assert_eq!(res2.best.as_ref().unwrap().root, "மரம்");
        assert!(res2.best.as_ref().unwrap().in_dictionary);

        let res3 = analyze_tamil_morphology("சென்றார்கள்", Some(&dict));
        assert_eq!(res3.best.as_ref().unwrap().root, "செல்");
        assert!(res3.best.as_ref().unwrap().in_dictionary);

        let res4 = analyze_tamil_morphology("கல்லை", Some(&dict));
        assert_eq!(res4.best.as_ref().unwrap().root, "கல்");
        assert!(res4.best.as_ref().unwrap().in_dictionary);
    }
}
