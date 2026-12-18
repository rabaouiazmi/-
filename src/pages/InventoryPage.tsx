import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Package, Plus } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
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
} from '../services/firestoreHelpers';
import { InventoryItem } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';

const CATEGORY_LABELS: Record<InventoryItem['category'], string> = {
  tents: 'الخيام',
  scout_gear: 'المعدات الكشفية',
  uniforms: 'الزي الرسمي',
  badges: 'الشارات',
  tools_supplies: 'الأدوات واللوازم',
  other: 'مواد أخرى',
};

const CONDITION_LABELS: Record<InventoryItem['condition'], string> = {
  excellent: 'ممتازة',
  good: 'جيدة',
  fair: 'متوسطة',
  damaged: 'تالف',
  lost: 'مفقود',
};

export const InventoryPage: React.FC = () => {
  const { troop, profile, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [catFilter, setCatFilter] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<InventoryItem['category']>('tents');
  const [quantity, setQuantity] = useState('1');
  const [condition, setCondition] = useState<InventoryItem['condition']>('good');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');

  const [movingItem, setMovingItem] = useState<InventoryItem | null>(null);
  const [moveType, setMoveType] = useState<'addition' | 'adjustment' | 'shortage' | 'damage' | 'loan' | 'return'>('loan');
  const [moveQty, setMoveQty] = useState('1');
  const [borrowerName, setBorrowerName] = useState('');
  const [moveNotes, setMoveNotes] = useState('');

  const canManage = profile?.role === 'quartermaster' || can('inventory', 'edit');

  const loadItems = useCallback(async () => {
    if (!troop) return;
    try {
      const tid = troop.id;
      const snap = await getDocs(
        query(collection(db, 'troops', tid, 'inventory_items'), where('troop_id', '==', tid), limit(300))
      );
      setItems(
        snap.docs
          .filter((d) => d.data().is_archived !== true)
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              name: String(r.name ?? ''),
              category: r.category as InventoryItem['category'],
              quantity: Number(r.quantity ?? 0),
              available_quantity: Number(r.available_quantity ?? 0),
              condition: r.condition as InventoryItem['condition'],
              storage_location: String(r.storage_location ?? ''),
              notes: String(r.notes ?? ''),
              is_archived: Boolean(r.is_archived),
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
      );
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل المخزون'));
    }
  }, [troop, showError]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const createItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile) return;
    const qty = Math.max(0, Number(quantity));
    const itemId = newDocId();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'inventory_items', itemId), {
        id: itemId,
        troop_id: troop.id,
        name: name.trim(),
        category,
        quantity: qty,
        available_quantity: qty,
        condition,
        storage_location: location.trim(),
        notes: notes.trim(),
        is_archived: false,
        created_by: profile.id,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      showSuccess('تمت إضافة الصنف إلى مخزون الفوج');
      setShowAdd(false);
      setName('');
      await loadItems();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troop.id}/inventory_items/${itemId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر إضافة الصنف'));
      }
    }
  };

  const recordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movingItem || !troop || !profile) return;
    const qty = Math.max(1, Number(moveQty));
    const tid = troop.id;
    const movId = newDocId();

    try {
      await runTransaction(db, async (tx) => {
        const itemRef = doc(db, 'troops', tid, 'inventory_items', movingItem.id);
        const itemSnap = await tx.get(itemRef);
        if (!itemSnap.exists()) throw new Error('الصنف غير موجود');

        const curQty = Number(itemSnap.data().quantity ?? 0);
        const curAvail = Number(itemSnap.data().available_quantity ?? 0);
        let nextQty = curQty;
        let nextAvail = curAvail;

        if (moveType === 'addition') {
          nextQty = curQty + qty;
          nextAvail = curAvail + qty;
        } else if (moveType === 'loan') {
          nextAvail = Math.max(0, curAvail - qty);
        } else if (moveType === 'return') {
          nextAvail = Math.min(curQty, curAvail + qty);
        } else if (moveType === 'shortage' || moveType === 'damage') {
          nextQty = Math.max(0, curQty - qty);
          nextAvail = Math.min(nextQty, Math.max(0, curAvail - qty));
        }

        const now = serverTimestamp();
        tx.set(doc(db, 'troops', tid, 'inventory_movements', movId), {
          id: movId,
          troop_id: tid,
          item_id: movingItem.id,
          movement_type: moveType,
          quantity_delta: qty,
          borrower_name: borrowerName.trim(),
          notes: moveNotes.trim(),
          recorded_by: profile.id,
          created_at: now,
        });

        tx.update(itemRef, {
          quantity: nextQty,
          available_quantity: nextAvail,
          updated_at: now,
        });
      });

      showSuccess('تم تسجيل حركة المخزون وتحديث الكمية بنجاح');
      setMovingItem(null);
      await loadItems();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${tid}/inventory_movements/${movId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تسجيل الحركة'));
      }
    }
  };

  const filtered = items.filter((i) => catFilter === 'all' || i.category === catFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">إدارة المخزون وحافظ الأثاث</h1>
          <p className="text-xs text-stone-500">متابعة الخيام، المعدات الكشفية، الزي الرسمي، الشارات، الإعارة والإرجاع</p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة معدات</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setCatFilter('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
            catFilter === 'all' ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800'
          }`}
        >
          الكل ({items.length})
        </button>
        {(Object.keys(CATEGORY_LABELS) as InventoryItem['category'][]).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCatFilter(cat)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              catFilter === cat ? 'bg-emerald-700 text-white' : 'bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800'
            }`}
          >
            {CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-500">لا توجد أصناف في هذا التصنيف.</div>
        ) : (
          <table className="w-full text-sm text-right">
            <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600">
              <tr>
                <th className="py-3 px-4">الصنف</th>
                <th className="py-3 px-4">التصنيف</th>
                <th className="py-3 px-4">الكمية الكلية</th>
                <th className="py-3 px-4">المتوفر حالياً</th>
                <th className="py-3 px-4">الحالة</th>
                <th className="py-3 px-4">مكان التخزين</th>
                {canManage && <th className="py-3 px-4">حركات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-zinc-800 tabular-nums">
              {filtered.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 px-4">
                    <div className="font-bold flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-emerald-700" />
                      {item.name}
                    </div>
                    {item.notes && <div className="text-xs text-stone-500">{item.notes}</div>}
                  </td>
                  <td className="py-3 px-4 text-xs">{CATEGORY_LABELS[item.category]}</td>
                  <td className="py-3 px-4 text-xs font-bold">{item.quantity}</td>
                  <td className="py-3 px-4 text-xs font-bold text-emerald-700">{item.available_quantity}</td>
                  <td className="py-3 px-4 text-xs">{CONDITION_LABELS[item.condition]}</td>
                  <td className="py-3 px-4 text-xs">{item.storage_location || '—'}</td>
                  {canManage && (
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          setMovingItem(item);
                          setMoveType('loan');
                          setMoveQty('1');
                          setBorrowerName('');
                          setMoveNotes('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>إعارة / حركة</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="إضافة صنف إلى المخزون">
        <form onSubmit={createItem} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">اسم الصنف *</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">التصنيف</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as InventoryItem['category'])} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                {(Object.keys(CATEGORY_LABELS) as InventoryItem['category'][]).map((c) => (
                  <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الكمية *</label>
              <input type="number" min={0} required value={quantity} onChange={(e) => setQuantity(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الحالة</label>
              <select value={condition} onChange={(e) => setCondition(e.target.value as InventoryItem['condition'])} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                {(Object.keys(CONDITION_LABELS) as InventoryItem['condition'][]).map((c) => (
                  <option key={c} value={c}>{CONDITION_LABELS[c]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">مكان التخزين</label>
              <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">ملاحظات</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 text-white py-2.5 text-sm font-bold min-h-[44px]">
            حفظ الصنف
          </button>
        </form>
      </Modal>

      <Modal open={Boolean(movingItem)} onClose={() => setMovingItem(null)} title={`تسجيل حركة: ${movingItem?.name ?? ''}`}>
        <form onSubmit={recordMovement} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">نوع الحركة</label>
              <select value={moveType} onChange={(e) => setMoveType(e.target.value as typeof moveType)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                <option value="loan">تسجيل إعارة</option>
                <option value="return">تسجيل إرجاع</option>
                <option value="addition">إضافة كمية</option>
                <option value="shortage">تسجيل نقص</option>
                <option value="damage">تسجيل تالف</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الكمية *</label>
              <input type="number" min={1} required value={moveQty} onChange={(e) => setMoveQty(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
          </div>
          {(moveType === 'loan' || moveType === 'return') && (
            <div>
              <label className="block text-xs font-semibold mb-1">اسم المستعير / القائد</label>
              <input type="text" value={borrowerName} onChange={(e) => setBorrowerName(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">ملاحظات</label>
            <input type="text" value={moveNotes} onChange={(e) => setMoveNotes(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 text-white py-2.5 text-sm font-bold min-h-[44px]">
            تأكيد الحركة
          </button>
        </form>
      </Modal>
    </div>
  );
};
