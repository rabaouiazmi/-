import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, googleProvider, isFirebaseConfigured } from '../firebase';
import {
  ensureTroopDefaults,
  handleFirestoreError,
  OperationType,
  sha256Hex,
  toIsoString,
} from '../services/firestoreHelpers';
import type {
  AppNotification,
  AppSection,
  PermissionAction,
  PermissionMatrixMap,
  Profile,
  Troop,
  UserRole,
} from '../types/domain';

interface AuthState {
  loading: boolean;
  authReady: boolean;
  user: User | null;
  profile: Profile | null;
  troop: Troop | null;
  isSuperAdmin: boolean;
  superAdminName: string | null;
  needsOnboarding: boolean;
  accountInactiveReason: string | null;
  permissionMatrix: PermissionMatrixMap;
  notifications: AppNotification[];
  unreadCount: number;
  signInWithGoogle: () => Promise<void>;
  claimPinInvite: (username: string, pin: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  can: (section: AppSection, action?: PermissionAction) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [troop, setTroop] = useState<Troop | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [superAdminName, setSuperAdminName] = useState<string | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [accountInactiveReason, setAccountInactiveReason] = useState<string | null>(null);
  const [permissionMatrix, setPermissionMatrix] = useState<PermissionMatrixMap>({});
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const claimInviteAtomic = useCallback(
    async (
      currentUser: User,
      params: {
        inviteId: string;
        troopId: string;
        role: UserRole;
        username: string;
        firstName: string;
        lastName: string;
        pinHash?: string;
      }
    ) => {
      const batch = writeBatch(db);
      const uid = currentUser.uid;
      const now = serverTimestamp();

      batch.update(doc(db, 'invites', params.inviteId), {
        claimed: true,
        claimed_by: uid,
        updated_at: now,
      });

      if (params.pinHash) {
        batch.update(doc(db, 'pin_invites', params.pinHash), {
          claimed: true,
          updated_at: now,
        });
      }

      batch.set(doc(db, 'user_links', uid), {
        uid,
        troop_id: params.troopId,
        role: params.role,
        is_active: true,
        invite_id: params.inviteId,
        created_at: now,
        updated_at: now,
      });

      const hasNames = Boolean(params.firstName.trim() && params.lastName.trim());
      batch.set(doc(db, 'troops', params.troopId, 'leaders', uid), {
        id: uid,
        troop_id: params.troopId,
        username: params.username,
        first_name: params.firstName.trim(),
        last_name: params.lastName.trim(),
        role: params.role,
        is_active: true,
        profile_completed: false,
        invite_id: params.inviteId,
        created_at: now,
        updated_at: now,
      });

      batch.set(doc(db, 'troops', params.troopId, 'leader_private', uid), {
        id: uid,
        troop_id: params.troopId,
        email: (currentUser.email ?? '').toLowerCase(),
        phone: '',
        updated_at: now,
      });

      await batch.commit();

      if (hasNames || params.role === 'troop_leader') {
        try {
          await updateDoc(doc(db, 'troops', params.troopId), {
            leaders_count: increment(1),
            updated_at: serverTimestamp(),
          });
        } catch {
          // Non-critical counter update
        }
      }
    },
    []
  );

  const loadUserContext = useCallback(
    async (activeUser: User | null) => {
      if (!activeUser || !isFirebaseConfigured) {
        setProfile(null);
        setTroop(null);
        setIsSuperAdmin(false);
        setSuperAdminName(null);
        setNeedsOnboarding(false);
        setAccountInactiveReason(null);
        setPermissionMatrix({});
        setNotifications([]);
        setLoading(false);
        return;
      }

      setAccountInactiveReason(null);
      setNeedsOnboarding(false);

      const uid = activeUser.uid;
      const emailLower = (activeUser.email ?? '').toLowerCase();

      // 1. Check Bootstrapped / Registered Super Admin
      if (emailLower === BOOTSTRAPPED_ADMIN_EMAIL && activeUser.emailVerified) {
        setIsSuperAdmin(true);
        setSuperAdminName(activeUser.displayName || 'المدير العام للمنصة');
        setProfile(null);
        setTroop(null);
        setPermissionMatrix({});
        setNotifications([]);
        setLoading(false);
        return;
      }

      try {
        const adminSnap = await getDoc(doc(db, 'platform_admins', uid));
        if (adminSnap.exists() && adminSnap.data().is_active === true) {
          setIsSuperAdmin(true);
          setSuperAdminName(String(adminSnap.data().full_name || activeUser.displayName || 'المدير العام'));
          setProfile(null);
          setTroop(null);
          setPermissionMatrix({});
          setNotifications([]);
          setLoading(false);
          return;
        }
      } catch {
        // Not a platform admin; continue leader resolution
      }

      // 2. Look up user link to troop
      let linkSnap;
      try {
        linkSnap = await getDoc(doc(db, 'user_links', uid));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `user_links/${uid}`);
      }

      // 3. Auto-claim matching verified email invite if user has no link yet
      if (!linkSnap.exists() && emailLower && activeUser.emailVerified) {
        try {
          const inviteQ = query(
            collection(db, 'invites'),
            where('email', '==', emailLower),
            where('claimed', '==', false),
            limit(1)
          );
          const inviteSnaps = await getDocs(inviteQ);
          if (!inviteSnaps.empty) {
            const invDoc = inviteSnaps.docs[0];
            const inv = invDoc.data();
            await claimInviteAtomic(activeUser, {
              inviteId: invDoc.id,
              troopId: String(inv.troop_id),
              role: inv.role as UserRole,
              username: String(inv.username),
              firstName: String(inv.first_name || ''),
              lastName: String(inv.last_name || ''),
              pinHash: inv.pin_hash ? String(inv.pin_hash) : undefined,
            });
            linkSnap = await getDoc(doc(db, 'user_links', uid));
          }
        } catch (err) {
          console.error('Auto-claim email invite error:', err);
        }
      }

      if (!linkSnap.exists()) {
        setIsSuperAdmin(false);
        setProfile(null);
        setTroop(null);
        setNeedsOnboarding(true);
        setLoading(false);
        return;
      }

      const linkData = linkSnap.data();
      const troopId = String(linkData.troop_id);

      // 4. Load Troop, Leader Public, Leader Private, Permissions
      try {
        const [troopSnap, leaderSnap, privateSnap, permSnap] = await Promise.all([
          getDoc(doc(db, 'troops', troopId)),
          getDoc(doc(db, 'troops', troopId, 'leaders', uid)),
          getDoc(doc(db, 'troops', troopId, 'leader_private', uid)).catch(() => null),
          getDoc(doc(db, 'troops', troopId, 'permissions', uid)).catch(() => null),
        ]);

        if (!troopSnap.exists() || !leaderSnap.exists()) {
          setNeedsOnboarding(true);
          setLoading(false);
          return;
        }

        const tRaw = troopSnap.data();
        const troopObj: Troop = {
          id: troopSnap.id,
          name: String(tRaw.name),
          code: String(tRaw.code),
          region: String(tRaw.region ?? ''),
          city: String(tRaw.city ?? ''),
          status: tRaw.status === 'suspended' ? 'suspended' : 'active',
          storage_quota_bytes: Number(tRaw.storage_quota_bytes ?? 0),
          used_bytes: Number(tRaw.used_bytes ?? 0),
          file_count: Number(tRaw.file_count ?? 0),
          subscription_plan: String(tRaw.subscription_plan ?? 'standard'),
          leaders_count: Number(tRaw.leaders_count ?? 0),
          members_count: Number(tRaw.members_count ?? 0),
          logo_url: tRaw.logo_url ? String(tRaw.logo_url) : null,
          created_by: String(tRaw.created_by ?? ''),
          created_at: toIsoString(tRaw.created_at),
        };

        const lRaw = leaderSnap.data();
        const pRaw = privateSnap && privateSnap.exists() ? privateSnap.data() : {};

        if (lRaw.is_active !== true) {
          setAccountInactiveReason('هذا الحساب معطّل حالياً. يرجى التواصل مع قائد الفوج.');
          setProfile(null);
          setTroop(null);
          setLoading(false);
          return;
        }

        if (troopObj.status !== 'active') {
          setAccountInactiveReason('تم إيقاف نشاط هذا الفوج مؤقتاً من إدارة المنصة.');
          setProfile(null);
          setTroop(null);
          setLoading(false);
          return;
        }

        const profObj: Profile = {
          id: leaderSnap.id,
          troop_id: troopId,
          username: String(lRaw.username ?? ''),
          first_name: String(lRaw.first_name ?? ''),
          last_name: String(lRaw.last_name ?? ''),
          email: pRaw.email ? String(pRaw.email) : activeUser.email ?? '',
          phone: pRaw.phone ? String(pRaw.phone) : '',
          national_id: pRaw.national_id ? String(pRaw.national_id) : null,
          birth_date: pRaw.birth_date ? String(pRaw.birth_date) : null,
          address: pRaw.address ? String(pRaw.address) : null,
          role: lRaw.role as UserRole,
          is_active: Boolean(lRaw.is_active),
          profile_completed: Boolean(lRaw.profile_completed),
          created_at: toIsoString(lRaw.created_at),
        };

        setIsSuperAdmin(false);
        setSuperAdminName(null);
        setTroop(troopObj);
        setProfile(profObj);
        setPermissionMatrix(
          permSnap && permSnap.exists() ? ((permSnap.data().matrix as PermissionMatrixMap) ?? {}) : {}
        );

        // Initialize troop defaults once if troop leader enters for first time
        if (profObj.role === 'troop_leader' || profObj.role === 'deputy_leader') {
          ensureTroopDefaults(troopId, uid).catch(() => undefined);
        }

        setLoading(false);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `troops/${troopId}/leaders/${uid}`);
      }
    },
    [claimInviteAtomic]
  );

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthReady(true);
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      void loadUserContext(nextUser);
    });

    return unsubscribe;
  }, [loadUserContext]);

  // Live Firestore Notifications Listener (gated on authReady + active profile)
  useEffect(() => {
    if (!authReady || !user || !profile || !troop) return;
    const path = `troops/${troop.id}/notifications`;
    const q = query(
      collection(db, 'troops', troop.id, 'notifications'),
      where('troop_id', '==', troop.id),
      where('user_id', '==', profile.id),
      limit(40)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: AppNotification[] = snapshot.docs
          .map((d) => {
            const r = d.data();
            return {
              id: d.id,
              troop_id: String(r.troop_id),
              user_id: String(r.user_id),
              category: String(r.category ?? ''),
              title: String(r.title ?? ''),
              body: String(r.body ?? ''),
              link_section: r.link_section ? String(r.link_section) : null,
              is_read: Boolean(r.is_read),
              created_at: toIsoString(r.created_at),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        setNotifications(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, user, profile, troop]);

  const signInWithGoogle = async () => {
    if (!navigator.onLine) {
      throw new Error('التطبيق يعمل بالإنترنت فقط. يرجى التحقق من اتصالك بالشبكة.');
    }
    await signInWithPopup(auth, googleProvider);
  };

  const claimPinInvite = async (usernameInput: string, pinInput: string) => {
    if (!auth.currentUser) {
      throw new Error('يرجى تسجيل الدخول بحساب Google أولاً');
    }
    const username = usernameInput.trim().toLowerCase();
    const pin = pinInput.trim();
    if (!username || !pin) {
      throw new Error('يرجى إدخال اسم المستخدم ورمز PIN');
    }
    const pinHash = await sha256Hex(`${username}:${pin}`);
    let pinSnap;
    try {
      pinSnap = await getDoc(doc(db, 'pin_invites', pinHash));
    } catch {
      throw new Error('اسم المستخدم أو رمز التفعيل غير صحيح أو مستعمل مسبقاً');
    }

    if (!pinSnap.exists() || pinSnap.data().claimed === true) {
      throw new Error('اسم المستخدم أو رمز التفعيل غير صحيح أو مستعمل مسبقاً');
    }

    const pData = pinSnap.data();
    await claimInviteAtomic(auth.currentUser, {
      inviteId: String(pData.invite_id),
      troopId: String(pData.troop_id),
      role: pData.role as UserRole,
      username: String(pData.username),
      firstName: String(pData.first_name || ''),
      lastName: String(pData.last_name || ''),
      pinHash,
    });

    await loadUserContext(auth.currentUser);
  };

  const logout = async () => {
    await signOut(auth);
    setUser(null);
    setProfile(null);
    setTroop(null);
    setIsSuperAdmin(false);
    setSuperAdminName(null);
    setNeedsOnboarding(false);
    setAccountInactiveReason(null);
    setPermissionMatrix({});
    setNotifications([]);
  };

  const refreshAuth = async () => {
    await loadUserContext(auth.currentUser);
  };

  const markNotificationRead = async (id: string) => {
    if (!troop) return;
    const path = `troops/${troop.id}/notifications/${id}`;
    try {
      await updateDoc(doc(db, 'troops', troop.id, 'notifications', id), { is_read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const can = useCallback(
    (section: AppSection, action: PermissionAction = 'view'): boolean => {
      if (!profile || !profile.is_active) return false;
      const role = profile.role;

      // Mandatory security rule: finance mutations strictly restricted to treasurer & assistant_treasurer
      if ((section === 'finance' || section === 'subscriptions') && action !== 'view') {
        return role === 'treasurer' || role === 'assistant_treasurer';
      }

      if (role === 'troop_leader' || role === 'deputy_leader') {
        return true;
      }

      if (section === 'finance' && (role === 'treasurer' || role === 'assistant_treasurer')) {
        return true;
      }

      const explicit = permissionMatrix[section];
      if (explicit) {
        if (action === 'view') return Boolean(explicit.can_view);
        if (action === 'create') return Boolean(explicit.can_create);
        if (action === 'edit') return Boolean(explicit.can_edit);
        if (action === 'delete') return Boolean(explicit.can_delete);
        if (action === 'approve') return Boolean(explicit.can_approve);
      }

      if (action === 'view') {
        if (['proposals', 'chat', 'tasks', 'activities'].includes(section)) return true;
        if (['members', 'teams', 'attendance'].includes(section) && ['team_leader', 'assistant_team_leader', 'general_secretary'].includes(role)) return true;
        if (['documents', 'meetings', 'trips', 'archive'].includes(section) && role === 'general_secretary') return true;
        if (section === 'subscriptions' && ['treasurer', 'assistant_treasurer'].includes(role)) return true;
        if (section === 'inventory' && role === 'quartermaster') return true;
      }
      if (action === 'create' || action === 'edit') {
        if (section === 'inventory' && role === 'quartermaster') return true;
        if (['documents', 'meetings', 'trips'].includes(section) && role === 'general_secretary') return true;
        if (section === 'attendance' && ['team_leader', 'assistant_team_leader', 'general_secretary'].includes(role)) return true;
      }
      return false;
    },
    [profile, permissionMatrix]
  );

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <AuthContext.Provider
      value={{
        loading,
        authReady,
        user,
        profile,
        troop,
        isSuperAdmin,
        superAdminName,
        needsOnboarding,
        accountInactiveReason,
        permissionMatrix,
        notifications,
        unreadCount,
        signInWithGoogle,
        claimPinInvite,
        logout,
        refreshAuth,
        markNotificationRead,
        can,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
