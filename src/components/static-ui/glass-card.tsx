import type { GlassOptics } from '../liquid-glass/glass-layer';
import type { HTMLAttributes } from 'react';
export type GlassCardProps = HTMLAttributes<HTMLDivElement> & {material?: string; tint?: number; blur?: number; live?: boolean; optics?: GlassOptics};
export function GlassCard({material: _m, tint: _t, blur: _b, live: _l, optics: _o, className = '', ...rest}: GlassCardProps) {
  return <div className={`rounded-2xl border border-black/10 bg-[#fafafa]/98 text-neutral-900 shadow-lg dark:border-white/15 dark:bg-[#242424]/98 dark:text-white ${className}`} {...rest} />;
}
