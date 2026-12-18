import React, { useState } from 'react';
import { AlertTriangle, Database, KeyRound, LogIn, LogOut, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { OfficialLogoSlot } from '../components/OfficialLogoSlot';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { isFirebaseConfigured } from '../firebase';
import { formatErrorForUser } from '../services/firestoreHelpers';
import { useToast } from '../components/Toast';

export const LoginPage: React.FC = () => {
  const { user, needsOnboarding, accountInactiveReason, signInWithGoogle, claimPinInvite, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { showError, showSuccess } = useToast();

  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
      showSuccess('تم التحقق من حساب Google بنجاح');
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تسجيل الدخول عبر Google'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !/^\d{6}$/.test(pin.trim())) {
      showError('يرجى إدخال اسم المستخدم ورمز التفعيل المكوّن من 6 أرقام');
      return;
    }
    setSubmitting(true);
    try {
      await claimPinInvite(username.trim(), pin.trim());
      showSuccess('تم ربط حسابك بالفوج بنجاح');
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تفعيل الدعوة'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-zinc-950 flex flex-col justify-between p-4 md:p-8">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <OfficialLogoSlot size="sm" />
          <span className="font-display text-lg font-extrabold text-emerald-900 dark:text-emerald-300 whitespace-nowrap">
            الكشاف التونسي
          </span>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-center text-stone-700 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
            aria-label="تبديل المظهر"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-md w-full mx-auto my-8">
        {!isFirebaseConfigured ? (
          <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <div className="flex items-center gap-3 text-amber-700 dark:text-amber-400">
              <Database className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-bold">إعداد ربط Firebase مطلوب</h1>
            </div>
            <p className="text-sm text-stone-600 dark:text-zinc-300 leading-relaxed">
              ملف إعدادات Firebase (<code className="font-mono text-xs">firebase-applet-config.json</code>) غير مهيأ بعد لتشغيل قاعدة البيانات والمصادقة.
            </p>
          </div>
        ) : accountInactiveReason && user ? (
          <div className="rounded-2xl border border-red-300 dark:border-red-900 bg-white dark:bg-zinc-900 p-6 md:p-8 space-y-5 shadow-sm text-center">
            <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-stone-900 dark:text-zinc-100">تعذر الدخول إلى الفوج</h1>
            <p className="text-sm text-stone-600 dark:text-zinc-300 leading-relaxed">{accountInactiveReason}</p>
            <div className="text-xs text-stone-500 font-mono" dir="ltr">{user.email}</div>
            <button
              type="button"
              onClick={logout}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 dark:border-zinc-700 py-3 text-sm font-semibold hover:bg-stone-100 dark:hover:bg-zinc-800"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        ) : user && needsOnboarding ? (
          <form
            onSubmit={handleClaimPin}
            className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 md:p-8 space-y-5 shadow-sm"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-stone-900 dark:text-zinc-100">تفعيل الانضمام إلى الفوج</h1>
                <p className="text-xs text-stone-500 dark:text-zinc-400 font-mono" dir="ltr">{user.email}</p>
              </div>
            </div>

            <p className="text-xs md:text-sm text-stone-600 dark:text-zinc-300 leading-relaxed">
              حسابك غير مرتبط بفوج بعد. إذا زوّدك المدير العام أو قائد الفوج باسم مستخدم ورمز PIN للتفعيل، أدخلهما أدناه لمرة واحدة لربط حسابك:
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1.5">اسم المستخدم</label>
                <div className="relative">
                  <User className="w-4 h-4 text-stone-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="leader_username"
                    className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 pr-10 pl-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">رمز PIN للتفعيل (6 أرقام)</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-stone-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    dir="ltr"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 pr-10 pl-3.5 py-2.5 text-base font-mono text-center focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white py-3 text-sm font-bold min-h-[46px]"
              >
                {submitting ? 'جاري التفعيل...' : 'تفعيل الحساب والدخول'}
              </button>
              <button
                type="button"
                onClick={logout}
                className="rounded-xl border border-stone-300 dark:border-zinc-700 px-4 py-3 text-sm font-semibold hover:bg-stone-100 dark:hover:bg-zinc-800 min-h-[46px]"
              >
                خروج
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 md:p-8 space-y-6 shadow-sm">
            <div className="text-center space-y-3">
              <div className="flex justify-center">
                <OfficialLogoSlot size="lg" />
              </div>
              <div>
                <h1 className="text-2xl font-extrabold text-stone-900 dark:text-zinc-100">تسجيل الدخول</h1>
                <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1">
                  منصة الكشاف التونسي لإدارة الأفواج الكشفية
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white py-3.5 text-sm font-bold transition-colors min-h-[48px]"
            >
              <LogIn className="w-4 h-4" />
              <span>{submitting ? 'جاري فتح نافذة الدخول...' : 'تسجيل الدخول بحساب Google'}</span>
            </button>

            <div className="rounded-xl bg-stone-50 dark:bg-zinc-950 border border-stone-200 dark:border-zinc-800 p-3.5 text-xs text-stone-600 dark:text-zinc-400 space-y-1 leading-relaxed">
              <div className="font-semibold text-stone-800 dark:text-zinc-200">آلية الدخول للقادة الجدد:</div>
              <p>يتم ربط القادة تلقائياً عبر البريد الإلكتروني المدعو، أو باستخدام اسم المستخدم ورمز PIN المزوّد من قائد الفوج بعد الدخول بحساب Google.</p>
            </div>

            <p className="text-[11px] text-center text-stone-500 dark:text-zinc-400">
              يعمل عبر الإنترنت فقط · جميع بيانات كل فوج معزولة ومحمية بقواعد أمان صارمة
            </p>
          </div>
        )}
      </main>

      <footer className="text-center text-xs text-stone-500 dark:text-zinc-500">
        منصة الكشاف التونسي · إدارة رقمية موحّدة ومعزولة لكل فوج
      </footer>
    </div>
  );
};
