/** Shapes the API sends (backend identity / activity / reports / email modules). */
export interface ApiResponse<T> {
  status: "success" | "fail" | "error";
  message: string;
  data?: T;
  details?: unknown;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: "admin";
  status: string;
  adminRole: "super" | "admin" | null;
  /** "*" = every section. */
  permissions: string[];
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  q?: string;
}

export type ManagedRole = "student" | "teacher";
export type Disability = "blind" | "deaf" | "hard_of_hearing" | "speech_impaired" | "none";

export interface UserRow {
  id: string;
  name: string;
  email: string;
  status: "onboarding" | "active" | "suspended";
  disability: Disability[];
  createdAt: string;
  lastLoginAt: string | null;
  warnings?: { reason: string; at: string }[];
  firstSignInPending: boolean;
}

export interface UserDetail extends Omit<UserRow, "warnings"> {
  role: ManagedRole;
  institution: string | null;
  emailVerified: boolean;
  suspensionReason: string | null;
  suspendedAt: string | null;
  warnings: { reason: string; at: string }[];
  device: { label: string; registeredAt: string | null; lastUsedAt: string | null } | null;
  /** What deleting the account would remove. */
  owns: { courses: number; enrolments: number };
}

export interface AdminRow {
  id: string;
  name: string;
  email: string;
  adminRole: "super" | "admin";
  permissions: string[];
  status: string;
  lastLoginAt: string | null;
  suspensionReason: string | null;
}

export interface ActivityRow {
  id: string;
  createdAt: string;
  action: string;
  text: string;
  target: string | null;
  actor: { id: string; name: string; email: string; role: string; initials: string } | null;
  ip: string | null;
  device: string | null;
}

export interface Overview {
  accounts: { students: number; teachers: number; admins: number; suspended: number; waitingTeachers: number; newThisWeek: number; notSignedInYet: number };
  learningNeeds: { need: string; students: number }[];
  signIns: { day: string; signIns: number; people: number }[];
  recent: ActivityRow[];
}

export interface EmailAccount {
  id: string;
  provider: string;
  providerLabel: string;
  host: string;
  port: number;
  security: "TLS" | "SSL" | "STARTTLS";
  username: string;
  fromEmail: string;
  fromName: string;
  isDefault: boolean;
  isActive: boolean;
  sentCount: number;
  lastSentAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  createdAt: string | null;
  templates: { id: string; name: string; type: string }[];
}

export interface ProviderPreset {
  label: string;
  host: string;
  port: number;
  security: "TLS" | "SSL" | "STARTTLS";
  fixedHost: boolean;
  username?: string;
}

export interface EmailAccountList extends Omit<Paged<EmailAccount>, "items"> {
  accounts: EmailAccount[];
  matching: number;
  envFallback: { fromEmail: string } | null;
  presets: Record<string, ProviderPreset>;
}

export interface TemplateSummary {
  id: string;
  type: string;
  typeName: string;
  group: string;
  name: string;
  builtIn: boolean;
  inUse: boolean;
  subject: string;
  changed: boolean;
  senders: { id: string; fromEmail: string; fromName: string; isActive: boolean }[];
  updatedAt: string | null;
}

export interface TemplateDetail extends TemplateSummary {
  bodyHtml: string;
  variables: Record<string, string>;
}

export interface EmailType {
  key: string;
  name: string;
  group: string;
  description: string;
  variables: Record<string, string>;
  templates: TemplateSummary[];
}

export interface TemplateList {
  types: EmailType[];
  accounts: { id: string; fromEmail: string; fromName: string; isActive: boolean; isDefault: boolean }[];
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

// ---- courses (read only for admins) ----
export interface AdminCourseRow {
  id: string;
  title: string;
  category: string;
  level: string;
  createdAt: string | null;
  teacher: { name: string; email: string } | null;
  lessonCount: number;
  materialCount: number;
  studentCount: number;
}

export interface AdminCourseDetail {
  id: string;
  title: string;
  description: string;
  category: string;
  level: string;
  suitableFor: string[];
  createdAt: string;
  teacher: { id: string; name: string; email: string } | null;
  lessons: { id: string; title: string; order: number; published: boolean; status: string; durationSec: number | null }[];
  materials: { id: string; source: "file" | "link" | "note"; kind: string; title: string; filename: string | null; sizeBytes: number | null; url: string | null; body: string | null; lectureId: string | null; createdAt: string | null }[];
  students: { id: string; name: string; email: string; enrolledAt: string | null; completed: number; lastActive: string | null }[];
}

// ---- platform settings (/api/platform/admin) ----
export interface PlatformSettings {
  maxUploadMB: number;
  maxMaterialMB: number;
}
export interface PlatformView {
  settings: PlatformSettings;
  system: { videoKey: boolean; storage: boolean; workerRunning: boolean; purgeAfterDays: number; groqStt: boolean; geminiOcr: boolean };
  jobs: { waiting: number; running: number; failed: number };
}

export interface SignPack {
  id: string;
  name: string;
  version: string;
  language: string | null;
  status: "checking" | "ready" | "failed";
  error: string | null;
  active: boolean;
  sizeBytes: number | null;
  stats: { signs: number; letters: number; refused: number; examples: string[] } | null;
  sourceModel: { name: string; version: number } | null;
  recogniserTop1: number | null;
  createdAt: string;
}

export interface SignPacksView {
  packs: SignPack[];
  activePackId: string | null;
}

export type CalendarEventType = "exam" | "quiz" | "assignment" | "class" | "holiday" | "reminder" | "announcement" | "other";

export interface AdminCalendarEvent {
  id: string;
  title: string;
  description: string;
  type: CalendarEventType;
  allDay: boolean;
  startsAt: string;
  endsAt: string | null;
  audience: "self" | "course" | "everyone" | "students" | "teachers";
  courseId: string | null;
  courseTitle: string | null;
  source: "mine" | "teacher" | "admin";
  createdByName: string;
  canEdit: boolean;
}

export interface AdminCalendarView {
  from: string;
  to: string;
  scope: "announcements" | "all";
  events: AdminCalendarEvent[];
  upcoming: AdminCalendarEvent[];
  counts: { upcomingAnnouncements: number; upcomingCourseEvents: number };
}

export type SurveyQuestionType = "short_text" | "long_text" | "number" | "single_choice" | "multiple_choice";

export interface SurveyQuestion {
  id: string;
  type: SurveyQuestionType;
  label: string;
  help: string;
  required: boolean;
  options: string[];
  min: number | null;
  max: number | null;
}

export interface SurveyItem {
  id: string;
  title: string;
  description: string;
  audience: "teacher";
  required: boolean;
  status: "draft" | "published" | "closed";
  questions: SurveyQuestion[];
  questionCount: number;
  responses: number;
  publishedAt: string | null;
  closedAt: string | null;
  createdAt: string;
}

export interface SurveyResults {
  survey: SurveyItem;
  questions: (SurveyQuestion & {
    typeLabel: string;
    answers: number;
    counts?: { option: string; count: number }[];
    stats?: { average: number; min: number; max: number } | null;
    latest?: { value: string; at: string }[];
  })[];
}

export interface SurveyResponseItem {
  id: string;
  submittedAt: string;
  person: { id: string; name: string; email: string; role: string } | null;
  answers: { questionId: string; value: string | number | string[] }[];
}

export interface SupportRequestItem {
  id: string;
  reference: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  topic: string;
  topicLabel: string;
  subject: string;
  message: string;
  status: "open" | "closed";
  teamNotified: boolean;
  replies: { adminName: string; message: string; emailed: boolean; sentAt: string }[];
  closedAt: string | null;
  createdAt: string;
}
export interface PlatformJob {
  id: string;
  type: string;
  status: "pending" | "processing" | "done" | "failed";
  attempts: number;
  maxAttempts: number;
  percent: number | null;
  error: string | null;
  lessonId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSignRecording {
  id: string;
  word: string;
  approvedWord: string | null;
  status: "pending" | "approved" | "rejected";
  reviewNote: string | null;
  teacherId: string;
  teacherName: string;
  teacherEmail: string | null;
  lectureId: string | null;
  lectureTitle: string | null;
  frames: number;
  fps: number;
  aspect: number;
  createdAt: string;
  reviewedAt: string | null;
}

export interface SignTrackView {
  word: string;
  frames: number;
  fps: number;
  aspect: number;
  scale: number;
  source?: string;
  data: string;
}

export interface AdminSignRecordingDetail {
  item: AdminSignRecording;
  recording: SignTrackView;
  existing: SignTrackView | null;
}

export interface AdminSignRecordingsView {
  counts: { pending: number; approved: number; rejected: number };
  items: AdminSignRecording[];
}
