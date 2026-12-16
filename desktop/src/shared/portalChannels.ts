/** IPC names of the portal bridge (`window.edupercept`). */
export const PORTAL_CHANNELS = {
  request: "portal:request",
  me: "portal:me",
  signOut: "portal:sign-out",
  info: "portal:info",
  pickFile: "portal:pick-file",
  uploadMaterial: "portal:upload-material",
  replaceMaterial: "portal:replace-material",
  cancelUpload: "portal:cancel-upload",
  openMaterial: "portal:open-material",
  pickVideos: "portal:pick-videos",
  lessonUploadsStart: "portal:lesson-uploads-start",
  lessonUploadReplace: "portal:lesson-upload-replace",
  lessonUploads: "portal:lesson-uploads",
  lessonUploadRetry: "portal:lesson-upload-retry",
  lessonUploadCancel: "portal:lesson-upload-cancel",
  transcribeAudio: "portal:transcribe-audio",
} as const;

/** Events the main process sends to the portal. */
export const PORTAL_EVENTS = {
  uploadProgress: "portal:upload-progress",
  lessonUploads: "portal:lesson-uploads-changed",
} as const;
