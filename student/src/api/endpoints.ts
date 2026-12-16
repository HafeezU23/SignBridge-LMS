// Backend paths used by this portal. Docs: Swagger (/api/docs/student.json).
// Every call goes through the desktop app (lib/api.ts), which adds the token and the device signature.

const AUTH = "/api/identity/auth";
const S = "/api/courses/student";

export const ENDPOINTS = {
  auth: {
    me: `${AUTH}/me`,
    changePassword: `${AUTH}/password/change`,
  },
  student: {
    learning: `${S}/learning`,
    report: `${S}/report`,
    course: (id: string) => `${S}/courses/${id}`,
    readMaterial: (id: string) => `${S}/materials/${id}/read`,
  },
  lessons: {
    lesson: (id: string) => `/api/lessons/student/lessons/${id}`,
    progress: (id: string) => `/api/lessons/student/lessons/${id}/progress`,
    playSession: (id: string) => `/api/lessons/student/lessons/${id}/play-session`,
    captions: (id: string) => `/api/lessons/student/lessons/${id}/captions`,
    signs: (id: string) => `/api/signs/student/lessons/${id}`,
  },
  notifications: {
    me: "/api/notifications/me",
    read: "/api/notifications/me/read",
  },
  calendar: {
    base: "/api/calendar/student",
    upcoming: "/api/calendar/student/upcoming",
    event: (id: string) => `/api/calendar/student/${id}`,
  },
  certificates: {
    student: "/api/certificates/student",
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
