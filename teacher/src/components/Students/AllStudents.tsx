"use client";

import { useState } from "react";
import { Alert } from "@/components/common/ui";
import { PageHeader, SelectField, Spinner } from "@/components/common/kit";
import { useApi } from "@/lib/useApi";
import { teachingService } from "@/services/teachingService";
import StudentTable from "./StudentTable";

export default function AllStudents() {
  const { data, error } = useApi(teachingService.allStudents);
  const [course, setCourse] = useState("");
  const courses = [...new Map((data ?? []).map((s) => [s.courseId, s.courseTitle])).entries()];
  const rows = (data ?? []).filter((s) => !course || s.courseId === course);

  return (
    <div className="max-w-6xl">
      <PageHeader title="Students" description="Everyone in your courses. Add or remove students from a course's Students tab." />
      {error && <Alert tone="error">{error}</Alert>}
      {courses.length > 1 && (
        <div className="mb-4 max-w-xs">
          <SelectField label="Course" value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="">All courses</option>
            {courses.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      {!data ? <Spinner /> : <StudentTable rows={rows} showCourse />}
    </div>
  );
}
