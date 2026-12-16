import type { Metadata } from "next";
import CoursePage from "@/components/Courses/CoursePage";

export const metadata: Metadata = { title: "Course" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CoursePage id={id} />;
}
