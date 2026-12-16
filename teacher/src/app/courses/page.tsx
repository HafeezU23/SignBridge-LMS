import type { Metadata } from "next";
import CourseList from "@/components/Courses/CourseList";

export const metadata: Metadata = { title: "Courses" };

export default function CoursesPage() {
  return <CourseList />;
}
