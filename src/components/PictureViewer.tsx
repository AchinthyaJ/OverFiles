import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import {
  Add01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CircleIcon,
  CropIcon,
  EraserIcon,
  FlipHorizontalIcon,
  FlipVerticalIcon,
  FloppyDiskIcon,
  HighlighterIcon,
  MinusSignIcon,
  PencilIcon,
  RedoIcon,
  RotateLeft01Icon,
  Share01Icon,
  SquareIcon,
  TextIcon,
  UndoIcon,
} from "@/lib/icons";
import { api, formatBytes, getParentPath, mediaUrl, thumbUrl } from "@/lib/ipc";
import { toast } from "@/components/static-ui/glass-toast";
import type { FileEntry } from "@/types/explorer";

interface PictureViewerProps {
  entry: FileEntry;
  images: FileEntry[];
  onSelectEntry: (entry: FileEntry) => void;
  onSaved?: (updated: FileEntry) => void;
}

type ToolMode =
  | "pan"
  | "pen"
  | "highlighter"
  | "line"
  | "rect"
  | "circle"
  | "text"
  | "eraser"
  | "crop";

type FilterPreset = "normal" | "grayscale" | "sepia" | "vivid" | "invert";

interface Point {
  x: number;
  y: number;
}

interface DoodleItem {
  id: string;
  tool: "pen" | "highlighter" | "line" | "rect" | "circle" | "text";
  color: string;
  size: number;
  points: Point[];
  text?: string;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PALETTE = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#3b82f6",
  "#a855f7",
  "#ec4899",
  "#ffffff",
  "#111827",
];

function pointsToSvgPath(pts: Point[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} l 0.1 0.1`;
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
  }
  return d;
}

function drawDoodleOnCanvas(ctx: CanvasRenderingContext2D, item: DoodleItem) {
  const pts = item.points;
  if (pts.length === 0) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (item.tool === "highlighter") {
    ctx.globalAlpha = 0.38;
    ctx.strokeStyle = item.color;
    ctx.lineWidth = item.size * 2.6;
  } else {
    ctx.strokeStyle = item.color;
    ctx.fillStyle = item.color;
    ctx.lineWidth = item.size;
  }

  if (item.tool === "pen" || item.tool === "highlighter") {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 1) ctx.lineTo(pts[0].x + 0.1, pts[0].y + 0.1);
    else for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  } else if (item.tool === "line" && pts.length >= 2) {
    const end = pts[pts.length - 1];
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  } else if (item.tool === "rect" && pts.length >= 2) {
    const end = pts[pts.length - 1];
    ctx.strokeRect(pts[0].x, pts[0].y, end.x - pts[0].x, end.y - pts[0].y);
  } else if (item.tool === "circle" && pts.length >= 2) {
    const end = pts[pts.length - 1];
    const cx = (pts[0].x + end.x) / 2;
    const cy = (pts[0].y + end.y) / 2;
    ctx.beginPath();
    ctx.ellipse(
      cx,
      cy,
      Math.max(1, Math.abs(end.x - pts[0].x) / 2),
      Math.max(1, Math.abs(end.y - pts[0].y) / 2),
      0,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  } else if (item.tool === "text" && item.text) {
    const fontSize = Math.max(16, item.size * 4);
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillText(item.text, pts[0].x, pts[0].y);
  }
  ctx.restore();
}

export function PictureViewer({
  entry,
  images,
  onSelectEntry,
  onSaved,
}: PictureViewerProps) {
  const list = useMemo(() => (images.length > 0 ? images : [entry]), [images, entry]);
  const currentIndex = Math.max(
    0,
    list.findIndex((item) => item.path === entry.path),
  );
  const current = list[currentIndex] ?? entry;

  const [tool, setTool] = useState<ToolMode>("pan");
  const [color, setColor] = useState("#ef4444");
  const [brushSize, setBrushSize] = useState(5);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);

  const [showAdjust, setShowAdjust] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [preset, setPreset] = useState<FilterPreset>("normal");

  const [doodles, setDoodles] = useState<DoodleItem[]>([]);
  const [redoStack, setRedoStack] = useState<DoodleItem[]>([]);
  const [textDraft, setTextDraft] = useState<{ pt: Point; value: string } | null>(null);

  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [cropAspect, setCropAspect] = useState<"free" | "1:1" | "16:9" | "4:3">("free");
  const [croppedDataUrl, setCroppedDataUrl] = useState<string | null>(null);

  const [showStrip, setShowStrip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [srcMode, setSrcMode] = useState<"media" | "thumb" | "error">("media");
  const [imgDimensions, setImgDimensions] = useState<[number, number]>([0, 0]);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const panWrapRef = useRef<HTMLDivElement | null>(null);
  const draftPathRef = useRef<SVGPathElement | null>(null);
  const draftRectRef = useRef<SVGRectElement | null>(null);
  const draftEllipseRef = useRef<SVGEllipseElement | null>(null);
  const activePointsRef = useRef<Point[]>([]);
  const isErasingRef = useRef(false);

  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const cropDragRef = useRef<{ start: Point } | null>(null);

  const resetAllState = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setPreset("normal");
    setDoodles([]);
    setRedoStack([]);
    setTextDraft(null);
    setCropRect(null);
    setCroppedDataUrl(null);
    setTool("pan");
    setSrcMode("media");
    setImgDimensions([0, 0]);
  }, []);

  useEffect(() => {
    resetAllState();
  }, [current.path, current.modifiedMs, resetAllState]);

  const filterString = useMemo(() => {
    const parts = [
      `brightness(${brightness}%)`,
      `contrast(${contrast}%)`,
      `saturate(${saturation}%)`,
    ];
    if (preset === "grayscale") parts.push("grayscale(100%)");
    else if (preset === "sepia") parts.push("sepia(100%)");
    else if (preset === "vivid") parts.push("contrast(118%) saturate(135%)");
    else if (preset === "invert") parts.push("invert(100%)");
    return parts.join(" ");
  }, [brightness, contrast, saturation, preset]);

  const [natW, natH] = imgDimensions;
  const orientedSize: [number, number] = useMemo(() => {
    const normRot = ((rotation % 360) + 360) % 360;
    return normRot === 90 || normRot === 270 ? [natH, natW] : [natW, natH];
  }, [natW, natH, rotation]);

  const toImagePoint = (e: React.PointerEvent): Point | null => {
    const svg = svgRef.current;
    if (!svg || orientedSize[0] === 0 || orientedSize[1] === 0) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * orientedSize[0],
      y: ((e.clientY - rect.top) / rect.height) * orientedSize[1],
    };
  };

  const handleUndo = useCallback(() => {
    setDoodles((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const item = prev[prev.length - 1];
      setDoodles((d) => [...d, item]);
      return prev.slice(0, -1);
    });
  }, []);

  const renderCompositeToDataUrl = (cropBox?: CropRect | null): string | null => {
    const img = imgRef.current;
    if (!img || orientedSize[0] === 0 || orientedSize[1] === 0) return null;
    const [ow, oh] = orientedSize;

    const full = document.createElement("canvas");
    full.width = ow;
    full.height = oh;
    const ctx = full.getContext("2d");
    if (!ctx) return null;

    ctx.save();
    ctx.filter = filterString;
    ctx.translate(ow / 2, oh / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
    ctx.restore();

    for (const item of doodles) drawDoodleOnCanvas(ctx, item);

    let out = full;
    if (cropBox && cropBox.w >= 4 && cropBox.h >= 4) {
      const x = Math.max(0, Math.round(cropBox.x));
      const y = Math.max(0, Math.round(cropBox.y));
      const w = Math.min(ow - x, Math.round(cropBox.w));
      const h = Math.min(oh - y, Math.round(cropBox.h));
      const cropped = document.createElement("canvas");
      cropped.width = Math.max(1, w);
      cropped.height = Math.max(1, h);
      const cctx = cropped.getContext("2d");
      if (cctx) cctx.drawImage(full, x, y, w, h, 0, 0, w, h);
      out = cropped;
    }

    const ext = current.extension?.toLowerCase() ?? "";
    if (!cropBox && (ext === "jpg" || ext === "jpeg")) {
      return out.toDataURL("image/jpeg", 0.94);
    }
    if (!cropBox && ext === "webp") {
      return out.toDataURL("image/webp", 0.94);
    }
    return out.toDataURL("image/png");
  };

  const applyCrop = () => {
    if (!cropRect || cropRect.w < 4 || cropRect.h < 4) return;
    const url = renderCompositeToDataUrl(cropRect);
    if (!url) return;
    setCroppedDataUrl(url);
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setPreset("normal");
    setDoodles([]);
    setRedoStack([]);
    setCropRect(null);
    setTool("pan");
  };

  const handleSave = async (asCopy: boolean) => {
    const dataUrl = renderCompositeToDataUrl(null);
    if (!dataUrl) return;
    let targetPath = current.path;
    if (asCopy) {
      const parent = getParentPath(current.path) ?? "/";
      const dot = current.name.lastIndexOf(".");
      const stem = dot > 0 ? current.name.slice(0, dot) : current.name;
      const ext =
        dot > 0 && ["png", "jpg", "jpeg", "webp"].includes(current.name.slice(dot + 1).toLowerCase())
          ? current.name.slice(dot + 1)
          : "png";
      targetPath = `${parent}/${stem}_edited_${Date.now().toString(36)}.${ext}`;
    } else {
      const ext = current.extension?.toLowerCase() ?? "";
      if (!["png", "jpg", "jpeg", "webp"].includes(ext)) {
        const parent = getParentPath(current.path) ?? "/";
        targetPath = `${parent}/${current.name}.png`;
      }
    }

    setSaving(true);
    try {
      const updated = await api.saveImageData(targetPath, dataUrl);
      toast.success(asCopy ? `Saved copy: ${updated.name}` : `Saved ${updated.name}`);
      onSaved?.(updated);
    } catch (err) {
      toast.error(`Save failed: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const hasEdits =
    rotation !== 0 ||
    flipH ||
    flipV ||
    brightness !== 100 ||
    contrast !== 100 ||
    saturation !== 100 ||
    preset !== "normal" ||
    doodles.length > 0 ||
    croppedDataUrl !== null;

  const goPrev = useCallback(() => {
    if (list.length <= 1) return;
    onSelectEntry(list[(currentIndex - 1 + list.length) % list.length]);
  }, [list, currentIndex, onSelectEntry]);

  const goNext = useCallback(() => {
    if (list.length <= 1) return;
    onSelectEntry(list[(currentIndex + 1) % list.length]);
  }, [list, currentIndex, onSelectEntry]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave(e.shiftKey);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoom((z) => Math.min(8, Number((z + 0.25).toFixed(2))));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(0.2, Number((z - 0.25).toFixed(2))));
      } else if (e.key === "0") {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const clearDraftSvg = () => {
    draftPathRef.current?.setAttribute("d", "");
    draftRectRef.current?.setAttribute("width", "0");
    draftEllipseRef.current?.setAttribute("rx", "0");
    draftEllipseRef.current?.setAttribute("ry", "0");
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;

    if (tool === "pan") {
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
        curX: pan.x,
        curY: pan.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (tool === "eraser") {
      isErasingRef.current = true;
      return;
    }

    const pt = toImagePoint(e);
    if (!pt) return;

    if (tool === "text") {
      setTextDraft({ pt, value: "" });
      return;
    }

    if (tool === "crop") {
      cropDragRef.current = { start: pt };
      setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    activePointsRef.current = [pt];
    clearDraftSvg();
    if (tool === "pen" || tool === "highlighter") {
      draftPathRef.current?.setAttribute("d", pointsToSvgPath([pt]));
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panDragRef.current && panWrapRef.current) {
      const nx = panDragRef.current.origX + (e.clientX - panDragRef.current.startX);
      const ny = panDragRef.current.origY + (e.clientY - panDragRef.current.startY);
      panDragRef.current.curX = nx;
      panDragRef.current.curY = ny;
      panWrapRef.current.style.transform = `translate(${nx}px, ${ny}px) scale(${zoom})`;
      return;
    }

    if (cropDragRef.current && tool === "crop") {
      const pt = toImagePoint(e);
      if (!pt) return;
      const s = cropDragRef.current.start;
      let dx = pt.x - s.x;
      let dy = pt.y - s.y;
      if (cropAspect !== "free") {
        const ratio =
          cropAspect === "1:1" ? 1 : cropAspect === "16:9" ? 16 / 9 : 4 / 3;
        const signY = dy >= 0 ? 1 : -1;
        dy = (Math.abs(dx) / ratio) * signY;
      }
      const x = dx >= 0 ? s.x : s.x + dx;
      const y = dy >= 0 ? s.y : s.y + dy;
      setCropRect({
        x: Math.max(0, x),
        y: Math.max(0, y),
        w: Math.min(orientedSize[0] - Math.max(0, x), Math.abs(dx)),
        h: Math.min(orientedSize[1] - Math.max(0, y), Math.abs(dy)),
      });
      return;
    }

    const pts = activePointsRef.current;
    if (pts.length === 0) return;
    const pt = toImagePoint(e);
    if (!pt) return;
    pts.push(pt);

    if (tool === "pen" || tool === "highlighter") {
      draftPathRef.current?.setAttribute("d", pointsToSvgPath(pts));
    } else if (tool === "line") {
      draftPathRef.current?.setAttribute(
        "d",
        `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`,
      );
    } else if (tool === "rect" && draftRectRef.current) {
      draftRectRef.current.setAttribute("x", String(Math.min(pts[0].x, pt.x)));
      draftRectRef.current.setAttribute("y", String(Math.min(pts[0].y, pt.y)));
      draftRectRef.current.setAttribute("width", String(Math.abs(pt.x - pts[0].x)));
      draftRectRef.current.setAttribute("height", String(Math.abs(pt.y - pts[0].y)));
    } else if (tool === "circle" && draftEllipseRef.current) {
      draftEllipseRef.current.setAttribute("cx", String((pts[0].x + pt.x) / 2));
      draftEllipseRef.current.setAttribute("cy", String((pts[0].y + pt.y) / 2));
      draftEllipseRef.current.setAttribute("rx", String(Math.abs(pt.x - pts[0].x) / 2));
      draftEllipseRef.current.setAttribute("ry", String(Math.abs(pt.y - pts[0].y) / 2));
    }
  };

  const handleStagePointerUp = () => {
    isErasingRef.current = false;
    if (panDragRef.current) {
      setPan({ x: panDragRef.current.curX, y: panDragRef.current.curY });
      panDragRef.current = null;
    }
    cropDragRef.current = null;
    const pts = activePointsRef.current;
    if (
      pts.length > 0 &&
      (tool === "pen" ||
        tool === "highlighter" ||
        tool === "line" ||
        tool === "rect" ||
        tool === "circle")
    ) {
      const committed: DoodleItem = {
        id: `d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool,
        color,
        size: brushSize,
        points: [...pts],
      };
      setDoodles((prev) => [...prev, committed]);
      setRedoStack([]);
    }
    activePointsRef.current = [];
    clearDraftSvg();
  };

  const imgSrc =
    croppedDataUrl ??
    (srcMode === "media"
      ? mediaUrl(current.path, current.modifiedMs)
      : thumbUrl(current.path, 512, current.modifiedMs));

  const toolButtons: { id: ToolMode; label: string; icon: string }[] = [
    { id: "pan", label: "Pan / View", icon: ArrowLeft01Icon },
    { id: "pen", label: "Doodle Pen", icon: PencilIcon },
    { id: "highlighter", label: "Highlighter", icon: HighlighterIcon },
    { id: "line", label: "Line", icon: MinusSignIcon },
    { id: "rect", label: "Rectangle", icon: SquareIcon },
    { id: "circle", label: "Circle", icon: CircleIcon },
    { id: "text", label: "Add Text", icon: TextIcon },
    { id: "eraser", label: "Eraser", icon: EraserIcon },
    { id: "crop", label: "Crop", icon: CropIcon },
  ];

  const isRot90 = ((rotation % 360) + 360) % 360 === 90 || ((rotation % 360) + 360) % 360 === 270;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-neutral-100 dark:bg-[#121212] select-none">
      {/* Primary Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/8 bg-white px-3 py-1.5 text-xs dark:border-white/10 dark:bg-[#1c1c1c]">
        <div className="flex min-w-0 items-center gap-1.5">
          {list.length > 1 && (
            <>
              <button
                type="button"
                title="Previous image"
                onClick={goPrev}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} className="size-4" />
              </button>
              <span className="rounded-md bg-black/6 px-1.5 py-0.5 text-[11px] tabular-nums dark:bg-white/10">
                {currentIndex + 1}/{list.length}
              </span>
              <button
                type="button"
                title="Next image"
                onClick={goNext}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
              >
                <HugeiconsIcon icon={ArrowRight01Icon} className="size-4" />
              </button>
            </>
          )}
          <span className="ml-1 truncate font-semibold">{current.name}</span>
          <span className="hidden text-[11px] text-neutral-500 xl:inline dark:text-neutral-400">
            {orientedSize[0] > 0 ? `${orientedSize[0]}×${orientedSize[1]} · ` : ""}
            {formatBytes(current.size)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {toolButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              title={btn.label}
              onClick={() => {
                setTool(btn.id);
                if (btn.id !== "crop") setCropRect(null);
              }}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-medium ${
                tool === btn.id
                  ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                  : "hover:bg-black/8 dark:hover:bg-white/10"
              }`}
            >
              {btn.id === "pan" ? (
                <span>View</span>
              ) : (
                <HugeiconsIcon icon={btn.icon} className="size-3.5" />
              )}
            </button>
          ))}

          <div className="mx-1 h-4 w-px bg-black/10 dark:bg-white/12" />

          <button
            type="button"
            title="Rotate Left 90°"
            onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={RotateLeft01Icon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Rotate Right 90°"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={RotateLeft01Icon} className="size-3.5 -scale-x-100" />
          </button>
          <button
            type="button"
            title="Flip Horizontal"
            onClick={() => setFlipH((v) => !v)}
            className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-lg ${
              flipH ? "bg-black/12 dark:bg-white/18" : "hover:bg-black/8 dark:hover:bg-white/10"
            }`}
          >
            <HugeiconsIcon icon={FlipHorizontalIcon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Flip Vertical"
            onClick={() => setFlipV((v) => !v)}
            className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-lg ${
              flipV ? "bg-black/12 dark:bg-white/18" : "hover:bg-black/8 dark:hover:bg-white/10"
            }`}
          >
            <HugeiconsIcon icon={FlipVerticalIcon} className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowAdjust((v) => !v)}
            className={`h-7 cursor-pointer rounded-lg px-2 text-[11px] font-medium ${
              showAdjust
                ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                : "bg-black/5 hover:bg-black/10 dark:bg-white/8 dark:hover:bg-white/14"
            }`}
          >
            Adjust
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Undo doodle (Ctrl+Z)"
            disabled={doodles.length === 0}
            onClick={handleUndo}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 disabled:opacity-35 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={UndoIcon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Redo doodle (Ctrl+Shift+Z)"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 disabled:opacity-35 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={RedoIcon} className="size-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-black/10 dark:bg-white/12" />

          <button
            type="button"
            title="Zoom out (-)"
            onClick={() => setZoom((z) => Math.max(0.2, Number((z - 0.25).toFixed(2))))}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={MinusSignIcon} className="size-3.5" />
          </button>
          <button
            type="button"
            title="Reset zoom (0)"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="min-w-11 cursor-pointer rounded-lg px-1.5 py-1 text-[11px] font-medium tabular-nums hover:bg-black/8 dark:hover:bg-white/10"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            title="Zoom in (+)"
            onClick={() => setZoom((z) => Math.min(8, Number((z + 0.25).toFixed(2))))}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={Add01Icon} className="size-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-black/10 dark:bg-white/12" />

          <button
            type="button"
            disabled={saving || !hasEdits}
            onClick={() => handleSave(false)}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-neutral-900 px-2.5 text-[11px] font-semibold text-white hover:bg-neutral-800 disabled:opacity-45 dark:bg-white dark:text-neutral-950"
          >
            <HugeiconsIcon icon={FloppyDiskIcon} className="size-3.5" />
            <span>{saving ? "Saving…" : "Save"}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave(true)}
            className="h-7 cursor-pointer rounded-lg bg-black/6 px-2 text-[11px] font-medium hover:bg-black/12 dark:bg-white/10 dark:hover:bg-white/16"
          >
            Save Copy
          </button>
          <button
            type="button"
            title="Open externally"
            onClick={() => api.openPath(current.path).catch(() => {})}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-black/8 dark:hover:bg-white/10"
          >
            <HugeiconsIcon icon={Share01Icon} className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Contextual Secondary Bar */}
      {(tool !== "pan" || showAdjust) && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-black/8 bg-neutral-50 px-4 py-1.5 text-xs dark:border-white/8 dark:bg-[#181818]">
          {tool !== "pan" && tool !== "crop" && (
            <>
              <div className="flex items-center gap-1">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => setColor(c)}
                    style={{ backgroundColor: c }}
                    className={`size-4.5 cursor-pointer rounded-full border ${
                      color === c
                        ? "scale-115 border-neutral-900 ring-2 ring-neutral-900/30 dark:border-white dark:ring-white/40"
                        : "border-black/20 dark:border-white/25"
                    }`}
                  />
                ))}
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="ml-1 size-5 cursor-pointer rounded border-0 bg-transparent p-0"
                  title="Custom color"
                />
              </div>

              <label className="flex items-center gap-2 text-[11px]">
                <span className="text-neutral-500">Size {brushSize}px</span>
                <input
                  type="range"
                  min={1}
                  max={36}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-24 accent-neutral-900 dark:accent-white"
                />
              </label>

              {doodles.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDoodles([]);
                    setRedoStack([]);
                  }}
                  className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] text-rose-500 hover:bg-rose-500/10"
                >
                  Clear Doodles
                </button>
              )}
            </>
          )}

          {tool === "crop" && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-neutral-500">Drag on image to crop:</span>
              {(["free", "1:1", "16:9", "4:3"] as const).map((aspect) => (
                <button
                  key={aspect}
                  type="button"
                  onClick={() => setCropAspect(aspect)}
                  className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium ${
                    cropAspect === aspect
                      ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                      : "bg-black/6 dark:bg-white/10"
                  }`}
                >
                  {aspect}
                </button>
              ))}
              <button
                type="button"
                disabled={!cropRect || cropRect.w < 4 || cropRect.h < 4}
                onClick={applyCrop}
                className="cursor-pointer rounded-md bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white disabled:opacity-40"
              >
                Apply Crop
              </button>
              <button
                type="button"
                onClick={() => {
                  setCropRect(null);
                  setTool("pan");
                }}
                className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] hover:bg-black/8 dark:hover:bg-white/10"
              >
                Cancel
              </button>
            </div>
          )}

          {showAdjust && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px]">
                <span className="text-neutral-500">Bright</span>
                <input
                  type="range"
                  min={40}
                  max={180}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-20"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px]">
                <span className="text-neutral-500">Contrast</span>
                <input
                  type="range"
                  min={40}
                  max={180}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-20"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px]">
                <span className="text-neutral-500">Sat</span>
                <input
                  type="range"
                  min={0}
                  max={200}
                  value={saturation}
                  onChange={(e) => setSaturation(Number(e.target.value))}
                  className="w-20"
                />
              </label>
              <div className="flex items-center gap-1">
                {(["normal", "grayscale", "sepia", "vivid", "invert"] as FilterPreset[]).map(
                  (p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPreset(p)}
                      className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] capitalize ${
                        preset === p
                          ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                          : "bg-black/6 dark:bg-white/10"
                      }`}
                    >
                      {p}
                    </button>
                  ),
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setBrightness(100);
                  setContrast(100);
                  setSaturation(100);
                  setPreset("normal");
                }}
                className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] text-neutral-500 hover:bg-black/8 dark:hover:bg-white/10"
              >
                Reset
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main GPU-Accelerated Image Stage */}
      <div
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.15 : -0.15;
          setZoom((z) => Math.max(0.2, Math.min(8, Number((z + delta).toFixed(2)))));
        }}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 ${
          tool === "pan"
            ? "cursor-grab active:cursor-grabbing"
            : tool === "eraser"
              ? "cursor-pointer"
              : "cursor-crosshair"
        }`}
      >
        {srcMode === "error" ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-black/10 bg-white p-6 text-center dark:border-white/10 dark:bg-[#1e1e1e]">
            <div className="text-sm font-medium">
              Could not load this image in the built-in viewer.
            </div>
            <button
              type="button"
              onClick={() => api.openPath(current.path).catch(() => {})}
              className="cursor-pointer rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
            >
              Open Externally
            </button>
          </div>
        ) : (
          <div
            ref={panWrapRef}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
            className="relative flex items-center justify-center shadow-xl"
          >
            <img
              ref={imgRef}
              key={`${current.path}:${srcMode}:${croppedDataUrl ? "crop" : "raw"}`}
              src={imgSrc}
              alt={current.name}
              crossOrigin="anonymous"
              draggable={false}
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth > 0 && im.naturalHeight > 0) {
                  setImgDimensions([im.naturalWidth, im.naturalHeight]);
                }
              }}
              onError={() => {
                if (srcMode === "media") setSrcMode("thumb");
                else setSrcMode("error");
              }}
              style={{
                filter: filterString,
                transform: `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
              }}
              className={`block object-contain ${
                isRot90 ? "max-h-[75vw] max-w-[68vh]" : "max-h-[74vh] max-w-[84vw]"
              }`}
            />

            {/* Vector SVG Doodle Layer (Zero Canvas Reallocation!) */}
            {orientedSize[0] > 0 && (
              <svg
                ref={svgRef}
                viewBox={`0 0 ${orientedSize[0]} ${orientedSize[1]}`}
                className={`absolute inset-0 h-full w-full ${
                  tool === "eraser" ? "pointer-events-auto" : "pointer-events-none"
                }`}
              >
                {doodles.map((item) => {
                  const eraseHandler =
                    tool === "eraser"
                      ? {
                          onPointerDown: (e: React.PointerEvent) => {
                            e.stopPropagation();
                            isErasingRef.current = true;
                            setDoodles((prev) => prev.filter((d) => d.id !== item.id));
                          },
                          onPointerEnter: () => {
                            if (isErasingRef.current) {
                              setDoodles((prev) => prev.filter((d) => d.id !== item.id));
                            }
                          },
                          className: "cursor-pointer pointer-events-auto",
                        }
                      : {};
                  if (item.tool === "pen" || item.tool === "highlighter" || item.tool === "line") {
                    const d =
                      item.tool === "line" && item.points.length >= 2
                        ? `M ${item.points[0].x} ${item.points[0].y} L ${item.points[item.points.length - 1].x} ${item.points[item.points.length - 1].y}`
                        : pointsToSvgPath(item.points);
                    return (
                      <path
                        key={item.id}
                        d={d}
                        fill="none"
                        stroke={item.color}
                        strokeOpacity={item.tool === "highlighter" ? 0.38 : 1}
                        strokeWidth={item.tool === "highlighter" ? item.size * 2.6 : item.size}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        {...eraseHandler}
                      />
                    );
                  }
                  if (item.tool === "rect" && item.points.length >= 2) {
                    const p0 = item.points[0];
                    const p1 = item.points[item.points.length - 1];
                    return (
                      <rect
                        key={item.id}
                        x={Math.min(p0.x, p1.x)}
                        y={Math.min(p0.y, p1.y)}
                        width={Math.abs(p1.x - p0.x)}
                        height={Math.abs(p1.y - p0.y)}
                        fill="none"
                        stroke={item.color}
                        strokeWidth={item.size}
                        {...eraseHandler}
                      />
                    );
                  }
                  if (item.tool === "circle" && item.points.length >= 2) {
                    const p0 = item.points[0];
                    const p1 = item.points[item.points.length - 1];
                    return (
                      <ellipse
                        key={item.id}
                        cx={(p0.x + p1.x) / 2}
                        cy={(p0.y + p1.y) / 2}
                        rx={Math.max(1, Math.abs(p1.x - p0.x) / 2)}
                        ry={Math.max(1, Math.abs(p1.y - p0.y) / 2)}
                        fill="none"
                        stroke={item.color}
                        strokeWidth={item.size}
                        {...eraseHandler}
                      />
                    );
                  }
                  if (item.tool === "text" && item.text && item.points[0]) {
                    return (
                      <text
                        key={item.id}
                        x={item.points[0].x}
                        y={item.points[0].y}
                        fill={item.color}
                        fontSize={Math.max(16, item.size * 4)}
                        fontWeight="600"
                        dominantBaseline="hanging"
                        {...eraseHandler}
                      >
                        {item.text}
                      </text>
                    );
                  }
                  return null;
                })}

                {/* Active stroke updated directly via DOM ref (0 React renders while drawing) */}
                <path
                  ref={draftPathRef}
                  d=""
                  fill="none"
                  stroke={color}
                  strokeOpacity={tool === "highlighter" ? 0.38 : 1}
                  strokeWidth={tool === "highlighter" ? brushSize * 2.6 : brushSize}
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
                  strokeWidth={brushSize}
                />
                <ellipse
                  ref={draftEllipseRef}
                  cx={0}
                  cy={0}
                  rx={0}
                  ry={0}
                  fill="none"
                  stroke={color}
                  strokeWidth={brushSize}
                />
              </svg>
            )}

            {tool === "crop" && cropRect && cropRect.w > 2 && cropRect.h > 2 && (
              <div
                style={{
                  left: `${(cropRect.x / Math.max(1, orientedSize[0])) * 100}%`,
                  top: `${(cropRect.y / Math.max(1, orientedSize[1])) * 100}%`,
                  width: `${(cropRect.w / Math.max(1, orientedSize[0])) * 100}%`,
                  height: `${(cropRect.h / Math.max(1, orientedSize[1])) * 100}%`,
                }}
                className="pointer-events-none absolute border-2 border-dashed border-white bg-white/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
              />
            )}

            {textDraft && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (textDraft.value.trim()) {
                    setDoodles((prev) => [
                      ...prev,
                      {
                        id: `d-${Date.now()}`,
                        tool: "text",
                        color,
                        size: brushSize,
                        points: [textDraft.pt],
                        text: textDraft.value.trim(),
                      },
                    ]);
                    setRedoStack([]);
                  }
                  setTextDraft(null);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  left: `${(textDraft.pt.x / Math.max(1, orientedSize[0])) * 100}%`,
                  top: `${(textDraft.pt.y / Math.max(1, orientedSize[1])) * 100}%`,
                }}
                className="absolute z-10 flex items-center gap-1 rounded-lg bg-black/85 p-1"
              >
                <input
                  type="text"
                  autoFocus
                  value={textDraft.value}
                  onChange={(e) =>
                    setTextDraft((t) => (t ? { ...t, value: e.target.value } : null))
                  }
                  placeholder="Type text…"
                  className="w-36 rounded bg-white px-2 py-0.5 text-xs text-neutral-900 outline-none"
                />
                <button
                  type="submit"
                  className="cursor-pointer rounded bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-white"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setTextDraft(null)}
                  className="cursor-pointer px-1 text-xs text-white"
                >
                  ×
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Thumbnail Strip */}
      {list.length > 1 && (
        <div className="shrink-0 border-t border-black/8 bg-white dark:border-white/10 dark:bg-[#1a1a1a]">
          <div className="flex items-center justify-between px-3 py-1 text-[11px] text-neutral-500">
            <span>Folder Images ({list.length})</span>
            <button
              type="button"
              onClick={() => setShowStrip((v) => !v)}
              className="cursor-pointer hover:text-neutral-900 dark:hover:text-white"
            >
              {showStrip ? "Hide Strip" : "Show Strip"}
            </button>
          </div>
          {showStrip && (
            <div className="rf-scroll flex h-15 items-center gap-2 overflow-x-auto px-3 pb-2">
              {list.slice(0, 120).map((img) => {
                const active = img.path === current.path;
                return (
                  <button
                    key={img.path}
                    type="button"
                    onClick={() => onSelectEntry(img)}
                    title={img.name}
                    className={`size-11 shrink-0 cursor-pointer overflow-hidden rounded-lg ring-2 ${
                      active
                        ? "ring-neutral-900 dark:ring-white"
                        : "opacity-60 ring-transparent hover:opacity-100"
                    }`}
                  >
                    <img
                      src={thumbUrl(img.path, 96, img.modifiedMs)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
