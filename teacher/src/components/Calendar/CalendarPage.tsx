"use client";

import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Badge, Checkbox, Dialog, Empty, PageHeader, SelectField, Spinner, TextArea, TextField, pkt } from "@/components/common/kit";
import { errorMessage } from "@/lib/api";
import { portalService } from "@/services/portalService";
import type { CalendarEventItem, CalendarEventType } from "@/types/teacher";

const TYPES: { value: CalendarEventType; label: string }[] = [
  { value: "class", label: "Live class" },
  { value: "exam", label: "Exam" },
  { value: "quiz", label: "Quiz" },
  { value: "assignment", label: "Assignment due" },
  { value: "reminder", label: "Reminder" },
  { value: "other", label: "Other" },
];

const SOURCE_BADGE: Record<CalendarEventItem["source"], { tone: "blue" | "green" | "grey"; label: string }> = {
  mine: { tone: "grey", label: "Mine" },
  teacher: { tone: "blue", label: "Course" },
  admin: { tone: "green", label: "Announcement" },
};

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export default function CalendarPage() {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [courses, setCourses] = useState<{ id: string; title: string }[]>([]);
  const [courseFilter, setCourseFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<CalendarEventItem | "new" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const from = new Date(month.getFullYear(), month.getMonth(), 1);
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    try {
      const res = await portalService.calendar(from.toISOString(), to.toISOString(), courseFilter || undefined);
      setEvents(res.events);
      setCourses(res.courses);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [month, courseFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthLabel = month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const startOffset = (month.getDay() + 6) % 7;

  const eventsByDay = new Map<string, CalendarEventItem[]>();
  for (const ev of events) {
    const key = dayKey(new Date(ev.startsAt));
    eventsByDay.set(key, [...(eventsByDay.get(key) ?? []), ev]);
  }

  async function removeEvent(id: string) {
    setNotice("");
    try {
      await portalService.deleteEvent(id);
      setNotice("Event removed.");
      void load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Calendar"
        description="Add reminders for yourself or schedule events for students in your courses."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add event
          </Button>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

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
          {courses.length > 0 && (
            <select
              aria-label="Filter by course"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="h-9 rounded-md border border-line bg-white px-3 text-sm text-ink"
            >
              <option value="">All courses and reminders</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-subtle">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>
        {loading ? (
          <Spinner />
        ) : (
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: startOffset }).map((_, i) => (
              <div key={`pad-${i}`} className="min-h-24 rounded-md bg-panel/60" />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
              const d = new Date(month.getFullYear(), month.getMonth(), day);
              const list = eventsByDay.get(dayKey(d)) ?? [];
              const today = dayKey(d) === dayKey(new Date());
              return (
                <div key={day} className={`min-h-24 rounded-md border p-1.5 ${today ? "border-brand bg-brand-soft/30" : "border-line-soft bg-white"}`}>
                  <p className={`text-xs font-semibold ${today ? "text-brand" : "text-muted"}`}>{day}</p>
                  <ul className="mt-1 space-y-1">
                    {list.slice(0, 3).map((ev) => (
                      <li key={ev.id} className="truncate rounded bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand" title={ev.title}>
                        {ev.title}
                      </li>
                    ))}
                    {list.length > 3 && <li className="text-[10px] text-subtle">+{list.length - 3} more</li>}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Events this month">
        {events.length === 0 ? (
          <Empty>No events in {monthLabel}.</Empty>
        ) : (
          <ul className="divide-y divide-line-soft">
            {events.map((ev) => {
              const badge = SOURCE_BADGE[ev.source];
              return (
                <li key={ev.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-[220px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{ev.title}</span>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      {ev.courseTitle && <Badge>{ev.courseTitle}</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">{pkt(ev.startsAt, !ev.allDay)}</p>
                    {ev.description && <p className="mt-1 text-xs text-subtle">{ev.description}</p>}
                  </div>
                  {ev.canEdit && (
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" className="h-8 px-2.5" onClick={() => setEditing(ev)} aria-label={`Edit ${ev.title}`}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                      </Button>
                      <button type="button" onClick={() => void removeEvent(ev.id)} aria-label={`Delete ${ev.title}`} className="rounded p-1.5 text-subtle hover:bg-danger-soft hover:text-danger">
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {editing && (
        <EventDialog
          initial={editing === "new" ? null : editing}
          courses={courses}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNotice("Event saved.");
            void load();
          }}
        />
      )}
    </div>
  );
}

function EventDialog({
  initial,
  courses,
  onClose,
  onSaved,
}: {
  initial: CalendarEventItem | null;
  courses: { id: string; title: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [type, setType] = useState<CalendarEventType>(initial?.type ?? "class");
  const [audience, setAudience] = useState<"self" | "course">(initial?.audience === "course" ? "course" : "self");
  const [courseId, setCourseId] = useState(initial?.courseId ?? courses[0]?.id ?? "");
  const [allDay, setAllDay] = useState(initial?.allDay ?? false);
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
      const payload = {
        title: title.trim(),
        description: description.trim(),
        type,
        allDay,
        startsAt,
        audience,
        courseId: audience === "course" ? courseId : null,
        notify,
      };
      if (initial) await portalService.updateEvent(initial.id, payload);
      else await portalService.createEvent(payload);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title={initial ? "Edit event" : "Add event"}>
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
          <SelectField label="Who sees it" value={audience} onChange={(e) => setAudience(e.target.value as "self" | "course")}>
            <option value="self">Only me (personal reminder)</option>
            {courses.length > 0 && <option value="course">Students in one of my courses</option>}
          </SelectField>
        </div>
        {audience === "course" && (
          <SelectField label="Course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </SelectField>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          {!allDay && <TextField label="Time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />}
        </div>
        <Checkbox label="All day" checked={allDay} onChange={setAllDay} />
        {audience === "course" && <Checkbox label="Notify enrolled students in their bell" checked={notify} onChange={setNotify} />}
        <TextArea label="Notes (optional)" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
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
