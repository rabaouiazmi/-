import React, { useState } from 'react';
import {
  Activity,
  Banknote,
  Bell,
  CalendarRange,
  ClipboardCheck,
  Compass,
  FileBarChart,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Settings,
  Sun,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { OfficialLogoSlot } from './OfficialLogoSlot';
import { PWAInstallButton } from './PWAInstallButton';
import { ROLE_LABELS } from '../types/domain';

export type NavTab =
  | 'dashboard'
  | 'members'
  | 'seasons'
  | 'finance'
  | 'activities'
  | 'proposals'
  | 'tasks'
  | 'inventory'
  | 'trips'
  | 'documents'
  | 'reports'
  | 'accounts';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ activeTab, onSelectTab, children }) => {
  const { troop, profile, notifications, unreadCount, markNotificationRead, logout, can } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const allNavItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    { id: 'dashboard', label: 'لوحة القيادة', icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
    { id: 'members', label: 'الكشافون والفرق', icon: <Users className="w-4 h-4" />, visible: can('members', 'view') || can('teams', 'view') },
    { id: 'seasons', label: 'المواسم والاشتراكات', icon: <CalendarRange className="w-4 h-4" />, visible: can('seasons', 'view') || can('subscriptions', 'view') },
    { id: 'finance', label: 'المالية', icon: <Banknote className="w-4 h-4" />, visible: can('finance', 'view') },
    { id: 'activities', label: 'الأنشطة والاجتماعات', icon: <Activity className="w-4 h-4" />, visible: can('activities', 'view') || can('meetings', 'view') },
    { id: 'proposals', label: 'المقترحات والتواصل', icon: <Vote className="w-4 h-4" />, visible: can('proposals', 'view') || can('chat', 'view') },
    { id: 'tasks', label: 'التكليفات', icon: <ClipboardCheck className="w-4 h-4" />, visible: can('tasks', 'view') },
    { id: 'inventory', label: 'المخزون', icon: <Package className="w-4 h-4" />, visible: can('inventory', 'view') },
    { id: 'trips', label: 'الرحلات والمخيمات', icon: <Compass className="w-4 h-4" />, visible: can('trips', 'view') },
    { id: 'documents', label: 'الوثائق والأرشيف', icon: <FileText className="w-4 h-4" />, visible: can('documents', 'view') || can('archive', 'view') },
    { id: 'reports', label: 'مركز التقارير', icon: <FileBarChart className="w-4 h-4" />, visible: can('reports', 'view') || profile?.role === 'troop_leader' || profile?.role === 'deputy_leader' },
    { id: 'accounts', label: 'الإدارة والإعدادات', icon: <Settings className="w-4 h-4" />, visible: true },
  ];
  const navItems = allNavItems.filter((item) => item.visible);

  const selectAndClose = (id: NavTab) => {
    onSelectTab(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-zinc-950 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-l border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="p-4 border-b border-stone-200 dark:border-zinc-800 flex items-center gap-3">
          <OfficialLogoSlot logoUrl={troop?.logo_url} size="sm" />
          <div className="min-w-0">
            <div className="font-display font-extrabold text-sm text-emerald-900 dark:text-emerald-300 truncate">
              الكشاف التونسي
            </div>
            <div className="text-xs text-stone-500 dark:text-zinc-400 truncate">
              {troop?.name}
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectAndClose(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors min-h-[40px] ${
                  active
                    ? 'bg-emerald-700 text-white'
                    : 'text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-stone-200 dark:border-zinc-800 space-y-2">
          <div className="px-2 py-1">
            <div className="text-xs font-bold text-stone-900 dark:text-zinc-100 truncate">
              {profile?.first_name} {profile?.last_name}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-zinc-400">
              {profile ? ROLE_LABELS[profile.role] : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Compact 52px on mobile, 60px on desktop) */}
        <header className="sticky top-0 z-30 h-14 border-b border-stone-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
              aria-label="القائمة"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-display font-bold text-sm md:text-base text-stone-900 dark:text-zinc-100 truncate">
              {navItems.find((n) => n.id === activeTab)?.label ?? 'الكشاف التونسي'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                className="relative min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                aria-label="الإشعارات"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -left-1 min-w-[18px] h-[18px] rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center px-1 tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute left-0 mt-2 w-80 max-h-96 overflow-y-auto rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl p-3 space-y-2 z-50">
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-stone-100 dark:border-zinc-800">
                    <span className="text-xs font-bold">الإشعارات</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-xs text-stone-400">
                      إغلاق
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-stone-400 text-center py-6">لا توجد إشعارات جديدة</p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          markNotificationRead(n.id);
                          setNotifOpen(false);
                        }}
                        className={`w-full text-right rounded-xl p-2.5 text-xs space-y-1 transition-colors ${
                          n.is_read ? 'opacity-65 hover:bg-stone-50 dark:hover:bg-zinc-800' : 'bg-emerald-50/60 dark:bg-emerald-950/30'
                        }`}
                      >
                        <div className="font-bold text-stone-900 dark:text-zinc-100">{n.title}</div>
                        <div className="text-stone-600 dark:text-zinc-300">{n.body}</div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-zinc-700 flex items-center justify-center text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
              aria-label="تبديل المظهر"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Viewport Content */}
        <main className="flex-1 p-4 md:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb zone, compact 60px) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-15 pb-safe bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border-t border-stone-200 dark:border-zinc-800 grid grid-cols-4 items-center">
        {[
          { id: 'dashboard' as NavTab, label: 'الرئيسية', icon: <LayoutDashboard className="w-5 h-5" /> },
          { id: 'members' as NavTab, label: 'الكشافون', icon: <Users className="w-5 h-5" /> },
          { id: 'activities' as NavTab, label: 'الأنشطة', icon: <Activity className="w-5 h-5" /> },
          { id: 'proposals' as NavTab, label: 'التواصل', icon: <Vote className="w-5 h-5" /> },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectAndClose(tab.id)}
              className={`flex flex-col items-center justify-center h-full text-[10px] font-semibold ${
                active ? 'text-emerald-700 dark:text-emerald-400' : 'text-stone-500 dark:text-zinc-400'
              }`}
            >
              {tab.icon}
              <span className="mt-0.5">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-72 max-w-[85vw] bg-white dark:bg-zinc-900 h-full flex flex-col border-l border-stone-200 dark:border-zinc-800 shadow-2xl">
            <div className="p-4 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <OfficialLogoSlot logoUrl={troop?.logo_url} size="sm" />
                <div>
                  <div className="font-bold text-sm">{troop?.name}</div>
                  <div className="text-[11px] text-stone-500">{profile ? ROLE_LABELS[profile.role] : ''}</div>
                </div>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectAndClose(item.id)}
                  className={`w-full flex items-center gap-3 rounded-xl px-3 py-3 text-xs font-semibold ${
                    activeTab === item.id
                      ? 'bg-emerald-700 text-white'
                      : 'text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
            <div className="p-3 border-t border-stone-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={logout}
                className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold text-red-700 bg-red-50 dark:bg-red-950/30"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}
    </div>
  );
};
