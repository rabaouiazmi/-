import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Check, Download, Eye, FileText, Plus, Search } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from '../firebase';
import { useAuth } from '../hooks/useAuth';
import {
  formatErrorForUser,
  handleFirestoreError,
  newDocId,
  OperationType,
  toIsoString,
  writeAuditLog,
} from '../services/firestoreHelpers';
import {
  Activity,
  DocumentRecord,
  formatBytes,
  Meeting,
  Member,
  Proposal,
  Season,
  TaskItem,
  Team,
} from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { CameraDocumentCapture } from '../components/CameraDocumentCapture';

const DOC_TYPE_LABELS: Record<DocumentRecord['doc_type'], string> = {
  summons: 'استدعاء',
  minutes: 'محضر جلسة',
  authorization: 'ترخيص',
  circular: 'منشور',
  correspondence: 'مراسلة',
  other: 'وثيقة إدارية أخرى',
};

export const DocumentsAndArchivePage: React.FC<{ initialTab?: 'documents' | 'archive' }> = ({
  initialTab = 'documents',
}) => {
  const { troop, profile, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [tab, setTab] = useState<'documents' | 'archive'>(initialTab);
  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);

  // Document filters & create modal
  const [docSearch, setDocSearch] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('all');
  const [showNewDoc, setShowNewDoc] = useState(false);
  const [dTitle, setDTitle] = useState('');
  const [dType, setDType] = useState<DocumentRecord['doc_type']>('correspondence');
  const [dDate, setDDate] = useState(new Date().toISOString().slice(0, 10));
  const [dNotes, setDNotes] = useState('');
  const [dFile, setDFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Preview modal
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string; mime: string } | null>(null);

  // Archive filters
  const [archSearch, setArchSearch] = useState('');
  const [archSeason, setArchSeason] = useState('all');
  const [archCategory, setArchCategory] = useState('all');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const isCommander = profile?.role === 'troop_leader' || profile?.role === 'deputy_leader';
  const isSecretary = profile?.role === 'general_secretary';

  const loadAll = useCallback(async () => {
    if (!troop) return;
    try {
      const tid = troop.id;
      const [dSnap, sSnap, tSnap, mSnap, aSnap, mtSnap, tkSnap, pSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', tid, 'documents'), where('troop_id', '==', tid), limit(300))),
        getDocs(query(collection(db, 'troops', tid, 'seasons'), where('troop_id', '==', tid), limit(100))),
        getDocs(query(collection(db, 'troops', tid, 'teams'), where('troop_id', '==', tid), limit(100))),
        getDocs(query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))),
        getDocs(query(collection(db, 'troops', tid, 'activities'), where('troop_id', '==', tid), limit(300))),
        getDocs(query(collection(db, 'troops', tid, 'meetings'), where('troop_id', '==', tid), limit(300))),
        getDocs(query(collection(db, 'troops', tid, 'tasks'), where('troop_id', '==', tid), limit(300))),
        getDocs(query(collection(db, 'troops', tid, 'proposals'), where('troop_id', '==', tid), limit(300))),
      ]);

      setDocs(
        dSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              season_id: r.season_id ? String(r.season_id) : null,
              serial_number: String(r.serial_number ?? ''),
              title: String(r.title ?? ''),
              doc_type: (r.doc_type as DocumentRecord['doc_type']) ?? 'other',
              document_date: String(r.document_date ?? ''),
              status: (r.status as DocumentRecord['status']) ?? 'pending_approval',
              storage_path: String(r.storage_path ?? ''),
              download_url: r.download_url ? String(r.download_url) : undefined,
              file_name: String(r.file_name ?? ''),
              mime_type: String(r.mime_type ?? 'image/jpeg'),
              file_size_bytes: Number(r.file_size_bytes ?? 0),
              notes: String(r.notes ?? ''),
              created_by: String(r.created_by ?? ''),
              approved_by: r.approved_by ? String(r.approved_by) : null,
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      );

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
        tSnap.docs.map((d) => {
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
      );

      setMembers(
        mSnap.docs.map((d) => {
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
      );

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
              created_by: r.created_by ? String(r.created_by) : undefined,
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.activity_date.localeCompare(a.activity_date))
      );

      setMeetings(
        mtSnap.docs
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

      setTasks(
        tkSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              season_id: r.season_id ? String(r.season_id) : null,
              task_number: String(r.task_number ?? ''),
              title: String(r.title ?? ''),
              description: String(r.description ?? ''),
              ordered_by: String(r.ordered_by ?? ''),
              drafted_by: r.drafted_by ? String(r.drafted_by) : null,
              approved_by: r.approved_by ? String(r.approved_by) : null,
              assigned_to: String(r.assigned_to ?? ''),
              issued_date: String(r.issued_date ?? ''),
              due_date: r.due_date ? String(r.due_date) : null,
              status: (r.status as TaskItem['status']) ?? 'pending_approval',
              completion_report: String(r.completion_report ?? ''),
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      );

      setProposals(
        pSnap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              season_id: r.season_id ? String(r.season_id) : null,
              title: String(r.title ?? ''),
              description: String(r.description ?? ''),
              options: Array.isArray(r.options) ? r.options : [],
              status: (r.status as Proposal['status']) ?? 'pending_approval',
              created_by: String(r.created_by ?? ''),
              reviewed_by: r.reviewed_by ? String(r.reviewed_by) : null,
              decision_note: r.decision_note ? String(r.decision_note) : null,
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      );
    } catch (err) {
      showError(formatErrorForUser(err));
    }
  }, [troop, showError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const uploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile || !dFile) {
      showError('يرجى تصوير الوثيقة بالكاميرا أو رفع ملف صورة/PDF');
      return;
    }

    if (troop.storage_quota_bytes > 0 && troop.used_bytes + dFile.size > troop.storage_quota_bytes) {
      showError('تجاوز هذا الملف الحصة التخزينية المخصصة للفوج. يرجى مراجعة المدير العام.');
      return;
    }

    setUploading(true);
    try {
      const safeExt = dFile.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
      const storagePath = `troops/${troop.id}/documents/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

      let downloadUrl = '';
      try {
        const storageRef = ref(storage, storagePath);
        await uploadBytes(storageRef, dFile, { contentType: dFile.type || 'image/jpeg' });
        downloadUrl = await getDownloadURL(storageRef);
      } catch (storageErr) {
        const msg = storageErr instanceof Error ? storageErr.message : String(storageErr);
        throw new Error(
          msg.includes('unauthorized') || msg.includes('storage/')
            ? 'تعذر رفع الملف إلى Firebase Storage. تأكد من تفعيل Storage ونشر قواعد Storage في لوحة Firebase.'
            : msg
        );
      }

      const year = new Date().getFullYear();
      const counterRef = doc(db, 'troops', troop.id, 'counters', `documents_${year}`);
      const nextSeq = await runTransaction(db, async (tx) => {
        const cSnap = await tx.get(counterRef);
        const seq = cSnap.exists() ? Number(cSnap.data().seq || 0) + 1 : 1;
        tx.set(counterRef, { seq });
        return seq;
      });
      const serialNumber = `DOC-${year}-${String(nextSeq).padStart(4, '0')}`;

      const docId = newDocId();
      const activeSeason = seasons.find((s) => s.status === 'active');

      await setDoc(doc(db, 'troops', troop.id, 'documents', docId), {
        id: docId,
        troop_id: troop.id,
        season_id: activeSeason?.id ?? '',
        serial_number: serialNumber,
        title: dTitle.trim().slice(0, 160),
        doc_type: dType,
        document_date: dDate,
        status: 'pending_approval',
        storage_path: storagePath,
        download_url: downloadUrl.slice(0, 1000),
        file_name: (dFile.name || 'document').slice(0, 160),
        mime_type: (dFile.type || 'image/jpeg').slice(0, 80),
        file_size_bytes: dFile.size,
        notes: dNotes.trim().slice(0, 500),
        created_by: profile.id,
        approved_by: '',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      await updateDoc(doc(db, 'troops', troop.id), {
        used_bytes: increment(dFile.size),
        file_count: increment(1),
        updated_at: serverTimestamp(),
      }).catch(() => undefined);

      await writeAuditLog({
        troopId: troop.id,
        actorId: profile.id,
        actorName: `${profile.first_name} ${profile.last_name}`.trim() || profile.username,
        action: 'create_document',
        section: 'documents',
        recordId: docId,
        details: `${serialNumber} — ${dTitle.trim()}`,
      });

      showSuccess(`تم تسجيل الوثيقة الورقية رقم ${serialNumber} وإرسالها للمصادقة`);
      setShowNewDoc(false);
      setDTitle('');
      setDNotes('');
      setDFile(null);
      await loadAll();
    } catch (err) {
      showError(formatErrorForUser(err));
    } finally {
      setUploading(false);
    }
  };

  const approveDocument = async (docRow: DocumentRecord) => {
    if (!troop || !profile) return;
    try {
      await updateDoc(doc(db, 'troops', troop.id, 'documents', docRow.id), {
        status: 'approved',
        approved_by: profile.id,
        updated_at: serverTimestamp(),
      });

      await writeAuditLog({
        troopId: troop.id,
        actorId: profile.id,
        actorName: `${profile.first_name} ${profile.last_name}`.trim() || profile.username,
        action: 'approve_document',
        section: 'documents',
        recordId: docRow.id,
        details: docRow.serial_number,
      });

      showSuccess(`تمت المصادقة على الوثيقة رقم ${docRow.serial_number} وحفظها في الأرشيف`);
      await loadAll();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `troops/${troop.id}/documents/${docRow.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    }
  };

  const openDocumentFile = async (docRow: DocumentRecord, downloadOnly = false) => {
    try {
      const url = docRow.download_url || (await getDownloadURL(ref(storage, docRow.storage_path)));
      if (!url) {
        showError('تعذر العثور على رابط الملف السحابي');
        return;
      }
      if (downloadOnly) {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.download = docRow.file_name;
        a.click();
      } else {
        setPreviewDoc({ title: `${docRow.serial_number} — ${docRow.title}`, url, mime: docRow.mime_type });
      }
    } catch {
      showError('تعذر فتح الملف من التخزين السحابي');
    }
  };

  const filteredDocs = docs.filter((d) => {
    const matchType = docTypeFilter === 'all' || d.doc_type === docTypeFilter;
    const q = docSearch.trim().toLowerCase();
    const matchQ =
      !q ||
      d.title.toLowerCase().includes(q) ||
      d.serial_number.toLowerCase().includes(q) ||
      d.document_date.includes(q);
    return matchType && matchQ;
  });

  interface ArchiveItem {
    id: string;
    category: string;
    title: string;
    date: string;
    seasonId: string | null;
    meta: string;
    onOpen?: () => void;
  }

  const allArchiveItems: ArchiveItem[] = [
    ...docs
      .filter((d) => d.status === 'approved' || d.status === 'archived')
      .map((d) => ({
        id: `doc-${d.id}`,
        category: 'وثيقة رسمية',
        title: `${d.serial_number} · ${d.title}`,
        date: d.document_date,
        seasonId: d.season_id,
        meta: DOC_TYPE_LABELS[d.doc_type],
        onOpen: () => void openDocumentFile(d),
      })),
    ...seasons
      .filter((s) => s.status === 'archived')
      .map((s) => ({
        id: `season-${s.id}`,
        category: 'موسم سابق',
        title: `موسم ${s.name}`,
        date: s.start_date,
        seasonId: s.id,
        meta: `${s.start_date} ← ${s.end_date}`,
      })),
    ...teams
      .filter((t) => t.is_archived)
      .map((t) => ({
        id: `team-${t.id}`,
        category: 'فرقة مؤرشفة',
        title: t.name,
        date: t.created_at.slice(0, 10),
        seasonId: null,
        meta: t.age_group || 'فرقة كشفية',
      })),
    ...members
      .filter((m) => m.status !== 'active')
      .map((m) => ({
        id: `mem-${m.id}`,
        category: 'عضو سابق',
        title: `${m.first_name} ${m.last_name}`,
        date: m.joined_scouts_at,
        seasonId: null,
        meta: m.guardian_name || 'كشاف',
      })),
    ...activities.map((a) => ({
      id: `act-${a.id}`,
      category: 'نشاط كشفي',
      title: a.title,
      date: a.activity_date,
      seasonId: a.season_id,
      meta: a.location || 'نشاط',
    })),
    ...meetings.map((m) => ({
      id: `meet-${m.id}`,
      category: 'اجتماع قادة',
      title: m.title,
      date: m.meeting_date,
      seasonId: m.season_id,
      meta: m.decisions || m.location,
    })),
    ...tasks
      .filter((t) => t.status === 'completed')
      .map((t) => ({
        id: `task-${t.id}`,
        category: 'تكليف منجز',
        title: `${t.task_number} · ${t.title}`,
        date: t.issued_date,
        seasonId: t.season_id,
        meta: t.completion_report || 'منجز',
      })),
    ...proposals.map((p) => ({
      id: `prop-${p.id}`,
      category: 'مقترح وقرار',
      title: p.title,
      date: p.created_at.slice(0, 10),
      seasonId: p.season_id,
      meta: p.status === 'approved' ? 'معتمد' : p.status === 'rejected' ? 'مرفوض' : p.status,
    })),
  ];

  const archiveItems = allArchiveItems.filter((item) => {
    const q = archSearch.trim().toLowerCase();
    const matchQ = !q || item.title.toLowerCase().includes(q) || item.meta.toLowerCase().includes(q) || item.date.includes(q);
    const matchSeason = archSeason === 'all' || item.seasonId === archSeason;
    const matchCat = archCategory === 'all' || item.category === archCategory;
    return matchQ && matchSeason && matchCat;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">
            الوثائق والمراسلات والأرشيف السحابي
          </h1>
          <p className="text-xs text-stone-500">تصوير الوثائق الورقية، الرقم التسلسلي الآلي، والأرشيف المركزي المعزول للفوج</p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-zinc-800">
          <button
            type="button"
            onClick={() => setTab('documents')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              tab === 'documents' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600'
            }`}
          >
            الوثائق والمراسلات ({docs.length})
          </button>
          {can('archive', 'view') && (
            <button
              type="button"
              onClick={() => setTab('archive')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === 'archive' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600'
              }`}
            >
              الأرشيف السحابي
            </button>
          )}
        </div>
      </div>

      {tab === 'documents' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="بحث بالرقم التسلسلي، العنوان، أو التاريخ..."
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 pr-9 pl-3 py-2.5 text-sm"
              />
            </div>

            <select
              value={docTypeFilter}
              onChange={(e) => setDocTypeFilter(e.target.value)}
              className="rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2.5 text-sm"
            >
              <option value="all">جميع الأنواع</option>
              {(Object.keys(DOC_TYPE_LABELS) as DocumentRecord['doc_type'][]).map((tp) => (
                <option key={tp} value={tp}>{DOC_TYPE_LABELS[tp]}</option>
              ))}
            </select>

            {(isSecretary || can('documents', 'create')) && (
              <button
                type="button"
                onClick={() => setShowNewDoc(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>تسجيل وتصوير وثيقة</span>
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
            {filteredDocs.length === 0 ? (
              <div className="p-10 text-center text-sm text-stone-500">لا توجد وثائق مسجلة بعد.</div>
            ) : (
              <table className="w-full text-sm text-right">
                <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600">
                  <tr>
                    <th className="py-3 px-4">الرقم التسلسلي</th>
                    <th className="py-3 px-4">العنوان</th>
                    <th className="py-3 px-4">النوع</th>
                    <th className="py-3 px-4">التاريخ</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {filteredDocs.map((d) => (
                    <tr key={d.id}>
                      <td className="py-3 px-4 font-mono text-xs font-bold">{d.serial_number}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold flex items-center gap-1.5">
                          <FileText className="w-4 h-4 text-emerald-700" />
                          {d.title}
                        </div>
                        <div className="text-[11px] text-stone-500">{formatBytes(d.file_size_bytes)}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">{DOC_TYPE_LABELS[d.doc_type]}</td>
                      <td className="py-3 px-4 text-xs tabular-nums">{d.document_date}</td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={d.status === 'approved' ? 'text-emerald-700' : 'text-amber-600'}>
                          {d.status === 'approved' ? 'مصادق ومؤرشف' : 'بانتظار المصادقة'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openDocumentFile(d, false)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1 text-xs"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openDocumentFile(d, true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1 text-xs"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>تنزيل</span>
                          </button>
                          {isCommander && d.status === 'pending_approval' && (
                            <button
                              type="button"
                              onClick={() => approveDocument(d)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 text-white px-2.5 py-1 text-xs font-bold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>مصادقة</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'archive' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={archSearch}
                onChange={(e) => setArchSearch(e.target.value)}
                placeholder="بحث في الأرشيف بالاسم، التاريخ، أو الوصف..."
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 pr-9 pl-3 py-2.5 text-sm"
              />
            </div>

            <select
              value={archSeason}
              onChange={(e) => setArchSeason(e.target.value)}
              className="rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2.5 text-sm"
            >
              <option value="all">جميع المواسم</option>
              {seasons.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>

            <select
              value={archCategory}
              onChange={(e) => setArchCategory(e.target.value)}
              className="rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2.5 text-sm"
            >
              <option value="all">جميع الأقسام</option>
              <option value="وثيقة رسمية">وثيقة رسمية</option>
              <option value="موسم سابق">موسم سابق</option>
              <option value="فرقة مؤرشفة">فرقة مؤرشفة</option>
              <option value="عضو سابق">عضو سابق</option>
              <option value="نشاط كشفي">نشاط كشفي</option>
              <option value="اجتماع قادة">اجتماع قادة</option>
              <option value="تكليف منجز">تكليف منجز</option>
              <option value="مقترح وقرار">مقترح وقرار</option>
            </select>
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-stone-100 dark:divide-zinc-800">
            {archiveItems.length === 0 ? (
              <div className="p-10 text-center text-sm text-stone-500">لا توجد نتائج مطابقة في الأرشيف.</div>
            ) : (
              archiveItems.map((item) => (
                <div key={item.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                      <Archive className="w-3.5 h-3.5" />
                      <span>{item.category}</span>
                      <span>·</span>
                      <span className="tabular-nums">{item.date}</span>
                    </div>
                    <div className="font-bold text-sm text-stone-900 dark:text-zinc-100 mt-0.5 truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-stone-500 truncate">{item.meta}</div>
                  </div>
                  {item.onOpen && (
                    <button
                      type="button"
                      onClick={item.onOpen}
                      className="rounded-lg border border-stone-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium shrink-0"
                    >
                      فتح الملف
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <Modal open={showNewDoc} onClose={() => setShowNewDoc(false)} title="تسجيل وتصوير وثيقة ورقية" maxWidth="max-w-xl">
        <form onSubmit={uploadDocument} className="space-y-4">
          <CameraDocumentCapture selectedFile={dFile} onFileSelected={setDFile} />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">عنوان الوثيقة *</label>
              <input type="text" required value={dTitle} onChange={(e) => setDTitle(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">نوع الوثيقة</label>
              <select value={dType} onChange={(e) => setDType(e.target.value as DocumentRecord['doc_type'])} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                {(Object.keys(DOC_TYPE_LABELS) as DocumentRecord['doc_type'][]).map((tp) => (
                  <option key={tp} value={tp}>{DOC_TYPE_LABELS[tp]}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">تاريخ الوثيقة</label>
            <input type="date" value={dDate} onChange={(e) => setDDate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">ملاحظات</label>
            <textarea rows={2} value={dNotes} onChange={(e) => setDNotes(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button
            type="submit"
            disabled={uploading}
            className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white py-2.5 text-sm font-bold min-h-[44px]"
          >
            {uploading ? 'جاري الرفع والحفظ...' : 'حفظ الوثيقة وإرسالها للمصادقة'}
          </button>
        </form>
      </Modal>

      <Modal open={Boolean(previewDoc)} onClose={() => setPreviewDoc(null)} title={previewDoc?.title ?? ''} maxWidth="max-w-3xl">
        {previewDoc && (
          previewDoc.mime === 'application/pdf' ? (
            <iframe src={previewDoc.url} title={previewDoc.title} className="w-full h-[70vh] rounded-xl border" />
          ) : (
            <img src={previewDoc.url} alt={previewDoc.title} className="max-h-[70vh] mx-auto rounded-xl object-contain" />
          )
        )}
      </Modal>
    </div>
  );
};
