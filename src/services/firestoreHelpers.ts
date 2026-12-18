import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      displayName?: string | null;
      email?: string | null;
      photoUrl?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatErrorForUser(error: unknown, fallback = 'حدث خطأ غير متوقع'): string {
  if (!(error instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(error.message) as Partial<FirestoreErrorInfo>;
    if (parsed && parsed.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'تم بلوغ الحد اليومي المجاني لقاعدة البيانات. يرجى المحاولة لاحقاً.';
      }
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return 'ليست لديك الصلاحية الكافية لتنفيذ هذه العملية.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  return error.message || fallback;
}

export function toIsoString(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function newDocId(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function writeAuditLog(params: {
  troopId: string;
  actorId: string;
  actorName: string;
  action: string;
  section: string;
  recordId?: string;
  details?: string;
}): Promise<void> {
  const logId = newDocId();
  const path = `troops/${params.troopId}/audit_logs/${logId}`;
  try {
    await setDoc(doc(db, 'troops', params.troopId, 'audit_logs', logId), {
      id: logId,
      troop_id: params.troopId,
      actor_id: params.actorId,
      actor_name: params.actorName.slice(0, 120) || 'قائد',
      action: params.action.slice(0, 60),
      section: params.section.slice(0, 60),
      record_id: params.recordId ? params.recordId.slice(0, 128) : '',
      details: params.details ? params.details.slice(0, 500) : '',
      created_at: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write warning:', err);
  }
}

export async function ensureTroopDefaults(troopId: string, uid: string): Promise<void> {
  const convRef = collection(db, 'troops', troopId, 'conversations');
  const convSnap = await getDocs(
    query(convRef, where('troop_id', '==', troopId), where('type', '==', 'group'), limit(1))
  );
  if (convSnap.empty) {
    const batch = writeBatch(db);
    const convId = newDocId();
    batch.set(doc(db, 'troops', troopId, 'conversations', convId), {
      id: convId,
      troop_id: troopId,
      type: 'group',
      title: 'غرفة قيادة الفوج العامة',
      participant_ids: [],
      created_by: uid,
      created_at: serverTimestamp(),
    });

    const defaults = [
      { name: 'اجتماع أسبوعي', description: 'النشاط الكشفي الأسبوعي للفرق' },
      { name: 'خرجة استكشافية', description: 'خرجة ميدانية وتربوية' },
      { name: 'نشاط تطوعي', description: 'خدمة عامة ومبادرة مجتمعية' },
    ];
    for (const item of defaults) {
      const tid = newDocId();
      batch.set(doc(db, 'troops', troopId, 'activity_types', tid), {
        id: tid,
        troop_id: troopId,
        name: item.name,
        description: item.description,
        is_active: true,
        created_by: uid,
        created_at: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}
