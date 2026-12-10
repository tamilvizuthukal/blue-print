import React, { useState, useEffect } from 'react';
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
    screen: 'exams' | 'exam-home' | 'weightage' | 'blueprint' | 'questions' | 'reports' | 'analysis' | 'profile';
}

const App = () => {
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [initialized, setInitialized] = useState(false);
    const [initError, setInitError] = useState('');
    const [showSpellCheckPage, setShowSpellCheckPage] = useState(false);
    const checkCompactViewport = () =>
        typeof window !== 'undefined' && (window.innerWidth <= 1023 || window.matchMedia('(max-width: 1023px)').matches);
    const [isMobileViewport, setIsMobileViewport] = useState(checkCompactViewport);
    const [workspaceNav, setWorkspaceNav] = useState<TeacherWorkspaceNavState>({ blueprintId: null, screen: 'exams' });

    useEffect(() => {
        const media = window.matchMedia('(max-width: 1023px)');
        const update = () => setIsMobileViewport(checkCompactViewport());
        update();
        media.addEventListener?.('change', update);
        window.addEventListener('resize', update);
        window.addEventListener('orientationchange', update);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
        ro?.observe(document.documentElement);
        return () => {
            media.removeEventListener?.('change', update);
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
            <div id="initializing-app" className="min-h-screen flex items-center justify-center bg-gray-50">
                <div className="flex flex-col items-center gap-4">
                    <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent"></div>
                    <p className="text-gray-500 font-medium animate-pulse">Initializing Application...</p>
                </div>
            </div>
        );
    }

    if (initError) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
                <div className="w-full max-w-xl rounded-2xl border border-red-200 bg-white p-8 shadow-xl">
                    <h1 className="text-2xl font-bold text-gray-900">Database Connection Error</h1>
                    <p className="mt-3 text-sm text-gray-600">
                        The application could not load data from MongoDB. Seed or fallback data is disabled.
                    </p>
                    <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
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
        return <Login onLogin={handleLogin} onSpellCheckClick={() => setShowSpellCheckPage(true)} />;
    }

    // Role-based routing
    const path = window.location.pathname;
    if (path.startsWith('/print-view/')) {
        const id = path.split('/').pop() || '';
        return <div className="print-root"><PrintView id={id} /></div>;
    }

    // Teacher-only native mobile workspace. Desktop continues to use the untouched legacy dashboard.
    if (currentUser.role === Role.USER && isMobileViewport) {
        return (
            <>
                <ScreenCaptureShield user={currentUser} />
                <TeacherMobileApp user={currentUser} onLogout={handleLogout} onUpdateUser={handleLogin} workspaceNav={workspaceNav} onWorkspaceNavChange={setWorkspaceNav} />
            </>
        );
    }

    return (
        <div className="print-root">
            <ScreenCaptureShield user={currentUser} />
            {(currentUser.role === Role.ADMIN || currentUser.role === Role.WEBMASTER) ? (
                <AdminPortal user={currentUser} onLogout={handleLogout} />
            ) : (
                <UserDashboard user={currentUser} onLogout={handleLogout} onUpdateUser={handleLogin} workspaceNav={workspaceNav} onWorkspaceNavChange={setWorkspaceNav} />
            )}
        </div>
    );
};

export default App;
