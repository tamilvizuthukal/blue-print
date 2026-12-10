/**
 * Shared helpers for stripping literal `&nbsp;`, `&amp;nbsp;`, and `\u00a0`
 * artifacts from question/answer HTML and plain-text values.
 */

const NBSP_ENTITY_RE = /&amp;nbsp;|&nbsp;|\u00a0/gi;

/**
 * Cleans rich-text HTML so `&amp;nbsp;` never renders literally as `&nbsp;`
 * and leading `&nbsp;` / `\u00a0` runs at the start of the content, blocks,
 * or lines are stripped.
 */
export function stripLeadingNbspHtml(html?: string | null): string {
  if (!html) return '';

  // Decode double-escaped &amp;nbsp; so literal "&nbsp;" never appears in editors
  let cleaned = String(html).replace(/&amp;nbsp;/gi, ' ');

  let prev: string;
  do {
    prev = cleaned;
    // Leading spaces / &nbsp; / \u00a0 at the very beginning of the HTML string
    cleaned = cleaned.replace(/^(?:[ \t\r\n]|&nbsp;|\u00a0)+/i, '');
    // Leading spaces / &nbsp; / \u00a0 right after opening block-level tags
    cleaned = cleaned.replace(
      /(<(?:p|div|li|td|th|h[1-6])(?:\s[^>]*)?>)(?:[ \t\r\n]|&nbsp;|\u00a0)+/gi,
      '$1'
    );
    // Leading &nbsp; / \u00a0 runs right after opening inline tags
    cleaned = cleaned.replace(
      /(<(?:span|b|i|u|strong|em|font)(?:\s[^>]*)?>)(?:&nbsp;|\u00a0)+[ \t]*/gi,
      '$1'
    );
    // Leading &nbsp; / \u00a0 runs right after a <br> line break
    cleaned = cleaned.replace(
      /(<br\s*\/?>)(?:[ \t]|&nbsp;|\u00a0)*(?:&nbsp;|\u00a0)+(?:[ \t]|&nbsp;|\u00a0)*/gi,
      '$1'
    );
  } while (cleaned !== prev);

  return cleaned;
}

/**
 * Cleans plain-text inputs/displays (e.g. <textarea>, <input>, previews)
 * by stripping leading `&nbsp;` / `&amp;nbsp;` / `\u00a0` sequences and
 * normalizing any remaining non-breaking space entities to regular spaces.
 */
export function stripLeadingNbspText(text?: string | null): string {
  if (!text) return '';

  let cleaned = String(text);
  // Strip leading nbsp/whitespace at the start of the text
  cleaned = cleaned.replace(/^(?:&amp;nbsp;|&nbsp;|\u00a0|[ \t])+/i, '');
  // Strip leading nbsp sequences at the start of subsequent lines
  cleaned = cleaned.replace(/(\r?\n)[ \t]*(?:&amp;nbsp;|&nbsp;|\u00a0)+[ \t]*/gi, '$1');
  // Convert any remaining nbsp entities/chars to regular spaces so &nbsp; never shows literally
  cleaned = cleaned.replace(NBSP_ENTITY_RE, ' ');

  return cleaned;
}
