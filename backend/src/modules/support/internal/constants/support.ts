export const SUPPORT_TOPICS = [
  "getting_started",
  "account",
  "courses",
  "captions_signs",
  "voice_assistant",
  "certificates",
  "teaching",
  "technical",
  "other",
] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

export const SUPPORT_TOPIC_LABELS: Record<SupportTopic, string> = {
  getting_started: "Getting started",
  account: "Account and sign in",
  courses: "Courses and lessons",
  captions_signs: "Captions and sign language",
  voice_assistant: "Voice assistant",
  certificates: "Certificates",
  teaching: "Teaching on EduPercept",
  technical: "App problems",
  other: "Something else",
};

export const SUPPORT_SUBJECT_MAX = 120;
export const SUPPORT_MESSAGE_MIN = 20;
export const SUPPORT_MESSAGE_MAX = 3000;
export const SUPPORT_REPLY_MAX = 5000;
