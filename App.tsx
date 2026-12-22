import React, { useState, useEffect, useCallback } from 'react';
import { Role, User } from './types';
import { initDB, logout, validateSession, heartbeat } from './services/db';
import { RefreshCw } from 'lucide-react';
import Login from './components/Login';
import AdminPortal from './components/AdminPortal';
import UserDashboard from './components/UserDashboard';
import PrintView from './components/PrintView';
import PublicSpellCheckPage from './components/PublicSpellCheckPage';
import TeacherMobileApp from './components/TeacherMobileApp';
import ScreenCaptureShield from './components/ScreenCaptureShield';
import MobileInstallPrompt from './components/MobileInstallPrompt';
import { useVisualViewport } from './hooks/useVisualViewport';
import { applyTheme, getStoredTheme, THEME_STORAGE_KEY, ThemeMode } from './utils/theme';

const isTokenExpired = (token: string | null): boolean => {
    if (!token) return true;
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return true;
        const payload = JSON.parse(window.atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (typeof payload.exp !== 'number') return false;
        return Date.now() >= payload.exp * 1000;
    } catch {
        return true;
    }
};

/**
 * Main Application Component
 * Handles global authentication state and top-level routing between
 * Login, Admin Portal, and User Dashboard.
 */
export interface TeacherWorkspaceNavState {
    blueprintId: string | null;
    screen: 'exams' | 'exam-home' | 'weightage' | 'blueprint' | 'questions' | 'reports' | 'analysis' | 'share' | 'textbook' | 'profile';
}

const WORKSPACE_NAV_STORAGE_KEY = 'teacher_workspace_nav_v1';
const VALID_WORKSPACE_SCREENS = new Set<TeacherWorkspaceNavState['screen']>([
    'exams',
    'exam-home',
    'weightage',
    'blueprint',
    'questions',
    'reports',
    'analysis',
    'share',
    'textbook',
    'profile',
]);

const readStoredWorkspaceNav = (): TeacherWorkspaceNavState => {
    try {
        if (typeof window === 'undefined') return { blueprintId: null, screen: 'exams' };
        const raw = window.sessionStorage.getItem(WORKSPACE_NAV_STORAGE_KEY);
        if (!raw) return { blueprintId: null, screen: 'exams' };
        const parsed = JSON.parse(raw);
        if (
            parsed &&
            typeof parsed === 'object' &&
            (parsed.blueprintId === null || typeof parsed.blueprintId === 'string') &&
            typeof parsed.screen === 'string' &&
            VALID_WORKSPACE_SCREENS.has(parsed.screen as TeacherWorkspaceNavState['screen'])
        ) {
            return {
                blueprintId: parsed.blueprintId,
                screen: parsed.screen as TeacherWorkspaceNavState['screen'],
            };
        }
    } catch {
        // Ignore storage errors
    }
    return { blueprintId: null, screen: 'exams' };
};

const SPELL_CHECK_STORAGE_KEY = 'tv_public_spell_check_open';

const readInitialSpellCheckState = (): boolean => {
    try {
        if (typeof window === 'undefined') return false;
        return (
            window.location.hash === '#spell-check' ||
            window.location.pathname === '/spell-check' ||
            window.sessionStorage.getItem(SPELL_CHECK_STORAGE_KEY) === '1'
        );
    } catch {
        return false;
    }
};

const App = () => {
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [initialized, setInitialized] = useState(false);
    const [initError, setInitError] = useState('');
    const [showSpellCheckPage, setShowSpellCheckPage] = useState<boolean>(readInitialSpellCheckState);
    const checkCompactViewport = () =>
        typeof window !== 'undefined' &&
        ((window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) <= 900) ||
            window.innerWidth <= 1023);
    const [isMobileViewport, setIsMobileViewport] = useState(checkCompactViewport);
    const [workspaceNav, setWorkspaceNav] = useState<TeacherWorkspaceNavState>(readStoredWorkspaceNav);
    const [theme, setTheme] = useState<ThemeMode>(getStoredTheme);
    useVisualViewport();

    const isAdminUser = currentUser?.role === Role.ADMIN || currentUser?.role === Role.WEBMASTER;
    const effectiveTheme: ThemeMode = isAdminUser ? 'light' : theme;

    useEffect(() => {
        applyTheme(effectiveTheme, !isAdminUser);
    }, [effectiveTheme, isAdminUser]);

    useEffect(() => {
        const handleStorage = (e: StorageEvent) => {
            if (e.key === THEME_STORAGE_KEY) {
                setTheme(e.newValue === 'dark' ? 'dark' : 'light');
            }
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }, []);

    const toggleTheme = useCallback(() => {
        setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
    }, []);

    useEffect(() => {
        try {
            window.sessionStorage.setItem(WORKSPACE_NAV_STORAGE_KEY, JSON.stringify(workspaceNav));
        } catch {
            // Ignore storage errors
        }
    }, [workspaceNav]);

    useEffect(() => {
        try {
            if (showSpellCheckPage) {
                window.sessionStorage.setItem(SPELL_CHECK_STORAGE_KEY, '1');
                if (window.location.hash !== '#spell-check') {
                    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#spell-check`);
                }
            } else {
                window.sessionStorage.removeItem(SPELL_CHECK_STORAGE_KEY);
                if (window.location.hash === '#spell-check') {
                    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
                }
            }
        } catch {
            // Ignore storage/history errors
        }
    }, [showSpellCheckPage]);

    useEffect(() => {
        const media = window.matchMedia('(max-width: 1023px)');
        const pointerMedia = window.matchMedia('(pointer: coarse)');
        const update = () => setIsMobileViewport(checkCompactViewport());
        update();
        media.addEventListener?.('change', update);
        pointerMedia.addEventListener?.('change', update);
        window.addEventListener('resize', update);
        window.addEventListener('orientationchange', update);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
        ro?.observe(document.documentElement);
        return () => {
            media.removeEventListener?.('change', update);
            pointerMedia.removeEventListener?.('change', update);
            window.removeEventListener('resize', update);
            window.removeEventListener('orientationchange', update);
            ro?.disconnect();
        };
    }, []);

    const handleLogin = (user: User) => {
        setCurrentUser(user);
        localStorage.setItem('currentUser', JSON.stringify(user));
    };

    const handleLogout = () => {
        logout();
        setCurrentUser(null);
        setWorkspaceNav({ blueprintId: null, screen: 'exams' });
        try {
            window.sessionStorage.removeItem(WORKSPACE_NAV_STORAGE_KEY);
        } catch {
            // Ignore storage errors
        }
        localStorage.removeItem('currentUser');
    };

    // Handle unauthorized events globally
    useEffect(() => {
        const handleUnauthorized = () => {
            console.warn("Unauthorized event received, logging out...");
            handleLogout();
        };
        window.addEventListener('auth-unauthorized', handleUnauthorized);
        return () => window.removeEventListener('auth-unauthorized', handleUnauthorized);
    }, []);

    // Heartbeat to track live users
    useEffect(() => {
        if (!currentUser) return;

        // Send heartbeat immediately on mount/login
        heartbeat();

        const interval = setInterval(() => {
            heartbeat();
        }, 30000); // Every 30 seconds

        return () => clearInterval(interval);
    }, [currentUser]);

    // Initialize database connectivity and check for saved session
    useEffect(() => {
        const initializeApp = async () => {
            try {
                setInitError('');
                await initDB();
                const savedUser = localStorage.getItem('currentUser');
                const token = localStorage.getItem('blueprint_token');
                
                if (savedUser && token) {
                    if (isTokenExpired(token)) {
                        console.warn("Session token expired, logging out silently.");
                        handleLogout();
                    } else {
                        try {
                            const user = await validateSession();
                            setCurrentUser(user);
                            localStorage.setItem('currentUser', JSON.stringify(user));
                        } catch (authErr) {
                            console.warn("Session validation failed, logging out:", authErr);
                            handleLogout();
                        }
                    }
                } else if (savedUser || token) {
                    // Stale or incomplete session credentials
                    handleLogout();
                }
            } catch (err) {
                console.error("Application initialization failed:", err);
                setInitError(err instanceof Error ? err.message : 'Failed to connect to MongoDB.');
            } finally {
                setInitialized(true);
            }
        };
        initializeApp();
    }, []);

    // Splash screen while initializing DB connection
    if (!initialized) {
        return (
            <div id="initializing-app" className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-slate-950">
                <div className="flex flex-col items-center gap-4">
                    <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent"></div>
                    <p className="text-gray-500 dark:text-slate-300 font-medium animate-pulse">Initializing Application...</p>
                </div>
            </div>
        );
    }

    if (initError) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-slate-950 p-4">
                <div className="w-full max-w-xl rounded-2xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-slate-900 p-8 shadow-xl">
                    <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">Database Connection Error</h1>
                    <p className="mt-3 text-sm text-gray-600 dark:text-slate-300">
                        The application could not load data from MongoDB. Seed or fallback data is disabled.
                    </p>
                    <div className="mt-5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-700 dark:text-red-300">
                        {initError}
                    </div>
                    <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="mt-6 inline-flex items-center rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white transition-colors hover:bg-blue-700"
                    >
                        Retry
                    </button>
                </div>
            </div>
        );
    }

    // Unauthenticated view
    if (!currentUser) {
        // Handle Print View even if not logged in (Puppeteer will access it)
        const path = window.location.pathname;
        if (path.startsWith('/print-view/')) {
            const id = path.split('/').pop() || '';
            return <div className="print-root"><PrintView id={id} /></div>;
        }
        if (showSpellCheckPage) {
            return <PublicSpellCheckPage onClose={() => setShowSpellCheckPage(false)} />;
        }
        return (
            <>
                <Login onLogin={handleLogin} onSpellCheckClick={() => setShowSpellCheckPage(true)} />
                <MobileInstallPrompt isMobile={isMobileViewport} />
            </>
        );
    }

    // Role-based routing
    const path = window.location.pathname;
    if (path.startsWith('/print-view/')) {
        const id = path.split('/').pop() || '';
        return <div className="print-root"><PrintView id={id} /></div>;
    }

    const showWatermark = workspaceNav.screen === 'questions' || workspaceNav.screen === 'reports';

    // Teacher-only native mobile workspace. Desktop continues to use the untouched legacy dashboard.
    if (currentUser.role === Role.USER && isMobileViewport) {
        return (
            <>
                <ScreenCaptureShield user={currentUser} showWatermark={showWatermark} />
                <TeacherMobileApp user={currentUser} onLogout={handleLogout} onUpdateUser={handleLogin} workspaceNav={workspaceNav} onWorkspaceNavChange={setWorkspaceNav} theme={theme} onToggleTheme={toggleTheme} />
                <MobileInstallPrompt isMobile={isMobileViewport} />
            </>
        );
    }

    return (
        <div className="print-root">
            <ScreenCaptureShield user={currentUser} showWatermark={showWatermark} />
            {(currentUser.role === Role.ADMIN || currentUser.role === Role.WEBMASTER) ? (
                <AdminPortal user={currentUser} onLogout={handleLogout} />
            ) : (
                <UserDashboard user={currentUser} onLogout={handleLogout} onUpdateUser={handleLogin} workspaceNav={workspaceNav} onWorkspaceNavChange={setWorkspaceNav} theme={theme} onToggleTheme={toggleTheme} />
            )}
            <MobileInstallPrompt isMobile={isMobileViewport} />
        </div>
    );
};

export default App;
