import { Children, cloneElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';
export type GlassButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  material?: 'clear' | 'tinted'; size?: 'sm' | 'md' | 'lg' | 'xl'; icon?: ReactNode;
  iconPosition?: 'start' | 'end'; tint?: number; pull?: boolean; asChild?: boolean; tempo?: string;
};
const sizes = { sm: 'h-7 px-2.5 text-[13px]', md: 'h-8 px-3 text-[13px]', lg: 'h-9 px-3 text-sm', xl: 'h-11 px-4 text-[15px]' };
export function GlassButton({ children, material = 'clear', size = 'md', icon, iconPosition = 'end', tint: _t, pull: _p, asChild, tempo: _tempo, className = '', type = 'button', ...rest }: GlassButtonProps) {
  const classes = `inline-flex shrink-0 items-center justify-center gap-2 cursor-pointer rounded-[10px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 dark:focus-visible:ring-neutral-400 disabled:opacity-40 disabled:cursor-not-allowed [&_svg]:size-[18px] ${sizes[size]} ${material === 'clear' ? 'border border-black/10 bg-white/70 shadow-sm dark:border-white/15 dark:bg-white/10' : ''} ${className}`;
  if (asChild) {
    const child = Children.only(children) as ReactElement<{ className?: string }>;
    return cloneElement(child, { ...rest, className: `${classes} ${child.props.className ?? ''}` });
  }
  return <button type={type} className={classes} {...rest}>{iconPosition === 'start' && icon}{children}{iconPosition === 'end' && icon}</button>;
}
