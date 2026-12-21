import React, { useState, useEffect } from 'react';
import { UserCircle, Lock, Eye, EyeOff, Sparkles, Loader2 } from 'lucide-react';
import { User } from '../types';
import { login, getPublicSettings } from '../services/db';

let cachedPublicSpellCheckEnabled: boolean | null = null;

const Login = ({ onLogin, onSpellCheckClick }: { onLogin: (user: User) => void; onSpellCheckClick: () => void }) => {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');
    const [isLoggingIn, setIsLoggingIn] = useState(false);
    const [enableSpellCheck, setEnableSpellCheck] = useState(cachedPublicSpellCheckEnabled ?? false);
    const [publicSettingsLoaded, setPublicSettingsLoaded] = useState(cachedPublicSpellCheckEnabled !== null);

    useEffect(() => {
        let active = true;
        getPublicSettings().then(res => {
            if (!active) return;
            if (res && typeof res.enablePublicSpellCheck === 'boolean') {
                cachedPublicSpellCheckEnabled = res.enablePublicSpellCheck;
                setEnableSpellCheck(res.enablePublicSpellCheck);
            }
        }).catch(() => {}).finally(() => {
            if (active) setPublicSettingsLoaded(true);
        });
        return () => { active = false; };
    }, []);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isLoggingIn) return;
        setError('');
        setIsLoggingIn(true);
        try {
            const result = await login(username, password);
            if (result.success && result.user) {
                if (result.user.status === 'blocked') {
                    setError('Your account is blocked. Please contact the administrator.');
                } else {
                    onLogin(result.user);
                }
            } else {
                setError(result.error || 'Invalid credentials');
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Database connection failed.');
        } finally {
            setIsLoggingIn(false);
        }
    };

    const handleSpellCheck = (e: React.SyntheticEvent) => {
        e.preventDefault();
        onSpellCheckClick();
    };

    return (
        <div className="min-h-screen w-full flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50/50 to-slate-100 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 p-4 sm:p-6 relative overflow-hidden transition-colors">
            {/* Top Navigation Bar with Spell Check button */}
            {publicSettingsLoaded && enableSpellCheck && (
                <div className="w-full max-w-5xl flex justify-end items-center p-3 sm:p-6 absolute top-0 left-0 right-0 z-20 mx-auto pointer-events-none">
                    <button
                        type="button"
                        onClick={handleSpellCheck}
                        onTouchEnd={handleSpellCheck}
                        className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/90 dark:bg-slate-800/90 hover:bg-white dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 shadow-sm hover:shadow-md transition-all cursor-pointer font-bold text-xs active:scale-95 touch-manipulation select-none backdrop-blur-md pointer-events-auto"
                        aria-label="Open Spell Check"
                    >
                        <Sparkles size={14} className="text-indigo-500 dark:text-indigo-400 shrink-0" />
                        <span>Spell Check</span>
                    </button>
                </div>
            )}

            {/* Main Login Card Form Container */}
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-6 sm:p-8 md:p-10 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-md border border-white/80 dark:border-slate-800 z-10 my-auto">
                <div className="text-center mb-6 sm:mb-8">
                    <div className="w-20 h-20 sm:w-24 sm:h-24 bg-white dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-md overflow-hidden border border-gray-100 dark:border-slate-700 p-1">
                        <img src="/img/Logo_512.png" alt="Logo" className="w-full h-full object-cover rounded-xl" />
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black bg-clip-text text-transparent bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-indigo-400 tracking-tight">
                        Blueprint Generator
                    </h1>
                    <p className="text-xs sm:text-sm font-medium text-gray-500 dark:text-slate-400 mt-1">Quality Question Paper System</p>
                </div>

                {error && (
                    <div id="login-error" role="alert" className="bg-red-50 dark:bg-red-950/50 border-l-4 border-red-500 text-red-700 dark:text-red-300 p-3 mb-6 rounded-xl text-xs sm:text-sm font-semibold">
                        {error}
                    </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4 sm:space-y-6" autoComplete="on">
                    <div>
                        <label htmlFor="login-username" className="block text-xs sm:text-sm font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Username</label>
                        <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400 dark:text-slate-500">
                                <UserCircle size={18} />
                            </div>
                            <input
                                id="login-username"
                                name="username"
                                type="text"
                                autoComplete="username"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                placeholder="Enter username"
                                className="block w-full pl-10 pr-3 py-2.5 sm:py-3 rounded-xl border-gray-200 dark:border-slate-700 border bg-gray-50/50 dark:bg-slate-800/80 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-500 transition-all outline-none text-sm"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                aria-invalid={error ? true : undefined}
                                aria-describedby={error ? "login-error" : undefined}
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="login-password" className="block text-xs sm:text-sm font-semibold text-gray-700 dark:text-slate-300 mb-1.5">Password</label>
                        <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400 dark:text-slate-500">
                                <Lock size={18} />
                            </div>
                            <input
                                id="login-password"
                                name="password"
                                type={showPassword ? "text" : "password"}
                                autoComplete="current-password"
                                placeholder="Enter password"
                                className="block w-full pl-10 pr-12 py-2.5 sm:py-3 rounded-xl border-gray-200 dark:border-slate-700 border bg-gray-50/50 dark:bg-slate-800/80 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-500 transition-all outline-none text-sm"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                aria-invalid={error ? true : undefined}
                                aria-describedby={error ? "login-error" : undefined}
                            />
                            <button
                                type="button"
                                className="absolute inset-y-0 right-0 pr-4 flex items-center text-gray-400 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 rounded-lg transition-colors touch-manipulation"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label={showPassword ? "Hide password" : "Show password"}
                                aria-pressed={showPassword}
                                title={showPassword ? "Hide password" : "Show password"}
                            >
                                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                            </button>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={isLoggingIn}
                        className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-bold py-3 px-4 rounded-xl shadow-lg shadow-blue-200 dark:shadow-blue-950/50 hover:shadow-xl hover:scale-[1.01] transition-all text-sm active:scale-95 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed disabled:hover:scale-100"
                    >
                        {isLoggingIn ? (
                            <>
                                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                                <span>Logging in...</span>
                            </>
                        ) : (
                            'Login'
                        )}
                    </button>
                </form>
            </div>
        </div>
    );
};

export default Login;
