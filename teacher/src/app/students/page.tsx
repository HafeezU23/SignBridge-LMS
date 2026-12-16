import type { Metadata } from "next";
import AllStudents from "@/components/Students/AllStudents";

export const metadata: Metadata = { title: "Students" };

export default function StudentsPage() {
  return <AllStudents />;
}
