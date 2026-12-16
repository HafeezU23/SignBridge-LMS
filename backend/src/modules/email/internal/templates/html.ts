// Copied from HunarHubApp backend/packages/server/src/email/html.ts (cleaning, text version, placeholders).
import sanitizeHtml from "sanitize-html";

const ALLOWED_STYLES = {
  color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
  "background-color": [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
  "text-align": [/^(left|right|center|justify)$/],
  "font-size": [/^\d+(\.\d+)?(px|em|rem|%)$/],
  "font-weight": [/^(normal|bold|[1-9]00)$/],
  "font-style": [/^(normal|italic)$/],
  "text-decoration": [/^[a-z\s-]+$/],
  "white-space": [/^(normal|pre-wrap|pre-line)$/],
  "padding-left": [/^\d+(\.\d+)?(px|em|rem)$/],
};

export function cleanEmailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "span", "code", "pre", "hr"],
    allowedAttributes: { a: ["href", "target", "rel"], "*": ["style"] },
    allowedStyles: { "*": ALLOWED_STYLES },
    // {{appUrl}} style placeholders have no scheme, and sanitize-html keeps scheme-less links.
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: { a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener" }) },
  })
    // Quill 2 turns every space into &nbsp; (sanitize-html decodes it to U+00A0), which stops lines wrapping.
    .replace(/&nbsp;| /g, " ")
    .replace(/<p><br \/><\/p>/g, "<p>&nbsp;</p>")
    .trim();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

/** A readable plain-text copy: paragraphs and lines kept, links as "text (url)", list bullets. */
export function htmlToText(html: string): string {
  return html
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, (_, href: string, text: string) => {
      const label = text.replace(/<[^>]+>/g, "");
      return label && label !== href ? `${label} (${href})` : href;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/(p|h1|h2|h3|li|blockquote|pre|ul|ol)>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n----\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


export const placeholdersIn = (...texts: string[]) => [...new Set(texts.flatMap((t) => [...t.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!)))];
