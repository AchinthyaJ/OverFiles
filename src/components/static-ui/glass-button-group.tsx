import { Toolbar, ToolbarButton, ToolbarSeparator } from '@ui-sdk/react/toolbar';
import { Children, createContext, useContext, type ButtonHTMLAttributes, type HTMLAttributes, type ReactElement } from 'react';
const Size = createContext('md');
type Props = HTMLAttributes<HTMLDivElement> & {size?: 'sm' | 'md' | 'lg'; material?: string; tint?: number; tempo?: string; orientation?: 'horizontal' | 'vertical'; disabled?: boolean; loop?: boolean};
export function GlassButtonGroup({size = 'md', material: _m, tint: _t, tempo: _tempo, orientation = 'horizontal', disabled, loop, className = '', children, ...rest}: Props) {
  return <Size.Provider value={size}><Toolbar orientation={orientation} disabled={disabled} loop={loop} className={`inline-flex shrink-0 items-center gap-0.5 rounded-[12px] border border-black/8 bg-white/70 p-0.5 shadow-sm dark:border-white/10 dark:bg-white/8 ${className}`} {...rest}>{children}</Toolbar></Size.Provider>;
}
export function GlassButtonGroupItem({asChild, reveal, children, className = '', ...rest}: ButtonHTMLAttributes<HTMLButtonElement> & {asChild?: boolean; reveal?: string}) {
  const size = useContext(Size);
  return <ToolbarButton type="button" aria-label={reveal} title={reveal} render={asChild ? Children.only(children) as ReactElement : undefined} className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-2.5 font-medium hover:bg-black/6 dark:hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-neutral-500 dark:focus-visible:ring-neutral-400 disabled:opacity-40 disabled:cursor-not-allowed [&_svg]:size-[18px] ${size === 'lg' ? 'h-8 text-sm' : size === 'sm' ? 'h-6 text-[13px]' : 'h-7 text-[13px]'} ${className}`} {...rest}>{!asChild && children}</ToolbarButton>;
}
export function GlassButtonGroupSeparator({className = ''}: {className?: string}) { return <ToolbarSeparator className={`mx-1 h-4 w-px bg-black/10 dark:bg-white/15 ${className}`} />; }
