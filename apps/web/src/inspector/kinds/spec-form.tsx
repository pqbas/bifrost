import { useCallback, type ReactElement } from "react";
import { DEFAULTS, derivedPhysicalName, type BlockKind, type BlockProperties, type EnvVar, type PropertyErrors } from "@bifrost/shared";
import { Row, Section, SegmentedField, SelectField, SwitchField, TextField, intText, optionalInt, optionalText, useBlockForm, type Built } from "../fields";
import { buildEnvironment, envRowsOf, EnvironmentSection, type EnvRow } from "../environment";
import type { BlockContext, KindFormProps } from "./context";

type Option = { value: string; label: string };

export type FieldSpec<Key extends string = string> =
  /** `prefix` goes before the derived name in the placeholder. */
  | { type: "name"; key: Key; label: string; prefix?: string }
  | { type: "text"; key: Key; label: string; mono?: boolean }
  | { type: "int"; key: Key; label: string; suffix?: string }
  | { type: "select"; key: Key; label: string; options: readonly Option[] }
  | { type: "segmented"; key: Key; label: string; options: readonly Option[] }
  | { type: "switch"; key: Key; label: string };

type Layout<Key extends string> = FieldSpec<Key> | FieldSpec<Key>[];

type EnvironmentSpec = { title: string; environment: true };

const FIELD_DEFAULTS = { prefix: "", suffix: "", mono: false };

export interface FormSpec<Key extends string = string> {
  sections: Array<{ title: string; fields: Layout<Key>[] } | EnvironmentSpec>;
}

export const plain = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: value }));

export const portField = <Key extends string>(key: Key, label: string): FieldSpec<Key> => ({ type: "int", key, label });

export const name = <Key extends string>(key: Key, label: string): FieldSpec<Key> => ({ type: "name", key, label });

export const publicAccess: FieldSpec<"publicAccess"> = { type: "switch", key: "publicAccess", label: "Open to the internet" };

export const labelled = <T extends string>(values: readonly T[], labels: Record<T, string>): Array<{ value: T; label: string }> => values.map((value) => ({ value, label: labels[value] }));

export const environment: EnvironmentSpec = { title: "Environment variables", environment: true };

type Draft = Record<string, string | boolean>;

interface SpecDraft {
  fields: Draft;
  environment: EnvRow[];
}

const hasEnvironment = (spec: FormSpec): boolean => spec.sections.some((s) => "environment" in s);

const fieldsOf = (spec: FormSpec): FieldSpec[] => spec.sections.flatMap((s) => ("fields" in s ? s.fields.flat() : []));

const defaultsOf = (kind: BlockKind): Record<string, unknown> => (DEFAULTS as Partial<Record<BlockKind, Record<string, unknown>>>)[kind] ?? {};

function initialDraft(kind: BlockKind, spec: FormSpec, p: Record<string, unknown> | undefined): Draft {
  const defaults = defaultsOf(kind);
  return Object.fromEntries(
    fieldsOf(spec).map((f): [string, string | boolean] => {
      const value = p?.[f.key];
      if (f.type === "switch") return [f.key, typeof value === "boolean" ? value : defaults[f.key] === true];
      if (f.type === "select" || f.type === "segmented") return [f.key, typeof value === "string" ? value : String(defaults[f.key] ?? "")];
      if (f.type === "int") return [f.key, intText(typeof value === "number" ? value : undefined)];
      return [f.key, typeof value === "string" ? value : ""];
    }),
  );
}

function buildFor(kind: BlockKind, spec: FormSpec): (d: SpecDraft) => Built<BlockProperties> {
  const defaults = defaultsOf(kind);
  return ({ fields: d, environment: rows }) => {
    const errors: PropertyErrors = {};
    const properties: Record<string, unknown> = { kind };
    for (const f of fieldsOf(spec)) {
      const value = d[f.key];
      if (f.type === "switch") {
        if (value !== (defaults[f.key] === true)) properties[f.key] = value;
      } else if (f.type === "select" || f.type === "segmented") {
        if (value !== defaults[f.key]) properties[f.key] = value;
      } else if (f.type === "int") {
        const n = optionalInt(String(value), f.key, errors);
        if (n !== undefined) properties[f.key] = n;
      } else {
        const text = optionalText(String(value));
        if (text !== undefined) properties[f.key] = text;
      }
    }
    if (!hasEnvironment(spec)) return { properties: properties as unknown as BlockProperties, errors };
    const { environment, remap } = buildEnvironment(rows);
    if (environment.length) properties.environment = environment;
    return { properties: properties as unknown as BlockProperties, errors, remap };
  };
}

interface FieldProps {
  field: FieldSpec;
  kind: BlockKind;
  draft: Draft;
  errors: PropertyErrors;
  context: BlockContext;
  update: (patch: Draft) => void;
}

function SpecField({ field, kind, draft, errors, context, update }: FieldProps): ReactElement {
  const f = { ...FIELD_DEFAULTS, ...field };
  const testId = `prop-${f.key}`;
  const defaults = defaultsOf(kind);
  switch (f.type) {
    case "switch":
      return <SwitchField label={f.label} checked={draft[f.key] === true} testId={testId} onChange={(v) => update({ [f.key]: v })} />;
    case "select":
      return <SelectField label={f.label} value={String(draft[f.key])} options={f.options} testId={testId} onChange={(v) => update({ [f.key]: v })} />;
    case "segmented":
      return <SegmentedField label={f.label} value={String(draft[f.key])} options={f.options} testId={testId} onChange={(v) => update({ [f.key]: v })} />;
    case "int":
      return (
        <TextField
          label={f.label}
          value={String(draft[f.key])}
          placeholder={String(defaults[f.key] ?? "")}
          suffix={f.suffix}
          numeric
          error={errors[f.key]}
          testId={testId}
          onChange={(v) => update({ [f.key]: v })}
        />
      );
    case "name":
    case "text":
      return (
        <TextField
          label={f.label}
          value={String(draft[f.key])}
          placeholder={f.type === "name" ? f.prefix + derivedPhysicalName({ kind } as BlockProperties, context.identifier, context.projectSlug) : String(defaults[f.key] ?? "")}
          mono={f.type === "name" || f.mono}
          error={errors[f.key]}
          testId={testId}
          onChange={(v) => update({ [f.key]: v })}
        />
      );
  }
}

interface Props extends KindFormProps {
  kind: BlockKind;
  spec: FormSpec;
}

export function SpecForm({ kind, spec, properties, context, onCommit }: Props): ReactElement {
  const build = useCallback((d: SpecDraft) => buildFor(kind, spec)(d), [kind, spec]);
  const { draft, update, errors } = useBlockForm<SpecDraft, BlockProperties>(
    () => {
      const own = properties?.kind === kind ? (properties as unknown as Record<string, unknown>) : undefined;
      return { fields: initialDraft(kind, spec, own), environment: envRowsOf(own?.environment as EnvVar[] | undefined) };
    },
    build,
    onCommit,
  );
  const render = (f: FieldSpec): ReactElement => <SpecField key={f.key} field={f} kind={kind} draft={draft.fields} errors={errors} context={context} update={(patch) => update({ fields: { ...draft.fields, ...patch } })} />;
  return (
    <>
      {spec.sections.map((section) =>
        "environment" in section ? (
          <EnvironmentSection key={section.title} rows={draft.environment} errors={errors} onChange={(environment) => update({ environment })} />
        ) : (
          <Section key={section.title} title={section.title}>
            {section.fields.map((layout, i) => (Array.isArray(layout) ? <Row key={i}>{layout.map(render)}</Row> : render(layout)))}
          </Section>
        ),
      )}
    </>
  );
}
