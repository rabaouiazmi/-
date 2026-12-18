import React, { useState } from 'react';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ToastProvider } from './components/Toast';
import { OnlineOnlyBanner } from './components/OnlineOnlyBanner';
import { AppShell, NavTab } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginPage } from './pages/LoginPage';
import { CompleteProfilePage } from './pages/CompleteProfilePage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { DashboardPage } from './pages/DashboardPage';
import { MembersAndTeamsPage } from './pages/MembersAndTeamsPage';
import { SeasonsAndSubscriptionsPage } from './pages/SeasonsAndSubscriptionsPage';
import { FinancePage } from './pages/FinancePage';
import { ActivitiesAndMeetingsPage } from './pages/ActivitiesAndMeetingsPage';
import { ProposalsAndChatPage } from './pages/ProposalsAndChatPage';
import { TasksPage } from './pages/TasksPage';
import { InventoryPage } from './pages/InventoryPage';
import { TripsPage } from './pages/TripsPage';
import { DocumentsAndArchivePage } from './pages/DocumentsAndArchivePage';
import { ReportsPage } from './pages/ReportsPage';
import { AccountsAuditNotificationsPage } from './pages/AccountsAuditNotificationsPage';

const MainRouter: React.FC = () => {
  const { loading, user, isSuperAdmin, profile, needsOnboarding, accountInactiveReason } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-stone-50 dark:bg-zinc-950 gap-3">
        <div className="w-9 h-9 border-3 border-emerald-700 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-stone-600 dark:text-zinc-400">جاري تحميل منصة الكشاف التونسي...</p>
      </div>
    );
  }

  if (!user || needsOnboarding || accountInactiveReason) {
    return <LoginPage />;
  }

  if (isSuperAdmin) {
    return <SuperAdminPage />;
  }

  if (profile && !profile.profile_completed) {
    return <CompleteProfilePage />;
  }

  if (!profile) {
    return <LoginPage />;
  }

  return (
    <AppShell activeTab={activeTab} onSelectTab={setActiveTab}>
      {activeTab === 'dashboard' && <DashboardPage onNavigate={(t) => setActiveTab(t as NavTab)} />}
      {activeTab === 'members' && <MembersAndTeamsPage />}
      {activeTab === 'seasons' && <SeasonsAndSubscriptionsPage />}
      {activeTab === 'finance' && <FinancePage />}
      {activeTab === 'activities' && <ActivitiesAndMeetingsPage />}
      {activeTab === 'proposals' && <ProposalsAndChatPage />}
      {activeTab === 'tasks' && <TasksPage />}
      {activeTab === 'inventory' && <InventoryPage />}
      {activeTab === 'trips' && <TripsPage />}
      {activeTab === 'documents' && <DocumentsAndArchivePage />}
      {activeTab === 'reports' && <ReportsPage />}
      {activeTab === 'accounts' && <AccountsAuditNotificationsPage />}
    </AppShell>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <OnlineOnlyBanner />
          <MainRouter />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
