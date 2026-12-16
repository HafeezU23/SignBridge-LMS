"use client";

import { Alert } from "@/components/common/ui";
import { Empty, PageHeader, Spinner } from "@/components/common/kit";
import { useLearning } from "@/lib/learning";
import CourseCard, { CourseGrid } from "./CourseCard";

export const NO_COURSES = "You are not in any course yet. Your teacher adds you to their courses; ask them if one is missing.";

export function MyCourses() {
  const { data, error } = useLearning();
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="My courses" description="The courses your teachers added you to, the most recent first." />
      {error && <Alert tone="error">{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : data.length === 0 ? (
        <Empty>{NO_COURSES}</Empty>
      ) : (
        <CourseGrid>
          {data.map((c) => (
            <li key={c.id}>
              <CourseCard course={c} />
            </li>
          ))}
        </CourseGrid>
      )}
    </div>
  );
}
