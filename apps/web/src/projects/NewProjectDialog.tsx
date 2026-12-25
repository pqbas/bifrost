import { Suspense, useState, type FormEvent, type ReactElement } from "react";
import { PROJECT_NAME_MAX, type ProjectResponse, type TemplateResponse } from "@bifrost/shared";
import { createProject, nameErrorText } from "./api";
import { Dialog } from "./Dialog";
import { EMPTY_TEMPLATE, TemplatePicker } from "./TemplatePicker";

interface Props {
  root: string;
  templates: Promise<TemplateResponse[]>;
  onClose: () => void;
  onCreated: (project: ProjectResponse) => void;
}

export function NewProjectDialog({ root, templates, onClose, onCreated }: Props): ReactElement {
  const [name, setName] = useState("");
  const [suggested, setSuggested] = useState("");
  const [template, setTemplate] = useState(EMPTY_TEMPLATE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blank = name.trim() === "";

  const choose = (picked: TemplateResponse | null): void => {
    setTemplate(picked?.id ?? EMPTY_TEMPLATE);
    const next = picked?.name ?? "";
    if (name === suggested) setName(next);
    setSuggested(next);
    setError(null);
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (blank || busy) return;
    setBusy(true);
    setError(null);
    createProject(name.trim(), template || undefined).then(onCreated, (err: unknown) => {
      setError(nameErrorText(err));
      setBusy(false);
    });
  };

  return (
    <Dialog title="Nuevo proyecto" busy={busy} wide onClose={onClose}>
      <form onSubmit={submit} className="dialog-form">
        <span className="field-label">Empieza desde</span>
        <Suspense fallback={<p className="dialog-hint">Cargando arquitecturas de ejemplo…</p>}>
          <TemplatePicker templates={templates} selected={template} disabled={busy} onSelect={choose} />
        </Suspense>
        <label className="field template-name">
          <span>Nombre del proyecto</span>
          <input
            value={name}
            maxLength={PROJECT_NAME_MAX}
            placeholder="p. ej. Pedidos"
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            data-testid="new-project-name"
          />
        </label>
        <p className="dialog-hint">
          Se crea su carpeta en <code>{root}</code>
          {template ? ", con una copia propia del diagrama de ejemplo." : "."}
        </p>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={blank || busy} data-testid="new-project-submit">
            {busy ? "Creando…" : "Crear proyecto"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
