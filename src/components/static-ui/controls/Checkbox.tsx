import type { InputHTMLAttributes } from 'react';
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'onChange'> & {size?: 'sm' | 'md' | 'lg'; label?: string; onChange?: (checked: boolean) => void};
export function Checkbox({size = 'md', label, onChange, ...rest}: Props) {
  return <label className="inline-flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className={`accent-neutral-900 dark:accent-neutral-100 ${size === 'sm' ? 'size-4' : size === 'lg' ? 'size-6' : 'size-5'}`} onChange={event => onChange?.(event.target.checked)} {...rest} />{label}</label>;
}
