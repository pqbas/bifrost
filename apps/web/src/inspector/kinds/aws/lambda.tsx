import type { ReactElement } from "react";
import { DEFAULTS, LAMBDA_RUNTIMES, type LambdaProperties, type LambdaRuntime, type PropertyErrors } from "@bifrost/shared";
import { Row, Section, SelectField, TextField, intText, optionalInt, optionalText, useBlockForm, type Built } from "../../fields";
import { buildEnvironment, envRowsOf, EnvironmentSection, type EnvRow } from "../../environment";
import { derivedName, type FormProps } from "../context";
import { awsCustomInspector } from "./contract";

const RUNTIME_LABELS: Record<LambdaRuntime, string> = {
  "nodejs24.x": "Node.js 24",
  "nodejs22.x": "Node.js 22",
  "nodejs20.x": "Node.js 20",
  "python3.14": "Python 3.14",
  "python3.13": "Python 3.13",
  "python3.12": "Python 3.12",
};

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
  const { environment, remap } = buildEnvironment(d.environment);
  if (environment.length) properties.environment = environment;
  return { properties, errors, remap };
}

function LambdaForm({ properties: p, context, onCommit }: FormProps<LambdaProperties>): ReactElement {
  const { draft, update, errors } = useBlockForm<LambdaDraft, LambdaProperties>(
    () => ({
      functionName: p?.functionName ?? "",
      runtime: p?.runtime ?? DEFAULTS.lambda.runtime,
      handler: p?.handler ?? "",
      memoryMb: intText(p?.memoryMb),
      timeoutSeconds: intText(p?.timeoutSeconds),
      environment: envRowsOf(p?.environment),
    }),
    buildLambda,
    onCommit,
  );

  return (
    <>
      <Section title="Function">
        <TextField
          label="Function name"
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
            label="Memory"
            value={draft.memoryMb}
            placeholder={String(DEFAULTS.lambda.memoryMb)}
            suffix="MB"
            numeric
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
            error={errors.timeoutSeconds}
            testId="prop-timeoutSeconds"
            onChange={(timeoutSeconds) => update({ timeoutSeconds })}
          />
        </Row>
      </Section>
      <EnvironmentSection rows={draft.environment} errors={errors} onChange={(environment) => update({ environment })} />
    </>
  );
}

export const lambdaInspector = awsCustomInspector("lambda", LambdaForm);
