import React, { useEffect, useState } from 'react';
import { ShieldAlert, Lock } from 'lucide-react';
import { User } from '../types';

interface ScreenCaptureShieldProps {
    user: User | null;
}

const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable || Boolean(target.closest('[contenteditable="true"]'));
};

/**
 * Multi-layer browser/PWA anti-screenshot and anti-screen-recording shield:
 * - Blocks in-browser `getDisplayMedia` screen capture
 * - Intercepts PrintScreen / OS snipping / macOS capture shortcuts
 * - Blanks the viewport on window blur or app-switcher hide (ignoring same-origin iframes)
 * - Disables context menu and drag on protected content
 * - Displays a subtle user-identifying deterrent watermark
 */
const ScreenCaptureShield: React.FC<ScreenCaptureShieldProps> = ({ user }) => {
    const isDev = import.meta.env.DEV;
    const [shielded, setShielded] = useState(false);
    const [reason, setReason] = useState<'focus' | 'capture'>('focus');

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

        let captureTimer: number | undefined;

        const triggerCaptureBlock = () => {
            setReason('capture');
            setShielded(true);
            try {
                navigator.clipboard?.writeText?.('').catch(() => {});
            } catch {
                // Ignore clipboard permission errors
            }
            window.clearTimeout(captureTimer);
            captureTimer = window.setTimeout(() => {
                if (document.hasFocus() && !document.hidden) {
                    setShielded(false);
                }
            }, 2200);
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
                triggerCaptureBlock();
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            if (e.key === 'PrintScreen' || e.code === 'PrintScreen' || e.keyCode === 44) {
                e.preventDefault();
                triggerCaptureBlock();
            }
        };

        const handleBlur = () => {
            // Do not black out when user interacts with an embedded preview iframe
            window.setTimeout(() => {
                if (document.activeElement?.tagName === 'IFRAME') return;
                if (!document.hasFocus()) {
                    setReason('focus');
                    setShielded(true);
                }
            }, 40);
        };

        const handleFocus = () => {
            if (!document.hidden) {
                setShielded(false);
            }
        };

        const handleVisibilityChange = () => {
            if (document.hidden) {
                setReason('focus');
                setShielded(true);
            } else if (document.hasFocus()) {
                setShielded(false);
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
        window.addEventListener('blur', handleBlur);
        window.addEventListener('focus', handleFocus);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        document.addEventListener('contextmenu', handleContextMenu, true);
        document.addEventListener('dragstart', handleDragStart, true);

        return () => {
            window.clearTimeout(captureTimer);
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('keyup', handleKeyUp, true);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('focus', handleFocus);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            document.removeEventListener('contextmenu', handleContextMenu, true);
            document.removeEventListener('dragstart', handleDragStart, true);
        };
    }, [isDev]);

    if (isDev) return null;

    const watermarkText = user
        ? `${user.name || user.username}${user.pen ? ` · PEN:${user.pen}` : ''}`
        : '';

    return (
        <>
            {watermarkText && (
                <div
                    aria-hidden="true"
                    className="fixed inset-0 z-[9990] pointer-events-none select-none overflow-hidden no-print"
                    style={{ opacity: 0.045 }}
                >
                    <div
                        className="w-[200%] h-[200%] -ml-[50%] -mt-[50%] flex flex-wrap items-center justify-center gap-24"
                        style={{ transform: 'rotate(-24deg)' }}
                    >
                        {Array.from({ length: 24 }, (_, idx) => (
                            <span
                                key={idx}
                                className="text-sm font-black tracking-widest text-slate-900 whitespace-nowrap"
                            >
                                {watermarkText}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {shielded && (
                <div
                    role="alertdialog"
                    aria-modal="true"
                    aria-label="Screen Protected"
                    className="fixed inset-0 z-[99999] bg-slate-950/95 backdrop-blur-2xl flex flex-col items-center justify-center p-6 text-center text-white select-none no-print"
                >
                    <div className="h-16 w-16 rounded-2xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center mb-4">
                        {reason === 'capture' ? (
                            <ShieldAlert size={32} className="text-rose-400" />
                        ) : (
                            <Lock size={30} className="text-indigo-300" />
                        )}
                    </div>
                    <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
                        {reason === 'capture'
                            ? 'Screenshot & Screen Recording Blocked'
                            : 'பாதுகாக்கப்பட்ட திரை (Screen Protected)'}
                    </h2>
                    <p className="mt-2 max-w-sm text-xs sm:text-sm text-slate-300 leading-relaxed">
                        {reason === 'capture'
                            ? 'இந்த வினாத்தாள் செயலியில் ஸ்கிரின்ஷாட் மற்றும் திரைப் பதிவு (Screen Recording) அனுமதிக்கப்படவில்லை.'
                            : 'பாதுகாப்பு காரணங்களுக்காக இந்தத் திரை மறைக்கப்பட்டுள்ளது. தொடர செயலியைத் தேர்வு செய்யவும்.'}
                    </p>
                    <button
                        type="button"
                        onClick={() => setShielded(false)}
                        className="mt-5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 px-5 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
                    >
                        தொடரவும் (Resume)
                    </button>
                </div>
            )}
        </>
    );
};

export default ScreenCaptureShield;
