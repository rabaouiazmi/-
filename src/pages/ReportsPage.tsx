import React, { useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../hooks/useAuth';
import { formatErrorForUser, toIsoString } from '../services/firestoreHelpers';
import { formatTND, Season, Team } from '../types/domain';
import { buildPrintableReportNode, exportHtmlElementToPdf, exportToExcel } from '../services/exportService';
import { useToast } from '../components/Toast';

type ReportType =
  | 'comprehensive'
  | 'members'
  | 'attendance'
  | 'subscriptions'
  | 'finance'
  | 'activities'
  | 'teams'
  | 'annual_season'
  | 'inventory'
  | 'trips'
  | 'meetings'
  | 'tasks';

const REPORT_LABELS: Record<ReportType, string> = {
  comprehensive: '1. التقرير الشامل للفوج',
  members: '2. قائمة الكشافين',
  attendance: '3. تقرير الحضور والغياب',
  subscriptions: '4. تقرير الاشتراكات',
  finance: '5. التقرير المالي',
  activities: '6. تقرير الأنشطة',
  teams: '7. تقرير كل فرقة',
  annual_season: '8. التقرير السنوي للموسم',
  inventory: '9. تقرير المخزون',
  trips: '10. تقرير الرحلات والمخيمات',
  meetings: '11. تقرير اجتماعات القادة',
  tasks: '12. تقرير التكليفات',
};

export const ReportsPage: React.FC = () => {
  const { troop, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [reportType, setReportType] = useState<ReportType>('comprehensive');
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [seasonFilter, setSeasonFilter] = useState('all');
  const [teamFilter, setTeamFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<(string | number)[][]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!troop) return;
    const tid = troop.id;
    Promise.all([
      getDocs(query(collection(db, 'troops', tid, 'seasons'), where('troop_id', '==', tid), limit(100))),
      getDocs(query(collection(db, 'troops', tid, 'teams'), where('troop_id', '==', tid), limit(100))),
    ])
      .then(([sSnap, tSnap]) => {
        setSeasons(
          sSnap.docs
            .map((d) => {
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
            })
            .sort((a, b) => b.start_date.localeCompare(a.start_date))
        );
        setTeams(
          tSnap.docs
            .map((d) => {
              const r = d.data();
              return {
                id: d.id,
                troop_id: String(r.troop_id),
                name: String(r.name ?? ''),
                age_group: String(r.age_group ?? ''),
                leader_id: r.leader_id ? String(r.leader_id) : null,
                assistant_leader_id: r.assistant_leader_id ? String(r.assistant_leader_id) : null,
                is_archived: Boolean(r.is_archived),
                archived_at: r.archived_at ? String(r.archived_at) : null,
                created_at: toIsoString(r.created_at),
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
        );
      })
      .catch((err) => showError(formatErrorForUser(err)));
  }, [troop, showError]);

  const generateReportData = async () => {
    if (!troop) return;
    setLoading(true);
    const tid = troop.id;

    try {
      let cols: string[] = [];
      let dataRows: (string | number)[][] = [];

      if (reportType === 'members' || reportType === 'comprehensive') {
        const snap = await getDocs(
          query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))
        );
        const list = snap.docs
          .map((d) => d.data())
          .filter((m) => teamFilter === 'all' || m.team_id === teamFilter);
        cols = ['الاسم واللقب', 'الفرقة', 'الولادة', 'الهاتف', 'الولي', 'هاتف الولي', 'تاريخ الانضمام'];
        dataRows = list.map((m) => [
          `${String(m.first_name ?? '')} ${String(m.last_name ?? '')}`,
          teams.find((t) => t.id === m.team_id)?.name ?? '—',
          String(m.birth_date || '—'),
          String(m.phone || '—'),
          String(m.guardian_name || '—'),
          String(m.guardian_phone || '—'),
          String(m.joined_scouts_at || '—'),
        ]);
      } else if (reportType === 'attendance') {
        const [attSnap, mSnap, aSnap] = await Promise.all([
          getDocs(query(collection(db, 'troops', tid, 'attendance'), where('troop_id', '==', tid), limit(1000))),
          getDocs(query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))),
          getDocs(query(collection(db, 'troops', tid, 'activities'), where('troop_id', '==', tid), limit(300))),
        ]);
        const memMap = new Map(mSnap.docs.map((d) => [d.id, d.data()]));
        const actMap = new Map(aSnap.docs.map((d) => [d.id, d.data()]));

        const filtered = attSnap.docs
          .map((d) => d.data())
          .filter((r) => {
            if (seasonFilter !== 'all' && r.season_id !== seasonFilter) return false;
            if (teamFilter !== 'all' && r.team_id !== teamFilter) return false;
            return true;
          });

        cols = ['الكشاف', 'النشاط', 'التاريخ', 'الحالة', 'الملاحظة'];
        dataRows = filtered.map((r) => {
          const m = memMap.get(String(r.member_id));
          const a = actMap.get(String(r.activity_id));
          return [
            m ? `${String(m.first_name ?? '')} ${String(m.last_name ?? '')}` : '—',
            a ? String(a.title ?? '—') : '—',
            a ? String(a.activity_date ?? '—') : toIsoString(r.created_at).slice(0, 10),
            r.status === 'present' ? 'حاضر' : r.status === 'absent' ? 'غائب' : r.status === 'late' ? 'متأخر' : 'مبرر',
            String(r.justification || '—'),
          ];
        });
      } else if (reportType === 'subscriptions') {
        const [subSnap, mSnap] = await Promise.all([
          getDocs(query(collection(db, 'troops', tid, 'subscriptions'), where('troop_id', '==', tid), limit(1000))),
          getDocs(query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))),
        ]);
        const memMap = new Map(mSnap.docs.map((d) => [d.id, d.data()]));
        const filtered = subSnap.docs
          .map((d) => d.data())
          .filter((r) => seasonFilter === 'all' || r.season_id === seasonFilter);

        cols = ['الكشاف', 'الموسم', 'المطلوب', 'المدفوع', 'الحالة'];
        dataRows = filtered.map((r) => {
          const m = memMap.get(String(r.member_id));
          const s = seasons.find((sn) => sn.id === r.season_id);
          return [
            m ? `${String(m.first_name ?? '')} ${String(m.last_name ?? '')}` : '—',
            s?.name ?? '—',
            formatTND(Number(r.amount_due ?? 0)),
            formatTND(Number(r.amount_paid ?? 0)),
            r.status === 'paid' ? 'مدفوع' : 'غير مدفوع',
          ];
        });
      } else if (reportType === 'finance') {
        if (!can('finance', 'view')) {
          showError('ليس لديك صلاحية الاطلاع على التقارير المالية');
          setColumns([]);
          setRows([]);
          setLoading(false);
          return;
        }
        const snap = await getDocs(
          query(collection(db, 'troops', tid, 'transactions'), where('troop_id', '==', tid), limit(500))
        );
        const list = snap.docs
          .map((d) => d.data())
          .filter((t) => {
            if (t.is_deleted === true) return false;
            if (seasonFilter !== 'all' && t.season_id !== seasonFilter) return false;
            if (dateFrom && String(t.transaction_date ?? '') < dateFrom) return false;
            if (dateTo && String(t.transaction_date ?? '') > dateTo) return false;
            return true;
          })
          .sort((a, b) => String(b.transaction_date ?? '').localeCompare(String(a.transaction_date ?? '')));
        cols = ['التاريخ', 'النوع', 'التصنيف', 'المبلغ', 'الوصف'];
        dataRows = list.map((t) => [
          String(t.transaction_date ?? '—'),
          t.type === 'income' ? 'مدخول' : 'مصروف',
          String(t.category ?? '—'),
          formatTND(Number(t.amount ?? 0)),
          String(t.description || '—'),
        ]);
      } else if (reportType === 'activities') {
        const snap = await getDocs(
          query(collection(db, 'troops', tid, 'activities'), where('troop_id', '==', tid), limit(500))
        );
        const list = snap.docs
          .map((d) => d.data())
          .filter((a) => {
            if (seasonFilter !== 'all' && a.season_id !== seasonFilter) return false;
            if (teamFilter !== 'all' && a.team_id !== teamFilter) return false;
            if (dateFrom && String(a.activity_date ?? '') < dateFrom) return false;
            if (dateTo && String(a.activity_date ?? '') > dateTo) return false;
            return true;
          })
          .sort((a, b) => String(b.activity_date ?? '').localeCompare(String(a.activity_date ?? '')));
        cols = ['النشاط', 'التاريخ', 'المكان', 'المصاريف', 'التقييم'];
        dataRows = list.map((a) => [
          String(a.title ?? '—'),
          String(a.activity_date ?? '—'),
          String(a.location || '—'),
          formatTND(Number(a.expenses_amount ?? 0)),
          String(a.evaluation_summary || '—'),
        ]);
      } else if (reportType === 'teams') {
        const mSnap = await getDocs(
          query(
            collection(db, 'troops', tid, 'members'),
            where('troop_id', '==', tid),
            where('status', '==', 'active'),
            limit(500)
          )
        );
        const mList = mSnap.docs.map((d) => d.data());
        cols = ['الفرقة', 'الفئة العمرية', 'عدد الكشافين', 'الحالة'];
        dataRows = teams.map((t) => [
          t.name,
          t.age_group || '—',
          mList.filter((m) => m.team_id === t.id).length,
          t.is_archived ? 'مؤرشفة' : 'نشطة',
        ]);
      } else if (reportType === 'annual_season') {
        cols = ['الموسم', 'البداية', 'النهاية', 'الاشتراك', 'الحالة'];
        dataRows = seasons.map((s) => [
          s.name,
          s.start_date,
          s.end_date,
          formatTND(s.subscription_fee),
          s.status === 'active' ? 'نشط' : s.status === 'archived' ? 'مؤرشف' : 'قادم',
        ]);
      } else if (reportType === 'inventory') {
        const snap = await getDocs(
          query(collection(db, 'troops', tid, 'inventory_items'), where('troop_id', '==', tid), limit(500))
        );
        cols = ['الصنف', 'التصنيف', 'الكمية الكلية', 'المتوفر', 'الحالة', 'المكان'];
        dataRows = snap.docs.map((d) => {
          const i = d.data();
          return [
            String(i.name ?? ''),
            String(i.category ?? ''),
            Number(i.quantity ?? 0),
            Number(i.available_quantity ?? 0),
            String(i.condition ?? ''),
            String(i.storage_location || '—'),
          ];
        });
      } else if (reportType === 'trips') {
        const snap = await getDocs(
          query(collection(db, 'troops', tid, 'trips'), where('troop_id', '==', tid), limit(200))
        );
        cols = ['الرحلة / المخيم', 'البداية', 'النهاية', 'المكان', 'الميزانية', 'المصاريف'];
        dataRows = snap.docs.map((d) => {
          const t = d.data();
          return [
            String(t.title ?? ''),
            String(t.start_date ?? ''),
            String(t.end_date ?? ''),
            String(t.location || '—'),
            formatTND(Number(t.budget ?? 0)),
            formatTND(Number(t.expenses ?? 0)),
          ];
        });
      } else if (reportType === 'meetings') {
        const snap = await getDocs(
          query(collection(db, 'troops', tid, 'meetings'), where('troop_id', '==', tid), limit(300))
        );
        cols = ['الاجتماع', 'التاريخ', 'المكان', 'عدد الحضور', 'القرارات'];
        dataRows = snap.docs.map((d) => {
          const m = d.data();
          return [
            String(m.title ?? ''),
            String(m.meeting_date ?? ''),
            String(m.location || '—'),
            Array.isArray(m.present_leader_ids) ? m.present_leader_ids.length : 0,
            String(m.decisions || '—'),
          ];
        });
      } else if (reportType === 'tasks') {
        const snap = await getDocs(
          query(collection(db, 'troops', tid, 'tasks'), where('troop_id', '==', tid), limit(300))
        );
        cols = ['الرقم', 'المهمة', 'تاريخ الإصدار', 'الأجل', 'الحالة'];
        dataRows = snap.docs.map((d) => {
          const t = d.data();
          return [
            String(t.task_number ?? ''),
            String(t.title ?? ''),
            String(t.issued_date ?? ''),
            String(t.due_date || '—'),
            String(t.status ?? ''),
          ];
        });
      }

      setColumns(cols);
      setRows(dataRows);
    } catch (err) {
      showError(formatErrorForUser(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void generateReportData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, seasonFilter, teamFilter, dateFrom, dateTo, seasons.length, teams.length]);

  const handleExportPdf = async () => {
    if (!troop) return;
    const node = buildPrintableReportNode({
      troopName: troop.name,
      title: REPORT_LABELS[reportType],
      subtitle: `إجمالي السجلات: ${rows.length}`,
      columns,
      rows,
    });
    document.body.appendChild(node);
    try {
      await exportHtmlElementToPdf(node, `${REPORT_LABELS[reportType]}-${new Date().toISOString().slice(0, 10)}`);
      showSuccess('تم تصدير التقرير بصيغة PDF بنجاح');
    } finally {
      node.remove();
    }
  };

  const handleExportExcel = () => {
    const sheetRows = rows.map((r) => {
      const obj: Record<string, unknown> = {};
      columns.forEach((c, idx) => {
        obj[c] = r[idx];
      });
      return obj;
    });
    exportToExcel([{ sheetName: 'التقرير', rows: sheetRows }], `${REPORT_LABELS[reportType]}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    showSuccess('تم تصدير التقرير بصيغة Excel بنجاح');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">مركز التقارير والتصدير</h1>
          <p className="text-xs text-stone-500">تصدير معتمد بصيغتي PDF وExcel مع الفلترة حسب الموسم والفرقة والتاريخ</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white px-4 py-2.5 text-xs font-bold min-h-[40px]"
          >
            <FileDown className="w-4 h-4" />
            <span>تصدير PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white px-4 py-2.5 text-xs font-bold min-h-[40px]"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>تصدير Excel</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3 rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
        <div className="md:col-span-2">
          <label className="block text-xs font-semibold mb-1">نوع التقرير</label>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950"
          >
            {(Object.keys(REPORT_LABELS) as ReportType[]).map((rt) => (
              <option key={rt} value={rt}>{REPORT_LABELS[rt]}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">الموسم</label>
          <select value={seasonFilter} onChange={(e) => setSeasonFilter(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
            <option value="all">جميع المواسم</option>
            {seasons.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">الفرقة</label>
          <select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
            <option value="all">جميع الفرق</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold mb-1">من</label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-2 py-2 text-xs bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">إلى</label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-2 py-2 text-xs bg-white dark:bg-zinc-950" />
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-stone-500">جاري تجهيز التقرير...</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-500">لا توجد بيانات مطابقة لهذا التقرير.</div>
        ) : (
          <table className="w-full text-sm text-right">
            <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600">
              <tr>
                {columns.map((col) => (
                  <th key={col} className="py-3 px-4">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-zinc-800 tabular-nums">
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) => (
                    <td key={j} className="py-2.5 px-4 text-xs">{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
