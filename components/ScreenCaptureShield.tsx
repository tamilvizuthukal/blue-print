import React, { useEffect } from 'react';
import { User } from '../types';

interface ScreenCaptureShieldProps {
    user: User | null;
    showWatermark?: boolean;
}

const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable || Boolean(target.closest('[contenteditable="true"]'));
};

/**
 * Browser/PWA anti-screenshot and anti-screen-recording protection:
 * - Blocks in-browser `getDisplayMedia` screen capture
 * - Intercepts PrintScreen / OS snipping / macOS capture shortcuts
 * - Disables context menu and drag on protected content
 * - Displays a clear user-identifying deterrent watermark
 */
const ScreenCaptureShield: React.FC<ScreenCaptureShieldProps> = ({ user, showWatermark = false }) => {
    const isDev = (import.meta as any).env?.DEV;

    useEffect(() => {
        if (isDev) return;
        // 1. Block browser display-capture API (getDisplayMedia)
        try {
            const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
            if (mediaDevices && typeof mediaDevices.getDisplayMedia === 'function') {
                Object.defineProperty(mediaDevices, 'getDisplayMedia', {
                    configurable: true,
                    value: () => Promise.reject(new DOMException('Screen recording is disabled for this application.', 'NotAllowedError')),
                });
            }
        } catch {
            // Ignore read-only environments
        }

        const clearClipboard = () => {
            try {
                navigator.clipboard?.writeText?.('').catch(() => {});
            } catch {
                // Ignore clipboard permission errors
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            const key = e.key?.toLowerCase() || '';
            const isPrintScreen = e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44;
            const isWinSnip = (e.metaKey || e.ctrlKey) && e.shiftKey && key === 's';
            const isMacCapture = e.metaKey && e.shiftKey && ['3', '4', '5', '6'].includes(key);
            const isGameBarRecord = e.metaKey && (key === 'g' || (e.altKey && key === 'r'));

            if (isPrintScreen || isWinSnip || isMacCapture || isGameBarRecord) {
                e.preventDefault();
                e.stopPropagation();
                clearClipboard();
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
                e.preventDefault();
                clearClipboard();
            }
        };

        const handleContextMenu = (e: MouseEvent) => {
            if (!isEditableTarget(e.target)) {
                e.preventDefault();
            }
        };

        const handleDragStart = (e: DragEvent) => {
            if (!isEditableTarget(e.target)) {
                e.preventDefault();
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('keyup', handleKeyUp, true);
        document.addEventListener('contextmenu', handleContextMenu, true);
        document.addEventListener('dragstart', handleDragStart, true);

        return () => {
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('keyup', handleKeyUp, true);
            document.removeEventListener('contextmenu', handleContextMenu, true);
            document.removeEventListener('dragstart', handleDragStart, true);
        };
    }, [isDev]);

    if (isDev || !showWatermark) return null;

    const watermarkText = user
        ? `${user.name || user.username}${user.pen ? ` · PEN:${user.pen}` : ''}`
        : '';

    if (!watermarkText) return null;

    return (
        <div
            aria-hidden="true"
            className="fixed inset-0 z-[9990] pointer-events-none select-none overflow-hidden no-print"
            style={{ opacity: 0.22 }}
        >
            <div
                className="w-[200%] h-[200%] -ml-[50%] -mt-[50%] flex flex-wrap items-center justify-center gap-24"
                style={{ transform: 'rotate(-24deg)' }}
            >
                {Array.from({ length: 24 }, (_, idx) => (
                    <span
                        key={idx}
                        className="text-sm sm:text-base font-extrabold tracking-widest text-slate-950 dark:text-slate-100 whitespace-nowrap"
                    >
                        {watermarkText}
                    </span>
                ))}
            </div>
        </div>
    );
};

export default ScreenCaptureShield;
