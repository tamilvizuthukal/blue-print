import { useCallback, useRef, useState } from 'react';

export const MAX_HISTORY_STEPS = 50;

/**
 * Tracks up to `maxSteps` (default 50) undo/redo snapshots for rich-text
 * question and answer editors, while distinguishing internal edits from
 * external prop resets (e.g. switching questions).
 */
export function useUndoRedoHistory(initialValue: string, maxSteps = MAX_HISTORY_STEPS) {
  const pastRef = useRef<string[]>([]);
  const presentRef = useRef<string>(initialValue);
  const futureRef = useRef<string[]>([]);
  const [, setVersion] = useState(0);

  const bump = () => setVersion((v) => v + 1);

  const push = useCallback(
    (nextValue: string) => {
      if (nextValue === presentRef.current) return;
      const nextPast = [...pastRef.current, presentRef.current];
      if (nextPast.length > maxSteps) {
        nextPast.splice(0, nextPast.length - maxSteps);
      }
      pastRef.current = nextPast;
      presentRef.current = nextValue;
      futureRef.current = [];
      bump();
    },
    [maxSteps]
  );

  const syncExternal = useCallback((nextValue: string) => {
    if (nextValue === presentRef.current) return;
    pastRef.current = [];
    presentRef.current = nextValue;
    futureRef.current = [];
    bump();
  }, []);

  const undo = useCallback((): string | null => {
    if (pastRef.current.length === 0) return null;
    const previous = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [presentRef.current, ...futureRef.current].slice(0, maxSteps);
    presentRef.current = previous;
    bump();
    return previous;
  }, [maxSteps]);

  const redo = useCallback((): string | null => {
    if (futureRef.current.length === 0) return null;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    const nextPast = [...pastRef.current, presentRef.current];
    if (nextPast.length > maxSteps) {
      nextPast.splice(0, nextPast.length - maxSteps);
    }
    pastRef.current = nextPast;
    presentRef.current = next;
    bump();
    return next;
  }, [maxSteps]);

  return {
    push,
    syncExternal,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
  };
}
