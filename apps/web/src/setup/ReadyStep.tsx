import type { ReactElement } from "react";
import { CLOUD_PROVIDERS, type CloudProvider, type ToolStatusResponse } from "@bifrost/shared";

interface Props {
  clouds: readonly CloudProvider[];
  /** Required tools not found, or undefined without a valid check. */
  missing: readonly ToolStatusResponse[] | undefined;
  running: boolean;
}

function toolsSummary({ missing, running }: Props) {
  if (!missing) return { status: "skipped", text: "Skipped", next: running ? "Checking…" : "Go back to Tools to check what is installed." };
  if (missing.length === 0) return { status: "done", text: "Done", next: "Everything needed is installed. Create a project to start." };
  return { status: "missing", text: "Missing", next: `Install ${missing.map(({ label }) => label).join(", ")}, then check again.` };
}

export function ReadyStep(props: Props): ReactElement {
  const chosen = props.clouds.map((cloud) => CLOUD_PROVIDERS[cloud].label).join(" and ");
  const rows = [
    { id: "welcome", name: "Welcome", status: "done", text: "Done", next: `Clouds: ${chosen}. Go back to change them.` },
    { id: "tools", name: "Tools", ...toolsSummary(props) },
  ];
  return (
    <ul className="tools-list">
      {rows.map(({ id, name, status, text, next }) => (
        <li key={`setup-summary:${id}`} className="tools-row" data-testid={`setup-summary-${id}`} data-status={status}>
          <div className="tools-head">
            <strong>{name}</strong> <span className="tools-meta">{text}</span>
          </div>
          <p className="dialog-hint">{next}</p>
        </li>
      ))}
    </ul>
  );
}
