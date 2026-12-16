import type { CourseBase, Lesson, Material } from "./courses";

/** One of the student's courses (a teacher enrolled them), with progress. */
export interface MyCourse extends CourseBase {
  teacher: string;
  lessons: number;
  hours: number;
  enrolledAt: string | null;
  lessonsDone: number;
  lastActiveAt: string | null;
  resumeLessonId: string | null;
}

export interface StudentCourse extends CourseBase {
  teacher: string;
  enrolledAt: string | null;
  lessons: (Lesson & { completed: boolean; materials: number })[];
  materials: Material[];
}

/** One lesson to watch (`/api/lessons/student/lessons/:id`). */
export interface StudentLesson {
  id: string;
  courseId: string;
  title: string;
  description: string;
  durationSec: number | null;
  playable: boolean;
  hasCaptions?: boolean;
  hasSigns?: boolean;
  positionSec: number;
  completed: boolean;
  previousId: string | null;
  nextId: string | null;
}

export interface CaptionCue {
  start: number;
  end: number;
  text: string;
}

export interface LessonCaptions {
  cues: CaptionCue[];
  vtt: string;
  language: string;
}

export interface LessonSignItem {
  word: string;
  start: number;
  end: number;
  signId: string | null;
  provider: string | null;
  kind: "sign" | "spelled" | "text";
}

export interface LessonSigns {
  scale: number;
  featureLayout: string;
  items: LessonSignItem[];
  tracks: Record<string, { word: string; frames: number; fps: number; aspect: number; source: string; data: string }>;
  library: string;
}

export interface ReadableDocument {
  id: string;
  title: string;
  courseTitle: string;
  status: string;
  pageCount: number | null;
  sentences: string[];
}

export interface NoticeItem {
  id: string;
  kind: "warning" | "suspended" | "restored" | "info";
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export type CalendarEventType = "exam" | "quiz" | "assignment" | "class" | "holiday" | "reminder" | "announcement" | "other";

export interface CalendarEventItem {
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

export interface StudentReportData {
  days: string[];
  minutesPerDay: number[];
  lessonsPerWeek: number[];
  totalMinutes7d: number;
  totalLessonsDone: number;
  totalLessons: number;
  courses: { id: string; title: string; lessonsDone: number; lessons: number; percent: number; minutes7d: number }[];
}

export interface CertificateItem {
  code: string;
  courseId: string;
  learner: string;
  course: string;
  teacher: string;
  lessons: number;
  completedAt: string;
  verifyUrl: string;
}

export interface CertificatesData {
  earned: CertificateItem[];
  inProgress: { courseId: string; courseTitle: string; lessonsDone: number; lessons: number }[];
}

export type SupportTopic =
  | "getting_started"
  | "account"
  | "courses"
  | "captions_signs"
  | "voice_assistant"
  | "certificates"
  | "teaching"
  | "technical"
  | "other";

export interface SupportMessageItem {
  id: string;
  reference: string;
  topic: SupportTopic;
  topicLabel: string;
  subject: string;
  message: string;
  status: "open" | "closed";
  replies: { adminName: string; message: string; sentAt: string }[];
  createdAt: string;
}

export type AssistantPage =
  | "dashboard"
  | "my-courses"
  | "report"
  | "certificates"
  | "manage-courses"
  | "students"
  | "calendar"
  | "help"
  | "settings";

export type MediaCommand = "play" | "pause" | "rewind" | "forward" | "faster" | "slower" | "captions_on" | "captions_off" | "restart" | "fullscreen";

export type AssistantAction =
  | { type: "go"; page: AssistantPage }
  | { type: "open_course"; courseId: string }
  | { type: "play_lecture"; courseId: string; lectureId: string }
  | { type: "open_document"; documentId: string }
  | { type: "media"; command: MediaCommand }
  | { type: "sign_out" };

export interface AssistantPlace {
  page: AssistantPage;
  courseId?: string;
  lectureId?: string;
}

export interface AssistantContext {
  courses: {
    id: string;
    title: string;
    lectures: {
      id: string;
      title: string;
      completed: boolean;
      positionSec: number;
      durationSec?: number;
      lastSeen: number;
      available?: boolean;
    }[];
  }[];
  documents?: { id: string; title: string; courseTitle: string }[];
}

export interface AssistantAskRequest {
  text: string;
  place: AssistantPlace;
  context: AssistantContext;
  history: { from: "you" | "assistant"; text: string }[];
  mode: "voice" | "chat";
}

export interface AssistantAskResponse {
  say: string;
  action: AssistantAction | null;
}
