/** Escape user text before putting it in a RegExp (search boxes). */
export const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "ali.khan@gmail.com" -> "al*****@gmail.com" (shown on the "we sent a code to" screen) */
export const maskEmail = (email: string): string => {
  const [name = "", domain = ""] = email.split("@");
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${"*".repeat(Math.max(3, name.length - visible.length))}@${domain}`;
};
