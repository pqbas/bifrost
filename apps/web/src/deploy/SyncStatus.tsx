import type { ReactElement } from "react";
import { RefreshCw } from "lucide-react";
import { SYNC_TEXT, syncMark, type DeployStatusResponse } from "@bifrost/shared";
import { countsToShow, type BlockSyncMarks } from "./block-sync";
import { LastCheck } from "./LastCheck";

interface Props {
  status: DeployStatusResponse;
  marks: BlockSyncMarks;
  onCheck: () => void;
}

export function SyncStatus({ status: { sync, run }, marks, onCheck }: Props): ReactElement {
  const started = sync.clouds.length > 0;
  const mark = syncMark(sync.state, sync.clouds);
  const checking = started && sync.checking;
  const counts = started ? countsToShow(marks) : [];
  const failed = sync.clouds.flatMap(({ cloud, error }) => (error ? [{ cloud, message: error.message }] : []));

  return (
    <>
      <span className="status-item sync-state" data-testid="status-sync" data-sync-state={mark}>
        <span className="sync-dot" aria-hidden="true" />
        <span>{SYNC_TEXT[mark]}</span>
        {started ? <LastCheck at={sync.checkedAt} /> : null}
        {checking ? <span>Checking…</span> : null}
      </span>
      <button
        type="button"
        className="status-item sync-refresh"
        onClick={onCheck}
        disabled={!started || checking || run?.status === "running"}
        aria-label="Check the cloud now"
        title="Check the cloud now"
        data-testid="sync-refresh"
      >
        <RefreshCw size={12} />
      </button>
      {counts.map((c) => (
        <span key={`count-${c.mark}`} className="status-item sync-state" data-testid="status-sync-count" data-sync-state={c.mark} data-count={c.count}>
          {`${SYNC_TEXT[c.mark]}: ${c.count}`}
        </span>
      ))}
      {sync.others.length > 0 ? (
        <span className="status-item" data-testid="status-sync-others" data-count={sync.others.length}>
          {`Not attributed to any block: ${sync.others.length}`}
        </span>
      ) : null}
      {failed.map(({ cloud, message }) => (
        <span key={`error-${cloud}`} className="status-item danger sync-error" role="status" data-testid="status-sync-error" data-cloud={cloud}>
          {message}
        </span>
      ))}
    </>
  );
}
