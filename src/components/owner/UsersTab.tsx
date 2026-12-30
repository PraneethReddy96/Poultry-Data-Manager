import { type FormEvent, useState } from 'react';
import { Plus, Pencil, Trash2, X, KeyRound, Copy, Check, MessageCircle } from 'lucide-react';
import { api } from '../../api';
import type { Farm, Shed, User, UserRole } from '../../types';
import { useI18n } from '../../i18n/I18nContext';

interface UsersTabProps {
  users: User[];
  farms: Farm[];
  sheds?: Shed[];
  currentUserId: number;
  currentUserRole?: UserRole;
  onRefresh: () => void;
  onError: (msg: string) => void;
}

const ROLE_CLS: Record<string, string> = {
  owner: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  supervisor: 'bg-sky-50 text-sky-700 border-sky-200',
};

interface CredentialPopup {
  name: string;
  role: UserRole;
  farmName?: string | null;
  email: string;
  phone: string;
  tempPassword: string;
}

export function UsersTab({ users, farms, currentUserId, onRefresh, onError }: UsersTabProps) {
  const { t } = useI18n();
  const activeFarms = farms.filter((f) => f.active);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'supervisor' | 'owner'>('supervisor');
  const [farmId, setFarmId] = useState<string>('');
  const [phone, setPhone] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [credsPopup, setCredsPopup] = useState<CredentialPopup | null>(null);
  const [copied, setCopied] = useState(false);

  const roleLabel = (r: UserRole) => (r === 'owner' ? t('owner') : t('supervisor'));

  const openNew = () => {
    setEditing(null);
    setName('');
    setEmail('');
    setPassword('');
    setRole('supervisor');
    setFarmId(activeFarms[0] ? String(activeFarms[0].id) : '');
    setPhone('');
    setActive(true);
    setShowForm(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setName(u.name);
    setEmail(u.email);
    setPassword('');
    setRole(u.role === 'owner' ? 'owner' : 'supervisor');
    setFarmId(u.farm_id ? String(u.farm_id) : activeFarms[0] ? String(activeFarms[0].id) : '');
    setPhone(u.phone || '');
    setActive(u.active);
    setShowForm(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name,
        email,
        role,
        farm_id: role === 'supervisor' && farmId ? Number(farmId) : null,
        phone,
        active,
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
          farmName: res.user.farm_name,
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
          farmName: res.user.farm_name,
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
    return [
      `Beyond AgriTech (${roleLabel(c.role)} Login)`,
      c.farmName ? `Farm: ${c.farmName}` : '',
      `Name: ${c.name}`,
      `App: ${window.location.origin}`,
      `Login: ${loginId}`,
      `Temp Password: ${c.tempPassword}`,
      `(Please change your password on first login.)`,
    ]
      .filter(Boolean)
      .join('\n');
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{t('usersTwoRoleIntro')}</p>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" /> {t('addSupervisorOrOwner')}
        </button>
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
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('phone')}</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('email')} *</label>
              <input
                type="email"
                required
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

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">{t('role')} *</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'supervisor' | 'owner')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                <option value="supervisor">{t('supervisor')}</option>
                <option value="owner">{t('owner')}</option>
              </select>
            </div>

            {role === 'supervisor' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  {t('assignedFarmLabel')} *
                </label>
                <select
                  required
                  value={farmId}
                  onChange={(e) => setFarmId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {activeFarms.map((f) => (
                    <option key={f.id} value={String(f.id)}>
                      {f.name} ({f.code})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">{t('farmLockHint')}</p>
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

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">{t('name')}</th>
                <th className="px-4 py-3">{t('email')}</th>
                <th className="px-4 py-3">{t('role')}</th>
                <th className="px-4 py-3">{t('farmLabel')}</th>
                <th className="px-4 py-3">{t('status')}</th>
                <th className="px-4 py-3 text-right">{t('action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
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
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        ROLE_CLS[u.role] || ROLE_CLS.supervisor
                      }`}
                    >
                      {roleLabel(u.role)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {u.role === 'owner' ? (
                      <span className="font-medium text-emerald-700">{t('allFarmsLabel')}</span>
                    ) : u.farm_name ? (
                      <span>
                        {u.farm_name}{' '}
                        <span className="text-slate-400">({u.farm_code})</span>
                      </span>
                    ) : (
                      <span className="text-rose-600">{t('noFarmAssigned')}</span>
                    )}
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
                      {u.id !== currentUserId && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Permanently delete user "${u.name}"?`)) return;
                            try {
                              await api.deleteUser(u.id);
                              onRefresh();
                            } catch (err) {
                              onError(err instanceof Error ? err.message : t('logSaveFailed'));
                            }
                          }}
                          title={t('delete')}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {credsPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">{t('tempCredsTitle')}</h3>
            <p className="mt-1 text-xs text-slate-500">{t('tempCredsDesc')}</p>

            <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('name')}:</span>
                <span className="font-medium text-slate-900">{credsPopup.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('role')}:</span>
                <span className="font-medium text-slate-900">{roleLabel(credsPopup.role)}</span>
              </div>
              {credsPopup.farmName && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">{t('farmLabel')}:</span>
                  <span className="font-medium text-slate-900">{credsPopup.farmName}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t('emailOrPhone')}:</span>
                <span className="font-mono text-slate-900">{credsPopup.phone || credsPopup.email}</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-slate-200 pt-2">
                <span className="text-slate-500">{t('tempPasswordLabel')}:</span>
                <span className="font-mono text-base font-bold tracking-wide text-emerald-700">
                  {credsPopup.tempPassword}
                </span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? t('copied') : t('copyDetails')}
              </button>
              <button
                type="button"
                onClick={handleWhatsApp}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              >
                <MessageCircle className="h-4 w-4" /> {t('shareWhatsApp')}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCredsPopup(null)}
              className="mt-3 w-full rounded-lg border border-slate-200 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {t('close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
