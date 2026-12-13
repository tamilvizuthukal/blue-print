import React, { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { BlueprintItem, MatchPairItem, ProfileRow, WordSunNode, StructuredQuestionContent } from '../types';
import SimpleRichTextEditor from './SimpleRichTextEditor';
import { stripLeadingNbspHtml, stripLeadingNbspText } from '../utils/htmlSanitizer';
import { scheduleTextareaFit } from '../utils/textareaAutoFit';

const cleanOnPasteOrArtifact = (val: string) =>
  /(?:&amp;nbsp;|&nbsp;|\u00a0)/i.test(val) ? stripLeadingNbspText(val) : val;

const makeId = () => globalThis.crypto?.randomUUID?.() || `q-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const makeWordSunDefault = () => ({ prompt: '', centerText: '', nodes: Array.from({ length: 4 }, (_, position) => ({ id: makeId(), text: '', position, isBlank: position < 2 })) });

const wordSunNodePlaceholder = (index: number) =>
  ['விருப்பம் மேலே', 'விருப்பம் கீழே', 'விருப்பம் இடது', 'விருப்பம் வலது'][index] || `விருப்பம் ${index + 1}`;

const wordSunNodeAngle = (index: number, total: number) => {
  const cardinals = [-Math.PI / 2, Math.PI / 2, Math.PI, 0];
  if (index < 4) return cardinals[index];
  const extraIdx = index - 4;
  const extraCount = Math.max(1, total - 4);
  if (extraCount <= 4) {
    return [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4, -(3 * Math.PI) / 4][extraIdx];
  }
  return -Math.PI / 2 + (2 * Math.PI * (extraIdx + 0.5)) / extraCount;
};

function AutoFitTextarea({ value, className, onInput, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    scheduleTextareaFit(ref.current);
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      className={`${className || ''} py-1.5 px-2.5 min-h-[34px] overflow-hidden resize-none leading-[20px]`}
      onInput={e => {
        scheduleTextareaFit(e.currentTarget);
        onInput?.(e);
      }}
      {...props}
    />
  );
}

const handleTabInTextarea = (e: React.KeyboardEvent<HTMLTextAreaElement>, current: string, onChange: (next: string) => void) => {
  if (e.key !== 'Tab') return;
  e.preventDefault();
  const el = e.currentTarget;
  const start = el.selectionStart ?? current.length;
  const end = el.selectionEnd ?? start;
  const spaces = '    ';
  const next = current.slice(0, start) + spaces + current.slice(end);
  onChange(next);
  requestAnimationFrame(() => {
    el.selectionStart = el.selectionEnd = start + spaces.length;
  });
};

const renderPromptHtml = (prompt?: string) => {
  const cleaned = stripLeadingNbspHtml(prompt || '');
  if (!cleaned) return null;
  if (/<[a-z][\s\S]*>/i.test(cleaned)) {
    const safe = DOMPurify.sanitize(cleaned, {
      ADD_TAGS: ['table', 'tbody', 'tr', 'td', 'th', 'br', 'b', 'i', 'u', 'strong', 'em', 'p', 'span', 'ul', 'ol', 'li', 'img'],
      ADD_ATTR: ['style', 'class', 'src', 'alt', 'width', 'height', 'colspan', 'rowspan']
    });
    return <span dangerouslySetInnerHTML={{ __html: safe }} />;
  }
  return <span>{stripLeadingNbspText(prompt)}</span>;
};

export function StructuredQuestionPreview({ item }: { item: BlueprintItem }) {
  const content = item.questionContent;
  if (!content || content.type === 'text') return null;
  if (content.type === 'match_pairs' && content.matchPairs) {
    const data = content.matchPairs;
    return <>{data.prompt && <div className="sq-structured-prompt">{renderPromptHtml(data.prompt)}</div>}<div className="sq-match" aria-label="பொருத்துக வினா">
        {[{ items: data.leftItems }, { items: data.rightItems }].map((column, ci) =>
        <section key={ci}>{column.items.map((row, index) => <div className="sq-match-row" key={row.id}><span className="font-normal">{ci === 0 ? `${letterLabel(index)})` : `${index + 1}.`}</span><span>{stripLeadingNbspText(row.text) || '\u00a0'}</span></div>)}</section>)}</div></>;
  }
  if (content.type === 'profile_table' && content.profileTable) return <>
    {content.profileTable.prompt && <div className="sq-structured-prompt">{renderPromptHtml(content.profileTable.prompt)}</div>}
    <div className={`sq-profile ${content.profileTable.bordered !== false ? 'bordered' : ''}`}>
      <div className="sq-profile-title">தன்விவரப் பட்டியல்</div>
      {content.profileTable.rows.map(row => <div className="sq-profile-row" key={row.id}><b>{stripLeadingNbspText(row.label)}</b><span className="sq-profile-colon">:</span><span>{stripLeadingNbspText(row.value)}</span></div>)}
    </div>
  </>;
  if (content.type === 'multiple_choice' && content.multipleChoice) return <>
    {content.multipleChoice.prompt && <div className="sq-structured-prompt">{renderPromptHtml(content.multipleChoice.prompt)}</div>}
    <div className={`grid grid-cols-1 gap-x-6 gap-y-2 ${content.multipleChoice.optionsPerLine === 1 ? '' : 'sm:grid-cols-2'}`}>{content.multipleChoice.options.map((option, i) => <div className="flex gap-2" key={option.id}><b>{letterLabel(i)})</b><span>{stripLeadingNbspText(option.text)}</span></div>)}</div>
  </>;
  if (content.type === 'word_sun' && content.wordSun) {
    const { centerText, nodes } = content.wordSun;
    const graphemes = (text: string) => { const Segmenter=(Intl as any).Segmenter; return Segmenter ? [...new Segmenter('ta',{granularity:'grapheme'}).segment(text)].map((part:any)=>part.segment) : Array.from(text); };
    const wrap = (text: string, limit: number) => {
      const result: string[] = []; let current = '';
      const splitLongWord = (word: string) => { const chars = graphemes(word); while (chars.length > limit) result.push(chars.splice(0, limit).join('')); return chars.join(''); };
      for (const word of String(text || '').trim().split(/\s+/).filter(Boolean)) {
        const remainder = splitLongWord(word); if (!remainder) continue;
        const next = current ? `${current} ${remainder}` : remainder;
        if (current && graphemes(next).length > limit) { result.push(current); current = remainder; } else current = next;
      }
      if (current) result.push(current);
      return result.length ? result : [''];
    };
    const measure = (text: string) => { const line = wrap(text, 11); return { lines: line, w: Math.min(200, Math.max(128, Math.max(...line.map(v => graphemes(v).length), 0) * 14 + 28)), h: Math.max(42, line.length * 20 + 14) }; };
    const center = measure(centerText);
    center.w = Math.min(250, Math.max(220, center.w));
    const sizedNodes = nodes.map(node => ({ ...node, ...measure(node.text) }));
    const maxNodeWidth = Math.max(114, ...sizedNodes.map(node => node.w));
    const maxNodeHeight = Math.max(40, ...sizedNodes.map(node => node.h));
    const radius = nodes.length ? Math.max(115, nodes.length * 32, (center.w + maxNodeWidth) / 2 + 18, (center.h + maxNodeHeight) / 2 + 18) : 0;
    const radiusX = nodes.length ? Math.max(radius * 1.28, (center.w + maxNodeWidth) / 2 + 24) : 0;
    const radiusY = nodes.length ? Math.max((center.h + maxNodeHeight) / 2 + 16, radius * 0.72) : 0;
    const width = nodes.length ? Math.max(360, radiusX * 2 + maxNodeWidth + 30) : Math.max(300, center.w + 40);
    const height = nodes.length ? Math.max(220, radiusY * 2 + maxNodeHeight + 24) : Math.max(120, center.h + 40);
    const cx = width / 2, cy = height / 2;
    const positioned = sizedNodes.map((node, i) => { const angle = wordSunNodeAngle(i, sizedNodes.length); return { ...node, x: cx + Math.cos(angle) * radiusX, y: cy + Math.sin(angle) * radiusY }; });
    const edge = (x: number, y: number, w: number, h: number, dx: number, dy: number) => { const scale=1/Math.max(Math.abs(dx)/(w/2),Math.abs(dy)/(h/2),0.001); return {x:x+dx*scale,y:y+dy*scale}; };
    return <>{content.wordSun.prompt && <div className="sq-structured-prompt">{renderPromptHtml(content.wordSun.prompt)}</div>}<svg className="sq-word-sun" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="சொற்சூரியன் வினா">
      {positioned.map(node => {const start=edge(cx,cy,center.w,center.h,node.x-cx,node.y-cy);const end=edge(node.x,node.y,node.w,node.h,cx-node.x,cy-node.y);return <line key={`l-${node.id}`} x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="currentColor" strokeWidth="1.5"/>;})}
      {positioned.map(node => <g key={node.id}><rect x={node.x-node.w/2} y={node.y-node.h/2} width={node.w} height={node.h} rx="4" fill="white" stroke="currentColor" strokeDasharray={node.isBlank ? '5 4' : undefined}/><text x={node.x} y={node.y-(node.lines.length-1)*9} textAnchor="middle" dominantBaseline="middle">{(node.isBlank ? [''] : node.lines).map((line,i)=><tspan key={i} x={node.x} dy={i===0?0:18}>{line}</tspan>)}</text></g>)}
      <g><rect x={cx-center.w/2} y={cy-center.h/2} width={center.w} height={center.h} rx="6" fill="white" stroke="currentColor" strokeWidth="2"/><text x={cx} y={cy-(center.lines.length-1)*9} textAnchor="middle" dominantBaseline="middle">{center.lines.map((line,i)=><tspan key={i} x={cx} dy={i===0?0:18}>{line}</tspan>)}</text></g>
    </svg></>;
  }
  return null;
}

const letterLabels = ['அ','ஆ','இ','ஈ','உ','ஊ','எ','ஏ','ஐ','ஒ','ஓ','ஔ'];
const letterLabel = (i: number) => letterLabels[i] || String(i + 1);

export default function StructuredQuestionEditor({ item, contentValue, onChange, onTypeChange, lockType = false }: { item: BlueprintItem; contentValue?: StructuredQuestionContent; onChange: (content: StructuredQuestionContent) => void; onTypeChange?: (type: StructuredQuestionContent['type']) => void; lockType?: boolean }) {
  const content = contentValue || item.questionContent || { type: 'text' as const };
  const [selectedType, setSelectedType] = useState<StructuredQuestionContent['type']>(content.type);
  const makeMcqDraft = (value?: NonNullable<StructuredQuestionContent['multipleChoice']>) => {
    const rawOptions = value?.options?.length ? value.options : Array.from({ length: 4 }, () => ({ id: makeId(), text: '' }));
    const options = rawOptions.map(o => ({ ...o, text: stripLeadingNbspText(o.text) }));
    const ids = value?.correctOptionIds?.length ? value.correctOptionIds : (value?.correctOptionId ? [value.correctOptionId] : []);
    const selectionMode = value?.selectionMode || (ids.length > 1 ? 'multiple' : 'single');
    const optionsPerLine = value?.optionsPerLine === 1 || value?.optionsPerLine === 2
      ? value.optionsPerLine
      : (selectionMode === 'multiple' ? 1 : 2);
    return { prompt: stripLeadingNbspHtml(value?.prompt || ''), options, correctOptionId: value?.correctOptionId || ids[0] || '', correctOptionIds: ids, selectionMode, optionsPerLine } as NonNullable<StructuredQuestionContent['multipleChoice']>;
  };
  const [mcqDraft, setMcqDraft] = useState(makeMcqDraft(content.multipleChoice));
  const commitMcqDraft = (nextDraft: NonNullable<StructuredQuestionContent['multipleChoice']>) => {
    setMcqDraft(nextDraft);
    onChange({ type: 'multiple_choice', multipleChoice: nextDraft });
  };
  useEffect(() => { setSelectedType(content.type); if (content.multipleChoice) setMcqDraft(makeMcqDraft(content.multipleChoice)); }, [content.type, content.multipleChoice]);
  const type = selectedType;
  const updateMatch = (patch: Partial<NonNullable<StructuredQuestionContent['matchPairs']>>) => onChange({ ...content, type, matchPairs: { prompt: '', leftTitle: '', rightTitle: '', leftItems: [], rightItems: [], answerMappings: [], ...content.matchPairs, ...patch } });
  const updateProfile = (patch: Partial<NonNullable<StructuredQuestionContent['profileTable']>>) => onChange({ ...content, type, profileTable: { prompt: '', rows: [], bordered: true, ...content.profileTable, ...patch } });
  const updateSun = (patch: Partial<NonNullable<StructuredQuestionContent['wordSun']>>) => onChange({ ...content, type, wordSun: { ...makeWordSunDefault(), ...content.wordSun, ...patch } });
  const updatePassageQA = (patch: Partial<NonNullable<StructuredQuestionContent['passageQA']>>) => onChange({
    ...content,
    type,
    passageQA: {
      prompt: 'பின்வரும் பத்தியை வாசித்து, அதற்கான வினாக்களுக்கு விடை எழுதுக.',
      passage: '',
      questions: [],
      ...content.passageQA,
      ...patch
    }
  });
  const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[12px] font-['TAU-Paalai',serif] outline-none focus:border-indigo-500";
  const button = 'inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50';
  return <div className="space-y-2.5">
    {!lockType && <label className="block text-xs font-bold text-slate-600">வினா வடிவம்
      <select className={`${inputClass} mt-1`} value={type} onChange={e => { const next=e.target.value as StructuredQuestionContent['type']; setSelectedType(next); onTypeChange?.(next); if(next==='multiple_choice') { const multipleChoice=content.multipleChoice || {prompt:'',options:Array.from({length:4},()=>({id:makeId(),text:''})),correctOptionId:''}; setMcqDraft(multipleChoice); onChange({type:next,multipleChoice}); } else if(next==='word_sun') onChange({type:next,wordSun:content.wordSun || makeWordSunDefault()}); else if(next==='profile_table') onChange({type:next,profileTable:content.profileTable || {prompt:'கீழ்வரும் தன்விவரப்பட்டியலை வாழ்க்கைக் குறிப்பாக மாற்றி எழுதுக.',rows:['பெயர்','பிறப்பு','பெற்றோர்','கல்வி','பணி','விருது','இறப்பு'].map(label=>({id:makeId(),label,value:''})),bordered:true}}); else if(next==='match_pairs') onChange({type:next,matchPairs:content.matchPairs || {prompt:'இணைத்து எழுதுக.',leftTitle:'',rightTitle:'',leftItems:[{id:makeId(),text:''},{id:makeId(),text:''}],rightItems:[{id:makeId(),text:''},{id:makeId(),text:''}],answerMappings:[]}}); else onChange({ type: next }); }}>
        <option value="text">சாதாரண உரை வினா</option><option value="match_pairs">ஏற்றபடி இணைத்து எழுதுக</option><option value="profile_table">தன்விவரப் பட்டியல்</option><option value="word_sun">சொற்சூரியனைப் பூர்த்தி செய்க.</option><option value="multiple_choice">பல்தேர்வு வினா</option>
      </select>
    </label>}
    {type === 'multiple_choice' && (() => {
      const selectedIds = (mcqDraft.correctOptionIds || []).filter(id => mcqDraft.options.some(option => option.id === id));
      const isMultiple = mcqDraft.selectionMode === 'multiple';
      const updateSelection = (id: string, checked: boolean) => {
        const nextIds = isMultiple
          ? (checked ? [...selectedIds, id] : selectedIds.filter(value => value !== id))
          : (checked ? [id] : []);
        commitMcqDraft({ ...mcqDraft, correctOptionId: nextIds[0] || '', correctOptionIds: nextIds });
      };
      const isValid = !!mcqDraft.prompt.trim() && mcqDraft.options.length >= 2 && mcqDraft.options.every(option => option.text.trim()) && selectedIds.length >= (isMultiple ? 2 : 1);
      return <section className="space-y-3.5 rounded-2xl border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/70 p-3.5 sm:p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-100 text-xs font-black text-indigo-700">?</span>
            <span className="text-xs font-extrabold tracking-tight text-slate-800">வினா &amp; விருப்பங்கள்</span>
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200/70" role="group" aria-label="சரியான விடை முறை">
            <button
              type="button"
              onClick={() => {
                const ids = selectedIds.slice(0, 1);
                commitMcqDraft({ ...mcqDraft, selectionMode: 'single', correctOptionId: ids[0] || '', correctOptionIds: ids });
              }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${!isMultiple ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              ஒரே விடை (MCI)
            </button>
            <button
              type="button"
              onClick={() => {
                commitMcqDraft({ ...mcqDraft, selectionMode: 'multiple', correctOptionId: selectedIds[0] || '', correctOptionIds: selectedIds });
              }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer ${isMultiple ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              பல கூற்றுகள்
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <SimpleRichTextEditor
            autoGrow
            hideAIButtons
            value={mcqDraft.prompt}
            onChange={(val: string) => commitMcqDraft({ ...mcqDraft, prompt: val })}
            placeholder="வினாவை உள்ளிடவும்..."
          />
        </div>

        <div className="space-y-2">
          {mcqDraft.options.map((option, i) => {
            const isSelected = selectedIds.includes(option.id);
            return (
              <div
                key={option.id}
                className={`group flex items-center gap-2.5 rounded-xl border p-2 transition-all duration-150 ${
                  isSelected
                    ? 'border-emerald-400 bg-gradient-to-r from-emerald-50/90 to-teal-50/50 shadow-xs ring-1 ring-emerald-200/80'
                    : 'border-slate-200/90 bg-white hover:border-indigo-200'
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-black transition-colors ${
                    isSelected
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 group-hover:bg-indigo-50 group-hover:text-indigo-700'
                  }`}
                >
                  {letterLabel(i)})
                </span>
                <textarea
                  className="w-full min-h-[36px] resize-none border-0 bg-transparent px-1 py-1.5 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
                  rows={1}
                  placeholder={`தேர்வு ${i + 1}`}
                  value={stripLeadingNbspText(option.text)}
                  onKeyDown={e => handleTabInTextarea(e, option.text, nextText => commitMcqDraft({ ...mcqDraft, options: mcqDraft.options.map(o => o.id === option.id ? { ...o, text: nextText } : o) }))}
                  onChange={e => commitMcqDraft({ ...mcqDraft, options: mcqDraft.options.map(o => o.id === option.id ? { ...o, text: cleanOnPasteOrArtifact(e.target.value) } : o) })}
                />
                <label
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-all ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700'
                  }`}
                >
                  <input
                    type={isMultiple ? 'checkbox' : 'radio'}
                    name={`correct-answer-${item.id}`}
                    checked={isSelected}
                    onChange={e => updateSelection(option.id, e.target.checked)}
                    className="sr-only"
                  />
                  <span>{isSelected ? '✓ சரி' : 'சரி'}</span>
                </label>
                <button
                  type="button"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-25 cursor-pointer"
                  aria-label="ஆப்ஷனை நீக்கு"
                  disabled={mcqDraft.options.length <= 2}
                  onClick={() => commitMcqDraft({ ...mcqDraft, options: mcqDraft.options.filter(o => o.id !== option.id), correctOptionId: selectedIds.filter(id => id !== option.id)[0] || '', correctOptionIds: selectedIds.filter(id => id !== option.id) })}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/70 px-3 py-1.5 text-xs font-bold text-indigo-700 transition-all hover:bg-indigo-100 active:scale-95 cursor-pointer"
            onClick={() => commitMcqDraft({ ...mcqDraft, options: [...mcqDraft.options, { id: makeId(), text: '' }] })}
          >
            <Plus size={14} /> தேர்வு சேர்
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex gap-1 rounded-lg bg-slate-200 p-0.5" role="group" aria-label="ஆப்ஷன் வரிசை அமைப்பு">
              <button type="button" onClick={() => commitMcqDraft({ ...mcqDraft, optionsPerLine: 1 })} className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors cursor-pointer ${mcqDraft.optionsPerLine === 1 ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-800'}`}>வரிக்கு 1 வீதம்</button>
              <button type="button" onClick={() => commitMcqDraft({ ...mcqDraft, optionsPerLine: 2 })} className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors cursor-pointer ${(mcqDraft.optionsPerLine || 2) === 2 ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-800'}`}>வரிக்கு 2 வீதம்</button>
            </div>
            {!isValid && (
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
                {!mcqDraft.prompt.trim() ? 'வினா உரையை உள்ளிடவும்' : mcqDraft.options.some(o => !o.text.trim()) ? 'அனைத்து தேர்வுகளையும் நிரப்பவும்' : `குறைந்தது ${isMultiple ? 2 : 1} சரியான விடையைத் தேர்ந்தெடுக்கவும்`}
              </span>
            )}
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${isValid ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
              சரியான விடைகள்: {selectedIds.length}
            </span>
          </div>
        </div>
      </section>;
    })()}
    {type === 'match_pairs' && (() => { const data = content.matchPairs || { prompt: 'இணைத்து எழுதுக.', leftTitle: '', rightTitle: '', leftItems: [{id: makeId(),text:''},{id:makeId(),text:''}], rightItems: [{id: makeId(),text:''},{id:makeId(),text:''}], answerMappings: [] }; const unmappedCount = data.leftItems.filter(left => !data.answerMappings.find(m => m.leftId === left.id && data.rightItems.some(r => r.id === m.rightId))).length; return <><div className="space-y-1"><span className="block text-xs font-bold text-slate-600">வினா உரை</span><SimpleRichTextEditor autoGrow hideAIButtons value={stripLeadingNbspHtml(data.prompt || '')} onChange={(val: string) => updateMatch({ prompt: val })} placeholder="இணைத்து எழுதுக." /></div>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">{(['left','right'] as const).map(side => { const rows = side === 'left' ? data.leftItems : data.rightItems; return <section key={side} className="rounded-xl border border-slate-200 p-2"><div className="mb-1.5 text-[10px] font-bold text-slate-500">{side==='left' ? 'இடது பக்கம் (அ, ஆ, இ, ஈ)' : 'வலது பக்கம் (1, 2, 3, 4)'}</div>{rows.map((row,i) => <div className="mb-1.5 flex items-start gap-2" key={row.id}><b className="pt-2">{side==='left' ? `${letterLabel(i)})` : `${i+1}.`}</b><textarea className={inputClass} rows={2} value={stripLeadingNbspText(row.text)} onKeyDown={e => handleTabInTextarea(e, row.text, nextText => { const next=rows.map(v=>v.id===row.id?{...v,text:nextText}:v); updateMatch(side==='left'?{leftItems:next}:{rightItems:next}); })} onChange={e => { const nextVal = cleanOnPasteOrArtifact(e.target.value); const next=rows.map(v=>v.id===row.id?{...v,text:nextVal}:v); updateMatch(side==='left'?{leftItems:next}:{rightItems:next}); }}/><button className="pt-2 text-red-600" aria-label="வரிசை நீக்கு" onClick={()=>{const next=rows.filter(v=>v.id!==row.id); updateMatch(side==='left'?{leftItems:next}:{rightItems:next});}}><Trash2 size={16}/></button></div>)}<button className={button} onClick={()=>{const next=[...rows,{id:makeId(),text:''}];updateMatch(side==='left'?{leftItems:next}:{rightItems:next});}}><Plus size={14}/> வரிசை சேர்</button></section>; })}</div>
      {unmappedCount > 0 && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700">⚠️ {unmappedCount} வரிசைக்கு பொருத்தம் தேர்வு செய்யப்படவில்லை.</div>}
      {data.leftItems.map((left,index) => { const mappedId = data.answerMappings.find(m=>m.leftId===left.id)?.rightId||''; const isMissing = !mappedId || !data.rightItems.some(r => r.id === mappedId); return <div className="grid grid-cols-2 items-center gap-2" key={left.id}><span className="truncate text-xs">{letterLabel(index)}) {stripLeadingNbspText(left.text) || `வரிசை ${index+1}`}</span><select className={`${inputClass} ${isMissing ? 'border-red-500 bg-red-50' : ''}`} aria-label="பதில் பொருத்தம்" value={mappedId} onChange={e=>updateMatch({answerMappings:[...data.answerMappings.filter(m=>m.leftId!==left.id),...(e.target.value?[{leftId:left.id,rightId:e.target.value}]:[])]})}><option value="">பொருத்தம் தேர்வு செய்யவும்</option>{data.rightItems.map((r,i)=><option key={r.id} value={r.id}>{i+1}. {stripLeadingNbspText(r.text)}</option>)}</select></div>; })}
    </>; })()}
    {type === 'profile_table' && (() => { const rows=content.profileTable?.rows||[]; return <div className="space-y-2"><label className="block text-xs font-bold text-slate-600">வினா உரை<AutoFitTextarea className={inputClass} placeholder="வினாவை உள்ளிடவும்" value={stripLeadingNbspText(content.profileTable?.prompt||'')} onChange={e=>updateProfile({prompt:cleanOnPasteOrArtifact(e.target.value)})}/></label>{rows.map((row,i)=><div className="grid grid-cols-[minmax(100px,130px)_14px_1fr_auto] items-start gap-1.5" key={row.id}><AutoFitTextarea className={inputClass} placeholder="விவரம்" value={stripLeadingNbspText(row.label)} onChange={e=>updateProfile({rows:rows.map(r=>r.id===row.id?{...r,label:cleanOnPasteOrArtifact(e.target.value)}:r)})}/><span className="pt-1.5 text-center font-bold text-slate-600 select-none" aria-hidden="true">:</span><AutoFitTextarea className={inputClass} placeholder="உள்ளடக்கம்" value={stripLeadingNbspText(row.value)} onChange={e=>updateProfile({rows:rows.map(r=>r.id===row.id?{...r,value:cleanOnPasteOrArtifact(e.target.value)}:r)})}/><div className="flex items-center gap-1 pt-1"><button className={button} disabled={!i} onClick={()=>{const n=[...rows];[n[i-1],n[i]]=[n[i],n[i-1]];updateProfile({rows:n})}}><ArrowUp size={13}/></button><button className={button} disabled={i===rows.length-1} onClick={()=>{const n=[...rows];[n[i+1],n[i]]=[n[i],n[i+1]];updateProfile({rows:n})}}><ArrowDown size={13}/></button><button className="p-1 text-red-600" onClick={()=>updateProfile({rows:rows.filter(r=>r.id!==row.id)})}><Trash2 size={15}/></button></div></div>)}<button className={button} onClick={()=>updateProfile({rows:[...rows,{id:makeId(),label:'',value:''}]})}><Plus size={14}/> வரிசை சேர்</button></div>; })()}
    {type === 'word_sun' && (() => { const data=content.wordSun||makeWordSunDefault(); const nodes=data.nodes; return <><label className="block text-xs font-bold text-slate-600">வினா உரை<textarea className={inputClass} rows={2} placeholder="வினாவை உள்ளிடவும்" value={stripLeadingNbspText(data.prompt || '')} onChange={e=>updateSun({prompt:cleanOnPasteOrArtifact(e.target.value)})}/></label><input className={inputClass} placeholder="மைய வினா / சொல்" value={stripLeadingNbspText(data.centerText)} onChange={e=>updateSun({centerText:cleanOnPasteOrArtifact(e.target.value)})}/>{nodes.map((node,i)=><div className="flex items-center gap-2" key={node.id}><textarea className={`${inputClass} ${node.isBlank ? 'border-dashed bg-slate-100 text-slate-400 cursor-not-allowed' : ''}`} rows={2} disabled={!!node.isBlank} value={node.isBlank ? '' : stripLeadingNbspText(node.text)} placeholder={wordSunNodePlaceholder(i)} onChange={e=>updateSun({nodes:nodes.map(n=>n.id===node.id?{...n,text:cleanOnPasteOrArtifact(e.target.value)}:n)})}/><label className="flex shrink-0 items-center gap-1 text-[10px]"><input type="checkbox" checked={!!node.isBlank} onChange={e=>updateSun({nodes:nodes.map(n=>n.id===node.id?{...n,isBlank:e.target.checked}:n)})}/> காலியிடம்</label><button className={button} disabled={!i} onClick={()=>{const n=[...nodes];[n[i-1],n[i]]=[n[i],n[i-1]];updateSun({nodes:n.map((v,j)=>({...v,position:j}))})}}><ArrowUp size={14}/></button><button className={button} disabled={i===nodes.length-1} onClick={()=>{const n=[...nodes];[n[i+1],n[i]]=[n[i],n[i+1]];updateSun({nodes:n.map((v,j)=>({...v,position:j}))})}}><ArrowDown size={14}/></button><button className="text-red-600" onClick={()=>updateSun({nodes:nodes.filter(n=>n.id!==node.id)})}><Trash2 size={16}/></button></div>)}<button className={button} onClick={()=>updateSun({nodes:[...nodes,{id:makeId(),text:'',position:nodes.length,isBlank:false}]})}><Plus size={14}/> சொல் சேர்</button></>; })()}
    {type === 'passage_qa' && (() => {
      const data = content.passageQA || { prompt: 'பின்வரும் பத்தியை வாசித்து, அதற்கான வினாக்களுக்கு விடை எழுதுக.', passage: '', questions: [{ id: makeId(), qNo: '1.', text: '', marks: '1' }] };
      const questions = data.questions || [];
      return (
        <div className="space-y-2.5">
          <label className="block text-xs font-bold text-slate-600">
            வினா தலைப்பு
            <AutoFitTextarea
              className={`${inputClass} mt-1`}
              placeholder="பின்வரும் பத்தியை வாசித்து, அதற்கான வினாக்களுக்கு விடை எழுதுக."
              value={stripLeadingNbspText(data.prompt || '')}
              onChange={e => updatePassageQA({ prompt: cleanOnPasteOrArtifact(e.target.value) })}
            />
          </label>
          <div className="space-y-1">
            <span className="block text-xs font-bold text-slate-600">பத்தி (Passage)</span>
            <SimpleRichTextEditor
              autoGrow
              hideAIButtons
              value={stripLeadingNbspHtml(data.passage || '')}
              onChange={(val: string) => updatePassageQA({ passage: val })}
              placeholder="வாசிப்பதற்கான பத்தியை இங்கே உள்ளிடவும்..."
            />
          </div>
          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-600">வினாக்கள்</span>
            {questions.map((q, idx) => (
              <div key={q.id} className="grid grid-cols-[64px_1fr_76px_auto] items-start gap-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2">
                <input
                  type="text"
                  className={`${inputClass} text-center font-bold`}
                  placeholder={`${idx + 1}.`}
                  aria-label="வினா எண்"
                  value={q.qNo}
                  onChange={e => updatePassageQA({ questions: questions.map(row => row.id === q.id ? { ...row, qNo: e.target.value } : row) })}
                />
                <AutoFitTextarea
                  className={inputClass}
                  placeholder={`வினா ${idx + 1}`}
                  aria-label="வினா உரை"
                  value={stripLeadingNbspText(q.text)}
                  onChange={e => updatePassageQA({ questions: questions.map(row => row.id === q.id ? { ...row, text: cleanOnPasteOrArtifact(e.target.value) } : row) })}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  className={`${inputClass} text-center font-bold`}
                  placeholder="மதிப்பெண்"
                  aria-label="மதிப்பெண்"
                  value={q.marks}
                  onChange={e => {
                    const numericOnly = e.target.value.replace(/[^0-9.½]/g, '');
                    updatePassageQA({ questions: questions.map(row => row.id === q.id ? { ...row, marks: numericOnly } : row) })}
                  }
                />
                {questions.length > 1 && (
                  <button
                    type="button"
                    className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    aria-label="வினா நீக்கு"
                    onClick={() => updatePassageQA({ questions: questions.filter(row => row.id !== q.id) })}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className={button}
              onClick={() => updatePassageQA({
                questions: [...questions, { id: makeId(), qNo: `${questions.length + 1}.`, text: '', marks: '1' }]
              })}
            >
              <Plus size={14} /> வினா சேர்
            </button>
          </div>
        </div>
      );
    })()}
  </div>;
}
