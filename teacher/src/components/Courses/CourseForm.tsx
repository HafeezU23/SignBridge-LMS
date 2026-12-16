"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button } from "@/components/common/ui";
import { SelectField, TextArea, TextField } from "@/components/common/kit";
import { errorMessage, fieldErrors } from "@/lib/api";
import { CATEGORIES, CATEGORY_LABEL, LEVELS } from "@/lib/courses";
import type { Category, CourseFields, Level } from "@/types/courses";

const EMPTY: CourseFields = { title: "", description: "", category: "code", level: "Beginner", suitableFor: [] };

/** Create or edit a course. The backend checks every rule again; its field messages show under the fields. */
export default function CourseForm({ initial, submitLabel, onSubmit, onCancel }: { initial?: CourseFields; submitLabel: string; onSubmit: (input: CourseFields) => Promise<void>; onCancel?: () => void }) {
  const start = initial ?? EMPTY;
  const [title, setTitle] = useState(start.title);
  const [description, setDescription] = useState(start.description);
  const [category, setCategory] = useState<Category>(start.category);
  const [level, setLevel] = useState<Level>(start.level);
  const [suits, setSuits] = useState(start.suitableFor.join("\n"));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const suitableFor = suits
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const found: Record<string, string> = {};
    if (title.trim().length < 3) found.title = "Use at least 3 characters.";
    if (suitableFor.length > 6) found.suitableFor = "Use at most 6 lines.";
    setErrors(found);
    setError("");
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await onSubmit({ title: title.trim(), description: description.trim(), category, level, suitableFor });
    } catch (e) {
      const fields = fieldErrors(e);
      setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.split(".")[0]!, v])));
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <TextField label="Course name" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} />
      <TextArea
        label="About the course"
        hint="The first line is shown on the course card."
        maxLength={5000}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        error={errors.description}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Subject" value={category} onChange={(e) => setCategory(e.target.value as Category)} error={errors.category}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Level" value={level} onChange={(e) => setLevel(e.target.value as Level)} error={errors.level}>
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </SelectField>
      </div>
      <TextArea
        label="This course suits"
        hint="One line each, at most 6. For example: Complete beginners."
        value={suits}
        onChange={(e) => setSuits(e.target.value)}
        error={errors.suitableFor}
        className="min-h-20"
      />
      <div className="flex gap-2 pt-2">
        <Button type="submit" busy={busy} busyLabel="Saving...">
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
