
import React, { useState, useEffect, useMemo } from 'react';
import Swal from 'sweetalert2';
import {
    Trash2, Plus, Edit2, Eye, EyeOff, Shield, ShieldOff, X, Search, Users
} from 'lucide-react';
import {
    User, Role
} from '../types';
import {
    getUsers, saveUsers, deleteUser
} from '../services/db';

import { TableRowSkeleton } from './LoadingSkeleton';

const AdminUserManager = () => {
    const [userList, setUserList] = useState<User[]>([]);
    const [loading, setLoading] = useState(true);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [editingUser, setEditingUser] = useState<User | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [roleFilter, setRoleFilter] = useState<'ALL' | 'USER' | 'ADMIN'>('ALL');
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'blocked'>('ALL');
    const [formData, setFormData] = useState<Partial<User>>({
        username: '',
        password: '',
        name: '',
        email: '',
        pen: '',
        schoolName: '',
        schoolCode: '',
        basicPay: 0,
        role: Role.USER,
        status: 'active'
    });

    useEffect(() => {
        setLoading(true);
        getUsers().then(users => {
            setUserList(users);
            setLoading(false);
        }).catch(err => {
            console.error("Fetch users error:", err);
            setLoading(false);
        });
    }, []);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!formData.username || !formData.name || !formData.role) {
            return Swal.fire("Required", "Please fill required fields", "warning");
        }

        let userToSave: User;
        if (editingUser) {
            const updateData = { ...formData };
            if (!updateData.password || updateData.password.trim() === '') {
                delete updateData.password;
            }
            userToSave = { ...editingUser, ...updateData } as User;
        } else {
            if (userList.find(u => u.username === formData.username)) {
                return Swal.fire("Error", "Username already exists", "error");
            }
            if (!formData.password) {
                return Swal.fire("Required", "Password is required for new users", "warning");
            }
            userToSave = {
                ...formData as User,
                id: Math.random().toString(36).substr(2, 9),
                status: formData.status || 'active'
            };
        }

        saveUsers([userToSave]).then(() => {
            Swal.fire({
                title: "Success!",
                text: editingUser 
                    ? "User updated successfully!" 
                    : "User created successfully!",
                icon: "success",
                confirmButtonColor: "#2563eb"
            });
            getUsers().then(setUserList);
            setIsFormOpen(false);
            setEditingUser(null);
            setFormData({ username: '', password: '', name: '', email: '', pen: '', schoolName: '', schoolCode: '', basicPay: 0, role: Role.USER, status: 'active' });
        }).catch(err => {
            console.error("Save users error:", err);
            Swal.fire("Error", "Failed to save user.", "error");
            getUsers().then(setUserList);
        });
    };

    const handleEdit = (user: User) => {
        setEditingUser(user);
        setFormData({ ...user, password: '', status: user.status || 'active' });
        setIsFormOpen(true);
    };

    const toggleStatus = (user: User) => {
        const newStatus: 'active' | 'blocked' = user.status === 'blocked' ? 'active' : 'blocked';
        const updatedUser = { ...user, status: newStatus };
        
        saveUsers([updatedUser]).then(() => {
            Swal.fire({
                title: "Updated!",
                text: `User is now ${newStatus}.`,
                icon: "success",
                timer: 1500,
                showConfirmButton: false
            });
            getUsers().then(setUserList);
        }).catch(err => {
            console.error("Toggle status error:", err);
            Swal.fire("Error", "Failed to update status.", "error");
        });
    };

    const handleDelete = (id: string) => {
        Swal.fire({
            title: "Are you sure?",
            text: "You won't be able to revert this!",
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#d33",
            cancelButtonColor: "#3085d6",
            confirmButtonText: "Yes, delete it!",
            cancelButtonText: "Cancel"
        }).then((result) => {
            if (result.isConfirmed) {
                deleteUser(id).then(() => {
                    Swal.fire({
                        title: "Deleted!",
                        text: "User has been removed from system.",
                        icon: "success",
                        confirmButtonColor: "#2563eb"
                    });
                    getUsers().then(setUserList);
                }).catch(err => {
                    console.error("Delete user error:", err);
                    Swal.fire("Error", "Failed to delete user.", "error");
                    getUsers().then(setUserList);
                });
            }
        });
    };

    const filteredUsers = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return userList.filter(u => {
            if (roleFilter === 'USER' && u.role !== Role.USER) return false;
            if (roleFilter === 'ADMIN' && u.role !== Role.ADMIN && u.role !== Role.WEBMASTER) return false;
            const st = u.status || 'active';
            if (statusFilter !== 'ALL' && st !== statusFilter) return false;
            if (!q) return true;
            return (
                (u.name || '').toLowerCase().includes(q) ||
                (u.username || '').toLowerCase().includes(q) ||
                (u.email || '').toLowerCase().includes(q) ||
                (u.schoolName || '').toLowerCase().includes(q)
            );
        });
    }, [userList, searchTerm, roleFilter, statusFilter]);

    const activeCount = useMemo(() => userList.filter(u => (u.status || 'active') === 'active').length, [userList]);
    const blockedCount = useMemo(() => userList.filter(u => u.status === 'blocked').length, [userList]);

    return (
        <div className="space-y-4 sm:space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Native App Header */}
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-md shadow-indigo-100 shrink-0">
                            <Users size={21} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight truncate">User Management</h2>
                            <p className="text-[11px] sm:text-xs text-slate-500 font-medium truncate">Control access, roles & accounts</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setEditingUser(null);
                            setFormData({ username: '', password: '', name: '', email: '', pen: '', schoolName: '', schoolCode: '', basicPay: 0, role: Role.USER, status: 'active' });
                            setIsFormOpen(true);
                        }}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 sm:px-5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold shadow-sm shadow-indigo-100 transition-all flex items-center gap-1.5 active:scale-95 shrink-0 cursor-pointer"
                    >
                        <Plus size={17} />
                        <span>New User</span>
                    </button>
                </div>

                {/* Search + Filter Pills */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-2 border-t border-slate-100">
                    <div className="relative flex-1 min-w-0">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            placeholder="Search name, username, email, school..."
                            className="w-full h-10 pl-10 pr-4 rounded-2xl border border-slate-200 bg-slate-50/70 text-xs sm:text-sm font-semibold text-slate-800 focus:bg-white focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none transition-all"
                        />
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5 sm:pb-0">
                        <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-50 shrink-0">
                            {(['ALL', 'USER', 'ADMIN'] as const).map(r => (
                                <button
                                    key={r}
                                    type="button"
                                    onClick={() => setRoleFilter(r)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                                        roleFilter === r ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                                    }`}
                                >
                                    {r === 'ALL' ? `All (${userList.length})` : r === 'USER' ? 'Teachers' : 'Admins'}
                                </button>
                            ))}
                        </div>
                        <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-50 shrink-0">
                            {(['ALL', 'active', 'blocked'] as const).map(st => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setStatusFilter(st)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                                        statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                                    }`}
                                >
                                    {st === 'ALL' ? 'All Status' : st === 'active' ? `Active (${activeCount})` : `Blocked (${blockedCount})`}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {isFormOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 border border-gray-100 flex flex-col max-h-[90vh]">
                        <div className="p-6 sm:p-8 border-b border-gray-50 flex justify-between items-center bg-gray-50/30 shrink-0">
                            <div className="flex items-center gap-3">
                                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg ${editingUser ? 'bg-blue-600 text-white shadow-blue-100' : 'bg-green-600 text-white shadow-green-100'}`}>
                                    {editingUser ? <Edit2 size={24} /> : <Plus size={24} />}
                                </div>
                                <div>
                                    <h3 className="text-xl font-black text-gray-900 tracking-tight">
                                        {editingUser ? 'Edit User Details' : 'Configure New User'}
                                    </h3>
                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">
                                        {editingUser ? `Updating ID: ${editingUser.username}` : 'Create a fresh system account'}
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setIsFormOpen(false)}
                                className="w-10 h-10 flex items-center justify-center bg-red-50 hover:bg-red-100 rounded-2xl transition-all shadow-sm border border-red-100 group"
                            >
                                <X size={18} className="text-red-500 group-hover:scale-110 transition-transform" />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="p-6 sm:p-8 overflow-y-auto custom-scrollbar space-y-8">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Full Name *</label>
                                    <input
                                        className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-bold text-gray-700 shadow-sm"
                                        value={formData.name}
                                        onChange={e => setFormData({ ...formData, name: e.target.value })}
                                        required
                                        placeholder="Enter full name"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">PEN Number (Optional)</label>
                                    <input
                                        className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-bold text-blue-600 shadow-sm"
                                        value={formData.pen || ''}
                                        onChange={e => setFormData({ ...formData, pen: e.target.value })}
                                        placeholder="Enter PEN number"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Email Address</label>
                                    <input
                                        className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-medium text-gray-600 shadow-sm"
                                        type="email"
                                        value={formData.email || ''}
                                        onChange={e => setFormData({ ...formData, email: e.target.value })}
                                        placeholder="email@example.com"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">School Name</label>
                                    <input
                                        className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-bold text-gray-700 shadow-sm"
                                        value={formData.schoolName || ''}
                                        onChange={e => setFormData({ ...formData, schoolName: e.target.value })}
                                        placeholder="Enter school name"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">School Code</label>
                                    <input
                                        className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-bold text-gray-700 shadow-sm"
                                        value={formData.schoolCode || ''}
                                        onChange={e => setFormData({ ...formData, schoolCode: e.target.value })}
                                        placeholder="Enter school code"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Basic Pay</label>
                                    <input
                                        className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-bold text-gray-700 shadow-sm"
                                        type="number"
                                        value={formData.basicPay || ''}
                                        onChange={e => setFormData({ ...formData, basicPay: Number(e.target.value) })}
                                        placeholder="Enter basic pay"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Username *</label>
                                    <input
                                        className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-mono font-bold text-gray-700 disabled:opacity-50 shadow-sm"
                                        value={formData.username}
                                        onChange={e => setFormData({ ...formData, username: e.target.value })}
                                        required
                                        disabled={!!editingUser}
                                        placeholder="unique_username"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                                        Password {editingUser ? '(Empty to keep current)' : '*'}
                                    </label>
                                    <div className="relative">
                                        <input
                                            className="w-full text-sm border border-gray-100 rounded-2xl p-4 pr-12 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-mono shadow-sm"
                                            type={showPassword ? "text" : "password"}
                                            value={formData.password || ''}
                                            onChange={e => setFormData({ ...formData, password: e.target.value })}
                                            required={!editingUser}
                                            placeholder="••••••••"
                                        />
                                        <button
                                            type="button"
                                            className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-300 hover:text-blue-500 transition-colors"
                                            onClick={() => setShowPassword(!showPassword)}
                                        >
                                            {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                                        </button>
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Access Role *</label>
                                    <div className="relative">
                                        <select
                                            className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-bold text-gray-700 cursor-pointer appearance-none shadow-sm"
                                            value={formData.role}
                                            onChange={e => setFormData({ ...formData, role: e.target.value as Role })}
                                        >
                                            <option value={Role.ADMIN}>Administrator (Full Access)</option>
                                            <option value={Role.WEBMASTER}>Webmaster (Full Access)</option>
                                            <option value={Role.USER}>Standard User (Teacher)</option>
                                        </select>
                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                                            <Shield size={18} />
                                        </div>
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Account Status *</label>
                                    <div className="relative">
                                        <select
                                            className="w-full text-sm border border-gray-100 rounded-2xl p-4 bg-gray-50/50 focus:bg-white focus:ring-4 focus:ring-blue-50 focus:border-blue-200 outline-none transition-all font-bold text-gray-700 cursor-pointer appearance-none shadow-sm"
                                            value={formData.status}
                                            onChange={e => setFormData({ ...formData, status: e.target.value as 'active' | 'blocked' })}
                                        >
                                            <option value="active">Active (Full Access)</option>
                                            <option value="blocked">Blocked (No Access)</option>
                                        </select>
                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                                            <ShieldOff size={18} />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row justify-end items-center gap-4 pt-6 border-t border-gray-50 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsFormOpen(false)}
                                    className="w-full sm:w-auto px-8 py-3 text-gray-400 hover:text-gray-600 font-bold text-[11px] uppercase tracking-widest transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className={`w-full sm:w-auto px-12 py-4 rounded-2xl font-black text-[11px] uppercase tracking-[0.2em] shadow-xl transition-all active:scale-95 text-white ${editingUser ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-100' : 'bg-green-600 hover:bg-green-700 shadow-green-100'}`}
                                >
                                    {editingUser ? 'Update Profile' : 'Create Account'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <div className="ap-card overflow-hidden">
                {loading ? (
                    <div className="p-6">
                        <TableRowSkeleton columns={5} rows={8} />
                    </div>
                ) : (
                    <>
                        {/* Desktop Table View */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50/50 border-b border-gray-50">
                                        <th className="p-5 font-black text-[10px] text-gray-400 uppercase tracking-widest">User Details</th>
                                        <th className="p-5 font-black text-[10px] text-gray-400 uppercase tracking-widest">Username</th>
                                        <th className="p-5 font-black text-[10px] text-gray-400 uppercase tracking-widest">Role</th>
                                        <th className="p-5 font-black text-[10px] text-gray-400 uppercase tracking-widest text-center">Status</th>
                                        <th className="p-5 font-black text-[10px] text-gray-400 uppercase tracking-widest text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {filteredUsers.map(u => (
                                        <tr key={u.id} className="hover:bg-blue-50/30 transition-colors group">
                                            <td className="p-4">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 flex items-center justify-center text-white font-bold text-sm shadow-xs shrink-0">
                                                        {(u.name || 'U').charAt(0).toUpperCase()}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="font-bold text-slate-900 text-sm truncate">{u.name}</div>
                                                        <div className="text-[11px] text-slate-400 font-medium truncate">{u.email || u.schoolName || 'No email'}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="p-4 text-slate-700 font-mono text-xs font-bold">{u.username}</td>
                                            <td className="p-4">
                                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${(u.role === Role.ADMIN || u.role === Role.WEBMASTER) ? 'bg-purple-100 text-purple-700' : 'bg-emerald-100 text-emerald-700'}`}>
                                                    {u.role}
                                                </span>
                                            </td>
                                            <td className="p-4 text-center">
                                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${u.status === 'blocked' ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}`}>
                                                    {u.status || 'active'}
                                                </span>
                                            </td>
                                            <td className="p-4">
                                                <div className="flex justify-end gap-1.5">
                                                    {u.username !== 'admin' && (
                                                        <button 
                                                            onClick={() => toggleStatus(u)} 
                                                            className={`p-2 rounded-xl transition-all cursor-pointer ${u.status === 'blocked' ? 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100' : 'text-amber-600 bg-amber-50 hover:bg-amber-100'}`} 
                                                            title={u.status === 'blocked' ? "Activate User" : "Block User"}
                                                        >
                                                            {u.status === 'blocked' ? <Shield size={16} /> : <ShieldOff size={16} />}
                                                        </button>
                                                    )}
                                                    <button onClick={() => handleEdit(u)} className="p-2 text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-xl transition-all cursor-pointer" title="Edit User">
                                                        <Edit2 size={16} />
                                                    </button>
                                                    {u.username !== 'admin' && (
                                                        <button onClick={() => handleDelete(u.id)} className="p-2 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl transition-all cursor-pointer" title="Delete User">
                                                            <Trash2 size={16} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile Native App Card List */}
                        <div className="md:hidden divide-y divide-slate-100">
                            {filteredUsers.map(u => (
                                <div key={u.id} className="p-3.5 flex items-center justify-between gap-3 active:bg-slate-50 transition-colors">
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 flex items-center justify-center text-white font-black text-base shadow-xs shrink-0">
                                            {(u.name || 'U').charAt(0).toUpperCase()}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="font-extrabold text-slate-900 text-sm truncate">{u.name}</span>
                                                <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase ${(u.role === Role.ADMIN || u.role === Role.WEBMASTER) ? 'bg-purple-100 text-purple-700' : 'bg-emerald-100 text-emerald-700'}`}>
                                                    {u.role}
                                                </span>
                                                {u.status === 'blocked' && (
                                                    <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase bg-rose-100 text-rose-700">
                                                        Blocked
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                                @{u.username}{u.email ? ` · ${u.email}` : ''}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {u.username !== 'admin' && (
                                            <button 
                                                onClick={() => toggleStatus(u)} 
                                                className={`w-9 h-9 flex items-center justify-center rounded-xl active:scale-95 transition ${u.status === 'blocked' ? 'text-emerald-600 bg-emerald-50' : 'text-amber-600 bg-amber-50'}`}
                                                aria-label={u.status === 'blocked' ? "Activate User" : "Block User"}
                                            >
                                                {u.status === 'blocked' ? <Shield size={16} /> : <ShieldOff size={16} />}
                                            </button>
                                        )}
                                        <button onClick={() => handleEdit(u)} className="w-9 h-9 flex items-center justify-center text-blue-600 bg-blue-50 rounded-xl active:scale-95 transition" aria-label="Edit User">
                                            <Edit2 size={16} />
                                        </button>
                                        {u.username !== 'admin' && (
                                            <button onClick={() => handleDelete(u.id)} className="w-9 h-9 flex items-center justify-center text-rose-600 bg-rose-50 rounded-xl active:scale-95 transition" aria-label="Delete User">
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </div>

            {!loading && filteredUsers.length === 0 && !isFormOpen && (
                <div className="py-14 text-center ap-card border-dashed border-2 flex flex-col items-center gap-2">
                    <p className="text-slate-400 text-sm font-semibold">No matching users found.</p>
                </div>
            )}
        </div>
    );
};

export default AdminUserManager;
