import { useId, useState, type ReactElement } from "react";
import { missingItems, missingSummary, partialReason, STACK_TONE, stackStateText, type BlockFormat, type LastRunNote, type ProjectStack } from "@bifrost/shared";
import { useHotkeys } from "../shell/layout";
import "./deploy.css";

const BLOCK_NAMES: BlockFormat = { block: ({ name }) => name, separator: ", " };

export function stackText(stack: ProjectStack): string {
  if (stack.state === "in_progress") return `${stackStateText(stack)}…`;
  return [stackStateText(stack), missingSummary(stack)].filter(Boolean).join(" · ");
}

export function stackTextWithCount(stack: ProjectStack): string {
  const text = stackText(stack);
  return stack.state === "deployed" ? `${text} · ${stack.resources} ${stack.resources === 1 ? "resource" : "resources"}` : text;
}

export function StackMark({ stack }: { stack: ProjectStack }): ReactElement {
  const tone = STACK_TONE[stack.state];
  if (tone === "run") return <span className="spinner" aria-hidden="true" />;
  return <span className={`dot ${tone === "idle" ? "hollow" : tone}`} aria-hidden="true" />;
}

export function LastRun({ note, className, testId }: { note: LastRunNote | null; className: string; testId: string }): ReactElement | null {
  return note ? (
    <span className={className} data-tone={note.tone} data-testid={testId}>
      {note.text}
    </span>
  ) : null;
}

interface MissingProps {
  stack: ProjectStack;
  className: string;
  buttonClass: string;
  testId: string;
}

export function MissingWork(props: MissingProps): ReactElement | null {
  return props.stack.state === "partially_deployed" ? <MissingToggle {...props} /> : null;
}

function MissingToggle({ stack, className, buttonClass, testId }: MissingProps): ReactElement {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  return (
    <div className={className}>
      <button
        type="button"
        className={`${buttonClass} missing-toggle`}
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        onClick={() => setOpen((isOpen) => !isOpen)}
        data-testid={testId}
      >
        See what is missing
      </button>
      {open ? <MissingDetail id={detailId} stack={stack} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function MissingDetail({ id, stack, onClose }: { id: string; stack: ProjectStack; onClose: () => void }): ReactElement {
  const hotkeys = useHotkeys([{ key: "Escape", run: onClose }]);
  const reason = partialReason(stack);
  return (
    <div id={id} ref={hotkeys} className="missing-detail" data-testid="missing-detail">
      {reason ? <p>{reason}</p> : null}
      <ul>
        {missingItems(stack, BLOCK_NAMES).map(({ text, address, step }) => (
          <li key={`missing:${address ?? step ?? "unknown"}`} data-testid="missing-item" data-address={address} data-step={step}>
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}
