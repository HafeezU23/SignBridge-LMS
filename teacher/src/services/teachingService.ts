import { ENDPOINTS } from "@/api/endpoints";
import { api, desktopBridge, unwrap } from "@/lib/api";
import type { PickedFile } from "@/types";
import type { CourseFields, Material } from "@/types/courses";
import type { CourseStudent, TeacherCourse, TeacherCourseCard, TeacherDashboard } from "@/types/teacher";

const T = ENDPOINTS.teacher;

export const teachingService = {
  dashboard: () => api<TeacherDashboard>(T.dashboard),
  courses: () => api<TeacherCourseCard[]>(T.courses),
  course: (id: string) => api<TeacherCourse>(T.course(id)),
  create: (input: CourseFields) => api<TeacherCourse>(T.courses, { method: "POST", body: input }),
  update: (id: string, input: Partial<CourseFields>) => api<TeacherCourse>(T.course(id), { method: "PATCH", body: input }),
  remove: (id: string) => api<{ deleted: boolean }>(T.course(id), { method: "DELETE" }),

  courseStudents: (id: string) => api<CourseStudent[]>(T.courseStudents(id)),
  addStudent: (id: string, email: string) => api<{ name: string }>(T.courseStudents(id), { method: "POST", body: { email } }),
  removeStudent: (id: string, studentId: string) => api<{ removed: boolean }>(T.courseStudent(id, studentId), { method: "DELETE" }),
  allStudents: () => api<CourseStudent[]>(T.students),

  addLink: (courseId: string, input: { title: string; url: string; lectureId: string | null }) => api<Material>(T.links(courseId), { method: "POST", body: input }),
  addNote: (courseId: string, input: { title: string; body: string; lectureId: string | null }) => api<Material>(T.notes(courseId), { method: "POST", body: input }),
  updateMaterial: (id: string, input: { title?: string; url?: string; body?: string; lectureId?: string | null }) => api<Material>(T.material(id), { method: "PATCH", body: input }),
  removeMaterial: (id: string) => api<{ deleted: boolean }>(T.material(id), { method: "DELETE" }),

  /** Files go from the computer straight to storage through the desktop app (path never seen here). */
  pickFile: (): Promise<PickedFile | null> => unwrap(desktopBridge()?.pickFile().then((file) => ({ ok: true as const, status: 200, data: file }))),
  uploadFile: (input: { token: string; courseId: string; title: string; lectureId: string | null }) => unwrap(desktopBridge()?.uploadMaterial<Material>(input)),
  replaceFile: (input: { token: string; materialId: string }) => unwrap(desktopBridge()?.replaceMaterial<Material>(input)),
  cancelUpload: (token: string) => desktopBridge()?.cancelUpload(token),
  openMaterial: (id: string) => unwrap(desktopBridge()?.openMaterial("teacher", id)),
  readMaterial: (id: string) => api<{ id: string; title: string; courseTitle: string; status: string; pageCount: number | null; sentences: string[] }>(T.readMaterial(id)),
};
