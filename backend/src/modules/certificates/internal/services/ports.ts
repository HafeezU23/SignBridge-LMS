export interface CertificatesCoursesPort {
  studentCompletionSummary(studentId: string): Promise<
    {
      courseId: string;
      courseTitle: string;
      teacherId: string;
      publishedCount: number;
      completedCount: number;
      completedAt: Date | null;
    }[]
  >;
}

export interface CertificatesPeoplePort {
  byIds(ids: string[]): Promise<{ id: string; name: string }[]>;
}

export interface CertificatesActivityPort {
  log(entry: { actorId?: string | null; action: string; targetType?: string; targetId?: string; meta?: Record<string, unknown> }): Promise<void>;
}

export interface CertificatesDeps {
  courses: CertificatesCoursesPort;
  people: CertificatesPeoplePort;
  activity?: CertificatesActivityPort;
}
