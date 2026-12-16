/** What the courses module needs from other modules (injected by src/app.ts; modules never import each other). */
export interface CoursePerson {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface CoursesPeoplePort {
  byIds(ids: string[]): Promise<CoursePerson[]>;
  /** An active student account with this email, for "add a student". */
  activeStudentByEmail(email: string): Promise<{ id: string; name: string } | null>;
  /** A deleted course leaves nobody's "Saved" list pointing at it. */
  unsaveEverywhere(courseId: string): Promise<void>;
}

export interface CoursesActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

export interface CoursesDeps {
  people: CoursesPeoplePort;
  activity?: CoursesActivityPort;
  settings?: { maxMaterialMB(): Promise<number> };
  assistant?: { indexMaterial(materialId: string): Promise<void> };
}
