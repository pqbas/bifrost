import type { ReactElement } from "react";
import { SYNC_TEXT, syncMark, type ProjectSync } from "@bifrost/shared";
import { LastCheck } from "../deploy/LastCheck";

export function ProjectSyncCell({ sync }: { sync: ProjectSync }): ReactElement {
  const mark = syncMark(sync.state, sync.clouds);
  return (
    <div className="stack-cell stack-sync" data-testid="project-sync" data-sync-state={mark}>
      <span className="sync-state" data-sync-state={mark}>
        <span className="sync-dot" aria-hidden="true" /> {SYNC_TEXT[mark]}
      </span>
      {sync.clouds.length > 0 ? <LastCheck at={sync.checkedAt} /> : null}
      {sync.clouds.map(({ cloud, error }) =>
        error ? (
          <span key={`error-${cloud}`} className="stack-sync-error">
            {error.message}
          </span>
        ) : null,
      )}
    </div>
  );
}
