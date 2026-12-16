export interface CalendarCoursesPort {
  ownedCourse(teacherId: string, courseId: string): Promise<{ id: string; title: string } | null>;
  teacherCourseIds(teacherId: string): Promise<string[]>;
  studentCourseIds(studentId: string): Promise<string[]>;
  courseTitles(courseIds: string[]): Promise<{ id: string; title: string }[]>;
  enrolledStudentIds(courseId: string): Promise<string[]>;
}

export interface CalendarPeoplePort {
  byIds(ids: string[]): Promise<{ id: string; name: string }[]>;
  activeUserIdsByRoles(roles: ("student" | "teacher")[]): Promise<string[]>;
}

export interface CalendarNotificationsPort {
  notifyMany(userIds: string[], kind: "warning" | "suspended" | "restored" | "info", title: string, body?: string): Promise<void>;
}

export interface CalendarActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

export interface CalendarDeps {
  courses: CalendarCoursesPort;
  people: CalendarPeoplePort;
  notifications: CalendarNotificationsPort;
  activity?: CalendarActivityPort;
}

export interface CalendarActor {
  id: string;
  role: "student" | "teacher" | "admin";
}
