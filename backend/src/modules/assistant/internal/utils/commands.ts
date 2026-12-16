/**
 * Assistant rules for EduPercept navigation, help, sign-out confirmation, and lesson video controls.
 */
import type { AssistantPage, AssistantReply, CourseInfo, LectureInfo, MediaCommand } from "../constants/assistant.js";

export const HELP_TEXT =
  "You can say: continue learning. My courses. Open a course by its name. Lesson 3. How much is left. " +
  "Go to settings, or any other section. When a lesson is open: play, pause, go back, forward, faster, slower, " +
  "captions on or off, full screen. And sign out. Say stop when you are done.";

const PAGE_WORDS: [RegExp, AssistantPage][] = [
  [/\b(dashboard|home( page)?|main page)\b/, "dashboard"],
  [/\b(manage( my)? courses|courses i teach)\b/, "manage-courses"],
  [/\b(calendar|schedule|timetable|upcoming events)\b/, "calendar"],
  [/\bmy students\b/, "students"],
  [/\bmy courses\b/, "my-courses"],
  [/\breports?\b/, "report"],
  [/\bcertificates?\b/, "certificates"],
  [/\b(help cent(er|re)|support)\b/, "help"],
  [/\b(settings|preferences)\b/, "settings"],
];

export const PAGE_LABEL: Record<AssistantPage, string> = {
  dashboard: "the dashboard",
  "my-courses": "My Courses",
  report: "Report",
  certificates: "Certificates",
  "manage-courses": "Courses",
  students: "Students",
  calendar: "the Calendar",
  help: "the Help Center",
  settings: "Settings",
};

const MEDIA_WORDS: [RegExp, MediaCommand, string][] = [
  [/\b(pause|stop the video|hold on|ruko|rok do)\b/, "pause", "Paused."],
  [/\b(restart|start over|from the (start|beginning))\b/, "restart", "Starting the lesson again from the beginning."],
  [/\b(rewind|go back|back \d+ seconds|pichhe|peeche)\b/, "rewind", "Going back 10 seconds."],
  [/\b(forward|skip ahead|aage)\b/, "forward", "Skipping forward 10 seconds."],
  [/\b(faster|speed up|increase (the )?speed)\b/, "faster", "Playing faster."],
  [/\b(slower|slow down|decrease (the )?speed)\b/, "slower", "Playing slower."],
  [/\b(full ?screen|maximi[sz]e)\b/, "fullscreen", "Switching full screen."],
];

/** Commands about EduPercept itself rather than course content. */
export function appCommand(t: string, here: { course?: CourseInfo; lecture?: LectureInfo }): AssistantReply | null {
  if (/^(hi|hello|hey|salam|assalam|aoa)\b/.test(t) && t.split(" ").length <= 4) {
    return { say: "Hello! What would you like to do? Say help to hear what I can do.", via: "rules" };
  }
  if (/^(thanks|thank you|shukriya|jazakallah)\b/.test(t)) return { say: "You are welcome.", via: "rules" };
  if (/\b(help|what can i say|what can you do|commands)\b/.test(t) && !/\bhelp cent(er|re)\b/.test(t)) {
    return { say: HELP_TEXT, via: "rules" };
  }
  if (/\b(sign out|sign me out|log ?out)\b/.test(t)) {
    return { say: "Do you want to sign out of EduPercept?", action: { type: "sign_out" }, via: "rules" };
  }

  const navVerb = /^(go( to)?|open|show( me)?|take me( to)?|kholo|dikhao)\b/.test(t);
  for (const [pattern, page] of PAGE_WORDS) {
    if (!pattern.test(t)) continue;
    const rest = t.replace(pattern, "").replace(/\b(the|page|section|please|go|to|open|show|me|take|kholo|dikhao)\b/g, "").trim();
    if (navVerb || !rest) return { say: `Opening ${PAGE_LABEL[page]}.`, action: { type: "go", page }, via: "rules" };
  }

  let media: [MediaCommand, string] | undefined;
  if (/\b(captions?|subtitles?)\b/.test(t)) {
    media = /\b(off|hide|band|stop)\b/.test(t) ? ["captions_off", "Captions off."] : ["captions_on", "Captions on."];
  } else {
    const found = MEDIA_WORDS.find(([pattern]) => pattern.test(t));
    if (found) media = [found[1], found[2]];
  }
  const playAlone = /^(play|resume|continue|start|chalao|chala do)( (it|the video|video|again|the lesson))?$/.test(t);
  if (playAlone && here.lecture && !media) media = ["play", "Playing."];
  if (media) {
    if (!here.lecture) return { say: "No lesson is open right now. Say continue learning, or a course name.", via: "rules" };
    if (!here.lecture.available) return { say: "The video for this lesson is not uploaded yet.", via: "rules" };
    return { say: media[1], action: { type: "media", command: media[0] }, via: "rules" };
  }
  return null;
}
