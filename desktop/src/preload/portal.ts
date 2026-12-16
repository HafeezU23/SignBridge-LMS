/** `window.edupercept` for the web portal: API calls go through the main process, which adds token + device signature. */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { PORTAL_CHANNELS, PORTAL_EVENTS } from "../shared/portalChannels";
import type { LessonUpload, PortalBridge, UploadProgress } from "../shared/bridge";

const bridge: PortalBridge = {
  isDesktop: true,
  info: () => ipcRenderer.invoke(PORTAL_CHANNELS.info),
  request: (method, path, body) => ipcRenderer.invoke(PORTAL_CHANNELS.request, method, path, body),
  me: () => ipcRenderer.invoke(PORTAL_CHANNELS.me),
  signOut: () => ipcRenderer.invoke(PORTAL_CHANNELS.signOut),
  pickFile: () => ipcRenderer.invoke(PORTAL_CHANNELS.pickFile),
  uploadMaterial: (input) => ipcRenderer.invoke(PORTAL_CHANNELS.uploadMaterial, input),
  replaceMaterial: (input) => ipcRenderer.invoke(PORTAL_CHANNELS.replaceMaterial, input),
  cancelUpload: (token) => ipcRenderer.invoke(PORTAL_CHANNELS.cancelUpload, token),
  onUploadProgress: (listener) => {
    const handler = (_e: IpcRendererEvent, progress: UploadProgress) => listener(progress);
    ipcRenderer.on(PORTAL_EVENTS.uploadProgress, handler);
    return () => ipcRenderer.removeListener(PORTAL_EVENTS.uploadProgress, handler);
  },
  openMaterial: (role, materialId) => ipcRenderer.invoke(PORTAL_CHANNELS.openMaterial, role, materialId),
  pickVideos: (multiple) => ipcRenderer.invoke(PORTAL_CHANNELS.pickVideos, multiple),
  startLessonUploads: (input) => ipcRenderer.invoke(PORTAL_CHANNELS.lessonUploadsStart, input),
  replaceLessonVideo: (input) => ipcRenderer.invoke(PORTAL_CHANNELS.lessonUploadReplace, input),
  lessonUploads: () => ipcRenderer.invoke(PORTAL_CHANNELS.lessonUploads),
  retryLessonUpload: (lessonId) => ipcRenderer.invoke(PORTAL_CHANNELS.lessonUploadRetry, lessonId),
  cancelLessonUpload: (lessonId) => ipcRenderer.invoke(PORTAL_CHANNELS.lessonUploadCancel, lessonId),
  onLessonUploads: (listener) => {
    const handler = (_e: IpcRendererEvent, items: LessonUpload[]) => listener(items);
    ipcRenderer.on(PORTAL_EVENTS.lessonUploads, handler);
    return () => ipcRenderer.removeListener(PORTAL_EVENTS.lessonUploads, handler);
  },
  transcribeAudio: (audio, mime) => ipcRenderer.invoke(PORTAL_CHANNELS.transcribeAudio, audio, mime),
};

contextBridge.exposeInMainWorld("edupercept", Object.freeze(bridge));
