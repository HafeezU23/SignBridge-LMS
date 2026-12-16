"use client";

/**
 * Small rich-text editor for email bodies: a contentEditable box with labelled buttons.
 * It makes only the simple HTML email apps understand (paragraphs, bold, lists, links); the backend
 * cleans whatever arrives (sanitize-html) and refuses {{values}} the email cannot fill in.
 * (HunarHubApp used Quill 2, which has an open advisory; this keeps `npm audit` at 0.)
 */
import { Bold, Code, Heading2, Italic, Link2, List, ListOrdered, Underline } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Command = { label: string; icon: typeof Bold; run: () => void };

export function RichEmailEditor({ value, onChange, variables, error }: { value: string; onChange: (html: string) => void; variables: string[]; error?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(false);
  const [linking, setLinking] = useState(false);
  const [url, setUrl] = useState("https://");
  const saved = useRef<Range | null>(null);

  // Load outside HTML once (and when switching back from the source view); typing keeps the DOM.
  useEffect(() => {
    if (box.current && !source && box.current.innerHTML !== value) box.current.innerHTML = value;
  }, [source]);

  const sync = () => box.current && onChange(box.current.innerHTML);
  const exec = (cmd: string, arg?: string) => {
    box.current?.focus();
    document.execCommand(cmd, false, arg);
    sync();
  };
  const keepSelection = () => {
    const s = window.getSelection();
    saved.current = s && s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
  };
  const restoreSelection = () => {
    const s = window.getSelection();
    if (saved.current && s) {
      s.removeAllRanges();
      s.addRange(saved.current);
    }
  };

  const commands: Command[] = [
    { label: "Bold", icon: Bold, run: () => exec("bold") },
    { label: "Italic", icon: Italic, run: () => exec("italic") },
    { label: "Underline", icon: Underline, run: () => exec("underline") },
    { label: "Heading", icon: Heading2, run: () => exec("formatBlock", "<h2>") },
    { label: "Bulleted list", icon: List, run: () => exec("insertUnorderedList") },
    { label: "Numbered list", icon: ListOrdered, run: () => exec("insertOrderedList") },
    {
      label: "Link",
      icon: Link2,
      run: () => {
        keepSelection();
        setLinking(true);
      },
    },
  ];

  return (
    <div>
      <div className={`overflow-hidden rounded-md border bg-white ${error ? "border-danger" : "border-line"}`}>
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-1 border-b border-line-soft bg-panel/60 p-1.5">
          {commands.map(({ label, icon: Icon, run }) => (
            <button
              key={label}
              type="button"
              title={label}
              aria-label={label}
              disabled={source}
              onMouseDown={(e) => e.preventDefault()}
              onClick={run}
              className="flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-white hover:text-ink disabled:opacity-40"
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
          <button
            type="button"
            aria-pressed={source}
            onClick={() => {
              if (!source) sync();
              setSource((s) => !s);
            }}
            className={`flex h-8 items-center gap-1.5 rounded px-2 text-xs font-medium ${source ? "bg-brand text-white" : "text-muted hover:bg-white"}`}
          >
            <Code className="h-4 w-4" aria-hidden="true" />
            HTML
          </button>
        </div>
        {linking && (
          <div className="flex items-center gap-2 border-b border-line-soft p-2">
            <label className="text-xs font-medium" htmlFor="ep-link-url">
              Link address
            </label>
            <input id="ep-link-url" value={url} onChange={(e) => setUrl(e.target.value)} className="h-8 flex-1 rounded border border-line px-2 text-sm outline-none focus:border-brand" />
            <button
              type="button"
              className="h-8 rounded bg-brand px-3 text-xs font-medium text-white"
              onClick={() => {
                restoreSelection();
                if (/^(https?:\/\/|mailto:|\{\{)/.test(url)) exec("createLink", url);
                setLinking(false);
                setUrl("https://");
              }}
            >
              Add link
            </button>
            <button type="button" className="h-8 rounded px-2 text-xs" onClick={() => setLinking(false)}>
              Cancel
            </button>
          </div>
        )}
        {source ? (
          <textarea
            aria-label="Email HTML"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="block min-h-72 w-full p-4 font-mono text-xs outline-none"
            spellCheck={false}
          />
        ) : (
          <div
            ref={box}
            role="textbox"
            aria-multiline="true"
            aria-label="Email text"
            contentEditable
            suppressContentEditableWarning
            onInput={sync}
            onBlur={sync}
            className="email-body min-h-72 p-4 text-[15px] leading-relaxed outline-none"
          />
        )}
      </div>
      {error && <p className="mt-1.5 text-[13px] text-danger">{error}</p>}
      {variables.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs text-subtle">Values this email can fill in (click to add where the cursor is):</p>
          <div className="flex flex-wrap gap-1.5">
            {variables.map((v) => (
              <button
                key={v}
                type="button"
                disabled={source}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => exec("insertText", `{{${v}}}`)}
                className="rounded-full bg-brand-soft px-2.5 py-1 font-mono text-xs text-brand hover:bg-brand hover:text-white disabled:opacity-50"
              >
                {`{{${v}}}`}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
