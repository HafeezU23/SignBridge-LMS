/** Every backend path the admin website calls. */
export const ENDPOINTS = {
  auth: {
    signIn: "/api/identity/admin/auth/sign-in",
    refresh: "/api/identity/admin/auth/refresh",
    signOut: "/api/identity/admin/auth/sign-out",
    me: "/api/identity/admin/auth/me",
    forgot: "/api/identity/admin/auth/password/forgot",
    reset: "/api/identity/admin/auth/password/reset",
    change: "/api/identity/admin/auth/password/change",
  },
  users: "/api/identity/admin/users",
  courses: "/api/courses/admin",
  admins: "/api/identity/admin/admins",
  activity: "/api/activity/admin",
  activityExport: "/api/activity/admin/export",
  overview: "/api/reports/admin/overview",
  platform: {
    settings: "/api/platform/admin/settings",
    jobs: "/api/platform/admin/jobs",
  },
  email: {
    accounts: "/api/email/admin/accounts",
    templates: "/api/email/admin/templates",
  },
  signs: {
    packs: "/api/signs/admin/packs",
    useNone: "/api/signs/admin/packs/use-none",
    recordings: "/api/signs/admin/recordings",
    exportRecordings: "/api/signs/admin/recordings/export",
  },
  calendar: "/api/calendar/admin",
  surveys: "/api/surveys/admin",
  support: "/api/support/admin",
} as const;
