import { useEffect } from 'react';

const KEYBOARD_HEIGHT_THRESHOLD = 110;

const isEditableElement = (el: Element | null): el is HTMLElement => {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    const nonTextTypes = new Set([
      'checkbox',
      'radio',
      'button',
      'submit',
      'reset',
      'file',
      'range',
      'color',
      'hidden',
      'image',
    ]);
    return !nonTextTypes.has(type) && !el.readOnly && !el.disabled;
  }
  return false;
};

/**
 * Tracks the mobile virtual keyboard via window.visualViewport and updates
 * root CSS variables (--vv-height, --vv-offset-top) plus the `tm-keyboard-open`
 * class on <html> so fixed headers stay pinned and scrollable content remains
 * reachable all the way to the last element while the keyboard is open.
 */
export const useVisualViewport = () => {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const root = document.documentElement;
    const vv = window.visualViewport;
    let baselineHeight = window.innerHeight;
    let rafId: number | null = null;
    let focusScrollTimer: number | null = null;

    const applyViewport = () => {
      rafId = null;
      const vvHeight = vv ? vv.height : window.innerHeight;
      const vvOffsetTop = vv ? Math.max(0, vv.offsetTop) : 0;
      const activeEditable = isEditableElement(document.activeElement);

      if (!activeEditable && window.innerHeight > baselineHeight) {
        baselineHeight = window.innerHeight;
      }

      const shrunkFromWindow = window.innerHeight - vvHeight > KEYBOARD_HEIGHT_THRESHOLD;
      const shrunkFromBaseline = activeEditable && baselineHeight - vvHeight > KEYBOARD_HEIGHT_THRESHOLD;
      const isKeyboardOpen = shrunkFromWindow || shrunkFromBaseline;

      if (isKeyboardOpen) {
        root.style.setProperty('--vv-height', `${Math.round(vvHeight)}px`);
        root.style.setProperty('--vv-offset-top', `${Math.round(vvOffsetTop)}px`);
        root.classList.add('tm-keyboard-open');
      } else {
        root.classList.remove('tm-keyboard-open');
        root.style.removeProperty('--vv-height');
        root.style.removeProperty('--vv-offset-top');
        if (!activeEditable) {
          baselineHeight = window.innerHeight;
        }
      }
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyViewport);
    };

    const handleOrientationChange = () => {
      baselineHeight = window.innerHeight;
      window.setTimeout(() => {
        baselineHeight = Math.max(baselineHeight, window.innerHeight);
        scheduleUpdate();
      }, 250);
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!isEditableElement(target)) return;
      scheduleUpdate();

      if (focusScrollTimer !== null) {
        window.clearTimeout(focusScrollTimer);
      }
      focusScrollTimer = window.setTimeout(() => {
        focusScrollTimer = null;
        applyViewport();
        if (document.activeElement !== target) return;
        const vvHeight = vv ? vv.height : window.innerHeight;
        const rect = target.getBoundingClientRect();
        if (rect.bottom > vvHeight - 16 || rect.top < 64) {
          target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      }, 280);
    };

    const handleFocusOut = () => {
      if (focusScrollTimer !== null) {
        window.clearTimeout(focusScrollTimer);
        focusScrollTimer = null;
      }
      window.setTimeout(scheduleUpdate, 120);
    };

    applyViewport();

    vv?.addEventListener('resize', scheduleUpdate);
    vv?.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('orientationchange', handleOrientationChange);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (focusScrollTimer !== null) window.clearTimeout(focusScrollTimer);
      vv?.removeEventListener('resize', scheduleUpdate);
      vv?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('orientationchange', handleOrientationChange);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      root.classList.remove('tm-keyboard-open');
      root.style.removeProperty('--vv-height');
      root.style.removeProperty('--vv-offset-top');
    };
  }, []);
};
