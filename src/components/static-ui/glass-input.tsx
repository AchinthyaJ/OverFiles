import { useState, type InputHTMLAttributes, type Ref, type ReactNode } from 'react';
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & { ref?: Ref<HTMLInputElement>; size?: 'sm' | 'md' | 'lg'; material?: string; start?: ReactNode; end?: ReactNode; onValueChange?: (value: string) => void; clearable?: boolean; clearLabel?: string; inputClassName?: string; shake?: boolean };
export function GlassInput({size = 'md', material: _m, start, end, onValueChange, clearable = true, clearLabel = 'Clear', shake: _s, className = '', inputClassName = '', value, defaultValue, onChange, ...rest}: Props) {
  const [own, setOwn] = useState(defaultValue ?? '');
  const current = value ?? own;
  return <div className={`flex items-center gap-2 rounded-[12px] border border-black/10 bg-white/70 px-3 shadow-sm dark:border-white/15 dark:bg-white/10 [&_svg]:size-[18px] ${size === 'lg' ? 'h-9' : size === 'sm' ? 'h-7' : 'h-8'} ${className}`}>
    {start}<input value={current} className={`min-w-0 flex-1 bg-transparent text-sm outline-none ${inputClassName}`} onChange={(e) => { setOwn(e.target.value); onValueChange?.(e.target.value); onChange?.(e); }} {...rest} />
    {end}{clearable && current && !rest.disabled && !rest.readOnly ? <button type="button" aria-label={clearLabel} onMouseDown={(e) => e.preventDefault()} onClick={() => {setOwn(''); onValueChange?.('');}} className="px-1 text-neutral-500">×</button> : null}
  </div>;
}
