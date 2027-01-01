import type { ReactElement } from "react";
import type { EnvVar, PropertyErrors } from "@bifrost/shared";
import { Section } from "./fields";

export interface EnvRow {
  id: number;
  key: string;
  value: string;
}

export const envRowsOf = (variables: readonly EnvVar[] | undefined): EnvRow[] => (variables ?? []).map((v, id) => ({ id, ...v }));

export interface BuiltEnvironment {
  environment: EnvVar[];
  /** Moves the errors of the saved list, which has no blank rows, back to the rows on screen. */
  remap: (validation: PropertyErrors) => PropertyErrors;
}

export function buildEnvironment(all: readonly EnvRow[]): BuiltEnvironment {
  const rows = all.map((row, index) => ({ row, index })).filter(({ row }) => row.key.trim() !== "" || row.value !== "");
  return {
    environment: rows.map(({ row }) => ({ key: row.key.trim(), value: row.value })),
    remap: (validation) =>
      Object.fromEntries(
        Object.entries(validation).map(([field, message]) => {
          const match = /^environment\.(\d+)\.(.+)$/.exec(field);
          const original = match ? rows[Number(match[1])]?.index : undefined;
          return [match && original !== undefined ? `environment.${original}.${match[2]}` : field, message];
        }),
      ),
  };
}

interface Props {
  rows: readonly EnvRow[];
  errors: PropertyErrors;
  onChange: (rows: EnvRow[]) => void;
}

export function EnvironmentSection({ rows, errors, onChange }: Props): ReactElement {
  const setRow = (id: number, patch: Partial<EnvRow>): void => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = (): void => onChange([...rows, { id: rows.reduce((max, r) => Math.max(max, r.id), -1) + 1, key: "", value: "" }]);
  return (
    <Section title="Environment variables">
      <ul className="insp-env">
        {rows.map((row, i) => {
          const error = errors[`environment.${i}.key`];
          return (
            <li key={row.id} className={error ? "invalid" : ""}>
              <div className="insp-env-inputs">
                <input
                  className="insp-input mono"
                  value={row.key}
                  placeholder="NOMBRE"
                  aria-label={`Variable ${i + 1} name`}
                  aria-invalid={!!error}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  data-testid={`prop-env-key-${i}`}
                  onChange={(e) => setRow(row.id, { key: e.target.value })}
                />
                <input
                  className="insp-input mono"
                  value={row.value}
                  placeholder="value"
                  aria-label={`Variable ${i + 1} value`}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  data-testid={`prop-env-value-${i}`}
                  onChange={(e) => setRow(row.id, { value: e.target.value })}
                />
                <button type="button" className="insp-icon-btn" aria-label={`Remove variable ${i + 1}`} title="Remove" onClick={() => onChange(rows.filter((r) => r.id !== row.id))}>
                  ×
                </button>
              </div>
              {error && (
                <span className="insp-error" role="alert">
                  {error}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className="link-btn insp-add" data-testid="prop-env-add" onClick={add}>
        + Add variable
      </button>
    </Section>
  );
}
