import type { ReactElement } from "react";
import { CopyButton } from "../design/CopyButton";
import { homePath, navigate } from "../router";
import "./error-screen.css";

function describe(error: unknown): { message: string; stack: string | null } {
  if (error instanceof Error) return { message: error.message, stack: error.stack || null };
  return { message: String(error), stack: null };
}

export function ErrorScreen({ error, onReset }: { error: unknown; onReset: () => void }): ReactElement {
  const { message, stack } = describe(error);
  const backToProjects = (): void => {
    navigate(homePath);
    onReset();
  };
  return (
    <div className="error-screen" role="alert" data-testid="error-screen">
      <div className="error-screen-body">
        <p className="error-screen-title">Something went wrong on this screen.</p>
        <div className="error-screen-actions">
          <button type="button" className="btn accent" onClick={backToProjects}>
            Back to projects
          </button>
          <button type="button" className="btn" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
        <details className="error-screen-details">
          <summary>Technical details</summary>
          <div className="error-screen-report">
            <p className="error-screen-message">{message}</p>
            {stack ? <pre>{stack}</pre> : null}
            <CopyButton text={stack ? `${message}\n\n${stack}` : message} label="Copy details" caption="Copy details" testId="error-screen-copy" />
          </div>
        </details>
      </div>
    </div>
  );
}
