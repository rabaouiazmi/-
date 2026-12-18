import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  HardDrive,
  LogOut,
  Moon,
  Plus,
  Power,
  ShieldAlert,
  Sun,
  Users,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { db } from '../firebase';
import {
  formatErrorForUser,
  handleFirestoreError,
  newDocId,
  OperationType,
  sha256Hex,
  toIsoString,
} from '../services/firestoreHelpers';
import { formatBytes, InviteRecord, Troop } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { OfficialLogoSlot } from '../components/OfficialLogoSlot';
import { PWAInstallButton } from '../components/PWAInstallButton';

export const SuperAdminPage: React.FC = () => {
  const { user, superAdminName, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { showError, showSuccess } = useToast();

  const [troops, setTroops] = useState<Troop[]>([]);
  const [invites, setInvites] = useState<InviteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editingTroop, setEditingTroop] = useState<Troop | null>(null);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [region, setRegion] = useState('');
  const [city, setCity] = useState('');
  const [quotaMb, setQuotaMb] = useState(1024);
  const [plan, setPlan] = useState('standard');
  const [leaderEmail, setLeaderEmail] = useState('');
  const [leaderUsername, setLeaderUsername] = useState('');
  const [leaderPin, setLeaderPin] = useState('');
  const [leaderFirstName, setLeaderFirstName] = useState('');
  const [leaderLastName, setLeaderLastName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editQuotaMb, setEditQuotaMb] = useState(1024);
  const [editPlan, setEditPlan] = useState('standard');

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [troopsSnap, invitesSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops'), where('status', 'in', ['active', 'suspended']), limit(100))),
        getDocs(query(collection(db, 'invites'), where('claimed', 'in', [false, true]), limit(150))),
      ]);

      const tList: Troop[] = troopsSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            name: String(r.name ?? ''),
            code: String(r.code ?? ''),
            region: String(r.region ?? ''),
            city: String(r.city ?? ''),
            status: (r.status === 'suspended' ? 'suspended' : 'active') as 'active' | 'suspended',
            storage_quota_bytes: Number(r.storage_quota_bytes ?? 0),
            used_bytes: Number(r.used_bytes ?? 0),
            file_count: Number(r.file_count ?? 0),
            subscription_plan: String(r.subscription_plan ?? 'standard'),
            leaders_count: Number(r.leaders_count ?? 0),
            members_count: Number(r.members_count ?? 0),
            created_by: String(r.created_by ?? ''),
            created_at: toIsoString(r.created_at),
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      const iList: InviteRecord[] = invitesSnap.docs.map((d) => {
        const r = d.data();
        return {
          id: d.id,
          troop_id: String(r.troop_id),
          troop_name: String(r.troop_name ?? ''),
          email: r.email ? String(r.email) : undefined,
          username: String(r.username ?? ''),
          first_name: r.first_name ? String(r.first_name) : '',
          last_name: r.last_name ? String(r.last_name) : '',
          role: r.role,
          claimed: Boolean(r.claimed),
          claimed_by: r.claimed_by ? String(r.claimed_by) : undefined,
          created_by: String(r.created_by ?? ''),
          created_at: toIsoString(r.created_at),
        };
      });

      setTroops(tList);
      setInvites(iList);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'troops');
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تحميل بيانات المنصة'));
      }
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const handleCreateTroop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanUsername = leaderUsername.trim().toLowerCase();
    const cleanEmail = leaderEmail.trim().toLowerCase();
    const cleanPin = leaderPin.trim();

    if (!name.trim() || !cleanCode) {
      showError('يرجى إدخال اسم الفوج ورمزه بالأحرف الإنجليزية والأرقام');
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUsername)) {
      showError('اسم مستخدم قائد الفوج يجب أن يتكون من 3-32 حرفاً إنجليزياً أو رقماً');
      return;
    }
    if (!cleanEmail && !/^\d{6}$/.test(cleanPin)) {
      showError('يرجى إدخال البريد الإلكتروني (Google) لقائد الفوج أو رمز PIN من 6 أرقام على الأقل');
      return;
    }

    setSubmitting(true);
    const troopId = newDocId();
    const inviteId = newDocId();
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'troops', troopId), {
        id: troopId,
        name: name.trim(),
        code: cleanCode,
        region: region.trim(),
        city: city.trim(),
        status: 'active',
        storage_quota_bytes: Math.max(100, quotaMb) * 1024 * 1024,
        used_bytes: 0,
        file_count: 0,
        subscription_plan: plan,
        leaders_count: 0,
        members_count: 0,
        created_by: user.uid,
        created_at: now,
        updated_at: now,
      });

      const pinHash = /^\d{6}$/.test(cleanPin) ? await sha256Hex(`${cleanUsername}:${cleanPin}`) : '';
      const invitePayload: Record<string, unknown> = {
        id: inviteId,
        troop_id: troopId,
        troop_name: name.trim(),
        username: cleanUsername,
        first_name: leaderFirstName.trim(),
        last_name: leaderLastName.trim(),
        role: 'troop_leader',
        claimed: false,
        created_by: user.uid,
        created_at: now,
        updated_at: now,
      };
      if (cleanEmail) invitePayload.email = cleanEmail;
      if (pinHash) invitePayload.pin_hash = pinHash;

      batch.set(doc(db, 'invites', inviteId), invitePayload);

      if (pinHash) {
        batch.set(doc(db, 'pin_invites', pinHash), {
          invite_id: inviteId,
          troop_id: troopId,
          troop_name: name.trim(),
          username: cleanUsername,
          first_name: leaderFirstName.trim(),
          last_name: leaderLastName.trim(),
          role: 'troop_leader',
          claimed: false,
          created_by: user.uid,
          created_at: now,
          updated_at: now,
        });
      }

      await batch.commit();
      showSuccess('تم إنشاء الفوج وإصدار دعوة قائد الفوج الأول بنجاح');
      setShowCreate(false);
      setName('');
      setCode('');
      setRegion('');
      setCity('');
      setLeaderEmail('');
      setLeaderUsername('');
      setLeaderPin('');
      setLeaderFirstName('');
      setLeaderLastName('');
      await fetchOverview();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troopId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر إنشاء الفوج'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const toggleTroopStatus = async (row: Troop) => {
    const nextStatus = row.status === 'active' ? 'suspended' : 'active';
    try {
      await updateDoc(doc(db, 'troops', row.id), {
        status: nextStatus,
        updated_at: serverTimestamp(),
      });
      showSuccess(nextStatus === 'active' ? 'تم تفعيل الفوج' : 'تم إيقاف الفوج مؤقتاً');
      await fetchOverview();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `troops/${row.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تغيير حالة الفوج'));
      }
    }
  };

  const saveTroopSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTroop) return;
    try {
      await updateDoc(doc(db, 'troops', editingTroop.id), {
        storage_quota_bytes: Math.max(100, editQuotaMb) * 1024 * 1024,
        subscription_plan: editPlan,
        updated_at: serverTimestamp(),
      });
      showSuccess('تم تحديث إعدادات التخزين والباقة');
      setEditingTroop(null);
      await fetchOverview();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `troops/${editingTroop.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تحديث الإعدادات'));
      }
    }
  };

  const totalLeaders = troops.reduce((a, r) => a + Number(r.leaders_count), 0);
  const totalMembers = troops.reduce((a, r) => a + Number(r.members_count), 0);
  const totalStorageUsed = troops.reduce((a, r) => a + Number(r.used_bytes), 0);

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-zinc-950">
      <header className="sticky top-0 z-30 border-b border-stone-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md px-4 md:px-8 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <OfficialLogoSlot size="sm" />
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-stone-900 dark:text-zinc-100 truncate">
                إدارة منصة الكشاف التونسي
              </h1>
              <p className="text-xs text-stone-500 dark:text-zinc-400 truncate">
                المدير العام: {superAdminName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-stone-200 dark:border-zinc-700 flex items-center justify-center"
              aria-label="تبديل المظهر"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-xs font-semibold hover:bg-stone-100 dark:hover:bg-zinc-800 min-h-[40px]"
            >
              <LogOut className="w-4 h-4" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 md:p-8 space-y-6">
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <p className="text-xs md:text-sm text-emerald-950 dark:text-emerald-100 leading-relaxed">
            عزل البيانات مفعّل في قواعد Firestore: بصفتك المدير العام للمنصة، يمكنك إنشاء الأفواج وتعيين قائد الفوج الأول ومراقبة التخزين والباقات، دون أي وصول إلى البيانات المالية أو المحادثات أو الوثائق الخاصة بالأفواج.
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>إجمالي الأفواج</span>
              <Building2 className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-2xl font-extrabold tabular-nums mt-2">{troops.length}</div>
            <div className="text-xs text-stone-500 mt-1">
              نشط: {troops.filter((r) => r.status === 'active').length}
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>إجمالي القادة</span>
              <Users className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-2xl font-extrabold tabular-nums mt-2">{totalLeaders}</div>
            <div className="text-xs text-stone-500 mt-1">حسابات قيادية موثقة</div>
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>إجمالي الكشافين</span>
              <Users className="w-4 h-4 text-orange-600" />
            </div>
            <div className="text-2xl font-extrabold tabular-nums mt-2">{totalMembers}</div>
            <div className="text-xs text-stone-500 mt-1">ضمن جميع الأفواج</div>
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span>استهلاك التخزين</span>
              <HardDrive className="w-4 h-4 text-orange-600" />
            </div>
            <div className="text-2xl font-extrabold tabular-nums mt-2">{formatBytes(totalStorageUsed)}</div>
            <div className="text-xs text-stone-500 mt-1">حالة النظام: مستقر</div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold text-stone-900 dark:text-zinc-100">الأفواج الكشفية المسجلة</h2>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>إنشاء فوج جديد</span>
          </button>
        </div>

        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
          {loading ? (
            <div className="p-8 text-center text-sm text-stone-500">جاري التحميل...</div>
          ) : troops.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-stone-500">لا توجد أفواج مسجلة بعد.</p>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 text-white px-4 py-2 text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء الفوج الأول</span>
              </button>
            </div>
          ) : (
            <table className="w-full text-sm text-right">
              <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600 dark:text-zinc-400">
                <tr>
                  <th className="py-3 px-4">الفوج</th>
                  <th className="py-3 px-4">الجهة / المدينة</th>
                  <th className="py-3 px-4">القادة / الكشافون</th>
                  <th className="py-3 px-4">قائد الفوج الأول</th>
                  <th className="py-3 px-4">التخزين المستهلك</th>
                  <th className="py-3 px-4">الباقة</th>
                  <th className="py-3 px-4">الحالة</th>
                  <th className="py-3 px-4">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                {troops.map((r) => {
                  const pct = Math.min(
                    100,
                    Math.round((Number(r.used_bytes) / Math.max(1, Number(r.storage_quota_bytes))) * 100)
                  );
                  const firstInvite = invites.find((i) => i.troop_id === r.id && i.role === 'troop_leader');
                  return (
                    <tr key={r.id} className="hover:bg-stone-50/60 dark:hover:bg-zinc-800/40">
                      <td className="py-3 px-4">
                        <div className="font-bold text-stone-900 dark:text-zinc-100">{r.name}</div>
                        <div className="text-xs font-mono text-stone-500">{r.code}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600 dark:text-zinc-300">
                        {[r.region, r.city].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs">
                        {r.leaders_count} قائد · {r.members_count} كشاف
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {firstInvite ? (
                          <div>
                            <div className="font-mono text-stone-700 dark:text-zinc-200">{firstInvite.username}</div>
                            <div className={firstInvite.claimed ? 'text-emerald-700' : 'text-amber-600'}>
                              {firstInvite.claimed ? 'مفعّل' : 'بانتظار الدخول'}
                            </div>
                          </div>
                        ) : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs tabular-nums">
                          {formatBytes(Number(r.used_bytes))} / {formatBytes(Number(r.storage_quota_bytes))}
                        </div>
                        <div className="w-28 h-1.5 bg-stone-100 dark:bg-zinc-800 rounded-full mt-1 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${pct > 85 ? 'bg-red-600' : 'bg-emerald-700'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">{r.subscription_plan}</td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={r.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                          {r.status === 'active' ? 'نشط' : 'موقوف'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTroop(r);
                              setEditQuotaMb(Math.round(Number(r.storage_quota_bytes) / (1024 * 1024)));
                              setEditPlan(r.subscription_plan);
                            }}
                            className="rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs hover:bg-stone-100 dark:hover:bg-zinc-800"
                          >
                            التخزين والباقة
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleTroopStatus(r)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                              r.status === 'active'
                                ? 'text-red-700 bg-red-50 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300'
                                : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{r.status === 'active' ? 'إيقاف' : 'تفعيل'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="إنشاء فوج جديد وتعيين قائده الأول">
        <form onSubmit={handleCreateTroop} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">اسم الفوج *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="فوج قرطاج الكشفي"
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">رمز الفوج الفريد (إنجليزي) *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="TN-CARTHAGE-01"
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الجهة / الولاية</label>
              <input
                type="text"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="تونس"
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">المدينة / المعتمدية</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="قرطاج"
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">مساحة التخزين (م.ب)</label>
              <input
                type="number"
                min={100}
                value={quotaMb}
                onChange={(e) => setQuotaMb(Number(e.target.value))}
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الباقة</label>
              <select
                value={plan}
                onChange={(e) => setPlan(e.target.value)}
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              >
                <option value="standard">أساسية (Standard)</option>
                <option value="pro">متقدمة (Pro)</option>
                <option value="enterprise">جهوية (Enterprise)</option>
              </select>
            </div>
          </div>

          <hr className="border-stone-200 dark:border-zinc-800" />
          <h4 className="text-sm font-bold text-emerald-800 dark:text-emerald-300">دعوة قائد الفوج الأول</h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">اسم القائد</label>
              <input
                type="text"
                value={leaderFirstName}
                onChange={(e) => setLeaderFirstName(e.target.value)}
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">لقب القائد</label>
              <input
                type="text"
                value={leaderLastName}
                onChange={(e) => setLeaderLastName(e.target.value)}
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold mb-1">البريد الإلكتروني لحساب Google (للربط التلقائي)</label>
              <input
                type="email"
                dir="ltr"
                value={leaderEmail}
                onChange={(e) => setLeaderEmail(e.target.value)}
                placeholder="leader@gmail.com"
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">اسم المستخدم *</label>
              <input
                type="text"
                required
                dir="ltr"
                value={leaderUsername}
                onChange={(e) => setLeaderUsername(e.target.value)}
                placeholder="leader_carthage"
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">رمز PIN للتفعيل (6 أرقام)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                value={leaderPin}
                onChange={(e) => setLeaderPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm font-mono text-center"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-3 text-sm font-bold min-h-[44px]"
          >
            {submitting ? 'جاري الإنشاء...' : 'تأكيد إنشاء الفوج والقائد'}
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingTroop)}
        onClose={() => setEditingTroop(null)}
        title={`إعدادات التخزين والباقة — ${editingTroop?.name ?? ''}`}
      >
        <form onSubmit={saveTroopSettings} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">مساحة التخزين المخصصة (م.ب)</label>
            <input
              type="number"
              min={100}
              value={editQuotaMb}
              onChange={(e) => setEditQuotaMb(Number(e.target.value))}
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">الباقة</label>
            <select
              value={editPlan}
              onChange={(e) => setEditPlan(e.target.value)}
              className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm"
            >
              <option value="standard">أساسية (Standard)</option>
              <option value="pro">متقدمة (Pro)</option>
              <option value="enterprise">جهوية (Enterprise)</option>
            </select>
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]"
          >
            حفظ التعديلات
          </button>
        </form>
      </Modal>
    </div>
  );
};
