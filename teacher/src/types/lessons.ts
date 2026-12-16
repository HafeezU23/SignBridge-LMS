/** A lesson as the teacher sees it (`/api/lessons/teacher/...`). */
export interface TeacherLesson {
  id: string;
  courseId: string;
  title: string;
  description: string;
  order: number;
  published: boolean;
  /** uploading → uploaded → encoding → ready | failed */
  status: string;
  progress: number;
  error: string | null;
  durationSec: number | null;
  sizeBytes: number | null;
  playable: boolean;
  captionsReviewed?: boolean;
  hasCaptions?: boolean;
  hasSigns?: boolean;
  upload: { status: "uploading" | "uploaded"; filename: string; sizeBytes: number; replacing: boolean } | null;
  createdAt: string | null;
}

export interface CaptionLine {
  start: number;
  end: number;
  text: string;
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

export interface TeacherLessonDetail {
  lesson: TeacherLesson;
  courseTitle: string;
  captions: CaptionLine[];
  captionsVersion: number | null;
  captionsSource: string | null;
  captionsReviewed: boolean;
}

export interface DeletedLesson {
  id: string;
  title: string;
  deletedAt: string | null;
  purgeAt: string | null;
}

export interface CourseLessons {
  lessons: TeacherLesson[];
  deleted: DeletedLesson[];
  /** false = the server has no video key yet: adding videos is refused, say so plainly. */
  videoReady: boolean;
}

export interface SignContributionItem {
  id: string;
  word: string;
  approvedWord: string | null;
  status: "pending" | "approved" | "rejected";
  reviewNote: string | null;
  lectureId: string | null;
  lectureTitle: string | null;
  frames: number;
  fps: number;
  createdAt: string;
  reviewedAt: string | null;
}

export interface CreateSignContributionInput {
  word: string;
  lectureId?: string;
  frames: number;
  fps: number;
  aspect?: number;
  data: string;
  consent: true;
}

export interface NeededSignWord {
  word: string;
  count: number;
  lessons: number;
}

export interface CompleteGestureEditingResult {
  lessonId: string;
  completed: boolean;
  recordedForLesson: number;
  signs: LessonSigns;
}
