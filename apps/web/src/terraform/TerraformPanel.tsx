import { memo, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { TerraformFile, TerraformResponse } from "@bifrost/shared";
import { tokenizeLine } from "./highlight";
import { latestTerraform, type TerraformState } from "./useTerraform";
import { downloadBlob, zipStored } from "./zip";
import { CheckIcon, CopyIcon, DownloadIcon, ZipIcon } from "./icons";
import { FolderOpen, TriangleExclamationPoint } from "lucide-react";
import { PanelHeader } from "../shell/Shell";
import "./terraform.css";

interface Props {
  state: TerraformState;
  selectedIds: ReadonlySet<string>;
  projectSlug: string;
  projectFolder: string;
  onClose: () => void;
}

const touches = (r: TerraformFile["ranges"][number], ids: ReadonlySet<string>): boolean =>
  r.nodeIds.some((id) => ids.has(id)) || r.edgeIds.some((id) => ids.has(id));

function highlightedLines(file: TerraformFile | undefined, ids: ReadonlySet<string>): Set<number> {
  const lines = new Set<number>();
  if (!file || ids.size === 0) return lines;
  const ownRanges = file.ranges.filter((r) => touches(r, ids) && r.nodeIds.length === 1 && ids.has(r.nodeIds[0] ?? ""));
  const ranges = ownRanges.length ? ownRanges : file.ranges.filter((r) => touches(r, ids));
  for (const r of ranges) for (let l = r.start; l <= r.end; l++) lines.add(l);
  return lines;
}

const CodeLine = memo(function CodeLine({ n, text, hl }: { n: number; text: string; hl: boolean }): ReactElement {
  return (
    <div className={`tf-line${hl ? " hl" : ""}`} data-line={n}>
      <span className="tf-ln">{n}</span>
      <span className="tf-code">
        {tokenizeLine(text).map((t, i) => (
          <span key={i} className={`tk-${t.kind}`}>
            {t.text}
          </span>
        ))}
        {text === "" ? " " : null}
      </span>
    </div>
  );
});

function useActiveFile(result: TerraformResponse | null, selectedIds: ReadonlySet<string>): [string, (name: string) => void] {
  const [active, setActive] = useState("main.tf");
  const files = result?.files ?? [];
  const current = files.find((f) => f.name === active) ? active : (files[0]?.name ?? active);

  useEffect(() => {
    if (!result || selectedIds.size === 0) return;
    const here = result.files.find((f) => f.name === current);
    if (here?.ranges.some((r) => touches(r, selectedIds))) return;
    const other = result.files.find((f) => f.ranges.some((r) => touches(r, selectedIds)));
    if (other) setActive(other.name);
  }, [result, selectedIds, current]);

  return [current, setActive];
}

export function TerraformPanel({ state, selectedIds, projectSlug, projectFolder, onClose }: Props): ReactElement {
  const result = latestTerraform(state);
  const [active, setActive] = useActiveFile(result, selectedIds);
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const file = result?.files.find((f) => f.name === active);
  const lines = useMemo(() => (file ? file.content.replace(/\n$/, "").split("\n") : []), [file]);
  const hl = useMemo(() => highlightedLines(file, selectedIds), [file, selectedIds]);
  const firstHl = hl.size ? Math.min(...hl) : null;

  useEffect(() => {
    if (firstHl === null) return;
    codeRef.current?.querySelector(`[data-line="${firstHl}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [firstHl, active]);

  const copy = async (): Promise<void> => {
    if (!file) return;
    await navigator.clipboard.writeText(file.content);
    setCopied(true);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1500);
  };

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  return (
    <aside className="tf-panel" aria-label="Terraform" data-testid="terraform-panel">
      <PanelHeader
        title="Terraform"
        meta={
          <span className={`tf-state ${state.status}`}>
            {state.status === "loading" ? "generando…" : state.status === "error" ? "no se pudo generar" : "solo lectura"}
          </span>
        }
        onClose={onClose}
        closeLabel="Cerrar panel de Terraform"
      />
      <div className="tf-path" title="Al guardar, Bifrost escribe estos archivos en la carpeta del proyecto" data-testid="terraform-path">
        <FolderOpen size={12} />
        <span>{projectFolder}/terraform</span>
      </div>

      {result && result.warnings.length > 0 && (
        <ul className="tf-warnings" data-testid="terraform-warnings">
          {result.warnings.map((w, i) => (
            <li key={i} className={w.nodeIds.some((id) => selectedIds.has(id)) || w.edgeIds.some((id) => selectedIds.has(id)) ? "hl" : ""}>
              <TriangleExclamationPoint size={13} />
              <span>{w.message}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="tf-bar">
        <div className="tf-tabs" role="tablist">
          {result?.files.map((f) => (
            <button key={f.name} role="tab" aria-selected={f.name === active} className={`tf-tab${f.name === active ? " on" : ""}`} onClick={() => setActive(f.name)}>
              {f.name}
            </button>
          ))}
        </div>
        <div className="tf-actions">
          <button
            className="icon-btn tf-icon-btn"
            onClick={() => void copy()}
            disabled={!file}
            aria-label={copied ? "Copiado" : "Copiar"}
            title={copied ? "Copiado" : "Copiar"}
            data-testid="terraform-copy"
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
          <button
            className="icon-btn tf-icon-btn"
            disabled={!file}
            aria-label="Descargar archivo"
            title="Descargar archivo"
            onClick={() => file && downloadBlob(new Blob([file.content], { type: "text/plain" }), file.name)}
          >
            <DownloadIcon />
          </button>
          <button
            className="icon-btn tf-icon-btn"
            disabled={!result}
            aria-label="Descargar .zip"
            title="Descargar .zip"
            onClick={() => result && downloadBlob(zipStored(result.files), `${projectSlug}-terraform.zip`)}
          >
            <ZipIcon />
          </button>
        </div>
      </div>

      <div className="tf-code-wrap" ref={codeRef} data-testid="terraform-code">
        {state.status === "error" && !result && <div className="tf-empty">{state.message}</div>}
        {!result && state.status !== "error" && <div className="tf-empty">Generando Terraform…</div>}
        {lines.map((text, i) => (
          <CodeLine key={i} n={i + 1} text={text} hl={hl.has(i + 1)} />
        ))}
      </div>
    </aside>
  );
}
