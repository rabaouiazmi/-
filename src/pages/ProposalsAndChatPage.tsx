import React, { useCallback, useEffect, useState } from 'react';
import { Check, MessageCircle, Plus, Send, ThumbsUp, Vote, X } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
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
} from '../services/firestoreHelpers';
import { Profile, Proposal, ProposalOption } from '../types/domain';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';

interface VoteRow {
  id: string;
  proposal_id: string;
  option_id: string;
  user_id: string;
}

interface CommentRow {
  id: string;
  proposal_id: string;
  user_id: string;
  body: string;
  created_at: string;
}

interface ConversationRow {
  id: string;
  type: 'group' | 'direct';
  title: string;
  created_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

export const ProposalsAndChatPage: React.FC<{ initialTab?: 'proposals' | 'chat' }> = ({
  initialTab = 'proposals',
}) => {
  const { troop, profile, can } = useAuth();
  const { showError, showSuccess } = useToast();

  const [tab, setTab] = useState<'proposals' | 'chat'>(initialTab);
  const [leaders, setLeaders] = useState<Profile[]>([]);

  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [votes, setVotes] = useState<VoteRow[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [showNewProp, setShowNewProp] = useState(false);
  const [pTitle, setPTitle] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pOptionsText, setPOptionsText] = useState('موافق\nغير موافق\nممتنع');
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>('');
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [msgText, setMsgText] = useState('');
  const [showNewDirect, setShowNewDirect] = useState(false);
  const [directTargetId, setDirectTargetId] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadStaticLeadersAndConversations = useCallback(async () => {
    if (!troop || !profile) return;
    const tid = troop.id;
    try {
      const [lSnap, groupConvSnap, directConvSnap] = await Promise.all([
        getDocs(query(collection(db, 'troops', tid, 'leaders'), where('troop_id', '==', tid), limit(150))),
        getDocs(
          query(
            collection(db, 'troops', tid, 'conversations'),
            where('troop_id', '==', tid),
            where('type', '==', 'group'),
            limit(20)
          )
        ),
        getDocs(
          query(
            collection(db, 'troops', tid, 'conversations'),
            where('troop_id', '==', tid),
            where('participant_ids', 'array-contains', profile.id),
            limit(40)
          )
        ),
      ]);

      setLeaders(
        lSnap.docs.map((d) => {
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
      );

      const convMap = new Map<string, ConversationRow>();
      for (const docSnap of [...groupConvSnap.docs, ...directConvSnap.docs]) {
        const r = docSnap.data();
        convMap.set(docSnap.id, {
          id: docSnap.id,
          type: r.type === 'direct' ? 'direct' : 'group',
          title: String(r.title ?? ''),
          created_at: toIsoString(r.created_at),
        });
      }
      const cList = Array.from(convMap.values()).sort((a, b) => a.created_at.localeCompare(b.created_at));
      setConversations(cList);
      if (!activeConvId && cList.length > 0) {
        setActiveConvId(cList[0].id);
      }
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحميل بيانات المحادثات'));
    }
  }, [troop, profile, activeConvId, showError]);

  useEffect(() => {
    void loadStaticLeadersAndConversations();
  }, [loadStaticLeadersAndConversations]);

  // Realtime proposals, votes, comments listeners
  useEffect(() => {
    if (!troop) return;
    const tid = troop.id;

    const unsubProps = onSnapshot(
      query(collection(db, 'troops', tid, 'proposals'), where('troop_id', '==', tid), limit(100)),
      (snap) => {
        const list: Proposal[] = snap.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              season_id: r.season_id ? String(r.season_id) : null,
              title: String(r.title ?? ''),
              description: String(r.description ?? ''),
              options: Array.isArray(r.options)
                ? r.options.map((o: { id?: string; label?: string }) => ({
                    id: String(o.id ?? ''),
                    label: String(o.label ?? ''),
                  }))
                : [],
              status: r.status,
              created_by: String(r.created_by ?? ''),
              reviewed_by: r.reviewed_by ? String(r.reviewed_by) : null,
              decision_note: r.decision_note ? String(r.decision_note) : null,
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        setProposals(list);
      },
      (err) => {
        console.error(err);
      }
    );

    const unsubVotes = onSnapshot(
      query(collection(db, 'troops', tid, 'votes'), where('troop_id', '==', tid), limit(500)),
      (snap) => {
        setVotes(
          snap.docs.map((d) => ({
            id: d.id,
            proposal_id: String(d.data().proposal_id),
            option_id: String(d.data().option_id),
            user_id: String(d.data().user_id),
          }))
        );
      }
    );

    const unsubComments = onSnapshot(
      query(collection(db, 'troops', tid, 'comments'), where('troop_id', '==', tid), limit(300)),
      (snap) => {
        setComments(
          snap.docs
            .filter((d) => Boolean(d.data().proposal_id))
            .map((d) => ({
              id: d.id,
              proposal_id: String(d.data().proposal_id),
              user_id: String(d.data().user_id),
              body: String(d.data().body ?? ''),
              created_at: toIsoString(d.data().created_at),
            }))
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
        );
      }
    );

    return () => {
      unsubProps();
      unsubVotes();
      unsubComments();
    };
  }, [troop]);

  // Realtime messages listener for active conversation
  useEffect(() => {
    if (!troop || !activeConvId) return;
    const tid = troop.id;
    const unsub = onSnapshot(
      query(
        collection(db, 'troops', tid, 'messages'),
        where('troop_id', '==', tid),
        where('conversation_id', '==', activeConvId),
        limit(150)
      ),
      (snap) => {
        setMessages(
          snap.docs
            .map((d) => {
              const r = d.data();
              return {
                id: d.id,
                conversation_id: String(r.conversation_id),
                sender_id: String(r.sender_id),
                body: String(r.body ?? ''),
                created_at: toIsoString(r.created_at),
              };
            })
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
        );
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, `troops/${tid}/messages`);
        } catch (wrapped) {
          showError(formatErrorForUser(wrapped, 'تعذر مزامنة الرسائل'));
        }
      }
    );
    return unsub;
  }, [troop, activeConvId, showError]);

  const isCommander = profile?.role === 'troop_leader' || profile?.role === 'deputy_leader';

  const createProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!troop || !profile) return;
    const opts: ProposalOption[] = pOptionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10)
      .map((label, idx) => ({ id: `opt_${idx + 1}_${newDocId().slice(0, 6)}`, label }));

    if (opts.length < 2) {
      showError('يرجى إدخال خيارين على الأقل للتصويت');
      return;
    }

    const propId = newDocId();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'proposals', propId), {
        id: propId,
        troop_id: troop.id,
        season_id: '',
        title: pTitle.trim(),
        description: pDesc.trim(),
        options: opts,
        status: 'pending_approval',
        created_by: profile.id,
        reviewed_by: '',
        decision_note: '',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      showSuccess('تم إرسال المقترح بانتظار موافقة قيادة الفوج');
      setShowNewProp(false);
      setPTitle('');
      setPDesc('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `troops/${troop.id}/proposals/${propId}`);
      } catch (wrapped) {
        showError(formatErrorForUser(wrapped, 'تعذر إنشاء المقترح'));
      }
    }
  };

  const reviewProposal = async (id: string, nextStatus: 'approved' | 'rejected' | 'closed') => {
    if (!troop || !profile) return;
    try {
      await updateDoc(doc(db, 'troops', troop.id, 'proposals', id), {
        status: nextStatus,
        reviewed_by: profile.id,
        decision_note: '',
        updated_at: serverTimestamp(),
      });
      showSuccess(nextStatus === 'approved' ? 'تمت الموافقة وفتح التصويت المباشر' : 'تم تحديث حالة المقترح');
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تحديث المقترح'));
    }
  };

  const castVote = async (proposalId: string, optionId: string) => {
    if (!troop || !profile) return;
    const voteId = `${proposalId}_${profile.id}`;
    try {
      await setDoc(doc(db, 'troops', troop.id, 'votes', voteId), {
        id: voteId,
        troop_id: troop.id,
        proposal_id: proposalId,
        option_id: optionId,
        user_id: profile.id,
        created_at: serverTimestamp(),
      });
      showSuccess('تم تسجيل صوتك بنجاح');
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر تسجيل الصوت أو تم التصويت مسبقاً'));
    }
  };

  const postComment = async (proposalId: string) => {
    const text = (commentInputs[proposalId] ?? '').trim();
    if (!text || !troop || !profile) return;
    const commentId = newDocId();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'comments', commentId), {
        id: commentId,
        troop_id: troop.id,
        proposal_id: proposalId,
        user_id: profile.id,
        body: text,
        created_at: serverTimestamp(),
      });
      setCommentInputs((prev) => ({ ...prev, [proposalId]: '' }));
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر إرسال التعليق'));
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim() || !activeConvId || !troop || !profile) return;
    const body = msgText.trim();
    const msgId = newDocId();
    setMsgText('');
    try {
      await setDoc(doc(db, 'troops', troop.id, 'messages', msgId), {
        id: msgId,
        troop_id: troop.id,
        conversation_id: activeConvId,
        sender_id: profile.id,
        body,
        created_at: serverTimestamp(),
      });
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر إرسال الرسالة'));
    }
  };

  const startDirectChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directTargetId || !troop || !profile) return;
    const target = leaders.find((l) => l.id === directTargetId);
    const convId = newDocId();
    try {
      await setDoc(doc(db, 'troops', troop.id, 'conversations', convId), {
        id: convId,
        troop_id: troop.id,
        type: 'direct',
        title: `${profile.first_name} ↔ ${target?.first_name ?? target?.username ?? 'قائد'}`,
        participant_ids: [profile.id, directTargetId],
        created_by: profile.id,
        created_at: serverTimestamp(),
      });
      setShowNewDirect(false);
      setActiveConvId(convId);
      await loadStaticLeadersAndConversations();
    } catch (err) {
      showError(formatErrorForUser(err, 'تعذر فتح المحادثة'));
    }
  };

  const leaderName = (id: string) => {
    const l = leaders.find((x) => x.id === id);
    return l ? `${l.first_name} ${l.last_name}`.trim() || l.username : 'قائد';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 dark:text-zinc-100">
            المقترحات والتواصل الداخلي
          </h1>
          <p className="text-xs text-stone-500">تصويت فوري مباشر ومراسلة معزولة داخل الفوج</p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-zinc-800">
          <button
            type="button"
            onClick={() => setTab('proposals')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              tab === 'proposals' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600'
            }`}
          >
            المقترحات والتصويت
          </button>
          {can('chat', 'view') && (
            <button
              type="button"
              onClick={() => setTab('chat')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                tab === 'chat' ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-xs' : 'text-stone-600'
              }`}
            >
              المحادثات الداخلية
            </button>
          )}
        </div>
      </div>

      {tab === 'proposals' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {can('proposals', 'create') && (
              <button
                type="button"
                onClick={() => setShowNewProp(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>تقديم مقترح جديد</span>
              </button>
            )}
          </div>

          <div className="space-y-4">
            {proposals.map((prop) => {
              const pVotes = votes.filter((v) => v.proposal_id === prop.id);
              const myVote = pVotes.find((v) => v.user_id === profile?.id);
              const pComments = comments.filter((c) => c.proposal_id === prop.id);

              return (
                <div key={prop.id} className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs text-stone-500">
                        مقدم من: {leaderName(prop.created_by)} · {prop.created_at ? new Date(prop.created_at).toLocaleDateString('ar-TN') : ''}
                      </div>
                      <h3 className="text-base font-bold mt-1 flex items-center gap-2">
                        <Vote className="w-4 h-4 text-emerald-700" />
                        {prop.title}
                      </h3>
                    </div>
                    <span className={`text-xs font-bold ${
                      prop.status === 'approved' ? 'text-emerald-700' : prop.status === 'rejected' ? 'text-red-600' : 'text-amber-600'
                    }`}>
                      {prop.status === 'approved'
                        ? 'مفتوح للتصويت'
                        : prop.status === 'pending_approval'
                          ? 'بانتظار موافقة القيادة'
                          : prop.status === 'rejected'
                            ? 'مرفوض'
                            : 'مغلق'}
                    </span>
                  </div>

                  {prop.description && <p className="text-sm text-stone-600 dark:text-zinc-300">{prop.description}</p>}

                  {isCommander && prop.status === 'pending_approval' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => reviewProposal(prop.id, 'approved')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>موافقة وبدء التصويت</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewProposal(prop.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-xl bg-red-600 text-white px-3.5 py-2 text-xs font-bold"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>رفض</span>
                      </button>
                    </div>
                  )}

                  {prop.status === 'approved' || prop.status === 'closed' ? (
                    <div className="space-y-2">
                      {prop.options.map((opt) => {
                        const optVotes = pVotes.filter((v) => v.option_id === opt.id);
                        const pct = pVotes.length > 0 ? Math.round((optVotes.length / pVotes.length) * 100) : 0;
                        const votedThis = myVote?.option_id === opt.id;
                        return (
                          <div key={opt.id} className="rounded-xl border border-stone-200 dark:border-zinc-800 p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold">{opt.label}</span>
                              <div className="flex items-center gap-3">
                                <span className="text-xs tabular-nums font-mono">
                                  {optVotes.length} صوت ({pct}%)
                                </span>
                                {prop.status === 'approved' && !myVote && (
                                  <button
                                    type="button"
                                    onClick={() => castVote(prop.id, opt.id)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 text-white px-3 py-1 text-xs font-bold"
                                  >
                                    <ThumbsUp className="w-3 h-3" />
                                    <span>تصويت</span>
                                  </button>
                                )}
                                {votedThis && (
                                  <span className="text-xs font-bold text-emerald-700">اختيارك</span>
                                )}
                              </div>
                            </div>
                            <div className="h-2 rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                              <div className="h-full bg-emerald-700 transition-all" style={{ width: `${pct}%` }} />
                            </div>
                            {optVotes.length > 0 && (
                              <div className="text-[11px] text-stone-500">
                                المصوّتون: {optVotes.map((v) => leaderName(v.user_id)).join('، ')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  <div className="pt-3 border-t border-stone-100 dark:border-zinc-800 space-y-2">
                    <div className="text-xs font-bold text-stone-500">النقاش والتعليقات ({pComments.length})</div>
                    {pComments.map((c) => (
                      <div key={c.id} className="text-xs bg-stone-50 dark:bg-zinc-950 rounded-lg px-3 py-2">
                        <span className="font-bold">{leaderName(c.user_id)}: </span>
                        <span>{c.body}</span>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={commentInputs[prop.id] ?? ''}
                        onChange={(e) => setCommentInputs((prev) => ({ ...prev, [prop.id]: e.target.value }))}
                        placeholder="أضف تعليقاً للنقاش..."
                        className="flex-1 rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-xs bg-white dark:bg-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={() => postComment(prop.id)}
                        className="rounded-xl bg-stone-800 text-white px-4 py-2 text-xs font-semibold"
                      >
                        تعليق
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'chat' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 min-h-[520px]">
          <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 space-y-3">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-stone-500">المحادثات</span>
              <button
                type="button"
                onClick={() => setShowNewDirect(true)}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                + محادثة فردية
              </button>
            </div>
            <div className="space-y-1">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveConvId(c.id)}
                  className={`w-full text-right rounded-xl px-3 py-2.5 text-xs font-semibold flex items-center gap-2 transition-colors ${
                    c.id === activeConvId
                      ? 'bg-emerald-700 text-white'
                      : 'hover:bg-stone-100 dark:hover:bg-zinc-800 text-stone-800 dark:text-zinc-200'
                  }`}
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span className="truncate">{c.title || (c.type === 'group' ? 'محادثة الفوج' : 'محادثة فردية')}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-2 rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col overflow-hidden">
            <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[430px]">
              {messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-stone-400">
                  لا توجد رسائل بعد. ابدأ المحادثة الآن.
                </div>
              ) : (
                messages.map((m) => {
                  const mine = m.sender_id === profile?.id;
                  return (
                    <div key={m.id} className={`flex flex-col ${mine ? 'items-start' : 'items-end'}`}>
                      <div
                        className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1 ${
                          mine
                            ? 'bg-emerald-700 text-white'
                            : 'bg-stone-100 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100'
                        }`}
                      >
                        <div className="font-bold opacity-85 text-[11px]">{leaderName(m.sender_id)}</div>
                        <p className="leading-relaxed">{m.body}</p>
                        <div className="text-[10px] opacity-70 tabular-nums">
                          {m.created_at ? new Date(m.created_at).toLocaleTimeString('ar-TN', { hour: '2-digit', minute: '2-digit' }) : ''}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={sendMessage} className="p-3 border-t border-stone-200 dark:border-zinc-800 flex gap-2">
              <input
                type="text"
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder="اكتب رسالتك للقادة..."
                className="flex-1 rounded-xl border border-stone-300 dark:border-zinc-700 px-3.5 py-2.5 text-sm bg-white dark:bg-zinc-950"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-sm font-bold min-h-[44px]"
              >
                <Send className="w-4 h-4" />
                <span>إرسال</span>
              </button>
            </form>
          </div>
        </div>
      )}

      <Modal open={showNewProp} onClose={() => setShowNewProp(false)} title="تقديم مقترح جديد">
        <form onSubmit={createProposal} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">عنوان المقترح *</label>
            <input type="text" required value={pTitle} onChange={(e) => setPTitle(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">التفاصيل</label>
            <textarea rows={2} value={pDesc} onChange={(e) => setPDesc(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">خيارات التصويت (كل خيار في سطر)</label>
            <textarea rows={3} value={pOptionsText} onChange={(e) => setPOptionsText(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950" />
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white py-2.5 text-sm font-bold min-h-[44px]">
            إرسال للمراجعة
          </button>
        </form>
      </Modal>

      <Modal open={showNewDirect} onClose={() => setShowNewDirect(false)} title="بدء محادثة فردية">
        <form onSubmit={startDirectChat} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">اختر القائد</label>
            <select required value={directTargetId} onChange={(e) => setDirectTargetId(e.target.value)} className="w-full rounded-xl border border-stone-300 dark:border-zinc-700 px-3 py-2 text-sm bg-white dark:bg-zinc-950">
              <option value="">-- اختر --</option>
              {leaders.filter((l) => l.id !== profile?.id && l.is_active).map((l) => (
                <option key={l.id} value={l.id}>{`${l.first_name} ${l.last_name}`.trim() || l.username}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="w-full rounded-xl bg-emerald-700 text-white py-2.5 text-sm font-bold">
            بدء المحادثة
          </button>
        </form>
      </Modal>
    </div>
  );
};
