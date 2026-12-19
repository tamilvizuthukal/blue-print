import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const textbooksDir = path.join(rootDir, 'public', 'textbooks');
const outDir = path.join(textbooksDir, 'data');

fs.mkdirSync(outDir, { recursive: true });

const BOOKS = [
  {
    id: '8_at',
    classLevel: '8',
    subject: 'Tamil AT',
    title: 'தமிழ் (AT) - வகுப்பு 8',
    subtitle: 'கேரளப் பாடநூல் · பகுதி 1 & 2 (ஒருங்கிணைக்கப்பட்டது)',
    files: ['8_at_1.txt', '8_at_2.txt'],
  },
  {
    id: '8_bt',
    classLevel: '8',
    subject: 'Tamil BT',
    title: 'தமிழ் (BT) - வகுப்பு 8',
    subtitle: 'கேரளப் பாடநூல் · அடிப்படைத் தமிழ்',
    files: ['8_bt_1.txt'],
  },
  {
    id: '9_at',
    classLevel: '9',
    subject: 'Tamil AT',
    title: 'தமிழ் (AT) - வகுப்பு 9',
    subtitle: 'கேரளப் பாடநூல் · பகுதி 1 & 2 (ஒருங்கிணைக்கப்பட்டது)',
    files: ['9_at_1.txt', '9_at_2.txt'],
  },
  {
    id: '9_bt',
    classLevel: '9',
    subject: 'Tamil BT',
    title: 'தமிழ் (BT) - வகுப்பு 9',
    subtitle: 'கேரளப் பாடநூல் · அடிப்படைத் தமிழ்',
    files: ['9_bt_1.txt'],
  },
  {
    id: '10_at',
    classLevel: '10',
    subject: 'Tamil AT',
    title: 'தமிழ் (AT) - வகுப்பு 10',
    subtitle: 'கேரளப் பாடநூல் · பகுதி 1 & 2 (ஒருங்கிணைக்கப்பட்டது)',
    files: ['10_at_1.txt', '10_at_2.txt'],
  },
  {
    id: '10_bt',
    classLevel: '10',
    subject: 'Tamil BT',
    title: 'தமிழ் (BT) - வகுப்பு 10',
    subtitle: 'கேரளப் பாடநூல் · அடிப்படைத் தமிழ்',
    files: ['10_bt_1.txt'],
  },
];

const GLOSSARY_UNIT_REGEX = /^(அகராதி|சொல்லகராதி|சொல்அகராதி|கலைச்சொல் அகராதி)/i;

function isRuleLine(line, ch) {
  const t = line.trim();
  return t.length >= 10 && [...t].every((c) => c === ch);
}

function parseGlossaryLines(rawLines) {
  const entries = [];
  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line || isRuleLine(line, '=') || isRuleLine(line, '-')) continue;
    // Match "word - meaning" or "word : meaning" or "word – meaning"
    const m = line.match(/^(.+?)\s+[-–—:]\s+(.+)$/);
    if (m) {
      entries.push({ word: m[1].trim(), meaning: m[2].trim() });
    }
  }
  return entries;
}

function classifyLabel(label) {
  const clean = label.replace(/:\s*$/, '').trim();
  if (/^நுழையும் முன்$/i.test(clean)) return 'intro';
  if (/^(ஆசிரியர் குறிப்பு|ஆசிரியர்\s*\/\s*நூல் குறிப்பு|நூல் குறிப்பு|ஆசிரியர் அறிமுகம்)/i.test(clean)) return 'teacherNote';
  if (/^(செயல்பாடுகள்|செயல்பாடு|கற்பவை கற்றபின்|மதிப்பீடு|பயிற்சி)/i.test(clean)) return 'activity';
  if (/^(பெட்டிச் செய்தி|பலகைச் செய்தி|தெரியுமா|அறிந்து கொள்வோம்|சிந்திக்க)/i.test(clean)) return 'box';
  return 'subheading';
}

function parseLessonBlocks(rawLines) {
  const blocks = [];
  let i = 0;

  const isSectionHeader = (idx) => {
    const line = (rawLines[idx] || '').trim();
    const m = line.match(/^([^:\n]{2,60}):\s*$/);
    if (!m) return null;
    // Avoid treating quoted/dialogue lines ending in : if followed by nothing? No, standalone label ending with :
    return m[1].trim();
  };

  let currentContext = 'body'; // 'body' | 'intro' | 'teacherNote' | 'activity' | 'box'

  while (i < rawLines.length) {
    const line = rawLines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    // Check standalone label ending with ':'
    const label = isSectionHeader(i);
    if (label) {
      const kind = classifyLabel(label);
      if (kind === 'intro' || kind === 'teacherNote' || kind === 'activity' || kind === 'box') {
        currentContext = kind;
        // Gather all lines until next special label (or end)
        const sectionLines = [];
        i++;
        while (i < rawLines.length) {
          const nextLabel = isSectionHeader(i);
          if (nextLabel && classifyLabel(nextLabel) !== 'subheading') break;
          // Also break on a subheading if we're in 'box' and hit normal prose? Usually box/teacherNote/activity run until next section
          sectionLines.push(rawLines[i]);
          i++;
        }
        const items = [];
        const paras = [];
        let currentPara = [];

        const flushPara = () => {
          if (currentPara.length > 0) {
            paras.push(currentPara.join(' '));
            currentPara = [];
          }
        };

        for (const sl of sectionLines) {
          const t = sl.trim();
          if (!t) {
            flushPara();
            continue;
          }
          if (/^[*•\-]\s+/.test(t)) {
            flushPara();
            items.push(t.replace(/^[*•\-]\s+/, '').trim());
          } else if (/^\d+\.\s+/.test(t) && kind === 'activity') {
            flushPara();
            items.push(t.replace(/^\d+\.\s+/, '').trim());
          } else if (items.length > 0 && /^\s{2,}/.test(sl)) {
            // Preserve line breaks for quoted poem lines inside activity items, otherwise join
            const prev = items[items.length - 1];
            if (kind === 'activity' && (t.startsWith('"') || prev.includes('\n') || t.length < 45)) {
              items[items.length - 1] = `${prev}\n${t}`;
            } else {
              items[items.length - 1] = `${prev} ${t}`;
            }
          } else if (/^[^:\n]{2,60}:\s*$/.test(t)) {
            // Sub-title inside box / teacherNote / activity (keep on its own paragraph)
            flushPara();
            paras.push(t);
          } else {
            currentPara.push(t);
          }
        }
        flushPara();

        blocks.push({
          type: kind,
          title: label,
          text: paras.join('\n\n'),
          items,
        });
        currentContext = 'body';
        continue;
      } else {
        blocks.push({ type: 'subheading', title: label });
        i++;
        continue;
      }
    }

    // Author attribution line like "- புலவர் வ. கலியபெருமாள்"
    if (/^[-–—]\s+[^\d]/.test(line) && line.length < 80 && !line.includes('. ')) {
      blocks.push({ type: 'author', text: line.replace(/^[-–—]\s+/, '').trim() });
      i++;
      continue;
    }

    // Bullet list outside activity
    if (/^[*•]\s+/.test(line)) {
      const items = [];
      while (i < rawLines.length && /^[*•]\s+/.test(rawLines[i].trim())) {
        items.push(rawLines[i].trim().replace(/^[*•]\s+/, '').trim());
        i++;
      }
      blocks.push({ type: 'list', items });
      continue;
    }

    // Gather a contiguous chunk of non-empty lines until blank line or next label
    const chunk = [];
    while (i < rawLines.length) {
      const cur = rawLines[i].trim();
      if (!cur) break;
      if (isSectionHeader(i)) break;
      if (/^[*•]\s+/.test(cur)) break;
      if (/^[-–—]\s+[^\d]/.test(cur) && cur.length < 80 && !cur.includes('. ') && chunk.length > 0) break;
      chunk.push(cur);
      i++;
    }

    if (chunk.length > 0) {
      // Heuristic: if multiple short lines (avg < 58 chars, >= 2 lines) -> poem/stanza
      const avgLen = chunk.reduce((s, l) => s + l.length, 0) / chunk.length;
      if (chunk.length >= 2 && avgLen < 58 && !chunk.some((l) => l.length > 95)) {
        blocks.push({ type: 'poem', lines: chunk });
      } else {
        blocks.push({ type: 'paragraph', text: chunk.join(' ') });
      }
    }
  }

  return blocks;
}

function groupLessonsIntoSubUnits(lessons, unitNumber) {
  if (lessons.length === 0) return [];

  // Find indices where a new sub-unit begins.
  // Typically lesson 1, 4, 7 have "SubUnitName - LessonTitle" (or "SubUnitName – LessonTitle").
  const splitIndices = [0];
  if (lessons.length === 9) {
    splitIndices.push(3, 6);
  } else {
    // Detect "X - Y" pattern at indices > 0
    for (let idx = 1; idx < lessons.length; idx++) {
      if (lessons[idx].subUnitHint && splitIndices.length < 3) {
        splitIndices.push(idx);
      }
    }
    // Fallback to even thirds if not 3 splits
    if (splitIndices.length !== 3 && lessons.length >= 3) {
      splitIndices.length = 0;
      const s1 = Math.ceil(lessons.length / 3);
      const s2 = Math.ceil((lessons.length * 2) / 3);
      splitIndices.push(0, s1, s2);
    }
  }

  const subUnits = [];
  for (let s = 0; s < splitIndices.length; s++) {
    const start = splitIndices[s];
    const end = s + 1 < splitIndices.length ? splitIndices[s + 1] : lessons.length;
    const slice = lessons.slice(start, end);
    if (slice.length === 0) continue;
    const first = slice[0];
    const subTitle = first.subUnitHint || `துணைப்பாடம் ${s + 1}`;
    subUnits.push({
      id: `u${unitNumber}_su${s + 1}`,
      subUnitNumber: s + 1,
      title: subTitle,
      lessons: slice.map((l) => ({
        id: l.id,
        lessonNumber: l.lessonNumber,
        title: l.displayTitle,
        rawTitle: l.rawTitle,
        blocks: l.blocks,
        searchText: l.searchText,
      })),
    });
  }
  return subUnits;
}

function parseSingleFile(filePath, unitNumberOffset = 0) {
  const txt = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n');

  const rawUnits = [];
  const glossaryEntries = [];

  let i = 0;
  let currentUnit = null;
  let currentLesson = null;
  let inGlossary = false;
  let glossaryBuffer = [];

  const flushLesson = () => {
    if (currentLesson && currentUnit) {
      const blocks = parseLessonBlocks(currentLesson.rawLines);
      const searchText = [
        currentLesson.rawTitle,
        ...blocks.map((b) => [b.title, b.text, ...(b.lines || []), ...(b.items || [])].filter(Boolean).join(' ')),
      ].join(' ');
      currentUnit.lessons.push({
        ...currentLesson,
        blocks,
        searchText,
      });
      currentLesson = null;
    }
  };

  const flushUnit = () => {
    flushLesson();
    if (inGlossary) {
      glossaryEntries.push(...parseGlossaryLines(glossaryBuffer));
      glossaryBuffer = [];
      inGlossary = false;
    }
    if (currentUnit) {
      rawUnits.push(currentUnit);
      currentUnit = null;
    }
  };

  while (i < lines.length) {
    // Check unit header: === \n title \n ===
    if (
      i + 2 < lines.length &&
      isRuleLine(lines[i], '=') &&
      lines[i + 1].trim() &&
      isRuleLine(lines[i + 2], '=')
    ) {
      flushUnit();
      const unitHeader = lines[i + 1].trim();
      if (GLOSSARY_UNIT_REGEX.test(unitHeader)) {
        inGlossary = true;
        glossaryBuffer = [];
      } else {
        const um = unitHeader.match(/அலகு\s*(\d+)\s*[:\-–]\s*(.+)/);
        const unitNumber = um ? Number(um[1]) : rawUnits.length + 1 + unitNumberOffset;
        const unitTitle = um ? um[2].trim() : unitHeader;
        currentUnit = {
          id: `unit_${unitNumber}`,
          unitNumber,
          title: unitTitle,
          fullHeader: unitHeader,
          introLines: [],
          lessons: [],
        };
      }
      i += 3;
      continue;
    }

    // Check lesson header: --- \n title \n ---
    if (
      !inGlossary &&
      currentUnit &&
      i + 2 < lines.length &&
      isRuleLine(lines[i], '-') &&
      lines[i + 1].trim() &&
      isRuleLine(lines[i + 2], '-')
    ) {
      flushLesson();
      const lessonHeader = lines[i + 1].trim();
      const lm = lessonHeader.match(/^(\d+)\.\s*(.+)$/);
      const lessonNumber = lm ? Number(lm[1]) : currentUnit.lessons.length + 1;
      const bodyTitle = lm ? lm[2].trim() : lessonHeader;

      // Check if "SubUnit - LessonTitle" (only when it's not a parenthetical subtitle)
      let subUnitHint = '';
      let displayTitle = bodyTitle;
      const dashMatch = bodyTitle.match(/^(.+?)\s+-\s+(.+)$/);
      if (dashMatch && [1, 4, 6, 7, 8].includes(lessonNumber)) {
        subUnitHint = dashMatch[1].trim();
        displayTitle = dashMatch[2].trim();
      }

      currentLesson = {
        id: `u${currentUnit.unitNumber}_l${lessonNumber}`,
        lessonNumber,
        rawTitle: lessonHeader,
        displayTitle,
        subUnitHint,
        rawLines: [],
      };
      i += 3;
      continue;
    }

    if (inGlossary) {
      glossaryBuffer.push(lines[i]);
    } else if (currentLesson) {
      currentLesson.rawLines.push(lines[i]);
    } else if (currentUnit) {
      currentUnit.introLines.push(lines[i]);
    }
    i++;
  }

  flushUnit();

  return { rawUnits, glossaryEntries };
}

function mergeGlossaries(allEntries) {
  const map = new Map();
  for (const entry of allEntries) {
    const key = entry.word.trim();
    if (!key) continue;
    if (!map.has(key)) {
      map.set(key, entry.meaning);
    } else {
      const existing = map.get(key);
      if (existing !== entry.meaning && !existing.includes(entry.meaning)) {
        map.set(key, `${existing}; ${entry.meaning}`);
      }
    }
  }
  return Array.from(map.entries())
    .map(([word, meaning]) => ({ word, meaning }))
    .sort((a, b) => a.word.localeCompare(b.word, 'ta'));
}

const catalog = [];

for (const book of BOOKS) {
  const allUnits = [];
  const allGlossary = [];

  for (const fileName of book.files) {
    const fullPath = path.join(textbooksDir, fileName);
    const { rawUnits, glossaryEntries } = parseSingleFile(fullPath, allUnits.length);
    for (const u of rawUnits) {
      const introBlocks = parseLessonBlocks(u.introLines);
      const subUnits = groupLessonsIntoSubUnits(u.lessons, u.unitNumber);
      allUnits.push({
        id: u.id,
        unitNumber: u.unitNumber,
        title: u.title,
        fullHeader: u.fullHeader,
        intro: introBlocks,
        subUnits,
        lessonCount: u.lessons.length,
      });
    }
    allGlossary.push(...glossaryEntries);
  }

  allUnits.sort((a, b) => a.unitNumber - b.unitNumber);
  const glossary = mergeGlossaries(allGlossary);
  const totalLessons = allUnits.reduce((sum, u) => sum + u.lessonCount, 0);

  const bookData = {
    id: book.id,
    classLevel: book.classLevel,
    subject: book.subject,
    title: book.title,
    subtitle: book.subtitle,
    units: allUnits,
    glossary,
    totalLessons,
  };

  fs.writeFileSync(path.join(outDir, `${book.id}.json`), JSON.stringify(bookData, null, 2), 'utf8');
  catalog.push({
    id: book.id,
    classLevel: book.classLevel,
    subject: book.subject,
    title: book.title,
    subtitle: book.subtitle,
    unitCount: allUnits.length,
    lessonCount: totalLessons,
    glossaryCount: glossary.length,
  });
  console.log(`Built ${book.id}.json: ${allUnits.length} units, ${totalLessons} lessons, ${glossary.length} glossary entries`);
}

fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(catalog, null, 2), 'utf8');
console.log('Built index.json');
