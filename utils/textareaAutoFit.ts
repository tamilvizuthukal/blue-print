const pendingTextareas = new Set<HTMLTextAreaElement>();
let rafId: number | null = null;

function flushTextareaBatch() {
  rafId = null;
  if (pendingTextareas.size === 0) return;
  const targets = Array.from(pendingTextareas).filter((ta) => ta.isConnected);
  pendingTextareas.clear();
  if (targets.length === 0) return;

  // Phase 1: batch all height resets
  for (const ta of targets) {
    ta.style.height = 'auto';
  }

  // Phase 2: single layout read across all queued textareas
  const measurements = targets.map((ta) => {
    const borders = Math.max(0, ta.offsetHeight - ta.clientHeight);
    return { ta, nextHeight: `${ta.scrollHeight + borders}px` };
  });

  // Phase 3: batch all height writes
  for (const { ta, nextHeight } of measurements) {
    if (ta.style.height !== nextHeight) {
      ta.style.height = nextHeight;
    }
  }
}

export function scheduleTextareaFit(textarea: HTMLTextAreaElement | null | undefined): void {
  if (!textarea) return;
  pendingTextareas.add(textarea);
  if (rafId === null && typeof window !== 'undefined') {
    rafId = window.requestAnimationFrame(flushTextareaBatch);
  }
}

export function scheduleAllTextareasFit(root: HTMLElement | null | undefined): void {
  if (!root) return;
  root.querySelectorAll('textarea').forEach((ta) => pendingTextareas.add(ta));
  if (pendingTextareas.size > 0 && rafId === null && typeof window !== 'undefined') {
    rafId = window.requestAnimationFrame(flushTextareaBatch);
  }
}
