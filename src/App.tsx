import { useEffect, useState } from 'react';
import { api } from './api';
import type { User } from './types';
import { LoginPage } from './pages/LoginPage';
import { WorkerDashboard } from './pages/WorkerDashboard';
import { SupervisorDashboard } from './pages/SupervisorDashboard';
import { OwnerDashboard } from './pages/OwnerDashboard';
import { ChangePasswordModal } from './components/ChangePasswordModal';

import { useI18n } from './i18n/I18nContext';

export default function App() {
  const { t } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    api
      .me()
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        {t('loadingApp')}
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={setUser} />;
  }

  if (user.must_change_password) {
    return (
      <div className="min-h-screen bg-slate-50">
        <ChangePasswordModal
          forced
          onSuccess={(updatedUser) => setUser(updatedUser)}
        />
      </div>
    );
  }

  if (user.role === 'worker') {
    return <WorkerDashboard user={user} onLogout={handleLogout} />;
  }

  if (user.role === 'supervisor') {
    return <SupervisorDashboard user={user} onLogout={handleLogout} />;
  }

  return <OwnerDashboard user={user} onLogout={handleLogout} />;
}
