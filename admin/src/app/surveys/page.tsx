import type { Metadata } from "next";
import SurveysPage from "@/components/Surveys/SurveysPage";

export const metadata: Metadata = { title: "Surveys" };

export default function Page() {
  return <SurveysPage />;
}
