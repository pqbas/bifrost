import { useLayoutEffect, type ReactElement } from "react";
import { X } from "lucide-react";
import { claimNotice, clearNotice, toasterNotices, useNotices, type Notice, type NoticeId } from "./store";
import "./notices.css";

function NoticeCard({ notice }: { notice: Notice }): ReactElement {
  return (
    <div className="notice-card" data-testid="notice">
      <span className="notice-text">{notice.message}</span>
      <button type="button" className="btn small" onClick={notice.retry}>
        Retry
      </button>
      <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => clearNotice(notice.id)}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toaster({ projectId }: { projectId: string | null }): ReactElement {
  const notices = toasterNotices(useNotices(), projectId);
  return (
    <div className="toaster" role="status" data-testid="toaster">
      {notices.map((notice) => (
        <NoticeCard key={`notice:${notice.id}`} notice={notice} />
      ))}
    </div>
  );
}

export function NoticeSlot({ id }: { id: NoticeId }): ReactElement {
  const notice = useNotices().notices.find((n) => n.id === id);
  useLayoutEffect(() => claimNotice(id), [id]);
  return (
    <div className="notice-slot" role="status">
      {notice ? <NoticeCard notice={notice} /> : null}
    </div>
  );
}
