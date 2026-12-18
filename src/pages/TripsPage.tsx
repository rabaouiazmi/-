import React, { useCallback, useEffect, useState } from 'react';
import { Compass, Plus, ShieldCheck } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../hooks/useAuth';
import {
  formatErrorForUser,
  handleFirestoreError,
  newDocId,
  OperationType,
  toIsoString,
  writeAuditLog,
} from '../services/firestoreHelpers';
import { formatTND, Member, Season, Trip } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';

interface ConsentRow {
  id: string;
  member_id: string;
  status: 'pending' | 'approved' | 'declined';
  notes: string;
}

export const TripsPage: React.FC = () => {
  const { troop, profile, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [trips, setTrips] = useState<Trip[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [location, setLocation] = useState('');
  const [program, setProgram] = useState('');
  const [budget, setBudget] = useState('0');
  const [expenses, setExpenses] = useState('0');
  const [finalReport, setFinalReport] = useState('');

  // Consents modal
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [consents, setConsents] = useState<ConsentRow[]>([]);
  const isGeneralSecretary = profile?.role === 'general_secretary';

  const loadTrips = useCallback(async () => {
    if (!troop) return;
    try {
      const [tSnap, mSnap, sSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', troop.id, 'trips'), where('troop_id', '==', troop.id), limit(200))),
        getDocs(
          query(
            collection(db, 'troops', troop.id, 'members'),
            where('troop_id', '==', troop.id),
            where('status', '==', 'active'),
            limit(500)
          )
        ),
        getDocs(query(collection(db, 'troops', troop.id, 'seasons'), where('troop_id', '==', troop.id), limit(50))),
      ]);

      const tList: Trip[] = tSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            troop_id: String(r.troop_id),
            season_id: r.season_id ? String(r.season_id) : null,
            title: String(r.title ?? ''),
            start_date: String(r.start_date ?? ''),
            end_date: String(r.end_date ?? ''),
            location: String(r.location ?? ''),
            program: String(r.program ?? ''),
            budget: Number(r.budget ?? 0),
            expenses: Number(r.expenses ?? 0),
            final_report: String(r.final_report ?? ''),
            is_archived: Boolean(r.is_archived),
            created_at: toIsoString(r.created_at),
          };
        })
        .sort((a, b) => b.start_date.localeCompare(a.start_date));

      const mList: Member[] = mSnap.docs
        .map((d) => {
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
            private_notes: String(r.private_notes ?? ''),
            status: (r.status as Member['status']) ?? 'active',
            created_at: toIsoString(r.created_at),
          };
        })
        .sort((a, b) => a.first_name.localeCompare(b.first_name, 'ar'));

      const sList: Season[] = sSnap.docs.map((d) => {
        const r = d.data();
        return {
          id: d.id,
          troop_id: String(r.troop_id),
          name: String(r.name ?? ''),
          start_date: String(r.start_date ?? ''),
          end_date: String(r.end_date ?? ''),
          subscription_fee: Number(r.subscription_fee ?? 0),
          status: (r.status as Season['status']) ?? 'upcoming',
          auto_created: Boolean(r.auto_created),
          created_at: toIsoString(r.created_at),
        };
      });

      setTrips(tList);
      setMembers(mList);
      setSeasons(sList);
    } catch (err) {
      showError(formatErrorForUser(err));
    }
  }, [troop, showError]);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  const createTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile) return;
    setSaving(true);
    const tripId = newDocId();
    const activeSeason = seasons.find((s) => s.status === 'active');

    try {
      await setDoc(doc(db, 'troops', troop.id, 'trips', tripId), {
        id: tripId,
        troop_id: troop.id,
        season_id: activeSeason?.id ?? '',
        title: title.trim().slice(0, 140),
        start_date: startDate,
        end_date: endDate,
        location: location.trim().slice(0, 140),
        program: program.trim().slice(0, 1500),
        budget: Math.max(0, Number(budget) || 0),
        expenses: Math.max(0, Number(expenses) || 0),
        final_report: finalReport.trim().slice(0, 2000),
        is_archived: false,
        created_by: profile.id,
        created_at: serverTimestamp(),
      });

      await writeAuditLog({
        troopId: troop.id,
        actorId: profile.id,
        actorName: `${profile.first_name} ${profile.last_name}`.trim() || profile.username,
        action: 'create_trip',
        section: 'trips',
        recordId: tripId,
        details: title.trim(),
      });

      showSuccess('تم تسجيل الرحلة أو المخيم بنجاح');
      setShowCreate(false);
      setTitle('');
      setLocation('');
      setProgram('');
      setBudget('0');
      setExpenses('0');
      setFinalReport('');
      await loadTrips();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troop.id}/trips/${tripId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    } finally {
      setSaving(false);
    }
  };

  const openConsents = async (trip: Trip) => {
    if (!troop) return;
    setActiveTrip(trip);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'troops', troop.id, 'guardian_consents'),
          where('troop_id', '==', troop.id),
          where('trip_id', '==', trip.id),
          limit(500)
        )
      );
      setConsents(
        snap.docs.map((d) => {
          const r = d.data();
          return {
            id: d.id,
            member_id: String(r.member_id),
            status: (r.status as ConsentRow['status']) ?? 'pending',
            notes: String(r.notes ?? ''),
          };
        })
      );
    } catch (err) {
      showError(formatErrorForUser(err));
    }
  };

  const setConsentStatus = async (memberId: string, status: ConsentRow['status']) => {
    if (!isGeneralSecretary || !activeTrip || !troop || !profile) return;
    const consentId = `${activeTrip.id}_${memberId}`;
    try {
      await setDoc(doc(db, 'troops', troop.id, 'guardian_consents', consentId), {
        id: consentId,
        troop_id: troop.id,
        trip_id: activeTrip.id,
        member_id: memberId,
        status,
        notes: '',
        recorded_by: profile.id,
        updated_at: serverTimestamp(),
      });
      await openConsents(activeTrip);
      showSuccess('تم تحديث موافقة الولي');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${troop.id}/guardian_consents/${consentId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">الرحلات والمخيمات الكشفية</h1>
          <p className="text-xs text-stone-500">تسجيل موافقات الأولياء محصور بالكاتب العام فقط دون روابط خارجية</p>
        </div>
        {(profile?.role === 'troop_leader' || profile?.role === 'deputy_leader' || isGeneralSecretary || can('trips', 'create')) && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة رحلة / مخيم</span>
          </button>
        )}
      </div>

      {trips.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 text-center text-sm text-stone-500">
          لا توجد رحلات أو مخيمات مسجلة بعد.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {trips.map((tr) => (
            <div key={tr.id} className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <Compass className="w-4 h-4 text-orange-600" />
                  {tr.title}
                </h3>
                <span className="text-xs text-stone-500 tabular-nums">
                  {tr.start_date} ← {tr.end_date}
                </span>
              </div>
              <p className="text-xs text-stone-600 dark:text-zinc-300">{tr.program || '—'}</p>
              <div className="flex items-center justify-between text-xs text-stone-500 pt-2 border-t border-stone-100 dark:border-zinc-800">
                <span>المكان: {tr.location || '—'}</span>
                <span className="tabular-nums">الميزانية: {formatTND(tr.budget)} · المصاريف: {formatTND(tr.expenses)}</span>
              </div>
              <button
                type="button"
                onClick={() => openConsents(tr)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 px-3 py-1.5 text-xs font-semibold"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>سجل موافقات الأولياء</span>
              </button>
            </div>
          ))}
        </div>
      )}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="إضافة رحلة أو مخيم كشفي">
        <form onSubmit={createTrip} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">اسم الرحلة أو المخيم *</label>
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">تاريخ البداية *</label>
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">تاريخ النهاية *</label>
              <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">المكان</label>
              <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الميزانية (د.ت)</label>
              <input type="number" step="0.001" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">المصاريف الفعلية (د.ت)</label>
            <input type="number" step="0.001" min={0} value={expenses} onChange={(e) => setExpenses(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">البرنامج</label>
            <textarea rows={2} value={program} onChange={(e) => setProgram(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">التقرير الختامي</label>
            <textarea rows={2} value={finalReport} onChange={(e) => setFinalReport(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white py-2.5 text-sm font-bold min-h-[44px]"
          >
            {saving ? 'جاري الحفظ...' : 'حفظ الرحلة'}
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(activeTrip)}
        onClose={() => setActiveTrip(null)}
        title={`موافقات الأولياء: ${activeTrip?.title ?? ''}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-3">
          {!isGeneralSecretary && (
            <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-xl">
              للاطلاع فقط — تسجيل وتعديل موافقات الأولياء محصور بالكاتب العام.
            </p>
          )}
          <div className="max-h-80 overflow-y-auto divide-y divide-stone-100 dark:divide-zinc-800">
            {members.length === 0 ? (
              <p className="py-6 text-center text-xs text-stone-500">لا يوجد كشافون نشطون مسجلون حالياً.</p>
            ) : (
              members.map((m) => {
                const rec = consents.find((c) => c.member_id === m.id);
                const st = rec?.status ?? 'pending';
                return (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold">{m.first_name} {m.last_name}</div>
                      <div className="text-stone-500">الولي: {m.guardian_name || '—'} · {m.guardian_phone || '—'}</div>
                    </div>
                    <select
                      disabled={!isGeneralSecretary}
                      value={st}
                      onChange={(e) => setConsentStatus(m.id, e.target.value as ConsentRow['status'])}
                      className="rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1.5 bg-white dark:bg-zinc-950 font-semibold"
                    >
                      <option value="pending">لم يتم استلام الموافقة</option>
                      <option value="approved">موافق</option>
                      <option value="declined">غير موافق</option>
                    </select>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
