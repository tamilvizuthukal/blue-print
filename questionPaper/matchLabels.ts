import type { MatchLabelStyle } from '../types';
import { toRoman } from './htmlUtils';

const TAMIL_LABELS = ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ'];

/** Prefix shown before a matching-column item, e.g. `1.`, `அ)`, `a)`. */
export function matchLabelText(style: MatchLabelStyle | undefined, index: number): string {
  switch (style) {
    case 'none':
      return '';
    case '1':
      return `${index + 1}.`;
    case 'a':
      return `${String.fromCharCode(97 + (index % 26))})`;
    case 'A':
      return `${String.fromCharCode(65 + (index % 26))})`;
    case 'i':
      return `${toRoman(index + 1)})`;
    case 'ta':
      return `${TAMIL_LABELS[index] || index + 1})`;
    default:
      return `${index + 1}.`;
  }
}
