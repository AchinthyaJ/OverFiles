import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import {
  Add01Icon,
  FloppyDiskIcon,
  MinusSignIcon,
  Search01Icon,
  Share01Icon,
  TextIcon,
} from "@/lib/icons";
import { api, formatBytes, getParentPath } from "@/lib/ipc";
import { toast } from "@/components/static-ui/glass-toast";
import type { FileEntry } from "@/types/explorer";

interface TextEditorProps {
  entry: FileEntry;
  onSaved?: (updated: FileEntry) => void;
}

export function TextEditor({ entry, onSaved }: TextEditorProps) {
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [lossy, setLossy] = useState(false);
  const [saving, setSaving] = useState(false);

  const [wordWrap, setWordWrap] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [fontSize, setFontSize] = useState(13);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });

  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [matchCursor, setMatchCursor] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .readTextFile(entry.path)
      .then((res) => {
        if (cancelled) return;
        setContent(res.content);
        setSavedContent(res.content);
        setReadOnly(res.isReadOnly);
        setLossy(res.lossy);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entry.path]);

  const dirty = content !== savedContent;
  const lineCount = useMemo(() => content.split("\n").length, [content]);

  const matches = useMemo(() => {
    if (!findOpen || !findQuery) return [] as number[];
    const lowerText = content.toLowerCase();
    const lowerQ = findQuery.toLowerCase();
    const idxs: number[] = [];
    let pos = 0;
    while (idxs.length < 5000) {
      const found = lowerText.indexOf(lowerQ, pos);
      if (found < 0) break;
      idxs.push(found);
      pos = found + Math.max(1, lowerQ.length);
    }
    return idxs;
  }, [content, findOpen, findQuery]);

  const jumpToMatch = useCallback(
    (index: number) => {
      if (matches.length === 0 || !textareaRef.current) return;
      const wrapped = ((index % matches.length) + matches.length) % matches.length;
      setMatchCursor(wrapped);
      const start = matches[wrapped];
      const end = start + findQuery.length;
      const ta = textareaRef.current;
      ta.focus();
      ta.setSelectionRange(start, end);
    },
    [matches, findQuery.length],
  );

  const handleSave = useCallback(
    async (asCopy: boolean) => {
      if (loading || error) return;
      let targetPath = entry.path;
      if (asCopy) {
        const parent = getParentPath(entry.path) ?? "/";
        const dot = entry.name.lastIndexOf(".");
        const stem = dot > 0 ? entry.name.slice(0, dot) : entry.name;
        const ext = dot > 0 ? entry.name.slice(dot) : ".txt";
        targetPath = `${parent}/${stem}_copy_${Date.now().toString(36)}${ext}`;
      }
      setSaving(true);
      try {
        const updated = await api.saveTextFile(targetPath, content);
        if (!asCopy) {
          setSavedContent(content);
          onSaved?.(updated);
        }
        toast.success(asCopy ? `Saved copy: ${updated.name}` : `Saved ${updated.name}`);
      } catch (err) {
        toast.error(`Save failed: ${String(err)}`);
      } finally {
        setSaving(false);
      }
    },
    [loading, error, entry.path, entry.name, content, onSaved],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave(e.shiftKey);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFindOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "h") {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleSave]);

  const updateCursorStats = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart ?? 0;
    const before = content.slice(0, pos);
    const lines = before.split("\n");
    setCursorPos({
      line: lines.length,
      col: (lines[lines.length - 1]?.length ?? 0) + 1,
    });
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const re = new RegExp(findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    const next = content.replace(re, replaceQuery);
    setContent(next);
  };

  const handleReplaceOne = () => {
    if (matches.length === 0) return;
    const idx = matches[matchCursor % matches.length];
    const next =
      content.slice(0, idx) + replaceQuery + content.slice(idx + findQuery.length);
    setContent(next);
  };

  const gutterNumbers = useMemo(() => {
    if (!showLines) return "";
    const arr: number[] = [];
    for (let i = 1; i <= lineCount; i++) arr.push(i);
    return arr.join("\n");
  }, [showLines, lineCount]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white/75 text-neutral-900 dark:bg-[#151515] dark:text-neutral-100">
      {/* Top Toolbar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/8 bg-white/90 px-3 py-1.5 text-xs dark:border-white/10 dark:bg-[#1c1c1c]/95">
        <div className="flex min-w-0 items-center gap-2">
          <HugeiconsIcon
            icon={TextIcon}
            className="size-4 shrink-0 text-slate-600 dark:text-slate-300"
          />
          <span className="truncate font-semibold">{entry.name}</span>
          {dirty && (
            <span className="rounded-full bg-amber-500/18 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
              Unsaved
            </span>
          )}
          {readOnly && (
            <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-500">
              Read-only
            </span>
          )}
          {lossy && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-600">
              Lossy UTF-8
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWordWrap((v) => !v)}
            className={`h-7 cursor-pointer rounded-lg px-2 text-[11px] font-medium ${
              wordWrap
                ? "bg-black/10 dark:bg-white/14"
                : "hover:bg-black/6 dark:hover:bg-white/10"
            }`}
          >
            Wrap
          </button>
          <button
            type="button"
            onClick={() => setShowLines((v) => !v)}
            className={`h-7 cursor-pointer rounded-lg px-2 text-[11px] font-medium ${
              showLines
                ? "bg-black/10 dark:bg-white/14"
                : "hover:bg-black/6 dark:hover:bg-white/10"
            }`}
          >
            Lines
          </button>

          <button
            type="button"
            title="Decrease font size"
            onClick={() => setFontSize((s) => Math.max(10, s - 1))}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={MinusSignIcon} className="size-3.5" />
          </button>
          <span className="text-[11px] tabular-nums text-neutral-500">{fontSize}px</span>
          <button
            type="button"
            title="Increase font size"
            onClick={() => setFontSize((s) => Math.min(24, s + 1))}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={Add01Icon} className="size-3.5" />
          </button>

          <button
            type="button"
            title="Find & Replace (Ctrl+F)"
            onClick={() => setFindOpen((v) => !v)}
            className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-lg ${
              findOpen ? "bg-black/12 dark:bg-white/16" : "hover:bg-black/8 dark:hover:bg-white/10"
            }`}
          >
            <HugeiconsIcon icon={Search01Icon} className="size-3.5" />
          </button>

          {dirty && (
            <button
              type="button"
              onClick={() => setContent(savedContent)}
              className="h-7 cursor-pointer rounded-lg px-2 text-[11px] text-neutral-600 hover:bg-black/8 dark:text-neutral-300 dark:hover:bg-white/10"
            >
              Revert
            </button>
          )}

          <button
            type="button"
            disabled={saving || loading || Boolean(error) || (!dirty && !readOnly)}
            onClick={() => handleSave(false)}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-neutral-900 px-2.5 text-[11px] font-semibold text-white hover:bg-neutral-800 disabled:opacity-45 dark:bg-white dark:text-neutral-950"
          >
            <HugeiconsIcon icon={FloppyDiskIcon} className="size-3.5" />
            <span>{saving ? "Saving…" : "Save"}</span>
          </button>
          <button
            type="button"
            disabled={saving || loading || Boolean(error)}
            onClick={() => handleSave(true)}
            className="h-7 cursor-pointer rounded-lg bg-black/6 px-2 text-[11px] font-medium hover:bg-black/10 disabled:opacity-45 dark:bg-white/10 dark:hover:bg-white/16"
          >
            Save Copy
          </button>
          <button
            type="button"
            title="Open externally"
            onClick={() => api.openPath(entry.path).catch(() => {})}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={Share01Icon} className="size-3.5" />
          </button>
        </div>
      </header>

      {/* Find & Replace Bar */}
      {findOpen && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-black/8 bg-black/2 px-3 py-1.5 text-xs dark:border-white/8 dark:bg-white/4">
          <input
            type="search"
            autoFocus
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setMatchCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                jumpToMatch(e.shiftKey ? matchCursor - 1 : matchCursor + 1);
              } else if (e.key === "Escape") {
                setFindOpen(false);
              }
            }}
            placeholder="Find…"
            className="h-7 w-44 rounded-lg border border-black/12 bg-white px-2.5 text-xs outline-none dark:border-white/14 dark:bg-neutral-900"
          />
          <span className="min-w-14 text-[11px] text-neutral-500 tabular-nums">
            {findQuery ? `${matches.length} match${matches.length === 1 ? "" : "es"}` : ""}
          </span>
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={() => jumpToMatch(matchCursor - 1)}
            className="h-7 cursor-pointer rounded-lg bg-black/6 px-2 text-[11px] disabled:opacity-40 dark:bg-white/10"
          >
            Prev
          </button>
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={() => jumpToMatch(matchCursor + 1)}
            className="h-7 cursor-pointer rounded-lg bg-black/6 px-2 text-[11px] disabled:opacity-40 dark:bg-white/10"
          >
            Next
          </button>
          <input
            type="text"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            placeholder="Replace with…"
            className="h-7 w-40 rounded-lg border border-black/12 bg-white px-2.5 text-xs outline-none dark:border-white/14 dark:bg-neutral-900"
          />
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={handleReplaceOne}
            className="h-7 cursor-pointer rounded-lg bg-black/6 px-2 text-[11px] disabled:opacity-40 dark:bg-white/10"
          >
            Replace
          </button>
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={handleReplaceAll}
            className="h-7 cursor-pointer rounded-lg bg-black/6 px-2 text-[11px] disabled:opacity-40 dark:bg-white/10"
          >
            Replace All
          </button>
        </div>
      )}

      {/* Editor Body */}
      {loading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-neutral-500">
          Opening file…
        </div>
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="text-sm font-medium text-rose-500">{error}</div>
          <button
            type="button"
            onClick={() => api.openPath(entry.path).catch(() => {})}
            className="cursor-pointer rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
          >
            Open Externally
          </button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {showLines && (
            <div
              ref={gutterRef}
              aria-hidden
              style={{ fontSize, lineHeight: 1.6 }}
              className="w-12 shrink-0 overflow-hidden border-r border-black/8 bg-black/2 py-3 pr-2 text-right font-mono whitespace-pre text-neutral-400 select-none dark:border-white/8 dark:bg-white/2 dark:text-neutral-500"
            >
              {gutterNumbers}
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onClick={updateCursorStats}
            onKeyUp={updateCursorStats}
            onScroll={(e) => {
              if (gutterRef.current) {
                gutterRef.current.scrollTop = e.currentTarget.scrollTop;
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Tab") {
                e.preventDefault();
                const ta = e.currentTarget;
                const start = ta.selectionStart;
                const end = ta.selectionEnd;
                const next = content.slice(0, start) + "  " + content.slice(end);
                setContent(next);
                requestAnimationFrame(() => {
                  ta.selectionStart = ta.selectionEnd = start + 2;
                });
              }
            }}
            spellCheck={false}
            wrap={wordWrap ? "soft" : "off"}
            style={{ fontSize, lineHeight: 1.6 }}
            className="rf-scroll min-h-0 flex-1 resize-none bg-transparent p-3 font-mono outline-none"
          />
        </div>
      )}

      {/* Editor Footer */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-black/8 px-3 text-[11px] text-neutral-500 dark:border-white/8 dark:text-neutral-400">
        <span>
          Ln {cursorPos.line}, Col {cursorPos.col} · {lineCount.toLocaleString()} lines
        </span>
        <span>
          {content.length.toLocaleString()} chars · {formatBytes(entry.size)}
        </span>
      </footer>
    </div>
  );
}
