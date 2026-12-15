import Swal from 'sweetalert2';
import { Blueprint, BlueprintItem, Curriculum, ItemFormat, StructuredQuestionContent } from '../types';
import { autoFillQuestionWithAI, AutoFillQuestionRequest } from '../services/db';

export type AutoFillContentMode = 'paragraph' | 'table' | 'list' | 'split_list';

export type AutoFillErrorCode =
  | 'NO_API_KEY'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'AI_ERROR';

export interface AutoFillResponseLike {
  success?: boolean;
  errorCode?: AutoFillErrorCode | string;
  error?: string;
  message?: string;
  itemFormat?: string;
  questionLayout?: 'text' | 'word_sun' | 'profile_table' | 'multiple_choice' | string;
  questionPrompt?: string;
  options?: string[];
  correctIndex?: number;
  answerTitle?: string;
  answerMode?: AutoFillContentMode | string;
  answerParagraph?: string;
  answerPoints?: string[];
  splitItems?: Array<{ label?: string; text?: string; left?: string; right?: string }>;
  answerText?: string;
  tableRows?: string[][];
  bioRows?: Array<{ label: string; value: string }>;
  wordSunCenter?: string;
  wordSunNodes?: string[];
  suggestedMarks?: number;
}

export interface ParsedMCQFromText {
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface DetectedQuestionIntent {
  isSirukurippu: boolean;
  isVaazhkaiKurippu: boolean;
  isSorsuriyan: boolean;
  parsedMcq: ParsedMCQFromText | null;
}

const makeId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export function stripHtmlPlain(html?: string): string {
  if (!html) return '';
  if (typeof document === 'undefined') {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const div = document.createElement('div');
  div.innerHTML = html;
  return (div.textContent || div.innerText || '').replace(/\u00a0/g, ' ').trim();
}

export function formatAutoMark(value: number | string | undefined): string {
  if (value === undefined || value === null || value === '') return '';
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    const str = String(value).trim();
    if (str === '0.5' || str === '.5' || str === '1/2' || str === '½') return '½';
    return str === '0' ? '' : str;
  }
  if (num === 0.5) return '½';
  if (Number.isInteger(num)) return String(num);
  if (Math.abs((num % 1) - 0.5) < 0.01) return `${Math.floor(num)}½`;
  return String(num);
}

/**
 * Distributes totalMarks across `count` items in 0.5-mark increments when possible.
 */
export function distributeAutoMarks(totalMarks: number, count: number): string[] {
  if (count <= 0) return [];
  const total = Number(totalMarks);
  if (!Number.isFinite(total) || total <= 0) {
    return Array.from({ length: count }, () => '1');
  }
  // Convert to half-mark units
  const totalHalves = Math.round(total * 2);
  if (totalHalves >= count) {
    const baseHalves = Math.floor(totalHalves / count);
    const remainder = totalHalves % count;
    return Array.from({ length: count }, (_, idx) => {
      const halves = baseHalves + (idx < remainder ? 1 : 0);
      return formatAutoMark(halves / 2);
    });
  }
  // Fewer half-marks than items: assign 0.5 to the first `totalHalves` items and '' to rest
  return Array.from({ length: count }, (_, idx) => (idx < totalHalves ? '½' : ''));
}

/**
 * Parses inline or multiline MCQ options from question text.
 * Supports Tamil letters (அ, ஆ, இ, ஈ), English letters (a-d / A-D), or numbers (1-4).
 */
export function parseQuestionOptionsFromText(rawText: string): ParsedMCQFromText | null {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  if (!text) return null;

  // Extract optional trailing answer marker like "விடை: (ஆ)" or "Answer: B"
  let correctIndex = -1;
  let cleaned = text;
  const ansMatch = cleaned.match(/(?:^|\n)\s*(?:சரியான\s*விடை|விடை|Answer|Ans)\s*[:\-–]?\s*\(?([அஆஇஈa-dA-D1-4])\)?[.)]?\s*$/i);
  if (ansMatch) {
    const token = ansMatch[1].toLowerCase();
    const map: Record<string, number> = {
      'அ': 0, 'ஆ': 1, 'இ': 2, 'ஈ': 3,
      'a': 0, 'b': 1, 'c': 2, 'd': 3,
      '1': 0, '2': 1, '3': 2, '4': 3
    };
    if (token in map) correctIndex = map[token];
    cleaned = cleaned.slice(0, ansMatch.index).trim();
  }

  // Try matching 4 (or 2-5) labeled options: (அ) ... (ஆ) ... or அ) ... ஆ) ... or a) ... b) ...
  const optionGroups: RegExp[] = [
    /(?:^|[\s\n])\(?([அஆஇஈஉ])[\)\.]\s+/g,
    /(?:^|[\s\n])\(?([a-eA-E])[\)\.]\s+/g,
    /(?:^|[\s\n])\(?([1-5])[\)\.]\s+/g
  ];

  for (const regex of optionGroups) {
    const matches = Array.from(cleaned.matchAll(regex));
    if (matches.length >= 2 && matches.length <= 5) {
      const firstIndex = matches[0].index ?? 0;
      const prompt = cleaned.slice(0, firstIndex).trim();
      const options: string[] = [];
      for (let i = 0; i < matches.length; i++) {
        const start = (matches[i].index ?? 0) + matches[i][0].length;
        const end = i + 1 < matches.length ? (matches[i + 1].index ?? cleaned.length) : cleaned.length;
        const optText = cleaned.slice(start, end).trim();
        if (optText) options.push(optText);
      }
      if (options.length >= 2 && prompt.length > 0) {
        return { prompt, options, correctIndex };
      }
    }
  }

  return null;
}

export function detectQuestionIntent(rawText: string): DetectedQuestionIntent {
  const plain = stripHtmlPlain(rawText);
  const isVaazhkaiKurippu = /வாழ்க்கைக்\s*குறிப்பு|தன்விவர\s*அட்டவணை|தன்விவரம்/i.test(plain);
  const isSorsuriyan = /சொற்சூரியன்|சொல்\s*சூரியன்|சொற்கள்\s*நிரப்புக/i.test(plain);
  const isSirukurippu = /சிறுகுறிப்பு|குறிப்பு\s*வரைக/i.test(plain);
  const parsedMcq = parseQuestionOptionsFromText(plain);
  return { isSirukurippu, isVaazhkaiKurippu, isSorsuriyan, parsedMcq };
}

export function cleanAnswerTitleFromQuestion(rawText: string): string {
  const plain = stripHtmlPlain(rawText)
    .replace(/(?:சிறுகுறிப்பு\s*வரைக|குறிப்பு\s*வரைக|எழுதுக|விளக்குக)\s*[:\-–.]?\s*$/i, '')
    .trim();
  return plain || stripHtmlPlain(rawText);
}

export function buildAnswerBlockHtml(block: any, mode: AutoFillContentMode): string {
  const esc = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const markSpan = (val: unknown) => {
    const m = formatAutoMark(val as string | number | undefined);
    return m
      ? `<div class="english-font rubric-mark" style="font-weight:bold;flex-shrink:0;text-align:right;min-width:32px;padding-right:4px;white-space:nowrap;">${esc(m)}</div>`
      : '';
  };

  if (mode === 'table') {
    const rows = (block?.tableRows || [['']]) as string[][];
    const widths = block?.columnWidths || [];
    const columns = Math.max(1, ...rows.map(r => r.length));
    return `<table style="width:100%;border-collapse:collapse"><tbody>${rows
      .map(
        (row, ri) =>
          `<tr>${Array.from(
            { length: columns },
            (_, ci) =>
              `${ci === 1 && columns === 2 ? `<td style="border:1px solid #333;width:14px;text-align:center;font-weight:bold;padding:4px 2px;">:</td>` : ''}<td style="border:1px solid #333;width:${widths[ci] || Math.floor(100 / columns)}%;padding:4px">${esc(
                row[ci] || ''
              ).replace(/\n/g, '<br/>')}</td>`
          ).join('')}<td class="english-font rubric-mark" style="border:1px solid #333;width:10%;padding:4px;text-align:right;white-space:nowrap;font-weight:bold;">${esc(
            formatAutoMark(block?.rowMarks?.[ri])
          )}</td></tr>`
      )
      .join('')}</tbody></table>`;
  }

  if (mode === 'list') {
    const labels = ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'];
    const entries = block?.items || [];
    return `<div>${entries
      .map(
        (item: any, index: number) =>
          `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;margin:3px 0;width:100%;"><div style="display:flex;align-items:flex-start;gap:6px;flex:1;min-width:0;"><span style="min-width:10mm;flex-shrink:0;">${labels[index] || index + 1})</span><span style="flex:1;min-width:0;">${esc(item.text || '')}</span></div>${markSpan(item.marks)}</div>`
      )
      .join('')}</div>`;
  }

  if (mode === 'split_list') {
    const labels = ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'];
    return `<table style="width:100%;border-collapse:collapse"><tbody>${(block?.items || [])
      .map(
        (item: any, index: number) =>
          `<tr><td style="padding:3px;white-space:nowrap">${labels[index] || index + 1})</td><td style="padding:3px">${esc(
            item.left || ''
          )}</td><td style="padding:3px">${esc(
            item.right || ''
          )}</td><td class="english-font rubric-mark" style="padding:3px;text-align:right;white-space:nowrap;font-weight:bold;">${esc(
            formatAutoMark(item.marks)
          )}</td></tr>`
      )
      .join('')}</tbody></table>`;
  }

  const body = block?.content || '';
  const m = markSpan(block?.marks);
  return m
    ? `<div class="answer-block-with-marks" style="display:flex;justify-content:space-between;align-items:flex-start;width:100%;"><div style="flex-grow:1;text-align:left;min-width:0;">${body}</div>${m}</div>`
    : body;
}

/**
 * Builds the answer block for a சொற்சூரியன் (word-sun) question.
 * Every blank box becomes one list item, the marks are split equally, and the
 * answer title is always "சொற்சூரியன்" as requested for the mobile Auto Answer.
 */
export function buildWordSunAnswerPatch(
  item: BlueprintItem,
  optionB: boolean,
  fallbackAnswers: string[] = [],
  fullNodeAnswers: string[] = []
): Partial<BlueprintItem> | null {
  const content = optionB ? item.questionContentB : item.questionContent;
  if (content?.type !== 'word_sun' || !content.wordSun) return null;
  const nodes = content.wordSun.nodes || [];
  const blanks = nodes.filter(node => node.isBlank);
  const answerNodes = blanks.length > 0 ? blanks : nodes;
  const answers = answerNodes.map((node, index) => {
    const own = String(node.text || '').trim();
    return own || String(fallbackAnswers[index] || '').trim();
  });

  // Gemini sometimes returns the complete sun (wordSunNodes) instead of the
  // blank answers. Align the known words to work out which word fills each gap.
  if (answers.some(text => !text) && fullNodeAnswers.length) {
    const offsets = nodes
      .map((node, index) => ({ index, text: String(node.text || '').trim() }))
      .filter(entry => entry.text)
      .map(entry => {
        const aiIndex = fullNodeAnswers.findIndex(value => String(value || '').trim() === entry.text);
        return aiIndex >= 0 ? aiIndex - entry.index : null;
      })
      .filter((value): value is number => value !== null);
    const offset = offsets.length
      ? offsets.sort((a, b) => offsets.filter(value => value === b).length - offsets.filter(value => value === a).length)[0]
      : 0;
    answerNodes.forEach((node, answerIndex) => {
      if (answers[answerIndex]) return;
      const nodeIndex = nodes.findIndex(entry => entry.id === node.id);
      const candidate = String(fullNodeAnswers[nodeIndex + offset] || '').trim();
      if (candidate && !answers.includes(candidate)) answers[answerIndex] = candidate;
    });
    let cursor = 0;
    answerNodes.forEach((_, answerIndex) => {
      if (answers[answerIndex]) return;
      while (cursor < fullNodeAnswers.length) {
        const candidate = String(fullNodeAnswers[cursor] || '').trim();
        cursor += 1;
        if (candidate && !answers.includes(candidate)) {
          answers[answerIndex] = candidate;
          break;
        }
      }
    });
  }

  if (!answers.some(Boolean)) return null;
  const textByNodeId = new Map(answerNodes.map((node, index) => [node.id, answers[index]]));
  const nextNodes = nodes.map(node => (
    node.isBlank && textByNodeId.has(node.id) ? { ...node, text: textByNodeId.get(node.id) || node.text } : node
  ));
  const nextContent: StructuredQuestionContent = { ...content, type: 'word_sun', wordSun: { ...content.wordSun, nodes: nextNodes } };
  const totalMarks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 0;
  const marksArr = distributeAutoMarks(totalMarks > 0 ? totalMarks : answers.length, answers.length);
  const block = {
    id: makeId(),
    type: 'list' as const,
    listStyle: 'ta' as const,
    items: answerNodes.map((node, index) => ({
      id: node.id || makeId(),
      text: answers[index],
      marks: marksArr[index] || ''
    }))
  };
  const answerText = buildAnswerBlockHtml(block, 'list');
  return optionB
    ? { questionContentB: nextContent, answerPromptB: 'சொற்சூரியன்', mobileAnswerModeB: 'list', answerBlocksB: [block], answerTextB: answerText, enableInputAnswerB: true, enableWriteContentB: true }
    : { questionContent: nextContent, answerPrompt: 'சொற்சூரியன்', mobileAnswerMode: 'list', answerBlocks: [block], answerText, enableInputAnswer: true, enableWriteContent: true };
}

export function buildAutoFillPatch(
  item: BlueprintItem,
  ai: AutoFillResponseLike,
  optionB: boolean,
  sourceQuestionText: string,
  mode: 'full' | 'answer-only' = 'full'
): Partial<BlueprintItem> {
  const patch: Partial<BlueprintItem> = {};
  const currentMarks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 0;
  const effectiveMarks = currentMarks > 0 ? currentMarks : Number(ai.suggestedMarks || 0);

  if (currentMarks <= 0 && Number(ai.suggestedMarks) > 0) {
    if (optionB) patch.marksPerQuestionB = Number(ai.suggestedMarks);
    else patch.marksPerQuestion = Number(ai.suggestedMarks);
  }

  const setSide = (keyA: keyof BlueprintItem, keyB: keyof BlueprintItem, val: any) => {
    (patch as any)[optionB ? keyB : keyA] = val;
  };

  // 1. Handle MCQ options (only in full mode; in answer-only mode only populate answer)
  if (mode === 'full' && Array.isArray(ai.options) && ai.options.length >= 2) {
    const options = ai.options.map(text => ({ id: makeId(), text: String(text || '').trim() }));
    const idx = typeof ai.correctIndex === 'number' && ai.correctIndex >= 0 && ai.correctIndex < options.length ? ai.correctIndex : 0;
    const correctOpt = options[idx];
    const prompt = (ai.questionPrompt || stripHtmlPlain(sourceQuestionText) || '').trim();
    const mcContent: StructuredQuestionContent = {
      type: 'multiple_choice',
      multipleChoice: {
        prompt,
        options,
        correctOptionId: correctOpt?.id || '',
        correctOptionIds: correctOpt ? [correctOpt.id] : [],
        selectionMode: 'single',
        optionsPerLine: 2
      }
    };
    const answerText = correctOpt?.text || '';
    const answerBlock = {
      id: makeId(),
      type: 'paragraph' as const,
      content: answerText,
      marks: formatAutoMark(effectiveMarks || 1)
    };
    setSide('itemFormat', 'itemFormatB', ItemFormat.SR1);
    setSide('questionContent', 'questionContentB', mcContent);
    setSide('mobileQuestionMode', 'mobileQuestionModeB', 'multiple_choice');
    setSide('questionPrompt', 'questionPromptB', prompt);
    setSide('questionText', 'questionTextB', prompt);
    setSide('mobileAnswerMode', 'mobileAnswerModeB', 'paragraph');
    setSide('answerBlocks', 'answerBlocksB', [answerBlock]);
    setSide('answerText', 'answerTextB', buildAnswerBlockHtml(answerBlock, 'paragraph'));
    setSide('enableInputAnswer', 'enableInputAnswerB', true);
    return patch;
  }

function formatBioDateDDMMYYYY(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const ddmmyyyy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (ddmmyyyy) {
    return `${ddmmyyyy[1].padStart(2, '0')}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[3]}`;
  }
  const yyyymmdd = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (yyyymmdd) {
    return `${yyyymmdd[3].padStart(2, '0')}-${yyyymmdd[2].padStart(2, '0')}-${yyyymmdd[1]}`;
  }
  const monthMap: Record<string, string> = {
    january: '01', jan: '01', 'ஜனவரி': '01', 'தை': '01',
    february: '02', feb: '02', 'பிப்ரவரி': '02',
    march: '03', mar: '03', 'மார்ச்': '03',
    april: '04', apr: '04', 'ஏப்ரல்': '04',
    may: '05', 'மே': '05',
    june: '06', jun: '06', 'ஜூன்': '06',
    july: '07', jul: '07', 'ஜூலை': '07',
    august: '08', aug: '08', 'ஆகஸ்ட்': '08', 'ஆகஸ்டு': '08',
    september: '09', sep: '09', sept: '09', 'செப்டம்பர்': '09',
    october: '10', oct: '10', 'அக்டோபர்': '10',
    november: '11', nov: '11', 'நவம்பர்': '11',
    december: '12', dec: '12', 'டிசம்பர்': '12',
  };
  const named = s.match(/(\d{1,2})\s*[-,.\s]*([A-Za-z\u0B80-\u0BFF]+)\s*[-,.\s]*(\d{4})/) || s.match(/([A-Za-z\u0B80-\u0BFF]+)\s+(\d{1,2})[,.\s]+(\d{4})/);
  if (named) {
    const isDayFirst = /^\d/.test(named[1]);
    const day = isDayFirst ? named[1] : named[2];
    const monRaw = (isDayFirst ? named[2] : named[1]).toLowerCase();
    const year = named[3];
    const mon = monthMap[monRaw];
    if (mon) return `${day.padStart(2, '0')}-${mon}-${year}`;
  }
  return s;
}

  // 2a. Handle Tamil BT வாழ்க்கைக் குறிப்பு -> பத்தி வினா + தன்விவரப் பட்டியல் (table answer)
  const activeQMode = optionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
  if (activeQMode === 'biography_to_profile' || ai.questionLayout === 'biography_to_profile') {
    const rawRows: Array<[string, string]> = Array.isArray(ai.bioRows) && ai.bioRows.length > 0
      ? ai.bioRows.map(r => [String(r.label || '').trim(), String(r.value || '').trim()])
      : Array.isArray(ai.tableRows) && ai.tableRows.length > 0
        ? ai.tableRows.map(r => [String(r[0] || '').trim(), String(r[1] || '').trim()])
        : [
            ['பெயர்', ''],
            ['பிறப்பு', ''],
            ['பெற்றோர்', ''],
            ['கல்வி', ''],
            ['பணி', ''],
            ['விருது', ''],
            ['இறப்பு', '']
          ];
    const filteredRows = rawRows
      .filter(([label, val]) => label && (val || rawRows.length <= 7))
      .map(([label, val]) => [
        label,
        /பிறப்பு|இறப்பு/i.test(label) ? formatBioDateDDMMYYYY(val) : val
      ]);
    const finalRows = filteredRows.length >= 6 ? filteredRows.slice(0, 7) : rawRows.map(([label, val]) => [
      label,
      /பிறப்பு|இறப்பு/i.test(label) ? formatBioDateDDMMYYYY(val) : val
    ]);
    const qText = stripHtmlPlain(sourceQuestionText) || ai.questionPrompt || 'கீழ்வரும் வாழ்க்கைக் குறிப்பைத் தன்விவரப்பட்டியலாக மாற்றி எழுதுக.';
    setSide('questionContent', 'questionContentB', { type: 'text' });
    setSide('mobileQuestionMode', 'mobileQuestionModeB', 'biography_to_profile');
    setSide('questionText', 'questionTextB', qText);
    setSide('questionPrompt', 'questionPromptB', qText);
    setSide('answerPrompt', 'answerPromptB', 'தன்விவரப் பட்டியல்');
    setSide('enableWriteContent', 'enableWriteContentB', true);
    setSide('enableInputAnswer', 'enableInputAnswerB', true);

    const tableBlock = {
      id: makeId(),
      type: 'table' as const,
      tableRows: finalRows,
      rowMarks: finalRows.map(() => ''),
      bordered: true,
      columnWidths: [35, 65]
    };
    setSide('mobileAnswerMode', 'mobileAnswerModeB', 'table');
    setSide('answerBlocks', 'answerBlocksB', [tableBlock]);
    setSide('answerText', 'answerTextB', buildAnswerBlockHtml(tableBlock, 'table'));
    return patch;
  }

  // 2. Handle வாழ்க்கைக் குறிப்பு -> CRS2 - SA + தன்விவர அட்டவணை
  if (mode === 'full' && (ai.questionLayout === 'profile_table' || (Array.isArray(ai.bioRows) && ai.bioRows.length > 0))) {
    const rows = (ai.bioRows && ai.bioRows.length > 0
      ? ai.bioRows
      : [
          { label: 'பெயர்', value: '' },
          { label: 'பிறந்த தேதி / ஆண்டு', value: '' },
          { label: 'பெற்றோர்', value: '' },
          { label: 'பணி / சிறப்பு', value: '' }
        ]
    ).map(r => ({ id: makeId(), label: String(r.label || '').trim(), value: String(r.value || '').trim() }));

    const prompt = (ai.questionPrompt || stripHtmlPlain(sourceQuestionText) || 'வாழ்க்கைக் குறிப்பு எழுதுக.').trim();
    const profileContent: StructuredQuestionContent = {
      type: 'profile_table',
      profileTable: { prompt, rows, bordered: true }
    };
    const qText = [prompt, ...rows.map(r => `${r.label}: ${r.value}`)].filter(Boolean).join('\n');

    setSide('itemFormat', 'itemFormatB', ItemFormat.CRS2);
    setSide('questionContent', 'questionContentB', profileContent);
    setSide('questionPrompt', 'questionPromptB', prompt);
    setSide('questionText', 'questionTextB', qText);
    setSide('enableWriteContent', 'enableWriteContentB', true);
    setSide('enableInputAnswer', 'enableInputAnswerB', true);

    if (ai.answerTitle) {
      setSide('answerPrompt', 'answerPromptB', ai.answerTitle);
    } else if (!(optionB ? item.answerPromptB : item.answerPrompt)) {
      setSide('answerPrompt', 'answerPromptB', cleanAnswerTitleFromQuestion(prompt));
    }

    const answerLines = rows
      .filter(r => r.label || r.value)
      .map(r => (r.label && r.value ? `${r.label}: ${r.value}` : r.label || r.value));
    const paraText = ai.answerParagraph || answerLines.join('\n');
    const answerBlock = {
      id: makeId(),
      type: 'paragraph' as const,
      content: paraText,
      marks: formatAutoMark(effectiveMarks || 4)
    };
    setSide('mobileAnswerMode', 'mobileAnswerModeB', 'paragraph');
    setSide('answerBlocks', 'answerBlocksB', [answerBlock]);
    setSide('answerText', 'answerTextB', buildAnswerBlockHtml(answerBlock, 'paragraph'));
    return patch;
  }

  // 3. Handle சொற்சூரியன் -> word_sun content (full) + list answer (both modes)
  const existingContent = optionB ? item.questionContentB : item.questionContent;
  const isWordSun = existingContent?.type === 'word_sun';
  if (isWordSun || (mode === 'full' && ai.questionLayout === 'word_sun')) {
    const center = (ai.wordSunCenter || '').trim();
    const rawNodes = Array.isArray(ai.wordSunNodes) && ai.wordSunNodes.length > 0
      ? ai.wordSunNodes
      : (ai.answerPoints || []);
    let wsContent: StructuredQuestionContent | undefined = existingContent?.type === 'word_sun' ? existingContent : undefined;
    if (mode === 'full') {
      const nodes = Array.from({ length: Math.max(6, rawNodes.length) }, (_, idx) => ({
        id: makeId(),
        text: String(rawNodes[idx] || '').trim(),
        position: idx,
        isBlank: true
      }));
      const prompt = (ai.questionPrompt || stripHtmlPlain(sourceQuestionText) || 'சொற்சூரியனை நிரப்புக.').trim();
      if (existingContent?.type !== 'word_sun' || center || rawNodes.length > 0) {
        wsContent = {
          type: 'word_sun',
          wordSun: {
            prompt: existingContent?.wordSun?.prompt || prompt,
            centerText: center || existingContent?.wordSun?.centerText || '',
            nodes: nodes.some(n => n.text) ? nodes : (existingContent?.wordSun?.nodes || nodes)
          }
        };
        setSide('questionContent', 'questionContentB', wsContent);
        setSide('questionText', 'questionTextB', [wsContent.wordSun?.prompt, wsContent.wordSun?.centerText, ...wsContent.wordSun!.nodes.map(n => '____________')].filter(Boolean).join('\n'));
      }
    }
    const fallbackAnswers = (Array.isArray(ai.answerPoints) ? ai.answerPoints : []).map(value => String(value || '').trim());
    const aiNodes = (Array.isArray(ai.wordSunNodes) ? ai.wordSunNodes : []).map(value => String(value || '').trim());
    const answerPatch = wsContent
      ? buildWordSunAnswerPatch({ ...item, ...(optionB ? { questionContentB: wsContent } : { questionContent: wsContent }) }, optionB, fallbackAnswers, aiNodes)
      : null;
    if (answerPatch) {
      Object.assign(patch, answerPatch);
    } else {
      setSide('answerPrompt', 'answerPromptB', 'சொற்சூரியன்');
      setSide('mobileAnswerMode', 'mobileAnswerModeB', 'list');
      setSide('enableInputAnswer', 'enableInputAnswerB', true);
    }
    return patch;
  }

  // 4. Handle Answer Title (விடைத் தலைப்பு)
  if (ai.answerTitle) {
    setSide('answerPrompt', 'answerPromptB', ai.answerTitle.trim());
  }

  // 5. Handle Answer Content & Mode (paragraph | list | split_list | table)
  const isProfileToBio = existingContent?.type === 'profile_table' || ai.questionLayout === 'profile_table';
  const targetMode: AutoFillContentMode =
    isProfileToBio
      ? 'paragraph'
      : ai.answerMode === 'list' || ai.answerMode === 'split_list' || ai.answerMode === 'table' || ai.answerMode === 'paragraph'
      ? ai.answerMode
      : Array.isArray(ai.tableRows) && ai.tableRows.length > 0
      ? 'table'
      : Array.isArray(ai.splitItems) && ai.splitItems.length > 0
      ? 'split_list'
      : Array.isArray(ai.answerPoints) && ai.answerPoints.length > 0
      ? 'list'
      : 'paragraph';

  if (targetMode === 'list' && Array.isArray(ai.answerPoints) && ai.answerPoints.length > 0) {
    const marksArr = distributeAutoMarks(effectiveMarks, ai.answerPoints.length);
    const block = {
      id: makeId(),
      type: 'list' as const,
      listStyle: 'ta' as const,
      items: ai.answerPoints.map((text, idx) => ({
        id: makeId(),
        text: String(text || '').trim(),
        marks: marksArr[idx] || ''
      }))
    };
    setSide('mobileAnswerMode', 'mobileAnswerModeB', 'list');
    setSide('answerBlocks', 'answerBlocksB', [block]);
    setSide('answerText', 'answerTextB', buildAnswerBlockHtml(block, 'list'));
    setSide('enableInputAnswer', 'enableInputAnswerB', true);
    setSide('enableWriteContent', 'enableWriteContentB', true);
  } else if (targetMode === 'split_list' && Array.isArray(ai.splitItems) && ai.splitItems.length > 0) {
    const marksArr = distributeAutoMarks(effectiveMarks, ai.splitItems.length);
    const block = {
      id: makeId(),
      type: 'split_list' as const,
      listStyle: 'ta' as const,
      items: ai.splitItems.map((entry, idx) => ({
        id: makeId(),
        left: String(entry.left ?? entry.label ?? '').trim(),
        right: String(entry.right ?? entry.text ?? '').trim(),
        marks: marksArr[idx] || ''
      }))
    };
    setSide('mobileAnswerMode', 'mobileAnswerModeB', 'split_list');
    setSide('answerBlocks', 'answerBlocksB', [block]);
    setSide('answerText', 'answerTextB', buildAnswerBlockHtml(block, 'split_list'));
    setSide('enableInputAnswer', 'enableInputAnswerB', true);
    setSide('enableWriteContent', 'enableWriteContentB', true);
  } else if (targetMode === 'table' && Array.isArray(ai.tableRows) && ai.tableRows.length > 0) {
    const rows = ai.tableRows.map(r => r.map(c => String(c ?? '').trim()));
    const rowMarks = distributeAutoMarks(effectiveMarks, rows.length);
    const cols = Math.max(1, ...rows.map(r => r.length));
    const block = {
      id: makeId(),
      type: 'table' as const,
      tableRows: rows,
      rowMarks,
      bordered: true,
      columnWidths: Array(cols).fill(Math.floor(100 / cols))
    };
    setSide('mobileAnswerMode', 'mobileAnswerModeB', 'table');
    setSide('answerBlocks', 'answerBlocksB', [block]);
    setSide('answerText', 'answerTextB', buildAnswerBlockHtml(block, 'table'));
    setSide('enableInputAnswer', 'enableInputAnswerB', true);
    setSide('enableWriteContent', 'enableWriteContentB', true);
  } else if (ai.answerParagraph || ai.answerText) {
    const block = {
      id: makeId(),
      type: 'paragraph' as const,
      content: (ai.answerParagraph || ai.answerText || '').trim(),
      marks: formatAutoMark(effectiveMarks || 2)
    };
    setSide('mobileAnswerMode', 'mobileAnswerModeB', 'paragraph');
    setSide('answerBlocks', 'answerBlocksB', [block]);
    setSide('answerText', 'answerTextB', buildAnswerBlockHtml(block, 'paragraph'));
    setSide('enableInputAnswer', 'enableInputAnswerB', true);
    setSide('enableWriteContent', 'enableWriteContentB', true);
  }

  return patch;
}

export async function notifyAutoFillError(errorCode?: string, fallbackMessage?: string): Promise<void> {
  const code = String(errorCode || '').toUpperCase();
  let title = 'AI ஆட்டோ நிரப்புதல் தோல்வி';
  let text = fallbackMessage || 'AI சேவையில் பிழை ஏற்பட்டது. உங்கள் உள்ளீடு பாதுகாப்பாக உள்ளது; கையேடு (Manual) முறையில் தொடரலாம்.';

  if (code === 'NO_API_KEY') {
    title = 'Gemini API Key இல்லை';
    text = 'Admin Settings-ல் Gemini API Key அமைக்கப்படவில்லை. உங்கள் உள்ளீடு மாற்றப்படாமல் உள்ளது; கையேடு (Manual) முறையில் தொடர்ந்து உள்ளிடலாம்.';
  } else if (code === 'INVALID_API_KEY') {
    title = 'தவறான Gemini API Key';
    text = 'அமைக்கப்பட்ட Gemini API Key தவறானது அல்லது காலாவதியானது. Admin Settings-ல் சரிபார்க்கவும். கையேடு (Manual) முறையில் தொடர்ந்து உள்ளிடலாம்.';
  } else if (code === 'QUOTA_EXCEEDED') {
    title = 'API அளவு (Quota) முடிந்தது';
    text = 'Gemini API பயன்பாட்டு வரம்பு (Quota/Rate limit) முடிந்துவிட்டது. சிறிது நேரம் கழித்து முயற்சிக்கவும் அல்லது கையேடு (Manual) முறையில் தொடரவும்.';
  } else if (code === 'TIMEOUT') {
    title = 'AI பதில் நேர வரம்பு முடிந்தது';
    text = 'Gemini AI பதிலளிக்க அதிக நேரம் எடுத்தது (Timeout). உங்கள் உள்ளீடு பாதுகாப்பாக உள்ளது; கையேடு (Manual) முறையில் தொடரலாம்.';
  }

  await Swal.fire({
    title,
    text,
    icon: 'warning',
    confirmButtonText: 'சரி (Manual)'
  });
}

/**
 * Synchronous local detection when Auto is ON:
 * - வாழ்க்கைக் குறிப்பு -> CRS2 - SA + தன்விவர அட்டவணை (profile_table)
 * - சொற்சூரியன் -> List answer mode
 * - சிறுகுறிப்பு -> Answer Title (விடைத் தலைப்பு) from question
 * - Inline MCQ options -> SR1 + populated options & correct answer
 */
export function applyLocalAutoDetection(
  item: BlueprintItem,
  rawQuestionText: string,
  optionB: boolean
): Partial<BlueprintItem> | null {
  const plain = stripHtmlPlain(rawQuestionText);
  if (!plain) return null;

  const intent = detectQuestionIntent(plain);
  const patch: Partial<BlueprintItem> = {};
  let changed = false;

  const setSide = (keyA: keyof BlueprintItem, keyB: keyof BlueprintItem, val: any) => {
    (patch as any)[optionB ? keyB : keyA] = val;
    changed = true;
  };

  const currentContent = optionB ? item.questionContentB : item.questionContent;
  const currentFormat = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
  const currentMarks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 0;

  if (intent.parsedMcq && (currentMarks <= 1 || String(currentFormat || '').toUpperCase().includes('SR1') || !currentFormat)) {
    const { prompt, options, correctIndex } = intent.parsedMcq;
    const mcOptions = options.map(text => ({ id: makeId(), text }));
    const correctOpt = correctIndex >= 0 && correctIndex < mcOptions.length ? mcOptions[correctIndex] : undefined;
    const mcContent: StructuredQuestionContent = {
      type: 'multiple_choice',
      multipleChoice: {
        prompt,
        options: mcOptions,
        correctOptionId: correctOpt?.id || '',
        correctOptionIds: correctOpt ? [correctOpt.id] : [],
        selectionMode: 'single',
        optionsPerLine: 2
      }
    };
    setSide('itemFormat', 'itemFormatB', ItemFormat.SR1);
    setSide('questionContent', 'questionContentB', mcContent);
    setSide('mobileQuestionMode', 'mobileQuestionModeB', 'multiple_choice');
    setSide('questionPrompt', 'questionPromptB', prompt);
    setSide('questionText', 'questionTextB', prompt);
    if (correctOpt) {
      const answerBlock = {
        id: makeId(),
        type: 'paragraph' as const,
        content: correctOpt.text,
        marks: formatAutoMark(currentMarks || 1)
      };
      setSide('mobileAnswerMode', 'mobileAnswerModeB', 'paragraph');
      setSide('answerBlocks', 'answerBlocksB', [answerBlock]);
      setSide('answerText', 'answerTextB', buildAnswerBlockHtml(answerBlock, 'paragraph'));
      setSide('enableInputAnswer', 'enableInputAnswerB', true);
    }
    return changed ? patch : null;
  }

  if (intent.isVaazhkaiKurippu) {
    if (currentFormat !== ItemFormat.CRS2) {
      setSide('itemFormat', 'itemFormatB', ItemFormat.CRS2);
    }
    if (currentContent?.type !== 'profile_table') {
      const profileContent: StructuredQuestionContent = {
        type: 'profile_table',
        profileTable: {
          prompt: plain,
          rows: [
            { id: makeId(), label: 'பெயர்', value: '' },
            { id: makeId(), label: 'பிறந்த தேதி / ஆண்டு', value: '' }
          ],
          bordered: true
        }
      };
      setSide('questionContent', 'questionContentB', profileContent);
      setSide('questionPrompt', 'questionPromptB', plain);
      setSide('enableWriteContent', 'enableWriteContentB', true);
      setSide('enableInputAnswer', 'enableInputAnswerB', true);
    }
    if (!(optionB ? item.answerPromptB : item.answerPrompt)) {
      setSide('answerPrompt', 'answerPromptB', cleanAnswerTitleFromQuestion(plain));
    }
  }

  if (intent.isSorsuriyan) {
    const currentAnsMode = optionB ? item.mobileAnswerModeB : item.mobileAnswerMode;
    if (currentAnsMode !== 'list') {
      setSide('mobileAnswerMode', 'mobileAnswerModeB', 'list');
    }
    if (!(optionB ? item.answerPromptB : item.answerPrompt)) {
      setSide('answerPrompt', 'answerPromptB', 'சொற்சூரியன்');
    }
    setSide('enableInputAnswer', 'enableInputAnswerB', true);
    setSide('enableWriteContent', 'enableWriteContentB', true);
  }

  if (intent.isSirukurippu) {
    setSide('answerPrompt', 'answerPromptB', cleanAnswerTitleFromQuestion(plain));
    setSide('enableInputAnswer', 'enableInputAnswerB', true);
    setSide('enableWriteContent', 'enableWriteContentB', true);
  }

  return changed ? patch : null;
}

export async function executeQpAutoFill(params: {
  item: BlueprintItem;
  optionB: boolean;
  blueprint: Blueprint | null | undefined;
  curriculum?: Curriculum | null;
  questionTextOverride?: string;
  layoutOverride?: string;
  answerModeOverride?: AutoFillContentMode;
  discourseId?: string;
  discourseName?: string;
  mode?: 'full' | 'answer-only';
  updateItem: (id: string, patch: Partial<BlueprintItem>) => void;
  setBusy?: (busy: boolean) => void;
  silentError?: boolean;
}): Promise<{ ok: boolean; errorCode?: string }> {
  const {
    item,
    optionB,
    blueprint,
    curriculum,
    questionTextOverride,
    layoutOverride,
    answerModeOverride,
    discourseId,
    discourseName,
    mode = 'full',
    updateItem,
    setBusy,
    silentError = false
  } = params;

  const rawText =
    questionTextOverride ??
    (optionB
      ? item.questionPromptB || stripHtmlPlain(item.questionTextB)
      : item.questionPrompt || stripHtmlPlain(item.questionText));
  const content = optionB ? item.questionContentB : item.questionContent;
  const centerFallback = content?.type === 'word_sun' ? content.wordSun?.centerText || '' : '';
  const answerTitleFallback = mode === 'answer-only'
    ? ((optionB ? item.answerPromptB : item.answerPrompt) || discourseName || '')
    : '';
  const questionText = (stripHtmlPlain(rawText) || centerFallback || answerTitleFallback).trim();

  // சொற்சூரியன் answers live on the blank nodes themselves, so Auto Answer can
  // build the list offline without depending on the AI service.
  if (mode === 'answer-only') {
    const wordSunPatch = buildWordSunAnswerPatch(item, optionB);
    if (wordSunPatch) {
      updateItem(item.id, wordSunPatch);
      const blanks = content?.type === 'word_sun' ? (content.wordSun?.nodes || []).filter(node => node.isBlank) : [];
      const complete = blanks.length > 0 && blanks.every(node => String(node.text || '').trim().length > 0);
      if (complete) return { ok: true };
    }
  }

  if (!questionText) {
    if (!silentError) {
      await Swal.fire({
        title: 'வினா உரை இல்லை',
        text: 'Auto Answer பயன்படுத்துவதற்கு முன் வினாவை உள்ளிடவும்.',
        icon: 'info',
        confirmButtonText: 'சரி'
      });
    }
    return { ok: false };
  }

  const localPatch = mode === 'full' ? applyLocalAutoDetection(item, questionText, optionB) : null;
  if (localPatch) {
    updateItem(item.id, localPatch);
  }

  const effectiveItem = localPatch ? { ...item, ...localPatch } : item;
  const marks = Number(optionB ? (effectiveItem.marksPerQuestionB ?? effectiveItem.marksPerQuestion) : effectiveItem.marksPerQuestion) || undefined;
  const itemFormat = (optionB ? (effectiveItem.itemFormatB || effectiveItem.itemFormat) : effectiveItem.itemFormat) || undefined;
  const activeQMode = optionB ? effectiveItem.mobileQuestionModeB : effectiveItem.mobileQuestionMode;
  const questionLayout = layoutOverride || (activeQMode === 'biography_to_profile' ? 'biography_to_profile' : (optionB ? effectiveItem.questionContentB?.type : effectiveItem.questionContent?.type)) || undefined;
  const answerMode = questionLayout === 'profile_table'
    ? 'paragraph'
    : (answerModeOverride || (optionB ? effectiveItem.mobileAnswerModeB : effectiveItem.mobileAnswerMode) || undefined);
  const resolvedDiscourseId = discourseId || (optionB ? item.discourseIdB : item.discourseId) || undefined;
  const resolvedUnitId = optionB ? (item.unitIdB || item.unitId) : item.unitId;
  const resolvedSubUnitId = optionB ? (item.subUnitIdB || item.subUnitId) : item.subUnitId;
  const matchedUnit = curriculum?.units?.find(u => u.id === resolvedUnitId);
  const matchedSubUnit = matchedUnit?.subUnits?.find(su => su.id === resolvedSubUnitId);

  const profileDetails = content?.type === 'profile_table' && content.profileTable?.rows?.length
    ? content.profileTable.rows
        .filter(r => String(r.label || '').trim() || String(r.value || '').trim())
        .map(r => `${String(r.label || '').trim()}: ${String(r.value || '').trim()}`)
        .join('\n')
    : '';
  const effectiveQuestionText = profileDetails
    ? `${questionText}\n\nதன்விவரப் பட்டியல்:\n${profileDetails}`
    : questionText;

  const req: AutoFillQuestionRequest = {
    questionText: effectiveQuestionText,
    classLevel: blueprint?.classLevel ? String(blueprint.classLevel) : undefined,
    subject: blueprint?.subject || undefined,
    marks,
    itemFormat: itemFormat ? String(itemFormat) : undefined,
    questionLayout,
    answerMode,
    discourseId: resolvedDiscourseId,
    discourseName,
    unitNumber: matchedUnit?.unitNumber,
    unitName: matchedUnit?.name,
    subUnitName: matchedSubUnit?.name,
    mode
  };

  setBusy?.(true);
  try {
    const res = await autoFillQuestionWithAI(req);
    if (res.errorCode) {
      if (!silentError) {
        await notifyAutoFillError(res.errorCode, res.message || res.error);
      }
      return { ok: false, errorCode: res.errorCode };
    }
    const aiPatch = buildAutoFillPatch(effectiveItem, res, optionB, questionText, mode);
    if (Object.keys(aiPatch).length > 0) {
      updateItem(item.id, aiPatch);
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI error';
    if (!silentError) {
      await notifyAutoFillError('AI_ERROR', msg);
    }
    return { ok: false, errorCode: 'AI_ERROR' };
  } finally {
    setBusy?.(false);
  }
}
