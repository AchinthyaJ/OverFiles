import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import {
  Add01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Copy01Icon,
  EraserIcon,
  HighlighterIcon,
  MinusSignIcon,
  Pdf01Icon,
  PencilIcon,
  PrinterIcon,
  RedoIcon,
  RotateLeft01Icon,
  Search01Icon,
  Share01Icon,
  SidebarRight01Icon,
  SquareIcon,
  TextIcon,
  UndoIcon,
} from "@/lib/icons";
import { api, formatBytes, pdfPageUrl } from "@/lib/ipc";
import { toast } from "@/components/static-ui/glass-toast";
import type { FileEntry, PdfInfo, PdfSearchHit } from "@/types/explorer";

interface PdfViewerProps {
  entry: FileEntry;
}

type PdfTool = "view" | "pen" | "highlight" | "rect" | "text" | "eraser";

interface NormPoint {
  x: number;
  y: number;
}

interface PdfAnnotation {
  id: string;
  page: number;
  tool: "pen" | "highlight" | "rect" | "text";
  color: string;
  width: number;
  points: NormPoint[];
  text?: string;
}

const ANNOT_COLORS = ["#eab308", "#ef4444", "#3b82f6", "#22c55e", "#a855f7", "#111827"];
const PAGE_GAP = 20;
const EMPTY_ANNOTATIONS: PdfAnnotation[] = [];

function renderAnnotationSvg(
  item: PdfAnnotation,
  tool: PdfTool,
  onErase: (id: string) => void,
) {
  const pts = item.points;
  if (pts.length === 0) return null;
  const eraseProps =
    tool === "eraser"
      ? {
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            onErase(item.id);
          },
          className: "cursor-pointer pointer-events-auto",
        }
      : {};

  if (item.tool === "pen" || item.tool === "highlight") {
    const d = pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${(p.x * 1000).toFixed(1)} ${(p.y * 1000).toFixed(1)}`)
      .join(" ");
    return (
      <path
        key={item.id}
        d={d}
        fill="none"
        stroke={item.color}
        strokeOpacity={item.tool === "highlight" ? 0.35 : 0.95}
        strokeWidth={item.tool === "highlight" ? item.width * 6 : item.width * 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...eraseProps}
      />
    );
  }
  if (item.tool === "rect" && pts.length >= 2) {
    const end = pts[pts.length - 1];
    return (
      <rect
        key={item.id}
        x={Math.min(pts[0].x, end.x) * 1000}
        y={Math.min(pts[0].y, end.y) * 1000}
        width={Math.abs(end.x - pts[0].x) * 1000}
        height={Math.abs(end.y - pts[0].y) * 1000}
        fill="none"
        stroke={item.color}
        strokeWidth={item.width * 1.8}
        {...eraseProps}
      />
    );
  }
  if (item.tool === "text" && item.text) {
    return (
      <text
        key={item.id}
        x={pts[0].x * 1000}
        y={pts[0].y * 1000}
        fill={item.color}
        fontSize={Math.max(18, item.width * 6)}
        fontWeight="600"
        dominantBaseline="hanging"
        {...eraseProps}
      >
        {item.text}
      </text>
    );
  }
  return null;
}

interface PdfPageProps {
  pageNum: number;
  pdfPath: string;
  modifiedMs: number | null;
  renderDpi: number;
  widthPx: number;
  heightPx: number;
  rotation: number;
  tool: PdfTool;
  color: string;
  strokeWidth: number;
  annotations: PdfAnnotation[];
  onCommitAnnotation: (ann: PdfAnnotation) => void;
  onEraseAnnotation: (id: string) => void;
}

const PdfPage = memo(function PdfPage({
  pageNum,
  pdfPath,
  modifiedMs,
  renderDpi,
  widthPx,
  heightPx,
  rotation,
  tool,
  color,
  strokeWidth,
  annotations,
  onCommitAnnotation,
  onEraseAnnotation,
}: PdfPageProps) {
  const draftPointsRef = useRef<NormPoint[]>([]);
  const draftPathRef = useRef<SVGPathElement | null>(null);
  const draftRectRef = useRef<SVGRectElement | null>(null);
  const [textNote, setTextNote] = useState<{ pt: NormPoint; value: string } | null>(null);

  const toNormPoint = (e: React.PointerEvent, el: HTMLElement): NormPoint => {
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height))),
    };
  };

  return (
    <div
      style={{
        width: widthPx,
        height: heightPx,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
      }}
      onPointerDown={(e) => {
        if (tool === "view" || tool === "eraser" || e.button !== 0) return;
        const pt = toNormPoint(e, e.currentTarget);
        if (tool === "text") {
          setTextNote({ pt, value: "" });
          return;
        }
        draftPointsRef.current = [pt];
        draftPathRef.current?.setAttribute(
          "d",
          tool === "pen" || tool === "highlight"
            ? `M ${(pt.x * 1000).toFixed(1)} ${(pt.y * 1000).toFixed(1)}`
            : "",
        );
        draftRectRef.current?.setAttribute("width", "0");
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const pts = draftPointsRef.current;
        if (pts.length === 0) return;
        const pt = toNormPoint(e, e.currentTarget);
        pts.push(pt);
        if ((tool === "pen" || tool === "highlight") && draftPathRef.current) {
          let d = `M ${(pts[0].x * 1000).toFixed(1)} ${(pts[0].y * 1000).toFixed(1)}`;
          for (let i = 1; i < pts.length; i++) {
            d += ` L ${(pts[i].x * 1000).toFixed(1)} ${(pts[i].y * 1000).toFixed(1)}`;
          }
          draftPathRef.current.setAttribute("d", d);
        } else if (tool === "rect" && draftRectRef.current) {
          draftRectRef.current.setAttribute("x", String(Math.min(pts[0].x, pt.x) * 1000));
          draftRectRef.current.setAttribute("y", String(Math.min(pts[0].y, pt.y) * 1000));
          draftRectRef.current.setAttribute("width", String(Math.abs(pt.x - pts[0].x) * 1000));
          draftRectRef.current.setAttribute("height", String(Math.abs(pt.y - pts[0].y) * 1000));
        }
      }}
      onPointerUp={() => {
        const pts = draftPointsRef.current;
        if (pts.length > 0 && (tool === "pen" || tool === "highlight" || tool === "rect")) {
          onCommitAnnotation({
            id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            page: pageNum,
            tool,
            color,
            width: strokeWidth,
            points: [...pts],
          });
        }
        draftPointsRef.current = [];
        draftPathRef.current?.setAttribute("d", "");
        draftRectRef.current?.setAttribute("width", "0");
      }}
      className={`rf-pdf-page relative shrink-0 overflow-hidden rounded-md bg-white shadow-lg ring-1 ring-black/10 ${
        tool === "view"
          ? ""
          : tool === "eraser"
            ? "cursor-pointer"
            : "cursor-crosshair"
      }`}
    >
      <img
        src={pdfPageUrl(pdfPath, pageNum, renderDpi, modifiedMs)}
        alt={`Page ${pageNum}`}
        decoding="async"
        draggable={false}
        className="block h-full w-full object-contain select-none"
      />

      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className={`absolute inset-0 h-full w-full ${
          tool === "eraser" ? "pointer-events-auto" : "pointer-events-none"
        }`}
      >
        {annotations.map((ann) => renderAnnotationSvg(ann, tool, onEraseAnnotation))}
        <path
          ref={draftPathRef}
          d=""
          fill="none"
          stroke={color}
          strokeOpacity={tool === "highlight" ? 0.35 : 0.95}
          strokeWidth={tool === "highlight" ? strokeWidth * 6 : strokeWidth * 1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect
          ref={draftRectRef}
          x={0}
          y={0}
          width={0}
          height={0}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth * 1.8}
        />
      </svg>

      {textNote && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (textNote.value.trim()) {
              onCommitAnnotation({
                id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                page: pageNum,
                tool: "text",
                color,
                width: strokeWidth,
                points: [textNote.pt],
                text: textNote.value.trim(),
              });
            }
            setTextNote(null);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${textNote.pt.x * 100}%`,
            top: `${textNote.pt.y * 100}%`,
          }}
          className="absolute z-10 flex items-center gap-1 rounded-lg bg-neutral-900 p-1 shadow-lg"
        >
          <input
            type="text"
            autoFocus
            value={textNote.value}
            onChange={(e) =>
              setTextNote((t) => (t ? { ...t, value: e.target.value } : null))
            }
            placeholder="Annotation note…"
            className="w-40 rounded bg-white px-2 py-0.5 text-xs text-neutral-900 outline-none"
          />
          <button
            type="submit"
            className="cursor-pointer rounded bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-white"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setTextNote(null)}
            className="cursor-pointer px-1 text-xs text-white"
          >
            ×
          </button>
        </form>
      )}
    </div>
  );
});

export function PdfViewer({ entry }: PdfViewerProps) {
  const [info, setInfo] = useState<PdfInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [showThumbs, setShowThumbs] = useState(false);

  const [tool, setTool] = useState<PdfTool>("view");
  const [color, setColor] = useState("#eab308");
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [redoAnnotations, setRedoAnnotations] = useState<PdfAnnotation[]>([]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<PdfSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [printing, setPrinting] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [viewportHeight, setViewportHeight] = useState(700);
  const [scrollTop, setScrollTop] = useState(0);
  const scrollFrame = useRef(0);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadingInfo(true);
    setError(null);
    setInfo(null);
    setCurrentPage(1);
    setPageInput("1");
    setScrollTop(0);
    if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    setSearchHits([]);
    setAnnotations([]);
    setRedoAnnotations([]);

    api
      .getPdfInfo(entry.path)
      .then((res) => {
        if (!cancelled) {
          setInfo(res);
          setLoadingInfo(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(String(err));
          setLoadingInfo(false);
        }
      });

    api
      .loadPdfAnnotations(entry.path)
      .then((json) => {
        if (cancelled) return;
        try {
          const parsed = JSON.parse(json) as PdfAnnotation[];
          if (Array.isArray(parsed)) setAnnotations(parsed);
        } catch {
          // ignore
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [entry.path]);

  // Persist annotations automatically (debounced)
  useEffect(() => {
    if (loadingInfo || !info) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      api.savePdfAnnotations(entry.path, JSON.stringify(annotations)).catch(() => {});
    }, 300);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [annotations, entry.path, info, loadingInfo]);

  const pageWidthPx = Math.round((info?.pageWidthPts ?? 595) * 1.25 * zoom);
  const pageAspect = info ? info.pageHeightPts / Math.max(1, info.pageWidthPts) : 1.414;
  const pageHeightPx = Math.round(pageWidthPx * pageAspect);
  const rowStep = pageHeightPx + PAGE_GAP;

  const jumpToPage = useCallback(
    (page: number) => {
      if (!info) return;
      const clamped = Math.max(1, Math.min(info.pageCount, page));
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      const targetTop = (clamped - 1) * rowStep;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = targetTop;
      }
      setScrollTop(targetTop);
    },
    [info, rowStep],
  );

  const handleCommitAnnotation = useCallback((ann: PdfAnnotation) => {
    setAnnotations((prev) => [...prev, ann]);
    setRedoAnnotations([]);
  }, []);

  const handleEraseAnnotation = useCallback((id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleUndo = useCallback(() => {
    setAnnotations((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoAnnotations((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoAnnotations((prev) => {
      if (prev.length === 0) return prev;
      const item = prev[prev.length - 1];
      setAnnotations((a) => [...a, item]);
      return prev.slice(0, -1);
    });
  }, []);

  const handlePrint = useCallback(() => {
    if (!info) return;
    setPrinting(true);
    document.body.classList.add("rf-printing-pdf");
    window.setTimeout(() => {
      window.print();
      document.body.classList.remove("rf-printing-pdf");
      setPrinting(false);
    }, 350);
  }, [info]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        handlePrint();
        return;
      }
      if (inInput) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handlePrint, handleUndo, handleRedo]);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    try {
      const hits = await api.searchPdf(entry.path, searchQuery.trim());
      setSearchHits(hits);
      if (hits.length > 0) {
        jumpToPage(hits[0].page);
      } else {
        toast.info("No matches found in PDF");
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSearching(false);
    }
  };

  const copyPageText = async () => {
    try {
      const txt = await api.extractPdfPageText(entry.path, currentPage);
      if (!txt.trim()) {
        toast.info(`No selectable text on page ${currentPage}`);
        return;
      }
      await navigator.clipboard.writeText(txt);
      toast.success(`Copied text from page ${currentPage}`);
    } catch (err) {
      toast.error(String(err));
    }
  };

  // Fixed DPI buckets so zoom is pure 0ms CSS scaling except at very high zoom
  const renderDpi = zoom > 1.65 ? 192 : 120;
  const pageCount = info?.pageCount ?? 0;

  const annotationsByPage = useMemo(() => {
    const map = new Map<number, PdfAnnotation[]>();
    for (const ann of annotations) {
      let arr = map.get(ann.page);
      if (!arr) {
        arr = [];
        map.set(ann.page, arr);
      }
      arr.push(ann);
    }
    return map;
  }, [annotations]);

  // Overscan by a full page above and below so the next page a scroll brings
  // into view already has its image requested (and likely cached) beforehand.
  const startPage = printing
    ? 1
    : Math.max(1, Math.floor(Math.max(0, scrollTop - rowStep) / rowStep));
  const endPage = printing
    ? pageCount
    : Math.min(
        pageCount,
        Math.ceil((scrollTop + viewportHeight + rowStep) / rowStep) + 1,
      );

  const visiblePageNumbers: number[] = [];
  for (let p = startPage; p <= endPage; p++) {
    visiblePageNumbers.push(p);
  }

  const topSpacer = printing ? 0 : Math.max(0, (startPage - 1) * rowStep);
  const bottomSpacer = printing ? 0 : Math.max(0, (pageCount - endPage) * rowStep);

  // Only render a small window of thumbnails around currentPage when sidebar is open
  const thumbStart = Math.max(1, currentPage - 12);
  const thumbEnd = Math.min(pageCount, thumbStart + 29);
  const thumbPages: number[] = [];
  if (showThumbs && info) {
    for (let p = thumbStart; p <= thumbEnd; p++) thumbPages.push(p);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-neutral-200/75 text-neutral-900 dark:bg-[#141414] dark:text-neutral-100 select-none">
      {/* Top Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/8 bg-white/90 px-3 py-1.5 text-xs dark:border-white/10 dark:bg-[#1c1c1c]/95">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            title="Toggle page thumbnails"
            onClick={() => setShowThumbs((v) => !v)}
            className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-lg ${
              showThumbs
                ? "bg-black/10 dark:bg-white/14"
                : "hover:bg-black/8 dark:hover:bg-white/10"
            }`}
          >
            <HugeiconsIcon icon={SidebarRight01Icon} className="size-4 -scale-x-100" />
          </button>
          <HugeiconsIcon icon={Pdf01Icon} className="size-4 shrink-0 text-rose-500" />
          <span className="max-w-44 truncate font-semibold">
            {info?.title || entry.name}
          </span>
          <span className="hidden text-[11px] text-neutral-500 lg:inline">
            {formatBytes(entry.size)}
          </span>

          {info && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const p = Number(pageInput);
                if (Number.isFinite(p)) jumpToPage(p);
              }}
              className="ml-2 flex items-center gap-1"
            >
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => jumpToPage(currentPage - 1)}
                className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-md hover:bg-black/8 disabled:opacity-35 dark:hover:bg-white/10"
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} className="size-3.5" />
              </button>
              <input
                type="text"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                aria-label="Current page"
                className="h-6.5 w-10 rounded-md border border-black/12 bg-white text-center text-[11px] tabular-nums outline-none dark:border-white/14 dark:bg-neutral-900"
              />
              <span className="text-[11px] text-neutral-500 tabular-nums">
                / {info.pageCount}
              </span>
              <button
                type="button"
                disabled={currentPage >= info.pageCount}
                onClick={() => jumpToPage(currentPage + 1)}
                className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-md hover:bg-black/8 disabled:opacity-35 dark:hover:bg-white/10"
              >
                <HugeiconsIcon icon={ArrowRight01Icon} className="size-3.5" />
              </button>
            </form>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: "view", label: "Scroll", icon: null },
              { id: "pen", label: "Pen", icon: PencilIcon },
              { id: "highlight", label: "Highlight", icon: HighlighterIcon },
              { id: "rect", label: "Box", icon: SquareIcon },
              { id: "text", label: "Note", icon: TextIcon },
              { id: "eraser", label: "Erase", icon: EraserIcon },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.label}
              onClick={() => setTool(t.id)}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-medium ${
                tool === t.id
                  ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                  : "hover:bg-black/8 dark:hover:bg-white/10"
              }`}
            >
              {t.icon ? (
                <HugeiconsIcon icon={t.icon} className="size-3.5" />
              ) : (
                <span>{t.label}</span>
              )}
            </button>
          ))}

          {tool !== "view" && tool !== "eraser" && (
            <div className="ml-1 flex items-center gap-1">
              {ANNOT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{ backgroundColor: c }}
                  className={`size-4 cursor-pointer rounded-full border ${
                    color === c
                      ? "scale-115 border-neutral-900 ring-2 ring-black/25 dark:border-white"
                      : "border-black/20"
                  }`}
                />
              ))}
              <input
                type="range"
                min={1}
                max={10}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                title="Stroke width"
                className="ml-1 w-14 accent-neutral-900 dark:accent-white"
              />
            </div>
          )}

          <button
            type="button"
            title="Undo annotation (Ctrl+Z)"
            disabled={annotations.length === 0}
            onClick={handleUndo}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 disabled:opacity-35 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={UndoIcon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Redo annotation"
            disabled={redoAnnotations.length === 0}
            onClick={handleRedo}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 disabled:opacity-35 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={RedoIcon} className="size-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Zoom out (-)"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={MinusSignIcon} className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-w-11 cursor-pointer rounded-lg px-1.5 py-1 text-[11px] font-medium tabular-nums hover:bg-black/8 dark:hover:bg-white/10"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            title="Zoom in (+)"
            onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={Add01Icon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Rotate pages 90°"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={RotateLeft01Icon} className="size-3.5 -scale-x-100" />
          </button>
          <button
            type="button"
            title="Search in PDF (Ctrl+F)"
            onClick={() => setSearchOpen((v) => !v)}
            className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-lg ${
              searchOpen ? "bg-black/12 dark:bg-white/16" : "hover:bg-black/8 dark:hover:bg-white/10"
            }`}
          >
            <HugeiconsIcon icon={Search01Icon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Copy current page text"
            onClick={copyPageText}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={Copy01Icon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Print PDF (Ctrl+P)"
            disabled={printing || !info}
            onClick={handlePrint}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-neutral-900 px-2.5 text-[11px] font-semibold text-white hover:bg-neutral-800 disabled:opacity-45 dark:bg-white dark:text-neutral-950"
          >
            <HugeiconsIcon icon={PrinterIcon} className="size-3.5" />
            <span className="hidden sm:inline">Print</span>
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
      </div>

      {/* Search Bar */}
      {searchOpen && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-black/8 bg-white/80 px-4 py-2 text-xs dark:border-white/8 dark:bg-[#191919]">
          <form onSubmit={runSearch} className="flex items-center gap-2">
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find text in PDF…"
              className="h-7 w-56 rounded-lg border border-black/12 bg-white px-2.5 text-xs outline-none dark:border-white/14 dark:bg-neutral-900"
            />
            <button
              type="submit"
              disabled={searching}
              className="h-7 cursor-pointer rounded-lg bg-neutral-900 px-3 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
            >
              {searching ? "Searching…" : "Find"}
            </button>
          </form>
          {searchHits.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-neutral-500">
                {searchHits.length} page{searchHits.length === 1 ? "" : "s"}:
              </span>
              {searchHits.slice(0, 12).map((hit) => (
                <button
                  key={hit.page}
                  type="button"
                  title={hit.snippet}
                  onClick={() => jumpToPage(hit.page)}
                  className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] ${
                    currentPage === hit.page
                      ? "bg-rose-500 text-white font-semibold"
                      : "bg-black/6 hover:bg-black/12 dark:bg-white/10"
                  }`}
                >
                  p.{hit.page} ({hit.matches})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Content: Optional Thumbnails + Virtualized Pages */}
      <div className="flex min-h-0 flex-1">
        {showThumbs && info && (
          <aside className="rf-scroll flex w-34 shrink-0 flex-col gap-2 overflow-y-auto border-r border-black/8 bg-white/60 p-2 dark:border-white/8 dark:bg-[#171717]">
            {thumbPages.map((p) => {
              const active = p === currentPage;
              const pageCountAnnot = annotationsByPage.get(p)?.length ?? 0;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => jumpToPage(p)}
                  className={`group flex cursor-pointer flex-col items-center gap-1 rounded-xl p-1.5 ${
                    active
                      ? "bg-black/10 ring-2 ring-neutral-900 dark:bg-white/12 dark:ring-white"
                      : "hover:bg-black/5 dark:hover:bg-white/6"
                  }`}
                >
                  <div className="relative w-full overflow-hidden rounded border border-black/10 bg-white dark:border-white/10">
                    <img
                      src={pdfPageUrl(entry.path, p, 56, entry.modifiedMs)}
                      alt={`Page ${p}`}
                      decoding="async"
                      className="w-full object-contain"
                    />
                    {pageCountAnnot > 0 && (
                      <span className="absolute top-1 right-1 rounded-full bg-amber-500 px-1.5 text-[9px] font-bold text-white">
                        {pageCountAnnot}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-medium tabular-nums">{p}</span>
                </button>
              );
            })}
          </aside>
        )}

        <div
          ref={scrollContainerRef}
          onScroll={() => {
            if (scrollFrame.current) return;
            scrollFrame.current = requestAnimationFrame(() => {
              scrollFrame.current = 0;
              const top = scrollContainerRef.current?.scrollTop ?? 0;
              const nextStart = Math.max(1, Math.floor(Math.max(0, top - rowStep) / rowStep));
              const nextEnd = Math.min(
                pageCount,
                Math.ceil((top + viewportHeight + rowStep) / rowStep) + 1,
              );
              setScrollTop((prev) => {
                const prevStart = Math.max(1, Math.floor(Math.max(0, prev - rowStep) / rowStep));
                const prevEnd = Math.min(
                  pageCount,
                  Math.ceil((prev + viewportHeight + rowStep) / rowStep) + 1,
                );
                return prevStart === nextStart && prevEnd === nextEnd ? prev : top;
              });
              if (info) {
                const approxPage = Math.max(
                  1,
                  Math.min(
                    info.pageCount,
                    Math.floor((top + viewportHeight * 0.35) / rowStep) + 1,
                  ),
                );
                setCurrentPage((p) => {
                  if (p !== approxPage) setPageInput(String(approxPage));
                  return approxPage;
                });
              }
            });
          }}
          className="rf-scroll rf-pdf-print-root flex min-h-0 flex-1 flex-col items-center overflow-y-auto p-6"
        >
          {loadingInfo ? (
            <div className="flex h-64 items-center justify-center text-sm text-neutral-500">
              Loading PDF…
            </div>
          ) : error ? (
            <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-black/10 bg-white/80 p-6 text-center dark:border-white/10 dark:bg-white/6">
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
            <div className="flex flex-col items-center" style={{ gap: PAGE_GAP }}>
              {topSpacer > 0 && <div style={{ height: topSpacer - PAGE_GAP }} />}
              {visiblePageNumbers.map((pageNum) => (
                <PdfPage
                  key={pageNum}
                  pageNum={pageNum}
                  pdfPath={entry.path}
                  modifiedMs={entry.modifiedMs}
                  renderDpi={renderDpi}
                  widthPx={pageWidthPx}
                  heightPx={pageHeightPx}
                  rotation={rotation}
                  tool={tool}
                  color={color}
                  strokeWidth={strokeWidth}
                  annotations={annotationsByPage.get(pageNum) ?? EMPTY_ANNOTATIONS}
                  onCommitAnnotation={handleCommitAnnotation}
                  onEraseAnnotation={handleEraseAnnotation}
                />
              ))}
              {bottomSpacer > 0 && <div style={{ height: bottomSpacer - PAGE_GAP }} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
