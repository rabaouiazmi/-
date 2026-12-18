import React, { useCallback, useEffect, useState } from 'react';
import { CalendarRange, CheckCircle2, Coins, Plus, RefreshCw } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../hooks/useAuth';
import { db } from '../firebase';
import {
  formatErrorForUser,
  handleFirestoreError,
  newDocId,
  OperationType,
  toIsoString,
} from '../services/firestoreHelpers';
import { formatTND, Member, Season, Subscription } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';

export const SeasonsAndSubscriptionsPage: React.FC = () => {
  const { troop, profile, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>('');
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [payments, setPayments] = useState<Array<{ id: string; member_id: string; amount: number; paid_at: string; recorded_by: string; notes: string; created_at: string }>>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');

  const [showNewSeason, setShowNewSeason] = useState(false);
  const [sName, setSName] = useState('2026-2027');
  const [sStart, setSStart] = useState('2026-09-01');
  const [sEnd, setSEnd] = useState('2027-06-30');
  const [sFee, setSFee] = useState('35');

  const [payingSub, setPayingSub] = useState<Subscription | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');

  const isFinanceEditor = profile?.role === 'treasurer' || profile?.role === 'assistant_treasurer';

  const loadSeasons = useCallback(async () => {
    if (!troop) return;
    try {
      const tid = troop.id;
      const [sSnap, mSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', tid, 'seasons'), where('troop_id', '==', tid), limit(50))),
        getDocs(query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))),
      ]);

      const list: Season[] = sSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            troop_id: String(r.troop_id),
            name: String(r.name ?? ''),
            start_date: String(r.start_date ?? ''),
            end_date: String(r.end_date ?? ''),
            subscription_fee: Number(r.subscription_fee ?? 0),
            status: r.status,
            auto_created: Boolean(r.auto_created),
            created_at: toIsoString(r.created_at),
          };
        })
        .sort((a, b) => b.start_date.localeCompare(a.start_date));

      const mList: Member[] = mSnap.docs.map((d) => {
        const r = d.data();
        return {
          id: d.id,
          troop_id: String(r.troop_id),
          team_id: r.team_id ? String(r.team_id) : null,
          first_name: String(r.first_name ?? ''),
          last_name: String(r.last_name ?? ''),
          birth_date: r.birth_date ? String(r.birth_date) : null,
          phone: String(r.phone ?? ''),
          guardian_name: String(r.guardian_name ?? ''),
          guardian_phone: String(r.guardian_phone ?? ''),
          joined_scouts_at: String(r.joined_scouts_at ?? ''),
          private_notes: '',
          status: (r.status ?? 'active') as Member['status'],
          created_at: toIsoString(r.created_at),
        };
      });

      setSeasons(list);
      setMembers(mList);
      if (!selectedSeasonId && list.length > 0) {
        const active = list.find((s) => s.status === 'active') ?? list[0];
        setSelectedSeasonId(active.id);
      }
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل المواسم'));
    }
  }, [troop, selectedSeasonId, showError]);

  const loadSeasonSubs = useCallback(async () => {
    if (!troop || !selectedSeasonId) return;
    try {
      const tid = troop.id;
      const [subSnap, paySnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'troops', tid, 'subscriptions'),
            where('troop_id', '==', tid),
            where('season_id', '==', selectedSeasonId),
            limit(500)
          )
        ),
        getDocs(
          query(
            collection(db, 'troops', tid, 'subscription_payments'),
            where('troop_id', '==', tid),
            where('season_id', '==', selectedSeasonId),
            limit(500)
          )
        ),
      ]);

      setSubs(
        subSnap.docs.map((d) => {
          const r = d.data();
          return {
            id: d.id,
            troop_id: String(r.troop_id),
            season_id: String(r.season_id),
            member_id: String(r.member_id),
            amount_due: Number(r.amount_due ?? 0),
            amount_paid: Number(r.amount_paid ?? 0),
            status: r.status === 'paid' ? 'paid' : 'unpaid',
            paid_at: r.paid_at ? String(r.paid_at) : null,
          };
        })
      );

      setPayments(
        paySnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              member_id: String(r.member_id),
              amount: Number(r.amount ?? 0),
              paid_at: String(r.paid_at ?? ''),
              recorded_by: String(r.recorded_by ?? ''),
              notes: String(r.notes ?? ''),
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      );
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل الاشتراكات'));
    }
  }, [troop, selectedSeasonId, showError]);

  useEffect(() => {
    void loadSeasons();
  }, [loadSeasons]);

  useEffect(() => {
    void loadSeasonSubs();
  }, [loadSeasonSubs]);

  const createSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop) return;
    const tid = troop.id;
    const seasonId = newDocId();
    const fee = Math.max(0, Number(sFee));

    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      for (const old of seasons.filter((s) => s.status === 'active')) {
        batch.update(doc(db, 'troops', tid, 'seasons', old.id), {
          status: 'archived',
          updated_at: now,
        });
      }

      batch.set(doc(db, 'troops', tid, 'seasons', seasonId), {
        id: seasonId,
        troop_id: tid,
        name: sName.trim(),
        start_date: sStart,
        end_date: sEnd,
        subscription_fee: fee,
        status: 'active',
        auto_created: false,
        created_at: now,
        updated_at: now,
      });

      const activeMembers = members.filter((m) => m.status === 'active');
      for (const m of activeMembers.slice(0, 350)) {
        const subId = newDocId();
        batch.set(doc(db, 'troops', tid, 'subscriptions', subId), {
          id: subId,
          troop_id: tid,
          season_id: seasonId,
          member_id: m.id,
          amount_due: fee,
          amount_paid: 0,
          status: 'unpaid',
          paid_at: '',
          created_at: now,
          updated_at: now,
        });
      }

      await batch.commit();
      showSuccess('تم إنشاء الموسم الجديد وأرشفة الموسم السابق وتوليد سجلات الاشتراكات');
      setShowNewSeason(false);
      setSelectedSeasonId(seasonId);
      await loadSeasons();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${tid}/seasons/${seasonId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر إنشاء الموسم'));
      }
    }
  };

  const recordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingSub || !troop || !profile || !isFinanceEditor) return;
    const amount = Number(payAmount);
    if (amount <= 0) {
      showError('المبلغ يجب أن يكون أكبر من صفر');
      return;
    }

    const tid = troop.id;
    const payId = newDocId();
    const txId = newDocId();
    const nextPaid = Number(payingSub.amount_paid) + amount;
    const nextStatus = nextPaid >= Number(payingSub.amount_due) ? 'paid' : 'unpaid';
    const member = members.find((m) => m.id === payingSub.member_id);

    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'troops', tid, 'subscription_payments', payId), {
        id: payId,
        troop_id: tid,
        subscription_id: payingSub.id,
        season_id: payingSub.season_id,
        member_id: payingSub.member_id,
        amount,
        paid_at: payDate,
        recorded_by: profile.id,
        notes: payNotes.trim(),
        created_at: now,
      });

      batch.update(doc(db, 'troops', tid, 'subscriptions', payingSub.id), {
        amount_paid: nextPaid,
        status: nextStatus,
        paid_at: payDate,
        updated_at: now,
      });

      batch.set(doc(db, 'troops', tid, 'transactions', txId), {
        id: txId,
        troop_id: tid,
        season_id: payingSub.season_id,
        type: 'income',
        category: 'اشتراكات الكشافين',
        amount,
        transaction_date: payDate,
        description: `اشتراك الكشاف: ${member?.first_name ?? ''} ${member?.last_name ?? ''}`.trim(),
        reference_type: 'subscription_payment',
        reference_id: payingSub.id,
        recorded_by: profile.id,
        is_deleted: false,
        created_at: now,
        updated_at: now,
      });

      await batch.commit();
      showSuccess('تم تسجيل دفع الاشتراك وإضافته للمالية بنجاح');
      setPayingSub(null);
      await loadSeasonSubs();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${tid}/subscription_payments/${payId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تسجيل الدفع'));
      }
    }
  };

  const currentSeason = seasons.find((s) => s.id === selectedSeasonId);
  const filteredSubs = subs.filter((s) => statusFilter === 'all' || s.status === statusFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">
            المواسم الكشفية والاشتراكات
          </h1>
          <p className="text-xs text-stone-500">
            تسيير المواسم مع الحفاظ الكامل على الأعضاء والتاريخ السابق
          </p>
        </div>

        {can('seasons', 'create') && (
          <button
            type="button"
            onClick={() => setShowNewSeason(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>بدء موسم جديد</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {seasons.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSelectedSeasonId(s.id)}
            className={`text-right rounded-2xl border p-4 transition-colors ${
              s.id === selectedSeasonId
                ? 'border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/30'
                : 'border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-base flex items-center gap-2">
                <CalendarRange className="w-4 h-4 text-emerald-700" />
                {s.name}
              </span>
              <span className={`text-xs font-semibold ${s.status === 'active' ? 'text-emerald-700' : 'text-stone-500'}`}>
                {s.status === 'active' ? 'نشط' : s.status === 'archived' ? 'مؤرشف' : 'قادم'}
              </span>
            </div>
            <div className="text-xs text-stone-500 mt-2 tabular-nums">
              {s.start_date} ← {s.end_date}
            </div>
            <div className="text-xs font-semibold mt-1 tabular-nums text-orange-600">
              معلوم الاشتراك: {formatTND(s.subscription_fee)}
            </div>
          </button>
        ))}
      </div>

      {currentSeason && (
        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">اشتراكات موسم {currentSeason.name}</h2>
              <p className="text-xs text-stone-500">
                {isFinanceEditor
                  ? 'بصفتك أمين مال أو مساعده، يمكنك تسجيل وتعديل الدفوعات'
                  : 'للاطلاع فقط — تسجيل الدفوعات محصور بأمين المال ومساعده'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-zinc-800">
              {(['all', 'paid', 'unpaid'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    statusFilter === st ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-500'
                  }`}
                >
                  {st === 'all' ? 'الكل' : st === 'paid' ? 'مدفوع' : 'غير مدفوع'}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600">
                <tr>
                  <th className="py-2.5 px-3">الكشاف</th>
                  <th className="py-2.5 px-3">المطلوب</th>
                  <th className="py-2.5 px-3">المدفوع</th>
                  <th className="py-2.5 px-3">الحالة</th>
                  <th className="py-2.5 px-3">تاريخ الدفع</th>
                  {isFinanceEditor && <th className="py-2.5 px-3">تسجيل الدفع</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-zinc-800 tabular-nums">
                {filteredSubs.map((sub) => {
                  const m = members.find((x) => x.id === sub.member_id);
                  return (
                    <tr key={sub.id}>
                      <td className="py-2.5 px-3 font-semibold">
                        {m ? `${m.first_name} ${m.last_name}` : 'كشاف'}
                      </td>
                      <td className="py-2.5 px-3 text-xs">{formatTND(sub.amount_due)}</td>
                      <td className="py-2.5 px-3 text-xs font-semibold">{formatTND(sub.amount_paid)}</td>
                      <td className="py-2.5 px-3 text-xs font-bold">
                        <span className={sub.status === 'paid' ? 'text-emerald-700' : 'text-orange-600'}>
                          {sub.status === 'paid' ? 'مدفوع' : 'غير مدفوع'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-stone-500">
                        {sub.paid_at ? new Date(sub.paid_at).toLocaleDateString('ar-TN') : '—'}
                      </td>
                      {isFinanceEditor && (
                        <td className="py-2.5 px-3">
                          {sub.status === 'unpaid' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingSub(sub);
                                setPayAmount(String(Math.max(0, Number(sub.amount_due) - Number(sub.amount_paid))));
                                setPayNotes('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 text-white px-2.5 py-1.5 text-xs font-semibold"
                            >
                              <Coins className="w-3.5 h-3.5" />
                              <span>تسجيل دفع</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              مكتمل
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {payments.length > 0 && (
            <div className="pt-3 border-t border-stone-200 dark:border-zinc-800">
              <h3 className="text-xs font-bold text-stone-500 mb-2">سجل عمليات الدفع لهذا الموسم</h3>
              <div className="space-y-1 text-xs max-h-40 overflow-y-auto">
                {payments.map((p) => {
                  const m = members.find((x) => x.id === p.member_id);
                  return (
                    <div key={p.id} className="flex items-center justify-between text-stone-600 dark:text-zinc-300">
                      <span>{m ? `${m.first_name} ${m.last_name}` : ''} {p.notes ? `· ${p.notes}` : ''}</span>
                      <span className="tabular-nums font-mono">{formatTND(p.amount)} · {p.paid_at}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <Modal open={showNewSeason} onClose={() => setShowNewSeason(false)} title="إنشاء موسم كشفي جديد">
        <form onSubmit={createSeason} className="space-y-3">
          <p className="text-xs text-stone-500">
            عند بدء موسم جديد، سيتم أرشفة الموسم السابق تلقائياً دون حذف أي بيانات تاريخية، وتوليد اشتراكات لجميع الكشافين النشطين.
          </p>
          <div>
            <label className="block text-xs font-semibold mb-1">اسم الموسم *</label>
            <input type="text" required value={sName} onChange={(e) => setSName(e.target.value)} placeholder="2026-2027" className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">تاريخ البداية *</label>
              <input type="date" required value={sStart} onChange={(e) => setSStart(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">تاريخ النهاية *</label>
              <input type="date" required value={sEnd} onChange={(e) => setSEnd(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">معلوم الاشتراك الموسمي (د.ت) *</label>
            <input type="number" step="0.001" min={0} required value={sFee} onChange={(e) => setSFee(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            <RefreshCw className="w-4 h-4" />
            <span>اعتماد الموسم الجديد</span>
          </button>
        </form>
      </Modal>

      <Modal open={Boolean(payingSub)} onClose={() => setPayingSub(null)} title="تسجيل دفع اشتراك">
        <form onSubmit={recordPayment} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">المبلغ المدفوع (د.ت) *</label>
            <input type="number" step="0.001" min="0.001" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">تاريخ الدفع *</label>
            <input type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">ملاحظات</label>
            <input type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            تأكيد الدفع
          </button>
        </form>
      </Modal>
    </div>
  );
};
