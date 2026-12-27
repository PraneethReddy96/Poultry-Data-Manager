import { type FormEvent, useState } from 'react';
import { Plus, Pencil, X, KeyRound, Copy, Check, MessageCircle, ShieldCheck } from 'lucide-react';
import { api } from '../../api';
import type { Shed, User, UserRole } from '../../types';
import { useI18n } from '../../i18n/I18nContext';

interface UsersTabProps {
  users: User[];
  sheds?: Shed[];
  currentUserId: number;
  currentUserRole?: UserRole;
  onRefresh: () => void;
  onError: (msg: string) => void;
}

const ROLE_CLS: Record<UserRole, string> = {
  owner: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  supervisor: 'bg-sky-50 text-sky-700 border-sky-200',
  worker: 'bg-amber-50 text-amber-700 border-amber-200',
};

interface CredentialPopup {
  name: string;
  role: UserRole;
  email: string;
  phone: string;
  tempPassword: string;
}

export function UsersTab({
  users,
  currentUserId,
  currentUserRole = 'owner',
  onRefresh,
  onError,
}: UsersTabProps) {
  const { t } = useI18n();
  const isOwner = currentUserRole === 'owner';

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('worker');
  const [phone, setPhone] = useState('');
  const [supervisorId, setSupervisorId] = useState<string>('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [credsPopup, setCredsPopup] = useState<CredentialPopup | null>(null);
  const [copied, setCopied] = useState(false);

  const supervisors = users.filter((u) => u.role === 'supervisor' && u.active);
  const owners = users.filter((u) => u.role === 'owner');
  const unassignedWorkers = users.filter(
    (u) => u.role === 'worker' && (!u.supervisor_id || !supervisors.some((s) => s.id === u.supervisor_id))
  );

  const roleLabel = (r: UserRole) =>
    r === 'owner' ? t('owner') : r === 'supervisor' ? t('supervisor') : t('worker');

  const openNew = (defaultRole: UserRole = 'worker', defaultSupId = '') => {
    setEditing(null);
    setName('');
    setEmail('');
    setPassword('');
    setRole(isOwner ? defaultRole : 'worker');
    setPhone('');
    setSupervisorId(defaultSupId || (supervisors[0] ? String(supervisors[0].id) : ''));
    setActive(true);
    setShowForm(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setName(u.name);
    setEmail(u.email);
    setPassword('');
    setRole(u.role);
    setPhone(u.phone || '');
    setSupervisorId(u.supervisor_id ? String(u.supervisor_id) : '');
    setActive(u.active);
    setShowForm(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const effectiveRole: UserRole = isOwner ? role : 'worker';
      const payload: Record<string, unknown> = {
        name,
        email,
        role: effectiveRole,
        phone,
        active,
        supervisor_id: effectiveRole === 'worker' && isOwner ? (supervisorId ? Number(supervisorId) : null) : undefined,
      };
      if (password.trim()) payload.password = password.trim();

      const res = editing
        ? await api.updateUser(editing.id, payload)
        : await api.createUser(payload);

      setShowForm(false);
      onRefresh();

      if (res.temporaryPassword) {
        setCopied(false);
        setCredsPopup({
          name: res.user.name,
          role: res.user.role,
          email: res.user.email,
          phone: res.user.phone,
          tempPassword: res.temporaryPassword,
        });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (u: User) => {
    try {
      const res = await api.updateUser(u.id, { generatePassword: true });
      onRefresh();
      if (res.temporaryPassword) {
        setCopied(false);
        setCredsPopup({
          name: res.user.name,
          role: res.user.role,
          email: res.user.email,
          phone: res.user.phone,
          tempPassword: res.temporaryPassword,
        });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : t('logSaveFailed'));
    }
  };

  const buildShareText = (c: CredentialPopup) => {
    const loginId = c.phone || c.email;
    const url = window.location.origin;
    return [
      `FlockLedger (${roleLabel(c.role)} Login)`,
      `Name: ${c.name}`,
      `App: ${url}`,
      `Login: ${loginId}`,
      `Temp Password: ${c.tempPassword}`,
      `(Please change your password on first login.)`,
    ].join('\n');
  };

  const handleCopy = async () => {
    if (!credsPopup) return;
    try {
      await navigator.clipboard.writeText(buildShareText(credsPopup));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleWhatsApp = () => {
    if (!credsPopup) return;
    const digits = credsPopup.phone.replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    const text = encodeURIComponent(buildShareText(credsPopup));
    const url = waPhone ? `https://wa.me/${waPhone}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const renderUserRow = (u: User, indent = false) => (
    <tr key={u.id} className="hover:bg-slate-50/70">
      <td className={`px-4 py-3 ${indent ? 'pl-8' : ''}`}>
        <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
          {indent && <span className="text-slate-300">└</span>}
          {u.name}
          {u.must_change_password && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
              {t('mustChangeBadge')}
            </span>
          )}
        </div>
        {u.phone && <div className="text-xs text-slate-500">{u.phone}</div>}
      </td>
      <td className="px-4 py-3 text-slate-600">{u.email}</td>
      <td className="px-4 py-3">
        <span
          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${ROLE_CLS[u.role]}`}
        >
          {roleLabel(u.role)}
        </span>
      </td>
      <td className="px-4 py-3 text-xs">
        {u.active ? (
          <span className="font-medium text-emerald-700">{t('active')}</span>
        ) : (
          <span className="font-medium text-slate-400">{t('inactive')}</span>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-right">
        <div className="inline-flex items-center gap-1.5">
          {u.id !== currentUserId && (
            <button
              type="button"
              onClick={() => handleResetPassword(u)}
              title={t('resetTempPassword')}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => openEdit(u)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="h-3.5 w-3.5" /> {t('edit')}
          </button>
        </div>
      </td>
    </tr>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          {isOwner ? t('usersIntro') : t('myWorkersSub')}
        </p>
        <div className="flex flex-wrap gap-2">
          {isOwner && (
            <button
              type="button"
              onClick={() => openNew('supervisor')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-sm font-medium text-sky-800 hover:bg-sky-100"
            >
              <ShieldCheck className="h-4 w-4" /> + {t('supervisor')}
            </button>
          )}
          <button
            type="button"
            onClick={() => openNew('worker')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" /> {isOwner ? t('addUser') : `+ ${t('worker')}`}
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              {editing ? t('editUser', { name: editing.name }) : t('createNewUser')}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('fullName')} *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                {t('phone')} {role === 'worker' && !email ? '*' : ''}
              </label>
              <input
                type="text"
                required={role === 'worker' && !email}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                {role === 'worker' ? t('emailOptionalForWorker') : `${t('email')} *`}
              </label>
              <input
                type="email"
                required={role !== 'worker'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                {editing ? t('newPasswordKeep') : t('leaveBlankAutoGen')}
              </label>
              <input
                type="password"
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editing ? '••••••' : 'Auto-generated if blank'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            {isOwner && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">{t('role')} *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="worker">{t('worker')}</option>
                  <option value="supervisor">{t('supervisor')}</option>
                  <option value="owner">{t('owner')}</option>
                </select>
              </div>
            )}

            {isOwner && role === 'worker' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  {t('reportsToSupervisor')}
                </label>
                <select
                  value={supervisorId}
                  onChange={(e) => setSupervisorId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="">{t('noSupervisor')}</option>
                  {supervisors.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {editing && editing.id !== currentUserId && (
              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  {t('accountActive')}
                </label>
              </div>
            )}
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {saving ? t('saving') : editing ? t('saveChanges') : t('createUser')}
            </button>
          </div>
        </form>
      )}

      {/* Owner Hierarchical View */}
      {isOwner ? (
        <div className="space-y-4">
          {/* Supervisors & their nested workers */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-slate-900">{t('supervisorsSection')}</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">{t('name')}</th>
                    <th className="px-4 py-2.5">{t('email')}</th>
                    <th className="px-4 py-2.5">{t('role')}</th>
                    <th className="px-4 py-2.5">{t('status')}</th>
                    <th className="px-4 py-2.5 text-right">{t('action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supervisors.flatMap((sup) => {
                    const team = users.filter((u) => u.role === 'worker' && u.supervisor_id === sup.id);
                    return [
                      renderUserRow(sup, false),
                      ...team.map((w) => renderUserRow(w, true)),
                    ];
                  })}
                  {owners.map((o) => renderUserRow(o, false))}
                </tbody>
              </table>
            </div>
          </div>

          {unassignedWorkers.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-white">
              <div className="border-b border-amber-100 bg-amber-50/50 px-5 py-3">
                <h3 className="text-sm font-semibold text-amber-900">{t('unassignedWorkersSection')}</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 text-sm">
                  <tbody>{unassignedWorkers.map((w) => renderUserRow(w, false))}</tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Supervisor's "My Workers" view */
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t('name')}</th>
                  <th className="px-4 py-3">{t('email')}</th>
                  <th className="px-4 py-3">{t('role')}</th>
                  <th className="px-4 py-3">{t('status')}</th>
                  <th className="px-4 py-3 text-right">{t('action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      {t('noSupervisor')}
                    </td>
                  </tr>
                ) : (
                  users.map((u) => renderUserRow(u, false))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* One-Time Temporary Credentials Handoff Modal */}
      {credsPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{t('tempCredsTitle')}</h3>
                <p className="mt-0.5 text-xs text-slate-500">{t('tempCredsDesc')}</p>
              </div>
              <button
                type="button"
                onClick={() => setCredsPopup(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">{t('name')}:</span>
                <span className="font-medium text-slate-900">
                  {credsPopup.name} ({roleLabel(credsPopup.role)})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t('emailOrPhone')}:</span>
                <span className="font-mono text-xs font-medium text-slate-900">
                  {credsPopup.phone || credsPopup.email}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-500">{t('tempPasswordLabel')}:</span>
                <span className="rounded bg-white px-2.5 py-1 font-mono text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">
                  {credsPopup.tempPassword}
                </span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? t('copied') : t('copyDetails')}
              </button>
              <button
                type="button"
                onClick={handleWhatsApp}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              >
                <MessageCircle className="h-4 w-4" />
                {t('shareWhatsApp')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
