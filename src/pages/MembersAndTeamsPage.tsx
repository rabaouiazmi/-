import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  FileSpreadsheet,
  History,
  Plus,
  Search,
  UserPlus,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  increment,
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
import { Member, Profile, Team } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { parseExcelFile } from '../services/exportService';

interface TransferRow {
  id: string;
  team_id: string;
  team_name: string;
  joined_at: string;
  left_at: string | null;
}

interface EvalRow {
  id: string;
  score: number | null;
  category: string;
  comment: string;
  is_private: boolean;
  created_at: string;
  recorded_by: string;
}

interface ExcelMappedRow {
  idx: number;
  first_name: string;
  last_name: string;
  birth_date: string;
  phone: string;
  guardian_name: string;
  guardian_phone: string;
  team_name: string;
  joined_scouts_at: string;
  duplicate: boolean;
  error: string | null;
}

export const MembersAndTeamsPage: React.FC = () => {
  const { troop, profile, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [tab, setTab] = useState<'members' | 'teams' | 'import'>('members');
  const [members, setMembers] = useState<Member[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [leaders, setLeaders] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('all');

  const [showMemberModal, setShowMemberModal] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [mFirst, setMFirst] = useState('');
  const [mLast, setMLast] = useState('');
  const [mBirth, setMBirth] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mGName, setMGName] = useState('');
  const [mGPhone, setMGPhone] = useState('');
  const [mTeamId, setMTeamId] = useState('');
  const [mJoined, setMJoined] = useState(new Date().toISOString().slice(0, 10));
  const [mNotes, setMNotes] = useState('');

  const [selectedScout, setSelectedScout] = useState<Member | null>(null);
  const [scoutHistory, setScoutHistory] = useState<TransferRow[]>([]);
  const [scoutEvals, setScoutEvals] = useState<EvalRow[]>([]);
  const [scoutAttendance, setScoutAttendance] = useState<Array<{ status: string; activityTitle: string; activityDate: string }>>([]);
  const [newEvalScore, setNewEvalScore] = useState(8);
  const [newEvalCat, setNewEvalCat] = useState('انضباط ومهارات');
  const [newEvalComment, setNewEvalComment] = useState('');
  const [newEvalPrivate, setNewEvalPrivate] = useState(false);

  const [showTeamModal, setShowTeamModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [tName, setTName] = useState('');
  const [tAgeGroup, setTAgeGroup] = useState('');
  const [tLeaderId, setTLeaderId] = useState('');
  const [tAssistId, setTAssistId] = useState('');

  const [excelHeaders, setExcelHeaders] = useState<string[]>([]);
  const [excelRawRows, setExcelRawRows] = useState<Record<string, string>[]>([]);
  const [colMap, setColMap] = useState({
    first_name: '',
    last_name: '',
    birth_date: '',
    phone: '',
    guardian_name: '',
    guardian_phone: '',
    team_name: '',
    joined_scouts_at: '',
  });
  const [previewRows, setPreviewRows] = useState<ExcelMappedRow[]>([]);
  const [importSummary, setImportSummary] = useState<{ imported: number; skipped: number } | null>(null);

  const loadAll = useCallback(async () => {
    if (!troop) return;
    setLoading(true);
    try {
      const tid = troop.id;
      const [mSnap, tSnap, lSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', tid, 'members'), where('troop_id', '==', tid), limit(500))),
        getDocs(query(collection(db, 'troops', tid, 'teams'), where('troop_id', '==', tid), limit(100))),
        getDocs(query(collection(db, 'troops', tid, 'leaders'), where('troop_id', '==', tid), limit(150))),
      ]);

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
            status: (r.status ?? 'active') as Member['status'],
            created_at: toIsoString(r.created_at),
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      const tList: Team[] = tSnap.docs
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
        .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

      const lList: Profile[] = lSnap.docs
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
            is_active: Boolean(r.is_active),
            profile_completed: Boolean(r.profile_completed),
            created_at: toIsoString(r.created_at),
          };
        })
        .filter((l) => l.is_active);

      setMembers(mList);
      setTeams(tList);
      setLeaders(lList);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, `troops/${troop.id}/members`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تحميل بيانات الكشافين والفرق'));
      }
    } finally {
      setLoading(false);
    }
  }, [troop, showError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openCreateMember = () => {
    setEditingMember(null);
    setMFirst('');
    setMLast('');
    setMBirth('');
    setMPhone('');
    setMGName('');
    setMGPhone('');
    setMTeamId(teams.find((t) => !t.is_archived)?.id ?? '');
    setMJoined(new Date().toISOString().slice(0, 10));
    setMNotes('');
    setShowMemberModal(true);
  };

  const openEditMember = (m: Member) => {
    setEditingMember(m);
    setMFirst(m.first_name);
    setMLast(m.last_name);
    setMBirth(m.birth_date ?? '');
    setMPhone(m.phone);
    setMGName(m.guardian_name);
    setMGPhone(m.guardian_phone);
    setMTeamId(m.team_id ?? '');
    setMJoined(m.joined_scouts_at);
    setMNotes(m.private_notes);
    setShowMemberModal(true);
  };

  const saveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop) return;
    const tid = troop.id;
    const now = serverTimestamp();
    const today = new Date().toISOString().slice(0, 10);

    try {
      const batch = writeBatch(db);
      if (editingMember) {
        const oldTeamId = editingMember.team_id ?? '';
        const newTeamId = mTeamId || '';

        batch.update(doc(db, 'troops', tid, 'members', editingMember.id), {
          team_id: newTeamId,
          first_name: mFirst.trim(),
          last_name: mLast.trim(),
          birth_date: mBirth || '',
          phone: mPhone.trim(),
          guardian_name: mGName.trim(),
          guardian_phone: mGPhone.trim(),
          joined_scouts_at: mJoined || today,
          private_notes: mNotes.trim(),
          status: editingMember.status,
          updated_at: now,
        });

        if (oldTeamId !== newTeamId) {
          if (oldTeamId) {
            const prevHistSnap = await getDocs(
              query(
                collection(db, 'troops', tid, 'team_history'),
                where('troop_id', '==', tid),
                where('member_id', '==', editingMember.id),
                limit(20)
              )
            );
            for (const hDoc of prevHistSnap.docs) {
              if (!hDoc.data().left_at) {
                batch.update(hDoc.ref, { left_at: today });
              }
            }
          }
          if (newTeamId) {
            const histId = newDocId();
            const teamObj = teams.find((t) => t.id === newTeamId);
            batch.set(doc(db, 'troops', tid, 'team_history', histId), {
              id: histId,
              troop_id: tid,
              member_id: editingMember.id,
              team_id: newTeamId,
              team_name: teamObj?.name ?? '',
              joined_at: today,
              left_at: '',
              created_at: now,
            });
          }
        }

        await batch.commit();
        showSuccess('تم تحديث بيانات الكشاف وحفظ سجل الانتقال');
      } else {
        const memberId = newDocId();
        batch.set(doc(db, 'troops', tid, 'members', memberId), {
          id: memberId,
          troop_id: tid,
          team_id: mTeamId || '',
          first_name: mFirst.trim(),
          last_name: mLast.trim(),
          birth_date: mBirth || '',
          phone: mPhone.trim(),
          guardian_name: mGName.trim(),
          guardian_phone: mGPhone.trim(),
          joined_scouts_at: mJoined || today,
          private_notes: mNotes.trim(),
          status: 'active',
          created_at: now,
          updated_at: now,
        });

        if (mTeamId) {
          const histId = newDocId();
          const teamObj = teams.find((t) => t.id === mTeamId);
          batch.set(doc(db, 'troops', tid, 'team_history', histId), {
            id: histId,
            troop_id: tid,
            member_id: memberId,
            team_id: mTeamId,
            team_name: teamObj?.name ?? '',
            joined_at: mJoined || today,
            left_at: '',
            created_at: now,
          });
        }

        batch.update(doc(db, 'troops', tid), {
          members_count: increment(1),
          updated_at: now,
        });

        await batch.commit();
        showSuccess('تمت إضافة الكشاف بنجاح');
      }
      setShowMemberModal(false);
      await loadAll();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${tid}/members`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر حفظ بيانات الكشاف'));
      }
    }
  };

  const openScoutProfile = async (m: Member) => {
    if (!troop || !profile) return;
    setSelectedScout(m);
    const tid = troop.id;
    try {
      const [histSnap, evalSnap, attSnap, actsSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'troops', tid, 'team_history'),
            where('troop_id', '==', tid),
            where('member_id', '==', m.id),
            limit(50)
          )
        ),
        getDocs(
          query(
            collection(db, 'troops', tid, 'evaluations'),
            where('troop_id', '==', tid),
            where('member_id', '==', m.id),
            limit(100)
          )
        ),
        getDocs(
          query(
            collection(db, 'troops', tid, 'attendance'),
            where('troop_id', '==', tid),
            where('member_id', '==', m.id),
            limit(100)
          )
        ),
        getDocs(query(collection(db, 'troops', tid, 'activities'), where('troop_id', '==', tid), limit(150))),
      ]);

      const actMap = new Map<string, { title: string; date: string }>();
      for (const a of actsSnap.docs) {
        const d = a.data();
        actMap.set(a.id, { title: String(d.title ?? 'نشاط'), date: String(d.activity_date ?? '') });
      }

      const histList: TransferRow[] = histSnap.docs
        .map((d) => {
          const r = d.data();
          const tNameResolved = r.team_name ? String(r.team_name) : teams.find((t) => t.id === r.team_id)?.name ?? 'فرقة';
          return {
            id: d.id,
            team_id: String(r.team_id),
            team_name: tNameResolved,
            joined_at: String(r.joined_at ?? ''),
            left_at: r.left_at ? String(r.left_at) : null,
          };
        })
        .sort((a, b) => b.joined_at.localeCompare(a.joined_at));

      const isCommander = profile.role === 'troop_leader' || profile.role === 'deputy_leader';
      const evalList: EvalRow[] = evalSnap.docs
        .map((d) => {
          const r = d.data();
          return {
            id: d.id,
            score: Number(r.score ?? 0),
            category: String(r.category ?? ''),
            comment: String(r.comment ?? ''),
            is_private: Boolean(r.is_private),
            created_at: toIsoString(r.created_at),
            recorded_by: String(r.recorded_by ?? ''),
          };
        })
        .filter((ev) => !ev.is_private || ev.recorded_by === profile.id || isCommander)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      const attList = attSnap.docs
        .map((d) => {
          const r = d.data();
          const act = actMap.get(String(r.activity_id));
          return {
            status: String(r.status),
            activityTitle: act?.title ?? 'نشاط',
            activityDate: act?.date ?? '',
          };
        })
        .sort((a, b) => b.activityDate.localeCompare(a.activityDate));

      setScoutHistory(histList);
      setScoutEvals(evalList);
      setScoutAttendance(attList);
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل سجل الكشاف'));
    }
  };

  const addEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedScout || !troop || !profile || !newEvalComment.trim()) return;
    const evalId = newDocId();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'evaluations', evalId), {
        id: evalId,
        troop_id: troop.id,
        member_id: selectedScout.id,
        score: Number(newEvalScore),
        category: newEvalCat.trim() || 'عام',
        comment: newEvalComment.trim(),
        is_private: newEvalPrivate,
        recorded_by: profile.id,
        created_at: serverTimestamp(),
      });
      showSuccess('تمت إضافة التقييم في سجل تطور الكشاف');
      setNewEvalComment('');
      await openScoutProfile(selectedScout);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troop.id}/evaluations/${evalId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر إضافة التقييم'));
      }
    }
  };

  const saveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop) return;
    const tid = troop.id;
    try {
      if (editingTeam) {
        await updateDoc(doc(db, 'troops', tid, 'teams', editingTeam.id), {
          name: tName.trim(),
          age_group: tAgeGroup.trim(),
          leader_id: tLeaderId || '',
          assistant_leader_id: tAssistId || '',
          is_archived: editingTeam.is_archived,
          archived_at: editingTeam.archived_at ?? '',
          updated_at: serverTimestamp(),
        });
        showSuccess('تم تحديث بيانات الفرقة');
      } else {
        const teamId = newDocId();
        await setDoc(doc(db, 'troops', tid, 'teams', teamId), {
          id: teamId,
          troop_id: tid,
          name: tName.trim(),
          age_group: tAgeGroup.trim(),
          leader_id: tLeaderId || '',
          assistant_leader_id: tAssistId || '',
          is_archived: false,
          archived_at: '',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
        showSuccess('تم إنشاء الفرقة بنجاح');
      }
      setShowTeamModal(false);
      await loadAll();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `troops/${tid}/teams`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر حفظ بيانات الفرقة'));
      }
    }
  };

  const archiveTeam = async (team: Team) => {
    if (!troop) return;
    const nextArchived = !team.is_archived;
    try {
      await updateDoc(doc(db, 'troops', troop.id, 'teams', team.id), {
        is_archived: nextArchived,
        archived_at: nextArchived ? new Date().toISOString() : '',
        updated_at: serverTimestamp(),
      });
      showSuccess(team.is_archived ? 'تم استرجاع الفرقة' : 'تمت أرشفة الفرقة مع الحفاظ على سجلها التاريخي');
      await loadAll();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `troops/${troop.id}/teams/${team.id}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر تغيير حالة الفرقة'));
      }
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { headers, rows } = await parseExcelFile(file);
      setExcelHeaders(headers);
      setExcelRawRows(rows);
      setImportSummary(null);

      const guess = (keywords: string[]) => headers.find((h) => keywords.some((k) => h.includes(k))) ?? '';

      const nextMap = {
        first_name: guess(['الاسم', 'اسم الكشاف', 'first']),
        last_name: guess(['اللقب', 'العائلة', 'last']),
        birth_date: guess(['الولادة', 'تاريخ الميلاد', 'birth']),
        phone: guess(['الهاتف', 'جوال', 'phone']),
        guardian_name: guess(['الولي', 'الأب', 'guardian']),
        guardian_phone: guess(['هاتف الولي', 'رقم الولي']),
        team_name: guess(['الفرقة', 'team']),
        joined_scouts_at: guess(['الانضمام', 'joined']),
      };
      setColMap(nextMap);
      buildExcelPreview(rows, nextMap);
    } catch (err) {
      showError((err as Error).message || 'تعذر قراءة ملف Excel');
    }
  };

  const buildExcelPreview = (rows: Record<string, string>[], map: typeof colMap) => {
    const existingSet = new Set(
      members.map((m) => `${m.first_name.trim()}|${m.last_name.trim()}|${m.birth_date ?? ''}`)
    );
    const seenInFile = new Set<string>();

    const mapped: ExcelMappedRow[] = rows.map((r, i) => {
      const first_name = (r[map.first_name] ?? '').trim();
      const last_name = (r[map.last_name] ?? '').trim();
      const birth_date = (r[map.birth_date] ?? '').trim();
      const key = `${first_name}|${last_name}|${birth_date}`;
      const duplicate = existingSet.has(key) || seenInFile.has(key);
      seenInFile.add(key);

      let error: string | null = null;
      if (!first_name || !last_name) error = 'الاسم واللقب مطلوبان';
      else if (birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(birth_date)) error = 'صيغة التاريخ يجب أن تكون YYYY-MM-DD';

      return {
        idx: i + 1,
        first_name,
        last_name,
        birth_date,
        phone: (r[map.phone] ?? '').trim(),
        guardian_name: (r[map.guardian_name] ?? '').trim(),
        guardian_phone: (r[map.guardian_phone] ?? '').trim(),
        team_name: (r[map.team_name] ?? '').trim(),
        joined_scouts_at: (r[map.joined_scouts_at] ?? '').trim() || new Date().toISOString().slice(0, 10),
        duplicate,
        error,
      };
    });
    setPreviewRows(mapped);
  };

  const updatePreviewCell = (idx: number, field: keyof ExcelMappedRow, val: string) => {
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.idx !== idx) return row;
        const updated = { ...row, [field]: val };
        let error: string | null = null;
        if (!updated.first_name.trim() || !updated.last_name.trim()) error = 'الاسم واللقب مطلوبان';
        else if (updated.birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(updated.birth_date)) error = 'صيغة التاريخ YYYY-MM-DD';
        return { ...updated, error };
      })
    );
  };

  const confirmExcelImport = async () => {
    if (!troop) return;
    const validRows = previewRows.filter((r) => !r.error && !r.duplicate);
    const skipped = previewRows.length - validRows.length;
    if (validRows.length === 0) {
      showError('لا توجد سجلات صالحة للاستيراد');
      return;
    }

    const tid = troop.id;
    try {
      const chunkSize = 180;
      for (let i = 0; i < validRows.length; i += chunkSize) {
        const chunk = validRows.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        const now = serverTimestamp();

        for (const r of chunk) {
          const matchedTeam = teams.find((t) => t.name.trim() === r.team_name.trim());
          const memberId = newDocId();
          const joinedDate = /^\d{4}-\d{2}-\d{2}$/.test(r.joined_scouts_at)
            ? r.joined_scouts_at
            : new Date().toISOString().slice(0, 10);

          batch.set(doc(db, 'troops', tid, 'members', memberId), {
            id: memberId,
            troop_id: tid,
            team_id: matchedTeam?.id ?? '',
            first_name: r.first_name.trim(),
            last_name: r.last_name.trim(),
            birth_date: r.birth_date || '',
            phone: r.phone,
            guardian_name: r.guardian_name,
            guardian_phone: r.guardian_phone,
            joined_scouts_at: joinedDate,
            private_notes: '',
            status: 'active',
            created_at: now,
            updated_at: now,
          });

          if (matchedTeam) {
            const histId = newDocId();
            batch.set(doc(db, 'troops', tid, 'team_history', histId), {
              id: histId,
              troop_id: tid,
              member_id: memberId,
              team_id: matchedTeam.id,
              team_name: matchedTeam.name,
              joined_at: joinedDate,
              left_at: '',
              created_at: now,
            });
          }
        }

        if (i + chunkSize >= validRows.length) {
          batch.update(doc(db, 'troops', tid), {
            members_count: increment(validRows.length),
            updated_at: now,
          });
        }
        await batch.commit();
      }

      setImportSummary({ imported: validRows.length, skipped });
      showSuccess(`تم استيراد ${validRows.length} كشافاً بنجاح`);
      await loadAll();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${tid}/members`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر استيراد السجلات'));
      }
    }
  };

  const filteredMembers = members.filter((m) => {
    const matchesTeam = teamFilter === 'all' || m.team_id === teamFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      `${m.first_name} ${m.last_name}`.toLowerCase().includes(q) ||
      m.guardian_name.toLowerCase().includes(q) ||
      m.phone.includes(q);
    return matchesTeam && matchesSearch;
  });

  const leaderName = (id: string | null) => {
    const l = leaders.find((x) => x.id === id);
    return l ? `${l.first_name} ${l.last_name}`.trim() || l.username : 'غير معيّن';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">
            إدارة الكشافين والفرق
          </h1>
          <p className="text-xs text-stone-500">الهيكل المعتمد: الفوج ← الفرق ← الكشافون</p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-zinc-800">
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'members' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600 dark:text-zinc-400'
            }`}
          >
            الكشافون ({members.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('teams')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'teams' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600 dark:text-zinc-400'
            }`}
          >
            الفرق ({teams.filter((t) => !t.is_archived).length})
          </button>
          {can('members', 'create') && (
            <button
              type="button"
              onClick={() => setTab('import')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'import' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600 dark:text-zinc-400'
              }`}
            >
              استيراد Excel
            </button>
          )}
        </div>
      </div>

      {tab === 'members' && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-stone-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالاسم، الولي، أو الهاتف..."
                className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 pr-9 pl-3 py-2.5 text-sm"
              />
            </div>

            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="rounded-xl border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2.5 text-sm"
            >
              <option value="all">جميع الفرق</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.is_archived ? '(مؤرشفة)' : ''}
                </option>
              ))}
            </select>

            {can('members', 'create') && (
              <button
                type="button"
                onClick={openCreateMember}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
              >
                <UserPlus className="w-4 h-4" />
                <span>إضافة كشاف</span>
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-x-auto">
            {loading ? (
              <div className="p-8 text-center text-sm text-stone-500">جاري تحميل الأعضاء...</div>
            ) : filteredMembers.length === 0 ? (
              <div className="p-10 text-center text-sm text-stone-500">لا يوجد كشافون مطابقون للبحث.</div>
            ) : (
              <table className="w-full text-sm text-right">
                <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800 text-xs text-stone-600">
                  <tr>
                    <th className="py-3 px-4">الكشاف</th>
                    <th className="py-3 px-4">الفرقة</th>
                    <th className="py-3 px-4">الولي والهاتف</th>
                    <th className="py-3 px-4">تاريخ الانضمام</th>
                    <th className="py-3 px-4">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {filteredMembers.map((m) => {
                    const team = teams.find((t) => t.id === m.team_id);
                    return (
                      <tr key={m.id} className="hover:bg-stone-50/70 dark:hover:bg-zinc-800/40">
                        <td className="py-3 px-4">
                          <div className="font-bold text-stone-900 dark:text-zinc-100">
                            {m.first_name} {m.last_name}
                          </div>
                          <div className="text-xs text-stone-500 tabular-nums">
                            {m.birth_date ? `مواليد ${m.birth_date}` : ''} {m.phone ? `· ${m.phone}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium">
                          {team?.name ?? 'غير مفرّز'}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div>{m.guardian_name || '—'}</div>
                          <div className="text-stone-500 font-mono">{m.guardian_phone}</div>
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums">{m.joined_scouts_at}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openScoutProfile(m)}
                              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium hover:bg-stone-100 dark:hover:bg-zinc-800"
                            >
                              <History className="w-3.5 h-3.5" />
                              <span>سجل التطور</span>
                            </button>
                            {can('members', 'edit') && (
                              <button
                                type="button"
                                onClick={() => openEditMember(m)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-700/30 text-emerald-800 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                              >
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                                <span>تعديل / نقل</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {tab === 'teams' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {can('teams', 'create') && (
              <button
                type="button"
                onClick={() => {
                  setEditingTeam(null);
                  setTName('');
                  setTAgeGroup('');
                  setTLeaderId('');
                  setTAssistId('');
                  setShowTeamModal(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء فرقة جديدة</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {teams.map((t) => {
              const count = members.filter((m) => m.team_id === t.id && m.status === 'active').length;
              return (
                <div
                  key={t.id}
                  className={`rounded-2xl border p-5 space-y-3 bg-white dark:bg-zinc-900 ${
                    t.is_archived ? 'border-stone-200 dark:border-zinc-800 opacity-75' : 'border-stone-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-base text-stone-900 dark:text-zinc-100">{t.name}</h3>
                      <p className="text-xs text-stone-500">{t.age_group || 'فرقة كشفية'} · {count} كشاف</p>
                    </div>
                    {t.is_archived && (
                      <span className="text-xs text-amber-600 font-semibold">مؤرشفة</span>
                    )}
                  </div>
                  <div className="text-xs space-y-1 text-stone-600 dark:text-zinc-300">
                    <div>قائد الفرقة: <span className="font-semibold">{leaderName(t.leader_id)}</span></div>
                    <div>مساعد قائد الفرقة: <span className="font-semibold">{leaderName(t.assistant_leader_id)}</span></div>
                  </div>
                  {can('teams', 'edit') && (
                    <div className="flex items-center gap-2 pt-2 border-t border-stone-100 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTeam(t);
                          setTName(t.name);
                          setTAgeGroup(t.age_group);
                          setTLeaderId(t.leader_id ?? '');
                          setTAssistId(t.assistant_leader_id ?? '');
                          setShowTeamModal(true);
                        }}
                        className="rounded-lg border border-stone-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => archiveTeam(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-400"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>{t.is_archived ? 'استرجاع' : 'أرشفة'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'import' && (
        <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">استيراد الكشافين من ملف Excel</h2>
              <p className="text-xs text-stone-500">معاينة، مطابقة الأعمدة، اكتشاف التكرار، وتصحيح البيانات قبل التأكيد</p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold cursor-pointer min-h-[44px]">
              <FileSpreadsheet className="w-4 h-4" />
              <span>رفع ملف Excel (.xlsx)</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleExcelUpload} />
            </label>
          </div>

          {excelHeaders.length > 0 && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {(
                  [
                    ['first_name', 'الاسم *'],
                    ['last_name', 'اللقب *'],
                    ['birth_date', 'تاريخ الولادة'],
                    ['phone', 'هاتف الكشاف'],
                    ['guardian_name', 'اسم الولي'],
                    ['guardian_phone', 'هاتف الولي'],
                    ['team_name', 'الفرقة'],
                    ['joined_scouts_at', 'تاريخ الانضمام'],
                  ] as Array<[keyof typeof colMap, string]>
                ).map(([field, label]) => (
                  <div key={field}>
                    <label className="block text-xs font-semibold mb-1">{label}</label>
                    <select
                      value={colMap[field]}
                      onChange={(e) => {
                        const next = { ...colMap, [field]: e.target.value };
                        setColMap(next);
                        buildExcelPreview(excelRawRows, next);
                      }}
                      className="w-full rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
                    >
                      <option value="">-- غير مطابق --</option>
                      {excelHeaders.map((h) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto border border-stone-200 dark:border-zinc-800 rounded-xl">
                <table className="w-full text-xs text-right">
                  <thead className="bg-stone-50 dark:bg-zinc-950 border-b border-stone-200 dark:border-zinc-800">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">الاسم</th>
                      <th className="py-2 px-3">اللقب</th>
                      <th className="py-2 px-3">الولادة</th>
                      <th className="py-2 px-3">الولي</th>
                      <th className="py-2 px-3">الفرقة</th>
                      <th className="py-2 px-3">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                    {previewRows.map((row) => (
                      <tr key={row.idx} className={row.error || row.duplicate ? 'bg-red-50/50 dark:bg-red-950/20' : ''}>
                        <td className="py-2 px-3 tabular-nums">{row.idx}</td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.first_name}
                            onChange={(e) => updatePreviewCell(row.idx, 'first_name', e.target.value)}
                            className="w-24 rounded border border-stone-300 dark:border-zinc-700 px-2 py-1 bg-white dark:bg-zinc-950"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={row.last_name}
                            onChange={(e) => updatePreviewCell(row.idx, 'last_name', e.target.value)}
                            className="w-24 rounded border border-stone-300 dark:border-zinc-700 px-2 py-1 bg-white dark:bg-zinc-950"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            dir="ltr"
                            value={row.birth_date}
                            onChange={(e) => updatePreviewCell(row.idx, 'birth_date', e.target.value)}
                            className="w-24 rounded border border-stone-300 dark:border-zinc-700 px-2 py-1 font-mono bg-white dark:bg-zinc-950"
                          />
                        </td>
                        <td className="py-2 px-3">{row.guardian_name || '—'}</td>
                        <td className="py-2 px-3">{row.team_name || '—'}</td>
                        <td className="py-2 px-3 font-semibold">
                          {row.error ? (
                            <span className="text-red-600">{row.error}</span>
                          ) : row.duplicate ? (
                            <span className="text-amber-600">مكرر (سيُتجاوز)</span>
                          ) : (
                            <span className="text-emerald-700">جاهز</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-stone-600">
                  جاهز للاستيراد: {previewRows.filter((r) => !r.error && !r.duplicate).length} من {previewRows.length}
                </span>
                <button
                  type="button"
                  onClick={confirmExcelImport}
                  className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-5 py-2.5 text-sm font-bold min-h-[44px]"
                >
                  تأكيد الاستيراد
                </button>
              </div>
            </>
          )}

          {importSummary && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-900 dark:text-emerald-200">
              تم استيراد {importSummary.imported} سجل بنجاح، وتم استبعاد {importSummary.skipped} سجل (مكرر أو يحتوي على أخطاء).
            </div>
          )}
        </div>
      )}

      <Modal
        open={showMemberModal}
        onClose={() => setShowMemberModal(false)}
        title={editingMember ? 'تعديل أو نقل كشاف' : 'إضافة كشاف جديد'}
      >
        <form onSubmit={saveMember} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">الاسم *</label>
              <input type="text" required value={mFirst} onChange={(e) => setMFirst(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">اللقب *</label>
              <input type="text" required value={mLast} onChange={(e) => setMLast(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">تاريخ الولادة</label>
              <input type="date" value={mBirth} onChange={(e) => setMBirth(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">هاتف الكشاف</label>
              <input type="tel" dir="ltr" value={mPhone} onChange={(e) => setMPhone(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">اسم الولي</label>
              <input type="text" value={mGName} onChange={(e) => setMGName(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">رقم هاتف الولي</label>
              <input type="tel" dir="ltr" value={mGPhone} onChange={(e) => setMGPhone(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm font-mono bg-white dark:bg-zinc-950" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">الفرقة</label>
              <select value={mTeamId} onChange={(e) => setMTeamId(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
                <option value="">-- بدون فرقة --</option>
                {teams.filter((t) => !t.is_archived || t.id === mTeamId).map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">تاريخ الانضمام للكشافة</label>
              <input type="date" value={mJoined} onChange={(e) => setMJoined(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">ملاحظات خاصة</label>
            <textarea rows={2} value={mNotes} onChange={(e) => setMNotes(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            حفظ البيانات
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(selectedScout)}
        onClose={() => setSelectedScout(null)}
        title={`سجل تطور الكشاف: ${selectedScout?.first_name ?? ''} ${selectedScout?.last_name ?? ''}`}
        maxWidth="max-w-2xl"
      >
        {selectedScout && (
          <div className="space-y-5">
            <div>
              <h4 className="text-xs font-bold text-stone-500 mb-2">سجل الانتقالات بين الفرق</h4>
              {scoutHistory.length === 0 ? (
                <p className="text-xs text-stone-400">لا توجد انتقالات مسجلة.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {scoutHistory.map((h) => (
                    <li key={h.id} className="flex items-center justify-between border-b border-stone-100 dark:border-zinc-800 pb-1.5">
                      <span className="font-semibold">{h.team_name}</span>
                      <span className="tabular-nums text-stone-500">
                        من {h.joined_at} {h.left_at ? `إلى ${h.left_at}` : '(الفرقة الحالية)'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="text-xs font-bold text-stone-500 mb-2">الحضور والمشاركات ({scoutAttendance.length})</h4>
              <div className="max-h-32 overflow-y-auto space-y-1 text-xs">
                {scoutAttendance.map((a, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <span>{a.activityTitle}</span>
                    <span className="text-stone-500 tabular-nums">
                      {a.activityDate} · {a.status === 'present' ? 'حاضر' : a.status === 'absent' ? 'غائب' : a.status === 'late' ? 'متأخر' : 'مبرر'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-stone-500 mb-2">ملاحظات القادة والتقييمات</h4>
              <div className="space-y-2 max-h-40 overflow-y-auto mb-3">
                {scoutEvals.map((ev) => (
                  <div key={ev.id} className="rounded-xl border border-stone-200 dark:border-zinc-800 p-2.5 text-xs space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span>{ev.category} {ev.is_private ? '(ملاحظة خاصة)' : ''}</span>
                      <span className="tabular-nums text-emerald-700">{ev.score}/10</span>
                    </div>
                    <p className="text-stone-600 dark:text-zinc-300">{ev.comment}</p>
                  </div>
                ))}
              </div>

              {can('members', 'edit') && (
                <form onSubmit={addEvaluation} className="space-y-2 border-t border-stone-200 dark:border-zinc-800 pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <input type="text" value={newEvalCat} onChange={(e) => setNewEvalCat(e.target.value)} placeholder="مجال التقييم" className="rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-950" />
                    <input type="number" min={1} max={10} value={newEvalScore} onChange={(e) => setNewEvalScore(Number(e.target.value))} className="rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950" />
                  </div>
                  <textarea rows={2} required value={newEvalComment} onChange={(e) => setNewEvalComment(e.target.value)} placeholder="أضف ملاحظة أو تقييماً..." className="w-full rounded-lg border border-stone-300 dark:border-zinc-700 px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-950" />
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={newEvalPrivate} onChange={(e) => setNewEvalPrivate(e.target.checked)} />
                      <span>ملاحظة خاصة (للقادة المخولين فقط)</span>
                    </label>
                    <button type="submit" className="rounded-lg bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-bold">
                      إضافة تقييم
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={showTeamModal}
        onClose={() => setShowTeamModal(false)}
        title={editingTeam ? 'تعديل فرقة' : 'إنشاء فرقة كشفية'}
      >
        <form onSubmit={saveTeam} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">اسم الفرقة *</label>
            <input type="text" required value={tName} onChange={(e) => setTName(e.target.value)} placeholder="فرقة الأشبال / الكشاف..." className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">الفئة العمرية</label>
            <input type="text" value={tAgeGroup} onChange={(e) => setTAgeGroup(e.target.value)} placeholder="8 - 11 سنة" className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">قائد الفرقة</label>
            <select value={tLeaderId} onChange={(e) => setTLeaderId(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
              <option value="">-- اختر قائداً --</option>
              {leaders.map((l) => (
                <option key={l.id} value={l.id}>{`${l.first_name} ${l.last_name}`.trim() || l.username}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">مساعد قائد الفرقة</label>
            <select value={tAssistId} onChange={(e) => setTAssistId(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
              <option value="">-- اختر مساعداً --</option>
              {leaders.map((l) => (
                <option key={l.id} value={l.id}>{`${l.first_name} ${l.last_name}`.trim() || l.username}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            حفظ الفرقة
          </button>
        </form>
      </Modal>
    </div>
  );
};
