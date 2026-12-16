import { ENDPOINTS } from "@/api/endpoints";
import { api, desktopBridge } from "@/lib/api";
import type {
  AssistantAskRequest,
  AssistantAskResponse,
  CalendarEventItem,
  CalendarEventType,
  NoticeItem,
  PendingSurvey,
  SupportMessageItem,
  SupportTopic,
} from "@/types/teacher";

export interface CalendarPayload {
  title: string;
  description?: string;
  type: CalendarEventType;
  allDay: boolean;
  startsAt: string;
  endsAt?: string | null;
  audience: "self" | "course";
  courseId?: string | null;
  notify?: boolean;
}

export const portalService = {
  notifications: () => api<{ unread: number; items: NoticeItem[] }>(ENDPOINTS.notifications.me),
  markNotificationsRead: (ids?: string[]) =>
    api<{ marked: number }>(ENDPOINTS.notifications.read, { method: "POST", body: ids ? { ids } : {} }),

  calendar: (from: string, to: string, courseId?: string) => {
    const q = new URLSearchParams({ from, to });
    if (courseId) q.set("courseId", courseId);
    return api<{ from: string; to: string; events: CalendarEventItem[]; courses: { id: string; title: string }[] }>(`${ENDPOINTS.calendar.base}?${q.toString()}`);
  },
  upcomingEvents: () => api<CalendarEventItem[]>(ENDPOINTS.calendar.upcoming),
  createEvent: (body: CalendarPayload) => api<CalendarEventItem>(ENDPOINTS.calendar.base, { method: "POST", body }),
  updateEvent: (id: string, body: CalendarPayload) => api<CalendarEventItem>(ENDPOINTS.calendar.event(id), { method: "PATCH", body }),
  deleteEvent: (id: string) => api<{ deleted: boolean }>(ENDPOINTS.calendar.event(id), { method: "DELETE" }),

  pendingSurveys: () => api<PendingSurvey[]>(ENDPOINTS.surveys.pending),
  submitSurvey: (id: string, answers: { questionId: string; value: string | number | string[] }[]) =>
    api<{ submitted: boolean }>(ENDPOINTS.surveys.submit(id), { method: "POST", body: { answers } }),

  sendSupport: (body: { topic: SupportTopic; subject: string; message: string }) =>
    api<{ reference: string; teamNotified: boolean; confirmationSent: boolean }>(ENDPOINTS.support.contact, { method: "POST", body }),
  mySupport: () => api<SupportMessageItem[]>(ENDPOINTS.support.my),

  askAssistant: (body: AssistantAskRequest) =>
    api<AssistantAskResponse>(ENDPOINTS.assistant.ask, { method: "POST", body }),
  transcribeAudio: async (bytes: Uint8Array, mime = "audio/webm") => {
    const bridge = desktopBridge();
    if (!bridge) throw new Error("Open EduPercept in the desktop app.");
    const res = await bridge.transcribeAudio(bytes, mime);
    if (!res.ok) throw new Error(res.message);
    return res.data;
  },
};
