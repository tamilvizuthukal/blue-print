'use strict';

/**
 * Long-Sentence & Clause-Level Tamil Analyzer (Part G).
 *
 * Splits complex/compound Tamil sentences into clauses at punctuation (;, ,)
 * and Tamil clause connectors (ஆனால், எனவே, அதனால், ஏனெனில், etc.) while
 * preserving exact UTF-16 offsets, original structure, and punctuation.
 */

const subjectVerbChecker = require('./subjectVerbChecker');
const semanticGuard = require('./semanticGuard');

const CLAUSE_CONNECTORS = new Set([
  'ஆனால்',
  'எனவே',
  'ஆகையால்',
  'அதனால்',
  'என்றாலும்',
  'இருந்தாலும்',
  'ஏனெனில்',
  'மேலும்',
  'பிறகு',
  'பின்னர்',
  'அப்போது',
]);

const SUBORDINATE_MARKERS = [
  'என்றால்',
  'ஆனால்',
  'போது',
  'பிறகு',
  'முன்பு',
  'ஏனெனில்',
  'என்றாலும்',
  'இருந்தாலும்',
];

/**
 * Detect clause boundaries inside a single sentence without losing offsets.
 * @param {string} sentenceText
 * @param {number} [baseOffset=0]
 * @returns {Array<{text: string, start: number, end: number, clauseType: string, connector: string|null}>}
 */
function detectClauses(sentenceText, baseOffset = 0) {
  const norm = String(sentenceText || '').normalize('NFC');
  if (!norm.trim()) return [];

  const clauses = [];
  let clauseStart = 0;

  // Scan tokens with offsets to split cleanly on `;` or clause connectors
  const tokenRe = /\S+/g;
  let m;
  let pendingConnector = null;

  while ((m = tokenRe.exec(norm)) !== null) {
    const raw = m[0];
    const clean = raw.replace(/[.,;:!?'"“”‘’()[\]{}]/g, '');
    const tokStart = m.index;
    const tokEnd = m.index + raw.length;

    const endsWithSemi = raw.endsWith(';');
    const isConnector = CLAUSE_CONNECTORS.has(clean);

    if (isConnector && tokStart > clauseStart) {
      const slice = norm.slice(clauseStart, tokStart);
      const trimmed = slice.trim();
      if (trimmed) {
        const leadWs = slice.length - slice.trimStart().length;
        const absStart = baseOffset + clauseStart + leadWs;
        clauses.push({
          text: trimmed,
          start: absStart,
          end: absStart + trimmed.length,
          clauseType: SUBORDINATE_MARKERS.some((sm) => trimmed.includes(sm)) ? 'subordinate' : 'main',
          connector: pendingConnector,
        });
      }
      pendingConnector = clean;
      clauseStart = tokEnd;
    } else if (endsWithSemi) {
      const slice = norm.slice(clauseStart, tokEnd);
      const trimmed = slice.trim();
      if (trimmed) {
        const leadWs = slice.length - slice.trimStart().length;
        const absStart = baseOffset + clauseStart + leadWs;
        clauses.push({
          text: trimmed,
          start: absStart,
          end: absStart + trimmed.length,
          clauseType: SUBORDINATE_MARKERS.some((sm) => trimmed.includes(sm)) ? 'subordinate' : 'main',
          connector: pendingConnector,
        });
      }
      pendingConnector = ';';
      clauseStart = tokEnd;
    }
  }

  if (clauseStart < norm.length) {
    const slice = norm.slice(clauseStart);
    const trimmed = slice.trim();
    if (trimmed) {
      const leadWs = slice.length - slice.trimStart().length;
      const absStart = baseOffset + clauseStart + leadWs;
      clauses.push({
        text: trimmed,
        start: absStart,
        end: absStart + trimmed.length,
        clauseType: SUBORDINATE_MARKERS.some((sm) => trimmed.includes(sm)) ? 'subordinate' : 'main',
        connector: pendingConnector,
      });
    }
  }

  return clauses;
}

/**
 * Analyze multi-clause Tamil sentences:
 * 1. Runs per-clause subject-verb agreement (when > 1 clause).
 * 2. Propagates explicit subject GNP to a following pro-drop clause only when
 *    the following clause has no explicit subject and ends in a conflicting 3rd-person finite verb.
 *
 * @param {string} sentenceText
 * @param {number} [baseOffset=0]
 * @returns {{ clauses: Array<object>, issues: Array<object> }}
 */
function analyzeLongSentence(sentenceText, baseOffset = 0) {
  const norm = String(sentenceText || '').normalize('NFC');
  const clauses = detectClauses(norm, baseOffset);
  if (clauses.length <= 1) {
    return { clauses, issues: [] };
  }

  const issues = [];
  let inheritedSubject = null;

  for (const clause of clauses) {
    // Run deterministic S-V check within each clause
    const localSv = subjectVerbChecker.checkSubjectVerbAgreement(clause.text);
    for (const issue of localSv) {
      const cand = {
        ...issue,
        start: clause.start + issue.start,
        end: clause.start + issue.end,
        source_engine: 'clause_analyzer',
        rule_id: issue.rule_id || 'cross_clause_agreement',
      };
      const guarded = semanticGuard.guardChange(norm, cand);
      if (!guarded.semantic_risk) {
        issues.push(guarded);
      }
    }

    // Track explicit subject in this clause for pro-drop inheritance
    const tokens = clause.text.split(/\s+/).map((t) => t.replace(/[.,;:!?'"“”‘’()[\]{}]/g, '')).filter(Boolean);
    if (tokens.length === 0) continue;

    const lastRaw = clause.text.trim().split(/\s+/).pop() || '';
    const lastClean = lastRaw.replace(/[.,;:!?'"“”‘’()[\]{}]/g, '');
    const verbGnp = subjectVerbChecker.inferFiniteVerbGnp(lastClean);
    const isNeuterVerb = verbGnp === 'neuter_sg' || verbGnp === 'neuter_pl';

    let explicitSubj = null;
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const gnp = subjectVerbChecker.inferSubjectGnp(tokens[i]);
      if (!gnp) continue;
      const isNeuterSubj = gnp === 'neuter_sg' || gnp === 'neuter_pl';
      if (isNeuterSubj && !isNeuterVerb) continue;
      explicitSubj = { word: tokens[i], gnp };
      break;
    }

    if (explicitSubj) {
      inheritedSubject = explicitSubj;
    } else if (inheritedSubject && tokens.length >= 2) {
      // Only flag pro-drop mismatch if both are 3rd-person human/neuter mismatch (never override 1st/2nd person)
      const isInheritedHuman3 = ['male', 'female', 'honorific_sg', 'honorific_pl'].includes(inheritedSubject.gnp);
      const isVerbHuman3 = ['male', 'female', 'honorific_sg', 'honorific_pl'].includes(verbGnp);
      if (verbGnp && isInheritedHuman3 && isVerbHuman3 && verbGnp !== inheritedSubject.gnp) {
        const suggestion = subjectVerbChecker.inflectVerbToTarget(lastClean, inheritedSubject.gnp);
        if (suggestion && suggestion !== lastClean) {
          const idx = clause.text.lastIndexOf(lastClean);
          if (idx !== -1) {
            const cand = {
              start: clause.start + idx,
              end: clause.start + idx + lastClean.length,
              original: lastClean,
              suggestion,
              category: 'subject_verb_agreement',
              confidence: 0.86,
              explanation: `முந்தைய துணைவாக்கிய எழுவாய் '${inheritedSubject.word}' அடிப்படையில் '${lastClean}' என்பது '${suggestion}' என அமைய வேண்டும்.`,
              auto_apply: false,
              source_engine: 'clause_analyzer',
              rule_id: 'cross_clause_sv_agreement',
            };
            const guarded = semanticGuard.guardChange(norm, cand);
            if (!guarded.semantic_risk) {
              issues.push(guarded);
            }
          }
        }
      }
    }
  }

  return { clauses, issues };
}

module.exports = {
  detectClauses,
  analyzeLongSentence,
  CLAUSE_CONNECTORS,
};
