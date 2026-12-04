import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth, validatePasswordStrengthClient } from '../context/AuthContext';

interface PermissionCatalogItem {
  key: string;
  label: string;
  group: string;
}

interface TeamRoleRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  isActive: boolean;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

interface TeamMemberRow {
  id: string;
  email: string;
  fullName: string;
  role: string;
  teamRoleId: string | null;
  department: string;
  phone: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export function TeamRolesPanel() {
  const { adminFetch, adminUser, showToast, systemStatus } = useAuth();
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<PermissionCatalogItem[]>([]);
  const [rolesList, setRolesList] = useState<TeamRoleRow[]>([]);
  const [membersList, setMembersList] = useState<TeamMemberRow[]>([]);

  // Role modal (create or edit)
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<TeamRoleRow | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const [rolePermissions, setRolePermissions] = useState<string[]>([]);
  const [roleIsActive, setRoleIsActive] = useState(true);
  const [savingRole, setSavingRole] = useState(false);

  // Member modal (create or edit)
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMemberRow | null>(null);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberDepartment, setMemberDepartment] = useState('Operations');
  const [memberRoleId, setMemberRoleId] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [memberShowPwd, setMemberShowPwd] = useState(false);
  const [memberIsActive, setMemberIsActive] = useState(true);
  const [savingMember, setSavingMember] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'role' | 'member';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch('/api/admin/team-roles');
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast(d.error || 'Unable to load team roles.', 'error');
        return;
      }
      const d = await res.json();
      setCatalog(Array.isArray(d.permissionCatalog) ? d.permissionCatalog : []);
      setRolesList(Array.isArray(d.roles) ? d.roles : []);
      setMembersList(Array.isArray(d.members) ? d.members : []);
    } catch {
      showToast('Network error loading team roles.', 'error');
    } finally {
      setLoading(false);
    }
  }, [adminFetch, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const groupedCatalog = useMemo(() => {
    const groups = new Map<string, PermissionCatalogItem[]>();
    for (const item of catalog) {
      const list = groups.get(item.group) || [];
      list.push(item);
      groups.set(item.group, list);
    }
    return Array.from(groups.entries());
  }, [catalog]);

  const roleLookup = useMemo(() => {
    const map = new Map<string, TeamRoleRow>();
    for (const r of rolesList) {
      map.set(r.id, r);
      map.set(r.slug, r);
    }
    return map;
  }, [rolesList]);

  const openCreateRole = () => {
    setEditingRole(null);
    setRoleName('');
    setRoleDescription('');
    setRolePermissions(['dashboard']);
    setRoleIsActive(true);
    setRoleModalOpen(true);
  };

  const openEditRole = (role: TeamRoleRow) => {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDescription(role.description);
    setRolePermissions([...role.permissions]);
    setRoleIsActive(role.isActive);
    setRoleModalOpen(true);
  };

  const togglePermission = (permKey: string) => {
    setRolePermissions((prev) =>
      prev.includes(permKey) ? prev.filter((p) => p !== permKey) : [...prev, permKey]
    );
  };

  const toggleGroupPermissions = (items: PermissionCatalogItem[]) => {
    const keys = items.map((i) => i.key);
    const allSelected = keys.every((k) => rolePermissions.includes(k));
    if (allSelected) {
      setRolePermissions((prev) => prev.filter((k) => !keys.includes(k)));
    } else {
      setRolePermissions((prev) => Array.from(new Set([...prev, ...keys])));
    }
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roleName.trim().length < 2) {
      showToast('Role Name must contain at least 2 characters.', 'error');
      return;
    }
    if (rolePermissions.length === 0) {
      showToast('Select at least one permission module for this team role.', 'error');
      return;
    }

    setSavingRole(true);
    try {
      const url = editingRole ? `/api/admin/team-roles/${editingRole.id}` : '/api/admin/team-roles';
      const method = editingRole ? 'PATCH' : 'POST';
      const res = await adminFetch(url, {
        method,
        body: JSON.stringify({
          name: roleName.trim(),
          description: roleDescription.trim(),
          permissions: rolePermissions,
          isActive: roleIsActive,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not save team role.', 'error');
        return;
      }
      showToast(editingRole ? 'Team role updated.' : 'New team role created.', 'success');
      setRoleModalOpen(false);
      await loadData();
    } finally {
      setSavingRole(false);
    }
  };

  const openCreateMember = () => {
    setEditingMember(null);
    setMemberName('');
    setMemberEmail('');
    setMemberPhone('');
    setMemberDepartment('Operations');
    const defaultRole = rolesList.find((r) => r.slug !== 'super_admin' && r.isActive) || rolesList[0];
    setMemberRoleId(defaultRole?.id || '');
    setMemberPassword('');
    setMemberShowPwd(false);
    setMemberIsActive(true);
    setMemberModalOpen(true);
  };

  const openEditMember = (member: TeamMemberRow) => {
    setEditingMember(member);
    setMemberName(member.fullName);
    setMemberEmail(member.email);
    setMemberPhone(member.phone || '');
    setMemberDepartment(member.department || 'Operations');
    const matched = roleLookup.get(member.teamRoleId || member.role);
    setMemberRoleId(matched?.id || '');
    setMemberPassword('');
    setMemberShowPwd(false);
    setMemberIsActive(member.isActive);
    setMemberModalOpen(true);
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (memberName.trim().length < 2) {
      showToast('Full Name is required.', 'error');
      return;
    }
    if (!editingMember && memberPassword.trim()) {
      const pwdCheck = validatePasswordStrengthClient(memberPassword);
      if (!pwdCheck.ok) {
        showToast(pwdCheck.error || 'Please use a strong password.', 'error');
        return;
      }
    }

    setSavingMember(true);
    try {
      const url = editingMember
        ? `/api/admin/team-members/${editingMember.id}`
        : '/api/admin/team-members';
      const method = editingMember ? 'PATCH' : 'POST';
      const payload: Record<string, unknown> = {
        fullName: memberName.trim(),
        phone: memberPhone.trim(),
        department: memberDepartment.trim(),
        teamRoleId: memberRoleId,
        isActive: memberIsActive,
      };
      if (!editingMember) {
        payload.email = memberEmail.trim().toLowerCase();
        if (memberPassword.trim()) {
          payload.password = memberPassword;
        }
      }

      const res = await adminFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not save team member.', 'error');
        return;
      }
      showToast(
        editingMember ? 'Team member updated.' : 'Team role assigned and member activated.',
        'success'
      );
      setMemberModalOpen(false);
      await loadData();
    } finally {
      setSavingMember(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const url =
        deleteTarget.kind === 'role'
          ? `/api/admin/team-roles/${deleteTarget.id}`
          : `/api/admin/team-members/${deleteTarget.id}`;
      const res = await adminFetch(url, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Delete failed.', 'error');
        return;
      }
      showToast(
        deleteTarget.kind === 'role' ? 'Team role deleted.' : 'Team member removed.',
        'success'
      );
      setDeleteTarget(null);
      await loadData();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Header & Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 uppercase tracking-wider">
            <KeyRound className="w-4 h-4" />
            Role-Based Team Access Control
          </div>
          <h2 className="text-lg font-bold text-[#14213D] mt-1">
            Team Roles &amp; Staff Accounts ({rolesList.length} Roles · {membersList.length} Members)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Create custom team roles with granular module permissions and assign them to registered Supabase Auth staff accounts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateRole}
            className="h-10 px-4 rounded-xl bg-[#14213D] hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Team Role
          </button>
          <button
            type="button"
            onClick={openCreateMember}
            className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Add Team Member
          </button>
        </div>
      </div>

      {/* Team Roles Grid */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#20A66A]" />
          Configured Team Roles
        </h3>
        {loading && rolesList.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-600" />
            Loading team roles...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rolesList.map((role) => {
              const hasAll = role.permissions.includes('all') || role.slug === 'super_admin';
              return (
                <div
                  key={role.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-[#14213D]">{role.name}</h4>
                          {role.isSystem ? (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                              System Root Role
                            </span>
                          ) : (
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${
                                role.isActive
                                  ? 'bg-blue-50 border-blue-200 text-blue-800'
                                  : 'bg-slate-100 border-slate-200 text-slate-600'
                              }`}
                            >
                              {role.isActive ? 'Active' : 'Inactive'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          {role.description || 'Custom team access policy.'}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg whitespace-nowrap">
                        {role.memberCount} {role.memberCount === 1 ? 'member' : 'members'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {hasAll ? (
                        <span className="px-2.5 py-1 rounded-lg bg-[#14213D] text-white text-[11px] font-semibold">
                          Full Unrestricted Access (All Modules)
                        </span>
                      ) : (
                        role.permissions.map((perm) => {
                          const found = catalog.find((c) => c.key === perm);
                          return (
                            <span
                              key={perm}
                              className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-medium"
                            >
                              {found?.label || perm}
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {!role.isSystem && (
                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => openEditRole(role)}
                        className="h-8 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Role
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({ kind: 'role', id: role.id, label: role.name })
                        }
                        className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin Team Members Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              Team Members &amp; Assigned Roles
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              All team members sign in through the standard Sign In page with their assigned role permissions.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <th className="py-3 px-4">Team Member</th>
                <th className="py-3 px-4">Team Role</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Login</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {membersList.map((member) => {
                const roleInfo = roleLookup.get(member.teamRoleId || member.role);
                const isSelf = adminUser?.id === member.id;
                return (
                  <tr key={member.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">
                        {member.fullName} {isSelf && <span className="text-blue-600">(You)</span>}
                      </div>
                      <div className="text-slate-600">{member.email}</div>
                      {member.phone && (
                        <div className="text-[11px] text-slate-500">{member.phone}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
                          member.role === 'super_admin'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-blue-50 border-blue-200 text-blue-800'
                        }`}
                      >
                        <UserCheck className="w-3 h-3" />
                        {roleInfo?.name || member.role}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">{member.department}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                          member.isActive
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        {member.isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                      {member.lastLoginAt
                        ? new Date(member.lastLoginAt).toLocaleString('en-IN')
                        : 'Never'}
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditMember(member)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      {!isSelf && member.email !== 'basam.abhishek9@gmail.com' && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'member',
                              id: member.id,
                              label: `${member.fullName} (${member.email})`,
                            })
                          }
                          className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE / EDIT TEAM ROLE MODAL */}
      {roleModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveRole}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-6 space-y-4 my-8 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14213D]">
                {editingRole ? `Edit Team Role: ${editingRole.name}` : 'Create Custom Team Role'}
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Role Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  placeholder="e.g. Regional KYC Auditor"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer h-10">
                  <input
                    type="checkbox"
                    checked={roleIsActive}
                    onChange={(e) => setRoleIsActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  Role Enabled for Sign-In
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
              <input
                type="text"
                value={roleDescription}
                onChange={(e) => setRoleDescription(e.target.value)}
                placeholder="Describe what responsibilities this team role handles..."
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Module Permissions ({rolePermissions.length} selected)
                </span>
                <button
                  type="button"
                  onClick={() => setRolePermissions(catalog.map((c) => c.key))}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  Select All Modules
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl p-3 space-y-3 bg-slate-50/50">
                {groupedCatalog.map(([groupName, items]) => {
                  const allInGroup = items.every((i) => rolePermissions.includes(i.key));
                  return (
                    <div key={groupName} className="space-y-1.5">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          {groupName}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleGroupPermissions(items)}
                          className="text-[11px] font-semibold text-blue-600 cursor-pointer"
                        >
                          {allInGroup ? 'Clear Group' : 'Select Group'}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {items.map((perm) => {
                          const checked = rolePermissions.includes(perm.key);
                          return (
                            <label
                              key={perm.key}
                              className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-blue-50 border-blue-200 text-blue-900 font-semibold'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePermission(perm.key)}
                                className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                              />
                              <span>{perm.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRole}
                className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingRole ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {editingRole ? 'Save Role Changes' : 'Create Team Role'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE / EDIT TEAM MEMBER MODAL */}
      {memberModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveMember}
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-6 space-y-4 my-8 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14213D]">
                {editingMember ? `Edit Team Member: ${editingMember.fullName}` : 'Add Admin Team Member'}
              </h3>
              <button
                type="button"
                onClick={() => setMemberModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="Priya Sharma"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Work Email *</label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editingMember)}
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="member@ridemitra.live"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                <input
                  type="tel"
                  value={memberPhone}
                  onChange={(e) => setMemberPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
                <input
                  type="text"
                  value={memberDepartment}
                  onChange={(e) => setMemberDepartment(e.target.value)}
                  placeholder="Compliance / Finance / Ops"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assign Team Role *</label>
              <select
                required
                value={memberRoleId}
                onChange={(e) => setMemberRoleId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
              >
                <option value="">Select a Team Role...</option>
                {rolesList
                  .filter((r) => r.isActive)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.permissions.includes('all') ? 'Full Access' : `${r.permissions.length} modules`})
                    </option>
                  ))}
              </select>
            </div>

            {!editingMember ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Initial Password{' '}
                  <span className="font-normal text-slate-500">
                    (leave blank if promoting an already-registered user)
                  </span>
                </label>
                <div className="relative">
                  <input
                    type={memberShowPwd ? 'text' : 'password'}
                    value={memberPassword}
                    onChange={(e) => setMemberPassword(e.target.value)}
                    placeholder="Min 8 chars, uppercase, lowercase, number, symbol"
                    className="w-full h-10 pl-3 pr-10 rounded-xl border border-slate-300 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setMemberShowPwd((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                  >
                    {memberShowPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {systemStatus.supabaseAdminConfigured
                    ? 'Existing users keep their password. New staff accounts are created in Supabase Auth.'
                    : 'Enter an already-registered Supabase user email to assign this team role.'}
                </p>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                Staff passwords are managed securely by each user via Supabase Auth &amp; password reset.
              </div>
            )}

            {editingMember && editingMember.email !== 'basam.abhishek9@gmail.com' && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={memberIsActive}
                  onChange={(e) => setMemberIsActive(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                Team Member Account Active
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMemberModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMember}
                className="h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingMember ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {editingMember ? 'Save Member' : 'Create Team Member'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[#14213D]">
              Confirm Remove {deleteTarget.kind === 'role' ? 'Team Role' : 'Team Member'}
            </h3>
            <p className="text-xs text-slate-600">
              Are you sure you want to delete <span className="font-semibold text-slate-900">{deleteTarget.label}</span>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
