import type { ReactElement } from "react";
import { DEFAULTS, type ApiGatewayProperties } from "@bifrost/shared";
import { Section, TextField, optionalText, useBlockForm, type Built } from "../../fields";
import { derivedName, type FormProps } from "../context";
import { awsCustomInspector } from "./contract";

interface ApiGatewayDraft {
  apiName: string;
  stageName: string;
}

function buildApiGateway(d: ApiGatewayDraft): Built<ApiGatewayProperties> {
  const properties: ApiGatewayProperties = { kind: "apiGateway" };
  const apiName = optionalText(d.apiName);
  if (apiName !== undefined) properties.apiName = apiName;
  const stageName = optionalText(d.stageName);
  if (stageName !== undefined && stageName !== DEFAULTS.apiGateway.stageName) properties.stageName = stageName;
  return { properties, errors: {} };
}

function ApiGatewayForm({ properties: p, context, onCommit }: FormProps<ApiGatewayProperties>): ReactElement {
  const { draft, update, errors } = useBlockForm<ApiGatewayDraft, ApiGatewayProperties>(
    () => ({ apiName: p?.apiName ?? "", stageName: p?.stageName ?? "" }),
    buildApiGateway,
    onCommit,
  );

  return (
    <Section title="HTTP API">
      <TextField
        label="API name"
        value={draft.apiName}
        placeholder={derivedName({ kind: "apiGateway" }, context)}
        error={errors.apiName}
        mono
          testId="prop-apiName"
        onChange={(apiName) => update({ apiName })}
      />
      <TextField
        label="Stage"
        value={draft.stageName}
        placeholder={DEFAULTS.apiGateway.stageName}
        error={errors.stageName}
        mono
          testId="prop-stageName"
        onChange={(stageName) => update({ stageName })}
      />
    </Section>
  );
}

export const apiGatewayInspector = awsCustomInspector("apiGateway", ApiGatewayForm);
