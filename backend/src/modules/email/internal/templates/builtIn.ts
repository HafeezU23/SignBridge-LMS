// Copied from HunarHubApp backend/packages/server/src/email/defaults.ts (same built-in text in the shared database).
/**
 * The built-in text of every email type (EMAIL_TYPES in shared). The seed writes these into
 * email_templates, and "Restore the original" on a built-in template puts them back.
 * Plain <p> HTML, so the admin's editor (Quill) can open and change them.
 */
export interface DefaultTemplate {
  key: string;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  variables: string[];
}

export const DEFAULT_TEMPLATES: readonly DefaultTemplate[] = [
  {
    key: "otp",
    subject: "Your EduPercept code: {{code}}",
    bodyText:
      "Hello {{name}},\n\nYour EduPercept code is {{code}}. It expires in {{minutes}} minutes.\nIf you did not ask for it, ignore this email.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>Your EduPercept code is <strong>{{code}}</strong>. It expires in {{minutes}} minutes.</p><p>If you did not ask for it, ignore this email.</p>",
    variables: ["name", "code", "minutes"],
  },
  {
    key: "teacher_approved",
    subject: "Your EduPercept teacher account is approved",
    bodyText: "Hello {{name}},\n\nAn admin approved your teacher account. You can now create courses at {{appUrl}}.",
    bodyHtml:
      '<p>Hello {{name}},</p><p>An admin approved your teacher account. You can now <a href="{{appUrl}}">create courses</a>.</p>',
    variables: ["name", "appUrl"],
  },
  {
    key: "application_received",
    subject: "We received your EduPercept teacher application",
    bodyText:
      "Hello {{name}},\n\nThank you. An admin will review your application and documents. We will email you when it is approved, or if something needs to change.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>Thank you. An admin will review your application and documents. We will email you when it is approved, or if something needs to change.</p>",
    variables: ["name"],
  },
  {
    key: "application_changes_requested",
    subject: "Your EduPercept teacher application needs a change",
    bodyText:
      "Hello {{name}},\n\nAn admin reviewed your application and asked for a change:\n\n{{reason}}\n\nSign in at {{appUrl}}, update your application and send it again.",
    bodyHtml:
      '<p>Hello {{name}},</p><p>An admin reviewed your application and asked for a change:</p><blockquote>{{reason}}</blockquote><p><a href="{{appUrl}}">Sign in</a>, update your application and send it again.</p>',
    variables: ["name", "reason", "appUrl"],
  },
  {
    key: "account_warned",
    subject: "A warning on your EduPercept account",
    bodyText: "Hello {{name}},\n\nAn admin added a warning to your account:\n\n{{reason}}\n\nIf this continues, the account may be suspended.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>An admin added a warning to your account:</p><blockquote>{{reason}}</blockquote><p>If this continues, the account may be suspended.</p>",
    variables: ["name", "reason"],
  },
  {
    key: "account_suspended",
    subject: "Your EduPercept account is suspended",
    bodyText: "Hello {{name}},\n\nAn admin suspended your account, so you cannot sign in for now. The reason:\n\n{{reason}}\n\nReply to this email if you think this is a mistake.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>An admin suspended your account, so you cannot sign in for now. The reason:</p><blockquote>{{reason}}</blockquote><p>Reply to this email if you think this is a mistake.</p>",
    variables: ["name", "reason"],
  },
  {
    key: "account_restored",
    subject: "Your EduPercept account is active again",
    bodyText: "Hello {{name}},\n\nAn admin restored your account, so you can sign in again at {{appUrl}}.\n\nNote from the admin: {{reason}}",
    bodyHtml:
      '<p>Hello {{name}},</p><p>An admin restored your account, so you can <a href="{{appUrl}}">sign in</a> again.</p><p>Note from the admin: {{reason}}</p>',
    variables: ["name", "reason", "appUrl"],
  },
  {
    key: "credentials_changed",
    subject: "Your EduPercept sign-in details were changed",
    bodyText:
      "Hello {{name}},\n\nAn admin changed how you sign in to EduPercept. The reason:\n\n{{reason}}\n\nYour sign-in email is now: {{email}}\nYour courses, progress and settings are all kept.\n\nThe admin or your institution will give you your new password. When you sign in, the app asks you to confirm your email with a code we send to {{email}}.\n\nIf you did not ask for this, reply to this email at once.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>An admin changed how you sign in to EduPercept. The reason:</p><blockquote>{{reason}}</blockquote><p>Your sign-in email is now: <strong>{{email}}</strong><br>Your courses, progress and settings are all kept.</p><p>The admin or your institution will give you your new password. When you sign in, the app asks you to confirm your email with a code we send to {{email}}.</p><p>If you did not ask for this, reply to this email at once.</p>",
    variables: ["name", "email", "reason"],
  },
  {
    key: "account_deleted",
    subject: "Your EduPercept account was deleted",
    bodyText:
      "Hello {{name}},\n\nAn admin deleted your EduPercept account. The reason:\n\n{{reason}}\n\nYour sign-in, courses and progress have been removed. Reply to this email if you think this is a mistake.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>An admin deleted your EduPercept account. The reason:</p><blockquote>{{reason}}</blockquote><p>Your sign-in, courses and progress have been removed. Reply to this email if you think this is a mistake.</p>",
    variables: ["name", "reason"],
  },
  {
    key: "admin_added",
    subject: "You are now an EduPercept admin",
    bodyText:
      "Hello {{name}},\n\nYou were added as an admin on EduPercept. Sign in at {{loginUrl}} with this email. The super admin will give you your password.",
    bodyHtml:
      '<p>Hello {{name}},</p><p>You were added as an admin on EduPercept. <a href="{{loginUrl}}">Sign in</a> with this email. The super admin will give you your password.</p>',
    variables: ["name", "loginUrl"],
  },
  {
    key: "support_request",
    subject: "[EduPercept help {{reference}}] {{topic}}: {{subject}}",
    bodyText:
      "A new Help Center message.\n\nReference: {{reference}}\nFrom: {{name}} ({{role}}) <{{email}}>\nTopic: {{topic}}\nTitle: {{subject}}\n\n{{message}}\n\nReply to {{email}} and keep the reference in the subject.",
    bodyHtml:
      '<p>A new Help Center message.</p><p><strong>Reference:</strong> {{reference}}<br><strong>From:</strong> {{name}} ({{role}}) &lt;{{email}}&gt;<br><strong>Topic:</strong> {{topic}}<br><strong>Title:</strong> {{subject}}</p><p style="white-space:pre-wrap">{{message}}</p><p>Reply to {{email}} and keep the reference in the subject.</p>',
    variables: ["reference", "name", "role", "email", "topic", "subject", "message"],
  },
  {
    key: "support_received",
    subject: "We got your message ({{reference}})",
    bodyText:
      "Hello {{name}},\n\nThank you for writing to EduPercept. Our team got your message and will reply to this email address, usually within 2 working days.\n\nYour reference: {{reference}}\nTitle: {{subject}}\n\nIf you write to us again about this, please include the reference.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>Thank you for writing to EduPercept. Our team got your message and will reply to this email address, usually within 2 working days.</p><p><strong>Your reference:</strong> {{reference}}<br><strong>Title:</strong> {{subject}}</p><p>If you write to us again about this, please include the reference.</p>",
    variables: ["name", "reference", "subject"],
  },
  {
    key: "support_reply",
    subject: "Answer to your message ({{reference}})",
    bodyText:
      "Hello {{name}},\n\nThe EduPercept team answered your Help Center message \"{{subject}}\":\n\n{{reply}}\n\nYour reference: {{reference}}\nIf you need more help, write to us again from the Help Center in the app and include the reference.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>The EduPercept team answered your Help Center message <strong>{{subject}}</strong>:</p><blockquote>{{reply}}</blockquote><p><strong>Your reference:</strong> {{reference}}<br>If you need more help, write to us again from the Help Center in the app and include the reference.</p>",
    variables: ["name", "reference", "subject", "reply"],
  },
  {
    key: "password_changed",
    subject: "Your EduPercept password was changed",
    bodyText:
      'Hello {{name}},\n\nThe password of your EduPercept account was just changed from Settings in the app. Other computers were signed out.\n\nIf this was not you, reset your password now with "Forgot password" on the sign in screen, and write to us from the Help Center.',
    bodyHtml:
      "<p>Hello {{name}},</p><p>The password of your EduPercept account was just changed from Settings in the app. Other computers were signed out.</p><p>If this was not you, reset your password now with <strong>Forgot password</strong> on the sign in screen, and write to us from the Help Center.</p>",
    variables: ["name"],
  },
  {
    key: "admin_password_changed",
    subject: "Your EduPercept admin password was changed",
    bodyText:
      'Hello {{name}},\n\nThe password of your EduPercept admin account was just changed. Other devices were signed out.\n\nIf this was not you, reset your password now with "Forgot password" on the admin sign in page and tell the super admin.',
    bodyHtml:
      "<p>Hello {{name}},</p><p>The password of your EduPercept admin account was just changed. Other devices were signed out.</p><p>If this was not you, reset your password now with <strong>Forgot password</strong> on the admin sign in page and tell the super admin.</p>",
    variables: ["name"],
  },
  {
    key: "email_changed",
    subject: "Your EduPercept sign-in email was changed",
    bodyText:
      "Hello {{name}},\n\nThe sign-in email of your EduPercept admin account was changed to {{email}}. This address will no longer work for signing in. Other devices were signed out.\n\nIf this was not you, reply to this email at once.",
    bodyHtml:
      "<p>Hello {{name}},</p><p>The sign-in email of your EduPercept admin account was changed to <strong>{{email}}</strong>. This address will no longer work for signing in. Other devices were signed out.</p><p>If this was not you, reply to this email at once.</p>",
    variables: ["name", "email"],
  },
];

export const defaultTemplate = (key: string) => DEFAULT_TEMPLATES.find((t) => t.key === key);
