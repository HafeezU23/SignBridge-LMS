/**
 * The ONLY contract between the screens and the main process.
 *
 * Two bridges, two kinds of screen:
 * - `window.epAuth`     : the NATIVE sign-in screens (shipped inside the app). They never see a ticket, a code
 *                          or a token: the main process keeps every secret of the sign-in.
 * - `window.edupercept` : the web portal (student / teacher). It asks the main process to call the API;
 *                          the main process adds the access token and the device signature.
 */

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: "student" | "teacher";
  status: "onboarding" | "active" | "suspended";
  disability: string[];
  preferences: Record<string, unknown>;
  mustChangePassword: boolean;
  emailVerified: boolean;
}

export type Result<T> =
  | { ok: true; data: T; message?: string }
  | { ok: false; code: string; message: string; retryAfterSec?: number; fields?: Record<string, string> };

/** What the sign-in screen shows next. */
export type SignInStep = { next: "device_code"; sentTo: string } | { next: "set_password" } | { next: "done"; user: SessionUser };

/** Why the sign-in screen is showing (e.g. this computer was signed out because another one signed in). */
export type StartNotice = { kind: "signed_out_elsewhere" | "session_ended" | "password_reset" | "signed_out"; message: string } | null;

// Channel names live in their own files so each sandboxed preload builds to ONE file
// (a sandboxed preload cannot load a shared chunk).
export { AUTH_CHANNELS } from "./authChannels";
export { PORTAL_CHANNELS, PORTAL_EVENTS } from "./portalChannels";

export interface AuthBridge {
  notice(): Promise<StartNotice>;
  signIn(input: { email: string; password: string }): Promise<Result<SignInStep>>;
  verifyCode(code: string): Promise<Result<SignInStep>>;
  resendCode(): Promise<Result<{ sentTo: string }>>;
  newPassword(password: string): Promise<Result<SignInStep>>;
  cancel(): Promise<void>;
  forgotPassword(email: string): Promise<Result<null>>;
  resetPassword(input: { email: string; code: string; newPassword: string }): Promise<Result<null>>;
  appInfo(): Promise<{ version: string; apiUrl: string }>;
}

export type ApiMethod = "GET" | "POST" | "PATCH" | "DELETE";

export type ApiResponse<T = unknown> =
  | { ok: true; status: number; data: T; message?: string }
  | { ok: false; status: number; code: string; message: string; details?: unknown };


/** `window.edupercept` in the portal. Its presence is how a portal page knows it runs inside the app. */
export interface PortalBridge {
  isDesktop: true;
  info(): Promise<{ version: string; platform: string }>;
  /** Calls `/api/...` on the EduPercept API as the signed-in person. */
  request<T = unknown>(method: ApiMethod, path: string, body?: unknown): Promise<ApiResponse<T>>;
  me(): Promise<SessionUser | null>;
  signOut(): Promise<void>;
  /** Windows "Open" dialog for a course file. The portal gets a one-time token, never the path. */
  pickFile(): Promise<PickedFile | null>;
  /** Teacher: start (API) → stream the file to storage with progress → confirm (API). */
  uploadMaterial<T = unknown>(input: { token: string; courseId: string; title: string; lectureId: string | null }): Promise<ApiResponse<T>>;
  /** Teacher: a new file for an existing material (students keep the old one until it arrives). */
  replaceMaterial<T = unknown>(input: { token: string; materialId: string }): Promise<ApiResponse<T>>;
  cancelUpload(token: string): Promise<void>;
  /** Progress of uploads; returns a function that stops listening. */
  onUploadProgress(listener: (progress: UploadProgress) => void): () => void;
  /** Opens a course file or link in the computer's own program / browser (short-lived link from the API). */
  openMaterial(role: "student" | "teacher", materialId: string): Promise<ApiResponse<{ url: string }>>;

  // ---- lesson videos (teacher) ----
  /** Windows "Open" dialog for videos (several when `multiple`). Tokens only, never paths. */
  pickVideos(multiple: boolean): Promise<PickedFile[]>;
  /** Draft lessons for the picked videos, then their uploads run in the app (2 at a time, resumable). */
  startLessonUploads(input: { courseId: string; videos: { token: string; title: string }[] }): Promise<ApiResponse<{ lessons: { lessonId: string; title: string }[] }>>;
  /** A new video for a lesson (the old one plays until the new one is ready). */
  replaceLessonVideo(input: { lessonId: string; courseId: string; title: string; token: string }): Promise<ApiResponse<{ lessonId: string }>>;
  lessonUploads(): Promise<LessonUpload[]>;
  /** Retry one failed upload, or resume every paused one (no id). */
  retryLessonUpload(lessonId?: string): Promise<LessonUpload[]>;
  cancelLessonUpload(lessonId: string): Promise<ApiResponse<LessonUpload[]>>;
  onLessonUploads(listener: (items: LessonUpload[]) => void): () => void;
  /** Sends a short recorded microphone clip to `/api/assistant/transcribe`. */
  transcribeAudio(audio: Uint8Array, mime?: string): Promise<ApiResponse<{ text: string; mock?: boolean }>>;
}

/** One lesson video going out from this computer. */
export interface LessonUpload {
  lessonId: string;
  courseId: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  sentBytes: number;
  state: "queued" | "uploading" | "finishing" | "done" | "paused" | "failed";
  /** offline, server, file_moved (choose it again), gone (the lesson no longer exists) */
  error: string | null;
  replace: boolean;
}

export interface PickedFile {
  token: string;
  name: string;
  size: number;
  mime: string;
}

export interface UploadProgress {
  token: string;
  /** 0-100 */
  percent: number;
  phase: "uploading" | "checking";
}
