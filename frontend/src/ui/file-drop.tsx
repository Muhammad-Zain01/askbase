import {useId, useRef, useState, type DragEvent} from 'react';
import {UploadCloud} from 'lucide-react';
import {cn} from '@/lib/cn';

/**
 * A box to drop files on, or click to choose them. It only collects the files: what happens to them is up to the
 * screen, via `onFiles`. The hidden input is reset after each pick, so choosing the same file again still counts.
 */
export function FileDrop({accept, multiple = true, title = 'Choose files', hint, disabled, onFiles, className}: {accept?: string; multiple?: boolean; title?: string; hint?: string; disabled?: boolean; onFiles: (files: File[]) => void; className?: string}) {
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [over, setOver] = useState(false);

  const take = (list: FileList | null) => {
    if (disabled || !list?.length) return;
    const files = Array.from(list);
    onFiles(multiple ? files : files.slice(0, 1));
  };

  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (!disabled) setOver(true);
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-describedby={hint ? hintId : undefined}
        onClick={() => input.current?.click()}
        onDragOver={onDragOver}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          take(event.dataTransfer.files);
        }}
        className={cn(
          'focus-ring group flex w-full flex-col items-center rounded-lg border border-dashed border-fg/20 px-6 py-9 text-center transition-colors hover:border-primary/50 hover:bg-primary/[0.03] disabled:pointer-events-none disabled:opacity-55',
          over && 'border-primary bg-primary/5',
          className,
        )}
      >
        <span className={cn('mb-3 grid size-10 place-items-center rounded-lg border border-border bg-surface text-muted shadow-xs transition-colors group-hover:text-primary', over && 'text-primary')}>
          <UploadCloud className="size-5" aria-hidden />
        </span>
        <span className="text-sm">
          <span className="font-medium text-primary">{title}</span> or drop them here
        </span>
        {hint ? (
          <span id={hintId} className="mt-1 text-xs text-muted">
            {hint}
          </span>
        ) : null}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        tabIndex={-1}
        onChange={(event) => {
          take(event.target.files);
          event.target.value = '';
        }}
      />
    </>
  );
}
