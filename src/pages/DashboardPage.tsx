import React, { useEffect, useState } from 'react';
import {
  Activity as ActivityIcon,
  Banknote,
  Calendar,
  CheckSquare,
  Shield,
  Users,
  Vote,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { useAuth } from '../hooks/useAuth';
import { db } from '../firebase';
import {
  formatErrorForUser,
  handleFirestoreError,
  OperationType,
  toIsoString,
} from '../services/firestoreHelpers';
import { formatTND, Season } from '../types/domain';
import { BarComparisonChart, DonutMetricChart } from '../components/SimpleCharts';
import { useToast } from '../components/Toast';

interface SeasonMetrics {
  seasonId: string;
  seasonName: string;
  membersCount: number;
  leadersCount: number;
  activitiesCount: number;
  attendanceRate: number;
  paidSubs: number;
  unpaidSubs: number;
  income: number;
  expense: number;
}

export const DashboardPage: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { troop, profile, can } = useAuth();
  const { showError } = useToast();
  const [loading, setLoading] = useState(true);

  const [membersCount, setMembersCount] = useState(0);
  const [leadersCount, setLeadersCount] = useState(0);
  const [teamsCount, setTeamsCount] = useState(0);
  const [paidSubs, setPaidSubs] = useState(0);
  const [unpaidSubs, setUnpaidSubs] = useState(0);
  const [totalIncome, setTotalIncome] = useState(0);
  const [totalExpense, setTotalExpense] = useState(0);
  const [attendanceStats, setAttendanceStats] = useState({ present: 0, absent: 0, late: 0, excused: 0 });
  const [recentActivities, setRecentActivities] = useState<Array<{ id: string; title: string; activity_date: string; location: string }>>([]);
  const [openProposals, setOpenProposals] = useState<Array<{ id: string; title: string; status: string }>>([]);

  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeasonIds, setSelectedSeasonIds] = useState<string[]>([]);
  const [comparisonData, setComparisonData] = useState<SeasonMetrics[]>([]);

  useEffect(() => {
    if (!troop) return;
    const load = async () => {
      setLoading(true);
      try {
        const tid = troop.id;
        const [
          membersSnap,
          leadersSnap,
          teamsSnap,
          seasonsSnap,
          subsSnap,
          actsSnap,
          propsSnap,
          attSnap,
        ] = await Promise.all([
          getDocs(query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))),
          getDocs(query(collection(db, 'troops', tid, 'leaders'), where('troop_id', '==', tid), limit(150))),
          getDocs(query(collection(db, 'troops', tid, 'teams'), where('troop_id', '==', tid), limit(100))),
          getDocs(query(collection(db, 'troops', tid, 'seasons'), where('troop_id', '==', tid), limit(50))),
          getDocs(query(collection(db, 'troops', tid, 'subscriptions'), where('troop_id', '==', tid), limit(600))),
          getDocs(query(collection(db, 'troops', tid, 'activities'), where('troop_id', '==', tid), limit(200))),
          getDocs(query(collection(db, 'troops', tid, 'proposals'), where('troop_id', '==', tid), limit(100))),
          getDocs(query(collection(db, 'troops', tid, 'attendance'), where('troop_id', '==', tid), limit(800))),
        ]);

        const mCount = membersSnap.docs.filter((d) => d.data().status === 'active').length;
        const lCount = leadersSnap.docs.filter((d) => d.data().is_active === true).length;
        const tCount = teamsSnap.docs.filter((d) => d.data().is_archived !== true).length;

        setMembersCount(mCount);
        setLeadersCount(lCount);
        setTeamsCount(tCount);

        const sList: Season[] = seasonsSnap.docs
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

        setSeasons(sList);
        setSelectedSeasonIds(sList.slice(0, 2).map((s) => s.id));

        const subs = subsSnap.docs.map((d) => d.data());
        setPaidSubs(subs.filter((s) => s.status === 'paid').length);
        setUnpaidSubs(subs.filter((s) => s.status === 'unpaid').length);

        const actsRows = actsSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              title: String(r.title ?? ''),
              activity_date: String(r.activity_date ?? ''),
              location: String(r.location ?? ''),
              season_id: r.season_id ? String(r.season_id) : null,
            };
          })
          .sort((a, b) => b.activity_date.localeCompare(a.activity_date));

        setRecentActivities(actsRows.slice(0, 5));

        const propsRows = propsSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              title: String(r.title ?? ''),
              status: String(r.status ?? ''),
              created_at: toIsoString(r.created_at),
            };
          })
          .filter((p) => p.status === 'approved' || p.status === 'pending_approval')
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        setOpenProposals(propsRows.slice(0, 5));

        const att = attSnap.docs.map((d) => d.data());
        setAttendanceStats({
          present: att.filter((a) => a.status === 'present').length,
          absent: att.filter((a) => a.status === 'absent').length,
          late: att.filter((a) => a.status === 'late').length,
          excused: att.filter((a) => a.status === 'excused').length,
        });

        let txRows: Array<{ type: string; amount: number; season_id: string | null }> = [];
        if (can('finance', 'view')) {
          const txSnap = await getDocs(
            query(collection(db, 'troops', tid, 'transactions'), where('troop_id', '==', tid), limit(500))
          );
          txRows = txSnap.docs
            .map((d) => d.data())
            .filter((t) => t.is_deleted !== true)
            .map((t) => ({
              type: String(t.type),
              amount: Number(t.amount ?? 0),
              season_id: t.season_id ? String(t.season_id) : null,
            }));
          setTotalIncome(txRows.filter((t) => t.type === 'income').reduce((sum, t) => sum + t.amount, 0));
          setTotalExpense(txRows.filter((t) => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0));
        }

        const metrics: SeasonMetrics[] = sList.map((s) => {
          const sSubs = subs.filter((x) => x.season_id === s.id);
          const sActs = actsRows.filter((x) => x.season_id === s.id);
          const sAtt = att.filter((x) => x.season_id === s.id);
          const sPresent = sAtt.filter((x) => x.status === 'present' || x.status === 'late').length;
          const sTx = txRows.filter((x) => x.season_id === s.id);

          return {
            seasonId: s.id,
            seasonName: s.name,
            membersCount: sSubs.length || mCount,
            leadersCount: lCount,
            activitiesCount: sActs.length,
            attendanceRate: sAtt.length > 0 ? Math.round((sPresent / sAtt.length) * 100) : 0,
            paidSubs: sSubs.filter((x) => x.status === 'paid').length,
            unpaidSubs: sSubs.filter((x) => x.status === 'unpaid').length,
            income: sTx.filter((t) => t.type === 'income').reduce((acc, t) => acc + t.amount, 0),
            expense: sTx.filter((t) => t.type === 'expense').reduce((acc, t) => acc + t.amount, 0),
          };
        });
        setComparisonData(metrics);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.LIST, `troops/${troop.id}/dashboard`);
        } catch (wrapped) {
          showError(formatErrorForUser(wrapped, 'تعذر تحميل مؤشرات لوحة القيادة'));
        }
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [troop, can, showError]);

  const toggleSeasonCompare = (id: string) => {
    setSelectedSeasonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const compared = comparisonData.filter((c) => selectedSeasonIds.includes(c.seasonId));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-extrabold text-stone-900 dark:text-zinc-100">
            لوحة قيادة {troop?.name}
          </h1>
          <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1">
            مرحباً {profile?.first_name} {profile?.last_name} · نظرة شاملة على مؤشرات الفوج
          </p>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => can('members', 'view') && onNavigate('members')}
              className="text-right rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 hover:border-emerald-600 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span>الكشافون النشطون</span>
                <Users className="w-4 h-4 text-emerald-700" />
              </div>
              <div className="text-2xl font-extrabold tabular-nums mt-2">{membersCount}</div>
              <div className="text-xs text-stone-500 mt-1">في {teamsCount} فرق كشفية</div>
            </button>

            <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span>هيئة القيادة</span>
                <Shield className="w-4 h-4 text-emerald-700" />
              </div>
              <div className="text-2xl font-extrabold tabular-nums mt-2">{leadersCount}</div>
              <div className="text-xs text-stone-500 mt-1">قائد نشط بالفوج</div>
            </div>

            <button
              type="button"
              onClick={() => can('subscriptions', 'view') && onNavigate('seasons')}
              className="text-right rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 hover:border-orange-500 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span>الاشتراكات</span>
                <CheckSquare className="w-4 h-4 text-orange-600" />
              </div>
              <div className="text-2xl font-extrabold tabular-nums mt-2">
                {paidSubs} / {paidSubs + unpaidSubs}
              </div>
              <div className="text-xs text-stone-500 mt-1">غير مدفوع: {unpaidSubs}</div>
            </button>

            {can('finance', 'view') ? (
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="text-right rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 hover:border-emerald-600 transition-colors"
              >
                <div className="flex items-center justify-between text-xs text-stone-500">
                  <span>الرصيد المالي الحالي</span>
                  <Banknote className="w-4 h-4 text-emerald-700" />
                </div>
                <div className="text-xl font-extrabold tabular-nums mt-2 text-emerald-800 dark:text-emerald-300">
                  {formatTND(totalIncome - totalExpense)}
                </div>
                <div className="text-[11px] text-stone-500 mt-1 tabular-nums">
                  مداخيل {formatTND(totalIncome)}
                </div>
              </button>
            ) : (
              <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
                <div className="flex items-center justify-between text-xs text-stone-500">
                  <span>الأنشطة المسجلة</span>
                  <ActivityIcon className="w-4 h-4 text-orange-600" />
                </div>
                <div className="text-2xl font-extrabold tabular-nums mt-2">{recentActivities.length}</div>
                <div className="text-xs text-stone-500 mt-1">آخر الأنشطة</div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <DonutMetricChart
              title="إحصائيات الحضور والغياب"
              segments={[
                { label: 'حاضر', value: attendanceStats.present, color: '#146C43' },
                { label: 'متأخر', value: attendanceStats.late, color: '#EA580C' },
                { label: 'غياب مبرر', value: attendanceStats.excused, color: '#64748B' },
                { label: 'غائب', value: attendanceStats.absent, color: '#DC2626' },
              ]}
            />

            <DonutMetricChart
              title="وضعية الاشتراكات الموسمية"
              segments={[
                { label: 'مدفوع', value: paidSubs, color: '#146C43' },
                { label: 'غير مدفوع', value: unpaidSubs, color: '#EA580C' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-emerald-700" />
                  <span>أحدث الأنشطة الكشفية</span>
                </h2>
                {can('activities', 'view') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('activities')}
                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    عرض الكل
                  </button>
                )}
              </div>
              {recentActivities.length === 0 ? (
                <p className="text-xs text-stone-400 py-6 text-center">لم تُسجّل أنشطة بعد.</p>
              ) : (
                <ul className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {recentActivities.map((a) => (
                    <li key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-stone-800 dark:text-zinc-200">{a.title}</span>
                      <span className="text-stone-500 tabular-nums">
                        {a.activity_date} {a.location ? `· ${a.location}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Vote className="w-4 h-4 text-orange-600" />
                  <span>المقترحات والتصويت الجاري</span>
                </h2>
                {can('proposals', 'view') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('proposals')}
                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    فتح القسم
                  </button>
                )}
              </div>
              {openProposals.length === 0 ? (
                <p className="text-xs text-stone-400 py-6 text-center">لا توجد مقترحات حالياً.</p>
              ) : (
                <ul className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {openProposals.map((p) => (
                    <li key={p.id} className="py-2.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-stone-800 dark:text-zinc-200">{p.title}</span>
                      <span className={p.status === 'approved' ? 'text-emerald-700 font-semibold' : 'text-amber-600 font-semibold'}>
                        {p.status === 'approved' ? 'مفتوح للتصويت' : 'بانتظار الموافقة'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-stone-900 dark:text-zinc-100">
                  لوحة المقارنة السنوية بين المواسم
                </h2>
                <p className="text-xs text-stone-500">اختر موسمين أو أكثر للمقارنة المباشرة</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {seasons.map((s) => {
                  const active = selectedSeasonIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSeasonCompare(s.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'border-stone-300 dark:border-zinc-700 text-stone-700 dark:text-zinc-300'
                      }`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {compared.length === 0 ? (
              <p className="text-xs text-stone-400 py-6 text-center">
                أضف مواسم كشفية واختر موسماً واحداً على الأقل لعرض المقارنة.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <BarComparisonChart
                    title="مقارنة الكشافين والأنشطة"
                    primaryLabel="عدد الأعضاء"
                    secondaryLabel="عدد الأنشطة"
                    data={compared.map((c) => ({
                      label: c.seasonName,
                      primary: c.membersCount,
                      secondary: c.activitiesCount,
                    }))}
                  />
                  {can('finance', 'view') && (
                    <BarComparisonChart
                      title="المقارنة المالية حسب الموسم (د.ت)"
                      primaryLabel="المداخيل"
                      secondaryLabel="المصاريف"
                      data={compared.map((c) => ({
                        label: c.seasonName,
                        primary: Math.round(c.income),
                        secondary: Math.round(c.expense),
                      }))}
                    />
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-stone-600">
                      <tr>
                        <th className="py-2.5 px-3">الموسم</th>
                        <th className="py-2.5 px-3">الكشافون</th>
                        <th className="py-2.5 px-3">القادة</th>
                        <th className="py-2.5 px-3">الأنشطة</th>
                        <th className="py-2.5 px-3">نسبة الحضور</th>
                        <th className="py-2.5 px-3">الاشتراكات المدفوعة</th>
                        {can('finance', 'view') && <th className="py-2.5 px-3">المداخيل</th>}
                        {can('finance', 'view') && <th className="py-2.5 px-3">المصاريف</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-zinc-800 tabular-nums">
                      {compared.map((c) => (
                        <tr key={c.seasonId}>
                          <td className="py-2.5 px-3 font-bold">{c.seasonName}</td>
                          <td className="py-2.5 px-3">{c.membersCount}</td>
                          <td className="py-2.5 px-3">{c.leadersCount}</td>
                          <td className="py-2.5 px-3">{c.activitiesCount}</td>
                          <td className="py-2.5 px-3">{c.attendanceRate}%</td>
                          <td className="py-2.5 px-3">{c.paidSubs} / {c.paidSubs + c.unpaidSubs}</td>
                          {can('finance', 'view') && <td className="py-2.5 px-3 text-emerald-700 font-semibold">{formatTND(c.income)}</td>}
                          {can('finance', 'view') && <td className="py-2.5 px-3 text-orange-600 font-semibold">{formatTND(c.expense)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
