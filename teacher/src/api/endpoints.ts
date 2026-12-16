// Backend paths used by this portal. Docs: Swagger (/api/docs/teacher.json).
// Every call goes through the desktop app (lib/api.ts), which adds the token and the device signature.

const AUTH = "/api/identity/auth";
const T = "/api/courses/teacher";
const L = "/api/lessons/teacher";

export const ENDPOINTS = {
  auth: {
    me: `${AUTH}/me`,
    changePassword: `${AUTH}/password/change`,
  },
  teacher: {
    dashboard: `${T}/dashboard`,
    courses: `${T}/courses`,
    course: (id: string) => `${T}/courses/${id}`,
    courseStudents: (id: string) => `${T}/courses/${id}/students`,
    courseStudent: (id: string, studentId: string) => `${T}/courses/${id}/students/${studentId}`,
    students: `${T}/students`,
    links: (id: string) => `${T}/courses/${id}/links`,
    notes: (id: string) => `${T}/courses/${id}/notes`,
    material: (id: string) => `${T}/materials/${id}`,
    readMaterial: (id: string) => `${T}/materials/${id}/read`,
  },
  lessons: {
    list: (courseId: string) => `${L}/courses/${courseId}/lessons`,
    order: (courseId: string) => `${L}/courses/${courseId}/lessons/order`,
    lesson: (id: string) => `${L}/lessons/${id}`,
    captions: (id: string) => `${L}/lessons/${id}/captions`,
    approveCaptions: (id: string) => `${L}/lessons/${id}/captions/approve`,
    signs: (id: string) => `/api/signs/teacher/lessons/${id}`,
    completeGestures: (id: string) => `/api/signs/teacher/lessons/${id}/complete-editing`,
    retry: (id: string) => `${L}/lessons/${id}/retry`,
    restore: (id: string) => `${L}/lessons/${id}/restore`,
    playSession: (id: string) => `${L}/lessons/${id}/play-session`,
  },
  signs: {
    recordings: "/api/signs/teacher/recordings",
    recording: (id: string) => `/api/signs/teacher/recordings/${id}`,
    needed: "/api/signs/teacher/needed",
  },
  notifications: {
    me: "/api/notifications/me",
    read: "/api/notifications/me/read",
  },
  calendar: {
    base: "/api/calendar/teacher",
    upcoming: "/api/calendar/teacher/upcoming",
    event: (id: string) => `/api/calendar/teacher/${id}`,
  },
  surveys: {
    pending: "/api/surveys/teacher/pending",
    submit: (id: string) => `/api/surveys/teacher/${id}/submit`,
  },
  support: {
    contact: "/api/support/contact",
    my: "/api/support/my",
  },
  assistant: {
    ask: "/api/assistant/ask",
    speak: "/api/assistant/speak",
  },
} as const;
