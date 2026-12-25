import { useRef, type ReactElement } from "react";
import { DEFAULTS, LAMBDA_LIMITS, LAMBDA_RUNTIMES, type LambdaProperties, type LambdaRuntime, type PropertyErrors } from "@bifrost/shared";
import { Row, Section, SelectField, TextField, intText, optionalInt, optionalText, useBlockForm, type Built } from "../fields";
import { derivedName, type FormProps } from "./context";

const RUNTIME_LABELS: Record<LambdaRuntime, string> = {
  "nodejs24.x": "Node.js 24",
  "nodejs22.x": "Node.js 22",
  "nodejs20.x": "Node.js 20",
  "python3.14": "Python 3.14",
  "python3.13": "Python 3.13",
  "python3.12": "Python 3.12",
};

interface EnvRow {
  id: number;
  key: string;
  value: string;
}

interface LambdaDraft {
  functionName: string;
  runtime: LambdaRuntime;
  handler: string;
  memoryMb: string;
  timeoutSeconds: string;
  environment: EnvRow[];
}

function buildLambda(d: LambdaDraft): Built<LambdaProperties> {
  const errors: PropertyErrors = {};
  const rows = d.environment.map((row, index) => ({ row, index })).filter(({ row }) => row.key.trim() !== "" || row.value !== "");
  const properties: LambdaProperties = { kind: "lambda" };
  const functionName = optionalText(d.functionName);
  if (functionName !== undefined) properties.functionName = functionName;
  if (d.runtime !== DEFAULTS.lambda.runtime) properties.runtime = d.runtime;
  const handler = optionalText(d.handler);
  if (handler !== undefined) properties.handler = handler;
  const memoryMb = optionalInt(d.memoryMb, "memoryMb", errors);
  if (memoryMb !== undefined) properties.memoryMb = memoryMb;
  const timeoutSeconds = optionalInt(d.timeoutSeconds, "timeoutSeconds", errors);
  if (timeoutSeconds !== undefined) properties.timeoutSeconds = timeoutSeconds;
  if (rows.length) properties.environment = rows.map(({ row }) => ({ key: row.key.trim(), value: row.value }));
  const remap = (validation: PropertyErrors): PropertyErrors =>
    Object.fromEntries(
      Object.entries(validation).map(([field, message]) => {
        const match = /^environment\.(\d+)\.(.+)$/.exec(field);
        const original = match ? rows[Number(match[1])]?.index : undefined;
        return [match && original !== undefined ? `environment.${original}.${match[2]}` : field, message];
      }),
    );
  return { properties, errors, remap };
}

export function LambdaForm({ properties: p, context, onCommit }: FormProps<LambdaProperties>): ReactElement {
  const nextRowId = useRef(p?.environment?.length ?? 0);
  const { draft, update, errors } = useBlockForm<LambdaDraft, LambdaProperties>(
    () => ({
      functionName: p?.functionName ?? "",
      runtime: p?.runtime ?? DEFAULTS.lambda.runtime,
      handler: p?.handler ?? "",
      memoryMb: intText(p?.memoryMb),
      timeoutSeconds: intText(p?.timeoutSeconds),
      environment: (p?.environment ?? []).map((v, id) => ({ id, ...v })),
    }),
    buildLambda,
    onCommit,
  );
  const setRow = (id: number, patch: Partial<EnvRow>): void =>
    update({ environment: draft.environment.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  return (
    <>
      <Section title="Función">
        <TextField
          label="Nombre de la función"
          value={draft.functionName}
          placeholder={derivedName({ kind: "lambda" }, context)}
          error={errors.functionName}
          mono
          testId="prop-functionName"
          onChange={(functionName) => update({ functionName })}
        />
        <Row>
          <SelectField
            label="Runtime"
            value={draft.runtime}
            options={LAMBDA_RUNTIMES.map((value) => ({ value, label: RUNTIME_LABELS[value] }))}
            testId="prop-runtime"
            onChange={(runtime) => update({ runtime })}
          />
          <TextField
            label="Handler"
            value={draft.handler}
            placeholder={DEFAULTS.lambda.handler}
            error={errors.handler}
            mono
          testId="prop-handler"
            onChange={(handler) => update({ handler })}
          />
        </Row>
        <Row>
          <TextField
            label="Memoria"
            value={draft.memoryMb}
            placeholder={String(DEFAULTS.lambda.memoryMb)}
            suffix="MB"
            numeric
            hint={`${LAMBDA_LIMITS.memoryMb[0]} a ${LAMBDA_LIMITS.memoryMb[1]}`}
            error={errors.memoryMb}
            testId="prop-memoryMb"
            onChange={(memoryMb) => update({ memoryMb })}
          />
          <TextField
            label="Timeout"
            value={draft.timeoutSeconds}
            placeholder={String(DEFAULTS.lambda.timeoutSeconds)}
            suffix="s"
            numeric
            hint={`${LAMBDA_LIMITS.timeoutSeconds[0]} a ${LAMBDA_LIMITS.timeoutSeconds[1]}`}
            error={errors.timeoutSeconds}
            testId="prop-timeoutSeconds"
            onChange={(timeoutSeconds) => update({ timeoutSeconds })}
          />
        </Row>
      </Section>
      <Section title="Variables de entorno">
        <ul className="insp-env">
          {draft.environment.map((row, i) => {
            const error = errors[`environment.${i}.key`];
            return (
              <li key={row.id} className={error ? "invalid" : ""}>
                <div className="insp-env-inputs">
                  <input
                    className="insp-input mono"
                    value={row.key}
                    placeholder="NOMBRE"
                    aria-label={`Nombre de la variable ${i + 1}`}
                    aria-invalid={!!error}
                    spellCheck={false}
                    autoComplete="off"
                    data-testid={`prop-env-key-${i}`}
                    onChange={(e) => setRow(row.id, { key: e.target.value })}
                  />
                  <input
                    className="insp-input mono"
                    value={row.value}
                    placeholder="valor"
                    aria-label={`Valor de la variable ${i + 1}`}
                    spellCheck={false}
                    autoComplete="off"
                    data-testid={`prop-env-value-${i}`}
                    onChange={(e) => setRow(row.id, { value: e.target.value })}
                  />
                  <button
                    type="button"
                    className="insp-icon-btn"
                    aria-label={`Quitar la variable ${i + 1}`}
                    title="Quitar"
                    onClick={() => update({ environment: draft.environment.filter((r) => r.id !== row.id) })}
                  >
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
        <button
          type="button"
          className="link-btn insp-add"
          data-testid="prop-env-add"
          onClick={() => update({ environment: [...draft.environment, { id: nextRowId.current++, key: "", value: "" }] })}
        >
          + Agregar variable
        </button>
      </Section>
    </>
  );
}
