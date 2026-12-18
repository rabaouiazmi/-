import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Lock, Plus, Trash2, Wallet } from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../hooks/useAuth';
import { db } from '../firebase';
import {
  formatErrorForUser,
  handleFirestoreError,
  newDocId,
  OperationType,
  toIsoString,
  writeAuditLog,
} from '../services/firestoreHelpers';
import { formatTND, Profile, Season, Transaction } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';

export const FinancePage: React.FC = () => {
  const { troop, profile } = useAuth();
  const { showError, showSuccess } = useToast();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [leaders, setLeaders] = useState<Profile[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txType, setTxType] = useState<'income' | 'expense'>('income');
  const [txCategory, setTxCategory] = useState('اشتراكات');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [txDesc, setTxDesc] = useState('');
  const [txSeasonId, setTxSeasonId] = useState('');

  const canMutateFinance =
    profile?.role === 'treasurer' || profile?.role === 'assistant_treasurer';

  const loadFinance = useCallback(async () => {
    if (!troop) return;
    setLoading(true);
    try {
      const tid = troop.id;
      const [txSnap, sSnap, lSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', tid, 'transactions'), where('troop_id', '==', tid), limit(500))),
        getDocs(query(collection(db, 'troops', tid, 'seasons'), where('troop_id', '==', tid), limit(50))),
        getDocs(query(collection(db, 'troops', tid, 'leaders'), where('troop_id', '==', tid), limit(150))),
      ]);

      const txList: Transaction[] = txSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            troop_id: String(r.troop_id),
            season_id: r.season_id ? String(r.season_id) : null,
            type: r.type === 'expense' ? ('expense' as const) : ('income' as const),
            category: String(r.category ?? ''),
            amount: Number(r.amount ?? 0),
            transaction_date: String(r.transaction_date ?? ''),
            description: String(r.description ?? ''),
            recorded_by: String(r.recorded_by ?? ''),
            is_deleted: Boolean(r.is_deleted),
            created_at: toIsoString(r.created_at),
          };
        })
        .filter((t) => !t.is_deleted)
        .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));

      const sList: Season[] = sSnap.docs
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

      const lList: Profile[] = lSnap.docs.map((d) => {
        const r = d.data();
        return {
          id: d.id,
          troop_id: String(r.troop_id),
          username: String(r.username ?? ''),
          first_name: String(r.first_name ?? ''),
          last_name: String(r.last_name ?? ''),
          phone: '',
          role: r.role,
          is_active: Boolean(r.is_active),
          profile_completed: Boolean(r.profile_completed),
          created_at: toIsoString(r.created_at),
        };
      });

      setTransactions(txList);
      setSeasons(sList);
      setLeaders(lList);
      if (!txSeasonId && sList.length > 0) {
        setTxSeasonId(sList.find((s) => s.status === 'active')?.id ?? sList[0].id);
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, `troops/${troop.id}/transactions`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تحميل السجل المالي'));
      }
    } finally {
      setLoading(false);
    }
  }, [troop, txSeasonId, showError]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  const saveTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutateFinance || !troop || !profile) return;
    const tid = troop.id;
    const actorName = `${profile.first_name} ${profile.last_name}`.trim() || profile.username;

    try {
      if (editingTx) {
        await updateDoc(doc(db, 'troops', tid, 'transactions', editingTx.id), {
          season_id: txSeasonId || '',
          type: txType,
          category: txCategory.trim(),
          amount: Number(txAmount),
          transaction_date: txDate,
          description: txDesc.trim(),
          is_deleted: false,
          updated_at: serverTimestamp(),
        });
        await writeAuditLog({
          troopId: tid,
          actorId: profile.id,
          actorName,
          action: 'تعديل معاملة مالية',
          section: 'finance',
          recordId: editingTx.id,
          details: `${txType === 'income' ? 'مدخول' : 'مصروف'} بقيمة ${txAmount} د.ت`,
        });
        showSuccess('تم تعديل المعاملة المالية وتسجيلها في سجل التدقيق');
      } else {
        const txId = newDocId();
        await setDoc(doc(db, 'troops', tid, 'transactions', txId), {
          id: txId,
          troop_id: tid,
          season_id: txSeasonId || '',
          type: txType,
          category: txCategory.trim(),
          amount: Number(txAmount),
          transaction_date: txDate,
          description: txDesc.trim(),
          recorded_by: profile.id,
          is_deleted: false,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
        await writeAuditLog({
          troopId: tid,
          actorId: profile.id,
          actorName,
          action: 'إضافة معاملة مالية',
          section: 'finance',
          recordId: txId,
          details: `${txType === 'income' ? 'مدخول' : 'مصروف'} بقيمة ${txAmount} د.ت`,
        });
        showSuccess('تمت إضافة المعاملة المالية بنجاح');
      }
      setShowModal(false);
      await loadFinance();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${tid}/transactions`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر حفظ المعاملة المالية'));
      }
    }
  };

  const deleteTx = async (id: string) => {
    if (!canMutateFinance || !troop || !profile) return;
    const tid = troop.id;
    const actorName = `${profile.first_name} ${profile.last_name}`.trim() || profile.username;
    try {
      await deleteDoc(doc(db, 'troops', tid, 'transactions', id));
      await writeAuditLog({
        troopId: tid,
        actorId: profile.id,
        actorName,
        action: 'حذف معاملة مالية',
        section: 'finance',
        recordId: id,
      });
      showSuccess('تم حذف المعاملة وتوثيق العملية في سجل التدقيق');
      await loadFinance();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `troops/${tid}/transactions/${id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر حذف المعاملة'));
      }
    }
  };

  const totalIncome = transactions.filter((t) => t.type === 'income').reduce((a, t) => a + Number(t.amount), 0);
  const totalExpense = transactions.filter((t) => t.type === 'expense').reduce((a, t) => a + Number(t.amount), 0);
  const balance = totalIncome - totalExpense;

  const filtered = transactions.filter((t) => typeFilter === 'all' || t.type === typeFilter);
  const recorderName = (id: string) => {
    const p = leaders.find((x) => x.id === id);
    return p ? `${p.first_name} ${p.last_name}`.trim() || p.username : '—';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">الإدارة المالية</h1>
          <p className="text-xs text-stone-500">العملة المعتمدة: الدينار التونسي (د.ت)</p>
        </div>

        {canMutateFinance ? (
          <button
            type="button"
            onClick={() => {
              setEditingTx(null);
              setTxType('income');
              setTxCategory('تبرعات ومنح');
              setTxAmount('');
              setTxDesc('');
              setShowModal(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل معاملة مالية</span>
          </button>
        ) : (
          <div className="inline-flex items-center gap-2 text-xs text-stone-500 border border-stone-200 dark:border-zinc-800 rounded-xl px-3 py-2 bg-white dark:bg-zinc-900">
            <Lock className="w-3.5 h-3.5 text-orange-600" />
            <span>وضع المشاهدة فقط — التعديل محصور بأمين المال ومساعده</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>المداخيل</span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="text-2xl font-extrabold tabular-nums mt-2 text-emerald-700 dark:text-emerald-400">
            {formatTND(totalIncome)}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>المصاريف</span>
            <ArrowUpRight className="w-4 h-4 text-orange-600" />
          </div>
          <div className="text-2xl font-extrabold tabular-nums mt-2 text-orange-600 dark:text-orange-400">
            {formatTND(totalExpense)}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>الرصيد الحالي</span>
            <Wallet className="w-4 h-4 text-stone-700 dark:text-zinc-300" />
          </div>
          <div className="text-2xl font-extrabold tabular-nums mt-2 text-stone-900 dark:text-zinc-100">
            {formatTND(balance)}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-zinc-800 w-fit">
        {(['all', 'income', 'expense'] as const).map((tp) => (
          <button
            key={tp}
            type="button"
            onClick={() => setTypeFilter(tp)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              typeFilter === tp ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600 dark:text-zinc-400'
            }`}
          >
            {tp === 'all' ? 'كل المعاملات' : tp === 'income' ? 'المداخيل' : 'المصاريف'}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-stone-500">جاري تحميل السجل المالي...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-500">لا توجد معاملات مالية مسجلة.</div>
        ) : (
          <table className="w-full text-sm text-right">
            <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600">
              <tr>
                <th className="py-3 px-4">التاريخ</th>
                <th className="py-3 px-4">النوع</th>
                <th className="py-3 px-4">التصنيف</th>
                <th className="py-3 px-4">الوصف</th>
                <th className="py-3 px-4">المبلغ</th>
                <th className="py-3 px-4">المسجّل</th>
                {canMutateFinance && <th className="py-3 px-4">إجراءات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-zinc-800 tabular-nums">
              {filtered.map((t) => (
                <tr key={t.id}>
                  <td className="py-3 px-4 text-xs">{t.transaction_date}</td>
                  <td className="py-3 px-4 text-xs font-bold">
                    <span className={t.type === 'income' ? 'text-emerald-700' : 'text-orange-600'}>
                      {t.type === 'income' ? 'مدخول' : 'مصروف'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs">{t.category}</td>
                  <td className="py-3 px-4 text-xs text-stone-600 dark:text-zinc-300">{t.description || '—'}</td>
                  <td className="py-3 px-4 text-xs font-bold">{formatTND(t.amount)}</td>
                  <td className="py-3 px-4 text-xs">{recorderName(t.recorded_by)}</td>
                  {canMutateFinance && (
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTx(t);
                            setTxType(t.type);
                            setTxCategory(t.category);
                            setTxAmount(String(t.amount));
                            setTxDate(t.transaction_date);
                            setTxDesc(t.description);
                            setTxSeasonId(t.season_id ?? '');
                            setShowModal(true);
                          }}
                          className="rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1 text-xs"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTx(t.id)}
                          className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 p-1.5 rounded-lg"
                          aria-label="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal open={showModal} onClose={() => setShowModal(false)} title={editingTx ? 'تعديل معاملة مالية' : 'تسجيل معاملة مالية'}>
        <form onSubmit={saveTx} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">النوع</label>
              <select value={txType} onChange={(e) => setTxType(e.target.value as 'income' | 'expense')} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                <option value="income">مدخول</option>
                <option value="expense">مصروف</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الموسم</label>
              <select value={txSeasonId} onChange={(e) => setTxSeasonId(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                <option value="">-- بدون موسم --</option>
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">التصنيف *</label>
              <input type="text" required value={txCategory} onChange={(e) => setTxCategory(e.target.value)} placeholder="نشاط / مخيم / معدات / اشتراكات" className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">المبلغ (د.ت) *</label>
              <input type="number" step="0.001" min="0.001" required value={txAmount} onChange={(e) => setTxAmount(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">تاريخ العملية *</label>
            <input type="date" required value={txDate} onChange={(e) => setTxDate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">التفاصيل</label>
            <textarea rows={2} value={txDesc} onChange={(e) => setTxDesc(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            حفظ المعاملة
          </button>
        </form>
      </Modal>
    </div>
  );
};
