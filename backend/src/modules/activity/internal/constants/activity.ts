/**
 * Activity logs (SHARED `activity_logs` collection with HunarHubApp): same action names and the same
 * plain sentences (HunarHubApp `admin/logs.ts` SENTENCES), so both apps' rows read alike.
 */
export const ACTIVITY_KEEP_DAYS = 90;
/** Pakistan Standard Time is UTC+5 all year. */
export const PKT_OFFSET_MINUTES = 5 * 60;

export const ACTIVITY_WHO = ["all", "student", "teacher", "admin"] as const;
export const ACTIVITY_RANGES = ["all", "today", "7d", "30d"] as const;

export const SENTENCES: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.logout": "Signed out",
  "auth.login_failed": "Typed a wrong password",
  "auth.locked": "Was locked out after too many wrong passwords",
  "auth.new_device": "Confirmed a new computer",
  "auth.password_set": "Chose their own password at first sign-in",
  "auth.code_sent.reset": "Asked for a password reset code",
  "auth.password_reset": "Reset their password",
  "auth.refresh_reuse_detected": "Was signed out because an old sign-in token was used again",
  "account.password_changed": "Changed their password",
  "account.preferences_updated": "Changed their settings",
  "account.learning_needs_updated": "Changed their learning needs",
  "admin.user_warn": "Warned",
  "admin.user_suspend": "Suspended",
  "admin.user_restore": "Restored",
  "admin.user_delete": "Deleted the account of",
  "admin.user_credentials": "Changed the sign-in details of",
  "admin.user_create": "Made an account for",
  "admin.admin_created": "Added an admin",
  "admin.admin_suspend": "Suspended the admin",
  "admin.admin_restore": "Restored the admin",
  "admin.admin_permissions": "Changed the sections of admin",
  "admin.application_approved": "Approved the teacher application of",
  "admin.application_sent_back": "Sent back the teacher application of",
  "course.create": "Created a course",
  "course.update": "Edited a course",
  "course.delete": "Deleted a course",
  "course.enrol": "Added a student to a course",
  "course.unenrol": "Removed a student from a course",
  "course.join": "Joined a course",
  "certificate.issue": "Earned a certificate",
  "lecture.upload": "Uploaded a lesson",
  "lecture.publish": "Published a lesson",
  "lecture.delete": "Deleted a lesson",
  "lecture.complete": "Finished a lesson",
  "material.upload": "Uploaded a lesson file",
  "material.delete": "Deleted a lesson file",
  "support.contact": "Wrote to the Help Center",
  "support.reply": "Answered a Help Center message",
  "assistant.ask": "Asked the assistant",
  "settings.update": "Changed the platform settings",
  "email_account.create": "Added an email account",
  "email_account.update": "Edited the email account",
  "email_account.delete": "Deleted the email account",
  "email_account.enable": "Switched on the email account",
  "email_account.disable": "Switched off the email account",
  "email_account.make_main": "Chose the main email account",
  "email_account.test": "Sent a test email from",
  "email_template.create": "Created an email template",
  "email_template.update": "Edited the email template",
  "email_template.delete": "Deleted the email template",
  "email_template.use": "Started using the email template",
  "email_template.restore": "Restored the original text of the email template",
  "email_template.test": "Sent a test of the email template",
  "signs.pack_upload": "Uploaded a sign pack",
  "signs.pack_activate": "Switched the active sign pack",
  "signs.pack_delete": "Deleted a sign pack",
  "signs.record": "Recorded an avatar sign",
  "signs.withdraw": "Withdrew a recorded sign",
  "signs.complete_editing": "Completed gesture editing for a lesson",
  "signs.approve": "Approved a teacher sign recording",
  "signs.reject": "Rejected a teacher sign recording",
};

/** Actions logged on purpose but too noisy for the overview's "Recent activity". */
export const QUIET_ACTIONS = ["auth.login_failed"] as const;
