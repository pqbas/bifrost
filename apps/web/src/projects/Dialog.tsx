import { useEffect, useRef, type ReactElement, type ReactNode } from "react";

interface Props {
  title: string;
  busy?: boolean;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function Dialog({ title, busy = false, wide = false, onClose, children }: Props): ReactElement {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.querySelector<HTMLElement>("input, button.primary, button")?.focus();
    return () => previous?.focus();
  }, []);

  return (
    <div className="dialog-backdrop nokey" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={wide ? "dialog wide" : "dialog"} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
        <h2 className="dialog-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
