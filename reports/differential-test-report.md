# JS vs. Rust/WASM Differential Test Report (Phase 11)

**Generated:** 2026-12-20T17:50:11.733Z
**Reference Engine:** JS Rule Engine (`utils/tamilChecker.ts`) — selected due to higher accuracy and 100% pass rate on `linguistic-cases.jsonl`.
**Total Cases Evaluated:** 107 (77 linguistic + 30 smoke)

## 1. Accuracy & Latency Comparison

| Engine | Dataset | Total | Precision | Recall | F1 | No-Op Acc | Overall Acc | p50 (ms) | p95 (ms) | p99 (ms) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JS (`tamilChecker.ts`) | linguistic-cases | 77 | 100% | 100% | 100% | 100% | 100% | 0.06 | 0.279 | 3.059 |
| Rust/WASM (`wasmBridge.js`) | linguistic-cases | 77 | 100% | 97.5% | 98.73% | 100% | 98.7% | 0.163 | 0.387 | 3.896 |
| JS (`tamilChecker.ts`) | tamil-smoke | 30 | 100% | 43.48% | 60.61% | 100% | 56.67% | 0.064 | 0.238 | 0.316 |
| Rust/WASM (`wasmBridge.js`) | tamil-smoke | 30 | 100% | 34.78% | 51.61% | 100% | 50% | 0.179 | 0.264 | 0.371 |

## 2. Unicode Normalization & Agreement Summary

- **JS NFC vs NFD mismatches:** 0 / 107
- **Rust/WASM NFC vs NFD mismatches:** 0 / 107
- **Flagging Decision Agreement:** 104 / 107 (97.20%)
- **Canonical Rule ID Agreement:** 88 / 107 (82.24%)
- **Suggestion Agreement:** 97 / 107 (90.65%)

## 3. Divergent Cases (19)

| ID | Dataset | Should Flag | Input | JS Output | Rust/WASM Output |
| :--- | :--- | :---: | :--- | :--- | :--- |
| TA-TEST-006 | linguistic-cases | true | கிழக்கு பக்கம் சூரியன் உதித்தது. | கிழக்கு->கிழக்குப்(van_thodar_migum) | உதித்தது.->உதித்தான்(verb_agreement) | கிழக்கு->கிழக்குப்(van_thodar_migum) |
| TA-TEST-014 | linguistic-cases | true | குழந்தை ஓடி போனது. | ஓடி->ஓடிப்(vinaiyecham_migum) | ஓடி->ஓடிப்(vinaiyecham_ikara_migum) |
| TA-TEST-015 | linguistic-cases | true | நீ கடைக்கு போய் பார். | கடைக்கு->கடைக்குப்(case_4_migum) | போய்->போய்ப்(vinaiyecham_migum) | பார்.->பாய்(verb_agreement) | கடைக்கு->கடைக்குப்(vetrumai_4_migum) | போய்->போய்ப்(vinaiyecham_ikara_migum) |
| TA-TEST-016 | linguistic-cases | true | அவன் பாடம் படிக்க சென்றான். | படிக்க->படிக்கச்(vinaiyecham_migum) | படிக்க->படிக்கச்(vinaiyecham_akara_migum) |
| TA-TEST-017 | linguistic-cases | true | சாரை பாம்பு வேகமாகச் சென்றது. | சாரை->சாரைப்(thogai_migum) | சாரை->சாரைப்(vetrumai_2_migum) |
| TA-TEST-018 | linguistic-cases | true | அதுக் கண்டேன். | அதுக்->அது(eluvai_migaathu) | அதுக்->அது(suttu_pronoun_migaathu) |
| TA-TEST-022 | linguistic-cases | true | அவனோடுச் சென்றான். | அவனோடுச்->அவனோடு(case_3_migaathu) | அவனோடுச்->அவனோடு(vetrumai_3_5_6_7_migaathu) |
| TA-TEST-023 | linguistic-cases | true | வீட்டில்ப் புகுந்தான். | வீட்டில்ப்->வீட்டில்(vallinam_migaamai) | வீட்டில்ப்->வீட்டில்(vetrumai_3_5_6_7_migaathu) |
| TA-TEST-024 | linguistic-cases | true | அவர் உண்மையைத் தெரிந்துக் கொண்டார். | தெரிந்துக்->தெரிந்து(men_thodar_migaathu) | தெரிந்துக்->தெரிந்து(vetrumai_3_5_6_7_migaathu) |
| TA-TEST-025 | linguistic-cases | true | அந்தக் பையன் வந்தான். | அந்தக்->அந்தப்(suttu_vina_migum) | NO_OP |
| TA-TEST-032 | linguistic-cases | true | நான் இதனைத் தெரிவித்து கொள்கிறேன். | தெரிவித்து->தெரிவித்துக்கொள்கிறேன்(thunai_vinai_join) | தெரிவித்து->தெரிவித்துக்(van_thodar_migum) |
| TA-TEST-062 | linguistic-cases | true | நல்ல உணவு பழக்கம் அவசியம். | உணவு->உணவுப்(van_thodar_migum) | உணவு->உணவுப்(thogai_migum) |
| TA-TEST-069 | linguistic-cases | true | அந்த பையன் சுவற்றில் கதை எழுதினாள். | அந்த->அந்தப்(suttu_vina_migum) | சுவற்றில்->சுவரில்(marabu_vazhuu) | எழுதினாள்.->எழுதினான்(verb_agreement) | சுவற்றில்->சுவரில்(marabu_vazhuu) | அந்த->அந்தப்(suttu_vina_migum) |
| TA-TEST-073 | linguistic-cases | true | அவள் நாளை பள்ளிக்குச் செல்வான். | நாளை->நாளைப்(thogai_migum) | செல்வான்.->செல்வாள்(verb_agreement) | நாளை->நாளைப்(vetrumai_2_migum) | செல்வான்->செல்வாள்(ezhuvai_payanilai_agreement) |
| ta-gec-000011 | tamil-smoke | true | வானத்தில் பறவைகள் சிறகு விரித்துப் பரந்தன. | பரந்தன.->பரந்தது(verb_agreement) | NO_OP |
| ta-gec-000014 | tamil-smoke | true | தாய் தன் குழந்தையை அன்புடன் வலி நடத்தினாள். | தாய்->தாய்த்(thogai_migum) | NO_OP |
| ta-gec-000015 | tamil-smoke | true | கடலில் அலைகள் வேகமாக கரையை தொட்டன. | கரையை->கரையைத்(case_2_migum) | வேகமாக->வேகமாகக்(vinaiyecham_aaga_aay_migum) | கரையை->கரையைத்(vetrumai_2_migum) |
| ta-gec-000016 | tamil-smoke | true | அந்த பையன் தன் தாய்க்கு உதவி செய்தான். | அந்த->அந்தப்(suttu_vina_migum) | உதவி->உதவிச்(thogai_migum) | அந்த->அந்தப்(suttu_vina_migum) |
| ta-gec-000019 | tamil-smoke | true | பலப் பழங்கள் கூடையில் இருந்தன. | பலப்->பல(en_migaathu) | இருந்தன.->இருந்தாள்(verb_agreement) | பலப்->பல(en_migaathu) |
