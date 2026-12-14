import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
export type GlassSearchItem = {onSelect?: () => void; value: string; label: string; description?: string; icon?: ReactNode; keywords?: string[]; disabled?: boolean};
export type GlassSearchLayer = {value: string; label: string; icon: ReactNode; items?: GlassSearchItem[]; search?: (query: string, signal: AbortSignal) => Promise<GlassSearchItem[]>};
type Row = {item: GlassSearchItem; layer: GlassSearchLayer};
type Props = {layers: GlassSearchLayer[]; label: string; placeholder?: string; onAction?: (item: GlassSearchItem, layer: GlassSearchLayer) => unknown; onQueryChange?: (query: string) => void; className?: string; material?: string; tempo?: string; limit?: number};
export function GlassSearch({layers, label, placeholder, onAction, onQueryChange, className = '', limit = 50}: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<Row[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const local = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return [];
    return layers.flatMap(layer => (layer.items ?? []).filter(item =>
      [item.label, ...(item.keywords ?? [])].some(text => text.toLocaleLowerCase().includes(q)),
    ).slice(0, limit).map(item => ({item, layer}))).slice(0, limit);
  }, [layers, query, limit]);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return [...local, ...remote].filter(row => {
      if (row.item.disabled || seen.has(row.item.value)) return false;
      seen.add(row.item.value); return true;
    }).slice(0, limit);
  }, [local, remote, limit]);
  useEffect(() => {
    const controller = new AbortController();
    setRemote(prev => prev.length ? [] : prev); setActive(0); setError('');
    if (!query.trim()) { setBusy(false); return; }
    const searches = layers.filter(layer => layer.search);
    setBusy(searches.length > 0);
    // Local results appear immediately; only recursive disk work is debounced.
    const timer = window.setTimeout(() => {
      Promise.all(searches.map(async layer => {
        const items = await layer.search!(query, controller.signal);
        return items.map(item => ({item, layer}));
      })).then(results => {
        if (!controller.signal.aborted) setRemote(results.flat());
      }).catch(() => {
        if (!controller.signal.aborted) setError('Search failed');
      }).finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    }, 100);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, layers]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const choose = async (row: Row) => {
    try { row.item.onSelect?.(); await onAction?.(row.item, row.layer); setQuery(''); onQueryChange?.(''); setOpen(false); }
    catch { setError('Could not open this result'); }
  };
  const shown = open && Boolean(query.trim());
  const selected = Math.min(active, Math.max(0, rows.length - 1));
  return <div ref={root} className={`relative h-9 rounded-[12px] border border-black/10 shadow-sm dark:border-white/15 ${className}`}>
    <div className="flex h-full items-center gap-2 px-3"><svg aria-hidden="true" className="size-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={shown} aria-controls={`${id}-results`} aria-activedescendant={shown && rows.length ? `${id}-${selected}` : undefined} value={query} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-sm outline-none" onFocus={() => setOpen(true)} onChange={(e) => {setQuery(e.target.value); onQueryChange?.(e.target.value); setOpen(true);}} onKeyDown={(e) => {
      if (e.key === 'Escape') {e.preventDefault(); setOpen(false);}
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {e.preventDefault(); setOpen(true); setActive(Math.max(0, Math.min(rows.length - 1, selected + (e.key === 'ArrowDown' ? 1 : -1))));}
      if (e.key === 'Enter' && shown && rows[selected]) {e.preventDefault(); void choose(rows[selected]);}
    }} />{query && <button type="button" aria-label="Clear search" onClick={() => {setQuery(''); onQueryChange?.('');}}>×</button>}</div>
    {shown && <div className="absolute right-0 top-full z-50 mt-2 w-96 max-w-[80vw] overflow-hidden rounded-2xl border border-black/10 bg-[#fafafa] p-1.5 shadow-xl dark:border-white/15 dark:bg-[#242424]">
      <div id={`${id}-results`} role="listbox" aria-label="Search results" className="max-h-80 overflow-auto">
        {rows.map((row, i) => <div key={row.item.value} id={`${id}-${i}`} role="option" aria-selected={i === selected} onMouseDown={(e) => e.preventDefault()} onClick={() => void choose(row)} className={`cursor-pointer rounded-xl px-3 py-2 text-sm ${i === selected ? 'bg-black/8 dark:bg-white/15' : 'hover:bg-black/5 dark:hover:bg-white/10'}`}><div className="truncate font-medium">{row.item.label}</div><div className="truncate text-xs opacity-60">{row.item.description}</div></div>)}
      </div>{(busy || error || !rows.length) && <div role="status" className="px-3 py-2 text-xs opacity-60">{error || (busy ? 'Searching…' : 'No matching files')}</div>}
    </div>}
  </div>;
}
