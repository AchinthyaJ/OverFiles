import { useEffect, useSyncExternalStore } from 'react';
type Options = {action?: {label: string; onAction: () => unknown}};
type Notice = {id: number; message: string; kind: string} & Options;
let notices: Notice[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
const dismiss = (id: number) => { notices = notices.filter(notice => notice.id !== id); emit(); };
const add = (message: string, kind: string, options?: Options) => {
  const id = ++nextId;
  notices = [...notices.slice(-3), {id, message, kind, ...options}]; emit();
  return id;
};
export const toast = { success: (message: string, options?: Options) => add(message, 'success', options), error: (message: string) => add(message, 'error'), info: (message: string) => add(message, 'info') };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => {listeners.delete(listener);}; };
const snapshot = () => notices;
function NoticeView({notice}: {notice: Notice}) {
  useEffect(() => { const timer = setTimeout(() => dismiss(notice.id), notice.kind === 'error' ? 8000 : 3500); return () => clearTimeout(timer); }, [notice]);
  return <div role={notice.kind === 'error' ? 'alert' : 'status'} className="flex items-center gap-3 rounded-2xl border border-black/10 bg-[#fafafa] px-4 py-3 text-sm shadow-lg dark:border-white/15 dark:bg-[#242424]"><span className="min-w-0 flex-1 break-words">{notice.message}</span>{notice.action && <button className="font-semibold text-neutral-900 underline dark:text-white" onClick={() => {void notice.action?.onAction(); dismiss(notice.id);}}>{notice.action.label}</button>}<button aria-label="Dismiss notification" onClick={() => dismiss(notice.id)}>×</button></div>;
}
export function GlassToaster(_props: {side?: string; align?: string}) {
  const items = useSyncExternalStore(subscribe, snapshot);
  return <div className="fixed bottom-12 right-4 z-[100] flex w-80 max-w-[90vw] flex-col gap-2">{items.map(notice => <NoticeView key={notice.id} notice={notice}/>)}</div>;
}
