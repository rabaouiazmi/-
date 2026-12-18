import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  DatabaseBackup,
  Download,
  History,
  Lock,
  Plus,
  Shield,
  UserCheck,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from '../firebase';
import { useAuth } from '../hooks/useAuth';
import {
  formatErrorForUser,
  handleFirestoreError,
  newDocId,
  OperationType,
  sha256Hex,
  toIsoString,
  writeAuditLog,
} from '../services/firestoreHelpers';
import {
  AppSection,
  formatBytes,
  InviteRecord,
  PermissionMatrixMap,
  Profile,
  ROLE_LABELS,
  SECTION_LABELS,
  SectionPermFlags,
  UserRole,
} from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';

interface AuditRow {
  id: string;
  actor_name: string;
  action: string;
  section: string;
  record_id: string;
  details: string;
  created_at: string;
}

interface BackupRow {
  id: string;
  storage_path: string;
  download_url?: string;
  file_size_bytes: number;
  retention_until: string;
  created_at: string;
}

const DEFAULT_FLAGS: SectionPermFlags = {
  can_view: false,
  can_create: false,
  can_edit: false,
  can_delete: false,
  can_approve: false,
};

export const AccountsAuditNotificationsPage: React.FC<{
  initialTab?: 'accounts' | 'audit' | 'backups' | 'notifications';
}> = ({ initialTab = 'accounts' }) => {
  const { troop, profile } = useAuth();
  const { showError, showSuccess } = useToast();

  const [tab, setTab] = useState<'accounts' | 'audit' | 'backups' | 'notifications'>(initialTab);
  const [leaders, setLeaders] = useState<Profile[]>([]);
  const [invites, setInvites] = useState<InviteRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [backups, setBackups] = useState<BackupRow[]>([]);

  // Create Leader Invite modal
  const [showCreate, setShowCreate] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [role, setRole] = useState<UserRole>('team_leader');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Permissions Modal
  const [permTarget, setPermTarget] = useState<Profile | null>(null);
  const [permMatrix, setPermMatrix] = useState<PermissionMatrixMap>({});
  const [savingPerms, setSavingPerms] = useState(false);

  // Notification preferences
  const [notifPrefs, setNotifPrefs] = useState({
    proposals_enabled: true,
    activities_enabled: true,
    messages_enabled: true,
    tasks_enabled: true,
    accounts_enabled: true,
    finance_enabled: true,
    push_enabled: false,
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const isCommander = profile?.role === 'troop_leader' || profile?.role === 'deputy_leader';

  const loadData = useCallback(async () => {
    if (!troop || !profile) return;
    const tid = troop.id;

    try {
      if (isCommander) {
        const [lSnap, lpSnap, invSnap, aSnap, bSnap] = await Promise.all([
          getDocs(query(collection(db, 'troops', tid, 'leaders'), where('troop_id', '==', tid), limit(200))),
          getDocs(query(collection(db, 'troops', tid, 'leader_private'), where('troop_id', '==', tid), limit(200))),
          getDocs(query(collection(db, 'invites'), where('troop_id', '==', tid), limit(200))),
          getDocs(query(collection(db, 'troops', tid, 'audit_logs'), where('troop_id', '==', tid), limit(150))),
          getDocs(query(collection(db, 'troops', tid, 'backup_snapshots'), where('troop_id', '==', tid), limit(50))),
        ]);

        const privMap = new Map(lpSnap.docs.map((d) => [d.id, d.data()]));
        setLeaders(
          lSnap.docs
            .map((d) => {
              const r = d.data();
              const p = privMap.get(d.id) ?? {};
              return {
                id: d.id,
                troop_id: String(r.troop_id),
                username: String(r.username ?? ''),
                first_name: String(r.first_name ?? ''),
                last_name: String(r.last_name ?? ''),
                email: p.email ? String(p.email) : '',
                phone: p.phone ? String(p.phone) : '',
                role: (r.role as UserRole) ?? 'team_leader',
                is_active: Boolean(r.is_active),
                profile_completed: Boolean(r.profile_completed),
                created_at: toIsoString(r.created_at),
              };
            })
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
        );

        setInvites(
          invSnap.docs
            .map((d) => {
              const r = d.data();
              return {
                id: d.id,
                troop_id: String(r.troop_id),
                troop_name: String(r.troop_name ?? ''),
                email: r.email ? String(r.email) : undefined,
                username: String(r.username ?? ''),
                first_name: r.first_name ? String(r.first_name) : undefined,
                last_name: r.last_name ? String(r.last_name) : undefined,
                role: (r.role as UserRole) ?? 'team_leader',
                claimed: Boolean(r.claimed),
                claimed_by: r.claimed_by ? String(r.claimed_by) : undefined,
                created_by: String(r.created_by ?? ''),
                created_at: toIsoString(r.created_at),
              };
            })
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
        );

        setAuditLogs(
          aSnap.docs
            .map((d) => {
              const r = d.data();
              return {
                id: d.id,
                actor_name: String(r.actor_name ?? ''),
                action: String(r.action ?? ''),
                section: String(r.section ?? ''),
                record_id: String(r.record_id ?? ''),
                details: String(r.details ?? ''),
                created_at: toIsoString(r.created_at),
              };
            })
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
        );

        setBackups(
          bSnap.docs
            .map((d) => {
              const r = d.data();
              return {
                id: d.id,
                storage_path: String(r.storage_path ?? ''),
                download_url: r.download_url ? String(r.download_url) : undefined,
                file_size_bytes: Number(r.file_size_bytes ?? 0),
                retention_until: String(r.retention_until ?? ''),
                created_at: toIsoString(r.created_at),
              };
            })
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
        );
      }

      const prefSnap = await getDoc(doc(db, 'troops', tid, 'notification_prefs', profile.id));
      if (prefSnap.exists()) {
        const prefs = prefSnap.data();
        setNotifPrefs({
          proposals_enabled: Boolean(prefs.proposals_enabled),
          activities_enabled: Boolean(prefs.activities_enabled),
          messages_enabled: Boolean(prefs.messages_enabled),
          tasks_enabled: Boolean(prefs.tasks_enabled),
          accounts_enabled: Boolean(prefs.accounts_enabled),
          finance_enabled: Boolean(prefs.finance_enabled),
          push_enabled: Boolean(prefs.push_enabled),
        });
      }
    } catch (err) {
      showError(formatErrorForUser(err));
    }
  }, [troop, profile, isCommander, showError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const createLeaderInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile) return;

    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = pin.trim();

    if (!/^[a-z0-9_.-]{3,32}$/.test(cleanUsername)) {
      showError('اسم المستخدم يجب أن يكون بالإنجليزية (3 إلى 32 حرفاً، أحرف صغيرة وأرقام فقط)');
      return;
    }
    if (!cleanEmail && !/^\d{6}$/.test(cleanPin)) {
      showError('يرجى إدخال البريد الإلكتروني (Google) أو رمز تفعيل من 6 أرقام');
      return;
    }
    if (cleanPin && !/^\d{6}$/.test(cleanPin)) {
      showError('رمز التفعيل PIN يجب أن يتكون من 6 أرقام');
      return;
    }

    setSubmitting(true);
    try {
      const inviteId = newDocId();
      const pinHash = cleanPin ? await sha256Hex(`${cleanUsername}:${cleanPin}`) : '';
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.set(doc(db, 'invites', inviteId), {
        id: inviteId,
        troop_id: troop.id,
        troop_name: troop.name,
        email: cleanEmail,
        username: cleanUsername,
        first_name: firstName.trim().slice(0, 80),
        last_name: lastName.trim().slice(0, 80),
        role,
        pin_hash: pinHash,
        claimed: false,
        claimed_by: '',
        created_by: profile.id,
        created_at: now,
        updated_at: now,
      });

      if (pinHash) {
        batch.set(doc(db, 'pin_invites', pinHash), {
          invite_id: inviteId,
          troop_id: troop.id,
          troop_name: troop.name,
          username: cleanUsername,
          first_name: firstName.trim().slice(0, 80),
          last_name: lastName.trim().slice(0, 80),
          role,
          claimed: false,
          created_by: profile.id,
          created_at: now,
          updated_at: now,
        });
      }

      await batch.commit();

      await writeAuditLog({
        troopId: troop.id,
        actorId: profile.id,
        actorName: `${profile.first_name} ${profile.last_name}`.trim() || profile.username,
        action: 'create_leader_invite',
        section: 'accounts',
        recordId: inviteId,
        details: `${cleanUsername} (${ROLE_LABELS[role]})`,
      });

      showSuccess('تم إنشاء دعوة القائد بنجاح. يمكنه الآن الدخول بحساب Google.');
      setShowCreate(false);
      setUsername('');
      setEmail('');
      setPin('');
      setFirstName('');
      setLastName('');
      await loadData();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'invites');
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (target: Profile) => {
    if (!troop || !profile) return;
    const nextActive = !target.is_active;
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.update(doc(db, 'troops', troop.id, 'leaders', target.id), {
        is_active: nextActive,
        updated_at: now,
      });
      batch.update(doc(db, 'user_links', target.id), {
        is_active: nextActive,
        updated_at: now,
      });
      await batch.commit();

      await writeAuditLog({
        troopId: troop.id,
        actorId: profile.id,
        actorName: `${profile.first_name} ${profile.last_name}`.trim() || profile.username,
        action: nextActive ? 'activate_leader' : 'deactivate_leader',
        section: 'accounts',
        recordId: target.id,
        details: target.username,
      });

      showSuccess(nextActive ? 'تم تفعيل الحساب بنجاح' : 'تم تعطيل الحساب ومنع وصوله');
      await loadData();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `troops/${troop.id}/leaders/${target.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    }
  };

  const changeRole = async (target: Profile, nextRole: UserRole) => {
    if (!troop || !profile) return;
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.update(doc(db, 'troops', troop.id, 'leaders', target.id), {
        role: nextRole,
        updated_at: now,
      });
      batch.update(doc(db, 'user_links', target.id), {
        role: nextRole,
        updated_at: now,
      });
      await batch.commit();

      await writeAuditLog({
        troopId: troop.id,
        actorId: profile.id,
        actorName: `${profile.first_name} ${profile.last_name}`.trim() || profile.username,
        action: 'change_leader_role',
        section: 'accounts',
        recordId: target.id,
        details: `${target.username} -> ${ROLE_LABELS[nextRole]}`,
      });

      showSuccess('تم تغيير الدور القيادي بنجاح');
      await loadData();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `troops/${troop.id}/leaders/${target.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    }
  };

  const openPermissions = async (target: Profile) => {
    if (!troop) return;
    setPermTarget(target);
    try {
      const snap = await getDoc(doc(db, 'troops', troop.id, 'permissions', target.id));
      const existingMatrix = (snap.exists() ? (snap.data().matrix as PermissionMatrixMap) : {}) ?? {};
      const fullMap: PermissionMatrixMap = {};
      (Object.keys(SECTION_LABELS) as AppSection[]).forEach((sec) => {
        fullMap[sec] = {
          ...DEFAULT_FLAGS,
          ...(existingMatrix[sec] ?? {}),
        };
      });
      setPermMatrix(fullMap);
    } catch (err) {
      showError(formatErrorForUser(err));
    }
  };

  const savePermissions = async () => {
    if (!permTarget || !troop || !profile) return;
    setSavingPerms(true);
    const isFinanceOfficer = permTarget.role === 'treasurer' || permTarget.role === 'assistant_treasurer';

    const sanitizedMatrix: PermissionMatrixMap = {};
    (Object.keys(SECTION_LABELS) as AppSection[]).forEach((sec) => {
      const row = permMatrix[sec] ?? DEFAULT_FLAGS;
      const lockFinanceMutation = (sec === 'finance' || sec === 'subscriptions') && !isFinanceOfficer;
      sanitizedMatrix[sec] = {
        can_view: Boolean(row.can_view),
        can_create: lockFinanceMutation ? false : Boolean(row.can_create),
        can_edit: lockFinanceMutation ? false : Boolean(row.can_edit),
        can_delete: lockFinanceMutation ? false : Boolean(row.can_delete),
        can_approve: lockFinanceMutation ? false : Boolean(row.can_approve),
      };
    });

    try {
      await setDoc(doc(db, 'troops', troop.id, 'permissions', permTarget.id), {
        id: permTarget.id,
        troop_id: troop.id,
        user_id: permTarget.id,
        matrix: sanitizedMatrix,
        updated_by: profile.id,
        updated_at: serverTimestamp(),
      });

      await writeAuditLog({
        troopId: troop.id,
        actorId: profile.id,
        actorName: `${profile.first_name} ${profile.last_name}`.trim() || profile.username,
        action: 'update_permissions',
        section: 'accounts',
        recordId: permTarget.id,
        details: permTarget.username,
      });

      showSuccess('تم حفظ الصلاحيات المرنة وتطبيق القفل المالي الإلزامي');
      setPermTarget(null);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${troop.id}/permissions/${permTarget.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    } finally {
      setSavingPerms(false);
    }
  };

  const triggerBackup = async () => {
    if (!troop || !profile) return;
    const tid = troop.id;
    try {
      const subcollections = [
        'leaders',
        'teams',
        'members',
        'seasons',
        'subscriptions',
        'transactions',
        'activities',
        'meetings',
        'proposals',
        'tasks',
        'inventory_items',
        'trips',
        'documents',
      ] as const;

      const snaps = await Promise.all(
        subcollections.map((sub) =>
          getDocs(query(collection(db, 'troops', tid, sub), where('troop_id', '==', tid), limit(500)))
        )
      );

      const snapshotData: Record<string, unknown[]> = {};
      subcollections.forEach((sub, idx) => {
        snapshotData[sub] = snaps[idx].docs.map((d) => ({ id: d.id, ...d.data() }));
      });

      const payloadObj = {
        exported_at: new Date().toISOString(),
        troop: { id: troop.id, name: troop.name, code: troop.code },
        data: snapshotData,
      };
      const jsonText = JSON.stringify(payloadObj, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json' });
      const fileName = `backup-${troop.code}-${new Date().toISOString().slice(0, 10)}.json`;

      // Always allow immediate local download as well
      const localUrl = URL.createObjectURL(blob);
      const dlLink = document.createElement('a');
      dlLink.href = localUrl;
      dlLink.download = fileName;
      dlLink.click();
      URL.revokeObjectURL(localUrl);

      const storagePath = `troops/${tid}/backups/${Date.now()}-${fileName}`;
      try {
        const sRef = ref(storage, storagePath);
        await uploadBytes(sRef, blob, { contentType: 'application/json' });
        const downloadUrl = await getDownloadURL(sRef);

        const backupId = newDocId();
        const retentionDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        await setDoc(doc(db, 'troops', tid, 'backup_snapshots', backupId), {
          id: backupId,
          troop_id: tid,
          storage_path: storagePath,
          download_url: downloadUrl.slice(0, 1000),
          file_size_bytes: blob.size,
          retention_until: retentionDate,
          created_by: profile.id,
          created_at: serverTimestamp(),
        });

        showSuccess('تم إنشاء وتنزيل النسخة الاحتياطية وحفظها في التخزين السحابي للفوج');
        await loadData();
      } catch {
        showSuccess('تم تنزيل ملف النسخة الاحتياطية JSON على جهازك (فعّل Firebase Storage للحفظ السحابي).');
      }
    } catch (err) {
      showError(formatErrorForUser(err));
    }
  };

  const downloadBackup = async (b: BackupRow) => {
    try {
      const url = b.download_url || (await getDownloadURL(ref(storage, b.storage_path)));
      if (!url) {
        showError('تعذر تنزيل النسخة الاحتياطية');
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.download = b.storage_path.split('/').pop() || 'backup.json';
      a.click();
    } catch {
      showError('تعذر تنزيل النسخة الاحتياطية من التخزين السحابي');
    }
  };

  const saveNotifPrefs = async () => {
    if (!troop || !profile) return;
    try {
      if (notifPrefs.push_enabled && 'Notification' in window && Notification.permission !== 'granted') {
        await Notification.requestPermission();
      }
      await setDoc(doc(db, 'troops', troop.id, 'notification_prefs', profile.id), {
        user_id: profile.id,
        troop_id: troop.id,
        ...notifPrefs,
        updated_at: serverTimestamp(),
      });
      showSuccess('تم حفظ تفضيلات الإشعارات');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${troop.id}/notification_prefs/${profile.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped));
      }
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">
            الإدارة، الصلاحيات، التدقيق والإشعارات
          </h1>
          <p className="text-xs text-stone-500">تحكم دقيق في الحسابات، سجل التدقيق المحمي، النسخ الاحتياطي والإشعارات</p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-zinc-800">
          {isCommander && (
            <>
              <button type="button" onClick={() => setTab('accounts')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${tab === 'accounts' ? 'bg-white dark:bg-zinc-900 shadow-xs' : 'text-stone-600'}`}>
                القادة والصلاحيات
              </button>
              <button type="button" onClick={() => setTab('audit')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${tab === 'audit' ? 'bg-white dark:bg-zinc-900 shadow-xs' : 'text-stone-600'}`}>
                سجل التدقيق
              </button>
              <button type="button" onClick={() => setTab('backups')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${tab === 'backups' ? 'bg-white dark:bg-zinc-900 shadow-xs' : 'text-stone-600'}`}>
                النسخ الاحتياطي
              </button>
            </>
          )}
          <button type="button" onClick={() => setTab('notifications')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${tab === 'notifications' ? 'bg-white dark:bg-zinc-900 shadow-xs' : 'text-stone-600'}`}>
            إعدادات الإشعارات
          </button>
        </div>
      </div>

      {tab === 'accounts' && isCommander && (
        <div className="space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>دعوة / إضافة قائد جديد</span>
            </button>
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600">
                <tr>
                  <th className="py-3 px-4">القائد</th>
                  <th className="py-3 px-4">اسم المستخدم</th>
                  <th className="py-3 px-4">الدور</th>
                  <th className="py-3 px-4">الحالة</th>
                  <th className="py-3 px-4">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                {leaders.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 px-4">
                      <div className="font-bold">
                        {`${l.first_name} ${l.last_name}`.trim() || 'لم يستكمل الملف بعد'}
                      </div>
                      {l.email && <div className="text-[11px] text-stone-500 font-mono" dir="ltr">{l.email}</div>}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs">{l.username}</td>
                    <td className="py-3 px-4">
                      <select
                        disabled={l.id === profile?.id}
                        value={l.role}
                        onChange={(e) => changeRole(l, e.target.value as UserRole)}
                        className="rounded-lg border border-stone-300 dark:border-zinc-700 px-2 py-1 text-xs bg-white dark:bg-zinc-950"
                      >
                        {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-xs font-bold">
                      <span className={l.is_active ? 'text-emerald-700' : 'text-red-600'}>
                        {l.is_active ? 'مفعّل' : 'معطّل'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openPermissions(l)}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1 text-xs"
                        >
                          <Shield className="w-3.5 h-3.5" />
                          <span>الصلاحيات</span>
                        </button>
                        {l.id !== profile?.id && (
                          <button
                            type="button"
                            onClick={() => toggleActive(l)}
                            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                              l.is_active ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {l.is_active ? 'تعطيل' : 'تفعيل'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {invites.length > 0 && (
            <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2">
              <h2 className="text-sm font-bold text-stone-800 dark:text-zinc-200">سجل الدعوات الصادرة</h2>
              <div className="divide-y divide-stone-100 dark:divide-zinc-800 text-xs">
                {invites.map((inv) => (
                  <div key={inv.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold">{inv.username}</span>
                      {' · '}
                      <span>{ROLE_LABELS[inv.role]}</span>
                      {inv.email && <span className="text-stone-500 font-mono"> ({inv.email})</span>}
                    </div>
                    <span className={inv.claimed ? 'text-emerald-700 font-semibold' : 'text-amber-600 font-semibold'}>
                      {inv.claimed ? 'تم التفعيل' : 'بانتظار دخول القائد'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && isCommander && (
        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
          <div className="p-4 border-b border-stone-200 dark:border-zinc-800 flex items-center gap-2 text-xs text-stone-500">
            <History className="w-4 h-4 text-emerald-700" />
            <span>سجل تدقيق محمي من التعديل والحذف بموجب قواعد Firestore الأمنية</span>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-stone-500">لا توجد أحداث مسجلة في سجل التدقيق بعد.</div>
          ) : (
            <table className="w-full text-xs text-right">
              <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800">
                <tr>
                  <th className="py-2.5 px-3">التاريخ والوقت</th>
                  <th className="py-2.5 px-3">المستخدم</th>
                  <th className="py-2.5 px-3">العملية</th>
                  <th className="py-2.5 px-3">القسم</th>
                  <th className="py-2.5 px-3">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-zinc-800 tabular-nums">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-3">{log.created_at ? new Date(log.created_at).toLocaleString('ar-TN') : '—'}</td>
                    <td className="py-2.5 px-3 font-semibold">{log.actor_name}</td>
                    <td className="py-2.5 px-3 font-mono">{log.action}</td>
                    <td className="py-2.5 px-3">{log.section}</td>
                    <td className="py-2.5 px-3 text-stone-500">{log.details || log.record_id?.slice(0, 8) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'backups' && isCommander && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold flex items-center gap-2">
                <DatabaseBackup className="w-5 h-5 text-emerald-700" />
                <span>النسخ الاحتياطي السحابي وحماية ملفات الفوج</span>
              </h2>
              <p className="text-xs text-stone-500">
                سياسة الاحتفاظ: 30 يوماً للنسخ داخل مساحة التخزين المعزولة الخاصة بالفوج مع تنزيل فوري بصيغة JSON.
              </p>
            </div>
            <button
              type="button"
              onClick={triggerBackup}
              className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
            >
              إنشاء وتنزيل نسخة احتياطية الآن
            </button>
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-stone-100 dark:divide-zinc-800">
            {backups.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">لم تُحفظ نسخ سحابية في السجل بعد.</div>
            ) : (
              backups.map((b) => (
                <div key={b.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono font-bold">{b.storage_path.split('/').pop()}</div>
                    <div className="text-stone-500 tabular-nums mt-0.5">
                      {b.created_at ? new Date(b.created_at).toLocaleString('ar-TN') : '—'} · الحجم: {formatBytes(b.file_size_bytes)} · يُحفظ حتى {new Date(b.retention_until).toLocaleDateString('ar-TN')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadBackup(b)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 dark:border-zinc-700 px-3 py-1.5 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تنزيل</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 max-w-xl space-y-4">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-emerald-700" />
            <h2 className="text-base font-bold">تفضيلات الإشعارات والتنبيهات</h2>
          </div>

          <div className="space-y-3 text-sm">
            {(
              [
                ['proposals_enabled', 'المقترحات والقرارات والتصويت'],
                ['activities_enabled', 'إنشاء الأنشطة وتعديلها'],
                ['messages_enabled', 'الرسائل الجديدة في التواصل الداخلي'],
                ['tasks_enabled', 'التكليفات الجديدة وتحديثاتها'],
                ['accounts_enabled', 'الأحداث الإدارية الخاصة بالحسابات'],
                ['finance_enabled', 'التنبيهات المالية (للمخولين فقط)'],
                ['push_enabled', 'تفعيل إشعارات المتصفح الفورية (Push)'],
              ] as Array<[keyof typeof notifPrefs, string]>
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between py-2 border-b border-stone-100 dark:border-zinc-800">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={notifPrefs[key]}
                  onChange={(e) => setNotifPrefs((prev) => ({ ...prev, [key]: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-700"
                />
              </label>
            ))}
          </div>

          <button
            type="button"
            onClick={saveNotifPrefs}
            className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]"
          >
            حفظ الإعدادات
          </button>
        </div>
      )}

      {/* Create Leader Invite Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="دعوة قائد جديد للفوج">
        <form onSubmit={createLeaderInvite} className="space-y-3">
          <p className="text-xs text-stone-500">
            سيربط القائد حسابه عبر Google تلقائياً ببريده الإلكتروني أو عبر إدخال اسم المستخدم ورمز التفعيل (PIN) لمرة واحدة.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">اسم المستخدم (إنجليزي) *</label>
              <input type="text" required dir="ltr" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="leader.ahmad" className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">رمز التفعيل PIN (6 أرقام)</label>
              <input type="password" inputMode="numeric" maxLength={6} dir="ltr" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono text-center bg-white dark:bg-zinc-950" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold mb-1">البريد الإلكتروني (Google)</label>
              <input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="leader@gmail.com" className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold mb-1">الدور القيادي *</label>
              <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الاسم</label>
              <input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">اللقب</label>
              <input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white py-2.5 text-sm font-bold min-h-[44px]"
          >
            {submitting ? 'جاري إنشاء الدعوة...' : 'إصدار الدعوة وحفظها'}
          </button>
        </form>
      </Modal>

      {/* Flexible Permissions Matrix Modal */}
      <Modal
        open={Boolean(permTarget)}
        onClose={() => setPermTarget(null)}
        title={`الصلاحيات المرنة — ${permTarget ? `${permTarget.first_name} ${permTarget.last_name}`.trim() || permTarget.username : ''}`}
        maxWidth="max-w-3xl"
      >
        {permTarget && (
          <div className="space-y-4">
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
              <Lock className="w-4 h-4 shrink-0" />
              <span>قيد أمني إلزامي: إنشاء وتعديل وحذف المعاملات المالية والاشتراكات مسموح فقط لأمين المال ومساعد أمين المال.</span>
            </div>

            <div className="overflow-x-auto max-h-[55vh]">
              <table className="w-full text-xs text-right">
                <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800">
                  <tr>
                    <th className="py-2 px-3">القسم</th>
                    <th className="py-2 px-2 text-center">مشاهدة</th>
                    <th className="py-2 px-2 text-center">إضافة</th>
                    <th className="py-2 px-2 text-center">تعديل</th>
                    <th className="py-2 px-2 text-center">حذف</th>
                    <th className="py-2 px-2 text-center">اعتماد</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(Object.keys(SECTION_LABELS) as AppSection[]).map((sec) => {
                    const row = permMatrix[sec] ?? DEFAULT_FLAGS;
                    const isFinanceOfficer = permTarget.role === 'treasurer' || permTarget.role === 'assistant_treasurer';
                    const lockFinMut = (sec === 'finance' || sec === 'subscriptions') && !isFinanceOfficer;

                    return (
                      <tr key={sec}>
                        <td className="py-2 px-3 font-semibold">{SECTION_LABELS[sec]}</td>
                        {(['can_view', 'can_create', 'can_edit', 'can_delete', 'can_approve'] as const).map((field) => {
                          const disabled = lockFinMut && field !== 'can_view';
                          return (
                            <td key={field} className="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                disabled={disabled}
                                checked={!disabled && Boolean(row[field])}
                                onChange={(e) =>
                                  setPermMatrix((prev) => ({
                                    ...prev,
                                    [sec]: {
                                      ...(prev[sec] ?? DEFAULT_FLAGS),
                                      [field]: e.target.checked,
                                    },
                                  }))
                                }
                                className="w-4 h-4 accent-emerald-700 disabled:opacity-30"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              disabled={savingPerms}
              onClick={savePermissions}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white py-2.5 text-sm font-bold min-h-[44px]"
            >
              <UserCheck className="w-4 h-4" />
              <span>{savingPerms ? 'جاري الحفظ...' : 'حفظ مصفوفة الصلاحيات'}</span>
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
};
