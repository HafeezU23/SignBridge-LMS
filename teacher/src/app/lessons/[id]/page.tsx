import type { Metadata } from "next";
import LessonEditor from "@/components/Lessons/LessonEditor";

export const metadata: Metadata = { title: "Lesson" };

export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LessonEditor id={id} />;
}
