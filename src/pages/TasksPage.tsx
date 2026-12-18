import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Plus } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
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
import { Profile, TaskItem } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';

export const TasksPage: React.FC = () => {
  const { troop, profile } = useAuth();
  const { showError, showSuccess } = useToast();

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [leaders, setLeaders] = useState<Profile[]>([]);
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [orderedBy, setOrderedBy] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueDate, setDueDate] = useState('');

  const [reportingTask, setReportingTask] = useState<TaskItem | null>(null);
  const [reportText, setReportText] = useState('');
  const [execStatus, setExecStatus] = useState<'in_progress' | 'completed'>('in_progress');

  const isCommander = profile?.role === 'troop_leader' || profile?.role === 'deputy_leader';
  const isSecretary = profile?.role === 'general_secretary';

  const loadTasks = useCallback(async () => {
    if (!troop) return;
    try {
      const tid = troop.id;
      const [tSnap, lSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', tid, 'tasks'), where('troop_id', '==', tid), limit(200))),
        getDocs(query(collection(db, 'troops', tid, 'leaders'), where('troop_id', '==', tid), limit(150))),
      ]);

      setTasks(
        tSnap.docs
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
              status: r.status as TaskItem['status'],
              completion_report: String(r.completion_report ?? ''),
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      );

      const lList: Profile[] = lSnap.docs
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
        });
      setLeaders(lList);
      if (!orderedBy) {
        const cmd = lList.find((l) => l.role === 'troop_leader' || l.role === 'deputy_leader');
        if (cmd) setOrderedBy(cmd.id);
      }
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل التكليفات'));
    }
  }, [troop, orderedBy, showError]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const createTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile) return;
    const taskId = newDocId();
    const taskNumber = `TSK-${new Date().getFullYear()}-${String(tasks.length + 1).padStart(4, '0')}`;
    const today = new Date().toISOString().slice(0, 10);

    try {
      await setDoc(doc(db, 'troops', troop.id, 'tasks', taskId), {
        id: taskId,
        troop_id: troop.id,
        season_id: '',
        task_number: taskNumber,
        title: title.trim(),
        description: desc.trim(),
        ordered_by: isCommander ? profile.id : orderedBy || profile.id,
        drafted_by: isSecretary ? profile.id : '',
        approved_by: '',
        assigned_to: assignedTo,
        issued_date: today,
        due_date: dueDate || '',
        status: 'pending_approval',
        completion_report: '',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      showSuccess('تم تسجيل التكليف وإرساله لاعتماد قيادة الفوج');
      setShowCreate(false);
      setTitle('');
      setDesc('');
      await loadTasks();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troop.id}/tasks/${taskId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر إنشاء التكليف'));
      }
    }
  };

  const approveAndPublish = async (task: TaskItem) => {
    if (!isCommander || !troop || !profile) return;
    const tid = troop.id;
    const notifId = newDocId();
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.update(doc(db, 'troops', tid, 'tasks', task.id), {
        status: 'published',
        approved_by: profile.id,
        updated_at: now,
      });

      batch.set(doc(db, 'troops', tid, 'notifications', notifId), {
        id: notifId,
        troop_id: tid,
        user_id: task.assigned_to,
        category: 'tasks',
        title: `تكليف رسمي جديد (${task.task_number})`,
        body: `تم تكليفك بمهمة: ${task.title}`,
        link_section: 'tasks',
        is_read: false,
        created_at: now,
      });

      await batch.commit();
      showSuccess('تم اعتماد التكليف ونشره وإشعار القائد المكلّف');
      await loadTasks();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `troops/${tid}/tasks/${task.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر اعتماد التكليف'));
      }
    }
  };

  const submitExecutionUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingTask || !troop) return;
    try {
      await updateDoc(doc(db, 'troops', troop.id, 'tasks', reportingTask.id), {
        status: execStatus,
        completion_report: reportText.trim(),
        updated_at: serverTimestamp(),
      });
      showSuccess('تم تحديث حالة التنفيذ وتقرير الإنجاز');
      setReportingTask(null);
      await loadTasks();
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحديث التكليف'));
    }
  };

  const lName = (id: string | null) => {
    const l = leaders.find((x) => x.id === id);
    return l ? `${l.first_name} ${l.last_name}`.trim() || l.username : '—';
  };

  const statusLabel = (st: TaskItem['status']) => {
    const map: Record<TaskItem['status'], string> = {
      requested: 'مطلوب تحريره',
      pending_approval: 'بانتظار اعتماد القيادة',
      published: 'منشور للمكلّف',
      in_progress: 'قيد التنفيذ',
      completed: 'منجز',
      cancelled: 'ملغى',
    };
    return map[st];
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">التكليفات والمهام الرسمية</h1>
          <p className="text-xs text-stone-500">تحرير الكاتب العام ← اعتماد قائد الفوج أو وكيله ← التنفيذ وتقرير الإنجاز</p>
        </div>
        {(isCommander || isSecretary) && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>تحرير تكليف جديد</span>
          </button>
        )}
      </div>

      <div className="space-y-3">
        {tasks.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-10 text-center text-sm text-stone-500">
            لا توجد تكليفات رسمية مسجلة.
          </div>
        ) : (
          tasks.map((t) => (
            <div key={t.id} className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-mono text-stone-500">{t.task_number} · الإصدار: {t.issued_date}</div>
                  <h3 className="font-bold text-base flex items-center gap-2 mt-0.5">
                    <ClipboardCheck className="w-4 h-4 text-emerald-700" />
                    {t.title}
                  </h3>
                </div>
                <span className={`text-xs font-bold ${
                  t.status === 'completed' ? 'text-emerald-700' : t.status === 'pending_approval' ? 'text-amber-600' : 'text-orange-600'
                }`}>
                  {statusLabel(t.status)}
                </span>
              </div>

              <p className="text-xs text-stone-600 dark:text-zinc-300">{t.description || '—'}</p>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs text-stone-500 pt-2 border-t border-stone-100 dark:border-zinc-800">
                <div>صاحب القرار: <strong className="text-stone-800 dark:text-zinc-200">{lName(t.ordered_by)}</strong></div>
                <div>المحرر: <strong className="text-stone-800 dark:text-zinc-200">{lName(t.drafted_by)}</strong></div>
                <div>القائد المكلّف: <strong className="text-stone-800 dark:text-zinc-200">{lName(t.assigned_to)}</strong></div>
                <div>الأجل: <strong className="text-stone-800 dark:text-zinc-200 tabular-nums">{t.due_date || 'غير محدد'}</strong></div>
              </div>

              {t.completion_report && (
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-950 p-3 text-xs">
                  <strong>تقرير الإنجاز: </strong>{t.completion_report}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {isCommander && t.status === 'pending_approval' && (
                  <button
                    type="button"
                    onClick={() => approveAndPublish(t)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>اعتماد ونشر التكليف</span>
                  </button>
                )}

                {t.assigned_to === profile?.id && ['published', 'in_progress'].includes(t.status) && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportingTask(t);
                      setReportText(t.completion_report || '');
                      setExecStatus('completed');
                    }}
                    className="rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 px-3.5 py-2 text-xs font-bold"
                  >
                    تحديث التنفيذ وتقرير الإنجاز
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="تحرير تكليف رسمي">
        <form onSubmit={createTask} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">عنوان المهمة *</label>
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">وصف المهمة *</label>
            <textarea rows={3} required value={desc} onChange={(e) => setDesc(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          {!isCommander && (
            <div>
              <label className="block text-xs font-semibold mb-1">صاحب قرار التكليف *</label>
              <select required value={orderedBy} onChange={(e) => setOrderedBy(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                {leaders.filter((l) => l.role === 'troop_leader' || l.role === 'deputy_leader').map((l) => (
                  <option key={l.id} value={l.id}>{`${l.first_name} ${l.last_name}`.trim() || l.username}</option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">القائد المكلّف *</label>
              <select required value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                <option value="">-- اختر قائداً --</option>
                {leaders.map((l) => (
                  <option key={l.id} value={l.id}>{`${l.first_name} ${l.last_name}`.trim() || l.username}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الموعد النهائي</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            تسجيل وإرسال للاعتماد
          </button>
        </form>
      </Modal>

      <Modal open={Boolean(reportingTask)} onClose={() => setReportingTask(null)} title="تحديث التنفيذ وتقرير الإنجاز">
        <form onSubmit={submitExecutionUpdate} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">الحالة</label>
            <select value={execStatus} onChange={(e) => setExecStatus(e.target.value as 'in_progress' | 'completed')} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
              <option value="in_progress">قيد التنفيذ</option>
              <option value="completed">منجز</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">تقرير الإنجاز</label>
            <textarea rows={3} required value={reportText} onChange={(e) => setReportText(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 text-white py-2.5 text-sm font-bold min-h-[44px]">
            حفظ التقرير
          </button>
        </form>
      </Modal>
    </div>
  );
};
