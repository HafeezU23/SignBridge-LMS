/** Same shape as the desktop app's `shared/bridge.ts` (`window.edupercept`). */
export type ApiMethod = "GET" | "POST" | "PATCH" | "DELETE";

export type BridgeResponse<T = unknown> =
  | { ok: true; status: number; data: T; message?: string }
  | { ok: false; status: number; code: string; message: string; details?: unknown };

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
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface PortalBridge {
  isDesktop: true;
  info(): Promise<{ version: string; platform: string } | null>;
  request<T = unknown>(method: ApiMethod, path: string, body?: unknown): Promise<BridgeResponse<T>>;
  me(): Promise<SessionUser | null>;
  signOut(): Promise<void>;
  /** Windows "Open" dialog; the portal gets a one-time token, never the file's path. */
  pickFile(): Promise<PickedFile | null>;
  uploadMaterial<T = unknown>(input: { token: string; courseId: string; title: string; lectureId: string | null }): Promise<BridgeResponse<T>>;
  replaceMaterial<T = unknown>(input: { token: string; materialId: string }): Promise<BridgeResponse<T>>;
  cancelUpload(token: string): Promise<void>;
  onUploadProgress(listener: (progress: UploadProgress) => void): () => void;
  /** Opens a course file or link in the computer's own program or browser. */
  openMaterial(role: "student" | "teacher", materialId: string): Promise<BridgeResponse<{ url: string }>>;
  pickVideos(multiple: boolean): Promise<PickedFile[]>;
  startLessonUploads(input: { courseId: string; videos: { token: string; title: string }[] }): Promise<BridgeResponse<{ lessons: { lessonId: string; title: string }[] }>>;
  replaceLessonVideo(input: { lessonId: string; courseId: string; title: string; token: string }): Promise<BridgeResponse<{ lessonId: string }>>;
  lessonUploads(): Promise<LessonUpload[]>;
  retryLessonUpload(lessonId?: string): Promise<LessonUpload[]>;
  cancelLessonUpload(lessonId: string): Promise<BridgeResponse<LessonUpload[]>>;
  onLessonUploads(listener: (items: LessonUpload[]) => void): () => void;
  transcribeAudio(audio: Uint8Array, mime?: string): Promise<BridgeResponse<{ text: string; mock?: boolean }>>;
}

/** One lesson video going out from this computer (kept by the desktop app). */
export interface LessonUpload {
  lessonId: string;
  courseId: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  sentBytes: number;
  state: "queued" | "uploading" | "finishing" | "done" | "paused" | "failed";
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
  percent: number;
  phase: "uploading" | "checking";
}

declare global {
  interface Window {
    /** Present only inside the EduPercept desktop app. */
    edupercept?: PortalBridge;
  }
}
