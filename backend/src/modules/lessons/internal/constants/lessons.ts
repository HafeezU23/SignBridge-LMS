/** Lesson videos (HunarHubApp `lms/lessonUploads.ts`, `lms/secureVideo.ts`, same R2 layout and fields). */
export const MiB = 1024 * 1024;
/** Up to this many videos are chosen at once; each becomes a draft lesson. */
export const LESSON_BATCH_MAX = 20;
/** Lessons of one teacher waiting to upload or be processed (stops one person filling the queue). */
export const MAX_WAITING_LESSONS = 60;
export const WAITING_STATUSES = ["uploading", "uploaded", "encoding", "extracting", "transcribing", "generating_signs"] as const;
/** Groq Whisper limit is 25 MB; keep audio chunks safely under 24 MB. */
export const MAX_GROQ_BYTES = 24 * MiB;
/** Part links last long enough for a slow connection to send every part. */
export const PART_LINK_SECONDS = 6 * 3600;
/** Video part links in a playlist (security guide: 5 minutes). */
export const SEGMENT_LINK_SECONDS = 5 * 60;
/** Uploads not finished within this are removed by the daily clean-up. */
export const ABANDONED_DAYS = 3;
export const VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime", "video/x-matroska"] as const;
export const VIDEO_EXTENSIONS: Record<(typeof VIDEO_MIMES)[number], string> = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-matroska": "mkv" };
/** Only these names are ever stored or served for a version. */
export const HLS_FILE_NAME = /^(index\.m3u8|seg_\d{3,5}\.ts)$/;
export const JOB_PROCESS_LESSON = "lessons.process_video";
/** Key requests for many different lessons in a short time: someone collecting videos. */
export const KEY_ANOMALY = { minutes: 10, lessons: 12 } as const;
