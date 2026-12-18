export type UserRole =
  | 'troop_leader'
  | 'deputy_leader'
  | 'general_secretary'
  | 'treasurer'
  | 'assistant_treasurer'
  | 'team_leader'
  | 'assistant_team_leader'
  | 'quartermaster';

export type AppSection =
  | 'members'
  | 'teams'
  | 'seasons'
  | 'subscriptions'
  | 'finance'
  | 'activities'
  | 'attendance'
  | 'meetings'
  | 'proposals'
  | 'chat'
  | 'tasks'
  | 'inventory'
  | 'trips'
  | 'documents'
  | 'archive'
  | 'reports'
  | 'audit_logs'
  | 'accounts';

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'approve';

export const ROLE_LABELS: Record<UserRole, string> = {
  troop_leader: 'قائد الفوج',
  deputy_leader: 'وكيل قائد الفوج',
  general_secretary: 'الكاتب العام',
  treasurer: 'أمين المال',
  assistant_treasurer: 'مساعد أمين المال',
  team_leader: 'قائد الفرقة',
  assistant_team_leader: 'مساعد قائد الفرقة',
  quartermaster: 'حافظ أثاث',
};

export const SECTION_LABELS: Record<AppSection, string> = {
  members: 'الكشافون والأعضاء',
  teams: 'الفرق الكشفية',
  seasons: 'المواسم الكشفية',
  subscriptions: 'الاشتراكات',
  finance: 'الإدارة المالية',
  activities: 'الأنشطة الكشفية',
  attendance: 'الحضور والغياب',
  meetings: 'اجتماعات القادة',
  proposals: 'المقترحات والتصويت',
  chat: 'التواصل الداخلي',
  tasks: 'التكليفات الرسمية',
  inventory: 'إدارة المخزون',
  trips: 'الرحلات والمخيمات',
  documents: 'الوثائق والمراسلات',
  archive: 'الأرشيف السحابي',
  reports: 'مركز التقارير',
  audit_logs: 'سجل التدقيق',
  accounts: 'القادة والصلاحيات',
};

export interface Troop {
  id: string;
  name: string;
  code: string;
  region: string;
  city: string;
  status: 'active' | 'suspended';
  storage_quota_bytes: number;
  used_bytes: number;
  file_count: number;
  subscription_plan: string;
  leaders_count: number;
  members_count: number;
  logo_url?: string | null;
  created_by: string;
  created_at: string;
  updated_at?: string;
}

export interface Profile {
  id: string;
  troop_id: string;
  username: string;
  first_name: string;
  last_name: string;
  email?: string;
  phone: string;
  national_id?: string | null;
  birth_date?: string | null;
  address?: string | null;
  role: UserRole;
  is_active: boolean;
  profile_completed: boolean;
  created_at: string;
}

export interface SectionPermFlags {
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_approve: boolean;
}

export type PermissionMatrixMap = Partial<Record<AppSection, SectionPermFlags>>;

export interface UserPermission {
  id: string;
  troop_id: string;
  user_id: string;
  section: AppSection;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_approve: boolean;
}

export interface InviteRecord {
  id: string;
  troop_id: string;
  troop_name: string;
  email?: string;
  username: string;
  first_name?: string;
  last_name?: string;
  role: UserRole;
  pin_hash?: string;
  claimed: boolean;
  claimed_by?: string;
  created_by: string;
  created_at: string;
}

export interface Team {
  id: string;
  troop_id: string;
  name: string;
  age_group: string;
  leader_id: string | null;
  assistant_leader_id: string | null;
  is_archived: boolean;
  archived_at: string | null;
  created_at: string;
}

export interface Member {
  id: string;
  troop_id: string;
  team_id: string | null;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  phone: string;
  guardian_name: string;
  guardian_phone: string;
  joined_scouts_at: string;
  private_notes: string;
  status: 'active' | 'inactive' | 'archived';
  created_at: string;
}

export interface Season {
  id: string;
  troop_id: string;
  name: string;
  start_date: string;
  end_date: string;
  subscription_fee: number;
  status: 'upcoming' | 'active' | 'archived';
  auto_created: boolean;
  created_at: string;
}

export interface Subscription {
  id: string;
  troop_id: string;
  season_id: string;
  member_id: string;
  amount_due: number;
  amount_paid: number;
  status: 'paid' | 'unpaid';
  paid_at: string | null;
}

export interface Transaction {
  id: string;
  troop_id: string;
  season_id: string | null;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  transaction_date: string;
  description: string;
  recorded_by: string;
  is_deleted?: boolean;
  created_at: string;
}

export interface Activity {
  id: string;
  troop_id: string;
  season_id: string | null;
  team_id: string | null;
  activity_type_id: string | null;
  title: string;
  activity_date: string;
  location: string;
  description: string;
  program: string;
  expenses_amount: number;
  evaluation_summary: string;
  final_report: string;
  is_archived: boolean;
  created_by?: string;
  created_at: string;
}

export interface Meeting {
  id: string;
  troop_id: string;
  season_id: string | null;
  title: string;
  meeting_date: string;
  meeting_time: string;
  location: string;
  agenda: string;
  present_leader_ids: string[];
  absent_leader_ids: string[];
  decisions: string;
  notes: string;
  is_archived: boolean;
  created_at: string;
}

export interface ProposalOption {
  id: string;
  label: string;
}

export interface Proposal {
  id: string;
  troop_id: string;
  season_id: string | null;
  title: string;
  description: string;
  options: ProposalOption[];
  status: 'pending_approval' | 'approved' | 'rejected' | 'closed';
  created_by: string;
  reviewed_by: string | null;
  decision_note: string | null;
  created_at: string;
}

export interface TaskItem {
  id: string;
  troop_id: string;
  season_id: string | null;
  task_number: string;
  title: string;
  description: string;
  ordered_by: string;
  drafted_by: string | null;
  approved_by: string | null;
  assigned_to: string;
  issued_date: string;
  due_date: string | null;
  status: 'requested' | 'pending_approval' | 'published' | 'in_progress' | 'completed' | 'cancelled';
  completion_report: string;
  created_at: string;
}

export interface InventoryItem {
  id: string;
  troop_id: string;
  name: string;
  category: 'tents' | 'scout_gear' | 'uniforms' | 'badges' | 'tools_supplies' | 'other';
  quantity: number;
  available_quantity: number;
  condition: 'excellent' | 'good' | 'fair' | 'damaged' | 'lost';
  storage_location: string;
  notes: string;
  is_archived: boolean;
  created_at: string;
}

export interface Trip {
  id: string;
  troop_id: string;
  season_id: string | null;
  title: string;
  start_date: string;
  end_date: string;
  location: string;
  program: string;
  budget: number;
  expenses: number;
  final_report: string;
  is_archived: boolean;
  created_at: string;
}

export interface DocumentRecord {
  id: string;
  troop_id: string;
  season_id: string | null;
  serial_number: string;
  title: string;
  doc_type: 'summons' | 'minutes' | 'authorization' | 'circular' | 'correspondence' | 'other';
  document_date: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'archived';
  storage_path: string;
  download_url?: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  notes: string;
  created_by: string;
  approved_by: string | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  troop_id: string;
  user_id: string;
  category: string;
  title: string;
  body: string;
  link_section: string | null;
  is_read: boolean;
  created_at: string;
}

export function formatTND(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  return `${num.toLocaleString('ar-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} د.ت`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ج.ب`;
}
