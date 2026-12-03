import { getHarnessOption, type HarnessId } from '@/lib/harness-config';
import { cn } from '@/lib/utils';

export function HarnessIcon({
  harness,
  className,
}: {
  harness: HarnessId;
  className?: string;
}) {
  const option = getHarnessOption({ id: harness });
  return (
    <img
      alt={option.label}
      className={cn(
        'shrink-0 object-contain',
        option.wide ? 'h-3.5 w-auto' : 'size-4 rounded-[4px]',
        option.invertInDark && 'dark:invert',
        className,
        option.wide && 'w-auto',
      )}
      src={option.iconSrc}
    />
  );
}
