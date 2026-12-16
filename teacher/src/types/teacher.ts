import type { CourseBase, Lesson, Material } from "./courses";

export interface TeacherCourseCard extends CourseBase {
  lessonCount: number;
  materialCount: number;
  studentCount: number;
}

export interface TeacherCourse extends CourseBase {
  studentCount: number;
  lessons: Lesson[];
  materials: Material[];
}

export interface CourseStudent {
  id: string;
  name: string;
  email: string;
  courseId: string;
  courseTitle: string;
  enrolledAt: string | null;
  completed: number;
  lastActive: string | null;
}

export interface TeacherDashboard {
  courses: number;
  students: number;
  newThisWeek: number;
  publishedLessons: number;
  unpublishedLessons: number;
  studentsPerCourse: { id: string; title: string; students: number }[];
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

export interface PendingSurvey {
  id: string;
  title: string;
  description: string;
  required: boolean;
  questions: SurveyQuestion[];
  publishedAt: string | null;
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
