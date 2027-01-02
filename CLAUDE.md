# CLAUDE.md — EduPercept (web portals + desktop shell)

EduPercept is the web rebuild of **HunarHubApp** (`../HunarHubApp`): the SAME features, rebuilt in the
architecture of the owner's womens project (`D:\Coding\Internship\womens`, "our industry standard").
HunarHubApp is the source of truth for WHAT the product does; womens is the source of truth for HOW
code is laid out. HunarHubApp is never changed from here.

## Decisions (owner, 2026-12-10)

- **Same data**: MongoDB Atlas db `hunarhub` and R2 bucket `hunarhub` (only the product name changed).
  Existing collections keep their names and shapes, so HunarHubApp keeps working until replaced.
- **Students and teachers use the desktop app only.** Their portals are Next.js websites loaded inside
  ONE Electron app (`desktop/`), which opens the student or teacher portal by role (like Moodle).
  A normal browser gets "Download the app": no browser sign-in page exists.
- **Native in Electron, never on the web**: the sign-in screens (sign in, first password change,
  forgot password, new-device code) and the SSO client. Everything else is web.
- **SSO** = one-time code: native sign-in → API returns a random 256-bit code (stored hashed, 60 s,
  single use, PKCE-bound) → app exchanges code + PKCE verifier + device-key signature → short access
  token (10 min) + rotating refresh token, both bound to the device key. Tokens live ONLY in the
  Electron main process, saved with `safeStorage`; pages never see them. Main adds token + device
  signature to every API request.
- **One device at a time**: signing in on a different device needs an email OTP; the old device's
  sessions are revoked at once (it is signed out).
- **Admin portal** = normal website in any browser, own email + password sign-in, separate session.
- **Accounts like Moodle**: no self sign-up. Admin creates students and teachers with a default
  password; first sign-in forces "set your own password" (also after an admin reset). Users then
  use forgot / change password themselves. Teachers enrol existing students into their own courses;
  students do not self-join (Explore / join code dropped, owner "like Moodle").
- **No Google / Microsoft / OAuth sign-in.**
- Video security: AES-128 HLS (as HunarHubApp), screen-capture protection by the Electron shell,
  moving watermark (corners + drift), pause/blur on focus loss, play-session per person, 5-min links.
  Paid DRM: not now.
- Gestures: no Python at runtime. GestureTrainer exports sign packs (already in Atlas); the worker
  builds sign timelines; the portal draws the signer on a canvas (port of `SignFigure`).
- Uploads: browser/app → R2 multipart presigned (never through the API), 2 videos at a time, 1 video
  per lesson; worker encodes + encrypts + captions + signs + indexes; live status over socket.io.
- Speed matters (owner): lean queries (`.lean()`, projections, indexes), one aggregation per list,
  no N+1, pagination everywhere, small JSON.

## Layout

```
edupercept/
  backend/   Node.js + Express 5 modular monolith (womens-com-pk-backend layout)
  admin/     Next.js 16 admin portal (womens admin layout)
  student/   Next.js 16 student portal (womens shop layout), loaded only in desktop/
  teacher/   Next.js 16 teacher portal (womens vendor layout), loaded only in desktop/
  desktop/   Electron shell: native sign-in + SSO client, secure storage, uploads, capture block
```

### backend (copy womens exactly)
- `server.ts`, `src/app.ts` (composition root: the ONLY file importing `src/modules/*/index.ts`).
- `src/shared/` config, db, errors, http (asyncHandler, validate, rate limits, mongoSanitize,
  errorHandler), logger (pino), openapi (Swagger per portal), queue, worker, requestContext, sockets, utils.
- `src/modules/<name>/index.ts` (public `api`) + `internal/` {controller, http (routes + openapi),
  models, repository, services, validator, events, dto, constants}. Modules never import each other
  (injected apis); enforced by `.dependency-cruiser.cjs`.
- Modules: identity, courses, lessons, video, materials, signs, assistant, certificates, calendar,
  notifications, surveys, support, email, activity, reports, applications, upload, platform.
- Tests: jest (`jest/unit|integration|contract|architecture`), throwaway Atlas db.

### portals (copy womens frontends exactly)
- `src/{api (config, endpoints), app, components/<Domain>, config, lib, redux/features, services, types}`.
- Flow: `API → services/ → Redux (client state only) → components`. No fetch in pages/components.
- Student/teacher pages fetch in the browser through the desktop bridge (the Next server never holds a token).
- Design: EduPercept look (Lexend, brand `#0a46a8`), not the womens look.

## Rules (carried over from HunarHubApp)
- No deprecated npm packages; `npm audit` 0. zod 4, Express 5, Next 16, argon2id passwords (≥ 10 chars).
- Atlas + R2 only, no Docker, no "Coming soon" buttons, plain sentence-case copy, backend enforces every rule.
- No ESLint (v9 deprecated). Ports: backend 5000, admin 3001, student 3002, teacher 3003.

## Build order
1. Backend kernel + identity (SSO code, device key, one device, OTP, forced password change) ✓
2. Desktop shell (native sign-in, SSO, secure storage) + portal shells ✓
3. Admin portal (users, admins, emails, logs, overview) ✓ (platform settings move to phase 5)
4. Courses, enrolment, materials (teacher + student), admin courses + account delete ✓
5. Video upload, worker, encrypted playback, watermark, platform settings ✓
6. Captions, signs, document reader, OCR ✓
7. Calendar, notifications, surveys, support, certificates, report ✓
8. Assistant; Swagger complete; tests ✓

## Backend map (update when adding routes / modules)
- Run: `cd backend && npm run dev` (:5000), Swagger `/api/docs` (admin / student / teacher specs). `npm test` (jest,
  throwaway Atlas db `hunarhub_test_<time>`), `npm run typecheck`, `npm run arch:imports`, `npm run keys:jwt`.
- `src/app.ts` composition root; `server.ts` start. Shared kernel in `src/shared/*` (as womens). `src/shared/queue` (`shared_jobs`, `queue.enqueue(type, payload, {dedupeKey, runAt, maxAttempts})`, done jobs kept 30 days) + `src/shared/worker` (`registerJobHandler`, `PermanentJobError`, lease + heartbeat, 2 at a time, teachers take turns by `payload.teacherId`, `addDailyTask`); started in `server.ts` unless `RUN_WORKER=false`. No sockets: the portals poll every 4 s while a video is prepared.
- `modules/email`: HunarHubApp `smtp_profiles` + `email_templates` (shared), round robin + fail-over, .env SMTP, dev without
  account = logged. Api `sendTemplate` / `trySendTemplate`. Admin `/api/email/admin` (section `platform_settings`):
  `accounts` (GET ?q,page / POST), `accounts/:id` (GET, PATCH, DELETE), `accounts/:id/main|templates|test`; `templates`
  (GET, POST), `templates/preview`, `templates/:id` (GET, PATCH, DELETE), `templates/:id/use|restore|preview|test`.
  16 types (`constants/emailTypes.ts`), built-in text `templates/builtIn.ts` (copy of HunarHubApp), HTML cleaned with
  sanitize-html (`templates/html.ts`), unknown `{{values}}` refused, built-ins seeded in 3 round trips on first use.
- `modules/activity`: `activity_logs` (shared, 90-day TTL, HunarHubApp action names). Api `log` (fire and forget),
  `recent`, `signInsPerDay`. `/api/activity/admin` (GET ?who,range,from,to,q,page; PKT days) + `/admin/export` (CSV),
  section `activity_logs`. Names come from identity through the injected `people` port.
- `modules/reports`: `GET /api/reports/admin/overview` (any admin): account counts, learners' needs, sign-ins 14 days, recent 5.
- `modules/courses` (phase 4): shared collections `courses`, `enrollments`, `materials`, `lectures` (read only until phase 5),
  all `strict: false`. Like Moodle: NO catalog, join code, public flag, saving or leaving; a teacher enrols a student by
  email, a student sees only courses they are enrolled in. People come from identity through the `people` port (`lazyUserData`
  breaks the identity → courses cycle). Files go straight to R2 (`src/shared/storage/storage.ts`: presigned PUT/GET 15 min,
  size checked on confirm, memory double in tests; `MAX_MATERIAL_MB`), 18 file types, links, notes, for the course or a lesson.
  - `/api/courses/teacher`: `dashboard`, `courses` (GET, POST), `courses/:id` (GET, PATCH, DELETE), `courses/:id/students`
    (GET, POST {email}), `courses/:id/students/:studentId` (DELETE), `students`, `courses/:id/files|links|notes` (POST),
    `materials/:id` (PATCH, DELETE), `materials/:id/uploaded|cancel|replace|replaced` (POST), `materials/:id/open|read` (GET).
  - `/api/courses/student`: `learning` (my courses + progress), `report` (7d study time, 6-week lessons, per-course progress), `courses/:id` (enrolled only, else 404), `materials/:id/open|read`.
  - `/api/courses/admin` (section `user_management`): list (?q,page), `/:id` (lessons, files, students), `materials/:id/open`.
  - Document reader & OCR (phase 6): `courses.extract_document` (`unpdf` for PDFs, `mammoth` for `.docx`, UTF-8 for `.txt`)
    saves `materials/<id>/text.txt` in R2 and sets `audioStatus: "ready"`. Scanned PDFs (< 20 non-space chars) run Gemini OCR
    (`ocrPdf`, ≤ 14 MB) when `GEMINI_API_KEY` is set, else stay `needs_ocr` (daily `courses.requeue_ocr` retries when configured).
  - Codes: `STUDENT_NOT_FOUND`, `ALREADY_ENROLLED`, `FILE_TOO_LARGE`, `UPLOAD_MISSING`, `LESSON_NOT_FOUND`, `NOT_FOUND`.
  - `scripts/check-r2.ts`: real R2 PUT/GET/delete check. Email: empty `SMTP_SECURE` = TLS on port 465 (as HunarHubApp); a
    failed code email is a 503 `EMAIL_NOT_SENT` with a plain message.
- `modules/lessons` (phase 5–6, collection `lectures` + `transcripts` SHARED with HunarHubApp, same shape: `videoVersions`,
  `currentVersion`, `source`, `status` uploading → uploaded → encoding → extracting → transcribing → needs_review |
  generating_signs → ready | failed). Teacher uploads ORIGINALS as resumable multipart to `incoming/<id>/`; job
  `lessons.process_video` (`internal/events/videoJob.ts`, ffmpeg-static, one encode at a time) makes AES-128 HLS in
  `lectures/<id>/v<N>/`, key sealed with `VIDEO_KEY_MASTER_KEY`, deletes the original, then extracts mono 16 kHz mp3
  (`lectures/<id>/audio.mp3`), transcribes in 10-min chunks via Groq Whisper (or `MockSttProvider` when `GROQ_API_KEY` is unset),
  creates a `TranscriptModel` version, and triggers `signs.buildTimeline`. Soft delete → restore for `PURGE_AFTER_DAYS` (7) →
  daily purge; abandoned uploads removed after 3 days.
  - `/api/lessons/teacher`: `courses/:id/lessons` (GET {lessons, deleted, videoReady}), `courses/:id/lessons/uploads` (POST
    1-20 videos → draft lessons), `courses/:id/lessons/order`, `lessons/:id/upload` (GET missing part links),
    `lessons/:id/upload/complete|cancel`, `lessons/:id/source` (replace), `lessons/:id` (GET detail + captions, PATCH
    title/description/published/skipReview, DELETE), `lessons/:id/captions` (GET cues/VTT, PATCH segments → rebuilds signs),
    `lessons/:id/captions/approve` (POST), `lessons/:id/retry|restore`. Publishing a captioned lesson without review
    requires `skipReview: true` (else `409 CAPTIONS_NOT_REVIEWED`).
  - `/api/lessons/student`: `lessons/:id` (enrolled + published only; place, previous/next, `hasCaptions`, `hasSigns`),
    `lessons/:id/captions` (GET cues + WebVTT), `lessons/:id/progress` (`courses` api `saveProgress`: progress + study time per PKT day).
  - Both roles: `lessons/:id/play-session` (watermark text made here), `playlist.m3u8` (5-min part links, our key URI),
    `key?v=N` (16 bytes, logged, key-anomaly check). Codes: `FILE_TOO_LARGE`, `TOO_MANY_WAITING`, `VIDEO_NOT_SET_UP`,
    `UPLOAD_MISSING`, `NOT_READY`, `CAPTIONS_NOT_REVIEWED`, `NOT_FOUND`. Tests `jest/integration/lessons.test.ts`, `jest/integration/phase6.test.ts`.
  - `scripts/check-r2-video.ts`: real R2 multipart, resume, complete, download, part link, abort, clean-up.
- `modules/signs` (phase 6): shared `signs`, `sign_packs`, `sign_timelines` (`strict: false`). Builds timelines from transcripts
  (longest-phrase first: contributed → active pack → `letter a..z` fingerspelling → text-only) and imports `.signpack.gz` packs
  via `signs.import_pack` + `signs.build_timeline` jobs (`holistic-147-v1`, int16 LE base64).
  - `/api/signs/student/lessons/:id` & `/api/signs/teacher/lessons/:id`: timeline items + base64 motion tracks.
  - `/api/signs/admin/packs` (section `sign_library`): GET list, POST raw `.signpack.gz` (≤ 60 MB), POST `use-none`,
    POST `:id/activate` (rebuilds all lesson timelines), DELETE `:id` (inactive only).
- `modules/platform` (phase 5–6): shared `settings` collection; `/api/platform/admin` (section `platform_settings`):
  `settings` (GET {settings, system checks incl. `groqStt`/`geminiOcr`, job counts}, PATCH maxUploadMB 10-5000 / maxMaterialMB 1-500),
  `jobs` (?status,page), `jobs/:id/retry` (failed only; dispatches to lessons, courses, signs). Lessons, courses, and signs read limits/activeSignPack through injected ports.
- `modules/notifications` (phase 7): `notifications` (SHARED), bell notices (`GET /api/notifications/me`, `POST /api/notifications/me/read`); public API `notify`/`notifyMany`.
- `modules/calendar` (phase 7): `calendar_events` (SHARED); `/api/calendar/{student,teacher}` (own reminders, course events, admin announcements; future shared notify/cancel notify) and `/api/calendar/admin` (section `calendar`, `everyone`/`students`/`teachers` + read-only course view).
- `modules/surveys` (phase 7): `surveys` + `survey_responses` (SHARED); `/api/surveys/teacher` (`pending`, `/:id/submit` once) and `/api/surveys/admin` (section `surveys`, draft builder, publish/close/delete, aggregated `/results`, paged `/responses`, `/export` CSV).
- `modules/support` (phase 7): `support_requests` (SHARED); `/api/support/{contact,my}` (`EP-H-XXXXXX`, emails `SUPPORT_EMAIL` + `support_received` confirmation) and `/api/support/admin` (section `support_requests`, list/read/reply with email + bell notice/status open|closed).
- `modules/certificates` (phase 7): `certificates` (SHARED); `GET /api/certificates/student` (auto-issues `EP-XXXX-XXXX` on full published completion) + public unauthenticated `GET /api/certificates/verify/:code` JSON and `GET /verify` / `GET /verify/:code` HTML.
- `modules/assistant` (phase 8): `material_chunks` (SHARED); `/api/assistant` (`POST /ask`, `POST /transcribe`, `POST /speak` → 204 fallback; students & teachers). Rules-first + Gemini/Groq tool-calling agent (`GROQ_CHAT_MODEL`, `GEMINI_EMBED_MODEL` vector search + regex fallback; inline indexing hooks from `courses` & `lessons`, plus `assistant.index_material`/`assistant.index_captions` job handlers). Swagger OpenAPI 3.0.3 (`shared/openapi`, unwraps Zod 4 `.catch()`) covers all `/api/*` + `/health` (`jest/contract/openapi.test.ts`).
- `modules/signs` (phase 6 + PSL teacher sign capture): `signs` (`teacher:<teacherId>` -> `contributed` -> active `psl-model-v1` pack -> `letter a..z` fingerspell), `sign_packs`, `sign_timelines`, and `sign_contributions` (`holistic-147-v1` raw movement clips converted locally via `@mediapipe/tasks-vision` WASM; zero camera video saved or transmitted). `/api/signs/teacher/{lessons/:id, lessons/:id/complete-editing, recordings, needed}` + `/api/signs/admin/{packs/*, recordings, recordings/export (.signpack.gz for GestureTrainer import_lms.py), recordings/:id/review}`.
  - Sign speed: `utils/pacing.ts` (`paceSlots`): a sign fills the time until the next word (max 1.35x its recorded length), runs up to
    0.8 s (at most 2 s) behind the voice instead of rushing, shares speed-ups evenly, drops helper words first. Stored timelines change only on a rebuild
    (switch the pack on again in `/signs`). `signs.fps` of a teacher recording = its real length after resampling (`resampledFps`).
- `src/shared/db/paging.ts`: `aggregatePage` (one `$facet`, 10 a page), `searchStage` (every word, escaped), `csvCell`.
- `modules/identity`: collections `users` + `otps` (SHARED with HunarHubApp, same fields/hash formats),
  `identity_sessions`, `identity_devices` (one per user), `identity_sign_in_tickets`, `identity_dpop_jtis`.
  - Tokens: ES256 JWT per portal (`APP_*` desktop, `ADMIN_*` website), 10 min, `cnf.jkt` = device/browser key;
    every request `Authorization: DPoP <token>` + `DPoP` proof (`utils/dpop.ts`, jti single use). Bearer is refused.
  - `/api/identity/auth` (desktop app): `sign-in` → `{next: device_code|set_password|code}`, `sign-in/verify-code`,
    `sign-in/resend-code`, `sign-in/new-password`, `token` (code + PKCE verifier → tokens, makes this THE device,
    revokes other app sessions), `refresh` (rotating, reuse = family revoked), `sign-out`, `GET me`,
    `password/forgot|reset|change`.
  - `/api/identity/admin/auth` (website): `sign-in` (refresh = HttpOnly cookie `ep_admin_refresh`), `refresh`,
    `sign-out`, `GET me`, `password/forgot|reset|change`.
  - `/api/identity/admin` (`adminManage.routes.ts`): `users` (GET ?role,status,q,page / POST = ready account, default
    password, `mustChangePassword`), `users/:id` (GET), `users/:id/moderate` (warn|suspend|restore + email),
    `users/:id/credentials` (new email and/or default password, signs out, removes the device); section `user_management`.
    Super admin only: `admins` (GET, POST), `admins/:id` (permissions|suspend|restore).
  - Auth reads (proof jti + session + account) run in parallel: one database round trip per signed-in request.
  - `users/:id/delete` (section `user_management`, typed email + reason): emails `account_deleted`, then courses
    `removeUserData` (teacher: their courses with everything; student: enrolments, certificates revoked), notifications,
    sessions, device, OTPs, the user. `GET users/:id` has `owns` (courses / enrolments) for the dialog.
  - Codes for the portals: `WRONG_CREDENTIALS`, `ACCOUNT_LOCKED`, `ACCOUNT_SUSPENDED`, `USE_ADMIN_WEBSITE`,
    `USE_DESKTOP_APP`, `CODE_INVALID|EXPIRED|TOO_MANY_ATTEMPTS`, `SIGN_IN_EXPIRED`, `DEVICE_MISMATCH`,
    `CODE_USED_OR_EXPIRED`, `SESSION_REVOKED`, `SESSION_ENDED`, `TOKEN_EXPIRED`, `DPOP_*`.

## Desktop map (`desktop/`, Electron 45 + electron-vite; `npm run dev`, `npm run build`, `npm run test:sso`)
- Flow: start → `authClient.restore()` (saved refresh token) → portal window; else native sign-in window → SSO → portal
  window (`CONFIG.portals[user.role]`, from `desktop/.env`: `EDUPERCEPT_API_URL`, `STUDENT_PORTAL_URL`, `TEACHER_PORTAL_URL`).
- `src/main/`: `index.ts` (windows, lock-down, IPC with sender checks, permissions, single instance,
  `setContentProtection(true)` on the portal window, session end → back to sign-in with a notice), `deviceKey.ts`
  (P-256 key, DPoP proofs, node:crypto), `http.ts` (adds proof + `Authorization: DPoP`, fixes a wrong PC clock once),
  `authClient.ts` (PKCE, ticket, one-time code → tokens; access token in memory, refresh token in `session.bin`; one
  refresh at a time; SESSION_REVOKED → `signed_out_elsewhere`), `secureFile.ts` (safeStorage async, DPAPI),
  `portalGuard.ts` (portal may call `/api/*` except sign-in/token/refresh/forgot/reset and admin paths), `config.ts`.
- Bridges (`src/shared/bridge.ts` types; channel names in `authChannels.ts` / `portalChannels.ts` so each sandboxed
  preload is one file): `window.epAuth` (native screens: notice, signIn, verifyCode, resendCode, newPassword, cancel,
  forgotPassword, resetPassword, appInfo) and `window.edupercept` (portal: isDesktop, info, request, me, signOut).
- Native screens `src/renderer/src/screens/`: SignIn, VerifyDevice, NewPassword, ForgotPassword (UI kit + AuthLayout
  copied from HunarHubApp lms).
- Course files (phase 4): `src/main/uploads.ts` (`pickFile` → one-time token, the page never sees a path; streamed PUT to
  `*.r2.cloudflarestorage.com` only, progress event `uploadProgress`, stop = abort + API cancel), `openMaterial` (signed link →
  `shell.openExternal`, http/https only). Portal bridge adds pickFile, uploadMaterial, replaceMaterial, cancelUpload,
  openMaterial, onUploadProgress.
- Lesson videos (phase 5): `src/main/lessonUploads.ts` (HunarHubApp port: pickVideos → tokens; draft lessons via API;
  2 parallel, parts streamed from disk to R2 only, 4 tries a part, `userData/lesson-uploads.json` per person → "paused" after
  a restart, moved file = failed; close-window warning in `index.ts`). `src/main/media.ts`: `epmedia://` registered
  privileged before ready, answered in the portal session: `epmedia://api/<playlist|key path>` → `authedRaw` (DPoP),
  playlist part links → `epmedia://seg/<base64url>` fetched only from `*.r2.cloudflarestorage.com`. `portalGuard` blocks
  playlist/key/upload paths from page requests. Channels pickVideos, lessonUploadsStart, lessonUploadReplace,
  lessonUploads, lessonUploadRetry, lessonUploadCancel; event `lessonUploads`.
- Voice assistant (phase 8): `http.postRaw` + `authClient.authedPostRaw` + `portal.ts` `transcribeAudio` IPC sends WebM/OGG/WAV/MP4 clips (≤ 3 MB) to `/api/assistant/transcribe` with DPoP auth.
- `scripts/ssoClientCheck.ts`: the real client against the real backend in-process on a throwaway Atlas db (36 checks).

## Admin map (`admin/` :3001, normal browser; `npm run dev|build|typecheck`)
- `.env.local`: `PORT=3001`, `NEXT_PUBLIC_API_URL` (also in CSP `connect-src`). No secrets.
- `lib/dpop.ts` (copy of womens: non-extractable WebCrypto key in IndexedDB), `lib/api.ts` (womens pattern: access token in
  memory, refresh cookie `ep_admin_refresh`, one refresh across tabs with `navigator.locks`, page load refreshes once,
  `ensureSession`), `lib/useApi.ts`, `lib/useQueryState.ts` (list filters in the URL), `services/{authService,adminService}.ts`.
- `config/site.ts`: `NAV_GROUPS` with the section each needs (`canUse`), `ADMIN_SECTIONS`, `NEED_LABELS`.
- `components/Layout/AdminShell.tsx` (dark sidebar by section, top bar, redirects to /login), `components/common/kit.tsx`
  (fields, native `<dialog>`, badges, SearchBox, Pagination, Tabs, `pkt`, `makePassword`), `ui.tsx` (from the portals).
- Pages: `/login`, `/forgot-password`, `/` overview, `/users` (tabs, add with generated password + hand-over panel,
  details dialog: warn/suspend/restore, sign-in details), `/admins` (super), `/activity` (who/range/dates/search, grouped
  by PKT day, CSV), `/courses` + `/courses/[id]` (read only: files with Open, lessons, students; section `user_management`),
  users dialog "Delete account" (shows what goes with it, typed email + reason), `/emails` (account cards: test, main, on/off, delete), `/emails/accounts/new|[id]`, `/emails/templates`,
  `/emails/templates/new?type=|[id]` (`RichEmailEditor.tsx` = contentEditable, no Quill, so `npm audit` stays 0; sandboxed
  preview; test send), `/signs` (Sign library: upload `.signpack.gz`, activate/deactivate, delete inactive; section `sign_library`),
  `/signs/review` (Sign review: side-by-side avatar player `SignPlayer`, approve/reject teacher recordings with teacher bell notice, export `.signpack.gz` for PSL retraining; section `sign_review`),
  `/platform` (upload limits, system checks incl. Groq STT & Gemini OCR, processing jobs with retry; section `platform_settings`),
  `/calendar` (announcements & all-events view; section `calendar`), `/surveys` (builder, publish/close, results, responses, CSV export; section `surveys`), `/support` (Help Center inbox, replies, close/reopen; section `support_requests`),
  `/profile` (change password).

## Portals map (`student/` :3002, `teacher/` :3003; `npm run dev|build|typecheck`)
- Same shell in both (only `config/site.ts` PORTAL_ROLE/NAV, `.env.local` PORT, Welcome differ).
- `lib/api.ts` = `window.edupercept.request` (no bridge → `NOT_DESKTOP`); `services/authService.ts`; `redux/features/userSlice.ts`
  (`restoreSession`: browser → `DesktopOnly` page, wrong role → message); `components/Layout/AppShell.tsx` (sidebar from
  `NAV`, top bar with `NotificationBell`, Voice/Assistant buttons (`AssistantPanel.tsx` + `Ctrl+Space` + `speech.ts` VAD capture), sign out); `LessonPlayer` listens to `edupercept:media` voice/chat controls; pages `/` (Welcome), `/calendar` (Calendar grid + reminders/course events), `/help` (Help Center contact + reply history), `/settings` (change password). CSP etc. in `next.config.ts`.
- Shared in both: `components/Video/LessonPlayer.tsx` (hls.js on `epmedia://`, own full screen so the watermark stays, pause +
  blur on leaving the window, no download/PiP) + `WatermarkTicker.tsx` (server text, moving strip + faint mark, tamper check
  pauses); CSP allows `epmedia:` in media/connect. `components/common/kit.tsx`, `types/courses.ts`, `lib/courses.ts` (labels, sizes), `lib/useApi.ts`.
- Signer (same files in both, keep them identical): `lib/signAvatar.ts` (landmarks → bones; keeps hands in front of the body, stops hands passing
  through each other, smoothed over frames) + `lib/signClarity.ts` (line around every finger, a tone per hand, dark top). `SignFigure.tsx` follows the video's real
  speed (0.5x-2x) and glides between signs.
- Teacher: `services/teachingService.ts`; pages `/courses` (cards + new), `/courses/[id]` (About / Files / Students tabs,
  `CourseFiles.tsx` upload with progress + stop, replace, link, note, edit, delete; `CourseLessons.tsx` Lessons tab: add many videos, progress rows,
  resume/stop/try again, watch, publish/hide, edit, reorder, replace, delete + bring back, link to `/lessons/[id]`; `services/lessonsService.ts`;
  `LessonEditor.tsx` at `/lessons/[id]`: 4-step pipeline, video + `SignWindow`, line-by-line caption editor with seek timestamps,
  `SignRecorderDialog.tsx` (`@mediapipe/tasks-vision` local WASM/model landmark capture with immediate camera shutdown & avatar-only preview) + "Lesson gestures" panel + "Complete gesture editing",
  approve/save/publish with `skipReview`, details; `CourseStudents.tsx` add by email,
  remove; delete course by typing its name), `/students` (all students across courses). Dashboard = course/student stats; `SurveyGate` prompts/blocks on pending teacher surveys.
- Student: `services/learningService.ts`, `lib/learning.ts` (one store for dashboard + My courses); pages `/courses`,
  `/courses/[id]` (about, lessons → `/lessons/[id]`, course/lesson files, notes read in a dialog, **Listen** → `DocumentReader.tsx`
  using `lib/speech.ts` with sentence highlighting & Space/Arrow keys), `/lessons/[id]`
  (player + `SignWindow` + `CaptionPanel` below, fullscreen `CaptionOverlay` + draggable `FloatingWindow`, Captions/Signs toggles,
  place saved every 15 s / pause / end, finished badge, previous / next), `/report` (7d minutes chart, 6-week lessons, per-course progress), `/certificates` (earned certificates + printable `.print-area` + in-progress). No Explore / Saved / join (Moodle rule).

## Progress
| Area | Status |
|---|---|
| Plan | Approved 2026-12-10 |
| Backend kernel + email (send) + identity (SSO, device key, one device, OTP, first password, admin sign-in) | Done 2026-12-10. 11 HTTP tests pass on Atlas (`jest/integration/identity.sso.test.ts`), typecheck + dependency rules clean, `npm audit` 0, booted on the real db. Not done: activity logging of sign-ins (activity module, phase 3); HunarHubApp's admin "Add user" does not set `mustChangePassword` yet (the new admin portal will) |
| Desktop shell + student/teacher portal shells | Done 2026-12-10. SSO client checked against the real backend on Atlas (34/34, `npm run test:sso`): steps, one device at a time, copied token refused, restart restore, reset, admin refused, portal path guard. Desktop typecheck + build clean (each preload one file), both portals build, `npm audit` 0 in all three. Electron started against the running API without errors; a browser sees only "Open EduPercept in the desktop app". Not checked by eye: the sign-in window and portal window in Electron (screens not looked at); no installer/packaging yet |
| Admin portal + backend activity / reports / admin users / admins / email admin | Done 2026-12-10. 13 new HTTP tests on Atlas (`jest/integration/admin.portal.test.ts`; 24/24 with SSO), SSO client 34/34, typecheck + dependency rules clean, `npm audit` 0 (backend, admin). Checked in a browser against a throwaway db: sign-in, reload keeps the session (cookie refresh), overview, add student, suspend (email failure reported honestly), activity, admins, templates list + editor + preview, add-account form, sign-out. Jest maps `htmlparser2` to the dual 10.x build (`htmlparser2-cjs` dev alias) because Jest on Node < 24.9 cannot load ESM-only 12.x. Not done: account delete (phase 4, cascades courses), platform settings (phase 5); refresh still costs ~1 s (several Atlas round trips) |
| Courses, enrolment, materials + admin courses + account delete | Done 2026-12-10. Teacher-only enrolment (no catalog / code / saving). 33/33 backend tests on Atlas (courses 9, memory storage), real R2 check, SSO client 36/36, typecheck + dependency rules clean, all portals + desktop build, `npm audit` 0 everywhere. Admin courses + delete checked in the browser on a throwaway db; teacher/student pages NOT checked by eye (they only run inside Electron). Gmail sending fixed (port 465 TLS) and checked |
| Video upload, worker, encrypted playback, watermark, platform settings | Done 2026-12-10. 42/42 backend tests on Atlas (lessons 9: batch rules, multipart resume, cancel, publish before ready, real ffmpeg encode, enrolled-only playback with the key decrypting a part, progress, delete/restore/purge, platform settings + jobs). Real R2 multipart check (`scripts/check-r2-video.ts`). Playlist rewrite + guard checked. SSO client 36/36, typecheck + dependency rules clean, all portals + desktop build, `npm audit` 0 everywhere (hls.js 1.7, ffmpeg-static 5.3). Checked end to end 2026-12-11 in the real Electron app (Playwright `_electron`, throwaway db, real R2, cleaned after): teacher adds 2 videos (46 MB in 2 parts + small), closes the app mid-upload → "paused" → Resume uploads → worker encodes → Watch (encrypted HLS via `epmedia://`, watermark strip + faint mark) → publish, rename, reorder (kept after reload), delete + bring back; student plays the lesson, hiding the watermark pauses it, place saved and resumed after reload, Next/Previous, Finished badge + "1 of 2 finished", key path refused from the page, teacher path 403; admin `/platform` limits saved + system checks + jobs list. Two bugs found and fixed: (1) `verifyAuth` turned ANY error (an Atlas blip) into 401 `INVALID_TOKEN`, so the desktop app signed people out: now only real 401/403 token errors, others are 500 (`jest/unit/authMiddleware.test.ts`); (2) after an encode the lesson briefly showed "New video being prepared": the upload is marked `encoded` in the same write as the version switch. 44/44 backend tests. Not checked: failed-job "Try again" in the admin UI (API test only), installer. Live status = polling, not sockets |
| Captions, signs, document reader, OCR | Done 2026-12-11. Backend: `modules/lessons` audio extraction + Groq/mock STT + `transcripts` + teacher caption editor/approval/publish gate; new `modules/signs` (`signs`, `sign_packs`, `sign_timelines`, `.signpack.gz` import + timeline builder with contributed/library/fingerspell); `modules/courses` `courses.extract_document` (`unpdf`, `mammoth`, UTF-8, Gemini OCR `ocrPdf`, daily `requeue_ocr`, `/materials/:id/read`); `modules/platform` `activeSignPack` + `groqStt`/`geminiOcr` checks. 59/59 backend tests pass across 9 Jest suites (new unit suites `captions`, `reading`, `signTrack`, and integration `phase6.test.ts` on Atlas + memory storage with mocked OCR/STT), `tsc --noEmit` clean, `depcruise` 0 violations (176 modules), `npm audit` 0. Student (`CaptionPanel`, `SignWindow`/`SignFigure`, `FloatingWindow`, `DocumentReader`), Teacher (`LessonEditor` `/lessons/[id]`, caption editor, `SignWindow`), and Admin (`/signs` pack manager, `/platform` checks) all pass `tsc --noEmit`, `next build`, and `npm audit` 0. Not checked by eye in Electron UI yet |
| Calendar, notifications, surveys, support, certificates, report | Done 2026-12-11. Backend: new modules `notifications`, `calendar`, `surveys`, `support`, `certificates` (plus public `/verify` & `/api/certificates/verify/:code`), `supportEmail` config, `identity` & `courses` (`studentReport` + calendar/certificate ports). 70/70 backend tests pass across 11 Jest suites (`jest/unit/phase7.test.ts` + `jest/integration/phase7.test.ts` on Atlas alongside Phases 1–6), `tsc --noEmit` clean, `depcruise` 0 violations (207 modules, 597 dependencies), `npm audit` 0. Student (`/calendar`, `/report`, `/certificates` + `@media print`, `/help`, `NotificationBell`), Teacher (`/calendar`, `/help`, `NotificationBell`, `SurveyGate`), and Admin (`/calendar`, `/surveys`, `/support`) all pass `tsc --noEmit`, `next build`, and `npm audit` 0. Not checked by eye in Electron UI yet |
| Assistant, Swagger complete, final tests | Done 2026-12-13. Backend: new `modules/assistant` (rules + Gemini/Groq tool agent + Whisper transcription + `material_chunks` search/indexing + read-only ports from `courses`/`lessons`/`calendar`/`surveys`/`activity`), OpenAPI `docRoute` Zod 4 `.catch()` unwrapping & complete route coverage (`/health` + `/api/*`, verified in `jest/contract/openapi.test.ts`), `jest/unit/phase8.test.ts`, and `jest/integration/phase8.test.ts`. **14/14 Jest suites (80/80 tests) pass**, `tsc --noEmit` 0, `depcruise` 0 violations (221 modules, 652 dependencies), `npm audit` 0. Desktop (`transcribeAudio` IPC bridge), Student (`AssistantPanel`, `speech.ts` VAD, `assistantContext.ts`, `AppShell` DocumentReader/navigation/Ctrl+Space, `LessonPlayer` `edupercept:media`), Teacher (`AssistantPanel`, `speech.ts` VAD, `AppShell`, `LessonPlayer` `edupercept:media`), and Admin all pass `tsc --noEmit`, build (`electron-vite` / `next build`), and `npm audit` 0 |
