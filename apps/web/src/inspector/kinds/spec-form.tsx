import { useCallback, type ReactElement } from "react";
import { DEFAULTS, PORT_LIMITS, derivedPhysicalName, type BlockKind, type BlockProperties, type PropertyErrors } from "@bifrost/shared";
import { Row, Section, SegmentedField, SelectField, SwitchField, TextField, intText, optionalInt, optionalText, useBlockForm, type Built } from "../fields";
import type { BlockContext, KindFormProps } from "./context";

type Option = { value: string; label: string };

export type FieldSpec =
  | { type: "name"; key: string; label: string; hint?: string }
  | { type: "text"; key: string; label: string; mono?: boolean; hint?: string }
  | { type: "int"; key: string; label: string; suffix?: string; limits?: readonly [number, number] }
  | { type: "select"; key: string; label: string; options: readonly Option[] }
  | { type: "segmented"; key: string; label: string; options: readonly Option[] }
  | { type: "switch"; key: string; label: string; hint?: string };

type Layout = FieldSpec | FieldSpec[];

export interface FormSpec {
  sections: Array<{ title: string; fields: Layout[]; note?: string }>;
}

export const plain = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: value }));

export const portField = (key: string, label: string): FieldSpec => ({ type: "int", key, label, limits: PORT_LIMITS });

type Draft = Record<string, string | boolean>;

const fieldsOf = (spec: FormSpec): FieldSpec[] => spec.sections.flatMap((s) => s.fields.flat());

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

function buildFor(kind: BlockKind, spec: FormSpec): (d: Draft) => Built<BlockProperties> {
  const defaults = defaultsOf(kind);
  return (d) => {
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
    return { properties: properties as unknown as BlockProperties, errors };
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

function SpecField({ field: f, kind, draft, errors, context, update }: FieldProps): ReactElement {
  const testId = `prop-${f.key}`;
  const defaults = defaultsOf(kind);
  switch (f.type) {
    case "switch":
      return <SwitchField label={f.label} checked={draft[f.key] === true} hint={f.hint} testId={testId} onChange={(v) => update({ [f.key]: v })} />;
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
          {...(f.suffix ? { suffix: f.suffix } : {})}
          numeric
          hint={f.limits ? `${f.limits[0]} a ${f.limits[1]}` : undefined}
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
          placeholder={f.type === "name" ? derivedPhysicalName({ kind } as BlockProperties, context.identifier, context.projectSlug) : String(defaults[f.key] ?? "")}
          mono={f.type === "name" || f.mono === true}
          hint={f.hint}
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
  const build = useCallback((d: Draft) => buildFor(kind, spec)(d), [kind, spec]);
  const { draft, update, errors } = useBlockForm<Draft, BlockProperties>(
    () => initialDraft(kind, spec, properties?.kind === kind ? (properties as unknown as Record<string, unknown>) : undefined),
    build,
    onCommit,
  );
  const render = (f: FieldSpec): ReactElement => <SpecField key={f.key} field={f} kind={kind} draft={draft} errors={errors} context={context} update={update} />;
  return (
    <>
      {spec.sections.map((section) => (
        <Section key={section.title} title={section.title}>
          {section.fields.map((layout, i) => (Array.isArray(layout) ? <Row key={i}>{layout.map(render)}</Row> : render(layout)))}
          {section.note && <p className="insp-note">{section.note}</p>}
        </Section>
      ))}
    </>
  );
}
