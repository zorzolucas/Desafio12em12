import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { useToasts } from '../stores/toast.ts';

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const variants: Record<Variant, string> = {
  primary: 'bg-sunset text-ink font-semibold hover:brightness-110',
  secondary: 'border border-line bg-surface text-text hover:bg-surface-2',
  ghost: 'text-muted hover:text-text hover:bg-surface',
  danger: 'border border-danger/50 text-danger hover:bg-danger/10',
};

export function buttonClass(variant: Variant = 'secondary', size: 'md' | 'sm' = 'md') {
  return cx(
    'inline-flex items-center justify-center gap-2 rounded-lg transition-[background-color,filter,color] disabled:pointer-events-none disabled:opacity-50',
    size === 'md' ? 'px-4 py-2.5 text-[15px]' : 'px-3 py-1.5 text-sm',
    variants[variant],
  );
}

export function Button({
  variant = 'secondary',
  size = 'md',
  busy = false,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'md' | 'sm'; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      aria-busy={busy || undefined}
      className={cx(buttonClass(variant, size), className)}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

/** Ação destrutiva em dois cliques: o primeiro arma, o segundo confirma. */
export function ConfirmButton({
  onConfirm,
  children,
  confirmLabel,
  busy,
  size = 'md',
}: {
  onConfirm: () => void;
  children: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  size?: 'md' | 'sm';
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <Button
      variant={armed ? 'danger' : 'ghost'}
      size={size}
      busy={busy}
      onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}
    >
      {armed ? confirmLabel : children}
    </Button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx('inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; error?: string | null }) {
  const id = useId();
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <input
        id={id}
        {...props}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-note` : undefined}
        className="rounded-lg border border-line bg-ink px-3 py-2.5 text-text placeholder:text-muted/70 focus:border-sunset-from focus:outline-none aria-invalid:border-danger"
      />
      {(hint || error) && (
        <p id={`${id}-note`} className={cx('text-sm', error ? 'text-danger' : 'text-muted')}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function TextArea({
  label,
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId();
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <textarea
        id={id}
        {...props}
        className="min-h-24 rounded-lg border border-line bg-ink px-3 py-2.5 text-text placeholder:text-muted/70 focus:border-sunset-from focus:outline-none"
      />
    </div>
  );
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
      {message}
    </p>
  );
}

/** Modal com o <dialog> nativo: foco preso, Esc fecha, fundo escurecido. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  size = 'md',
  placement = 'center',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  size?: 'md' | 'lg';
  placement?: 'center' | 'side';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // clique no fundo
      }}
      className={cx(
        'max-h-[100dvh] w-full bg-surface p-0 text-text shadow-2xl shadow-black/50',
        placement === 'side'
          ? 'm-0 ml-auto h-[100dvh] max-w-xl border-l border-line'
          : cx('m-auto rounded-2xl border border-line', size === 'lg' ? 'max-w-3xl' : 'max-w-lg'),
      )}
    >
      {open && (
        <div className="flex max-h-[inherit] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div>
              <h2 id={titleId} className="text-xl font-semibold">
                {title}
              </h2>
              {description && <p className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="-mr-2 rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text"
            >
              <svg viewBox="0 0 20 20" className="size-5" aria-hidden>
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <div className="overflow-y-auto px-6 py-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/** Grupo de opções exclusivas com aparência de botões. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="inline-flex flex-wrap rounded-lg border border-line bg-ink p-1">
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              'cursor-pointer rounded-md px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#ffb27a]',
              value === o.value ? 'bg-surface-2 text-text' : 'text-muted hover:text-text',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Notice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[15px]">
      <p>{children}</p>
      {action}
    </div>
  );
}

/**
 * Avisos na camada superior do navegador (popover), para aparecerem por cima
 * de diálogos abertos. A cada aviso novo o popover é reaberto e vai para o topo.
 */
export function Toaster() {
  const { toasts, dismiss } = useToasts();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el || typeof el.showPopover !== 'function') return;
    if (el.matches(':popover-open')) el.hidePopover?.();
    if (toasts.length > 0) el.showPopover();
  }, [toasts]);

  return (
    <div
      ref={ref}
      popover="manual"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 top-auto z-50 m-0 flex w-full flex-col items-center gap-2 overflow-visible border-0 bg-transparent p-0 px-4"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className={cx(
            'pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-[15px] shadow-lg shadow-black/40',
            t.tone === 'error' ? 'border-danger/50 bg-[#2a1630] text-text' : 'border-line bg-surface-2 text-text',
          )}
        >
          <span>{t.text}</span>
          <button type="button" onClick={() => dismiss(t.id)} className="text-sm text-muted hover:text-text">
            Fechar
          </button>
        </div>
      ))}
    </div>
  );
}

export { cx };
