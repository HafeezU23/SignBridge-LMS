"use client";

import { UserMinus } from "lucide-react";
import { Empty, pkt, timeAgo } from "@/components/common/kit";
import { plural } from "@/lib/courses";
import type { CourseStudent } from "@/types/teacher";

/** Students with when they joined, lessons finished and last activity. */
export default function StudentTable({ rows, showCourse, onRemove }: { rows: CourseStudent[]; showCourse?: boolean; onRemove?: (s: CourseStudent) => void }) {
  if (!rows.length) return <Empty>No students yet.</Empty>;
  return (
    <div className="overflow-x-auto rounded-xl border border-line-soft bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line-soft bg-panel text-xs uppercase tracking-wide text-subtle">
          <tr>
            <th scope="col" className="px-5 py-3 font-medium">Student</th>
            {showCourse && <th scope="col" className="px-5 py-3 font-medium">Course</th>}
            <th scope="col" className="px-5 py-3 font-medium">Joined</th>
            <th scope="col" className="px-5 py-3 font-medium">Finished</th>
            <th scope="col" className="px-5 py-3 font-medium">Last active</th>
            {onRemove && (
              <th scope="col" className="px-5 py-3">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {rows.map((s) => (
            <tr key={`${s.courseId}:${s.id}`}>
              <td className="px-5 py-3">
                <p className="font-medium text-ink">{s.name}</p>
                <p className="text-xs text-subtle">{s.email}</p>
              </td>
              {showCourse && <td className="px-5 py-3 text-muted">{s.courseTitle}</td>}
              <td className="px-5 py-3 text-muted">{pkt(s.enrolledAt, false)}</td>
              <td className="px-5 py-3 text-muted">{plural(s.completed, "lesson")}</td>
              <td className="px-5 py-3 text-muted">{s.lastActive ? timeAgo(s.lastActive) : "Not started"}</td>
              {onRemove && (
                <td className="px-5 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onRemove(s)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm text-subtle hover:bg-danger-soft hover:text-danger"
                    aria-label={`Remove ${s.name} from the course`}
                  >
                    <UserMinus className="h-4 w-4" aria-hidden="true" /> Remove
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
