import type { ReactElement } from "react";
import { DEFAULTS, EXTERNAL_SERVICE_PRESETS, EXTERNAL_SERVICES, type ExternalServiceId, type ExternalServiceProperties } from "@bifrost/shared";
import { Section, SelectField, TextField, optionalText, useBlockForm, type Built } from "../fields";
import { derivedName, type FormProps } from "./context";
import { customInspector } from "./contract";

interface Draft {
  service: ExternalServiceId;
  serviceName: string;
  baseUrl: string;
  secretName: string;
}

const SERVICE_OPTIONS = EXTERNAL_SERVICES.map((value) => ({ value, label: EXTERNAL_SERVICE_PRESETS[value].label }));

function build(d: Draft): Built<ExternalServiceProperties> {
  const properties: ExternalServiceProperties = { kind: "externalService" };
  if (d.service !== DEFAULTS.externalService.service) properties.service = d.service;
  const serviceName = d.service === "custom" ? optionalText(d.serviceName) : undefined;
  if (serviceName !== undefined) properties.serviceName = serviceName;
  const baseUrl = optionalText(d.baseUrl);
  if (baseUrl !== undefined) properties.baseUrl = baseUrl;
  const secretName = optionalText(d.secretName);
  if (secretName !== undefined) properties.secretName = secretName;
  return { properties, errors: {} };
}

function ExternalServiceForm({ properties: p, context, onCommit }: FormProps<ExternalServiceProperties>): ReactElement {
  const { draft, update, errors } = useBlockForm<Draft, ExternalServiceProperties>(
    () => ({ service: p?.service ?? DEFAULTS.externalService.service, serviceName: p?.serviceName ?? "", baseUrl: p?.baseUrl ?? "", secretName: p?.secretName ?? "" }),
    build,
    onCommit,
  );
  const preset = EXTERNAL_SERVICE_PRESETS[draft.service];
  return (
    <Section title="Service">
      <SelectField label="Service" value={draft.service} options={SERVICE_OPTIONS} testId="prop-service" onChange={(service) => update({ service })} />
      {draft.service === "custom" && (
        <TextField label="API name" value={draft.serviceName} placeholder="Custom API" error={errors.serviceName} testId="prop-serviceName" onChange={(serviceName) => update({ serviceName })} />
      )}
      <TextField
        label={preset.urlLabel}
        value={draft.baseUrl}
        placeholder={preset.baseUrl ?? (draft.service === "supabase" ? "https://abcd.supabase.co" : "https://api.example.com")}
        mono
        error={errors.baseUrl}
        testId="prop-baseUrl"
        onChange={(baseUrl) => update({ baseUrl })}
      />
      <TextField
        label="Secret name"
        value={draft.secretName}
        placeholder={derivedName(build(draft).properties, context)}
        mono
        error={errors.secretName}
        testId="prop-secretName"
        onChange={(secretName) => update({ secretName })}
      />
    </Section>
  );
}

export const externalServiceInspector = customInspector("externalService", ExternalServiceForm);
