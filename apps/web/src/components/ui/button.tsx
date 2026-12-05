import type { ComponentProps } from 'react';
import { cn } from '../../lib/utils';

export function Button({
  className,
  type = 'button',
  ...props
}: ComponentProps<'button'>) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-clinic-border bg-clinic-surface px-3 text-sm font-semibold text-clinic-ink hover:bg-clinic-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clinic-ring disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
