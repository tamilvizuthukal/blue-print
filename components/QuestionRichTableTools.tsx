import React, { useEffect, useState } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, Columns, Grid,
  Merge, Palette, Plus, Rows, SlidersHorizontal, Split, Trash2, X
} from 'lucide-react';

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function uploadQuestionImage(file: Blob, filename = 'question-image.png'): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  try {
    const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    const apiUrl = isLocal ? 'http://localhost:5001/api' : `${window.location.origin}/api`;
    const token = localStorage.getItem('blueprint_token');
    const res = await fetch(`${apiUrl}/upload-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ dataUrl, filename })
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.url) return String(json.url);
    }
  } catch {
    // Fallback to dataUrl if upload endpoint is unreachable
  }
  return dataUrl;
}

export function insertNodeAtEditorCursor(root: HTMLDivElement, node: Node, savedRange?: Range | null) {
  const sel = window.getSelection();
  let range: Range | null = null;
  if (savedRange && root.contains(savedRange.commonAncestorContainer)) {
    range = savedRange.cloneRange();
  } else if (sel && sel.rangeCount > 0 && root.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    range = sel.getRangeAt(0).cloneRange();
  }
  root.focus();
  if (range && sel) {
    range.deleteContents();
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    root.appendChild(node);
  }
}

export function insertTableOnNextLine(root: HTMLDivElement, table: HTMLTableElement, savedRange?: Range | null) {
  const hasExistingContent =
    (root.textContent || '').replace(/\u00a0/g, ' ').trim().length > 0 ||
    !!root.querySelector('img, table, ul, ol');

  if (!hasExistingContent) {
    root.innerHTML = '';
    root.appendChild(table);
    return;
  }

  let range: Range | null = null;
  if (savedRange && root.contains(savedRange.commonAncestorContainer)) {
    range = savedRange.cloneRange();
  }

  let atVeryStart = false;
  if (range) {
    const preRange = document.createRange();
    preRange.selectNodeContents(root);
    preRange.setEnd(range.startContainer, range.startOffset);
    atVeryStart =
      preRange.toString().replace(/\u00a0/g, ' ').trim().length === 0 &&
      !preRange.cloneContents().querySelector('img, table');
  }

  if (!range || atVeryStart) {
    const lastChild = root.lastChild;
    if (lastChild && lastChild.nodeType === Node.TEXT_NODE && (lastChild.textContent || '').trim()) {
      root.appendChild(document.createElement('br'));
    }
    root.appendChild(table);
    return;
  }

  range.deleteContents();
  const container = range.startContainer;
  if (container.nodeType === Node.TEXT_NODE) {
    const textBefore = (container.textContent || '').slice(0, range.startOffset);
    if (textBefore.trim().length > 0) {
      const br = document.createElement('br');
      range.insertNode(br);
      range.setStartAfter(br);
      range.collapse(true);
    }
  } else if (container === root && range.startOffset > 0) {
    const prevNode = root.childNodes[range.startOffset - 1];
    if (prevNode && prevNode.nodeType === Node.TEXT_NODE && (prevNode.textContent || '').trim()) {
      const br = document.createElement('br');
      range.insertNode(br);
      range.setStartAfter(br);
      range.collapse(true);
    }
  }
  range.insertNode(table);
}

export function createHtmlTable(rows: number, cols: number): HTMLTableElement {
  const safeRows = Math.max(1, Math.min(20, rows));
  const safeCols = Math.max(1, Math.min(12, cols));
  const table = document.createElement('table');
  table.style.borderCollapse = 'collapse';
  table.style.width = '100%';
  table.style.margin = '6px 0';
  const tbody = document.createElement('tbody');
  for (let r = 0; r < safeRows; r++) {
    const tr = document.createElement('tr');
    for (let c = 0; c < safeCols; c++) {
      const td = document.createElement('td');
      td.style.border = '1px solid #334155';
      td.style.padding = '6px 8px';
      td.style.verticalAlign = 'top';
      td.innerHTML = '<br>';
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

export function createImageElement(src: string, alt = 'question-image'): HTMLImageElement {
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.style.maxWidth = '100%';
  img.style.height = 'auto';
  img.style.display = 'inline-block';
  img.style.margin = '4px 0';
  return img;
}

function buildTableGrid(table: HTMLTableElement): (HTMLTableCellElement | null)[][] {
  const rows = Array.from(table.rows);
  const grid: (HTMLTableCellElement | null)[][] = rows.map(() => []);
  rows.forEach((tr, r) => {
    let c = 0;
    Array.from(tr.cells).forEach(cell => {
      while (grid[r][c]) c++;
      const rs = cell.rowSpan || 1;
      const cs = cell.colSpan || 1;
      for (let dr = 0; dr < rs; dr++) {
        if (!grid[r + dr]) grid[r + dr] = [];
        for (let dc = 0; dc < cs; dc++) {
          grid[r + dr][c + dc] = cell;
        }
      }
      c += cs;
    });
  });
  return grid;
}

function findCellCoords(grid: (HTMLTableCellElement | null)[][], target: HTMLTableCellElement): { r: number; c: number } | null {
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < (grid[r]?.length || 0); c++) {
      if (grid[r][c] === target) return { r, c };
    }
  }
  return null;
}

function makeDefaultCell(reference?: HTMLTableCellElement): HTMLTableCellElement {
  const td = document.createElement('td');
  td.style.border = reference?.style.border || '1px solid #334155';
  td.style.padding = reference?.style.padding || '6px 8px';
  td.style.verticalAlign = reference?.style.verticalAlign || 'top';
  td.innerHTML = '<br>';
  return td;
}

function allTableCells(table: HTMLTableElement): HTMLTableCellElement[] {
  return Array.from(table.querySelectorAll('td, th')) as HTMLTableCellElement[];
}

export const tableActions = {
  addRow(table: HTMLTableElement, cell: HTMLTableCellElement, position: 'above' | 'below') {
    const tr = cell.parentElement as HTMLTableRowElement | null;
    if (!tr) return;
    const grid = buildTableGrid(table);
    const colCount = Math.max(1, ...grid.map(row => row.length));
    const newRow = document.createElement('tr');
    for (let i = 0; i < colCount; i++) newRow.appendChild(makeDefaultCell(cell));
    if (position === 'above') tr.parentElement?.insertBefore(newRow, tr);
    else tr.parentElement?.insertBefore(newRow, tr.nextSibling);
  },
  deleteRow(table: HTMLTableElement, cell: HTMLTableCellElement): boolean {
    const tr = cell.parentElement as HTMLTableRowElement | null;
    if (!tr) return false;
    if (table.rows.length <= 1) {
      table.remove();
      return true;
    }
    tr.remove();
    return false;
  },
  addColumn(table: HTMLTableElement, cell: HTMLTableCellElement, position: 'left' | 'right') {
    const grid = buildTableGrid(table);
    const coords = findCellCoords(grid, cell);
    if (!coords) return;
    const targetCol = position === 'left' ? coords.c : coords.c + (cell.colSpan || 1);
    Array.from(table.rows).forEach((tr, r) => {
      const newTd = makeDefaultCell(cell);
      const refCell = grid[r]?.[targetCol] || null;
      if (refCell && refCell.parentElement === tr) tr.insertBefore(newTd, refCell);
      else tr.appendChild(newTd);
    });
  },
  deleteColumn(table: HTMLTableElement, cell: HTMLTableCellElement): boolean {
    const grid = buildTableGrid(table);
    const coords = findCellCoords(grid, cell);
    if (!coords) return false;
    const maxCols = Math.max(0, ...grid.map(row => row.length));
    if (maxCols <= 1) {
      table.remove();
      return true;
    }
    const seen = new Set<HTMLTableCellElement>();
    for (let r = 0; r < grid.length; r++) {
      const target = grid[r]?.[coords.c];
      if (!target || seen.has(target)) continue;
      seen.add(target);
      if ((target.colSpan || 1) > 1) target.colSpan = target.colSpan - 1;
      else target.remove();
    }
    return false;
  },
  mergeRight(cell: HTMLTableCellElement) {
    const next = cell.nextElementSibling as HTMLTableCellElement | null;
    if (!next || (next.rowSpan || 1) !== (cell.rowSpan || 1)) return;
    const nextHtml = next.innerHTML === '<br>' ? '' : next.innerHTML;
    if (nextHtml) cell.innerHTML = (cell.innerHTML === '<br>' ? '' : cell.innerHTML + ' ') + nextHtml;
    cell.colSpan = (cell.colSpan || 1) + (next.colSpan || 1);
    next.remove();
  },
  mergeDown(table: HTMLTableElement, cell: HTMLTableCellElement) {
    const grid = buildTableGrid(table);
    const coords = findCellCoords(grid, cell);
    if (!coords) return;
    const below = grid[coords.r + (cell.rowSpan || 1)]?.[coords.c];
    if (!below || below === cell || (below.colSpan || 1) !== (cell.colSpan || 1)) return;
    const belowHtml = below.innerHTML === '<br>' ? '' : below.innerHTML;
    if (belowHtml) cell.innerHTML = (cell.innerHTML === '<br>' ? '' : cell.innerHTML + '<br>') + belowHtml;
    cell.rowSpan = (cell.rowSpan || 1) + (below.rowSpan || 1);
    below.remove();
  },
  unmergeCell(table: HTMLTableElement, cell: HTMLTableCellElement) {
    const cs = cell.colSpan || 1;
    const rs = cell.rowSpan || 1;
    if (cs <= 1 && rs <= 1) return;
    const grid = buildTableGrid(table);
    const coords = findCellCoords(grid, cell);
    if (!coords) return;
    cell.colSpan = 1;
    cell.rowSpan = 1;
    const currentRow = cell.parentElement as HTMLTableRowElement;
    for (let dc = 1; dc < cs; dc++) currentRow.insertBefore(makeDefaultCell(cell), cell.nextSibling);
    for (let dr = 1; dr < rs; dr++) {
      const tr = table.rows[coords.r + dr];
      if (!tr) continue;
      const insertBeforeCell = grid[coords.r + dr]?.[coords.c + cs] || null;
      for (let dc = 0; dc < cs; dc++) {
        const newTd = makeDefaultCell(cell);
        if (insertBeforeCell && insertBeforeCell.parentElement === tr) tr.insertBefore(newTd, insertBeforeCell);
        else tr.appendChild(newTd);
      }
    }
  },
  toggleHeaderRow(cell: HTMLTableCellElement) {
    const tr = cell.parentElement as HTMLTableRowElement | null;
    if (!tr) return;
    const cells = Array.from(tr.cells);
    const isHeader = cells.every(c => c.style.fontWeight === '700' || c.style.fontWeight === 'bold');
    cells.forEach(c => {
      c.style.fontWeight = isHeader ? '400' : '700';
      c.style.backgroundColor = isHeader ? '' : '#f1f5f9';
    });
  }
};

interface TableInsertModalProps {
  onInsert: (rows: number, cols: number) => void;
  onClose: () => void;
}

export const TableInsertModal: React.FC<TableInsertModalProps> = ({ onInsert, onClose }) => {
  const [rowsText, setRowsText] = useState('2');
  const [colsText, setColsText] = useState('3');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parsedRows = parseInt(rowsText, 10);
  const parsedCols = parseInt(colsText, 10);
  const isValid = Number.isFinite(parsedRows) && parsedRows >= 1 && Number.isFinite(parsedCols) && parsedCols >= 1;

  const handleInsert = () => {
    if (!isValid) return;
    onInsert(Math.max(1, Math.min(20, parsedRows)), Math.max(1, Math.min(12, parsedCols)));
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#fff', borderRadius: 14, width: '100%', maxWidth: 340,
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)', border: '1px solid #e2e8f0', overflow: 'hidden'
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
          <strong style={{ fontSize: 13, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Grid size={15} color="#2563eb" /> Insert Table
          </strong>
          <button type="button" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b' }}><X size={16} /></button>
        </div>
        <div style={{ padding: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#334155' }}>
            Rows
            <input
              type="text"
              inputMode="numeric"
              value={rowsText}
              placeholder="1 - 20"
              onChange={e => setRowsText(e.target.value.replace(/[^0-9]/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleInsert(); } }}
              style={{ height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#334155' }}>
            Columns
            <input
              type="text"
              inputMode="numeric"
              value={colsText}
              placeholder="1 - 12"
              onChange={e => setColsText(e.target.value.replace(/[^0-9]/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleInsert(); } }}
              style={{ height: 34, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </label>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '10px 16px', borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
          <button type="button" onClick={onClose} style={{ padding: '6px 12px', fontSize: 12, borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', cursor: 'pointer' }}>Cancel</button>
          <button type="button" disabled={!isValid} onClick={handleInsert} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 14px', fontSize: 12, fontWeight: 700, borderRadius: 8, border: 'none', background: isValid ? '#2563eb' : '#94a3b8', color: '#fff', cursor: isValid ? 'pointer' : 'not-allowed' }}><Plus size={14} /> Insert</button>
        </div>
      </div>
    </div>
  );
};

interface TableContextMenuProps {
  x: number;
  y: number;
  table: HTMLTableElement;
  cell: HTMLTableCellElement;
  onSync: () => void;
  onClose: () => void;
  onOpenProperties: () => void;
}

export const TableContextMenu: React.FC<TableContextMenuProps> = ({
  x, y, table, cell, onSync, onClose, onOpenProperties
}) => {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const left = Math.min(x, window.innerWidth - 235);
  const top = Math.min(y, window.innerHeight - 360);

  const itemStyle: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '6px 12px',
    fontSize: 12, fontWeight: 500, color: '#1e293b', background: 'transparent',
    border: 'none', textAlign: 'left', cursor: 'pointer'
  };
  const sepStyle: React.CSSProperties = { height: 1, background: '#e2e8f0', margin: '4px 0' };

  const run = (fn: () => void) => {
    fn();
    onSync();
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed', left: Math.max(8, left), top: Math.max(8, top), zIndex: 9998,
        width: 225, background: '#fff', borderRadius: 10, border: '1px solid #cbd5e1',
        boxShadow: '0 12px 32px rgba(15, 23, 42, 0.2)', padding: '5px 0'
      }}
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.preventDefault()}
    >
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.addRow(table, cell, 'above'))}><Rows size={13} color="#2563eb" /> Insert Row Above</button>
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.addRow(table, cell, 'below'))}><Rows size={13} color="#2563eb" /> Insert Row Below</button>
      <button type="button" style={{ ...itemStyle, color: '#b91c1c' }} onClick={() => run(() => { tableActions.deleteRow(table, cell); })}><Trash2 size={13} /> Delete Row</button>
      <div style={sepStyle} />
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.addColumn(table, cell, 'left'))}><Columns size={13} color="#2563eb" /> Insert Column Left</button>
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.addColumn(table, cell, 'right'))}><Columns size={13} color="#2563eb" /> Insert Column Right</button>
      <button type="button" style={{ ...itemStyle, color: '#b91c1c' }} onClick={() => run(() => { tableActions.deleteColumn(table, cell); })}><Trash2 size={13} /> Delete Column</button>
      <div style={sepStyle} />
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.mergeRight(cell))}><Merge size={13} color="#0f766e" /> Merge Right (→)</button>
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.mergeDown(table, cell))}><ArrowDownToLine size={13} color="#0f766e" /> Merge Down (↓)</button>
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.unmergeCell(table, cell))}><Split size={13} color="#0f766e" /> Unmerge Cell</button>
      <button type="button" style={itemStyle} onClick={() => run(() => tableActions.toggleHeaderRow(cell))}><Grid size={13} color="#475569" /> Toggle Header Row</button>
      <div style={sepStyle} />
      <button type="button" style={{ ...itemStyle, fontWeight: 700, color: '#1d4ed8' }} onClick={() => { onClose(); onOpenProperties(); }}>
        <SlidersHorizontal size={13} /> Table Properties...
      </button>
      <div style={sepStyle} />
      <button type="button" style={{ ...itemStyle, color: '#b91c1c', fontWeight: 600 }} onClick={() => run(() => { table.remove(); })}>
        <Trash2 size={13} /> Delete Table
      </button>
    </div>
  );
};

interface TablePropertiesModalProps {
  table: HTMLTableElement;
  cell: HTMLTableCellElement;
  onSync: () => void;
  onClose: () => void;
}

export const TablePropertiesModal: React.FC<TablePropertiesModalProps> = ({ table, cell, onSync, onClose }) => {
  const [borderScope, setBorderScope] = useState<'all' | 'cell'>('all');
  const [borderWidth, setBorderWidth] = useState<string>(() => cell.style.borderWidth || '1px');
  const [borderStyle, setBorderStyle] = useState<string>(() => cell.style.borderStyle || 'solid');
  const [borderColor, setBorderColor] = useState<string>('#334155');
  const [cellBg, setCellBg] = useState<string>('#ffffff');
  const [cellTextColor, setCellTextColor] = useState<string>('#242a37');
  const [cellPadding, setCellPadding] = useState<string>(() => {
    const p = parseInt(cell.style.padding || '6', 10);
    return Number.isFinite(p) ? String(p) : '6';
  });
  const [tableWidth, setTableWidth] = useState<string>(() => table.style.width || '100%');
  const [cellWidth, setCellWidth] = useState<string>(() => cell.style.width || '');
  const [cellHeight, setCellHeight] = useState<string>(() => cell.style.height || '');
  const [textAlign, setTextAlign] = useState<string>(() => cell.style.textAlign || 'left');
  const [verticalAlign, setVerticalAlign] = useState<string>(() => cell.style.verticalAlign || 'top');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const applyBorder = (w = borderWidth, s = borderStyle, c = borderColor, scope = borderScope) => {
    const value = s === 'none' || w === '0px' ? 'none' : `${w} ${s} ${c}`;
    const targets = scope === 'all' ? allTableCells(table) : [cell];
    targets.forEach(td => { td.style.border = value; });
    onSync();
  };

  const inputStyle: React.CSSProperties = {
    height: 32, padding: '0 8px', fontSize: 12, borderRadius: 8,
    border: '1px solid #cbd5e1', background: '#fff', color: '#1e293b', width: '100%'
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(15, 23, 42, 0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#fff', borderRadius: 14, width: '100%', maxWidth: 460, maxHeight: '90vh', overflowY: 'auto',
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.28)', border: '1px solid #e2e8f0'
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
          <strong style={{ fontSize: 13, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <SlidersHorizontal size={15} color="#2563eb" /> Table Properties
          </strong>
          <button type="button" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b' }}><X size={16} /></button>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, fontSize: 12 }}>
          {/* Borders */}
          <div style={{ padding: 10, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <div style={{ fontWeight: 700, color: '#334155', marginBottom: 8 }}>Borders</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8, alignItems: 'center' }}>
              <select style={inputStyle} value={borderScope} onChange={e => setBorderScope(e.target.value as 'all' | 'cell')}>
                <option value="all">All Cells</option>
                <option value="cell">This Cell</option>
              </select>
              <select style={inputStyle} value={borderStyle} onChange={e => { setBorderStyle(e.target.value); applyBorder(borderWidth, e.target.value, borderColor, borderScope); }}>
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
                <option value="dotted">Dotted</option>
                <option value="none">None</option>
              </select>
              <select style={inputStyle} value={borderWidth} onChange={e => { setBorderWidth(e.target.value); applyBorder(e.target.value, borderStyle, borderColor, borderScope); }}>
                <option value="0px">0px</option>
                <option value="1px">1px</option>
                <option value="2px">2px</option>
                <option value="3px">3px</option>
              </select>
              <input type="color" value={borderColor} onChange={e => { setBorderColor(e.target.value); applyBorder(borderWidth, borderStyle, e.target.value, borderScope); }} style={{ width: 32, height: 32, padding: 0, border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }} />
            </div>
          </div>

          {/* Colors */}
          <div style={{ padding: 10, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <div style={{ fontWeight: 700, color: '#334155', marginBottom: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Palette size={13} /> Colors</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>Cell Background</span>
                <input type="color" value={cellBg} onChange={e => { setCellBg(e.target.value); cell.style.backgroundColor = e.target.value; onSync(); }} style={{ width: 30, height: 28, padding: 0, border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }} />
              </label>
              <button type="button" onClick={() => { cell.style.backgroundColor = ''; onSync(); }} style={{ padding: '4px 10px', fontSize: 11, borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>Clear Bg</button>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>Text Color</span>
                <input type="color" value={cellTextColor} onChange={e => { setCellTextColor(e.target.value); cell.style.color = e.target.value; onSync(); }} style={{ width: 30, height: 28, padding: 0, border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }} />
              </label>
            </div>
          </div>

          {/* Padding & Sizes */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontWeight: 600, color: '#334155' }}>Cell Padding (px)</span>
              <input type="number" min={0} max={32} value={cellPadding} style={inputStyle} onChange={e => {
                const val = Math.max(0, Math.min(32, Number(e.target.value) || 0));
                setCellPadding(String(val));
                allTableCells(table).forEach(td => { td.style.padding = `${val}px`; });
                onSync();
              }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontWeight: 600, color: '#334155' }}>Table Width</span>
              <input type="text" value={tableWidth} placeholder="100% / 400px" style={inputStyle} onChange={e => {
                setTableWidth(e.target.value);
                table.style.width = e.target.value || 'auto';
                onSync();
              }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontWeight: 600, color: '#334155' }}>Cell Width</span>
              <input type="text" value={cellWidth} placeholder="auto / 120px" style={inputStyle} onChange={e => {
                setCellWidth(e.target.value);
                cell.style.width = e.target.value || '';
                if (e.target.value) table.style.tableLayout = 'fixed';
                onSync();
              }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontWeight: 600, color: '#334155' }}>Cell Height</span>
              <input type="text" value={cellHeight} placeholder="auto / 40px" style={inputStyle} onChange={e => {
                setCellHeight(e.target.value);
                cell.style.height = e.target.value || '';
                onSync();
              }} />
            </label>
          </div>

          {/* Alignment */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <div style={{ fontWeight: 600, color: '#334155', marginBottom: 4 }}>Horizontal Align</div>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['left', 'center', 'right'] as const).map(al => (
                  <button
                    key={al}
                    type="button"
                    onClick={() => { setTextAlign(al); cell.style.textAlign = al; onSync(); }}
                    style={{
                      flex: 1, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      borderRadius: 8, border: '1px solid', cursor: 'pointer',
                      borderColor: textAlign === al ? '#2563eb' : '#cbd5e1',
                      background: textAlign === al ? '#eff6ff' : '#fff',
                      color: textAlign === al ? '#1d4ed8' : '#334155'
                    }}
                  >
                    {al === 'left' ? <AlignLeft size={14} /> : al === 'center' ? <AlignCenter size={14} /> : <AlignRight size={14} />}
                  </button>
                ))}
              </div>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontWeight: 600, color: '#334155' }}>Vertical Align</span>
              <select style={inputStyle} value={verticalAlign} onChange={e => { setVerticalAlign(e.target.value); cell.style.verticalAlign = e.target.value; onSync(); }}>
                <option value="top">Top</option>
                <option value="middle">Middle</option>
                <option value="bottom">Bottom</option>
              </select>
            </label>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '10px 16px', borderTop: '1px solid #e2e8f0', background: '#f8fafc' }}>
          <button type="button" onClick={onClose} style={{ padding: '6px 16px', fontSize: 12, fontWeight: 700, borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer' }}>Done</button>
        </div>
      </div>
    </div>
  );
};

interface ImageToolbarPanelProps {
  img: HTMLImageElement;
  onSync: () => void;
  onCloseImage: () => void;
}

export const ImageToolbarPanel: React.FC<ImageToolbarPanelProps> = ({ img, onSync, onCloseImage }) => {
  const [widthVal, setWidthVal] = useState<string>(() => img.style.width || '');
  const [wrapMode, setWrapMode] = useState<string>(() => img.getAttribute('data-wrap') || 'inline');
  const [alignMode, setAlignMode] = useState<string>(() => img.getAttribute('data-align') || 'left');

  const btnStyle: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 3, padding: '3px 7px',
    fontSize: 11, fontWeight: 600, borderRadius: 6, border: '1px solid #cbd5e1',
    background: '#fff', color: '#1e293b', cursor: 'pointer'
  };
  const activeBtnStyle: React.CSSProperties = {
    ...btnStyle,
    background: '#eff6ff',
    borderColor: '#3b82f6',
    color: '#1d4ed8'
  };

  const setWidth = (w: string) => {
    setWidthVal(w);
    img.style.width = w;
    img.style.height = 'auto';
    onSync();
  };

  const applyAlignAndWrap = (nextAlign: string, nextWrap: string) => {
    setAlignMode(nextAlign);
    setWrapMode(nextWrap);
    img.setAttribute('data-align', nextAlign);
    img.setAttribute('data-wrap', nextWrap);
    img.style.float = 'none';
    img.style.clear = 'none';
    img.style.verticalAlign = 'middle';

    if (nextWrap === 'inline') {
      img.style.display = 'inline-block';
      img.style.margin = '4px';
    } else if (nextWrap === 'square') {
      img.style.display = 'block';
      if (nextAlign === 'right') {
        img.style.float = 'right';
        img.style.margin = '4px 0 6px 12px';
      } else {
        img.style.float = 'left';
        img.style.margin = '4px 12px 6px 0';
      }
    } else if (nextWrap === 'tight') {
      img.style.display = 'block';
      if (nextAlign === 'right') {
        img.style.float = 'right';
        img.style.margin = '2px 0 2px 6px';
      } else {
        img.style.float = 'left';
        img.style.margin = '2px 6px 2px 0';
      }
    } else if (nextWrap === 'top-bottom') {
      img.style.display = 'block';
      img.style.clear = 'both';
      if (nextAlign === 'center') img.style.margin = '8px auto';
      else if (nextAlign === 'right') img.style.margin = '8px 0 8px auto';
      else img.style.margin = '8px auto 8px 0';
    } else if (nextWrap === 'through') {
      img.style.display = 'block';
      if (nextAlign === 'right') {
        img.style.float = 'right';
        img.style.margin = '0 0 4px 8px';
      } else {
        img.style.float = 'left';
        img.style.margin = '0 8px 4px 0';
      }
    }
    onSync();
  };

  return (
    <div
      style={{
        display: 'flex', flexWrap: 'wrap', gap: 6, padding: '6px 10px',
        background: '#f8fafc', borderTop: '1px solid #e2e8f0', borderBottom: '1px solid #e2e8f0',
        fontSize: 11, alignItems: 'center'
      }}
      onMouseDown={e => {
        if ((e.target as HTMLElement).tagName !== 'INPUT' && (e.target as HTMLElement).tagName !== 'SELECT') e.preventDefault();
      }}
    >
      <span style={{ fontWeight: 700, color: '#475569' }}>பட அளவு:</span>
      {['25%', '50%', '75%', '100%'].map(pct => (
        <button key={pct} type="button" style={btnStyle} onClick={() => setWidth(pct)}>{pct}</button>
      ))}
      <input
        type="text"
        value={widthVal}
        placeholder="எ.கா. 220px"
        style={{ height: 24, width: 74, padding: '0 6px', fontSize: 11, borderRadius: 6, border: '1px solid #cbd5e1' }}
        onChange={e => setWidth(e.target.value)}
      />

      <span style={{ fontWeight: 700, color: '#475569', marginLeft: 4 }}>அலைன்:</span>
      <button type="button" style={alignMode === 'left' ? activeBtnStyle : btnStyle} onClick={() => applyAlignAndWrap('left', wrapMode === 'inline' ? 'top-bottom' : wrapMode)} title="இடது"><AlignLeft size={12} /> இடது</button>
      <button type="button" style={alignMode === 'center' ? activeBtnStyle : btnStyle} onClick={() => applyAlignAndWrap('center', 'top-bottom')} title="நடு"><AlignCenter size={12} /> நடு</button>
      <button type="button" style={alignMode === 'right' ? activeBtnStyle : btnStyle} onClick={() => applyAlignAndWrap('right', wrapMode === 'inline' ? 'top-bottom' : wrapMode)} title="வலது"><AlignRight size={12} /> வலது</button>

      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
        <span style={{ fontWeight: 700, color: '#475569' }}>Wrap Text:</span>
        <select
          value={wrapMode}
          onChange={e => applyAlignAndWrap(alignMode, e.target.value)}
          style={{ height: 24, padding: '0 6px', fontSize: 11, borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', color: '#1e293b' }}
        >
          <option value="inline">In Line with Text</option>
          <option value="square">Square (உரை சுற்றி)</option>
          <option value="tight">Tight (நெருக்கமாக)</option>
          <option value="through">Through (உரை ஊடே)</option>
          <option value="top-bottom">Top &amp; Bottom (மேல் / கீழ்)</option>
        </select>
      </label>

      <button
        type="button"
        style={{ ...btnStyle, color: '#b91c1c', borderColor: '#fca5a5', background: '#fef2f2' }}
        onClick={() => { img.remove(); onCloseImage(); onSync(); }}
      >
        <Trash2 size={12} /> படம் நீக்கு
      </button>
    </div>
  );
};
