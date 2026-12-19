import { Blueprint, QuestionPaperType, User } from '../types';
import { buildQuestionPaperDocument, QuestionPaperDocument } from '../questionPaper/questionPaperDocument';
import { buildStandardPaperBaseName } from './folderFormat';

/**
 * Extracts canonical plain-text instructions for DesignCraft-QP from a rendered QuestionPaperDocument.
 */
export const extractPlainTextFromQuestionPaperDoc = (
    paperDoc: QuestionPaperDocument,
    includeHeader: boolean
): string => {
    const lines: string[] = [];

    const htmlToLines = (html: string): string[] => {
        const root = document.createElement('div');
        root.innerHTML = html;
        const out: string[] = [];

        const INLINE_TAGS = new Set([
            'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS',
            'SUB', 'SUP', 'A', 'FONT', 'MARK', 'CODE', 'SMALL', 'BIG', 'ABBR', 'LABEL',
        ]);
        const BLOCK_ELEMENT_TAGS = new Set([
            'P', 'DIV', 'SECTION', 'LI', 'BLOCKQUOTE', 'PRE', 'ARTICLE',
            'HEADER', 'FOOTER', 'ASIDE', 'MAIN', 'NAV', 'FIGURE', 'FIGCAPTION',
            'DL', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
        ]);
        const isInlineStyleBlock = (el: HTMLElement) => {
            const display = el.style?.display?.toLowerCase() || '';
            return display === 'block' || display === 'flex' || display === 'grid' || display === 'list-item' || display === 'table' || display === 'table-row';
        };

        const extractInline = (node: Node): string => {
            if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
            if (node.nodeType !== Node.ELEMENT_NODE) return '';
            const el = node as HTMLElement;
            if (el.tagName === 'BR') return '\n';
            const isBlock = !INLINE_TAGS.has(el.tagName) || isInlineStyleBlock(el);
            let s = '';
            el.childNodes.forEach(c => { s += extractInline(c); });
            return isBlock ? `\n${s}\n` : s;
        };

        const walkChildren = (parent: Node) => {
            let inlineBuf = '';
            const flushInline = () => {
                if (!inlineBuf) return;
                inlineBuf
                    .replace(/\u00a0/g, ' ')
                    .replace(/\r?\n/g, '\n')
                    .split('\n')
                    .map(l => l.replace(/ {2,}/g, ' ').trim())
                    .filter(Boolean)
                    .forEach(l => out.push(l));
                inlineBuf = '';
            };

            parent.childNodes.forEach(node => {
                if (node.nodeType === Node.TEXT_NODE) {
                    inlineBuf += node.textContent || '';
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                const el = node as HTMLElement;
                if (el.tagName === 'BR') {
                    flushInline();
                    return;
                }
                if (INLINE_TAGS.has(el.tagName) && !el.classList.contains('qp-q__choice') && !isInlineStyleBlock(el)) {
                    const hasNestedBlock = Array.from(el.querySelectorAll('*')).some(
                        c => (!INLINE_TAGS.has(c.tagName) && c.tagName !== 'BR') || isInlineStyleBlock(c as HTMLElement)
                    );
                    if (!hasNestedBlock) {
                        inlineBuf += extractInline(el);
                        return;
                    }
                }
                flushInline();
                walk(el);
            });

            flushInline();
        };

        const walk = (node: Node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                (node.textContent || '')
                    .replace(/\u00a0/g, ' ')
                    .split(/\r?\n/)
                    .map(l => l.replace(/ {2,}/g, ' ').trim())
                    .filter(Boolean)
                    .forEach(l => out.push(l));
                return;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) return;
            const el = node as HTMLElement;
            const cls = el.classList;

            // Notes items
            if (cls.contains('qp-notes__item')) {
                const txt = extractInline(el).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                if (txt) out.push(`◆ ${txt}`);
                return;
            }

            // Structured MCQ (1 per line or 2 per line)
            if (cls.contains('qp-structured-mcq')) {
                const optEls = Array.from(el.querySelectorAll('.qp-structured-mcq__option'));
                const opts = optEls.map(optEl => {
                    const label = optEl.querySelector('.qp-option-label')?.textContent?.trim() || '';
                    const spans = Array.from(optEl.children).filter(c => !c.classList.contains('qp-option-label'));
                    const body = spans.map(s => extractInline(s)).join(' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                    return body ? `${label} ${body}`.trim() : label;
                }).filter(Boolean);

                if (cls.contains('qp-structured-mcq--single')) {
                    opts.forEach(o => out.push(o));
                } else {
                    for (let i = 0; i < opts.length; i += 2) {
                        out.push(opts[i + 1] ? `${opts[i]}    ${opts[i + 1]}` : opts[i]);
                    }
                }
                return;
            }

            // Parsed MCQ 2-column table or stacked
            if (cls.contains('qp-mcq-table')) {
                el.querySelectorAll('tr').forEach(tr => {
                    const cells = Array.from(tr.querySelectorAll('td')).map(td => {
                        const label = td.querySelector('.qp-option-label')?.textContent?.trim() || '';
                        const textEl = td.querySelector('.qp-mcq-cell__text');
                        const body = textEl ? extractInline(textEl).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : extractInline(td).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                        return textEl ? `${label} ${body}`.trim() : body;
                    }).filter(Boolean);
                    if (cells.length) out.push(cells.join('    '));
                });
                return;
            }
            if (cls.contains('qp-mcq-stacked')) {
                el.querySelectorAll('.qp-mcq-stacked__row').forEach(row => {
                    const label = row.querySelector('.qp-option-label')?.textContent?.trim() || '';
                    const textEl = row.querySelector('.qp-mcq-stacked__text');
                    const body = textEl ? extractInline(textEl).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : extractInline(row).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                    if (label || body) out.push(textEl ? `${label} ${body}`.trim() : body);
                });
                return;
            }

            // Assertion / Reason grid
            if (cls.contains('qp-assertion-grid')) {
                const labels = Array.from(el.querySelectorAll('.qp-assertion-label'));
                const texts = Array.from(el.querySelectorAll('.qp-assertion-text'));
                labels.forEach((lbl, i) => {
                    const lTxt = lbl.textContent?.trim() || '';
                    const tTxt = texts[i] ? extractInline(texts[i]).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
                    if (lTxt || tTxt) out.push(`${lTxt} : ${tTxt}`.trim());
                });
                return;
            }

            // Profile table row
            if (cls.contains('qp-structured-profile-row')) {
                const label = el.querySelector('.qp-structured-profile-label')?.textContent?.replace(/\s+/g, ' ').trim() || '';
                const valEl = el.querySelector('.qp-structured-profile-val');
                const val = valEl ? extractInline(valEl).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
                if (label || val) out.push(`${label} : ${val || '___'}`.trim());
                return;
            }

            // Match pairs
            if (cls.contains('qp-structured-match')) {
                if (cls.contains('qp-structured-match--rows')) {
                    el.querySelectorAll('.qp-structured-match__pair').forEach(pair => {
                        const cells = Array.from(pair.querySelectorAll('.qp-structured-match__cell'))
                            .map(c => extractInline(c).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
                            .filter(Boolean);
                        if (cells.length) out.push(cells.join('    '));
                    });
                    return;
                }
                const cols = Array.from(el.querySelectorAll('.qp-structured-match__column'));
                const leftRows = cols[0] ? Array.from(cols[0].querySelectorAll('.qp-structured-match__row')).map(r => extractInline(r).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()) : [];
                const rightRows = cols[1] ? Array.from(cols[1].querySelectorAll('.qp-structured-match__row')).map(r => extractInline(r).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()) : [];
                const maxLen = Math.max(leftRows.length, rightRows.length);
                for (let i = 0; i < maxLen; i += 1) {
                    const l = leftRows[i] || '';
                    const r = rightRows[i] || '';
                    if (l || r) out.push(r ? `${l}    ${r}`.trim() : l);
                }
                return;
            }

            // Word Sun SVG -> emit canonical DesignCraft-QP syntax: (center)[word1, word2]
            if (el.tagName.toLowerCase() === 'svg' && cls.contains('qp-structured-sun')) {
                const rawMeta = el.getAttribute('data-wordsun');
                if (rawMeta) {
                    try {
                        const meta = JSON.parse(rawMeta) as {
                            center?: string;
                            nodes?: Array<{ text?: string; isBlank?: boolean; position?: number }>;
                        };
                        const center = String(meta.center || '').replace(/\s+/g, ' ').trim();
                        const sortedNodes = [...(meta.nodes || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
                        const filled = sortedNodes
                            .filter(n => !n.isBlank && String(n.text || '').trim().length > 0)
                            .map(n => String(n.text || '').replace(/\s+/g, ' ').trim());
                        const blankCount = sortedNodes.length - filled.length;
                        if (center || sortedNodes.length > 0) {
                            if (sortedNodes.length === 4 && filled.length === 2 && blankCount === 2) {
                                out.push(`(${center})[${filled.join(', ')}]`);
                            } else {
                                const slots = sortedNodes.map(n => {
                                    const t = String(n.text || '').replace(/\s+/g, ' ').trim();
                                    return (n.isBlank || !t) ? '___' : t;
                                });
                                out.push(`(${center})[${slots.join(', ')}]`);
                            }
                            return;
                        }
                    } catch {
                        // Fall through to SVG text extraction if metadata JSON is malformed
                    }
                }
                const texts = Array.from(el.querySelectorAll('text')).map(t =>
                    Array.from(t.querySelectorAll('tspan')).map(ts => ts.textContent || '').join(' ').replace(/\s+/g, ' ').trim() || (t.textContent || '').trim()
                ).filter(Boolean);
                if (texts.length >= 2) {
                    const center = texts[texts.length - 1];
                    const branches = texts.slice(0, -1);
                    out.push(`(${center})[${branches.join(', ')}]`);
                } else {
                    texts.forEach(t => out.push(t));
                }
                return;
            }

            // Tables
            if (el.tagName === 'TABLE') {
                el.querySelectorAll('tr').forEach(tr => {
                    const cells = Array.from(tr.children).map(cell =>
                        extractInline(cell).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
                    ).filter(Boolean);
                    if (cells.length) out.push(cells.join('    '));
                });
                return;
            }

            // Lists
            if (el.tagName === 'UL' || el.tagName === 'OL') {
                const lis = Array.from(el.children).filter(c => c.tagName === 'LI');
                lis.forEach((li, idx) => {
                    const prefix = el.tagName === 'OL' ? `${idx + 1}. ` : '• ';
                    const liLines = htmlToLines(li.innerHTML);
                    if (liLines.length > 0) {
                        out.push(`${prefix}${liLines[0]}`);
                        liLines.slice(1).forEach(l => out.push(l));
                    }
                });
                return;
            }

            // Choice option row
            if (cls.contains('qp-q__choice')) {
                const label = el.querySelector('.qp-option-label')?.textContent?.trim() || '';
                const textBody = el.querySelector('.qp-q__choice-text');
                if (textBody) {
                    const innerLines = htmlToLines(textBody.innerHTML);
                    if (innerLines.length > 0) {
                        out.push(`${label} ${innerLines[0]}`.trim());
                        innerLines.slice(1).forEach(l => out.push(l));
                    } else if (label) {
                        out.push(label);
                    }
                    return;
                }
            }

            if (el.tagName === 'HR') {
                return;
            }

            // Generic block elements
            if (BLOCK_ELEMENT_TAGS.has(el.tagName)) {
                const hasBlockDescendants = Array.from(el.querySelectorAll('*')).some(
                    c => (!INLINE_TAGS.has(c.tagName) && c.tagName !== 'BR') || isInlineStyleBlock(c as HTMLElement)
                );
                if (!hasBlockDescendants) {
                    const txt = extractInline(el).replace(/\u00a0/g, ' ').replace(/\r?\n/g, '\n');
                    txt.split('\n').map(l => l.replace(/ {2,}/g, ' ').trim()).filter(Boolean).forEach(l => out.push(l));
                    return;
                }
            }

            walkChildren(el);
        };

        walkChildren(root);
        return out
            .map(line => line.replace(/\u00a0/g, ' ').replace(/([^\n])\s*([◆•])\s*/g, '$1\n$2 ').trim())
            .filter(Boolean);
    };

    for (const block of paperDoc.blocks) {
        if (!includeHeader && (block.kind === 'header' || block.kind === 'notes')) continue;

        if (block.kind === 'header') {
            const headerEl = document.createElement('div');
            headerEl.innerHTML = block.html;
            const badges = Array.from(headerEl.querySelectorAll('.qp-code-box, .qp-header__badge')).map(b => b.textContent?.trim()).filter(Boolean);
            if (badges.length) lines.push(badges.join(' '));
            [
                '.qp-header__title',
                '.qp-header__board',
                '.qp-header__term',
                '.qp-header__exam',
                '.qp-header__subject',
                '.qp-header__subject-ta',
                '.qp-header__subject-en',
            ].forEach(sel => {
                const t = headerEl.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim();
                if (t) lines.push(t);
            });
            headerEl.querySelectorAll('.qp-header__meta-block > div, .qp-header__meta-col > div').forEach(metaLine => {
                const t = metaLine.textContent?.replace(/\s+/g, ' ').trim();
                if (t) lines.push(t);
            });
            continue;
        }

        if (block.kind === 'section') {
            const secEl = document.createElement('div');
            secEl.innerHTML = block.html;
            const roman = secEl.querySelector('.qp-section__roman')?.textContent?.trim() || '';
            const title = secEl.querySelector('.qp-section__title')?.textContent?.replace(/\s+/g, ' ').trim() || '';
            const total = secEl.querySelector('.qp-section__total')?.textContent?.replace(/\s+/g, ' ').trim() || '';
            const combined = [roman, title, total].filter(Boolean).join(' ').trim();
            if (combined) lines.push(combined);
            continue;
        }

        if (block.kind === 'question') {
            const fullEl = document.createElement('div');
            fullEl.innerHTML = block.html || '';
            const isContinuation = Boolean(fullEl.querySelector('.qp-q--continuation'));
            const numEl = fullEl.querySelector('.qp-q__number, .qp-q__num');
            const qNum = isContinuation ? '' : (numEl?.textContent?.trim() || (block.displayNumber ? `${block.displayNumber}.` : ''));
            if (numEl) numEl.remove();
            const qHtml = block.fragments.length > 0 ? block.fragments.map(f => f.html).join('\n') : fullEl.innerHTML;
            const qLines = htmlToLines(qHtml);
            if (qLines.length > 0) {
                lines.push(qNum ? `${qNum} ${qLines[0]}` : qLines[0]);
                qLines.slice(1).forEach(l => lines.push(l));
            } else if (qNum) {
                lines.push(qNum);
            }
            continue;
        }

        const blockLines = htmlToLines(block.html);
        blockLines.forEach(l => lines.push(l));
    }

    return lines
        .join('\n')
        .trim()
        .replace(
            /([•◆]\s*முதல் 15 நிமிடம் சிந்தனை நேரமாகும்\.)\s*\n\s*[•◆]\s*(வினாக்களை வாசித்து விடைகளை வரிசைப்படுத்த இந்த நேரத்தைப் பயன்படுத்தலாம்\.)/g,
            '$1 $2'
        );
};

export const buildDesignCraftTextExportPayload = (
    bp: Blueprint,
    users: User[],
    paperTypes: QuestionPaperType[],
    overrideLayout?: any
): { filename: string; baseName: string; text: string } => {
    const paperType = paperTypes.find(t => t.id === bp.questionPaperTypeId);
    const layout = overrideLayout !== undefined ? overrideLayout : (bp as any).questionPaperLayout;
    const bpWithLayout = overrideLayout !== undefined ? { ...bp, questionPaperLayout: overrideLayout } : bp;
    const paperDoc = buildQuestionPaperDocument({
        blueprint: bpWithLayout,
        paperType,
        layout,
        screenPreview: false,
        standalone: false,
    });
    const text = extractPlainTextFromQuestionPaperDoc(paperDoc, true);
    const teacher = users.find(u => u.id === bp.ownerId);
    const baseName = buildStandardPaperBaseName(bp, teacher, paperType);
    return { filename: `${baseName}.txt`, baseName, text };
};
