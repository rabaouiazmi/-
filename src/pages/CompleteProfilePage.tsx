import React, { useState } from 'react';
import { UserCheck } from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../components/Toast';
import { db } from '../firebase';
import { formatErrorForUser, handleFirestoreError, OperationType } from '../services/firestoreHelpers';
import { ROLE_LABELS } from '../types/domain';

export const CompleteProfilePage: React.FC = () => {
  const { profile, troop, refreshAuth, logout } = useAuth();
  const { showError, showSuccess } = useToast();

  const [firstName, setFirstName] = useState(profile?.first_name ?? '');
  const [lastName, setLastName] = useState(profile?.last_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [birthDate, setBirthDate] = useState(profile?.birth_date ?? '');
  const [nationalId, setNationalId] = useState(profile?.national_id ?? '');
  const [address, setAddress] = useState(profile?.address ?? '');
  const [saving, setSaving] = useState(false);

  if (!profile) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !phone.trim()) {
      showError('يرجى إدخال الاسم واللقب ورقم الهاتف لإتمام الملف الشخصي');
      return;
    }

    setSaving(true);
    const leaderPath = `troops/${profile.troop_id}/leaders/${profile.id}`;
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.update(doc(db, 'troops', profile.troop_id, 'leaders', profile.id), {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        profile_completed: true,
        updated_at: now,
      });

      batch.set(
        doc(db, 'troops', profile.troop_id, 'leader_private', profile.id),
        {
          id: profile.id,
          troop_id: profile.troop_id,
          email: profile.email ?? '',
          phone: phone.trim(),
          birth_date: birthDate || '',
          national_id: nationalId.trim(),
          address: address.trim(),
          updated_at: now,
        },
        { merge: true }
      );

      await batch.commit();
      showSuccess('تم استكمال ملفك الشخصي بنجاح');
      await refreshAuth();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, leaderPath);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر حفظ البيانات'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-zinc-950 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="max-w-lg w-full rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 md:p-8 space-y-5 shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <UserCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-stone-900 dark:text-zinc-100">
              استكمال الملف الشخصي للقائد
            </h1>
            <p className="text-xs text-stone-500 dark:text-zinc-400">
              {troop?.name} · {ROLE_LABELS[profile.role]}
            </p>
          </div>
        </div>

        <p className="text-sm text-stone-600 dark:text-zinc-300">
          مرحباً بك في أول تسجيل دخول. يرجى إدخال بياناتك الأساسية قبل الدخول إلى مساحة عمل الفوج.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1.5">الاسم *</label>
            <input
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">اللقب *</label>
            <input
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">رقم الهاتف *</label>
            <input
              type="tel"
              required
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+216 ..."
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">تاريخ الولادة</label>
            <input
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">رقم بطاقة التعريف الوطنية</label>
            <input
              type="text"
              dir="ltr"
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">العنوان</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-3 text-sm font-bold min-h-[46px]"
          >
            {saving ? 'جاري الحفظ...' : 'حفظ ومتابعة'}
          </button>
          <button
            type="button"
            onClick={logout}
            className="rounded-xl border border-stone-300 dark:border-zinc-700 px-4 py-3 text-sm text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 min-h-[46px]"
          >
            خروج
          </button>
        </div>
      </form>
    </div>
  );
};
