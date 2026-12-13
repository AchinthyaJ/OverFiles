import { memo, type SVGProps } from 'react';
/** One cached SVG sprite; no per-icon path construction, canvas, or animation. */
export const StaticIcon = memo(function StaticIcon({icon, ...props}: SVGProps<SVGSVGElement> & {icon: string}) {
  return <svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true" focusable="false" {...props}><use href={`/icons.svg#${icon}`} /></svg>;
});
