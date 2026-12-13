import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaticIcon as HugeiconsIcon } from "@/components/StaticIcon";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Camera01Icon,
  ClosedCaptionIcon,
  FileVideoIcon,
  Maximize01Icon,
  PauseIcon,
  PlayIcon,
  Share01Icon,
  VolumeHighIcon,
  VolumeMute01Icon,
} from "@/lib/icons";
import { api, formatBytes, getParentPath, httpVideoUrl } from "@/lib/ipc";
import { toast } from "@/components/static-ui/glass-toast";
import type { FileEntry, MediaServerInfo, SubtitleTrackInfo } from "@/types/explorer";

interface VideoViewerProps {
  entry: FileEntry;
  videos: FileEntry[];
  mediaServer: MediaServerInfo | null;
  onSelectEntry: (entry: FileEntry) => void;
  onRefreshCurrentDir?: () => void;
}

interface VttCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(ts: string): number {
  const clean = ts.trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 3) {
    return (
      Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2])
    );
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(clean) || 0;
}

function parseWebVtt(vtt: string): VttCue[] {
  const cues: VttCue[] = [];
  const blocks = vtt.replace(/\r\n/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trimEnd());
    const arrowIdx = lines.findIndex((l) => l.includes("-->"));
    if (arrowIdx < 0) continue;
    const [startStr, rest] = lines[arrowIdx].split("-->");
    const endStr = rest.trim().split(/\s+/)[0];
    const start = parseTimestamp(startStr);
    const end = parseTimestamp(endStr);
    const text = lines
      .slice(arrowIdx + 1)
      .join("\n")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (text && Number.isFinite(start) && Number.isFinite(end)) {
      cues.push({ start, end, text });
    }
  }
  return cues;
}

function srtTextToVtt(srt: string): string {
  const norm = srt.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const blocks = norm.split(/\n{2,}/);
  const out = ["WEBVTT", ""];
  for (const b of blocks) {
    const lines = b.split("\n");
    if (lines.length === 0) continue;
    const idx = /^\d+$/.test(lines[0].trim()) && lines.length > 1 ? 1 : 0;
    for (let i = idx; i < lines.length; i++) {
      out.push(i === idx && lines[i].includes("-->") ? lines[i].replace(/,/g, ".") : lines[i]);
    }
    out.push("");
  }
  return out.join("\n");
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function VideoViewer({
  entry,
  videos,
  mediaServer,
  onSelectEntry,
  onRefreshCurrentDir,
}: VideoViewerProps) {
  const list = useMemo(() => (videos.length > 0 ? videos : [entry]), [videos, entry]);
  const currentIndex = Math.max(
    0,
    list.findIndex((item) => item.path === entry.path),
  );
  const current = list[currentIndex] ?? entry;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);
  const seekSliderRef = useRef<HTMLInputElement | null>(null);
  const currentTimeRef = useRef(0);

  const [playing, setPlaying] = useState(true);
  const [duration, setDuration] = useState(0);
  const [activeCueText, setActiveCueText] = useState("");
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const [videoDimensions, setVideoDimensions] = useState<[number, number] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [useTranscode, setUseTranscode] = useState(false);
  const [transcodeStart, setTranscodeStart] = useState(0);
  const [localServer, setLocalServer] = useState<MediaServerInfo | null>(mediaServer);

  useEffect(() => {
    if (mediaServer && mediaServer.port > 0) {
      setLocalServer(mediaServer);
      return;
    }
    api.getMediaServerInfo().then(setLocalServer).catch(() => {});
  }, [mediaServer]);

  const [tracks, setTracks] = useState<SubtitleTrackInfo[]>([]);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [cues, setCues] = useState<VttCue[]>([]);
  const [subMenuOpen, setSubMenuOpen] = useState(false);
  const [subSize, setSubSize] = useState<"sm" | "md" | "lg">("md");
  const [subOffsetSec, setSubOffsetSec] = useState(0);

  // Reset state & discover subtitles when video changes
  useEffect(() => {
    setPlaying(true);
    currentTimeRef.current = 0;
    if (timeLabelRef.current) timeLabelRef.current.textContent = "0:00";
    if (seekSliderRef.current) seekSliderRef.current.value = "0";
    setActiveCueText("");
    setDuration(0);
    setVideoDimensions(null);
    setLoadError(false);
    setUseTranscode(false);
    setTranscodeStart(0);
    setTracks([]);
    setActiveTrackId(null);
    setCues([]);
    setSubOffsetSec(0);

    let cancelled = false;
    api
      .listVideoSubtitles(current.path)
      .then((found) => {
        if (cancelled) return;
        setTracks(found);
        const autoMatch = found.find((t) => t.isMatching);
        if (autoMatch) {
          setActiveTrackId(autoMatch.id);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [current.path]);

  // Load selected subtitle track into VttCues
  useEffect(() => {
    if (!activeTrackId || activeTrackId === "custom") {
      if (!activeTrackId) setCues([]);
      return;
    }
    const track = tracks.find((t) => t.id === activeTrackId);
    if (!track) return;
    let cancelled = false;
    api
      .loadSubtitleVtt(track.sourceKind, track.path, track.streamIndex)
      .then((vtt) => {
        if (!cancelled) setCues(parseWebVtt(vtt));
      })
      .catch((err) => {
        if (!cancelled) {
          setCues([]);
          toast.error(`Failed loading subtitles: ${String(err)}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTrackId, tracks]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || loadError) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }, [loadError]);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      if (useTranscode) {
        const next = Math.max(0, transcodeStart + v.currentTime + delta);
        setTranscodeStart(next);
        currentTimeRef.current = next;
        if (timeLabelRef.current) timeLabelRef.current.textContent = formatDuration(next);
        if (seekSliderRef.current) seekSliderRef.current.value = String(next);
        return;
      }
      v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
    },
    [useTranscode, transcodeStart],
  );

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  }, []);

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
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT")) {
        return;
      }
      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        setActiveTrackId((prev) =>
          prev ? null : tracks[0]?.id ?? null,
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, seekBy, toggleFullscreen, tracks]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = playbackRate;
  }, [playbackRate]);

  const updatePlaybackUi = useCallback(
    (t: number) => {
      currentTimeRef.current = t;
      if (timeLabelRef.current) {
        timeLabelRef.current.textContent = formatDuration(t);
      }
      if (seekSliderRef.current) {
        seekSliderRef.current.value = String(Math.min(t, duration || t));
      }
      if (!activeTrackId || cues.length === 0) {
        setActiveCueText((prev) => (prev === "" ? prev : ""));
        return;
      }
      const adj = t - subOffsetSec;
      const nextCue = cues
        .filter((c) => adj >= c.start && adj <= c.end)
        .map((c) => c.text)
        .join("\n");
      setActiveCueText((prev) => (prev === nextCue ? prev : nextCue));
    },
    [activeTrackId, cues, subOffsetSec, duration],
  );

  useEffect(() => {
    updatePlaybackUi(currentTimeRef.current);
  }, [activeTrackId, cues, subOffsetSec, updatePlaybackUi]);

  const handleSnapshot = async () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0 || v.videoHeight === 0) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/png");
      const parent = getParentPath(current.path) ?? "/";
      const stem = current.name.replace(/\.[^.]+$/, "");
      const outPath = `${parent}/${stem}_frame_${Math.floor(currentTimeRef.current)}s.png`;
      const saved = await api.saveImageData(outPath, dataUrl);
      onRefreshCurrentDir?.();
      toast.success(`Saved snapshot: ${saved.name}`);
    } catch (err) {
      toast.error(`Snapshot failed: ${String(err)}`);
    }
  };

  const handleCustomSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    const vtt = file.name.toLowerCase().endsWith(".vtt") ? raw : srtTextToVtt(raw);
    setCues(parseWebVtt(vtt));
    setActiveTrackId("custom");
    setSubMenuOpen(false);
    toast.success(`Loaded subtitles: ${file.name}`);
    e.target.value = "";
  };

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-neutral-950 text-white select-none"
    >
      {/* Top Info Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-black/45 px-4 text-xs">
        <div className="flex min-w-0 items-center gap-2.5">
          <HugeiconsIcon
            icon={FileVideoIcon}
            className="size-4 shrink-0 text-purple-400"
          />
          <span className="truncate font-semibold">{current.name}</span>
          {list.length > 1 && (
            <span className="rounded-full bg-white/12 px-2 py-0.5 text-[11px] tabular-nums text-neutral-200">
              {currentIndex + 1} / {list.length}
            </span>
          )}
          <span className="hidden text-[11px] text-neutral-400 sm:inline">
            {videoDimensions ? `${videoDimensions[0]}×${videoDimensions[1]} · ` : ""}
            {formatBytes(current.size)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {list.length > 1 && (
            <>
              <button
                type="button"
                title="Previous video"
                onClick={goPrev}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg bg-white/8 hover:bg-white/16"
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} className="size-4" />
              </button>
              <button
                type="button"
                title="Next video"
                onClick={goNext}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg bg-white/8 hover:bg-white/16"
              >
                <HugeiconsIcon icon={ArrowRight01Icon} className="size-4" />
              </button>
            </>
          )}
          <button
            type="button"
            title="Toggle compatibility transcode mode (for HEVC/AC3/AVI/MKV)"
            onClick={() => {
              setLoadError(false);
              setTranscodeStart(0);
              setUseTranscode((v) => !v);
            }}
            className={`h-7 cursor-pointer rounded-lg px-2.5 text-[11px] font-medium ${
              useTranscode
                ? "bg-purple-500 text-white"
                : "bg-white/8 text-neutral-300 hover:bg-white/16"
            }`}
          >
            {useTranscode ? "Compat: On" : "Compat"}
          </button>
          <button
            type="button"
            title="Capture frame snapshot"
            onClick={handleSnapshot}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-white/8 px-2.5 text-[11px] font-medium hover:bg-white/16"
          >
            <HugeiconsIcon icon={Camera01Icon} className="size-3.5" />
            <span className="hidden md:inline">Snapshot</span>
          </button>
          <button
            type="button"
            onClick={() => api.openPath(current.path).catch(() => {})}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-white/10 px-2.5 text-[11px] font-medium hover:bg-white/18"
          >
            <HugeiconsIcon icon={Share01Icon} className="size-3.5" />
            <span className="hidden sm:inline">Open Externally</span>
          </button>
        </div>
      </header>

      {/* Video Stage + Subtitle Overlay */}
      <div
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black p-2"
      >
        {loadError ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-white/12 bg-white/6 p-6 text-center"
          >
            <HugeiconsIcon icon={FileVideoIcon} className="size-10 text-purple-400" />
            <div className="text-sm font-medium">
              Cannot play this video codec in the built-in player.
            </div>
            <button
              type="button"
              onClick={() => api.openPath(current.path).catch(() => {})}
              className="cursor-pointer rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-neutral-900"
            >
              Open in External Player
            </button>
          </div>
        ) : !localServer || localServer.port === 0 ? (
          <div className="text-xs text-neutral-400">Starting media stream…</div>
        ) : (
          <video
            ref={videoRef}
            key={`${current.path}:${useTranscode ? `t:${transcodeStart}` : "native"}`}
            src={httpVideoUrl(localServer, current.path, useTranscode, transcodeStart)}
            crossOrigin="anonymous"
            autoPlay
            loop={loop}
            playsInline
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) =>
              updatePlaybackUi(
                useTranscode
                  ? transcodeStart + e.currentTarget.currentTime
                  : e.currentTarget.currentTime,
              )
            }
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (Number.isFinite(v.duration) && v.duration > 0) {
                setDuration(v.duration);
              }
              setVideoDimensions([v.videoWidth, v.videoHeight]);
              v.volume = volume;
              v.muted = muted;
              v.playbackRate = playbackRate;
            }}
            onError={() => {
              if (!useTranscode) {
                setUseTranscode(true);
                setTranscodeStart(0);
              } else {
                setLoadError(true);
              }
            }}
            className="max-h-full max-w-full outline-none"
          />
        )}

        {/* Active Subtitle Cue */}
        {activeCueText && (
          <div className="pointer-events-none absolute right-6 bottom-5 left-6 flex justify-center">
            <div
              className={`max-w-3xl rounded-lg bg-black/78 px-3.5 py-1.5 text-center leading-snug whitespace-pre-line text-white shadow-lg ${
                subSize === "sm"
                  ? "text-xs"
                  : subSize === "lg"
                    ? "text-xl font-medium"
                    : "text-base font-medium"
              }`}
            >
              {activeCueText}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Transport Controls */}
      <div className="relative shrink-0 border-t border-white/10 bg-[#141414] px-4 py-2.5 text-xs">
        {/* Seek Slider */}
        <div className="mb-2 flex items-center gap-3">
          <span
            ref={timeLabelRef}
            className="w-12 text-right font-mono text-[11px] tabular-nums text-neutral-300"
          >
            0:00
          </span>
          <input
            ref={seekSliderRef}
            type="range"
            min={0}
            max={Math.max(0.1, duration)}
            step={0.1}
            defaultValue={0}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (useTranscode) {
                setTranscodeStart(val);
              } else if (videoRef.current) {
                videoRef.current.currentTime = val;
              }
              updatePlaybackUi(val);
            }}
            className="h-1.5 flex-1 cursor-pointer accent-purple-400"
          />
          <span className="w-12 font-mono text-[11px] tabular-nums text-neutral-400">
            {formatDuration(duration)}
          </span>
        </div>

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Back 10s (J / Left)"
              onClick={() => seekBy(-10)}
              className="cursor-pointer rounded-lg bg-white/8 px-2 py-1 text-[11px] font-medium hover:bg-white/16"
            >
              -10s
            </button>
            <button
              type="button"
              title={playing ? "Pause (Space)" : "Play (Space)"}
              onClick={togglePlay}
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-white text-neutral-950 hover:bg-neutral-200"
            >
              <HugeiconsIcon
                icon={playing ? PauseIcon : PlayIcon}
                className="size-4"
              />
            </button>
            <button
              type="button"
              title="Forward 10s (L / Right)"
              onClick={() => seekBy(10)}
              className="cursor-pointer rounded-lg bg-white/8 px-2 py-1 text-[11px] font-medium hover:bg-white/16"
            >
              +10s
            </button>

            {/* Volume */}
            <div className="ml-2 flex items-center gap-1.5">
              <button
                type="button"
                title={muted ? "Unmute (M)" : "Mute (M)"}
                onClick={() => setMuted((m) => !m)}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg hover:bg-white/12"
              >
                <HugeiconsIcon
                  icon={muted || volume === 0 ? VolumeMute01Icon : VolumeHighIcon}
                  className="size-4"
                />
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  if (val > 0 && muted) setMuted(false);
                }}
                aria-label="Volume"
                className="w-20 cursor-pointer accent-white"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Speed */}
            <select
              aria-label="Playback speed"
              value={playbackRate}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
              className="h-7 cursor-pointer rounded-lg bg-white/10 px-2 text-[11px] text-white outline-none hover:bg-white/16"
            >
              {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                <option key={r} value={r} className="bg-neutral-900 text-white">
                  {r}x
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              className={`h-7 cursor-pointer rounded-lg px-2.5 text-[11px] font-medium ${
                loop
                  ? "bg-purple-500 text-white"
                  : "bg-white/10 text-neutral-300 hover:bg-white/16"
              }`}
            >
              Loop
            </button>

            {/* Subtitles Menu */}
            <div className="relative">
              <button
                type="button"
                title="Subtitles (C)"
                onClick={() => setSubMenuOpen((v) => !v)}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium ${
                  activeTrackId
                    ? "bg-purple-500 text-white"
                    : "bg-white/10 text-neutral-300 hover:bg-white/16"
                }`}
              >
                <HugeiconsIcon icon={ClosedCaptionIcon} className="size-3.5" />
                <span>Subtitles</span>
              </button>

              {subMenuOpen && (
                <div className="absolute right-0 bottom-9 z-30 w-68 rounded-xl border border-white/12 bg-neutral-900/98 p-2.5 text-xs shadow-2xl">
                  <div className="mb-1.5 font-semibold text-neutral-200">
                    Subtitle Tracks
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTrackId(null);
                        setSubMenuOpen(false);
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1 text-left ${
                        !activeTrackId ? "bg-white/15 font-semibold" : "hover:bg-white/8"
                      }`}
                    >
                      <span>Off</span>
                    </button>
                    {tracks.map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => {
                          setActiveTrackId(tr.id);
                          setSubMenuOpen(false);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1 text-left ${
                          activeTrackId === tr.id
                            ? "bg-purple-500/35 font-semibold text-white"
                            : "hover:bg-white/8 text-neutral-300"
                        }`}
                      >
                        <span className="truncate">{tr.label}</span>
                      </button>
                    ))}
                    {activeTrackId === "custom" && (
                      <div className="rounded-lg bg-purple-500/35 px-2 py-1 font-semibold">
                        Custom Subtitle Loaded
                      </div>
                    )}
                  </div>

                  <div className="my-2 border-t border-white/10 pt-2">
                    <input
                      ref={subInputRef}
                      type="file"
                      accept=".srt,.vtt"
                      onChange={handleCustomSubtitleFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => subInputRef.current?.click()}
                      className="w-full cursor-pointer rounded-lg bg-white/10 px-2.5 py-1.5 text-center text-[11px] font-medium hover:bg-white/18"
                    >
                      Load .SRT / .VTT File…
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-neutral-400">
                    <span>Size</span>
                    <div className="flex gap-1">
                      {(["sm", "md", "lg"] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setSubSize(sz)}
                          className={`cursor-pointer rounded px-1.5 py-0.5 uppercase ${
                            subSize === sz ? "bg-white text-black font-semibold" : "bg-white/10"
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
                    <span>Sync ({subOffsetSec >= 0 ? "+" : ""}{subOffsetSec.toFixed(1)}s)</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setSubOffsetSec((s) => Number((s - 0.5).toFixed(1)))}
                        className="cursor-pointer rounded bg-white/10 px-1.5 py-0.5 hover:bg-white/20"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubOffsetSec(0)}
                        className="cursor-pointer rounded bg-white/10 px-1.5 py-0.5 hover:bg-white/20"
                      >
                        0
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubOffsetSec((s) => Number((s + 0.5).toFixed(1)))}
                        className="cursor-pointer rounded bg-white/10 px-1.5 py-0.5 hover:bg-white/20"
                      >
                        +0.5s
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              title="Fullscreen (F)"
              onClick={toggleFullscreen}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg bg-white/10 hover:bg-white/18"
            >
              <HugeiconsIcon icon={Maximize01Icon} className="size-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
