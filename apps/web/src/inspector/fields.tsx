import { useId, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { hasOverrides, validateProperties, type BlockProperties, type PropertyErrors } from "@bifrost/shared";

export interface Built<P extends BlockProperties> {
  properties: P;
  errors: PropertyErrors;
  remap?: (validation: PropertyErrors) => PropertyErrors;
}

export function optionalText(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function optionalInt(value: string, field: string, errors: PropertyErrors): number | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  if (!/^-?\d+$/.test(trimmed)) {
    errors[field] = "Debe ser un número entero.";
    return undefined;
  }
  return Number(trimmed);
}

export const intText = (value: number | undefined): string => (value === undefined ? "" : String(value));

function check<P extends BlockProperties>(built: Built<P>): PropertyErrors {
  const validation = validateProperties(built.properties);
  return { ...(built.remap ? built.remap(validation) : validation), ...built.errors };
}

export function useBlockForm<D, P extends BlockProperties>(
  initial: () => D,
  build: (draft: D) => Built<P>,
  onCommit: (properties: P | undefined) => void,
): { draft: D; update: (patch: Partial<D>) => void; errors: PropertyErrors } {
  const [draft, setDraft] = useState(initial);
  const errors = useMemo(() => check(build(draft)), [build, draft]);

  const update = (patch: Partial<D>): void => {
    const next = { ...draft, ...patch };
    setDraft(next);
    const built = build(next);
    if (Object.keys(check(built)).length === 0) onCommit(hasOverrides(built.properties) ? built.properties : undefined);
  };

  return { draft, update, errors };
}

interface FieldProps {
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
  children: (id: string, invalid: boolean) => ReactNode;
}

export function Field({ label, error, hint, children }: FieldProps): ReactElement {
  const id = useId();
  return (
    <div className={`insp-field${error ? " invalid" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children(id, !!error)}
      {error ? (
        <span className="insp-error" role="alert">
          {error}
        </span>
      ) : (
        hint && <span className="insp-hint">{hint}</span>
      )}
    </div>
  );
}

interface TextProps {
  label: string;
  value: string;
  placeholder?: string;
  error?: string | undefined;
  hint?: ReactNode;
  numeric?: boolean;
  mono?: boolean;
  suffix?: string;
  testId?: string;
  onChange: (value: string) => void;
}

export function TextField({ label, value, placeholder, error, hint, numeric = false, mono = false, suffix, testId, onChange }: TextProps): ReactElement {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id, invalid) => (
        <span className="insp-input-wrap">
          <input
            id={id}
            className={`insp-input${mono ? " mono" : ""}`}
            value={value}
            placeholder={placeholder}
            inputMode={numeric ? "numeric" : undefined}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalid}
            data-testid={testId}
            onChange={(e) => onChange(e.target.value)}
          />
          {suffix && <span className="insp-suffix">{suffix}</span>}
        </span>
      )}
    </Field>
  );
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  error?: string | undefined;
  hint?: ReactNode;
  testId?: string;
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({ label, value, options, error, hint, testId, onChange }: SelectProps<T>): ReactElement {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id) => (
        <select id={id} className="insp-input insp-select" value={value} data-testid={testId} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  hint?: ReactNode;
  testId?: string;
  onChange: (checked: boolean) => void;
}

export function SwitchField({ label, checked, hint, testId, onChange }: SwitchProps): ReactElement {
  return (
    <div className="insp-field">
      <label className="insp-switch">
        <input type="checkbox" role="switch" checked={checked} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
        <span className="insp-switch-track" aria-hidden="true" />
        <span>{label}</span>
      </label>
      {hint && <span className="insp-hint">{hint}</span>}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  testId?: string;
  onChange: (value: T) => void;
}

export function SegmentedField<T extends string>({ label, value, options, testId, onChange }: SegmentedProps<T>): ReactElement {
  return (
    <div className="insp-field">
      <span className="insp-label">{label}</span>
      <div className="insp-segmented" role="radiogroup" aria-label={label} data-testid={testId}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className={o.value === value ? "on" : ""}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Row({ children }: { children: ReactNode }): ReactElement {
  return <div className="insp-row">{children}</div>;
}

export function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="insp-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
