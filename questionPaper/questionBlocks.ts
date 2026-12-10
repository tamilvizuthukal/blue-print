/**
 * questionPaper/questionBlocks.ts
 * ---------------------------------------------------------------------------
 * Turns a `QuestionSequence` into an ordered list of *semantic blocks*.
 *
 * A block is the atomic unit of pagination: the planner measures blocks, never
 * raw HTML, and a question that must be split carries several `fragments` so the
 * planner can move whole fragments to the next page instead of slicing text at
 * an arbitrary character.
 */

import type { Blueprint, QuestionPaperType } from '../types';
import {
  buildHeaderMeta,
  buildIdentity,
  buildQuestionFragments,
  renderDecorationBlock,
  renderHeaderBlock,
  renderNotesBlock,
  renderQuestionBlock,
  renderSectionBlock,
} from './questionRenderer';
import type { QuestionFragment, QuestionRenderOptions } from './questionRenderer';
import { getQuestionOverride, resolvePageGeometry } from './layoutTypes';
import type { QuestionPaperLayout } from './layoutTypes';
import type { QuestionSequence, SequenceItem } from './questionSequence';

export type BlockKind = 'header' | 'notes' | 'section' | 'question' | 'decoration';

export interface PaperBlock {
  id: string;
  kind: BlockKind;
  sectionId: string;
  itemId?: string;
  displayNumber?: number;
  /** Last displayed number of a multi-question item (equal to displayNumber for 1). */
  endNumber?: number;
  /** Number of displayed questions this block occupies (page rules use this). */
  questionSpans: number;
  breakBefore: boolean;
  keepTogether: boolean;
  allowSplit: boolean;
  /** mm */
  spacingBefore: number;
  /** mm */
  spacingAfter: number;
  /** Unitless question-specific line-height multiplier. */
  lineHeight?: number;
  preferredPage?: number;
  fragments: QuestionFragment[];
  html: string;
  text: string;
  splittable: boolean;
  continuationOf?: string;
  /** Present on question blocks; lets the planner build a continuation block. */
  sourceItem?: SequenceItem;
}

export interface BlockMeasurer {
  /** Height of one fragment in mm at the given content width. */
  measureFragment(fragment: QuestionFragment, context: { contentWidthMm: number; block: PaperBlock }): number;
  /** Width of a single-line text in mm (used to pick the MCQ option layout). */
  measureTextMm(text: string, fontSizePt: number): number;
}

export interface PaperBlockInput {
  blueprint: Partial<Blueprint>;
  paperType?: QuestionPaperType | null;
  layout: QuestionPaperLayout;
  sequence: QuestionSequence;
  notes?: string[];
  measurer?: BlockMeasurer;
}

const LONG_OPTION_CHARS = 58;

export function buildPaperBlocks(input: PaperBlockInput): PaperBlock[] {
  const { blueprint, layout, sequence, notes, measurer } = input;
  const geometry = resolvePageGeometry(layout);
  const identity = buildIdentity(blueprint);
  const headerMeta = buildHeaderMeta(blueprint, identity.paperCode);
  const blocks: PaperBlock[] = [];

  const renderOptions: QuestionRenderOptions = {
    bodyWidthMm: geometry.contentWidthMm,
    stackOptions: false,
  };

  if (layout.showHeader) {
    blocks.push({
      id: 'block-header',
      kind: 'header',
      sectionId: '',
      questionSpans: 0,
      breakBefore: true,
      keepTogether: true,
      allowSplit: false,
      spacingBefore: 0,
      spacingAfter: 6,
      fragments: [],
      html: renderHeaderBlock(headerMeta),
      text: `${identity.setLabel} ${identity.paperCode}`,
      splittable: false,
    });
  }

  if (layout.showNotes) {
    const notesOverride = layout.notesOverride || {};
    blocks.push({
      id: 'block-notes',
      kind: 'notes',
      sectionId: '',
      questionSpans: 0,
      breakBefore: Boolean(notesOverride.breakBefore),
      keepTogether: true,
      allowSplit: false,
      spacingBefore: notesOverride.spacingBefore ?? 0,
      spacingAfter: notesOverride.spacingAfter ?? 6,
      preferredPage: notesOverride.preferredPage,
      fragments: [],
      html: renderNotesBlock(notes),
      text: 'குறிப்புகள்',
      splittable: false,
    });
  }

  sequence.sections.forEach(section => {
    if (section.items.length === 0) return;

    const sectionOverride = layout.sectionOverrides?.[section.id] || {};
    blocks.push({
      id: `block-section-${section.id}`,
      kind: 'section',
      sectionId: section.id,
      questionSpans: 0,
      breakBefore: Boolean(sectionOverride.breakBefore),
      keepTogether: true,
      allowSplit: false,
      spacingBefore: sectionOverride.spacingBefore ?? layout.sectionSpacing,
      spacingAfter: sectionOverride.spacingAfter ?? 2,
      preferredPage: sectionOverride.preferredPage,
      fragments: [],
      html: renderSectionBlock(section),
      text: `${section.roman} ${section.rangeLabel} ${section.instruction}`,
      splittable: false,
    });

    section.items.forEach(item => {
      const baseOverride = getQuestionOverride(layout, item.itemId) || {};
      const overrideA = item.hasInternalChoice
        ? { ...baseOverride, ...(getQuestionOverride(layout, `${item.itemId}__a`) || {}) }
        : baseOverride;
      const overrideB = item.hasInternalChoice
        ? (getQuestionOverride(layout, `${item.itemId}__b`) || {})
        : {};

      const fragments = buildQuestionFragments(item, {
        ...renderOptions,
        optionsPerLine: overrideA.optionsPerLine,
        optionsPerLineA: overrideA.optionsPerLine,
        optionsPerLineB: overrideB.optionsPerLine,
        stackOptions: decideStackedOptions(item, renderOptions, layout, measurer, overrideA.optionsPerLine),
      });

      const bSplitIndex = item.hasInternalChoice && (overrideB.breakBefore || overrideB.preferredPage !== undefined)
        ? fragments.findIndex(f => f.key === 'choice-or' || f.key === 'choice-b' || f.key.startsWith('choice-b-'))
        : -1;

      if (bSplitIndex > 0) {
        const partAFragments = fragments.slice(0, bSplitIndex);
        const partBFragments = fragments.slice(bSplitIndex);
        const lineHeightA = overrideA.lineHeight ?? layout.typography.bodyLineHeight;
        const lineHeightB = overrideB.lineHeight ?? lineHeightA;

        blocks.push({
          id: `block-question-${item.itemId}`,
          kind: 'question',
          sectionId: section.id,
          itemId: item.itemId,
          displayNumber: item.displayNumber,
          endNumber: item.endNumber,
          questionSpans: item.questionCount,
          breakBefore: Boolean(overrideA.breakBefore),
          keepTogether: overrideA.keepTogether !== false && !overrideA.allowSplit,
          allowSplit: overrideA.allowSplit ?? layout.smart.allowLongQuestionSplit,
          spacingBefore: overrideA.spacingBefore ?? 0,
          spacingAfter: overrideA.spacingAfter ?? 1,
          lineHeight: lineHeightA,
          preferredPage: overrideA.preferredPage,
          fragments: partAFragments,
          html: renderQuestionBlock(item, partAFragments, false, lineHeightA),
          text: partAFragments.map(fragment => fragment.text).join(' '),
          splittable: overrideA.allowSplit ?? layout.smart.allowLongQuestionSplit,
          sourceItem: item,
        });

        blocks.push({
          id: `block-question-${item.itemId}__b`,
          kind: 'question',
          sectionId: section.id,
          itemId: `${item.itemId}__b`,
          displayNumber: item.displayNumber,
          endNumber: item.endNumber,
          questionSpans: 0,
          breakBefore: Boolean(overrideB.breakBefore),
          keepTogether: overrideB.keepTogether !== false && !overrideB.allowSplit,
          allowSplit: overrideB.allowSplit ?? layout.smart.allowLongQuestionSplit,
          spacingBefore: overrideB.spacingBefore ?? 0,
          spacingAfter: overrideB.spacingAfter ?? layout.questionSpacing,
          lineHeight: lineHeightB,
          preferredPage: overrideB.preferredPage,
          fragments: partBFragments,
          html: renderQuestionBlock(item, partBFragments, true, lineHeightB),
          text: partBFragments.map(fragment => fragment.text).join(' '),
          splittable: overrideB.allowSplit ?? layout.smart.allowLongQuestionSplit,
          sourceItem: item,
        });
        return;
      }

      const styledFragments = item.hasInternalChoice && (overrideB.spacingBefore !== undefined || overrideB.spacingAfter !== undefined || overrideB.lineHeight !== undefined)
        ? fragments.map(fragment => {
            if (fragment.key !== 'choice-b' && !fragment.key.startsWith('choice-b-')) return fragment;
            const styles: string[] = [];
            if (overrideB.spacingBefore !== undefined) styles.push(`margin-top:${overrideB.spacingBefore}mm`);
            if (overrideB.spacingAfter !== undefined) styles.push(`margin-bottom:${overrideB.spacingAfter}mm`);
            if (overrideB.lineHeight !== undefined) styles.push(`line-height:${overrideB.lineHeight}`);
            return {
              ...fragment,
              html: `<div style="${styles.join(';')}">${fragment.html}</div>`,
            };
          })
        : fragments;

      blocks.push({
        id: `block-question-${item.itemId}`,
        kind: 'question',
        sectionId: section.id,
        itemId: item.itemId,
        displayNumber: item.displayNumber,
        endNumber: item.endNumber,
        questionSpans: item.questionCount,
        breakBefore: Boolean(overrideA.breakBefore),
        keepTogether: overrideA.keepTogether !== false && !overrideA.allowSplit,
        allowSplit: overrideA.allowSplit ?? layout.smart.allowLongQuestionSplit,
        spacingBefore: overrideA.spacingBefore ?? 0,
        spacingAfter: overrideA.spacingAfter ?? layout.questionSpacing,
        lineHeight: overrideA.lineHeight ?? layout.typography.bodyLineHeight,
        preferredPage: overrideA.preferredPage,
        fragments: styledFragments,
        html: renderQuestionBlock(item, styledFragments, false, overrideA.lineHeight ?? layout.typography.bodyLineHeight),
        text: styledFragments.map(fragment => fragment.text).join(' '),
        splittable: overrideA.allowSplit ?? layout.smart.allowLongQuestionSplit,
        sourceItem: item,
      });
    });
  });

  if (layout.showDecoration !== false) {
    const decOverride = layout.decorationOverride || {};
    blocks.push({
      id: 'block-decoration',
      kind: 'decoration',
      sectionId: '',
      questionSpans: 0,
      breakBefore: Boolean(decOverride.breakBefore),
      keepTogether: true,
      allowSplit: false,
      spacingBefore: decOverride.spacingBefore ?? 6,
      spacingAfter: decOverride.spacingAfter ?? 0,
      preferredPage: decOverride.preferredPage,
      fragments: [],
      html: renderDecorationBlock(),
      text: '',
      splittable: false,
    });
  }

  return blocks;
}

function decideStackedOptions(
  item: SequenceItem,
  options: QuestionRenderOptions,
  layout: QuestionPaperLayout,
  measurer?: BlockMeasurer,
  optionsPerLineOverride?: 1 | 2
): boolean {
  if (optionsPerLineOverride !== undefined) return optionsPerLineOverride === 1;
  const authoredPerLine = item.item.questionContent?.multipleChoice?.optionsPerLine;
  if (authoredPerLine === 1 || authoredPerLine === 2) return authoredPerLine === 1;
  const bodyWidth = options.bodyWidthMm;
  if (!measurer) {
    const probe = buildQuestionFragments(item, { ...options, stackOptions: false });
    const optionText = probe.find(fragment => fragment.key === 'mcq')?.text || '';
    return optionText.length > LONG_OPTION_CHARS;
  }
  const probe = buildQuestionFragments(item, { ...options, stackOptions: false });
  const optionFragment = probe.find(fragment => fragment.key === 'mcq');
  if (!optionFragment) return false;
  const fontSizePt = layout.typography.bodyFontSize;
  const longest = optionFragment.text
    .split(/\s{2,}|\s\/\s|\|/)
    .reduce((max, chunk) => Math.max(max, measurer.measureTextMm(chunk, fontSizePt)), 0);
  return longest > bodyWidth / 2 - 6;
}
