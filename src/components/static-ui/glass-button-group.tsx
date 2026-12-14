import {
  Children, cloneElement, createContext, useContext, useLayoutEffect, useRef,
  type ButtonHTMLAttributes, type HTMLAttributes, type ReactElement,
} from "react";

type Props = HTMLAttributes<HTMLDivElement> & {
  size?: "sm" | "md" | "lg";
  material?: string;
  tint?: number;
  tempo?: string;
  orientation?: "horizontal" | "vertical";
  disabled?: boolean;
  loop?: boolean;
};

const Size = createContext("md");
const enabled = "button:not(:disabled)";

// Keep one keyboard tab stop per toolbar without a separate controller for every button.
function setTabStop(root: HTMLElement, target?: Element | null) {
  const current = target ?? root.querySelector(`${enabled}[tabindex="0"]`) ?? root.querySelector(enabled);
  for (const button of root.querySelectorAll("button")) {
    const next = button === current ? 0 : -1;
    if (button.tabIndex !== next) button.tabIndex = next;
  }
}

export function GlassButtonGroup({
  size = "md", material: _material, tint: _tint, tempo: _tempo, orientation = "horizontal",
  disabled, loop = true, className = "", children, onKeyDown, onFocus, ...rest
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (root.current) setTabStop(root.current);
  }, [children, disabled]);

  return (
    <Size.Provider value={size}>
      <div
        {...rest}
        ref={root}
        role="toolbar"
        aria-orientation={orientation}
        inert={disabled}
        className={`inline-flex shrink-0 items-center gap-0.5 rounded-[12px] border border-black/8 bg-white/70 p-0.5 shadow-sm dark:border-white/10 dark:bg-white/8 ${className}`}
        onFocus={(event) => {
          onFocus?.(event);
          if (event.target.matches(enabled)) setTabStop(event.currentTarget, event.target);
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
          const vertical = orientation === "vertical";
          const back = vertical ? "ArrowUp" : "ArrowLeft";
          const forward = vertical ? "ArrowDown" : "ArrowRight";
          if (![back, forward, "Home", "End"].includes(event.key)) return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(enabled));
          const current = buttons.indexOf(event.target as HTMLButtonElement);
          if (current < 0) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : current + (event.key === back ? -1 : 1);
          buttons[loop ? (next + buttons.length) % buttons.length : next]?.focus();
        }}
      >
        {children}
      </div>
    </Size.Provider>
  );
}

type ItemProps = ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean; reveal?: string };
export function GlassButtonGroupItem({ asChild, reveal, children, className = "", ...rest }: ItemProps) {
  const size = useContext(Size);
  const dimensions = size === "lg" ? "h-8 text-sm" : size === "sm" ? "h-6 text-[13px]" : "h-7 text-[13px]";
  const classes = `inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-2.5 font-medium hover:bg-black/6 dark:hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-neutral-500 dark:focus-visible:ring-neutral-400 disabled:opacity-40 disabled:cursor-not-allowed [&_svg]:size-[18px] ${dimensions} ${className}`;
  const props = { "aria-label": reveal, title: reveal, ...rest };
  if (asChild) {
    const child = Children.only(children) as ReactElement<ItemProps>;
    return cloneElement(child, { ...props, className: `${classes} ${child.props.className ?? ""}` });
  }
  return <button type="button" className={classes} {...props}>{children}</button>;
}

export function GlassButtonGroupSeparator({ className = "" }: { className?: string }) {
  return <div role="separator" aria-orientation="vertical" className={`mx-1 h-4 w-px bg-black/10 dark:bg-white/15 ${className}`} />;
}
