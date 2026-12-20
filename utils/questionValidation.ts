import { BlueprintItem, Discourse, ItemFormat, StructuredQuestionContent } from '../types';
import { getQuestionTextValidationErrorsForSide } from './questionTextValidation';

export type MatchData = NonNullable<StructuredQuestionContent['matchPairs']>;
export type MCData = NonNullable<StructuredQuestionContent['multipleChoice']>;

export const stripHtmlPlain = (value?: string): string => {
  if (!value) return '';
  if (/<img\b/i.test(value)) return '[image]';
  return String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;nbsp;|&nbsp;|\u00a0/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const isNonEmpty = (value?: string): boolean => !!stripHtmlPlain(value).trim();

export const normalizeItemFormat = (format?: string | ItemFormat): ItemFormat | '' => {
  const raw = String(format || '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (upper.startsWith('SR1') || upper.includes('SELECTED RESPONSE 1') || upper.includes('MULTIPLE CHOICE') || upper.includes('MCI')) return ItemFormat.SR1;
  if (upper.startsWith('SR2') || upper.includes('SELECTED RESPONSE 2') || upper.includes('MATCH') || upper.includes('(MI)')) return ItemFormat.SR2;
  if (upper.startsWith('CRS1') || upper.startsWith('CSR1') || upper.includes('SHORT ANSWER') || upper.includes('VSA')) return ItemFormat.CRS1;
  if (upper.startsWith('CRS2') || upper.startsWith('CSR2') || upper.includes('MEDIUM ANSWER') || /\bSA\b/.test(upper)) return ItemFormat.CRS2;
  if (upper.startsWith('CRL1') || upper.includes('(SE)') || upper.includes('SHORT ESSAY') || upper.startsWith('CRS3')) return ItemFormat.CRL1;
  if (upper.startsWith('CRL2') || upper.startsWith('CRL') || upper.includes('ESSAY') || upper === 'E') return ItemFormat.CRL2;
  return raw as ItemFormat;
};

export const isSR1 = (format: ItemFormat | string) => normalizeItemFormat(format) === ItemFormat.SR1;
export const isSR2 = (format: ItemFormat | string) => normalizeItemFormat(format) === ItemFormat.SR2;

export const isFormatAllowedForMarks = (format: ItemFormat | string, marks: number | string | undefined) => {
  const value = String(normalizeItemFormat(format)).toUpperCase();
  const mark = Number(marks) || 0;
  if (mark <= 2) return ['SR1', 'SR2', 'CRS1'].some(code => value.startsWith(code));
  if (mark <= 4) return ['CRS1', 'CRS2'].some(code => value.startsWith(code));
  if (mark === 5) return ['CRL1', 'CRL2', 'CRL'].some(code => value.startsWith(code));
  return value.startsWith('CRL2') || value === 'CRL (E)' || value === 'CRL';
};

export const discourseRequired = (marks: number | string | undefined) => Number(marks) >= 3 && Number(marks) <= 6;

export function getMC(item: BlueprintItem, optionB = false): MCData {
  const source = optionB ? item.questionContentB : item.questionContent;
  const existing = source?.multipleChoice;
  const options = existing?.options && existing.options.length > 0
    ? (existing.options.length >= 2
        ? existing.options
        : [...existing.options, { id: `${item.id}-${optionB ? 'b' : 'a'}-mc-2`, text: '' }])
    : Array.from({ length: 4 }, (_, i) => ({ id: `${item.id}-${optionB ? 'b' : 'a'}-mc-${i + 1}`, text: '' }));
  const ids = existing?.correctOptionIds;
  const mode = optionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
  const selectionMode = existing?.selectionMode || (ids && ids.length > 1 ? 'multiple' : 'single');
  const optionsPerLine = existing?.optionsPerLine === 1 || existing?.optionsPerLine === 2
    ? existing.optionsPerLine
    : (mode === 'choose_statements' || selectionMode === 'multiple' ? 1 : 2);
  return {
    prompt: existing?.prompt || (optionB ? item.questionTextB : item.questionText) || '',
    options,
    correctOptionId: existing?.correctOptionId || ids?.[0] || '',
    correctOptionIds: ids || (existing?.correctOptionId ? [existing.correctOptionId] : []),
    selectionMode,
    optionsPerLine
  };
}

export function getMatch(item: BlueprintItem, optionB = false): MatchData {
  const source = optionB ? item.questionContentB : item.questionContent;
  const m = source?.matchPairs;
  const leftItems = m?.leftItems?.length ? m.leftItems : [1, 2].map(i => ({ id: `${item.id}-${optionB ? 'b' : 'a'}-match-left-${i}`, text: '' }));
  const rightItems = m?.rightItems?.length ? m.rightItems : [1, 2].map(i => ({ id: `${item.id}-${optionB ? 'b' : 'a'}-match-right-${i}`, text: '' }));
  return {
    prompt: m?.prompt || (optionB ? item.questionTextB : item.questionText) || 'இணைத்து எழுதுக.',
    leftTitle: m?.leftTitle || '',
    rightTitle: m?.rightTitle || '',
    leftLabelStyle: m?.leftLabelStyle || '1',
    rightLabelStyle: m?.rightLabelStyle || 'ta',
    leftItems,
    rightItems,
    answerMappings: m?.answerMappings || []
  };
}

export function isQuestionMetaComplete(item: BlueprintItem, optionB = false): boolean {
  const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
  const time = optionB ? item.timeB : item.time;
  const type = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
  const cognitive = optionB ? (item.cognitiveProcessB || item.cognitiveProcess) : item.cognitiveProcess;
  const discourse = optionB ? item.discourseIdB : item.discourseId;
  return !!type && isFormatAllowedForMarks(type, marks) && Number(marks) > 0 && Number(time) > 0 && !!cognitive && (!discourseRequired(marks) || !!discourse);
}

export function isItemComplete(item: BlueprintItem, discourses?: Discourse[], subject?: string): boolean {
  if (!isQuestionMetaComplete(item) || (item.hasInternalChoice && !isQuestionMetaComplete(item, true))) return false;
  const validateDiscourse = (optionB: boolean) => {
    const marks = optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion;
    const id = optionB ? item.discourseIdB : item.discourseId;
    return !discourseRequired(marks) || (!!id && (!discourses || !subject || discourses.some(d => d.id === id && d.subject === subject && Number(d.marks) === Number(marks))));
  };
  if (!validateDiscourse(false) || (item.hasInternalChoice && !validateDiscourse(true))) return false;

  const validateOption = (optionB: boolean) => {
    if (getQuestionTextValidationErrorsForSide(item, optionB).length > 0) return false;
    const format = optionB ? (item.itemFormatB || item.itemFormat) : item.itemFormat;
    const text = optionB ? item.questionTextB : item.questionText;
    const answer = optionB ? item.answerTextB : item.answerText;
    const discourseId = optionB ? item.discourseIdB : item.discourseId;
    const prompt = optionB ? item.answerPromptB : item.answerPrompt;
    const mode = optionB ? item.mobileQuestionModeB : item.mobileQuestionMode;
    const questionContent = optionB ? item.questionContentB : item.questionContent;
    if (!isNonEmpty(text)) return false;

    if (isSR1(format) && mode !== 'paragraph') {
      const mc = getMC(item, optionB);
      const isMulti = mode === 'choose_statements' || mc.selectionMode === 'multiple';
      if (isMulti) {
        const correctIds = (mc.correctOptionIds || []).filter(id => mc.options.some(option => option.id === id));
        return isNonEmpty(mc.prompt) && mc.options.length >= 2 && mc.options.every(o => isNonEmpty(o.text)) && correctIds.length >= 2;
      }
      return isNonEmpty(mc.prompt) && mc.options.length >= 2 && mc.options.every(o => isNonEmpty(o.text)) && !!mc.correctOptionId;
    }
    if (isSR2(format)) {
      const questionMode = mode || (questionContent?.type === 'match_pairs' ? 'match_pairs' : 'choose_statements');
      if (questionMode === 'match_pairs') {
        const match = getMatch(item, optionB);
        return isNonEmpty(match.prompt) && match.leftItems.length >= 2 && match.rightItems.length >= 2 && match.leftItems.every(r => isNonEmpty(r.text)) && match.rightItems.every(r => isNonEmpty(r.text)) && match.leftItems.every(r => !!match.answerMappings.find(a => a.leftId === r.id)?.rightId);
      }
      const mc = getMC(item, optionB);
      const correctIds = (mc.correctOptionIds || []).filter(id => mc.options.some(option => option.id === id));
      return isNonEmpty(mc.prompt) && mc.options.length >= 2 && mc.options.every(o => isNonEmpty(o.text)) && correctIds.length >= 2;
    }
    if (questionContent?.type === 'word_sun') {
      const sun = questionContent.wordSun;
      if (!sun || !isNonEmpty(sun.prompt) || !isNonEmpty(sun.centerText) || sun.nodes.length < 3 || !sun.nodes.every(node => node.isBlank || isNonEmpty(node.text))) return false;
      const blankCount = sun.nodes.filter(node => node.isBlank).length;
      const answerBlocks = optionB ? item.answerBlocksB : item.answerBlocks;
      const answerMode = optionB ? item.mobileAnswerModeB : item.mobileAnswerMode;
      const listBlock = answerBlocks?.find((block: any) => block.type === 'list');
      if (blankCount > 0 && (answerMode || 'list') === 'list' && listBlock) {
        return (listBlock.items || []).length >= blankCount && listBlock.items.slice(0, blankCount).every((entry: any) => isNonEmpty(entry.text));
      }
      return isNonEmpty(answer) || !!discourseId;
    }
    if (questionContent?.type === 'passage_qa') {
      const pqa = questionContent.passageQA;
      if (!pqa || !isNonEmpty(pqa.passage) || !Array.isArray(pqa.questions) || pqa.questions.length === 0) return false;
      if (!pqa.questions.every(q => isNonEmpty(q.text) && isNonEmpty(q.marks))) return false;
      const answerBlocks = optionB ? item.answerBlocksB : item.answerBlocks;
      const answerMode = optionB ? item.mobileAnswerModeB : item.mobileAnswerMode;
      const answerInputEnabled = !!(optionB ? item.enableInputAnswerB : item.enableInputAnswer);
      if (!answerInputEnabled) return true;
      const listBlock = answerBlocks?.find((block: any) => block.type === 'list');
      if ((answerMode || 'list') === 'list' && listBlock) {
        return (listBlock.items || []).length > 0 && listBlock.items.some((entry: any) => isNonEmpty(entry.text));
      }
      return isNonEmpty(answer) || !!discourseId;
    }
    if (questionContent?.type === 'profile_table') {
      const table = questionContent.profileTable;
      if (!table || table.rows.length === 0 || !table.rows.every(row => isNonEmpty(row.label) && isNonEmpty(row.value))) return false;
      const answerBlocks = optionB ? item.answerBlocksB : item.answerBlocks;
      const answerMode = optionB ? item.mobileAnswerModeB : item.mobileAnswerMode;
      const answerTable = answerBlocks?.find((block: any) => block.type === 'table');
      if ((answerMode || 'table') === 'table' && answerTable) {
        return (answerTable.tableRows || []).length >= table.rows.length && answerTable.tableRows.slice(0, table.rows.length).every((row: string[]) => isNonEmpty(row[1]));
      }
      return isNonEmpty(answer) || !!discourseId;
    }
    const marks = Number(optionB ? (item.marksPerQuestionB ?? item.marksPerQuestion) : item.marksPerQuestion) || 0;
    const isThreeToSix = marks >= 3 && marks <= 6;
    const answerInputEnabled = !isThreeToSix || !!(optionB ? (item.enableInputAnswerB || item.enableWriteContentB) : (item.enableInputAnswer || item.enableWriteContent));
    if (!answerInputEnabled) return true;
    const answerBlocks = optionB ? item.answerBlocksB : item.answerBlocks;
    const hasBlockAnswer = !!answerBlocks?.some((b: any) =>
      isNonEmpty(b?.content) ||
      !!b?.imageUrl ||
      !!b?.items?.some((entry: any) => isNonEmpty(entry?.text) || isNonEmpty(entry?.left) || isNonEmpty(entry?.right)) ||
      !!b?.tableRows?.some((row: any[]) => row.some(cell => isNonEmpty(cell)))
    );
    const answerEntered = isThreeToSix
      ? (isNonEmpty(answer) || hasBlockAnswer)
      : (isNonEmpty(answer) || hasBlockAnswer || !!discourseId);
    const titleOk = marks < 2 || !!discourseId || isNonEmpty(prompt);
    if (isSR1(format) && mode === 'paragraph') {
      const aMode = (optionB ? item.mobileAnswerModeB : item.mobileAnswerMode) || 'paragraph';
      const matchingBlocks = (answerBlocks || []).filter((b: any) => b?.type === aMode);
      const hasMarkFilled =
        aMode === 'paragraph'
          ? matchingBlocks.some((b: any) => isNonEmpty(String(b?.marksInput ?? '')) || isNonEmpty(String(b?.marks ?? '')))
          : aMode === 'list' || aMode === 'split_list'
            ? matchingBlocks.some((b: any) => Array.isArray(b?.items) && b.items.some((entry: any) => isNonEmpty(String(entry?.marks ?? ''))))
            : aMode === 'table'
              ? matchingBlocks.some((b: any) => Array.isArray(b?.rowMarks) && b.rowMarks.some((m: any) => isNonEmpty(String(m ?? ''))))
              : false;
      return answerEntered && titleOk && hasMarkFilled;
    }
    return answerEntered && titleOk;
  };

  return validateOption(false) && (!item.hasInternalChoice || validateOption(true));
}

export function findUnmappedMatchItem(items: BlueprintItem[]): BlueprintItem | undefined {
  return items.find((item) => {
    const checkSide = (optionB: boolean) => {
      const content = optionB ? item.questionContentB : item.questionContent;
      if (content?.type !== 'match_pairs' || !content.matchPairs) return false;
      const match = content.matchPairs;
      return (match.leftItems || []).some((left) => {
        const mappedId = match.answerMappings?.find((m) => m.leftId === left.id)?.rightId;
        return !mappedId || !(match.rightItems || []).some((r) => r.id === mappedId);
      });
    };
    return checkSide(false) || (!!item.hasInternalChoice && checkSide(true));
  });
}
