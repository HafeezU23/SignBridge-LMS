"use client";

/**
 * One learner store: `/api/courses/student/learning` loaded once and shared by the dashboard and
 * My courses, so their numbers agree. Teachers enrol students (like Moodle): nothing here changes it.
 */
import { useEffect, useSyncExternalStore } from "react";
import { errorMessage } from "./api";
import { learningService } from "@/services/learningService";
import type { MyCourse } from "@/types/student";

type State = { data?: MyCourse[]; error: string; loading: boolean };
let state: State = { error: "", loading: false };
let started = false;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

export async function reloadLearning() {
  started = true;
  set({ loading: true });
  try {
    set({ data: await learningService.learning(), error: "", loading: false });
  } catch (e) {
    set({ error: errorMessage(e), loading: false });
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useLearning() {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    if (!started) void reloadLearning();
  }, []);
  return snapshot;
}

export const percentDone = (c: { lessonsDone: number; lessons: number }) => (c.lessons ? Math.round((c.lessonsDone / c.lessons) * 100) : 0);
