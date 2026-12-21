import React, { useEffect, useState } from 'react';
import { Download, Share, MoreVertical, X, Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
    readonly platforms: string[];
    readonly userChoice: Promise<{
        outcome: 'accepted' | 'dismissed';
        platform: string;
    }>;
    prompt(): Promise<void>;
}

const DISMISS_STORAGE_KEY = 'pwa_install_dismissed_until_v1';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const isMobileViewportNow = (): boolean => {
    if (typeof window === 'undefined') return false;
    return (
        (window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 900) ||
        window.innerWidth <= 1023
    );
};

// Capture early beforeinstallprompt only on mobile when custom banner will be shown
let earlyDeferredPrompt: BeforeInstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e) => {
        if (!isMobileViewportNow() || isStandaloneMode() || isDismissedRecently()) {
            return;
        }
        e.preventDefault();
        earlyDeferredPrompt = e as BeforeInstallPromptEvent;
    });
}

const isStandaloneMode = (): boolean => {
    if (typeof window === 'undefined') return false;
    return (
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
        document.referrer.startsWith('android-app://')
    );
};

const isIosDevice = (): boolean => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
};

const isDismissedRecently = (): boolean => {
    try {
        const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
        if (!raw) return false;
        const until = Number(raw);
        return Number.isFinite(until) && Date.now() < until;
    } catch {
        return false;
    }
};

interface MobileInstallPromptProps {
    isMobile: boolean;
}

const MobileInstallPrompt: React.FC<MobileInstallPromptProps> = ({ isMobile }) => {
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(earlyDeferredPrompt);
    const [visible, setVisible] = useState(false);
    const [installing, setInstalling] = useState(false);
    const [showManualSteps, setShowManualSteps] = useState(false);
    const ios = isIosDevice();

    useEffect(() => {
        if (!isMobile || isStandaloneMode() || isDismissedRecently()) {
            setVisible(false);
            return;
        }

        const handleBeforeInstallPrompt = (e: Event) => {
            e.preventDefault();
            const promptEvent = e as BeforeInstallPromptEvent;
            earlyDeferredPrompt = promptEvent;
            setDeferredPrompt(promptEvent);
            setVisible(true);
        };

        const handleAppInstalled = () => {
            earlyDeferredPrompt = null;
            setDeferredPrompt(null);
            setVisible(false);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.addEventListener('appinstalled', handleAppInstalled);

        const timer = window.setTimeout(() => {
            if (!isStandaloneMode() && !isDismissedRecently()) {
                setVisible(true);
            }
        }, 1200);

        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, [isMobile]);

    const handleDismiss = () => {
        setVisible(false);
        try {
            window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + DISMISS_COOLDOWN_MS));
        } catch {
            // Ignore storage errors
        }
    };

    const handleInstallClick = async () => {
        if (!deferredPrompt) {
            setShowManualSteps((prev) => !prev);
            return;
        }
        setInstalling(true);
        try {
            await deferredPrompt.prompt();
            const choice = await deferredPrompt.userChoice;
            if (choice.outcome === 'accepted') {
                earlyDeferredPrompt = null;
                setDeferredPrompt(null);
                setVisible(false);
            }
        } catch {
            setShowManualSteps(true);
        } finally {
            setInstalling(false);
        }
    };

    if (!isMobile || !visible || isStandaloneMode()) return null;

    return (
        <div
            role="dialog"
            aria-label="Install App Suggestion"
            className="fixed bottom-3 left-3 right-3 z-[9999] mx-auto max-w-md print:hidden"
            style={{ animation: 'mobileInstallSlideUp 0.3s ease-out forwards' }}
        >
            <style>{`
                @keyframes mobileInstallSlideUp {
                    from { opacity: 0; transform: translateY(20px); }
                    to { opacity: 1; transform: translateY(0); }
                }
            `}</style>

            <div className="rounded-2xl border border-indigo-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 p-3.5 shadow-2xl backdrop-blur-md">
                <div className="flex items-start gap-3">
                    <img
                        src="/img/Logo_512.png"
                        alt="Blueprint Generator"
                        className="h-12 w-12 shrink-0 rounded-xl border border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 object-contain p-1 shadow-sm"
                    />
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="truncate text-sm font-bold text-gray-900 dark:text-slate-100">
                                செயலியை நிறுவுக (Install App)
                            </h3>
                            <button
                                type="button"
                                onClick={handleDismiss}
                                aria-label="மூடு"
                                className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 dark:hover:bg-slate-800 hover:text-gray-600 dark:hover:text-slate-200"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-gray-600 dark:text-slate-300">
                            முகப்புத் திரையில் சேர்த்து ஆப் போல வேகமாகப் பயன்படுத்தவும்.
                        </p>
                    </div>
                </div>

                {(ios || showManualSteps || !deferredPrompt) && (
                    <div className="mt-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-2 text-xs text-indigo-900 dark:text-indigo-200">
                        {ios ? (
                            <div className="flex items-center gap-2">
                                <Share className="h-4 w-4 shrink-0 text-indigo-600" />
                                <span>
                                    கீழே உள்ள <strong>Share</strong> ஐகானை அழுத்தி{' '}
                                    <strong>&quot;Add to Home Screen&quot;</strong> என்பதைத் தேர்ந்தெடுக்கவும்.
                                </span>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <MoreVertical className="h-4 w-4 shrink-0 text-indigo-600" />
                                <span>
                                    உலாவி மெனுவில் (<strong>⋮</strong>) உள்ள{' '}
                                    <strong>&quot;Install app&quot;</strong> அல்லது{' '}
                                    <strong>&quot;Add to Home screen&quot;</strong> என்பதைத் தேர்ந்தெடுக்கவும்.
                                </span>
                            </div>
                        )}
                    </div>
                )}

                <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                        type="button"
                        onClick={handleDismiss}
                        className="rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-600 dark:text-slate-300 transition-colors hover:bg-gray-100 dark:hover:bg-slate-800"
                    >
                        பிறகு
                    </button>
                    {deferredPrompt ? (
                        <button
                            type="button"
                            onClick={handleInstallClick}
                            disabled={installing}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:opacity-60"
                        >
                            <Download className="h-3.5 w-3.5" />
                            {installing ? 'நிறுவப்படுகிறது...' : 'நிறுவு (Install)'}
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleDismiss}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700"
                        >
                            <Smartphone className="h-3.5 w-3.5" />
                            சரி (OK)
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default MobileInstallPrompt;
