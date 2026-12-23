import React, { useState, useEffect, useLayoutEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { createPortal } from 'react-dom';
import { runTamilGrammarCheck, GrammarExplanation, WordPosInfo } from '../utils/tamilChecker';
import {
  checkTamilSpelling,
  addTamilWord,
  deleteDictionaryWord,
  getGrammarRules,
  getScoredSpellingSuggestions,
  predictTamilNextWords,
  ScoredSpellingSuggestion,
  WordPredictionItem,
  getSystemWordsSnapshot,
  addSystemWord,
  addCustomSandhiRule,
  skipGrammarWordAndCreateRule,
} from '../services/db';
import { Sparkles, Check, Plus, X, Trash2 } from 'lucide-react';
import DOMPurify from 'dompurify';
import Swal from 'sweetalert2';
import { stripLeadingNbspHtml, stripLeadingNbspText } from '../utils/htmlSanitizer';

// Helper to extract plain text from contentEditable DOM preserving trailing spaces and converting newlines properly
const getRawTextFromElement = (element: HTMLElement): string => {
  let text = "";
  const traverse = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.nodeValue || "";
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tagName = el.tagName.toLowerCase();
      if (tagName === 'br') {
        text += '\n';
      } else if (tagName === 'p' || tagName === 'div' || tagName === 'tr' || tagName === 'li') {
        if (text && !text.endsWith('\n')) {
          text += '\n';
        }
        for (let i = 0; i < node.childNodes.length; i++) {
          traverse(node.childNodes[i]);
        }
        if (!text.endsWith('\n')) {
          text += '\n';
        }
      } else if (el.getAttribute('contenteditable') === 'false') {
        return; // Skip non-editable elements like image wrappers
      } else {
        for (let i = 0; i < node.childNodes.length; i++) {
          traverse(node.childNodes[i]);
        }
      }
    }
  };
  for (let i = 0; i < element.childNodes.length; i++) {
    traverse(element.childNodes[i]);
  }

  // Find if the last active leaf node in the DOM is a <br>
  const getLastActiveNode = (n: Node): Node | null => {
    if (n.nodeType === Node.TEXT_NODE) {
      return n.nodeValue ? n : null;
    }
    if (n.nodeType === Node.ELEMENT_NODE) {
      const el = n as HTMLElement;
      if (el.tagName.toLowerCase() === 'br') {
        return el;
      }
      for (let i = el.childNodes.length - 1; i >= 0; i--) {
        const active = getLastActiveNode(el.childNodes[i]);
        if (active) return active;
      }
    }
    return null;
  };

  const lastActive = getLastActiveNode(element);
  if (lastActive && lastActive.nodeType === Node.ELEMENT_NODE && (lastActive as HTMLElement).tagName.toLowerCase() === 'br') {
    if (text.endsWith('\n')) {
      text = text.slice(0, -1);
    }
  }

  // Normalize non-breaking spaces to standard spaces for consistency in state
  return text.replace(/\u00a0/g, ' ').replace(/&nbsp;/g, ' ');
};

// Helper to normalize HTML for comparison, avoiding carets jumping due to space character formats
const normalizeHtmlForComparison = (html: string): string => {
  return html
    .replace(/&nbsp;/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/div>/g, '')
    .replace(/<div>/g, '\n')
    .replace(/<\/p>/g, '')
    .replace(/<p>/g, '\n');
};

interface GrammarHighlightEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  isAnswerField?: boolean;
  returnPlainText?: boolean;
  isDarkMode?: boolean;
  mobileMode?: boolean;
  autoGrow?: boolean;
  disabled?: boolean;
}

interface TooltipState {
  word: string;
  type: 'grammar-add' | 'grammar-del' | 'grammar-error' | 'spelling-error' | 'alert-word';
  suggestion?: string;
  reasons: string[];
  detailedReasons?: GrammarExplanation[];
  posInfo?: WordPosInfo;
  sandhiDecision?: 'migum' | 'migathu' | 'none';
  ruleId?: string;
  mergeWithNext?: boolean;
  x: number;
  y: number;
  anchorTop?: number;
  anchorBottom?: number;
  visible: boolean;
  wordIndex: number;
  positionAbove: boolean;
  spellingSuggestions?: ScoredSpellingSuggestion[];
  loadingSuggestions?: boolean;
}

export const GrammarHighlightEditor = forwardRef<HTMLDivElement, GrammarHighlightEditorProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'>>(({
  value,
  onChange,
  placeholder = "உள்ளிடவும் (Type here)...",
  className = "",
  style = {},
  isAnswerField = false,
  returnPlainText = false,
  isDarkMode = false,
  mobileMode = false,
  autoGrow = false,
  disabled = false,
  ...restProps
}, ref) => {
  const editorRef = useRef<HTMLDivElement>(null);
  
  useImperativeHandle(ref, () => editorRef.current as HTMLDivElement);

  const [misspelled, setMisspelled] = useState<string[]>([]);
  const [tooltip, setTooltip] = useState<TooltipState>({
    word: '',
    type: 'grammar-add',
    reasons: [],
    x: 0,
    y: 0,
    visible: false,
    wordIndex: -1,
    positionAbove: false,
    spellingSuggestions: [],
    loadingSuggestions: false
  });
  const [showExplanation, setShowExplanation] = useState(false);
  const [wordPrediction, setWordPrediction] = useState<{
    visible: boolean;
    items: WordPredictionItem[];
    x: number;
    y: number;
    prevWord: string;
    prefix: string;
    clickedWord?: string;
    clickedIndex?: number;
    isSpellingError?: boolean;
    loading?: boolean;
  }>({
    visible: false,
    items: [],
    x: 0,
    y: 0,
    prevWord: '',
    prefix: '',
  });
  const predictionTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const predictionRequestIdRef = useRef(0);
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    word: string;
    nextWord?: string;
    errorType?: 'grammar' | 'database' | 'selection';
    canDeleteFromDb?: boolean;
    canAddGrammarRule?: boolean;
    x: number;
    y: number;
    inDatabase: boolean;
    deleting: boolean;
  }>({
    visible: false,
    word: '',
    nextWord: '',
    errorType: 'database',
    canDeleteFromDb: false,
    canAddGrammarRule: false,
    x: 0,
    y: 0,
    inDatabase: false,
    deleting: false,
  });
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const handleResize = () => {
      setIsNarrowViewport(window.innerWidth < 640);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isMobileView = mobileMode || isNarrowViewport;

  const isAdminUser = (() => {
    try {
      const raw = localStorage.getItem('currentUser');
      const token = localStorage.getItem('blueprint_token');
      if (!raw || !token) return false;
      const parsed = JSON.parse(raw);
      const role = String(parsed?.role || '').toUpperCase();
      return role === 'ADMIN' || role === 'WEBMASTER';
    } catch {
      return false;
    }
  })();

  useEffect(() => {
    if (!contextMenu.visible) return;
    const handleClose = (e: MouseEvent) => {
      const ctxEl = document.getElementById('tamil-editor-context-menu');
      if (ctxEl && ctxEl.contains(e.target as Node)) return;
      setContextMenu(prev => ({ ...prev, visible: false }));
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(prev => ({ ...prev, visible: false }));
      }
    };
    document.addEventListener('mousedown', handleClose);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClose);
      document.removeEventListener('keydown', handleKey);
    };
  }, [contextMenu.visible]);

  useLayoutEffect(() => {
    if (!contextMenu.visible || isMobileView) return;
    const el = contextMenuRef.current;
    if (!el) return;

    const margin = 8;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const maxLeft = Math.max(margin, vw - rect.width - margin);
    const maxTop = Math.max(margin, vh - rect.height - margin);
    const nextX = Math.max(margin, Math.min(contextMenu.x, maxLeft));
    const nextY = Math.max(margin, Math.min(contextMenu.y, maxTop));

    if (Math.abs(nextX - contextMenu.x) > 1 || Math.abs(nextY - contextMenu.y) > 1) {
      setContextMenu(prev => ({ ...prev, x: nextX, y: nextY }));
    }
  }, [contextMenu.visible, contextMenu.word, contextMenu.errorType, contextMenu.x, contextMenu.y, isMobileView]);

  const [mounted, setMounted] = useState(false);
  const [grammarRulesConfig, setGrammarRulesConfig] = useState<any>(null);
  const [activeHighlightSpan, setActiveHighlightSpan] = useState<HTMLSpanElement | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  // System words: correct_grammar = bypass highlight | alert = orange highlight
  const [correctGrammarWords, setCorrectGrammarWords] = useState<Set<string>>(new Set());
  const [alertWords, setAlertWords] = useState<Set<string>>(new Set());
  const [skippedGrammarWords, setSkippedGrammarWords] = useState<Set<string>>(new Set());
  const skippedGrammarWordsRef = useRef<Set<string>>(new Set());
  const recentlyAddedWordsRef = useRef<Set<string>>(new Set());
  const pendingSpellCheckRef = useRef<string | null>(null);
  const [customSandhiRules, setCustomSandhiRules] = useState<any[]>([]);

  useEffect(() => {
    setMounted(true);
    
    const loadGrammarConfig = (forceRefresh = false) => {
      getGrammarRules(forceRefresh)
        .then(config => {
          setGrammarRulesConfig(config);
        })
        .catch(err => {
          console.error("Failed to load grammar rules configuration:", err);
        });
    };

    loadGrammarConfig(false);

    const handleGrammarRulesUpdated = () => loadGrammarConfig(true);

    const loadSnapshot = () => {
      getSystemWordsSnapshot()
        .then(snapshot => {
          setCorrectGrammarWords(new Set(snapshot.correctGrammarWords || []));
          setAlertWords(new Set(snapshot.alertWords || []));
          setCustomSandhiRules(snapshot.customSandhiRules || []);
        })
        .catch(err => {
          console.error("Failed to load system words snapshot:", err);
        });
    };

    loadSnapshot();

    window.addEventListener('custom-words-updated', loadSnapshot);
    window.addEventListener('grammar-rules-updated', handleGrammarRulesUpdated);

    return () => {
      window.removeEventListener('custom-words-updated', loadSnapshot);
      window.removeEventListener('grammar-rules-updated', handleGrammarRulesUpdated);
      if (highlightTimeout.current) clearTimeout(highlightTimeout.current);
      if (spellingTimeout.current) clearTimeout(spellingTimeout.current);
    };
  }, []);

  const isCheckingSpelling = useRef(false);
  const spellingTimeout = useRef<NodeJS.Timeout | null>(null);
  const isComposingRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const lastEmittedValueRef = useRef<string | null>(null);
  const spanDetailsMapRef = useRef<WeakMap<HTMLSpanElement, {
    detailedReasons?: GrammarExplanation[];
    posInfo?: WordPosInfo;
    sandhiDecision?: 'migum' | 'migathu' | 'none';
    ruleId?: string;
    mergeWithNext?: boolean;
  }>>(new WeakMap());

  // Caret save/restore utilities
  const getCaretCharacterOffsetWithin = (element: HTMLElement): number => {
    // If triggered from a clicked spelling-error span, replace that exact span cleanly
    if (wordPrediction.isSpellingError && wordPrediction.clickedWord) {
      const normalizeTok = (s: string) =>
        (s || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      const targetNorm = normalizeTok(wordPrediction.clickedWord);
      const spans = Array.from(editorRef.current.querySelectorAll('.tamil-spelling-highlight'));
      let targetSpan: Element | null = null;
      if (wordPrediction.clickedIndex !== undefined) {
        targetSpan = spans.find(sp => Number(sp.getAttribute('data-index')) === wordPrediction.clickedIndex) || null;
      }
      if (!targetSpan) {
        targetSpan = spans.find(sp => normalizeTok(sp.getAttribute('data-word') || sp.textContent || '') === targetNorm) || null;
      }
      if (targetSpan) {
        targetSpan.replaceWith(document.createTextNode(predictedWord));
        editorRef.current.normalize();
      } else {
        const rawHTML = editorRef.current.innerHTML;
        const esc = wordPrediction.clickedWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(esc, 'g'), predictedWord);
      }
      handleInput();
      setWordPrediction(prev => ({ ...prev, visible: false }));
      addTamilWord(predictedWord).catch(() => {});
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return 0;
    const range = sel.getRangeAt(0);
    const targetNode = range.startContainer;
    const targetOffset = range.startOffset;

    if (!element.contains(targetNode)) return 0;

    let text = "";
    let caretIndex = -1;

    const traverse = (node: Node) => {
      if (node === targetNode && node.nodeType === Node.TEXT_NODE) {
        caretIndex = text.length + targetOffset;
        return;
      }

      if (node.nodeType === Node.TEXT_NODE) {
        text += node.nodeValue || "";
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tagName = el.tagName.toLowerCase();

        if (tagName === 'br') {
          if (node === targetNode && targetOffset === 0) {
            caretIndex = text.length;
          }
          text += '\n';
        } else if (tagName === 'p' || tagName === 'div' || tagName === 'tr' || tagName === 'li') {
          if (text && !text.endsWith('\n')) {
            text += '\n';
          }
          
          for (let i = 0; i < node.childNodes.length; i++) {
            if (node === targetNode && i === targetOffset) {
              caretIndex = text.length;
            }
            traverse(node.childNodes[i]);
          }
          
          if (node === targetNode && targetOffset === node.childNodes.length) {
            caretIndex = text.length;
          }

          if (!text.endsWith('\n')) {
            text += '\n';
          }
        } else if (el.getAttribute('contenteditable') === 'false') {
          return; // Skip
        } else {
          for (let i = 0; i < node.childNodes.length; i++) {
            if (node === targetNode && i === targetOffset) {
              caretIndex = text.length;
            }
            traverse(node.childNodes[i]);
          }
          if (node === targetNode && targetOffset === node.childNodes.length) {
            caretIndex = text.length;
          }
        }
      }
    };

    for (let i = 0; i < element.childNodes.length; i++) {
      if (element === targetNode && i === targetOffset) {
        caretIndex = text.length;
      }
      traverse(element.childNodes[i]);
    }
    if (element === targetNode && targetOffset === element.childNodes.length) {
      caretIndex = text.length;
    }

    return caretIndex !== -1 ? caretIndex : text.length;
  };

  const setCaretPosition = (element: HTMLElement, offset: number) => {
    const range = document.createRange();
    // If triggered from a clicked spelling-error span, replace that exact span cleanly
    if (wordPrediction.isSpellingError && wordPrediction.clickedWord) {
      const normalizeTok = (s: string) =>
        (s || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      const targetNorm = normalizeTok(wordPrediction.clickedWord);
      const spans = Array.from(editorRef.current.querySelectorAll('.tamil-spelling-highlight'));
      let targetSpan: Element | null = null;
      if (wordPrediction.clickedIndex !== undefined) {
        targetSpan = spans.find(sp => Number(sp.getAttribute('data-index')) === wordPrediction.clickedIndex) || null;
      }
      if (!targetSpan) {
        targetSpan = spans.find(sp => normalizeTok(sp.getAttribute('data-word') || sp.textContent || '') === targetNorm) || null;
      }
      if (targetSpan) {
        targetSpan.replaceWith(document.createTextNode(predictedWord));
        editorRef.current.normalize();
      } else {
        const rawHTML = editorRef.current.innerHTML;
        const esc = wordPrediction.clickedWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(esc, 'g'), predictedWord);
      }
      handleInput();
      setWordPrediction(prev => ({ ...prev, visible: false }));
      addTamilWord(predictedWord).catch(() => {});
      return;
    }

    const sel = window.getSelection();
    if (!sel) return;

    let text = "";
    let targetNode: Node | null = null;
    let nodeOffset = 0;
    let found = false;

    const setFound = (node: Node, o: number) => {
      targetNode = node;
      nodeOffset = o;
      found = true;
    };

    const traverse = (node: Node) => {
      if (found) return;

      if (node.nodeType === Node.TEXT_NODE) {
        const len = node.nodeValue?.length || 0;
        if (offset >= text.length && offset <= text.length + len) {
          setFound(node, offset - text.length);
          return;
        }
        text += node.nodeValue || "";
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tagName = el.tagName.toLowerCase();

        if (tagName === 'br') {
          if (offset === text.length) {
            const parent = node.parentNode;
            if (parent) {
              const idx = Array.prototype.indexOf.call(parent.childNodes, node);
              setFound(parent, idx);
              return;
            }
          }
          text += '\n';
          if (offset === text.length && !found) {
            const parent = node.parentNode;
            if (parent) {
              const idx = Array.prototype.indexOf.call(parent.childNodes, node);
              setFound(parent, idx + 1);
              return;
            }
          }
        } else if (tagName === 'p' || tagName === 'div' || tagName === 'tr' || tagName === 'li') {
          if (text && !text.endsWith('\n')) {
            if (offset === text.length) {
              setFound(node, 0);
              return;
            }
            text += '\n';
          }

          for (let i = 0; i < node.childNodes.length; i++) {
            traverse(node.childNodes[i]);
            if (found) return;
          }

          if (!text.endsWith('\n')) {
            if (offset === text.length) {
              const parent = node.parentNode;
              if (parent) {
                const idx = Array.prototype.indexOf.call(parent.childNodes, node);
                setFound(parent, idx + 1);
                return;
              }
            }
            text += '\n';
          }
        } else if (el.getAttribute('contenteditable') === 'false') {
          return; // Skip
        } else {
          for (let i = 0; i < node.childNodes.length; i++) {
            traverse(node.childNodes[i]);
            if (found) return;
          }
        }
      }
    };

    for (let i = 0; i < element.childNodes.length; i++) {
      traverse(element.childNodes[i]);
      if (found) break;
    }

    if (targetNode) {
      try {
        range.setStart(targetNode, nodeOffset);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (err) {
        console.warn('Failed to restore caret position', err);
      }
    } else {
      // Fallback: place caret at the end
      try {
        range.selectNodeContents(element);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) {}
    }
  };

  const highlightTimeout = useRef<NodeJS.Timeout | null>(null);

  const stripHighlights = (element: HTMLElement) => {
    const highlights = element.querySelectorAll('.tamil-grammar-highlight, .tamil-spelling-highlight, .tamil-usage-highlight, .tamil-alert-highlight');
    if (highlights.length === 0) return;
    highlights.forEach(span => {
      const textNode = document.createTextNode(span.textContent || '');
      span.replaceWith(textNode);
    });
    element.normalize();
  };

  const triggerHighlight = (text: string, currentMisspelled: string[], immediate = false) => {
    if (highlightTimeout.current) clearTimeout(highlightTimeout.current);

    // Memory management: for larger text, force debounced execution to prevent UI locks
    const isLargeText = text.length > 3000;
    const isExtremelyLargeText = text.length > 15000;
    
    // Determine debounce delay based on text size
    let debounceDelay = 250;
    if (isExtremelyLargeText) {
      debounceDelay = 1000; // Increase to 1s pause guard for large texts
    } else if (isLargeText) {
      debounceDelay = 500;  // 500ms for medium-large texts
    }

    const run = () => {
      if (!editorRef.current || isComposingRef.current) return;

      const isFocused = document.activeElement === editorRef.current;
      const caretOffset = isFocused ? getCaretCharacterOffsetWithin(editorRef.current) : 0;

      // 1. Strip existing spelling and grammar highlights from the DOM
      stripHighlights(editorRef.current);

      // 2. Recursively walk DOM and map remaining text nodes to their absolute plain text offsets
      let plainText = "";
      interface TextNodeMapping {
        node: Text;
        start: number;
        end: number;
      }
      const mappings: TextNodeMapping[] = [];

      const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          const textNode = node as Text;
          const start = plainText.length;
          plainText += textNode.nodeValue || "";
          const end = plainText.length;
          mappings.push({ node: textNode, start, end });
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          const tagName = el.tagName.toLowerCase();
          
          if (tagName === 'br') {
            plainText += '\n';
          } else if (tagName === 'p' || tagName === 'div' || tagName === 'tr' || tagName === 'li') {
            if (plainText && !plainText.endsWith('\n')) {
              plainText += '\n';
            }
            for (let i = 0; i < node.childNodes.length; i++) {
              walk(node.childNodes[i]);
            }
            if (!plainText.endsWith('\n')) {
              plainText += '\n';
            }
          } else if (el.getAttribute('contenteditable') === 'false') {
            return;
          } else {
            for (let i = 0; i < node.childNodes.length; i++) {
              walk(node.childNodes[i]);
            }
          }
        }
      };

      for (let i = 0; i < editorRef.current.childNodes.length; i++) {
        walk(editorRef.current.childNodes[i]);
      }

      // Memory Management: If text is extremely large, only run live inline highlight on a safe chunk size
      let checkedText = plainText;
      if (plainText.length > 15000) {
        checkedText = plainText.substring(0, 15000);
      }

      // 3. Run spelling and grammar checks on the extracted plainText
      const grammarResults = runTamilGrammarCheck(checkedText, { ...grammarRulesConfig, customSandhiRules });

      // Precompute normalized misspelled set for O(1) lookup per token
      const misspelledSet = new Set<string>();
      for (let i = 0; i < currentMisspelled.length; i++) {
        if (currentMisspelled[i]) {
          misspelledSet.add(currentMisspelled[i].normalize('NFC'));
        }
      }

      // 4. Tokenize plainText to map checks to exact character coordinates
      const tokens = checkedText.split(/([ \t\u00a0]+|\n|\r)/);
      let offset = 0;
      let wordIdx = 0;
      const MAX_HIGHLIGHT_RANGES = 350;

      interface HighlightedRange {
        start: number;
        end: number;
        word: string;
        type: string;
        suggestion?: string;
        reasons: string[];
        detailedReasons?: GrammarExplanation[];
        posInfo?: WordPosInfo;
        sandhiDecision?: 'migum' | 'migathu' | 'none';
        ruleId?: string;
        mergeWithNext?: boolean;
        index: number;
      }
      const ranges: HighlightedRange[] = [];

      for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
        const token = tokens[tIdx];
        const tokenLen = token.length;
        if (token === '\n' || token === '\r' || /^[ \t\u00a0]+$/.test(token)) {
          // Skip whitespace/newlines
        } else if (tokenLen > 0) {
          const res = grammarResults[wordIdx];
          wordIdx++;

          if (res && ranges.length < MAX_HIGHLIGHT_RANGES) {
            const normCleaned = (res.cleaned || '').normalize('NFC');
            const isRecentlyAdded = recentlyAddedWordsRef.current.has(normCleaned);
            const subTokens = normCleaned.match(/[\u0B80-\u0BFF]+/g) || [];
            const isWordMisspelled = !isRecentlyAdded && (
              misspelledSet.has(normCleaned) ||
              subTokens.some(st => !recentlyAddedWordsRef.current.has(st) && misspelledSet.has(st))
            );

            // correct_grammar bypass: இந்த வார்த்தைகளை இலக்கணப் பிழையாக காட்டக்கூடாது
            const isCorrectGrammarWord = correctGrammarWords.has(res.original) || correctGrammarWords.has(res.cleaned);
            const isSkippedGrammar = skippedGrammarWordsRef.current.has(res.original) || skippedGrammarWordsRef.current.has(res.cleaned);
            // alert word: ஆரஞ்சு நிறத்தில் காட்டவேண்டும்
            const isAlertWord = !isSkippedGrammar && (alertWords.has(res.original) || alertWords.has(res.cleaned));

            if (isAlertWord) {
              // Alert words always shown in orange regardless of grammar status
              ranges.push({
                start: offset,
                end: offset + tokenLen,
                word: res.original,
                type: 'alert-word',
                reasons: ['இந்த வார்த்தையை சரிபார்க்கவும்'],
                index: res.index
              });
            } else if (!isCorrectGrammarWord && isWordMisspelled) {
              // Words not in database are always shown in red immediately
              ranges.push({
                start: offset,
                end: offset + tokenLen,
                word: res.original,
                type: 'spelling-error',
                reasons: [],
                index: res.index
              });
            } else if (!isCorrectGrammarWord && !isSkippedGrammar && res.status !== 'correct') {
              ranges.push({
                start: offset,
                end: offset + tokenLen,
                word: res.original,
                type: res.status,
                suggestion: res.suggestion,
                reasons: res.reasons,
                detailedReasons: res.detailedReasons,
                posInfo: res.posInfo,
                sandhiDecision: res.sandhiDecision,
                ruleId: res.ruleId,
                mergeWithNext: res.mergeWithNext,
                index: res.index
              });
            }
          }
        }
        offset += tokenLen;
      }

      // 5. Wrap parts of the mapped text nodes with custom spans (O(N + M) two-pointer sweep)
      let rangePtr = 0;
      const totalRanges = ranges.length;
      for (let mIdx = 0; mIdx < mappings.length && rangePtr < totalRanges; mIdx++) {
        const mapping = mappings[mIdx];
        const nodeStart = mapping.start;
        const nodeEnd = mapping.end;

        while (rangePtr < totalRanges && ranges[rangePtr].end <= nodeStart) {
          rangePtr++;
        }

        const nodeRanges: HighlightedRange[] = [];
        while (rangePtr < totalRanges && ranges[rangePtr].start >= nodeStart && ranges[rangePtr].end <= nodeEnd) {
          nodeRanges.push(ranges[rangePtr]);
          rangePtr++;
        }
        if (nodeRanges.length === 0) continue;

        // Process right-to-left within the node to prevent shift corruption during splitting
        const T = mapping.node;

        for (let rIdx = nodeRanges.length - 1; rIdx >= 0; rIdx--) {
          const r = nodeRanges[rIdx];
          const relStart = r.start - nodeStart;
          const relEnd = r.end - nodeStart;

          try {
            const middleNode = T.splitText(relStart);
            middleNode.splitText(relEnd - relStart);

            const span = document.createElement('span');
            let classes = '';
            if (r.type === 'grammar-error') {
              classes = 'tamil-usage-highlight text-blue-600 font-bold border-b-2 border-blue-500 cursor-pointer bg-blue-50/50 px-0.5 rounded';
            } else if (r.type === 'spelling-error') {
              classes = 'tamil-spelling-highlight text-rose-600 font-bold border-b-2 border-rose-500 cursor-pointer bg-rose-50/50 px-0.5 rounded';
            } else if (r.type === 'alert-word') {
              classes = 'tamil-alert-highlight text-orange-500 font-bold border-b-2 border-orange-400 cursor-pointer bg-orange-50/50 px-0.5 rounded';
            } else {
              classes = 'tamil-grammar-highlight text-emerald-600 font-bold border-b-2 border-emerald-500 cursor-pointer bg-emerald-50/50 px-0.5 rounded';
            }
            span.className = classes;
            span.setAttribute('data-word', r.word);
            span.setAttribute('data-index', String(r.index));
            span.setAttribute('data-type', r.type);
            if (r.suggestion) span.setAttribute('data-suggestion', r.suggestion);
            if (r.reasons && r.reasons.length > 0) {
              span.setAttribute('data-reasons', encodeURIComponent(r.reasons.join('|')));
            }
            if (r.detailedReasons || r.posInfo || r.sandhiDecision || r.ruleId || r.mergeWithNext) {
              spanDetailsMapRef.current.set(span, {
                detailedReasons: r.detailedReasons,
                posInfo: r.posInfo,
                sandhiDecision: r.sandhiDecision,
                ruleId: r.ruleId,
                mergeWithNext: r.mergeWithNext
              });
            }

            middleNode.replaceWith(span);
            span.appendChild(middleNode);
          } catch (err) {
            console.warn('Failed to split text node for highlighting:', err);
          }
        }
      }

      // 6. Restore caret positioning perfectly
      if (isFocused) {
        setCaretPosition(editorRef.current, caretOffset);
      }
    };

    if (immediate && !isLargeText) {
      run();
    } else {
      highlightTimeout.current = setTimeout(run, immediate ? 16 : debounceDelay);
    }
  };

  // Run SQLite-based spelling check asynchronously (debounced, or immediate when requested)
  const triggerSpellingCheck = (text: string, immediate = false) => {
    if (spellingTimeout.current) clearTimeout(spellingTimeout.current);
    
    // Strip HTML to get plain text, normalising space symbols
    const cleanText = text.replace(/<[^>]*>/g, ' ').replace(/[\u00a0]/g, ' ').replace(/&nbsp;/g, ' ').trim();
    if (!cleanText) {
      setMisspelled([]);
      setIsChecking(false);
      return;
    }

    setIsChecking(true);
    const delay = immediate ? 0 : (cleanText.length > 10000 ? 400 : 150);
    spellingTimeout.current = setTimeout(async () => {
      if (isCheckingSpelling.current) {
        pendingSpellCheckRef.current = cleanText;
        return;
      }
      isCheckingSpelling.current = true;
      try {
        let nextText: string | null = cleanText;
        while (nextText) {
          pendingSpellCheckRef.current = null;
          // Memory management: limit spelling check query size
          const queryText = nextText.length > 20000 ? nextText.substring(0, 20000) : nextText;
          const errors = await checkTamilSpelling(queryText);
          const filteredErrors = (Array.isArray(errors) ? errors : []).filter(
            w => !recentlyAddedWordsRef.current.has((w || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim())
          );
          setMisspelled(filteredErrors);
          nextText = pendingSpellCheckRef.current;
        }
      } catch (err) {
        console.error('Failed checking spelling against SQLite:', err);
      } finally {
        isCheckingSpelling.current = false;
        setIsChecking(false);
      }
    }, delay); // Dynamic spelling check debounce
  };

  // First sync
  useEffect(() => {
    if (editorRef.current) {
      const cleanInput = stripLeadingNbspHtml(DOMPurify.sanitize(stripLeadingNbspHtml(value || ''), {
        ADD_TAGS: ['span', 'br', 'b', 'i', 'u', 'table', 'tbody', 'tr', 'td', 'th', 'p', 'ul', 'ol', 'li', 'img'],
        ADD_ATTR: ['class', 'style', 'data-word', 'data-index', 'data-type', 'data-suggestion', 'data-reasons', 'data-details', 'src', 'alt', 'width', 'height', 'colspan', 'rowspan', 'data-align', 'data-wrap']
      }));
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = cleanInput;
      const rawText = getRawTextFromElement(tempDiv);
      
      editorRef.current.innerHTML = cleanInput;
      triggerSpellingCheck(rawText);
      triggerHighlight(rawText, misspelled, true);
    }
  }, []);

  // Update editor when value changes externally (and not focused)
  useEffect(() => {
    if (editorRef.current && document.activeElement !== editorRef.current && !isComposingRef.current) {
      if (value === lastEmittedValueRef.current) {
        return;
      }
      const cleanInput = stripLeadingNbspHtml(DOMPurify.sanitize(stripLeadingNbspHtml(value || ''), {
        ADD_TAGS: ['span', 'br', 'b', 'i', 'u', 'table', 'tbody', 'tr', 'td', 'th', 'p', 'ul', 'ol', 'li', 'img'],
        ADD_ATTR: ['class', 'style', 'data-word', 'data-index', 'data-type', 'data-suggestion', 'data-reasons', 'data-details', 'src', 'alt', 'width', 'height', 'colspan', 'rowspan', 'data-align', 'data-wrap']
      }));
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = cleanInput;
      const rawText = getRawTextFromElement(tempDiv);
      const currentRawText = getRawTextFromElement(editorRef.current);

      if (
        normalizeHtmlForComparison(editorRef.current.innerHTML) !== normalizeHtmlForComparison(cleanInput) ||
        currentRawText !== rawText
      ) {
        editorRef.current.innerHTML = cleanInput;
      }
      triggerSpellingCheck(rawText);
      triggerHighlight(rawText, misspelled, true);
    }
  }, [value]);

  // Re-run highlight immediately when misspelled words update
  useEffect(() => {
    if (!editorRef.current || isComposingRef.current) return;
    const rawText = getRawTextFromElement(editorRef.current);
    if (!rawText.trim()) return;
    triggerHighlight(rawText, misspelled, rawText.length < 3000);
  }, [misspelled]);

  // Re-run highlight when custom rules or system words update
  useEffect(() => {
    if (!editorRef.current || isComposingRef.current) return;
    const rawText = getRawTextFromElement(editorRef.current);
    if (!rawText.trim()) return;
    const isFocused = document.activeElement === editorRef.current;
    triggerHighlight(rawText, misspelled, !isFocused);
  }, [customSandhiRules, correctGrammarWords, alertWords, skippedGrammarWords, grammarRulesConfig]);

  // Real-time sync when dictionary words are added/removed in any editor or manager
  useEffect(() => {
    const normalizeTok = (s: string) =>
      (s || '')
        .normalize('NFC')
        .replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '')
        .trim();

    const handleDictUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ action?: string; word?: string; words?: string[] }>).detail;
      if (!editorRef.current) return;

      if (detail?.action === 'bulk-add' && Array.isArray(detail.words) && detail.words.length > 0) {
        const addedSet = new Set(detail.words.map(normalizeTok).filter(Boolean));
        addedSet.forEach(w => recentlyAddedWordsRef.current.add(w));
        setMisspelled(prev => {
          const next = prev.filter(w => !addedSet.has(normalizeTok(w)));
          if (editorRef.current) {
            const rawText = getRawTextFromElement(editorRef.current);
            triggerHighlight(rawText, next, true);
          }
          return next;
        });
        return;
      }

      if (!detail?.word) return;
      const targetWord = normalizeTok(detail.word);
      if (!targetWord) return;

      if (detail.action === 'add') {
        recentlyAddedWordsRef.current.add(targetWord);
        const spans = Array.from(
          editorRef.current.querySelectorAll('.tamil-spelling-highlight')
        );
        for (const sp of spans) {
          const spWord = normalizeTok(sp.getAttribute('data-word') || sp.textContent || '');
          if (spWord === targetWord) {
            sp.replaceWith(document.createTextNode(sp.textContent || ''));
          }
        }
        editorRef.current.normalize();
        setMisspelled(prev => {
          const next = prev.filter(w => normalizeTok(w) !== targetWord);
          if (editorRef.current) {
            const rawText = getRawTextFromElement(editorRef.current);
            triggerHighlight(rawText, next, true);
          }
          return next;
        });
      } else if (detail.action === 'delete') {
        recentlyAddedWordsRef.current.delete(targetWord);
        const rawText = getRawTextFromElement(editorRef.current);
        const matchingTokens = rawText
          .split(/\s+/)
          .map(normalizeTok)
          .filter(tok => tok && tok === targetWord);

        if (matchingTokens.length > 0) {
          setMisspelled(prev => {
            const nextSet = new Set(prev.map(normalizeTok));
            matchingTokens.forEach(t => nextSet.add(t));
            const next = Array.from(nextSet);
            if (editorRef.current) {
              triggerHighlight(rawText, next, true);
            }
            return next;
          });
        }
        triggerSpellingCheck(rawText, true);
      }
    };

    window.addEventListener('tamil-dictionary-updated', handleDictUpdate);
    return () => window.removeEventListener('tamil-dictionary-updated', handleDictUpdate);
  }, []);

  // Close tooltip when clicking outside
  useEffect(() => {
    if (!tooltip.visible) return;

    const handleOutsideClick = (e: MouseEvent) => {
      const tooltipElement = document.getElementById('tamil-editor-tooltip');
      if (tooltipElement && tooltipElement.contains(e.target as Node)) {
        return;
      }
      
      const target = e.target as HTMLElement;
      if (target.closest('.tamil-spelling-highlight, .tamil-grammar-highlight, .tamil-usage-highlight, .tamil-alert-highlight')) {
        return;
      }

      setTooltip(prev => ({ ...prev, visible: false }));
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [tooltip.visible]);

  useLayoutEffect(() => {
    if (!tooltip.visible || isMobileView) return;
    const el = tooltipRef.current;
    if (!el) return;

    const margin = 8;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let nextX = tooltip.x;
    const maxLeft = Math.max(margin, vw - rect.width - margin);
    if (nextX > maxLeft) nextX = maxLeft;
    if (nextX < margin) nextX = margin;

    let nextY = tooltip.y;
    let nextAbove = tooltip.positionAbove;

    if (nextAbove) {
      const topEdge = nextY - 6 - rect.height;
      if (topEdge < margin) {
        const anchorBottom = tooltip.anchorBottom ?? nextY;
        if (anchorBottom + 6 + rect.height <= vh - margin) {
          nextAbove = false;
          nextY = anchorBottom;
        } else {
          nextAbove = false;
          nextY = Math.max(margin, vh - rect.height - margin) - 6;
        }
      }
    } else {
      const bottomEdge = nextY + 6 + rect.height;
      if (bottomEdge > vh - margin) {
        const anchorTop = tooltip.anchorTop ?? nextY;
        if (anchorTop - 6 - rect.height >= margin) {
          nextAbove = true;
          nextY = anchorTop;
        } else {
          nextY = Math.max(margin, vh - rect.height - margin) - 6;
        }
      }
    }

    if (
      Math.abs(nextX - tooltip.x) > 1 ||
      Math.abs(nextY - tooltip.y) > 1 ||
      nextAbove !== tooltip.positionAbove
    ) {
      setTooltip(prev => ({
        ...prev,
        x: nextX,
        y: nextY,
        positionAbove: nextAbove,
      }));
    }
  }, [
    tooltip.visible,
    tooltip.word,
    tooltip.x,
    tooltip.y,
    tooltip.positionAbove,
    tooltip.anchorTop,
    tooltip.anchorBottom,
    tooltip.loadingSuggestions,
    tooltip.spellingSuggestions?.length,
    showExplanation,
    isMobileView,
  ]);

  const triggerWordPrediction = (rawText: string) => {
    if (predictionTimeoutRef.current) clearTimeout(predictionTimeoutRef.current);
    if (!editorRef.current || document.activeElement !== editorRef.current || disabled) {
      setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    // If triggered from a clicked spelling-error span, replace that exact span cleanly
    if (wordPrediction.isSpellingError && wordPrediction.clickedWord) {
      const normalizeTok = (s: string) =>
        (s || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      const targetNorm = normalizeTok(wordPrediction.clickedWord);
      const spans = Array.from(editorRef.current.querySelectorAll('.tamil-spelling-highlight'));
      let targetSpan: Element | null = null;
      if (wordPrediction.clickedIndex !== undefined) {
        targetSpan = spans.find(sp => Number(sp.getAttribute('data-index')) === wordPrediction.clickedIndex) || null;
      }
      if (!targetSpan) {
        targetSpan = spans.find(sp => normalizeTok(sp.getAttribute('data-word') || sp.textContent || '') === targetNorm) || null;
      }
      if (targetSpan) {
        targetSpan.replaceWith(document.createTextNode(predictedWord));
        editorRef.current.normalize();
      } else {
        const rawHTML = editorRef.current.innerHTML;
        const esc = wordPrediction.clickedWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(esc, 'g'), predictedWord);
      }
      handleInput();
      setWordPrediction(prev => ({ ...prev, visible: false }));
      addTamilWord(predictedWord).catch(() => {});
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
      setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const caretOffset = getCaretCharacterOffsetWithin(editorRef.current);
    const textBeforeCaret = rawText.slice(0, caretOffset);
    if (!textBeforeCaret || /\n$/.test(textBeforeCaret)) {
      setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const trailingSpaceMatch = textBeforeCaret.match(/[\u0B80-\u0BFF]+\s+$/);
    const currentTokenMatch = textBeforeCaret.match(/([\u0B80-\u0BFF]+)$/);

    let prevWord = '';
    let prefix = '';

    if (trailingSpaceMatch) {
      const tokens = textBeforeCaret.trim().split(/\s+/).map(t => t.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '')).filter(Boolean);
      prevWord = tokens[tokens.length - 1] || '';
      prefix = '';
    } else if (currentTokenMatch && currentTokenMatch[1].length >= 2) {
      prefix = currentTokenMatch[1];
      const beforePrefix = textBeforeCaret.slice(0, textBeforeCaret.length - prefix.length).trim();
      const prevTokens = beforePrefix.split(/\s+/).map(t => t.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '')).filter(Boolean);
      prevWord = prevTokens[prevTokens.length - 1] || '';
    } else {
      setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    if (!prevWord && prefix.length < 2) {
      setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const range = sel.getRangeAt(0).cloneRange();
    const rect = range.getBoundingClientRect();
    const editorRect = editorRef.current.getBoundingClientRect();
    const x = Math.max(8, Math.min(rect.left || editorRect.left, window.innerWidth - 270));
    const y = (rect.bottom || editorRect.top + 32) + 6;

    const reqId = ++predictionRequestIdRef.current;
    predictionTimeoutRef.current = setTimeout(async () => {
      try {
        const [predItems, spellItems] = await Promise.all([
          predictTamilNextWords({ prevWord, prefix, limit: 8 }).catch(() => []),
          prefix.length >= 2
            ? getScoredSpellingSuggestions(prefix, { prevWord, limit: 10 }).catch(() => [])
            : Promise.resolve([]),
        ]);
        if (predictionRequestIdRef.current !== reqId) return;

        const mergedMap = new Map<string, WordPredictionItem>();
        for (const it of [...predItems, ...spellItems]) {
          const w = String(it?.word || '').trim();
          if (!w) continue;
          const pct = Number(it?.percentage ?? 0);
          const prev = mergedMap.get(w);
          if (!prev || pct > prev.percentage) {
            mergedMap.set(w, { word: w, percentage: pct, similarityScore: pct, contextScore: 0 });
          }
        }
        const sorted = Array.from(mergedMap.values()).sort((a, b) => b.percentage - a.percentage);
        const topPct = sorted[0]?.percentage ?? 0;
        const minAllowed = topPct >= 85 ? Math.max(70, topPct - 22) : 55;
        const filtered = sorted.filter(s => s.percentage >= minAllowed);
        const items = (filtered.length > 0 ? filtered : sorted.slice(0, 5)).slice(0, 8);

        if (!editorRef.current || document.activeElement !== editorRef.current || items.length === 0) {
          setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
          return;
        }
        setWordPrediction({
          visible: true,
          items,
          x,
          y: Math.min(y, window.innerHeight - 230),
          prevWord,
          prefix,
          isSpellingError: false,
          loading: false,
        });
      } catch {
        // Ignore prediction fetch errors silently
      }
    }, 180);
  };

  const applyWordPrediction = (predictedWord: string) => {
    if (!editorRef.current || !predictedWord) return;
    editorRef.current.focus();
    // If triggered from a clicked spelling-error span, replace that exact span cleanly
    if (wordPrediction.isSpellingError && wordPrediction.clickedWord) {
      const normalizeTok = (s: string) =>
        (s || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      const targetNorm = normalizeTok(wordPrediction.clickedWord);
      const spans = Array.from(editorRef.current.querySelectorAll('.tamil-spelling-highlight'));
      let targetSpan: Element | null = null;
      if (wordPrediction.clickedIndex !== undefined) {
        targetSpan = spans.find(sp => Number(sp.getAttribute('data-index')) === wordPrediction.clickedIndex) || null;
      }
      if (!targetSpan) {
        targetSpan = spans.find(sp => normalizeTok(sp.getAttribute('data-word') || sp.textContent || '') === targetNorm) || null;
      }
      if (targetSpan) {
        targetSpan.replaceWith(document.createTextNode(predictedWord));
        editorRef.current.normalize();
      } else {
        const rawHTML = editorRef.current.innerHTML;
        const esc = wordPrediction.clickedWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(esc, 'g'), predictedWord);
      }
      handleInput();
      setWordPrediction(prev => ({ ...prev, visible: false }));
      addTamilWord(predictedWord).catch(() => {});
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    let anchor: Node | null = range.startContainer;
    const isTamilChar = (ch: string) => /[\u0B80-\u0BFF]/.test(ch);

    // If caret is inside a highlight span, replace the entire span so no fragment remains
    const parentEl = anchor.nodeType === Node.TEXT_NODE ? anchor.parentElement : (anchor as HTMLElement);
    const highlightSpan = parentEl?.closest?.(
      '.tamil-grammar-highlight, .tamil-usage-highlight, .tamil-spelling-highlight, .tamil-alert-highlight'
    );
    if (highlightSpan && editorRef.current.contains(highlightSpan)) {
      const replacementText = `${predictedWord} `;
      const textNode = document.createTextNode(replacementText);
      highlightSpan.replaceWith(textNode);
      editorRef.current.normalize();
      const newRange = document.createRange();
      newRange.setStart(textNode, replacementText.length);
      newRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(newRange);
      setWordPrediction(prev => ({ ...prev, visible: false }));
      handleInput(false);
      return;
    }

    if (anchor.nodeType === Node.TEXT_NODE) {
      const node = anchor as Text;
      const text = node.nodeValue || '';
      const offset = range.startOffset;

      // Expand both backward and forward to capture the FULL word (no leftover suffix after caret)
      let start = offset;
      while (start > 0 && isTamilChar(text[start - 1])) {
        start--;
      }
      let end = offset;
      while (end < text.length && isTamilChar(text[end])) {
        end++;
      }

      if (end > start) {
        const hasTrailingSpace = end < text.length && (text[end] === ' ' || text[end] === '\u00a0');
        const replacement = hasTrailingSpace ? predictedWord : `${predictedWord} `;
        const delRange = document.createRange();
        delRange.setStart(node, start);
        delRange.setEnd(node, end);
        sel.removeAllRanges();
        sel.addRange(delRange);
        document.execCommand('insertText', false, replacement);
      } else {
        document.execCommand('insertText', false, `${predictedWord} `);
      }
    } else {
      document.execCommand('insertText', false, `${predictedWord} `);
    }

    setWordPrediction(prev => ({ ...prev, visible: false }));
    handleInput(false);
  };

  const handleInput = (isComposingEvent = false) => {
    if (!editorRef.current) return;
    if (isComposingRef.current || isComposingEvent) return;

    // Prevent typing inside an existing highlight span from turning all subsequent text red
    // If triggered from a clicked spelling-error span, replace that exact span cleanly
    if (wordPrediction.isSpellingError && wordPrediction.clickedWord) {
      const normalizeTok = (s: string) =>
        (s || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      const targetNorm = normalizeTok(wordPrediction.clickedWord);
      const spans = Array.from(editorRef.current.querySelectorAll('.tamil-spelling-highlight'));
      let targetSpan: Element | null = null;
      if (wordPrediction.clickedIndex !== undefined) {
        targetSpan = spans.find(sp => Number(sp.getAttribute('data-index')) === wordPrediction.clickedIndex) || null;
      }
      if (!targetSpan) {
        targetSpan = spans.find(sp => normalizeTok(sp.getAttribute('data-word') || sp.textContent || '') === targetNorm) || null;
      }
      if (targetSpan) {
        targetSpan.replaceWith(document.createTextNode(predictedWord));
        editorRef.current.normalize();
      } else {
        const rawHTML = editorRef.current.innerHTML;
        const esc = wordPrediction.clickedWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(esc, 'g'), predictedWord);
      }
      handleInput();
      setWordPrediction(prev => ({ ...prev, visible: false }));
      addTamilWord(predictedWord).catch(() => {});
      return;
    }

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      let anchor: Node | null = sel.anchorNode;
      if (anchor && anchor.nodeType === Node.TEXT_NODE) anchor = anchor.parentNode;
      const highlightSpan = (anchor as HTMLElement | null)?.closest?.(
        '.tamil-grammar-highlight, .tamil-usage-highlight, .tamil-spelling-highlight, .tamil-alert-highlight'
      );
      if (highlightSpan && editorRef.current.contains(highlightSpan)) {
        const dataWord = highlightSpan.getAttribute('data-word') || '';
        if (highlightSpan.textContent !== dataWord) {
          const caretOffset = getCaretCharacterOffsetWithin(editorRef.current);
          const textNode = document.createTextNode(highlightSpan.textContent || '');
          highlightSpan.replaceWith(textNode);
          editorRef.current.normalize();
          setCaretPosition(editorRef.current, caretOffset);
        }
      }
    }

    const rawText = getRawTextFromElement(editorRef.current);

    // Strip highlight spans before persisting HTML to parent state so stale red spans are never saved
    const hasHighlights = Boolean(
      editorRef.current.querySelector('.tamil-grammar-highlight, .tamil-spelling-highlight, .tamil-usage-highlight, .tamil-alert-highlight')
    );
    let rawHTML: string;
    if (hasHighlights) {
      const tempClone = editorRef.current.cloneNode(true) as HTMLElement;
      stripHighlights(tempClone);
      rawHTML = tempClone.innerHTML;
    } else {
      rawHTML = editorRef.current.innerHTML;
    }
    
    // Run spelling check on input (debounced)
    triggerSpellingCheck(rawText);

    // Trigger visual highlight update (debounced)
    triggerHighlight(rawText, misspelled, false);

    // Trigger next-word prediction based on dataset word patterns
    triggerWordPrediction(rawText);

    // Standard sanitize and pass changes to parent
    const cleanHTML = stripLeadingNbspHtml(DOMPurify.sanitize(rawHTML, {
      ADD_TAGS: ['span', 'br', 'b', 'i', 'u', 'table', 'tbody', 'tr', 'td', 'th', 'p', 'ul', 'ol', 'li', 'img'],
      ADD_ATTR: ['class', 'style', 'data-word', 'data-index', 'data-type', 'data-suggestion', 'data-reasons', 'src', 'alt', 'width', 'height', 'colspan', 'rowspan', 'data-align', 'data-wrap']
    }));
    
    if (returnPlainText) {
      const plainOut = stripLeadingNbspText(rawText);
      lastEmittedValueRef.current = plainOut;
      onChange(plainOut);
    } else {
      lastEmittedValueRef.current = cleanHTML;
      onChange(cleanHTML);
    }
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rawTarget = e.target as HTMLElement;
    const target = rawTarget.closest('.tamil-spelling-highlight, .tamil-grammar-highlight, .tamil-usage-highlight, .tamil-alert-highlight') as HTMLElement | null;

    if (target) {
      const isSpelling = target.classList.contains('tamil-spelling-highlight');
      e.stopPropagation();
      setActiveHighlightSpan(target as HTMLSpanElement);
      
      const rect = target.getBoundingClientRect();
      
      // Calculate viewport-relative coordinates for fixed Portal tooltip
      const isCompactMobile = mobileMode || window.innerWidth < 640;
      const tooltipWidth = isCompactMobile ? 320 : 352;
      const margin = isCompactMobile ? 8 : 12;
      const effectiveWidth = Math.min(tooltipWidth, window.innerWidth - margin * 2);
      let x = rect.left + rect.width / 2 - effectiveWidth / 2;
      
      const maxAvailableX = window.innerWidth - effectiveWidth - margin;
      if (x > maxAvailableX) {
        x = Math.max(margin, maxAvailableX);
      }
      if (x < margin) x = margin;

      const spaceBelow = window.innerHeight - rect.bottom;
      const estimatedHeight = isCompactMobile ? 210 : 290;
      const positionAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

      const y = positionAbove 
        ? rect.top
        : rect.bottom;

      const type = target.getAttribute('data-type') as any;
      const word = target.getAttribute('data-word') || target.innerText;
      const suggestion = target.getAttribute('data-suggestion') || undefined;
      const index = parseInt(target.getAttribute('data-index') || '-1');
      
      const reasonsRaw = target.getAttribute('data-reasons') || '';
      const reasons = reasonsRaw ? decodeURIComponent(reasonsRaw).split('|') : [];

      let detailedReasons: GrammarExplanation[] | undefined;
      let posInfo: WordPosInfo | undefined;
      let sandhiDecision: 'migum' | 'migathu' | 'none' | undefined;
      let ruleId: string | undefined;
      let mergeWithNext: boolean | undefined;
      const cachedDetails = spanDetailsMapRef.current.get(target as HTMLSpanElement);
      if (cachedDetails) {
        detailedReasons = cachedDetails.detailedReasons;
        posInfo = cachedDetails.posInfo;
        sandhiDecision = cachedDetails.sandhiDecision;
        ruleId = cachedDetails.ruleId;
        mergeWithNext = cachedDetails.mergeWithNext;
      } else {
        const detailsRaw = target.getAttribute('data-details') || '';
        if (detailsRaw) {
          try {
            const parsed = JSON.parse(decodeURIComponent(detailsRaw));
            detailedReasons = parsed.detailedReasons;
            posInfo = parsed.posInfo;
            sandhiDecision = parsed.sandhiDecision;
            ruleId = parsed.ruleId;
            mergeWithNext = parsed.mergeWithNext;
          } catch (_) {}
        }
      }

      if (isSpelling) {
        setTooltip(prev => ({ ...prev, visible: false }));
        const cleanQuery = word.replace(/^[.,!?;:'"()[\]{}]+|[.,!?;:'"()[\]{}]+$/g, '').trim() || word;
        let prevWord = '';
        let nextWord = '';
        if (editorRef.current) {
          const fullText = getRawTextFromElement(editorRef.current);
          const tokens = fullText
            .split(/\s+/)
            .map(w => w.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim())
            .filter(Boolean);
          const targetIdx = index >= 0 && tokens[index] ? index : tokens.indexOf(cleanQuery);
          if (targetIdx > 0) prevWord = tokens[targetIdx - 1] || '';
          if (targetIdx >= 0 && targetIdx + 1 < tokens.length) nextWord = tokens[targetIdx + 1] || '';
        }

        const predX = Math.max(8, Math.min(rect.left, window.innerWidth - 286));
        const predY = positionAbove ? Math.max(8, rect.top - 180) : Math.min(rect.bottom + 6, window.innerHeight - 240);
        const reqId = ++predictionRequestIdRef.current;

        setWordPrediction({
          visible: true,
          items: [],
          x: predX,
          y: predY,
          prevWord,
          prefix: cleanQuery,
          clickedWord: word,
          clickedIndex: index,
          isSpellingError: true,
          loading: true,
        });

        Promise.all([
          getScoredSpellingSuggestions(cleanQuery, { prevWord, nextWord, limit: 10 }).catch(() => []),
          predictTamilNextWords({ prevWord, prefix: cleanQuery, limit: 8 }).catch(() => []),
        ])
          .then(([spellSuggestions, predSuggestions]) => {
            if (predictionRequestIdRef.current !== reqId) return;
            const mergedMap = new Map<string, WordPredictionItem>();
            for (const s of [...spellSuggestions, ...predSuggestions]) {
              const w = String(s?.word || '').trim();
              if (!w || w === cleanQuery) continue;
              const pct = Number(s?.percentage ?? 0);
              const existing = mergedMap.get(w);
              if (!existing || pct > existing.percentage) {
                mergedMap.set(w, { word: w, percentage: pct, similarityScore: pct, contextScore: 0 });
              }
            }
            const sorted = Array.from(mergedMap.values()).sort((a, b) => b.percentage - a.percentage);
            const topPct = sorted[0]?.percentage ?? 0;
            const minAllowed = topPct >= 85 ? Math.max(70, topPct - 22) : 55;
            const filtered = sorted.filter(s => s.percentage >= minAllowed);
            const mergedList = filtered.length > 0 ? filtered : sorted.slice(0, 4);

            setWordPrediction(prev => {
              if (!prev.visible || prev.clickedWord !== word) return prev;
              return {
                ...prev,
                items: mergedList,
                loading: false,
              };
            });
          })
          .catch(() => {
            setWordPrediction(prev => (prev.clickedWord === word ? { ...prev, loading: false } : prev));
          });
        return;
      }

      setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
      setShowExplanation(false);
      setTooltip({
        word,
        type,
        suggestion,
        reasons,
        detailedReasons,
        posInfo,
        sandhiDecision,
        ruleId,
        mergeWithNext,
        x,
        y,
        anchorTop: rect.top,
        anchorBottom: rect.bottom,
        visible: true,
        wordIndex: index,
        positionAbove,
        spellingSuggestions: [],
        loadingSuggestions: false
      });
    } else {
      setTooltip(prev => ({ ...prev, visible: false }));
    }
  };

  const getLiveHighlightSpan = (): HTMLSpanElement | null => {
    if (!editorRef.current) return null;
    if (activeHighlightSpan && editorRef.current.contains(activeHighlightSpan)) {
      return activeHighlightSpan;
    }
    if (tooltip.word) {
      const matchingSpans = Array.from(editorRef.current.querySelectorAll('.tamil-grammar-highlight, .tamil-usage-highlight, .tamil-spelling-highlight, .tamil-alert-highlight'));
      const found = matchingSpans.find(s => 
        s.getAttribute('data-index') === String(tooltip.wordIndex) || 
        s.getAttribute('data-word') === tooltip.word || 
        s.textContent === tooltip.word
      );
      if (found) return found as HTMLSpanElement;
    }
    return null;
  };

  const extractWordAtPoint = (clientX: number, clientY: number): string => {
    let textNode: Node | null = null;
    let offset = 0;
    const docAny = document as any;
    if (typeof document.caretRangeFromPoint === 'function') {
      const range = document.caretRangeFromPoint(clientX, clientY);
      if (range) {
        textNode = range.startContainer;
        offset = range.startOffset;
      }
    } else if (typeof docAny.caretPositionFromPoint === 'function') {
      const pos = docAny.caretPositionFromPoint(clientX, clientY);
      if (pos) {
        textNode = pos.offsetNode;
        offset = pos.offset;
      }
    }
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return '';
    const text = textNode.textContent || '';
    if (!text) return '';

    const isSeparator = (ch: string) => /[\s.,!?;:'"()[\]{}\u200B-\u200D\uFEFF]/.test(ch);
    let start = Math.min(offset, text.length);
    if (start === text.length && start > 0) start--;
    if (isSeparator(text[start]) && start > 0 && !isSeparator(text[start - 1])) {
      start--;
    }
    if (isSeparator(text[start])) return '';

    let end = start;
    while (start > 0 && !isSeparator(text[start - 1])) start--;
    while (end < text.length && !isSeparator(text[end])) end++;
    return text.slice(start, end).trim();
  };

  const findNextWordAfter = (word: string, spanEl: HTMLElement | null): string => {
    if (!editorRef.current) return '';
    const fullText = getRawTextFromElement(editorRef.current);
    const words = fullText.split(/\s+/).map(w => w.replace(/^[.,!?;:'"()[\]{}]+|[.,!?;:'"()[\]{}]+$/g, '').trim()).filter(Boolean);
    const dataIdxAttr = spanEl?.getAttribute('data-index');
    if (dataIdxAttr !== null && dataIdxAttr !== undefined) {
      const idx = Number(dataIdxAttr);
      if (!Number.isNaN(idx) && words[idx + 1]) return words[idx + 1];
    }
    const foundIdx = words.indexOf(word);
    return foundIdx >= 0 && words[foundIdx + 1] ? words[foundIdx + 1] : '';
  };

  const openContextMenuAt = (clientX: number, clientY: number, target: HTMLElement): boolean => {
    if (!editorRef.current) return false;

    const margin = 8;
    const menuWidth = Math.min(260, window.innerWidth - margin * 2);
    const x = Math.max(margin, Math.min(clientX, window.innerWidth - menuWidth - margin));
    const y = Math.max(margin, Math.min(clientY, window.innerHeight - 180));

    // 1. Check if the user explicitly selected a word in the editor (for Remove from Database)
    // If triggered from a clicked spelling-error span, replace that exact span cleanly
    if (wordPrediction.isSpellingError && wordPrediction.clickedWord) {
      const normalizeTok = (s: string) =>
        (s || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      const targetNorm = normalizeTok(wordPrediction.clickedWord);
      const spans = Array.from(editorRef.current.querySelectorAll('.tamil-spelling-highlight'));
      let targetSpan: Element | null = null;
      if (wordPrediction.clickedIndex !== undefined) {
        targetSpan = spans.find(sp => Number(sp.getAttribute('data-index')) === wordPrediction.clickedIndex) || null;
      }
      if (!targetSpan) {
        targetSpan = spans.find(sp => normalizeTok(sp.getAttribute('data-word') || sp.textContent || '') === targetNorm) || null;
      }
      if (targetSpan) {
        targetSpan.replaceWith(document.createTextNode(predictedWord));
        editorRef.current.normalize();
      } else {
        const rawHTML = editorRef.current.innerHTML;
        const esc = wordPrediction.clickedWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(esc, 'g'), predictedWord);
      }
      handleInput();
      setWordPrediction(prev => ({ ...prev, visible: false }));
      addTamilWord(predictedWord).catch(() => {});
      return;
    }

    const sel = window.getSelection();
    const hasSelection = Boolean(
      sel &&
      !sel.isCollapsed &&
      sel.rangeCount > 0 &&
      editorRef.current.contains(sel.anchorNode)
    );

    if (hasSelection && sel) {
      const selectedClean = sel
        .toString()
        .replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '')
        .trim();
      const selectedWords = selectedClean.split(/\s+/).filter(Boolean);
      if (selectedWords.length >= 1) {
        const primaryWord = selectedWords[0];
        const secondWord = selectedWords[1] || findNextWordAfter(primaryWord, target);
        const isSingleWord = selectedWords.length === 1;
        const isMisspelledWord = isSingleWord && (misspelled.includes(primaryWord) || Boolean(target.closest('.tamil-spelling-highlight')));
        const canDeleteFromDb = isSingleWord && !isMisspelledWord;
        const canAddGrammarRule = isAdminUser;
        if (canDeleteFromDb || canAddGrammarRule) {
          setTooltip(prev => ({ ...prev, visible: false }));
          setContextMenu({
            visible: true,
            word: primaryWord,
            nextWord: secondWord,
            errorType: 'selection',
            canDeleteFromDb,
            canAddGrammarRule,
            x,
            y,
            inDatabase: canDeleteFromDb,
            deleting: false,
          });
          return true;
        }
      }
    }

    // 2. Admin-only context menu on grammar errors (Desktop Right-Click & Mobile Long-Press)
    const grammarSpan = target.closest('.tamil-grammar-highlight, .tamil-usage-highlight, .tamil-alert-highlight') as HTMLElement | null;
    if (grammarSpan) {
      if (!isAdminUser) {
        return false;
      }
      const spanWord = target.closest('[data-word]')?.getAttribute('data-word');
      const rawWord = spanWord || extractWordAtPoint(clientX, clientY);
      const cleanWord = rawWord.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      if (!cleanWord) {
        setContextMenu(prev => ({ ...prev, visible: false }));
        return false;
      }
      const nextWord = findNextWordAfter(cleanWord, grammarSpan);
      setTooltip(prev => ({ ...prev, visible: false }));
      setContextMenu({
        visible: true,
        word: cleanWord,
        nextWord,
        errorType: 'grammar',
        x,
        y,
        inDatabase: false,
        deleting: false,
      });
      return true;
    }

    // 3. Normal black words without an explicit text selection: do not auto-select or hijack right-click
    setContextMenu(prev => ({ ...prev, visible: false }));
    return false;
  };

  const handleEditorContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const opened = openContextMenuAt(e.clientX, e.clientY, e.target as HTMLElement);
    if (opened) {
      e.preventDefault();
    }
  };

  const handleExcludeFromGrammar = async () => {
    if (!contextMenu.word || contextMenu.deleting) return;
    const targetWord = contextMenu.word;
    setContextMenu(prev => ({ ...prev, deleting: true }));
    try {
      await addSystemWord(targetWord, 'correct_grammar', 'Admin grammar exclusion');
      await getSystemWordsSnapshot(true);
      setCorrectGrammarWords(prev => new Set(prev).add(targetWord));
      window.dispatchEvent(new CustomEvent('custom-words-updated'));
      if (editorRef.current) {
        const text = getRawTextFromElement(editorRef.current);
        triggerHighlight(text, misspelled, true);
      }
      setContextMenu(prev => ({ ...prev, visible: false, deleting: false }));
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: `'${targetWord}' இலக்கணப் பிழையிலிருந்து தவிர்க்கப்பட்டது`,
        showConfirmButton: false,
        timer: 2000,
      });
    } catch (err: any) {
      setContextMenu(prev => ({ ...prev, deleting: false }));
      Swal.fire('பிழை', err?.message || 'தவிர்க்க முடியவில்லை.', 'error');
    }
  };

  const handleAddRuleFromContext = async () => {
    const preWord = contextMenu.word;
    const sucWord = contextMenu.nextWord || '*';
    setContextMenu(prev => ({ ...prev, visible: false }));

    const { value: formValues } = await Swal.fire({
      title: 'புதிய சந்தி விதி சேர்',
      html: `
        <div style="text-align:left; display:flex; flex-direction:column; gap:10px; font-size:13px;">
          <div>
            <label style="font-weight:700; display:block; margin-bottom:4px;">நிலைமொழி (முதல் சொல்)</label>
            <input id="swal-sandhi-prev" class="swal2-input" style="margin:0; width:100%;" value="${preWord.replace(/"/g, '&quot;')}" />
          </div>
          <div>
            <label style="font-weight:700; display:block; margin-bottom:4px;">வருமொழி (அடுத்த சொல் அல்லது *)</label>
            <input id="swal-sandhi-next" class="swal2-input" style="margin:0; width:100%;" value="${sucWord.replace(/"/g, '&quot;')}" />
          </div>
          <div>
            <label style="font-weight:700; display:block; margin-bottom:4px;">சந்தி விதி</label>
            <select id="swal-sandhi-behavior" class="swal2-select" style="margin:0; width:100%;">
              <option value="no-double" selected>ஒற்று மிகாது (No Doubling)</option>
              <option value="double">ஒற்று மிகும் (Double Otru)</option>
            </select>
          </div>
          <div>
            <label style="font-weight:700; display:block; margin-bottom:4px;">காரணம் (விருப்பம்)</label>
            <input id="swal-sandhi-reason" class="swal2-input" style="margin:0; width:100%;" placeholder="எ.கா: பெயர்ச்சொல் / நூல் பெயர்" />
          </div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'விதியைச் சேர்',
      cancelButtonText: 'ரத்து',
      preConfirm: () => {
        const p = (document.getElementById('swal-sandhi-prev') as HTMLInputElement)?.value?.trim();
        const s = (document.getElementById('swal-sandhi-next') as HTMLInputElement)?.value?.trim();
        const b = (document.getElementById('swal-sandhi-behavior') as HTMLSelectElement)?.value as 'double' | 'no-double';
        const r = (document.getElementById('swal-sandhi-reason') as HTMLInputElement)?.value?.trim() || '';
        if (!p || !s) {
          Swal.showValidationMessage('நிலைமொழி மற்றும் வருமொழி தேவை.');
          return false;
        }
        return { p, s, b, r };
      },
    });

    if (!formValues) return;
    try {
      const res = await addCustomSandhiRule(formValues.p, formValues.s, formValues.b, formValues.r);
      await getSystemWordsSnapshot(true);
      if (res?.rule) {
        setCustomSandhiRules(prev => {
          const filtered = prev.filter(x => !(x.precedingWord === res.rule.precedingWord && x.succeedingWord === res.rule.succeedingWord));
          return [...filtered, res.rule];
        });
      }
      window.dispatchEvent(new CustomEvent('custom-words-updated'));
      if (editorRef.current) {
        const text = getRawTextFromElement(editorRef.current);
        triggerHighlight(text, misspelled, true);
      }
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'புதிய சந்தி விதி சேர்க்கப்பட்டது!',
        showConfirmButton: false,
        timer: 2000,
      });
    } catch (err: any) {
      Swal.fire('பிழை', err?.message || 'விதியைச் சேர்க்க முடியவில்லை.', 'error');
    }
  };

  const handleRemoveFromDatabase = async () => {
    if (!contextMenu.word || contextMenu.deleting) return;
    const targetWord = contextMenu.word;
    setContextMenu(prev => ({ ...prev, deleting: true }));
    try {
      const result = await deleteDictionaryWord(targetWord);
      if (result.success && result.deleted) {
        const cleanDeleted = targetWord.normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
        recentlyAddedWordsRef.current.delete(cleanDeleted);
        if (result.word) recentlyAddedWordsRef.current.delete(String(result.word).normalize('NFC').trim());
        if (editorRef.current) {
          const text = getRawTextFromElement(editorRef.current);
          const updatedMisspelled = await checkTamilSpelling(text);
          setMisspelled(updatedMisspelled);
          triggerHighlight(text, updatedMisspelled, true);
        }
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'success',
          title: `'${targetWord}' டேட்டாபேசில் இருந்து நீக்கப்பட்டது (Removed from database)`,
          showConfirmButton: false,
          timer: 2500,
        });
      } else {
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'error',
          title: result.message || `'${targetWord}' டேட்டாபேசில் இருந்து நீக்க முடியவில்லை (Failed to remove from database)`,
          showConfirmButton: false,
          timer: 2500,
        });
      }
    } catch (err: any) {
      console.error('Failed to delete word from database:', err);
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'error',
        title: err?.message || `'${targetWord}' டேட்டாபேசில் இருந்து நீக்க முடியவில்லை (Failed to remove from database)`,
        showConfirmButton: false,
        timer: 2500,
      });
    } finally {
      setContextMenu(prev => ({ ...prev, visible: false, deleting: false }));
    }
  };

  // Action: Apply sandhi correction
  const applyCorrection = () => {
    if (!editorRef.current || !tooltip.suggestion) return;

    const targetSpan = getLiveHighlightSpan();

    if (targetSpan) {
      const textNode = document.createTextNode(tooltip.suggestion);
      targetSpan.replaceWith(textNode);

      // If this correction merges with the immediately following word (e.g., தெரிவித்து + கொள்கிறேன் -> தெரிவித்துக்கொள்கிறேன்)
      if (tooltip.mergeWithNext && tooltip.posInfo?.nextWord) {
        const escapedNext = tooltip.posInfo.nextWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const nextRe = new RegExp(`^\\s+${escapedNext}(?=$|[\\s.,!?;:'"()\\[\\]{}])`);
        let sibling = textNode.nextSibling;
        if (sibling && sibling.nodeType === Node.TEXT_NODE) {
          const val = sibling.textContent || '';
          if (nextRe.test(val)) {
            sibling.textContent = val.replace(nextRe, '');
          } else if (/^\s+$/.test(val) && sibling.nextSibling) {
            const afterSpace = sibling.nextSibling;
            const afterText = afterSpace.textContent || '';
            if (new RegExp(`^${escapedNext}(?=$|[\\s.,!?;:'"()\\[\\]{}])`).test(afterText)) {
              sibling.remove();
              if (afterSpace.nodeType === Node.TEXT_NODE) {
                afterSpace.textContent = afterText.replace(new RegExp(`^${escapedNext}`), '');
              } else if (afterText.trim() === tooltip.posInfo.nextWord) {
                afterSpace.parentNode?.removeChild(afterSpace);
              }
            }
          }
        }
      }

      editorRef.current.normalize(); // merge adjacent text nodes
      handleInput();
    } else if (tooltip.word) {
      const rawHTML = editorRef.current.innerHTML;
      if (tooltip.mergeWithNext && tooltip.posInfo?.nextWord) {
        const cleanWord = tooltip.word.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const cleanNext = tooltip.posInfo.nextWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(`${cleanWord}\\s+${cleanNext}`), tooltip.suggestion);
        handleInput();
      } else if (rawHTML.includes(tooltip.word)) {
        const cleanWord = tooltip.word.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(cleanWord, 'g'), tooltip.suggestion);
        handleInput();
      }
    }
    
    setTooltip(prev => ({ ...prev, visible: false }));
  };

  // Action: Skip grammar / usage / alert highlight, save to temp file, synthesize accurate rule, and remove temp entry
  const skipGrammarError = async () => {
    const wordToSkip = tooltip.word;
    if (!wordToSkip || !editorRef.current) return;

    const cleanWord = wordToSkip.replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
    const targetSpan = getLiveHighlightSpan();
    const nextWord = findNextWordAfter(cleanWord, targetSpan || undefined);
    const ruleId = tooltip.detailedReasons?.[0]?.ruleId || '';
    const sandhiDecision: 'migum' | 'migathu' | 'none' =
      tooltip.type === 'grammar-add'
        ? 'migum'
        : tooltip.type === 'grammar-del'
          ? 'migathu'
          : 'none';
    const sentenceSnapshot = getRawTextFromElement(editorRef.current).slice(0, 300);
    const suggestionSnapshot = tooltip.suggestion || '';

    const nextSkipped = new Set(skippedGrammarWordsRef.current);
    nextSkipped.add(wordToSkip);
    if (cleanWord) nextSkipped.add(cleanWord);
    skippedGrammarWordsRef.current = nextSkipped;
    setSkippedGrammarWords(nextSkipped);

    if (targetSpan) {
      const textNode = document.createTextNode(targetSpan.textContent || '');
      targetSpan.replaceWith(textNode);
      editorRef.current.normalize();
      handleInput();
    }
    setTooltip(prev => ({ ...prev, visible: false }));

    // Save to temporary file -> create accurate rule -> remove from temporary file
    try {
      const res = await skipGrammarWordAndCreateRule({
        word: cleanWord || wordToSkip,
        nextWord,
        ruleId,
        sandhiDecision,
        suggestion: suggestionSnapshot,
        sentence: sentenceSnapshot,
      });
      if (res?.success && res?.ruleCreated) {
        await getSystemWordsSnapshot(true);
        if (res.ruleType === 'custom_sandhi' && res.rule) {
          setCustomSandhiRules(prev => {
            const filtered = prev.filter(
              x => !(x.precedingWord === res.rule.precedingWord && x.succeedingWord === res.rule.succeedingWord)
            );
            return [...filtered, res.rule];
          });
        } else if (res.ruleType === 'correct_grammar' && res.word) {
          setCorrectGrammarWords(prev => new Set(prev).add(res.word!));
        }
        window.dispatchEvent(new CustomEvent('custom-words-updated'));
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'success',
          title: `'${cleanWord || wordToSkip}' தவிர் → புதிய விதி சேர்க்கப்பட்டது`,
          showConfirmButton: false,
          timer: 2000,
        });
      }
    } catch (err) {
      console.warn('Skipped word auto-rule creation failed:', err);
    }
  };

  // Action: Apply spelling suggestion and auto-save to dictionary database
  const applySpellingCorrection = async (correction: string) => {
    if (!editorRef.current || !correction) return;

    const targetSpan = getLiveHighlightSpan();

    if (targetSpan) {
      const textNode = document.createTextNode(correction);
      targetSpan.replaceWith(textNode);
      editorRef.current.normalize();
    } else if (tooltip.word) {
      const rawHTML = editorRef.current.innerHTML;
      if (rawHTML.includes(tooltip.word)) {
        const cleanWord = tooltip.word.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(cleanWord, 'g'), correction);
      }
    }
    
    // 2. Trigger input event handlers to rebuild spelling highlights
    handleInput();
    
    // 3. Close the active tooltip
    setTooltip(prev => ({ ...prev, visible: false }));

    // 4. If the selected suggestion is not present in database, automatically save it
    try {
      const result = await addTamilWord(correction);
      if (result.added) {
        console.log(`Auto-added correct word "${correction}" to the dictionary database.`);
      }
    } catch (err) {
      console.warn(`Failed to auto-add correction "${correction}" to the database:`, err);
    }
  };

  // Action: Add word to spelling dictionary and clear all matching red highlights immediately
  const addToDictionary = async (overrideWord?: string) => {
    const wordToAdd = overrideWord || tooltip.word || wordPrediction.clickedWord;
    if (!wordToAdd || !editorRef.current) return;

    const normalizeToken = (s: string) =>
      (s || '')
        .normalize('NFC')
        .replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '')
        .trim();

    try {
      const result = await addTamilWord(wordToAdd);
      if (result.success) {
        const cleanWord = normalizeToken(result.word || wordToAdd);
        const cleanTooltip = normalizeToken(wordToAdd);
        if (cleanWord) recentlyAddedWordsRef.current.add(cleanWord);
        if (cleanTooltip) recentlyAddedWordsRef.current.add(cleanTooltip);

        // Unwrap ALL matching spelling highlight spans in the editor (not just one)
        const spellingSpans = Array.from(
          editorRef.current.querySelectorAll('.tamil-spelling-highlight')
        );
        let unwrappedAny = false;
        for (const sp of spellingSpans) {
          const spWord = normalizeToken(sp.getAttribute('data-word') || sp.textContent || '');
          if (spWord === cleanWord || spWord === cleanTooltip) {
            const textNode = document.createTextNode(sp.textContent || '');
            sp.replaceWith(textNode);
            unwrappedAny = true;
          }
        }
        if (!unwrappedAny) {
          const targetSpan = getLiveHighlightSpan();
          if (targetSpan) {
            const textNode = document.createTextNode(targetSpan.textContent || '');
            targetSpan.replaceWith(textNode);
          }
        }
        editorRef.current.normalize();

        const nextMisspelled = misspelled.filter(w => {
          const nw = normalizeToken(w);
          return nw !== cleanWord && nw !== cleanTooltip && w !== wordToAdd && w !== result.word;
        });

        setMisspelled(nextMisspelled);
        setActiveHighlightSpan(null);
        setTooltip(prev => ({ ...prev, visible: false }));
        setWordPrediction(prev => ({ ...prev, visible: false }));

        // Immediately re-run highlight synchronously so red underline disappears even while focused
        const rawText = getRawTextFromElement(editorRef.current);
        triggerHighlight(rawText, nextMisspelled, true);

        const isAlreadyPresent = result.added === false;
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: isAlreadyPresent ? 'info' : 'success',
          title: isAlreadyPresent
            ? `"${cleanWord || result.word}" ஏற்கனவே அகராதியில் உள்ளது.`
            : `"${cleanWord || result.word}" அகராதியில் சேர்க்கப்பட்டது.`,
          showConfirmButton: false,
          timer: 2200
        });
      }
    } catch (err) {
      console.error('Failed to add word to dictionary:', err);
      Swal.fire({
        icon: 'error',
        title: 'தோல்வி',
        text: 'அகராதியில் சேர்க்கும் போது பிழை ஏற்பட்டது.',
        confirmButtonColor: '#ef4444'
      });
    }
  };

  return (
    <div className={mobileMode ? "tm-grammar-mobile-editor relative w-full min-h-0 flex flex-col" : autoGrow ? "relative w-full flex-none h-auto overflow-visible" : "relative w-full flex-1 min-h-0 flex flex-col h-full overflow-hidden"}>
      <style dangerouslySetInnerHTML={{ __html: `
        .tamil-grammar-highlight {
          color: ${isDarkMode ? '#34d399' : '#059669'} !important;
          font-weight: bold !important;
          border-bottom: 2px solid ${isDarkMode ? '#34d399' : '#10b981'} !important;
          background-color: ${isDarkMode ? 'rgba(52, 211, 153, 0.2)' : 'rgba(16, 185, 129, 0.08)'} !important;
          cursor: pointer !important;
          padding: 0 2px !important;
          border-radius: 4px !important;
        }
        .tamil-usage-highlight {
          color: ${isDarkMode ? '#60a5fa' : '#2563eb'} !important;
          font-weight: bold !important;
          border-bottom: 2px solid ${isDarkMode ? '#60a5fa' : '#3b82f6'} !important;
          background-color: ${isDarkMode ? 'rgba(96, 165, 250, 0.2)' : 'rgba(59, 130, 246, 0.08)'} !important;
          cursor: pointer !important;
          padding: 0 2px !important;
          border-radius: 4px !important;
        }
        .tamil-spelling-highlight {
          color: ${isDarkMode ? '#f87171' : '#dc2626'} !important;
          font-weight: bold !important;
          border-bottom: 2px dashed ${isDarkMode ? '#f87171' : '#ef4444'} !important;
          background-color: ${isDarkMode ? 'rgba(248, 113, 113, 0.2)' : 'rgba(239, 68, 68, 0.08)'} !important;
          cursor: pointer !important;
          padding: 0 2px !important;
          border-radius: 4px !important;
        }
        .tamil-alert-highlight {
          color: ${isDarkMode ? '#fb923c' : '#ea580c'} !important;
          font-weight: bold !important;
          border-bottom: 2px solid ${isDarkMode ? '#fb923c' : '#f97316'} !important;
          background-color: ${isDarkMode ? 'rgba(251, 146, 60, 0.2)' : 'rgba(249, 115, 22, 0.08)'} !important;
          cursor: pointer !important;
          padding: 0 2px !important;
          border-radius: 4px !important;
        }
      `}} />
      {/* Editor Content Area */}
      <div
        {...restProps}
        ref={editorRef}
        contentEditable={!disabled}
        onCompositionStart={(e) => {
          isComposingRef.current = true;
          if (highlightTimeout.current) clearTimeout(highlightTimeout.current);
          if (restProps.onCompositionStart) restProps.onCompositionStart(e as any);
        }}
        onCompositionEnd={(e) => {
          isComposingRef.current = false;
          handleInput(false);
          if (restProps.onCompositionEnd) restProps.onCompositionEnd(e as any);
        }}
        onInput={(e) => {
          const nativeComposing = Boolean((e.nativeEvent as any)?.isComposing);
          handleInput(nativeComposing);
          if (restProps.onInput) restProps.onInput(e as any);
        }}
        onBlur={(e) => {
          isComposingRef.current = false;
          setWordPrediction(prev => (prev.visible ? { ...prev, visible: false } : prev));
          handleInput(false);
          if (restProps.onBlur) restProps.onBlur(e as any);
        }}
        onPaste={(e) => {
          if (returnPlainText) {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain');
            document.execCommand('insertText', false, text);
            handleInput();
          }
          if (restProps.onPaste) restProps.onPaste(e as any);
        }}
        onClick={(e) => {
          if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
          }
          setContextMenu(prev => ({ ...prev, visible: false }));
          handleEditorClick(e);
          if (restProps.onClick) restProps.onClick(e);
        }}
        onContextMenu={(e) => {
          handleEditorContextMenu(e);
          if (restProps.onContextMenu) restProps.onContextMenu(e);
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            const touch = e.touches[0];
            const target = e.target as HTMLElement;
            const grammarSpan = isAdminUser ? target.closest('.tamil-grammar-highlight, .tamil-usage-highlight, .tamil-alert-highlight') : null;
            // If triggered from a clicked spelling-error span, replace that exact span cleanly
    if (wordPrediction.isSpellingError && wordPrediction.clickedWord) {
      const normalizeTok = (s: string) =>
        (s || '').normalize('NFC').replace(/^[.,!?;:'"()[\]{}“”‘’]+|[.,!?;:'"()[\]{}“”‘’]+$/g, '').trim();
      const targetNorm = normalizeTok(wordPrediction.clickedWord);
      const spans = Array.from(editorRef.current.querySelectorAll('.tamil-spelling-highlight'));
      let targetSpan: Element | null = null;
      if (wordPrediction.clickedIndex !== undefined) {
        targetSpan = spans.find(sp => Number(sp.getAttribute('data-index')) === wordPrediction.clickedIndex) || null;
      }
      if (!targetSpan) {
        targetSpan = spans.find(sp => normalizeTok(sp.getAttribute('data-word') || sp.textContent || '') === targetNorm) || null;
      }
      if (targetSpan) {
        targetSpan.replaceWith(document.createTextNode(predictedWord));
        editorRef.current.normalize();
      } else {
        const rawHTML = editorRef.current.innerHTML;
        const esc = wordPrediction.clickedWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        editorRef.current.innerHTML = rawHTML.replace(new RegExp(esc, 'g'), predictedWord);
      }
      handleInput();
      setWordPrediction(prev => ({ ...prev, visible: false }));
      addTamilWord(predictedWord).catch(() => {});
      return;
    }

    const sel = window.getSelection();
            const hasActiveSelection = Boolean(
              sel &&
              !sel.isCollapsed &&
              sel.rangeCount > 0 &&
              editorRef.current?.contains(sel.anchorNode)
            );
            if (grammarSpan || hasActiveSelection) {
              longPressStartRef.current = { x: touch.clientX, y: touch.clientY };
              longPressTriggeredRef.current = false;
              if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = window.setTimeout(() => {
                longPressTriggeredRef.current = true;
                openContextMenuAt(touch.clientX, touch.clientY, target);
              }, 500);
            }
          }
          if (restProps.onTouchStart) restProps.onTouchStart(e);
        }}
        onTouchMove={(e) => {
          if (longPressTimerRef.current && longPressStartRef.current && e.touches.length === 1) {
            const dx = Math.abs(e.touches[0].clientX - longPressStartRef.current.x);
            const dy = Math.abs(e.touches[0].clientY - longPressStartRef.current.y);
            if (dx > 10 || dy > 10) {
              window.clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }
          if (restProps.onTouchMove) restProps.onTouchMove(e);
        }}
        onTouchEnd={(e) => {
          if (longPressTimerRef.current) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          if (restProps.onTouchEnd) restProps.onTouchEnd(e);
        }}
        onTouchCancel={(e) => {
          if (longPressTimerRef.current) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          if (restProps.onTouchCancel) restProps.onTouchCancel(e);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && wordPrediction.visible) {
            setWordPrediction(prev => ({ ...prev, visible: false }));
          }
          if (!isComposingRef.current && !(e.nativeEvent as any)?.isComposing && (e.key === ' ' || e.key === 'Enter' || e.key === '.' || e.key === '?' || e.key === '!')) {
            setTimeout(() => {
              if (editorRef.current && !isComposingRef.current) {
                const textAfter = getRawTextFromElement(editorRef.current);
                // Memory management: only run immediate highlight on space/punctuation if text is small (< 3000 chars)
                const isSmall = textAfter.length < 3000;
                triggerHighlight(textAfter, misspelled, isSmall);
                triggerSpellingCheck(textAfter, isSmall);
              }
            }, 0);
          }
          if (restProps.onKeyDown) restProps.onKeyDown(e as any);
        }}
        className={`${mobileMode ? 'tm-rich-content' : 'w-full outline-none prose max-w-none leading-relaxed p-3 pb-16 bg-transparent border-b border-dashed border-gray-200 focus:border-blue-500 focus:ring-0 resize-none flex-1 h-full overflow-y-auto'} ${className}`}
        style={{
          fontFamily: mobileMode ? undefined : 'TAU-Paalai, serif',
          fontSize: mobileMode ? undefined : (style?.fontSize || 'clamp(15px, 4vw, 18px)'),
          whiteSpace: 'pre-wrap',
          paddingBottom: mobileMode ? undefined : autoGrow ? '0.5rem' : '4rem',
          ...style
        }}
        data-placeholder={placeholder}
      />

      {/* Right-click / Long-press Context Menu */}
      {contextMenu.visible && mounted && document.body && createPortal(
        <>
          {isMobileView && (
            <div
              className="fixed inset-0 z-[9999] bg-slate-900/35 backdrop-blur-[1px]"
              onMouseDown={(e) => {
                e.preventDefault();
                setContextMenu(prev => ({ ...prev, visible: false }));
              }}
              onClick={() => setContextMenu(prev => ({ ...prev, visible: false }))}
            />
          )}
          <div
            ref={contextMenuRef}
            id="tamil-editor-context-menu"
            onMouseDown={e => e.preventDefault()}
            className={`fixed z-[10000] bg-white border border-slate-200 rounded-xl shadow-2xl p-1.5 sm:p-2 max-w-[calc(100vw-16px)] max-h-[80vh] overflow-y-auto flex flex-col gap-1 sm:gap-1.5 ${
              isMobileView
                ? 'w-[min(320px,calc(100vw-16px))]'
                : 'w-[235px] sm:w-[260px] animate-scale-in'
            }`}
            style={
              isMobileView
                ? { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
                : { left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }
            }
          >
          <div className="px-2 py-1 border-b border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-900 truncate" title={contextMenu.word}>
              {contextMenu.word}
            </span>
            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
              contextMenu.errorType === 'grammar'
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : contextMenu.errorType === 'selection'
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                  : 'bg-slate-100 text-slate-700'
            }`}>
              {contextMenu.errorType === 'grammar' ? 'இலக்கணப் பிழை' : contextMenu.errorType === 'selection' ? 'தேர்வு' : 'டேட்டாபேஸ்'}
            </span>
          </div>
          {contextMenu.errorType === 'selection' ? (
            <>
              {contextMenu.canDeleteFromDb && (
                <button
                  type="button"
                  disabled={contextMenu.deleting}
                  onClick={handleRemoveFromDatabase}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold text-rose-700 hover:bg-rose-50 active:scale-[0.99] transition-all flex items-center gap-2 disabled:opacity-50"
                >
                  <Trash2 size={14} className="shrink-0" />
                  <span>{contextMenu.deleting ? 'நீக்கப்படுகிறது...' : 'Remove from Database (டேட்டாபேசில் இருந்து நீக்கவும்)'}</span>
                </button>
              )}
              {contextMenu.canAddGrammarRule && (
                <button
                  type="button"
                  disabled={contextMenu.deleting}
                  onClick={handleAddRuleFromContext}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50 active:scale-[0.99] transition-all flex items-center gap-2 disabled:opacity-50"
                >
                  <Plus size={14} className="shrink-0" />
                  <span>புதிய விதியைச் சேர் (இலக்கண லாட்ஜிக்)</span>
                </button>
              )}
            </>
          ) : contextMenu.errorType === 'grammar' ? (
            <>
              <button
                type="button"
                disabled={contextMenu.deleting}
                onClick={handleAddRuleFromContext}
                className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50 active:scale-[0.99] transition-all flex items-center gap-2 disabled:opacity-50"
              >
                <Plus size={14} className="shrink-0" />
                <span>புதிய விதியைச் சேர்</span>
              </button>
              <button
                type="button"
                disabled={contextMenu.deleting}
                onClick={handleExcludeFromGrammar}
                className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold text-emerald-700 hover:bg-emerald-50 active:scale-[0.99] transition-all flex items-center gap-2 disabled:opacity-50"
              >
                <Check size={14} className="shrink-0" />
                <span>{contextMenu.deleting ? 'சேமிக்கிறது...' : 'இலக்கணப் பிழையிலிருந்து தவிர்க்கவும்'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={contextMenu.deleting}
              onClick={handleRemoveFromDatabase}
              className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-bold text-rose-700 hover:bg-rose-50 active:scale-[0.99] transition-all flex items-center gap-2 disabled:opacity-50"
            >
              <Trash2 size={14} className="shrink-0" />
              <span>{contextMenu.deleting ? 'நீக்கப்படுகிறது...' : 'Remove from Database (டேட்டாபேசில் இருந்து நீக்கவும்)'}</span>
            </button>
          )}
          </div>
        </>,
        document.body
      )}

      {/* Real-time Grammar / Sandhi Validation Tooltip (Spelling uses the unified dropdown below) */}
      {tooltip.visible && tooltip.type !== 'spelling-error' && mounted && document.body && createPortal(
        <>
          {isMobileView && (
            <div
              className="fixed inset-0 z-[9998] bg-slate-900/35 backdrop-blur-[1px]"
              onMouseDown={(e) => {
                e.preventDefault();
                setTooltip(prev => ({ ...prev, visible: false }));
              }}
              onClick={() => setTooltip(prev => ({ ...prev, visible: false }))}
            />
          )}
          <div
            ref={tooltipRef}
            id="tamil-editor-tooltip"
            onMouseDown={e => e.preventDefault()}
            className={`fixed z-[9999] bg-white border border-slate-200 shadow-2xl overflow-y-auto flex flex-col transition-all ${
              isMobileView
                ? 'rounded-2xl p-3 w-[min(360px,calc(100vw-16px))] max-w-[calc(100vw-16px)] max-h-[80vh] gap-2.5'
                : 'rounded-xl sm:rounded-2xl p-2.5 sm:p-4 w-[284px] sm:w-[352px] max-w-[calc(100vw-16px)] max-h-[80vh] gap-2 sm:gap-3 animate-scale-in'
            }`}
            style={
              isMobileView
                ? { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
                : {
                    left: `${tooltip.x}px`,
                    top: tooltip.positionAbove ? `${tooltip.y - 6}px` : `${tooltip.y + 6}px`,
                    transform: tooltip.positionAbove ? 'translateY(-100%)' : 'none',
                  }
            }
          >
          {/* Header */}
          <div className="flex justify-between items-center border-b pb-1.5 sm:pb-2 gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-1.5 sm:px-2 py-0.5 rounded border ${
                tooltip.type === 'grammar-error'
                    ? 'bg-blue-50 border-blue-200 text-blue-700'
                    : tooltip.type === 'alert-word'
                      ? 'bg-orange-50 border-orange-200 text-orange-700'
                      : tooltip.sandhiDecision === 'migathu'
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
              }`}>
                {tooltip.type === 'grammar-error'
                    ? 'மரபுப் பிழை (Usage)'
                    : tooltip.type === 'alert-word'
                      ? '⚠ கவனிக்கவும் (Alert)'
                      : tooltip.sandhiDecision === 'migum'
                        ? 'வல்லினம் மிகும் (Sandhi +)'
                        : tooltip.sandhiDecision === 'migathu'
                          ? 'வல்லினம் மிகாது (No Sandhi)'
                          : 'இலக்கணப் பிழை (Grammar)'}
              </span>
            </div>
            <button 
              onClick={() => setTooltip(prev => ({ ...prev, visible: false }))}
              className="text-gray-400 hover:text-gray-600 rounded-full p-0.5 hover:bg-gray-100 transition-colors cursor-pointer border-0 shrink-0"
            >
              <X size={14} />
            </button>
          </div>

          {/* Details: Word + Next Word Context */}
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs text-slate-700 leading-snug sm:leading-relaxed font-semibold bg-slate-50 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg sm:rounded-xl border border-slate-100">
            <span className="text-slate-500">சொல்:</span>
            <span className="font-extrabold text-slate-900 font-serif">{tooltip.word}</span>
            {tooltip.posInfo?.nextWord && (
              <>
                <span className="text-slate-400">+</span>
                <span className="font-bold text-slate-700 font-serif">{tooltip.posInfo.nextWord}</span>
              </>
            )}
          </div>

          {/* Grammar Action Buttons */}
            <div className="flex flex-col gap-1.5 sm:gap-2.5">
              {tooltip.suggestion && (
                <div 
                  onClick={applyCorrection}
                  className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 p-2 sm:p-2.5 rounded-lg sm:rounded-xl border border-emerald-200 flex flex-col gap-0.5 sm:gap-1 cursor-pointer transition-all active:scale-95 group shadow-sm"
                  title="கிளிக் செய்து மாற்றவும் (Click to apply)"
                >
                  <div className="flex justify-between items-center">
                    <span className="text-[9px] sm:text-[10px] font-black text-emerald-600 uppercase tracking-widest">பரிந்துரை:</span>
                    <span className="text-[9px] sm:text-[10px] bg-emerald-600 text-white font-bold px-1.5 py-0.5 rounded-full opacity-90 group-hover:opacity-100 transition-opacity">மாற்றுக ↵</span>
                  </div>
                  <span className="text-xs sm:text-sm font-extrabold font-serif group-hover:text-emerald-950">{tooltip.suggestion}</span>
                </div>
              )}

              {/* Rich Grammatical Reasoning Cards */}
              {tooltip.detailedReasons && tooltip.detailedReasons.length > 0 ? (
                <div className="flex flex-col gap-1.5 sm:gap-2">
                  {tooltip.detailedReasons.map((exp, idx) => {
                    const pos1 = exp.word1Pos || tooltip.posInfo?.posLabelTamil;
                    const pos2 = exp.word2Pos || tooltip.posInfo?.nextPosLabelTamil;
                    const badgeStyle =
                      exp.category === 'மிகும்'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                        : exp.category === 'மிகா'
                          ? 'bg-amber-100 text-amber-800 border-amber-200'
                          : 'bg-indigo-100 text-indigo-800 border-indigo-200';

                    return (
                      <div key={`${exp.ruleId}-${idx}`} className="bg-slate-50/80 border border-slate-200/80 rounded-lg sm:rounded-xl p-2 sm:p-2.5 flex flex-col gap-1 sm:gap-1.5">
                        <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black text-slate-800 leading-snug truncate">
                            {exp.ruleTitle}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`text-[8px] sm:text-[9px] font-black px-1.5 py-0.5 rounded border ${badgeStyle}`}>
                              {exp.category}
                            </span>
                            {idx === 0 && (
                              <button
                                type="button"
                                onClick={() => setShowExplanation(prev => !prev)}
                                className="text-[9px] sm:text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded px-1.5 py-0.5 transition-colors cursor-pointer"
                              >
                                {showExplanation ? 'விளக்கம் ▴' : 'விளக்கம் ▾'}
                              </button>
                            )}
                          </div>
                        </div>

                        {showExplanation && (
                          <>
                            {(pos1 || pos2) && (
                              <div className="flex flex-wrap items-center gap-1 text-[9px] sm:text-[10px] font-bold pt-0.5">
                                {pos1 && (
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-indigo-700">
                                    {pos1}
                                  </span>
                                )}
                                {pos1 && pos2 && <span className="text-slate-400">+</span>}
                                {pos2 && (
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-violet-700">
                                    {pos2}
                                  </span>
                                )}
                              </div>
                            )}

                            <p className="text-[10px] sm:text-[11px] text-slate-600 leading-relaxed font-medium whitespace-pre-line">
                              {exp.explanation}
                            </p>

                            {exp.example && (
                              <div className="text-[9px] sm:text-[10px] text-slate-700 bg-white border border-slate-150 rounded-md sm:rounded-lg px-1.5 py-1 sm:px-2 font-semibold">
                                <span className="text-indigo-600 font-black">எ.கா: </span>
                                <span>{exp.example}</span>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : tooltip.reasons.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowExplanation(prev => !prev)}
                      className="text-[9px] sm:text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded px-1.5 py-0.5 transition-colors cursor-pointer"
                    >
                      {showExplanation ? 'விளக்கம் ▴' : 'விளக்கம் ▾'}
                    </button>
                  </div>
                  {showExplanation && (
                    <ul className="text-[10px] sm:text-[11px] text-slate-600 list-disc pl-4 space-y-0.5 sm:space-y-1 my-0.5 sm:my-1">
                      {tooltip.reasons.map((r, idx) => (
                        <li key={idx} dangerouslySetInnerHTML={{ __html: r }} />
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}

              <div className="flex items-center gap-1.5 sm:gap-2 pt-0.5">
                {tooltip.suggestion && (
                  <button
                    type="button"
                    onClick={applyCorrection}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] sm:text-xs py-1.5 sm:py-2 px-2.5 sm:px-3 rounded-lg sm:rounded-xl transition-all shadow-md shadow-emerald-100 flex items-center justify-center gap-1 active:scale-95 cursor-pointer border-0"
                  >
                    <Check size={13} /> திருத்தவும்
                  </button>
                )}
                <button
                  type="button"
                  onClick={skipGrammarError}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] sm:text-xs py-1.5 sm:py-2 px-2.5 sm:px-3 rounded-lg sm:rounded-xl transition-all flex items-center justify-center gap-1 active:scale-95 cursor-pointer border border-slate-200"
                >
                  தவிர் (Skip)
                </button>
              </div>
            </div>
          </div>
        </>,
        document.body
      )}

      {/* Unified Merged Suggestion & Word Prediction Dropdown List */}
      {wordPrediction.visible && (wordPrediction.items.length > 0 || wordPrediction.loading || wordPrediction.isSpellingError) && !tooltip.visible && mounted && document.body && createPortal(
        <div
          id="tamil-word-prediction-menu"
          onMouseDown={e => e.preventDefault()}
          className="fixed z-[9995] bg-white border border-slate-200 rounded-xl shadow-xl w-[250px] sm:w-[280px] max-w-[calc(100vw-16px)] overflow-hidden flex flex-col animate-scale-in"
          style={{ left: `${wordPrediction.x}px`, top: `${wordPrediction.y}px` }}
        >
          <div className="flex items-center justify-between px-2.5 py-1.5 bg-indigo-50/70 border-b border-indigo-100">
            <span className="text-[10px] font-black text-indigo-700 uppercase tracking-wider truncate">
              {wordPrediction.clickedWord ? `${wordPrediction.clickedWord} — பரிந்துரைகள்` : 'பரிந்துரை & சொல் கணிப்பு'}
            </span>
            <button
              type="button"
              onClick={() => setWordPrediction(prev => ({ ...prev, visible: false }))}
              className="text-slate-400 hover:text-slate-700 p-0.5 rounded-full hover:bg-white/70 transition-colors cursor-pointer border-0 bg-transparent shrink-0"
              aria-label="மூடு"
            >
              <X size={12} />
            </button>
          </div>
          {wordPrediction.loading ? (
            <div className="flex items-center gap-2 px-3 py-2.5 text-slate-400">
              <div className="w-3.5 h-3.5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin shrink-0" />
              <span className="text-[11px] font-bold">பொருந்தும் சொற்கள் தேடுகிறது...</span>
            </div>
          ) : wordPrediction.items.length > 0 ? (
            <div className="divide-y divide-slate-100 max-h-52 overflow-y-auto">
              {wordPrediction.items.map((item, idx) => (
                <button
                  key={`${item.word}-${idx}`}
                  type="button"
                  onClick={() => applyWordPrediction(item.word)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-white hover:bg-indigo-50/70 text-left transition-colors cursor-pointer border-0"
                >
                  <span
                    className="text-slate-900 font-bold truncate"
                    style={{ fontFamily: "'TAU-Paalai', 'TAU-Pallai', 'Inter', sans-serif", fontSize: '14px' }}
                  >
                    {item.word}
                  </span>
                  <span className="shrink-0 text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {item.percentage}%
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="px-3 py-2.5 text-[11px] text-slate-400 italic">
              பொருந்தும் பரிந்துரைகள் இல்லை
            </div>
          )}
          {wordPrediction.isSpellingError && wordPrediction.clickedWord && (
            <div className="border-t border-slate-100 p-1.5 bg-slate-50/70">
              <button
                type="button"
                onClick={() => addToDictionary(wordPrediction.clickedWord)}
                className="w-full bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[11px] py-1.5 px-2.5 rounded-lg transition-colors flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus size={12} /> அகராதியில் சேர்
              </button>
            </div>
          )}
        </div>,
        document.body
      )}

      {/* Real-time Error Check Animation Badge */}
      {isChecking && (
        <div className="absolute right-3 bottom-3 z-20 flex items-center gap-2 px-3.5 py-1.5 bg-slate-900/90 text-white text-xs font-bold rounded-full shadow-2xl animate-pulse pointer-events-none select-none border border-slate-700/60 backdrop-blur-md">
          <Sparkles size={14} className="animate-spin text-amber-300 shrink-0" />
          <span>பிழைத்திருத்தம் நடைபெறுகிறது...</span>
        </div>
      )}
    </div>
  );
});

export default GrammarHighlightEditor;
