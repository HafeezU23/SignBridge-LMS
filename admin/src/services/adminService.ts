import { ENDPOINTS } from "@/api/endpoints";
import { api, apiFile, apiResponse, apiUpload, withQuery } from "@/lib/api";
import type {
  ActivityRow,
  AdminCalendarEvent,
  AdminCalendarView,
  AdminCourseDetail,
  AdminCourseRow,
  AdminRow,
  AdminSignRecording,
  AdminSignRecordingDetail,
  AdminSignRecordingsView,
  CalendarEventType,
  EmailAccount,
  EmailAccountList,
  ManagedRole,
  Overview,
  Paged,
  PlatformJob,
  PlatformSettings,
  PlatformView,
  RenderedEmail,
  SignPack,
  SignPacksView,
  SupportRequestItem,
  SurveyItem,
  SurveyQuestion,
  SurveyResponseItem,
  SurveyResults,
  TemplateDetail,
  TemplateList,
  UserDetail,
  UserRow,
} from "@/types";

const post = <T>(path: string, body: unknown = {}) => apiResponse<T>(path, { method: "POST", body });

export const adminService = {
  overview: () => api<Overview>(ENDPOINTS.overview),

  users: (q: { role: ManagedRole; status?: string; q?: string; page?: number }) => api<Paged<UserRow>>(withQuery(ENDPOINTS.users, q)),
  user: (id: string) => api<UserDetail>(`${ENDPOINTS.users}/${id}`),
  createUser: (body: { role: ManagedRole; name: string; email: string; password: string; disability?: string[]; institution?: string }) =>
    post<{ id: string; name: string; email: string }>(ENDPOINTS.users, body),
  moderate: (id: string, action: "warn" | "suspend" | "restore", reason: string) => post(`${ENDPOINTS.users}/${id}/moderate`, { action, reason }),
  credentials: (id: string, body: { email?: string; password?: string; reason: string }) => post(`${ENDPOINTS.users}/${id}/credentials`, body),
  deleteUser: (id: string, body: { reason: string; confirmEmail: string }) => post<{ name: string; courses: number; emailed: boolean }>(`${ENDPOINTS.users}/${id}/delete`, body),
  courses: (q: { q?: string; page?: number }) => api<Paged<AdminCourseRow>>(withQuery(ENDPOINTS.courses, q)),
  course: (id: string) => api<AdminCourseDetail>(`${ENDPOINTS.courses}/${id}`),
  openMaterial: (id: string) => api<{ url: string }>(`${ENDPOINTS.courses}/materials/${id}/open`),

  platform: () => api<PlatformView>(ENDPOINTS.platform.settings),
  savePlatform: (body: Partial<PlatformSettings>) => apiResponse<PlatformSettings>(ENDPOINTS.platform.settings, { method: "PATCH", body }),
  jobs: (q: { status?: string; page?: number }) => api<Paged<PlatformJob>>(withQuery(ENDPOINTS.platform.jobs, q)),
  retryJob: (id: string) => post(`${ENDPOINTS.platform.jobs}/${id}/retry`),

  admins: (q: { q?: string; page?: number }) => api<Paged<AdminRow>>(withQuery(ENDPOINTS.admins, q)),
  createAdmin: (body: { name: string; email: string; password: string; permissions: string[] }) => post<{ id: string; emailed: boolean }>(ENDPOINTS.admins, body),
  updateAdmin: (id: string, body: { action: "permissions"; permissions: string[] } | { action: "suspend" | "restore"; reason: string }) =>
    post(`${ENDPOINTS.admins}/${id}`, body),

  activity: (q: Record<string, string | number | undefined>) => api<Paged<ActivityRow> & { keepDays: number }>(withQuery(ENDPOINTS.activity, q)),
  activityCsv: (q: Record<string, string | number | undefined>) => apiFile(withQuery(ENDPOINTS.activityExport, q)),

  emailAccounts: (q: { q?: string; page?: number }) => api<EmailAccountList>(withQuery(ENDPOINTS.email.accounts, q)),
  emailAccount: (id: string) => api<EmailAccount>(`${ENDPOINTS.email.accounts}/${id}`),
  createEmailAccount: (body: Record<string, unknown>) => post<EmailAccount>(ENDPOINTS.email.accounts, body),
  updateEmailAccount: (id: string, body: Record<string, unknown>) => apiResponse<EmailAccount>(`${ENDPOINTS.email.accounts}/${id}`, { method: "PATCH", body }),
  deleteEmailAccount: (id: string) => apiResponse(`${ENDPOINTS.email.accounts}/${id}`, { method: "DELETE" }),
  makeMainAccount: (id: string) => post<EmailAccount>(`${ENDPOINTS.email.accounts}/${id}/main`),
  setAccountTemplates: (id: string, templateIds: string[]) => post<EmailAccount>(`${ENDPOINTS.email.accounts}/${id}/templates`, { templateIds }),
  testAccount: (id: string, to: string) => post<{ sent: boolean; message?: string }>(`${ENDPOINTS.email.accounts}/${id}/test`, { to }),

  templates: () => api<TemplateList>(ENDPOINTS.email.templates),
  template: (id: string) => api<TemplateDetail>(`${ENDPOINTS.email.templates}/${id}`),
  createTemplate: (body: { type: string; name: string; subject: string; bodyHtml: string; senderIds: string[] }) => post<TemplateDetail>(ENDPOINTS.email.templates, body),
  updateTemplate: (id: string, body: Record<string, unknown>) => apiResponse<TemplateDetail>(`${ENDPOINTS.email.templates}/${id}`, { method: "PATCH", body }),
  deleteTemplate: (id: string) => apiResponse(`${ENDPOINTS.email.templates}/${id}`, { method: "DELETE" }),
  useTemplate: (id: string) => post<TemplateDetail>(`${ENDPOINTS.email.templates}/${id}/use`),
  restoreTemplate: (id: string) => post<TemplateDetail>(`${ENDPOINTS.email.templates}/${id}/restore`),
  previewDraft: (body: { type: string; subject: string; bodyHtml: string }) => api<RenderedEmail>(`${ENDPOINTS.email.templates}/preview`, { method: "POST", body }),
  previewTemplate: (id: string, body: { subject?: string; bodyHtml?: string }) => api<RenderedEmail>(`${ENDPOINTS.email.templates}/${id}/preview`, { method: "POST", body }),
  testTemplate: (id: string, body: { to: string; subject?: string; bodyHtml?: string }) => post<{ sent: boolean; message?: string }>(`${ENDPOINTS.email.templates}/${id}/test`, body),

  signPacks: () => api<SignPacksView>(ENDPOINTS.signs.packs),
  uploadSignPack: (file: File) => apiUpload<SignPack>(ENDPOINTS.signs.packs, file, "application/gzip"),
  activateSignPack: (id: string) => post<{ lessons: number }>(`${ENDPOINTS.signs.packs}/${id}/activate`),
  deactivateSignPack: () => post<{ lessons: number }>(ENDPOINTS.signs.useNone),
  deleteSignPack: (id: string) => apiResponse<{ deleted: boolean }>(`${ENDPOINTS.signs.packs}/${id}`, { method: "DELETE" }),

  signRecordings: (q: { status?: string; word?: string }) => api<AdminSignRecordingsView>(withQuery(ENDPOINTS.signs.recordings, q)),
  signRecording: (id: string) => api<AdminSignRecordingDetail>(`${ENDPOINTS.signs.recordings}/${id}`),
  reviewSignRecording: (id: string, body: { decision: "approve" | "reject"; word?: string; note?: string }) =>
    post<AdminSignRecording>(`${ENDPOINTS.signs.recordings}/${id}/review`, body),
  exportSignRecordings: (includePending = false) =>
    apiFile(withQuery(ENDPOINTS.signs.exportRecordings, includePending ? { includePending: "true" } : {})),

  calendar: (q: { from: string; to: string; scope: "announcements" | "all" }) => api<AdminCalendarView>(withQuery(ENDPOINTS.calendar, q)),
  createAnnouncement: (body: {
    title: string;
    description?: string;
    type: CalendarEventType;
    allDay: boolean;
    startsAt: string;
    audience: "everyone" | "students" | "teachers";
    notify?: boolean;
  }) => post<AdminCalendarEvent>(ENDPOINTS.calendar, body),
  updateAnnouncement: (
    id: string,
    body: {
      title: string;
      description?: string;
      type: CalendarEventType;
      allDay: boolean;
      startsAt: string;
      audience: "everyone" | "students" | "teachers";
      notify?: boolean;
    }
  ) => api<AdminCalendarEvent>(`${ENDPOINTS.calendar}/${id}`, { method: "PATCH", body }),
  deleteAnnouncement: (id: string) => apiResponse<{ deleted: boolean }>(`${ENDPOINTS.calendar}/${id}`, { method: "DELETE" }),

  surveys: (q: { status?: string; q?: string; page?: number }) =>
    api<Paged<SurveyItem> & { teachers: number }>(withQuery(ENDPOINTS.surveys, q)),
  createSurvey: (body: { title: string; description: string; required: boolean; questions: SurveyQuestion[] }) =>
    post<SurveyItem>(ENDPOINTS.surveys, body),
  updateSurvey: (id: string, body: { title: string; description: string; required: boolean; questions: SurveyQuestion[] }) =>
    api<SurveyItem>(`${ENDPOINTS.surveys}/${id}`, { method: "PATCH", body }),
  publishSurvey: (id: string) => post<SurveyItem>(`${ENDPOINTS.surveys}/${id}/publish`),
  closeSurvey: (id: string) => post<SurveyItem>(`${ENDPOINTS.surveys}/${id}/close`),
  deleteSurvey: (id: string) => apiResponse(`${ENDPOINTS.surveys}/${id}`, { method: "DELETE" }),
  surveyResults: (id: string) => api<SurveyResults>(`${ENDPOINTS.surveys}/${id}/results`),
  surveyResponses: (id: string, q: { q?: string; page?: number }) =>
    api<Paged<SurveyResponseItem>>(`${ENDPOINTS.surveys}/${id}/responses${q.q || q.page ? `?${new URLSearchParams({ ...(q.q ? { q: q.q } : {}), ...(q.page ? { page: String(q.page) } : {}) })}` : ""}`),
  exportSurveyCsv: (id: string) => apiFile(`${ENDPOINTS.surveys}/${id}/export`),

  supportRequests: (q: { status?: string; q?: string; page?: number }) =>
    api<Paged<SupportRequestItem> & { counts: { open: number; closed: number } }>(withQuery(ENDPOINTS.support, q)),
  supportRequest: (id: string) => api<SupportRequestItem>(`${ENDPOINTS.support}/${id}`),
  replySupport: (id: string, body: { message: string; close: boolean }) =>
    post<{ item: SupportRequestItem; emailed: boolean }>(`${ENDPOINTS.support}/${id}/reply`, body),
  setSupportStatus: (id: string, status: "open" | "closed") =>
    api<SupportRequestItem>(`${ENDPOINTS.support}/${id}/status`, { method: "PATCH", body: { status } }),
};
