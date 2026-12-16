/** Same rules as the backend (`identity/internal/validator/auth.validator.ts`); the backend still checks everything. */
export const MIN_PASSWORD = 10;

export const emailProblem = (email: string): string | undefined => {
  const v = email.trim();
  if (!v) return "Enter your email.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || v.length > 254) return "Enter a valid email address.";
  return undefined;
};

export const newPasswordProblem = (password: string, confirm: string): { password?: string; confirm?: string } => {
  if (password.length < MIN_PASSWORD) return { password: `Use at least ${MIN_PASSWORD} characters.` };
  if (password.length > 128) return { password: "Use at most 128 characters." };
  if (/^(.)\1*$/.test(password)) return { password: "Choose a password that is harder to guess." };
  if (password !== confirm) return { confirm: "The two passwords are not the same." };
  return {};
};

export const codeProblem = (code: string): string | undefined => (/^\d{6}$/.test(code) ? undefined : "Enter the 6-digit code from the email.");
