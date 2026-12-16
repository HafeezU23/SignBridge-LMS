import type { Metadata } from "next";
import { MyCourses } from "@/components/Courses/CourseLists";

export const metadata: Metadata = { title: "My courses" };

export default function Page() {
  return <MyCourses />;
}
