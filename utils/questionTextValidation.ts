import type { BlueprintItem, StructuredQuestionContent } from '../types';

const htmlToPlainForValidation = (htmlOrText: string): string => {
  return String(htmlOrText || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li|tr|td|th|blockquote|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#0*160;|&#x0*a0;/gi, ' ')
    .replace(/&quot;|&#0*34;|&#x0*22;/gi, '"')
    .replace(/&ldquo;|&rdquo;/gi, m => (m.toLowerCase() === '&ldquo;' ? '“' : '”'))
    .replace(/&lsquo;|&rsquo;/gi, m => (m.toLowerCase() === '&lsquo;' ? '‘' : '’'))
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\u00a0/g, ' ')
    .trim();
};

export const cleanQuestionPlainOnSave = (text: string): string => {
  let cleaned = String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\s\u00a0]+$/g, '');
  // Collapse trailing double period (e.g. "எழுதுக.." -> "எழுதுக.") while preserving "..." ellipsis
  cleaned = cleaned.replace(/(?<!\.)\.{2}$/, '.');
  return cleaned;
};

export const cleanQuestionHtmlOnSave = (html: string): string => {
  let cleaned = String(html || '');
  // Strip trailing empty blocks and trailing <br> / spaces / &nbsp;
  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned
      .replace(/(?:<(?:p|div)[^>]*>(?:\s|&nbsp;|&#0*160;|&#x0*a0;|<br\s*\/?>)*<\/(?:p|div)>)+$/gi, '')
      .replace(/(?:<br\s*\/?>|\s|&nbsp;|&#0*160;|&#x0*a0;|\u00a0)+$/gi, '')
      .replace(/(?:\s|&nbsp;|&#0*160;|&#x0*a0;|\u00a0|<br\s*\/?>)+(?=<\/(?:p|div)>$)/gi, '');
  }
  // Collapse trailing double period ("..") right before closing tags or end of string
  cleaned = cleaned.replace(/(?<!\.)\.{2}(?=(?:\s|&nbsp;|<[^>]+>)*$)/, '.');
  return cleaned;
};

const cleanStructuredContentOnSave = (content?: StructuredQuestionContent): StructuredQuestionContent | undefined => {
  if (!content) return content;
  if (content.type === 'multiple_choice' && content.multipleChoice) {
    return {
      ...content,
      multipleChoice: {
        ...content.multipleChoice,
        prompt: cleanQuestionHtmlOnSave(content.multipleChoice.prompt || ''),
      },
    };
  }
  if (content.type === 'match_pairs' && content.matchPairs) {
    return {
      ...content,
      matchPairs: {
        ...content.matchPairs,
        prompt: cleanQuestionHtmlOnSave(content.matchPairs.prompt || ''),
      },
    };
  }
  if (content.type === 'profile_table' && content.profileTable) {
    return {
      ...content,
      profileTable: {
        ...content.profileTable,
        prompt: cleanQuestionPlainOnSave(content.profileTable.prompt || ''),
      },
    };
  }
  if (content.type === 'word_sun' && content.wordSun) {
    return {
      ...content,
      wordSun: {
        ...content.wordSun,
        prompt: cleanQuestionPlainOnSave(content.wordSun.prompt || ''),
      },
    };
  }
  if (content.type === 'passage_qa' && content.passageQA) {
    return {
      ...content,
      passageQA: {
        ...content.passageQA,
        prompt: cleanQuestionPlainOnSave(content.passageQA.prompt || ''),
      },
    };
  }
  return content;
};

export const cleanBlueprintItemQuestionsOnSave = (item: BlueprintItem): BlueprintItem => {
  const next: BlueprintItem = { ...item };
  if (typeof next.questionText === 'string') {
    next.questionText = cleanQuestionHtmlOnSave(next.questionText);
  }
  if (typeof next.questionPrompt === 'string') {
    next.questionPrompt = cleanQuestionPlainOnSave(next.questionPrompt);
  }
  if (next.questionContent) {
    next.questionContent = cleanStructuredContentOnSave(next.questionContent);
  }
  if (typeof next.questionTextB === 'string') {
    next.questionTextB = cleanQuestionHtmlOnSave(next.questionTextB);
  }
  if (typeof next.questionPromptB === 'string') {
    next.questionPromptB = cleanQuestionPlainOnSave(next.questionPromptB);
  }
  if (next.questionContentB) {
    next.questionContentB = cleanStructuredContentOnSave(next.questionContentB);
  }
  return next;
};

const BULLET_LINE_PREFIX_RE = /^[•▪○●◦‣⁃∙➢➔✔★❖✅➤▸▹]/;

const isLastLineInBulletList = (rawHtmlOrText: string, plain: string): boolean => {
  const nonEmptyLines = plain.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const lastLine = nonEmptyLines[nonEmptyLines.length - 1] || '';
  if (!lastLine) return false;
  if (BULLET_LINE_PREFIX_RE.test(lastLine)) return true;

  const trimmedHtml = String(rawHtmlOrText || '').replace(
    /(?:<(?:li|p|div)[^>]*>(?:\s|&nbsp;|&#0*160;|&#x0*a0;|<br\s*\/?>)*<\/(?:li|p|div)>|<br\s*\/?>|\s|&nbsp;|&#0*160;|&#x0*a0;|\u00a0)+$/gi,
    ''
  );
  return /<\/ul>(?:\s|<br\s*\/?>|<\/(?:div|p)>)*$/i.test(trimmedHtml);
};

const endsWithHtmlTable = (rawHtmlOrText: string): boolean => {
  const trimmedHtml = String(rawHtmlOrText || '').replace(
    /(?:<(?:p|div)[^>]*>(?:\s|&nbsp;|&#0*160;|&#x0*a0;|<br\s*\/?>)*<\/(?:p|div)>|<br\s*\/?>|\s|&nbsp;|&#0*160;|&#x0*a0;|\u00a0)+$/gi,
    ''
  );
  return /<\/table>(?:\s|<br\s*\/?>|<\/(?:div|p)>)*$/i.test(trimmedHtml);
};

export const validateQuestionTextRules = (
  htmlOrText: string,
  options?: { skipEndPeriod?: boolean; hasSpellIssues?: boolean }
): string[] => {
  const raw = String(htmlOrText || '');
  const plain = htmlToPlainForValidation(raw);
  if (!plain) return [];

  const errors: string[] = [];

  // 1. "சிறு குறிப்பு" split with space
  if (/சிறு\s+குறிப்பு/.test(plain)) {
    errors.push('வினாவில் "சிறு குறிப்பு" எனப் பிரிந்து உள்ளது; "சிறுகுறிப்பு" எனச் சேர்த்து எழுதவும்.');
  }

  // 2. Missing period at the end of the question (brackets () / [] at end do not require a period;
  //    if the last line is in a bullet list, a period is NOT needed and should be removed if present;
  //    if the question ends with a table, a period is NOT needed)
  if (!options?.skipEndPeriod && !endsWithHtmlTable(raw)) {
    const nonEmptyLines = plain.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const lastLine = nonEmptyLines[nonEmptyLines.length - 1] || '';
    if (isLastLineInBulletList(raw, plain)) {
      if (/(?<!\.)\.(?:['"”’])?$/.test(lastLine)) {
        errors.push('கடைசி வரி புல்லட் லிஸ்ட்டில் உள்ளதால் முற்றுப்புள்ளி (.) தேவையில்லை; அதை நீக்கவும்.');
      }
    } else {
      const endsWithPunctuation = /[.?!)\]]$/.test(plain) || /[.?!)\]]['"”’]$/.test(plain);
      if (!endsWithPunctuation) {
        errors.push('வினா முடிவில் முற்றுப்புள்ளி (.) இல்லை.');
      }
    }
  }

  const paragraphs = plain.split(/\r?\n/);

  // 2b. Directive/imperative verbs ending in "...க?" (e.g. "தயார் செய்க?", "எழுதுக?") must use "." instead of "?"
  const directiveQuestionMark = paragraphs.some(paragraph =>
    /(?:^|[\s"“'‘(])[\u0B80-\u0BFF]+(?<!\u0BBE)க\?(?:['"”’])?(?=\s|$)/.test(paragraph)
  );
  if (directiveQuestionMark) {
    errors.push('ஏவல்/வியங்கோள் தொடர் (எ.கா: "தயார் செய்க", "எழுதுக") முடிவில் வினாக்குறி (?) வரக்கூடாது; முற்றுப்புள்ளி (.) இடவும்.');
  }

  // 3. Sentence ended with "." and next word started without space (within the same paragraph only; ignore single-letter initials like "பி.வி" or "A.B")
  const missingSpaceAfterDotPattern =
    /(?<=(?:[\u0B83\u0B85-\u0BB9\u0BD0][\u0B82\u0BBE-\u0BCD\u0BD7]*|[a-zA-Z0-9]){2})\.(?=[\u0B80-\u0BFFa-zA-Z])/;
  const missingSpaceAfterDot = paragraphs.some(paragraph => missingSpaceAfterDotPattern.test(paragraph));
  if (missingSpaceAfterDot) {
    errors.push('வாக்கியம் முடிந்தபின் முற்றுப்புள்ளிக்கு (.) அடுத்து முறையான இடைவெளி விடப்படவில்லை.');
  }

  // 3b. Space before period at end of sentence (e.g. "பி.வி அகிலாண்டம் .")
  const spaceBeforeDot = paragraphs.some(paragraph => /\S[ \t]+\.(?!\.)/.test(paragraph));
  if (spaceBeforeDot) {
    errors.push('வாக்கியம் முடிவில் இடைவெளி விட்டு முற்றுப்புள்ளி (.) இடப்பட்டுள்ளது; இடைவெளியின்றி முற்றுப்புள்ளி இடவும்.');
  }

  // 3c. Space before comma (e.g. "வைக்க ,சமூக" or "வைக்க , சமூக")
  const spaceBeforeComma = paragraphs.some(paragraph => /\S[ \t]+,/.test(paragraph));
  if (spaceBeforeComma) {
    errors.push('காற்புள்ளிக்கு (,) முன் இடைவெளி இருக்கக் கூடாது.');
  }

  // 3d. Space after "(" or before ")" (e.g. "( i)", "(i )", "( i )", "i )")
  const invalidParenSpacing = paragraphs.some(paragraph => /\([ \t]+|\S[ \t]+\)/.test(paragraph));
  if (invalidParenSpacing) {
    errors.push('அடைப்புக்குறிக்குள் "(i)" அல்லது "i)" போல இடைவெளியின்றி எழுதவும்; "(" பின் அல்லது ")" முன் இடைவெளி இருக்கக் கூடாது.');
  }

  // 3e. Missing space after ")" (e.g. "(i)சரி", "(i)தவறு", "i)சரி")
  const missingSpaceAfterParen = paragraphs.some(paragraph => /\)[\u0B80-\u0BFFa-zA-Z0-9]/.test(paragraph));
  if (missingSpaceAfterParen) {
    errors.push('அடைப்புக்குறி ")" க்குப் பின் இடைவெளி விடாமல் எழுதப்பட்டுள்ளது; ")" அடுத்து இடைவெளி இடவும்.');
  }

  // 4. Unmatched or mismatched quotes (double / single / curly)
  const withoutEnglishContractions = plain.replace(/[A-Za-z]'[A-Za-z]/g, '');
  const straightDoubleCount = (withoutEnglishContractions.match(/"/g) || []).length;
  const openCurlyDouble = (withoutEnglishContractions.match(/“/g) || []).length;
  const closeCurlyDouble = (withoutEnglishContractions.match(/”/g) || []).length;
  const straightSingleCount = (withoutEnglishContractions.match(/'/g) || []).length;
  const openCurlySingle = (withoutEnglishContractions.match(/‘/g) || []).length;
  const closeCurlySingle = (withoutEnglishContractions.match(/’/g) || []).length;

  if (
    straightDoubleCount % 2 !== 0 ||
    openCurlyDouble !== closeCurlyDouble ||
    straightSingleCount % 2 !== 0 ||
    openCurlySingle !== closeCurlySingle
  ) {
    errors.push('மேற்கோள் குறிகள் (" / \') சரியாகத் தொடங்கப்படவில்லை அல்லது முடிக்கப்படவில்லை.');
  }

  // 5. Quote adjacent to words without space
  const missingQuoteSpace =
    /[\u0B80-\u0BFFa-zA-Z0-9]["”][\u0B80-\u0BFFa-zA-Z0-9]/.test(withoutEnglishContractions) ||
    /[\u0B80-\u0BFF]['’][\u0B80-\u0BFFa-zA-Z0-9]/.test(withoutEnglishContractions) ||
    /[\u0B80-\u0BFFa-zA-Z0-9]['’][\u0B80-\u0BFF]/.test(withoutEnglishContractions) ||
    /[\u0B80-\u0BFFa-zA-Z0-9][“‘]/.test(withoutEnglishContractions) ||
    /[”’][\u0B80-\u0BFFa-zA-Z0-9]/.test(withoutEnglishContractions);
  if (missingQuoteSpace) {
    errors.push('மேற்கோள் குறிக்கு (" / \') முன் அல்லது பின் முறையான இடைவெளி விடப்படவில்லை.');
  }

  // 5b. Space right after opening quote or right before closing quote (e.g. '" நனிபசு', '"நனிபசு "')
  // Pair straight quotes across the full text so multi-line quotes (e.g. poem lines separated by Enter) are paired properly.
  const hasStraightQuoteInnerSpace = (text: string, quoteChar: '"' | "'"): boolean => {
    const idxs: number[] = [];
    for (let i = 0; i < text.length; i++) {
      if (text[i] === quoteChar) idxs.push(i);
    }
    for (let p = 0; p + 1 < idxs.length; p += 2) {
      const inner = text.slice(idxs[p] + 1, idxs[p + 1]);
      if (/^[ \t]|[ \t]$/.test(inner)) return true;
    }
    if (idxs.length % 2 !== 0) {
      const tail = text.slice(idxs[idxs.length - 1] + 1);
      if (/^[ \t]+\S/.test(tail)) return true;
    }
    return false;
  };
  const hasInnerQuoteSpace =
    /[“‘][ \t]+|\S[ \t]+[”’]/.test(withoutEnglishContractions) ||
    hasStraightQuoteInnerSpace(withoutEnglishContractions, '"') ||
    hasStraightQuoteInnerSpace(withoutEnglishContractions, "'");
  if (hasInnerQuoteSpace) {
    errors.push('மேற்கோள் குறிக்கு (" / \') உள்புறம் தேவையற்ற இடைவெளி இருக்கக் கூடாது.');
  }

  // 5c. Space before "-" without space after "-" (e.g. "பாலும் -தென்னை")
  const missingSpaceAfterSpacedHyphen = paragraphs.some(paragraph => /\S[ \t]+-[\u0B80-\u0BFFa-zA-Z]/.test(paragraph));
  if (missingSpaceAfterSpacedHyphen) {
    errors.push('"-" குறிக்கு முன் இடைவெளி இருந்தால், அதன் பின்னும் இடைவெளி இடவும் (எ.கா: பாலும் - தென்னை).');
  }

  // 6. Number + ஆம் / இல் / உம் without "-" hyphen
  if (/\d+\s*ஆம்(?![\u0B80-\u0BFF])/.test(plain)) {
    errors.push('எண் மற்றும் "ஆம்" இடையே "-" இணைப்புக்குறி இருக்க வேண்டும் (எ.கா: 5-ஆம்).');
  }
  if (/\d+\s*இல்(?![\u0B80-\u0BFF])/.test(plain)) {
    errors.push('எண் மற்றும் "இல்" இடையே "-" இணைப்புக்குறி இருக்க வேண்டும் (எ.கா: 5-இல்).');
  }
  if (/\d+\s*உம்(?![\u0B80-\u0BFF])/.test(plain)) {
    errors.push('எண் மற்றும் "உம்" இடையே "-" இணைப்புக்குறி இருக்க வேண்டும் (எ.கா: 5-உம்).');
  }

  // 7. Red-marked spelling errors in HTML or active spellIssues (ignore green grammar/positive highlights)
  if (
    options?.hasSpellIssues ||
    /tm-error-word|spell-error|data-type=["']spell(?:ing)?["']|text-(?:red|rose)-\d+|color:\s*(?:red|#dc2626|#ef4444|#b91c1c)/i.test(raw)
  ) {
    errors.push('வினாவில் சிவப்பில் குறிக்கப்பட்ட எழுத்துப்பிழைகள் உள்ளன; அவற்றைச் சரிசெய்யவும்.');
  }

  // 8. Two or more consecutive spaces between words (or after a period)
  if (paragraphs.some(p => /[^\s\n] {2,}[^\s\n]/.test(p) || /\. {2,}/.test(p))) {
    errors.push('வினாவில் தொடர்ந்து இரண்டு இடைவெளிகள் (double space) உள்ளன; ஒரு இடைவெளி மட்டும் இடவும்.');
  }

  return errors;
};

export interface QuestionErrorHighlight {
  snippet: string;
  reason: string;
}

export const findQuestionTextErrorHighlights = (htmlOrText: string): QuestionErrorHighlight[] => {
  const raw = String(htmlOrText || '');
  const plain = htmlToPlainForValidation(raw);
  if (!plain) return [];

  const found: QuestionErrorHighlight[] = [];
  if (isLastLineInBulletList(raw, plain)) {
    const nonEmptyLines = plain.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const lastLine = nonEmptyLines[nonEmptyLines.length - 1] || '';
    if (/(?<!\.)\.(?:['"”’])?$/.test(lastLine)) {
      const withoutBullet = lastLine.replace(BULLET_LINE_PREFIX_RE, '').trim();
      const snippet = withoutBullet.match(/\S+(?:\.(?:['"”’])?)$/)?.[0] || withoutBullet;
      if (snippet) {
        found.push({
          snippet,
          reason: 'புல்லட் லிஸ்ட் கடைசி வரியில் முற்றுப்புள்ளி (.) தேவையில்லை; நீக்கவும்',
        });
      }
    }
  }
  const addMatches = (regex: RegExp, reason: string) => {
    const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
    const re = new RegExp(regex.source, flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(plain)) !== null) {
      if (m[0]) found.push({ snippet: m[0], reason });
    }
  };

  addMatches(/சிறு\s+குறிப்பு/, '"சிறுகுறிப்பு" எனச் சேர்த்து எழுதவும்');
  addMatches(
    /(?:^|(?<=[\s"“'‘(]))[\u0B80-\u0BFF]+(?<!\u0BBE)க\?/,
    'ஏவல்/வியங்கோள் தொடர் முடிவில் "?" வரக்கூடாது; முற்றுப்புள்ளி (.) இடவும்'
  );
  addMatches(
    /(?:[\u0B83\u0B85-\u0BB9\u0BD0][\u0B82\u0BBE-\u0BCD\u0BD7]*|[a-zA-Z0-9]){2,}\.[\u0B80-\u0BFFa-zA-Z]+/,
    'முற்றுப்புள்ளிக்கு (.) அடுத்து இடைவெளி இல்லை'
  );
  addMatches(/\S[ \t]+\.(?!\.)/, 'முற்றுப்புள்ளிக்கு (.) முன் இடைவெளி இருக்கக் கூடாது');
  addMatches(/\S[ \t]+,/, 'காற்புள்ளிக்கு (,) முன் இடைவெளி இருக்கக் கூடாது');
  addMatches(/\([ \t]+|\S[ \t]+\)/, 'அடைப்புக்குறி "(" பின் அல்லது ")" முன் இடைவெளி இருக்கக் கூடாது');
  addMatches(/\)[\u0B80-\u0BFFa-zA-Z0-9]+/, 'அடைப்புக்குறி ")" க்குப் பின் இடைவெளி இல்லை');
  addMatches(/[\u0B80-\u0BFFa-zA-Z0-9]["”][\u0B80-\u0BFFa-zA-Z0-9]/, 'மேற்கோள் குறிக்கு அடுத்து இடைவெளி இல்லை');
  addMatches(/[\u0B80-\u0BFF]['’][\u0B80-\u0BFFa-zA-Z0-9]/, 'மேற்கோள் குறிக்கு அடுத்து இடைவெளி இல்லை');
  addMatches(/[\u0B80-\u0BFFa-zA-Z0-9]['’][\u0B80-\u0BFF]/, 'மேற்கோள் குறிக்கு முன் இடைவெளி இல்லை');
  addMatches(/[\u0B80-\u0BFFa-zA-Z0-9][“‘]/, 'மேற்கோள் குறிக்கு முன் இடைவெளி இல்லை');
  addMatches(/[”’][\u0B80-\u0BFFa-zA-Z0-9]/, 'மேற்கோள் குறிக்கு அடுத்து இடைவெளி இல்லை');
  addMatches(/[“‘][ \t]+\S|\S[ \t]+[”’]/, 'மேற்கோள் குறிக்கு உள்புறம் தேவையற்ற இடைவெளி இருக்கக் கூடாது');
  addMatches(/(?:^|(?<=[\s(\[]))["'][ \t]+\S/, 'மேற்கோள் குறிக்கு உள்புறம் தேவையற்ற இடைவெளி இருக்கக் கூடாது');
  addMatches(/\S[ \t]+-[\u0B80-\u0BFFa-zA-Z]+/, '"-" குறிக்கு முன் இடைவெளி இருந்தால் பின்னும் இடைவெளி வேண்டும்');

  // Highlight unmatched / unclosed quotes (" / ' / “ ” / ‘ ’)
  const withoutEnglishContractions = plain.replace(/[A-Za-z]'[A-Za-z]/g, '   ');
  const getQuoteSnippetAt = (src: string, idx: number): string => {
    const after = src.slice(idx).match(/^["'“”‘’]\S*/)?.[0];
    if (after && after.length > 1) return after;
    const before = src.slice(0, idx + 1).match(/\S*["'“”‘’]$/)?.[0];
    return before || src[idx];
  };
  const findAllIndices = (src: string, ch: string): number[] => {
    const idxs: number[] = [];
    for (let i = 0; i < src.length; i++) {
      if (src[i] === ch) idxs.push(i);
    }
    return idxs;
  };
  const doubleIdxs = findAllIndices(withoutEnglishContractions, '"');
  if (doubleIdxs.length % 2 !== 0) {
    const idx = doubleIdxs[doubleIdxs.length - 1];
    found.push({
      snippet: getQuoteSnippetAt(plain, idx),
      reason: 'மேற்கோள் குறி (") சரியாகத் தொடங்கப்படவில்லை அல்லது முடிக்கப்படவில்லை',
    });
  }
  const singleIdxs = findAllIndices(withoutEnglishContractions, "'");
  if (singleIdxs.length % 2 !== 0) {
    const idx = singleIdxs[singleIdxs.length - 1];
    found.push({
      snippet: getQuoteSnippetAt(plain, idx),
      reason: "மேற்கோள் குறி (') சரியாகத் தொடங்கப்படவில்லை அல்லது முடிக்கப்படவில்லை",
    });
  }
  const openCurlyDoubleIdxs = findAllIndices(withoutEnglishContractions, '“');
  const closeCurlyDoubleIdxs = findAllIndices(withoutEnglishContractions, '”');
  if (openCurlyDoubleIdxs.length > closeCurlyDoubleIdxs.length) {
    const idx = openCurlyDoubleIdxs[openCurlyDoubleIdxs.length - 1];
    found.push({
      snippet: getQuoteSnippetAt(plain, idx),
      reason: 'மேற்கோள் குறி (“) தொடங்கப்பட்டுள்ளது ஆனால் முடிக்கப்படவில்லை',
    });
  } else if (closeCurlyDoubleIdxs.length > openCurlyDoubleIdxs.length) {
    const idx = closeCurlyDoubleIdxs[closeCurlyDoubleIdxs.length - 1];
    found.push({
      snippet: getQuoteSnippetAt(plain, idx),
      reason: 'மேற்கோள் குறி (”) தொடங்கப்படாமல் முடிக்கப்பட்டுள்ளது',
    });
  }
  const openCurlySingleIdxs = findAllIndices(withoutEnglishContractions, '‘');
  const closeCurlySingleIdxs = findAllIndices(withoutEnglishContractions, '’');
  if (openCurlySingleIdxs.length > closeCurlySingleIdxs.length) {
    const idx = openCurlySingleIdxs[openCurlySingleIdxs.length - 1];
    found.push({
      snippet: getQuoteSnippetAt(plain, idx),
      reason: 'மேற்கோள் குறி (‘) தொடங்கப்பட்டுள்ளது ஆனால் முடிக்கப்படவில்லை',
    });
  } else if (closeCurlySingleIdxs.length > openCurlySingleIdxs.length) {
    const idx = closeCurlySingleIdxs[closeCurlySingleIdxs.length - 1];
    found.push({
      snippet: getQuoteSnippetAt(plain, idx),
      reason: 'மேற்கோள் குறி (’) தொடங்கப்படாமல் முடிக்கப்பட்டுள்ளது',
    });
  }
  addMatches(/\d+\s*(?:ஆம்|இல்|உம்)(?![\u0B80-\u0BFF])/, 'எண்ணிற்கு அடுத்து "-" இணைப்புக்குறி தேவை');
  addMatches(/[^\s\n] {2,}[^\s\n]/, 'தொடர்ந்து இரண்டு இடைவெளிகள் (double space) உள்ளன');

  const seen = new Set<string>();
  return found.filter(item => {
    const key = `${item.snippet}|${item.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const findDoubleSpaceHighlights = (htmlOrText: string): QuestionErrorHighlight[] => {
  const plain = htmlToPlainForValidation(String(htmlOrText || ''));
  if (!plain) return [];
  const matches = plain.match(/[^\s\n] {2,}[^\s\n]/g) || [];
  const seen = new Set<string>();
  return matches
    .filter(snippet => {
      if (seen.has(snippet)) return false;
      seen.add(snippet);
      return true;
    })
    .map(snippet => ({
      snippet,
      reason: 'தொடர்ந்து இரண்டு இடைவெளிகள் (double space) உள்ளன',
    }));
};

export const syncQuestionEditorCssHighlights = (
  editorEl: HTMLElement | null,
  snippets: string[],
  highlightName = 'qp-text-error'
) => {
  const cssHighlights = (globalThis as any)?.CSS?.highlights;
  const HighlightCtor = (globalThis as any)?.Highlight;
  if (!cssHighlights || !HighlightCtor) return;

  if (typeof document !== 'undefined' && highlightName === 'qp-text-error' && !document.getElementById('qp-text-error-highlight-style')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'qp-text-error-highlight-style';
    styleEl.textContent = '::highlight(qp-text-error) { background-color: #fee2e2; color: #991b1b; text-decoration: wavy underline #dc2626; }';
    document.head.appendChild(styleEl);
  }

  const existing = cssHighlights.get(highlightName) || new HighlightCtor();
  if (editorEl) {
    // Remove previous ranges belonging to this editor
    for (const r of Array.from(existing) as Range[]) {
      if (editorEl.contains(r.startContainer)) existing.delete(r);
    }
    if (snippets.length > 0) {
      const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT);
      let node: Text | null;
      while ((node = walker.nextNode() as Text | null)) {
        const txt = (node.nodeValue || '').replace(/\u00a0/g, ' ');
        if (!txt) continue;
        for (const snippet of snippets) {
          let idx = txt.indexOf(snippet);
          while (idx !== -1) {
            const range = document.createRange();
            range.setStart(node, idx);
            range.setEnd(node, idx + snippet.length);
            existing.add(range);
            idx = txt.indexOf(snippet, idx + snippet.length);
          }
        }
      }
    }
  }
  if (existing.size > 0) {
    cssHighlights.set(highlightName, existing);
  } else {
    cssHighlights.delete(highlightName);
  }
};

export const getQuestionTextValidationErrorsForSide = (
  item: BlueprintItem,
  optionB: boolean,
  hasSpellIssues = false
): string[] => {
  const content = optionB ? item.questionContentB : item.questionContent;
  const qText = optionB ? item.questionTextB : item.questionText;

  let targetHtmlOrText = qText || '';
  if (content?.type === 'multiple_choice' && content.multipleChoice) {
    targetHtmlOrText = content.multipleChoice.prompt || '';
  } else if (content?.type === 'match_pairs' && content.matchPairs) {
    targetHtmlOrText = content.matchPairs.prompt || '';
  } else if (content?.type === 'profile_table' && content.profileTable) {
    targetHtmlOrText = content.profileTable.prompt || '';
  } else if (content?.type === 'word_sun' && content.wordSun) {
    targetHtmlOrText = content.wordSun.prompt || '';
  } else if (content?.type === 'passage_qa' && content.passageQA) {
    targetHtmlOrText = content.passageQA.prompt || '';
  }

  const qMode = optionB ? item.mobileQuestionTextModeB : item.mobileQuestionTextMode;
  const qBlocks = optionB ? item.questionBlocksB : item.questionBlocks;
  const activeBlockType = qMode || qBlocks?.[0]?.type;
  const skipEndPeriod = activeBlockType === 'list' || activeBlockType === 'split_list' || activeBlockType === 'table';

  return validateQuestionTextRules(targetHtmlOrText, { hasSpellIssues, skipEndPeriod });
};
