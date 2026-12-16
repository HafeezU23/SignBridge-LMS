"use client";

import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Checkbox, Dialog, Empty, PageHeader, SelectField, Spinner, Tabs, TextArea, TextField, pkt } from "@/components/common/kit";
import { errorMessage } from "@/lib/api";
import { adminService } from "@/services/adminService";
import type { AdminCalendarEvent, AdminCalendarView, CalendarEventType } from "@/types";

const TYPES: { value: CalendarEventType; label: string }[] = [
  { value: "announcement", label: "Announcement" },
  { value: "exam", label: "Exam" },
  { value: "holiday", label: "Holiday" },
  { value: "reminder", label: "Deadline / Reminder" },
  { value: "other", label: "Other" },
];

const AUDIENCE_LABEL: Record<string, string> = {
  everyone: "Everyone",
  students: "Students",
  teachers: "Teachers",
  course: "Course",
};

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default function AdminCalendarPage() {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [scope, setScope] = useState<"announcements" | "all">("announcements");
  const [data, setData] = useState<AdminCalendarView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<AdminCalendarEvent | "new" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const from = new Date(month.getFullYear(), month.getMonth(), 1);
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    try {
      setData(await adminService.calendar({ from: from.toISOString(), to: to.toISOString(), scope }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [month, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthLabel = month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  async function remove(id: string) {
    setNotice("");
    try {
      await adminService.deleteAnnouncement(id);
      setNotice("Announcement removed.");
      void load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Publish platform announcements to everyone, students, or teachers, and inspect teacher course schedules."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New announcement
          </Button>
        }
      />

      <div className="space-y-6">
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        {data && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <p className="text-xs font-medium text-subtle">Upcoming announcements</p>
              <p className="mt-1 text-2xl font-semibold text-ink">{data.counts.upcomingAnnouncements}</p>
            </Card>
            <Card>
              <p className="text-xs font-medium text-subtle">Upcoming course events</p>
              <p className="mt-1 text-2xl font-semibold text-ink">{data.counts.upcomingCourseEvents}</p>
            </Card>
          </div>
        )}

        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button variant="outline" className="h-9 px-2.5" aria-label="Previous month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <h2 className="min-w-40 text-center text-base font-semibold text-ink">{monthLabel}</h2>
              <Button variant="outline" className="h-9 px-2.5" aria-label="Next month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <Tabs<"announcements" | "all">
              label="Calendar scope"
              value={scope}
              onChange={setScope}
              options={[
                { value: "announcements", label: "Announcements" },
                { value: "all", label: "All events (incl. courses)" },
              ]}
            />
          </div>

          {loading && !data ? (
            <Spinner />
          ) : !data || data.events.length === 0 ? (
            <Empty>No events in {monthLabel}.</Empty>
          ) : (
            <ul className="divide-y divide-line-soft">
              {data.events.map((ev) => (
                <li key={ev.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-[240px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{ev.title}</span>
                      <Badge tone={ev.source === "admin" ? "green" : "blue"}>{AUDIENCE_LABEL[ev.audience] ?? ev.audience}</Badge>
                      {ev.courseTitle && <Badge>{ev.courseTitle}</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {pkt(ev.startsAt, !ev.allDay)} · {ev.createdByName}
                    </p>
                    {ev.description && <p className="mt-1 text-xs text-subtle">{ev.description}</p>}
                  </div>
                  {ev.canEdit && (
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" className="h-8 px-2.5" onClick={() => setEditing(ev)}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                      </Button>
                      <button type="button" onClick={() => void remove(ev.id)} aria-label={`Delete ${ev.title}`} className="rounded p-1.5 text-subtle hover:bg-danger-soft hover:text-danger">
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {editing && (
        <AnnouncementDialog
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNotice("Announcement saved.");
            void load();
          }}
        />
      )}
    </>
  );
}

function AnnouncementDialog({ initial, onClose, onSaved }: { initial: AdminCalendarEvent | null; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [type, setType] = useState<CalendarEventType>(initial?.type ?? "announcement");
  const [audience, setAudience] = useState<"everyone" | "students" | "teachers">(
    initial?.audience === "students" || initial?.audience === "teachers" ? initial.audience : "everyone"
  );
  const [allDay, setAllDay] = useState(initial?.allDay ?? true);
  const [notify, setNotify] = useState(true);
  const [date, setDate] = useState(() => (initial ? initial.startsAt.slice(0, 10) : dayKey(new Date())));
  const [time, setTime] = useState(() => (initial && !initial.allDay ? initial.startsAt.slice(11, 16) : "09:00"));
  const [description, setDescription] = useState(initial?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const startsAt = new Date(`${date}T${allDay ? "00:00" : time}:00+05:00`).toISOString();
    try {
      const payload = { title: title.trim(), description: description.trim(), type, allDay, startsAt, audience, notify };
      if (initial) await adminService.updateAnnouncement(initial.id, payload);
      else await adminService.createAnnouncement(payload);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={initial ? "Edit announcement" : "New announcement"}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <TextField label="Title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Type" value={type} onChange={(e) => setType(e.target.value as CalendarEventType)}>
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </SelectField>
          <SelectField label="Audience" value={audience} onChange={(e) => setAudience(e.target.value as "everyone" | "students" | "teachers")}>
            <option value="everyone">Everyone (students &amp; teachers)</option>
            <option value="students">Students only</option>
            <option value="teachers">Teachers only</option>
          </SelectField>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          {!allDay && <TextField label="Time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />}
        </div>
        <Checkbox label="All day" checked={allDay} onChange={setAllDay} />
        <Checkbox label="Send bell notification to recipients" checked={notify} onChange={setNotify} />
        <TextArea label="Description (optional)" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy} busyLabel="Saving...">
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
