import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";
import { focusFirstControl, openerOfDialog, registerDialog, topPanel, type FocusTarget } from "./dialog-stack";

interface Props {
  title: string;
  busy?: boolean;
  wide?: boolean;
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  returnFocus?: () => HTMLElement | null;
  children: ReactNode;
}

function keepFocusInTop(top: HTMLElement, opener: FocusTarget | null): void {
  if (top.contains(document.activeElement)) return;
  if (opener?.isConnected && top.contains(opener)) opener.focus();
  else focusFirstControl(top);
}

export function Dialog({ title, busy = false, wide = false, onClose, onKeyDown, returnFocus, children }: Props): ReactElement {
  const panelRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ busy, onClose, onKeyDown, returnFocus });
  latest.current = { busy, onClose, onKeyDown, returnFocus };

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const opener = openerOfDialog();
    const unregister = registerDialog({
      panel,
      isBusy: () => latest.current.busy,
      close: () => latest.current.onClose(),
      onKeyDown: (e) => latest.current.onKeyDown?.(e),
    });
    if (topPanel() === panel) focusFirstControl(panel);

    return () => {
      unregister();
      const top = topPanel();
      if (top) return keepFocusInTop(top, opener);
      const target = latest.current.returnFocus ? latest.current.returnFocus() : opener;
      if (target?.isConnected) target.focus();
    };
  }, []);

  return (
    <div className="dialog-backdrop nokey" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={wide ? "dialog wide" : "dialog"} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panelRef}>
        <h2 className="dialog-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
