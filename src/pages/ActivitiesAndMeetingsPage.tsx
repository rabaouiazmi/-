import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, FileDown, MessageSquare, Plus, Users } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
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
import { Activity, formatTND, Meeting, Member, Profile, Season, Team } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { buildPrintableReportNode, exportHtmlElementToPdf } from '../services/exportService';

interface ActivityTypeRow {
  id: string;
  name: string;
}

interface AttendanceRow {
  id: string;
  member_id: string;
  status: 'present' | 'absent' | 'late' | 'excused';
  justification: string;
}

export const ActivitiesAndMeetingsPage: React.FC = () => {
  const { troop, profile, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [tab, setTab] = useState<'activities' | 'meetings'>('activities');
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activityTypes, setActivityTypes] = useState<ActivityTypeRow[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [leaders, setLeaders] = useState<Profile[]>([]);

  const [showActModal, setShowActModal] = useState(false);
  const [aTitle, setATitle] = useState('');
  const [aTypeId, setATypeId] = useState('');
  const [aTeamId, setATeamId] = useState('');
  const [aSeasonId, setASeasonId] = useState('');
  const [aDate, setADate] = useState(new Date().toISOString().slice(0, 10));
  const [aLoc, setALoc] = useState('');
  const [aDesc, setADesc] = useState('');
  const [aProg, setAProg] = useState('');
  const [aExp, setAExp] = useState('0');
  const [aEval, setAEval] = useState('');
  const [aReport, setAReport] = useState('');
  const [newTypeName, setNewTypeName] = useState('');

  const [activeActivity, setActiveActivity] = useState<Activity | null>(null);
  const [existingAttIds, setExistingAttIds] = useState<Set<string>>(new Set());
  const [attMap, setAttMap] = useState<Record<string, { status: 'present' | 'absent' | 'late' | 'excused'; justification: string }>>({});
  const [actComments, setActComments] = useState<Array<{ id: string; user_id: string; body: string; created_at: string }>>([]);
  const [newActComment, setNewActComment] = useState('');

  const [showMeetModal, setShowMeetModal] = useState(false);
  const [mTitle, setMTitle] = useState('اجتماع مجلس القيادة');
  const [mDate, setMDate] = useState(new Date().toISOString().slice(0, 10));
  const [mTime, setMTime] = useState('18:00');
  const [mLoc, setMLoc] = useState('مقر الفوج');
  const [mAgenda, setMAgenda] = useState('');
  const [mDecisions, setMDecisions] = useState('');
  const [mNotes, setMNotes] = useState('');
  const [mPresentIds, setMPresentIds] = useState<string[]>([]);

  const loadAll = useCallback(async () => {
    if (!troop) return;
    try {
      const tid = troop.id;
      const [aSnap, atSnap, mSnap, memSnap, tSnap, sSnap, lSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', tid, 'activities'), where('troop_id', '==', tid), limit(200))),
        getDocs(query(collection(db, 'troops', tid, 'activity_types'), where('troop_id', '==', tid), limit(50))),
        getDocs(query(collection(db, 'troops', tid, 'meetings'), where('troop_id', '==', tid), limit(150))),
        getDocs(query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))),
        getDocs(query(collection(db, 'troops', tid, 'teams'), where('troop_id', '==', tid), limit(100))),
        getDocs(query(collection(db, 'troops', tid, 'seasons'), where('troop_id', '==', tid), limit(50))),
        getDocs(query(collection(db, 'troops', tid, 'leaders'), where('troop_id', '==', tid), limit(150))),
      ]);

      setActivities(
        aSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              season_id: r.season_id ? String(r.season_id) : null,
              team_id: r.team_id ? String(r.team_id) : null,
              activity_type_id: r.activity_type_id ? String(r.activity_type_id) : null,
              title: String(r.title ?? ''),
              activity_date: String(r.activity_date ?? ''),
              location: String(r.location ?? ''),
              description: String(r.description ?? ''),
              program: String(r.program ?? ''),
              expenses_amount: Number(r.expenses_amount ?? 0),
              evaluation_summary: String(r.evaluation_summary ?? ''),
              final_report: String(r.final_report ?? ''),
              is_archived: Boolean(r.is_archived),
              created_by: r.created_by ? String(r.created_by) : '',
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.activity_date.localeCompare(a.activity_date))
      );

      setActivityTypes(
        atSnap.docs
          .filter((d) => d.data().is_active !== false)
          .map((d) => ({ id: d.id, name: String(d.data().name ?? '') }))
      );

      setMeetings(
        mSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              season_id: r.season_id ? String(r.season_id) : null,
              title: String(r.title ?? ''),
              meeting_date: String(r.meeting_date ?? ''),
              meeting_time: String(r.meeting_time ?? ''),
              location: String(r.location ?? ''),
              agenda: String(r.agenda ?? ''),
              present_leader_ids: Array.isArray(r.present_leader_ids) ? r.present_leader_ids.map(String) : [],
              absent_leader_ids: Array.isArray(r.absent_leader_ids) ? r.absent_leader_ids.map(String) : [],
              decisions: String(r.decisions ?? ''),
              notes: String(r.notes ?? ''),
              is_archived: Boolean(r.is_archived),
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.meeting_date.localeCompare(a.meeting_date))
      );

      setMembers(
        memSnap.docs
          .filter((d) => d.data().status === 'active')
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
              private_notes: '',
              status: 'active',
              created_at: toIsoString(r.created_at),
            };
          })
      );

      setTeams(
        tSnap.docs
          .filter((d) => d.data().is_archived !== true)
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              name: String(r.name ?? ''),
              age_group: String(r.age_group ?? ''),
              leader_id: r.leader_id ? String(r.leader_id) : null,
              assistant_leader_id: r.assistant_leader_id ? String(r.assistant_leader_id) : null,
              is_archived: false,
              archived_at: null,
              created_at: toIsoString(r.created_at),
            };
          })
      );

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

      setSeasons(sList);
      setLeaders(
        lSnap.docs
          .filter((d) => d.data().is_active === true)
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              username: String(r.username ?? ''),
              first_name: String(r.first_name ?? ''),
              last_name: String(r.last_name ?? ''),
              phone: '',
              role: r.role,
              is_active: true,
              profile_completed: Boolean(r.profile_completed),
              created_at: toIsoString(r.created_at),
            };
          })
      );

      if (!aSeasonId && sList.length > 0) {
        setASeasonId(sList.find((s) => s.status === 'active')?.id ?? sList[0].id);
      }
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل الأنشطة والاجتماعات'));
    }
  }, [troop, aSeasonId, showError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const canManageTypes =
    profile?.role === 'troop_leader' ||
    profile?.role === 'deputy_leader' ||
    profile?.role === 'general_secretary';

  const addActivityType = async () => {
    if (!troop || !profile || !newTypeName.trim()) return;
    const typeId = newDocId();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'activity_types', typeId), {
        id: typeId,
        troop_id: troop.id,
        name: newTypeName.trim(),
        description: '',
        is_active: true,
        created_by: profile.id,
        created_at: serverTimestamp(),
      });
      setNewTypeName('');
      setActivityTypes((prev) => [...prev, { id: typeId, name: newTypeName.trim() }]);
      setATypeId(typeId);
      showSuccess('تمت إضافة نوع النشاط');
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر إضافة نوع النشاط'));
    }
  };

  const saveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile) return;
    const actId = newDocId();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'activities', actId), {
        id: actId,
        troop_id: troop.id,
        season_id: aSeasonId || '',
        team_id: aTeamId || '',
        activity_type_id: aTypeId || '',
        title: aTitle.trim(),
        activity_date: aDate,
        location: aLoc.trim(),
        description: aDesc.trim(),
        program: aProg.trim(),
        expenses_amount: Number(aExp) || 0,
        evaluation_summary: aEval.trim(),
        final_report: aReport.trim(),
        is_archived: false,
        created_by: profile.id,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      showSuccess('تم إنشاء النشاط الكشفي بنجاح');
      setShowActModal(false);
      setATitle('');
      setADesc('');
      setAProg('');
      await loadAll();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troop.id}/activities/${actId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر إنشاء النشاط'));
      }
    }
  };

  const openAttendance = async (act: Activity) => {
    if (!troop) return;
    setActiveActivity(act);
    const tid = troop.id;
    try {
      const [attSnap, commSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'troops', tid, 'attendance'),
            where('troop_id', '==', tid),
            where('activity_id', '==', act.id),
            limit(500)
          )
        ),
        getDocs(
          query(
            collection(db, 'troops', tid, 'comments'),
            where('troop_id', '==', tid),
            where('activity_id', '==', act.id),
            limit(150)
          )
        ),
      ]);

      const existingIds = new Set<string>();
      const attRows: AttendanceRow[] = attSnap.docs.map((d) => {
        existingIds.add(d.id);
        const r = d.data();
        return {
          id: d.id,
          member_id: String(r.member_id),
          status: r.status as AttendanceRow['status'],
          justification: String(r.justification ?? ''),
        };
      });
      setExistingAttIds(existingIds);

      const scopedMembers = act.team_id ? members.filter((m) => m.team_id === act.team_id) : members;
      const nextMap: typeof attMap = {};
      for (const m of scopedMembers) {
        const existing = attRows.find((r) => r.member_id === m.id);
        nextMap[m.id] = {
          status: existing?.status ?? 'present',
          justification: existing?.justification ?? '',
        };
      }
      setAttMap(nextMap);

      setActComments(
        commSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              user_id: String(r.user_id),
              body: String(r.body ?? ''),
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
      );
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل الحضور'));
    }
  };

  const saveAttendanceList = async () => {
    if (!activeActivity || !troop || !profile) return;
    const tid = troop.id;
    const entries = Object.entries(attMap);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      const nextExisting = new Set(existingAttIds);

      for (const [memberId, val] of entries) {
        const docId = `${activeActivity.id}_${memberId}`;
        const ref = doc(db, 'troops', tid, 'attendance', docId);
        if (existingAttIds.has(docId)) {
          batch.update(ref, {
            status: val.status,
            justification: val.justification.trim(),
            recorded_by: profile.id,
            updated_at: now,
          });
        } else {
          const m = members.find((x) => x.id === memberId);
          batch.set(ref, {
            id: docId,
            troop_id: tid,
            season_id: activeActivity.season_id ?? '',
            activity_id: activeActivity.id,
            member_id: memberId,
            team_id: m?.team_id ?? activeActivity.team_id ?? '',
            status: val.status,
            justification: val.justification.trim(),
            recorded_by: profile.id,
            created_at: now,
            updated_at: now,
          });
          nextExisting.add(docId);
        }
      }

      await batch.commit();
      setExistingAttIds(nextExisting);
      showSuccess('تم حفظ قائمة الحضور وحساب النسبة بنجاح');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${tid}/attendance`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر حفظ الحضور'));
      }
    }
  };

  const addActComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeActivity || !troop || !profile || !newActComment.trim()) return;
    const commentId = newDocId();
    const text = newActComment.trim();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'comments', commentId), {
        id: commentId,
        troop_id: troop.id,
        activity_id: activeActivity.id,
        user_id: profile.id,
        body: text,
        created_at: serverTimestamp(),
      });
      setActComments((prev) => [
        ...prev,
        { id: commentId, user_id: profile.id, body: text, created_at: new Date().toISOString() },
      ]);
      setNewActComment('');
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر إضافة التعليق'));
    }
  };

  const exportActivityPdf = async (act: Activity) => {
    if (!troop) return;
    const tid = troop.id;
    const attSnap = await getDocs(
      query(
        collection(db, 'troops', tid, 'attendance'),
        where('troop_id', '==', tid),
        where('activity_id', '==', act.id),
        limit(500)
      )
    );
    const list: AttendanceRow[] = attSnap.docs.map((d) => ({
      id: d.id,
      member_id: String(d.data().member_id),
      status: d.data().status as AttendanceRow['status'],
      justification: String(d.data().justification ?? ''),
    }));
    const presentCount = list.filter((a) => a.status === 'present' || a.status === 'late').length;
    const rate = list.length > 0 ? Math.round((presentCount / list.length) * 100) : 0;

    const node = buildPrintableReportNode({
      troopName: troop.name,
      title: `تقرير نشاط: ${act.title}`,
      subtitle: `التاريخ: ${act.activity_date} · المكان: ${act.location || '—'}`,
      summaryItems: [
        { label: 'عدد المشاركين المسجلين', value: String(list.length) },
        { label: 'نسبة الحضور', value: `${rate}%` },
        { label: 'المصاريف', value: formatTND(act.expenses_amount) },
        { label: 'التقييم', value: act.evaluation_summary || '—' },
      ],
      columns: ['الكشاف', 'الحالة', 'ملاحظة / تبرير'],
      rows: list.map((r) => {
        const m = members.find((x) => x.id === r.member_id);
        const label = r.status === 'present' ? 'حاضر' : r.status === 'absent' ? 'غائب' : r.status === 'late' ? 'متأخر' : 'مبرر';
        return [`${m?.first_name ?? ''} ${m?.last_name ?? ''}`, label, r.justification || '—'];
      }),
    });
    document.body.appendChild(node);
    try {
      await exportHtmlElementToPdf(node, `تقرير-${act.title}`);
      showSuccess('تم استخراج تقرير النشاط بصيغة PDF');
    } finally {
      node.remove();
    }
  };

  const saveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile) return;
    const meetId = newDocId();
    const absentIds = leaders.map((l) => l.id).filter((id) => !mPresentIds.includes(id));
    try {
      await setDoc(doc(db, 'troops', troop.id, 'meetings', meetId), {
        id: meetId,
        troop_id: troop.id,
        season_id: aSeasonId || '',
        title: mTitle.trim(),
        meeting_date: mDate,
        meeting_time: mTime,
        location: mLoc.trim(),
        agenda: mAgenda.trim(),
        present_leader_ids: mPresentIds,
        absent_leader_ids: absentIds,
        decisions: mDecisions.trim(),
        notes: mNotes.trim(),
        is_archived: false,
        created_by: profile.id,
        created_at: serverTimestamp(),
      });
      showSuccess('تم تسجيل اجتماع القادة بنجاح');
      setShowMeetModal(false);
      await loadAll();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troop.id}/meetings/${meetId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر حفظ محضر الاجتماع'));
      }
    }
  };

  const exportMeetingPdf = async (meet: Meeting) => {
    if (!troop) return;
    const lName = (id: string) => {
      const l = leaders.find((x) => x.id === id);
      return l ? `${l.first_name} ${l.last_name}`.trim() || l.username : id;
    };
    const node = buildPrintableReportNode({
      troopName: troop.name,
      title: `محضر ${meet.title}`,
      subtitle: `التاريخ: ${meet.meeting_date} · التوقيت: ${meet.meeting_time} · المكان: ${meet.location}`,
      summaryItems: [
        { label: 'القادة الحاضرون', value: String(meet.present_leader_ids.length) },
        { label: 'القادة الغائبون', value: String(meet.absent_leader_ids.length) },
      ],
      columns: ['البند', 'التفاصيل'],
      rows: [
        ['جدول الأعمال', meet.agenda || '—'],
        ['القادة الحاضرون', meet.present_leader_ids.map(lName).join('، ') || '—'],
        ['القادة الغائبون', meet.absent_leader_ids.map(lName).join('، ') || '—'],
        ['القرارات المتخذة', meet.decisions || '—'],
        ['ملاحظات', meet.notes || '—'],
      ],
    });
    document.body.appendChild(node);
    try {
      await exportHtmlElementToPdf(node, `اجتماع-${meet.meeting_date}`);
      showSuccess('تم تصدير تقرير الاجتماع PDF');
    } finally {
      node.remove();
    }
  };

  const attEntries = Object.values(attMap);
  const attPresent = attEntries.filter((x) => x.status === 'present' || x.status === 'late').length;
  const attPct = attEntries.length > 0 ? Math.round((attPresent / attEntries.length) * 100) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">
            الأنشطة الكشفية واجتماعات القادة
          </h1>
          <p className="text-xs text-stone-500">تسجيل الحضور بالقوائم، التقارير، ومحاضر اجتماعات القيادة</p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-zinc-800">
          <button
            type="button"
            onClick={() => setTab('activities')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              tab === 'activities' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600'
            }`}
          >
            الأنشطة ({activities.length})
          </button>
          {can('meetings', 'view') && (
            <button
              type="button"
              onClick={() => setTab('meetings')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === 'meetings' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600'
              }`}
            >
              اجتماعات القادة ({meetings.length})
            </button>
          )}
        </div>
      </div>

      {tab === 'activities' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {can('activities', 'create') && (
              <button
                type="button"
                onClick={() => setShowActModal(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة نشاط جديد</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activities.map((act) => {
              const tName = activityTypes.find((t) => t.id === act.activity_type_id)?.name ?? 'نشاط كشفي';
              const teamName = teams.find((t) => t.id === act.team_id)?.name ?? 'كافة الفوج';
              return (
                <div key={act.id} className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                        {tName} · {teamName}
                      </div>
                      <h3 className="text-base font-bold text-stone-900 dark:text-zinc-100 mt-0.5">{act.title}</h3>
                    </div>
                    <span className="text-xs tabular-nums text-stone-500">{act.activity_date}</span>
                  </div>
                  <p className="text-xs text-stone-600 dark:text-zinc-300 line-clamp-2">{act.description || act.program || '—'}</p>
                  <div className="flex items-center justify-between text-xs text-stone-500 pt-2 border-t border-stone-100 dark:border-zinc-800">
                    <span>المكان: {act.location || '—'}</span>
                    <span className="tabular-nums font-semibold">المصاريف: {formatTND(act.expenses_amount)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openAttendance(act)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 px-3 py-1.5 text-xs font-semibold"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>الحضور والنقاش</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportActivityPdf(act)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span>تقرير PDF</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'meetings' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {can('meetings', 'create') && (
              <button
                type="button"
                onClick={() => {
                  setMPresentIds(leaders.map((l) => l.id));
                  setShowMeetModal(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>تسجيل اجتماع قادة</span>
              </button>
            )}
          </div>

          <div className="space-y-3">
            {meetings.map((m) => (
              <div key={m.id} className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-base flex items-center gap-2">
                    <Users className="w-4 h-4 text-emerald-700" />
                    {m.title}
                  </h3>
                  <span className="text-xs text-stone-500 tabular-nums">
                    {m.meeting_date} · {m.meeting_time} · {m.location}
                  </span>
                </div>
                <p className="text-xs text-stone-600 dark:text-zinc-300">
                  <strong>جدول الأعمال:</strong> {m.agenda || '—'}
                </p>
                <p className="text-xs text-stone-600 dark:text-zinc-300">
                  <strong>القرارات:</strong> {m.decisions || '—'}
                </p>
                <div className="flex items-center justify-between pt-2 border-t border-stone-100 dark:border-zinc-800 text-xs">
                  <span>الحاضرون: {m.present_leader_ids.length} · الغائبون: {m.absent_leader_ids.length}</span>
                  <button
                    type="button"
                    onClick={() => exportMeetingPdf(m)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 px-3 py-1.5 font-medium"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>تقرير PDF</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={showActModal} onClose={() => setShowActModal(false)} title="إنشاء نشاط كشفي" maxWidth="max-w-2xl">
        <form onSubmit={saveActivity} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">اسم النشاط *</label>
              <input type="text" required value={aTitle} onChange={(e) => setATitle(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">نوع النشاط</label>
              <select value={aTypeId} onChange={(e) => setATypeId(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                <option value="">-- اختر النوع --</option>
                {activityTypes.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            {canManageTypes && (
              <div className="md:col-span-2 flex gap-2">
                <input type="text" value={newTypeName} onChange={(e) => setNewTypeName(e.target.value)} placeholder="إضافة نوع نشاط جديد..." className="flex-1 rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-1.5 text-xs bg-white dark:bg-zinc-950" />
                <button type="button" onClick={addActivityType} className="rounded-xl bg-stone-800 text-white px-3 py-1.5 text-xs font-semibold">إضافة نوع</button>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold mb-1">التاريخ *</label>
              <input type="date" required value={aDate} onChange={(e) => setADate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">المكان</label>
              <input type="text" value={aLoc} onChange={(e) => setALoc(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الفرقة المعنية</label>
              <select value={aTeamId} onChange={(e) => setATeamId(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                <option value="">كافة الفوج</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">المصاريف (د.ت)</label>
              <input type="number" step="0.001" min={0} value={aExp} onChange={(e) => setAExp(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">الوصف والبرنامج</label>
            <textarea rows={2} value={aProg} onChange={(e) => setAProg(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">التقييم</label>
              <input type="text" value={aEval} onChange={(e) => setAEval(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">التقرير الختامي</label>
              <input type="text" value={aReport} onChange={(e) => setAReport(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            حفظ النشاط
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(activeActivity)}
        onClose={() => setActiveActivity(null)}
        title={`الحضور والنقاش: ${activeActivity?.title ?? ''}`}
        maxWidth="max-w-2xl"
      >
        {activeActivity && (
          <div className="space-y-5">
            <div className="flex items-center justify-between text-xs bg-stone-50 dark:bg-zinc-950 p-3 rounded-xl border border-stone-200 dark:border-zinc-800">
              <span>نسبة الحضور المحسوبة تلقائياً:</span>
              <span className="font-extrabold text-sm text-emerald-700 tabular-nums">{attPct}%</span>
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-stone-100 dark:divide-zinc-800">
              {Object.entries(attMap).map(([memberId, val]) => {
                const m = members.find((x) => x.id === memberId);
                return (
                  <div key={memberId} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">{m?.first_name} {m?.last_name}</span>
                    <div className="flex items-center gap-2">
                      <select
                        disabled={!can('attendance', 'edit')}
                        value={val.status}
                        onChange={(e) =>
                          setAttMap((prev) => ({
                            ...prev,
                            [memberId]: { ...prev[memberId], status: e.target.value as AttendanceRow['status'] },
                          }))
                        }
                        className="rounded-lg border border-stone-300 dark:border-zinc-700 px-2 py-1 bg-white dark:bg-zinc-950"
                      >
                        <option value="present">حاضر</option>
                        <option value="absent">غائب</option>
                        <option value="late">متأخر</option>
                        <option value="excused">غياب مبرر</option>
                      </select>
                      <input
                        type="text"
                        disabled={!can('attendance', 'edit')}
                        value={val.justification}
                        onChange={(e) =>
                          setAttMap((prev) => ({
                            ...prev,
                            [memberId]: { ...prev[memberId], justification: e.target.value },
                          }))
                        }
                        placeholder="تبرير / ملاحظة"
                        className="w-32 rounded-lg border border-stone-300 dark:border-zinc-700 px-2 py-1 bg-white dark:bg-zinc-950"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {can('attendance', 'edit') && (
              <button
                type="button"
                onClick={saveAttendanceList}
                className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold"
              >
                حفظ قائمة الحضور
              </button>
            )}

            <div className="border-t border-stone-200 dark:border-zinc-800 pt-4 space-y-3">
              <h4 className="text-xs font-bold flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-orange-600" />
                <span>التعليقات والنقاش حول النشاط</span>
              </h4>
              <div className="max-h-36 overflow-y-auto space-y-2">
                {actComments.map((c) => {
                  const u = leaders.find((l) => l.id === c.user_id);
                  return (
                    <div key={c.id} className="rounded-xl bg-stone-50 dark:bg-zinc-950 p-2.5 text-xs">
                      <div className="font-bold text-stone-700 dark:text-zinc-300">
                        {u ? `${u.first_name} ${u.last_name}`.trim() || u.username : 'قائد'}
                      </div>
                      <div className="text-stone-600 dark:text-zinc-400 mt-0.5">{c.body}</div>
                    </div>
                  );
                })}
              </div>
              <form onSubmit={addActComment} className="flex gap-2">
                <input
                  type="text"
                  value={newActComment}
                  onChange={(e) => setNewActComment(e.target.value)}
                  placeholder="أضف تعليقاً..."
                  className="flex-1 rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-xs bg-white dark:bg-zinc-950"
                />
                <button type="submit" className="rounded-xl bg-stone-800 text-white px-4 py-2 text-xs font-semibold">
                  إرسال
                </button>
              </form>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={showMeetModal} onClose={() => setShowMeetModal(false)} title="تسجيل اجتماع قادة" maxWidth="max-w-xl">
        <form onSubmit={saveMeeting} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">عنوان الاجتماع</label>
              <input type="text" required value={mTitle} onChange={(e) => setMTitle(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">التاريخ</label>
              <input type="date" required value={mDate} onChange={(e) => setMDate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">التوقيت</label>
              <input type="time" value={mTime} onChange={(e) => setMTime(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">المكان</label>
              <input type="text" value={mLoc} onChange={(e) => setMLoc(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">جدول الأعمال</label>
            <textarea rows={2} value={mAgenda} onChange={(e) => setMAgenda(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">القادة الحاضرون</label>
            <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto p-2 rounded-xl border border-stone-200 dark:border-zinc-800">
              {leaders.map((l) => {
                const checked = mPresentIds.includes(l.id);
                return (
                  <label key={l.id} className="inline-flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setMPresentIds((prev) => (checked ? prev.filter((id) => id !== l.id) : [...prev, l.id]))
                      }
                    />
                    <span>{`${l.first_name} ${l.last_name}`.trim() || l.username}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">القرارات والملاحظات</label>
            <textarea rows={2} value={mDecisions} onChange={(e) => setMDecisions(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            حفظ محضر الاجتماع
          </button>
        </form>
      </Modal>
    </div>
  );
};
