"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button, Card } from "@/components/common/ui";
import { Spinner, TextField } from "@/components/common/kit";
import { errorMessage, fieldErrors } from "@/lib/api";
import { useApi } from "@/lib/useApi";
import { teachingService } from "@/services/teachingService";
import StudentTable from "@/components/Students/StudentTable";

export default function CourseStudents({ courseId, onChanged }: { courseId: string; onChanged: () => void }) {
  const { data, error, reload } = useApi(() => teachingService.courseStudents(courseId), courseId);
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    setFieldError(/^\S+@\S+\.\S+$/.test(email.trim()) ? "" : "Enter a valid email address.");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return;
    setBusy(true);
    try {
      const { name } = await teachingService.addStudent(courseId, email.trim());
      setEmail("");
      setNotice({ tone: "success", text: `${name} was added to the course.` });
      reload();
      onChanged();
    } catch (e) {
      setFieldError(fieldErrors(e).email ?? "");
      setNotice({ tone: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card title="Add a student">
        <form onSubmit={add} noValidate className="flex flex-wrap items-start gap-3">
          <div className="min-w-64 flex-1">
            <TextField
              label="Student's email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={fieldError}
              hint="The student must already have an EduPercept account (made by an admin)."
            />
          </div>
          <Button type="submit" busy={busy} busyLabel="Adding..." className="mt-[26px]">
            Add student
          </Button>
        </form>
      </Card>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : (
        <StudentTable
          rows={data}
          onRemove={async (s) => {
            if (!window.confirm(`Remove ${s.name} from this course? Their progress in it is deleted.`)) return;
            try {
              await teachingService.removeStudent(courseId, s.id);
              setNotice({ tone: "success", text: `${s.name} was removed from the course.` });
              reload();
              onChanged();
            } catch (e) {
              setNotice({ tone: "error", text: errorMessage(e) });
            }
          }}
        />
      )}
    </div>
  );
}
