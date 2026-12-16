import { ENDPOINTS } from "@/api/endpoints";
import { api, desktopBridge, unwrap } from "@/lib/api";
import type { LessonUpload, PickedFile } from "@/types";
import type {
  CompleteGestureEditingResult,
  CourseLessons,
  CreateSignContributionInput,
  LessonCaptions,
  LessonSigns,
  NeededSignWord,
  SignContributionItem,
  TeacherLesson,
  TeacherLessonDetail,
} from "@/types/lessons";
import type { PlaySession } from "@/components/Video/LessonPlayer";

const L = ENDPOINTS.lessons;
const S = ENDPOINTS.signs;
const bridge = () => desktopBridge();

/** Lessons: API calls, plus video uploads that run in the desktop app (the page never sees a path). */
export const lessonsService = {
  list: (courseId: string) => api<CourseLessons>(L.list(courseId)),
  detail: (id: string) => api<TeacherLessonDetail>(L.lesson(id)),
  update: (id: string, input: { title?: string; description?: string; published?: boolean; skipReview?: boolean }) =>
    api<TeacherLesson>(L.lesson(id), { method: "PATCH", body: input }),
  saveCaptions: (id: string, segments: { start: number; end: number; text: string }[]) =>
    api<TeacherLessonDetail>(L.captions(id), { method: "PATCH", body: { segments } }),
  approveCaptions: (id: string) => api<TeacherLessonDetail>(L.approveCaptions(id), { method: "POST" }),
  captions: (id: string) => api<LessonCaptions>(L.captions(id)),
  signs: (id: string) => api<LessonSigns>(L.signs(id)),
  completeGestureEditing: (id: string) => api<CompleteGestureEditingResult>(L.completeGestures(id), { method: "POST" }),
  recordSign: (input: CreateSignContributionInput) =>
    api<{ id: string; word: string; status: string }>(S.recordings, { method: "POST", body: input }),
  mySignRecordings: () => api<{ items: SignContributionItem[] }>(S.recordings),
  withdrawSignRecording: (id: string) => api<{ withdrawn: boolean }>(S.recording(id), { method: "DELETE" }),
  neededSignWords: () => api<{ items: NeededSignWord[] }>(S.needed),
  reorder: (courseId: string, ids: string[]) => api<CourseLessons>(L.order(courseId), { method: "POST", body: { ids } }),
  remove: (id: string) => api<{ deleted: boolean; restorable: boolean }>(L.lesson(id), { method: "DELETE" }),
  restore: (id: string) => api<TeacherLesson>(L.restore(id), { method: "POST" }),
  retry: (id: string) => api<TeacherLesson>(L.retry(id), { method: "POST" }),
  playSession: (id: string) => api<PlaySession>(L.playSession(id)),

  pickVideos: async (multiple: boolean): Promise<PickedFile[]> => (await bridge()?.pickVideos(multiple)) ?? [],
  startUploads: (courseId: string, videos: { token: string; title: string }[]) => unwrap(bridge()?.startLessonUploads({ courseId, videos })),
  replaceVideo: (input: { lessonId: string; courseId: string; title: string; token: string }) => unwrap(bridge()?.replaceLessonVideo(input)),
  uploads: async (): Promise<LessonUpload[]> => (await bridge()?.lessonUploads()) ?? [],
  retryUpload: async (lessonId?: string): Promise<LessonUpload[]> => (await bridge()?.retryLessonUpload(lessonId)) ?? [],
  cancelUpload: (lessonId: string) => unwrap(bridge()?.cancelLessonUpload(lessonId)),
  onUploads: (listener: (items: LessonUpload[]) => void) => bridge()?.onLessonUploads(listener) ?? (() => undefined),
};
