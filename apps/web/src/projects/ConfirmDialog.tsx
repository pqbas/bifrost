import type { ReactElement, ReactNode } from "react";
import { Dialog } from "./Dialog";

interface Props {
  title: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}

export function ConfirmDialog({ title, confirmLabel, busy = false, onConfirm, onClose, children }: Props): ReactElement {
  return (
    <Dialog title={title} busy={busy} onClose={onClose}>
      {children ? <p className="dialog-text">{children}</p> : null}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn danger" onClick={onConfirm} disabled={busy}>
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
