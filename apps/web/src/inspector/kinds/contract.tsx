import type { ComponentType, ReactElement } from "react";
import type { BlockKind, PropertiesOf } from "@bifrost/shared";
import type { FormProps, KindFormProps } from "./context";
import { SpecForm, type FormSpec } from "./spec-form";

export type KindForm = ComponentType<KindFormProps>;

export interface InspectorUnit<K extends BlockKind = BlockKind> {
  readonly kind: K;
  readonly Form: KindForm;
}

export type Inspectors<K extends BlockKind> = { readonly [Kind in K]: InspectorUnit<Kind> };

export type PropertyKeyOf<K extends BlockKind> = Exclude<keyof PropertiesOf<K>, "kind"> & string;

export type KindFormSpec<K extends BlockKind> = FormSpec<PropertyKeyOf<K>>;

export type OwnForm<K extends BlockKind> = ComponentType<FormProps<PropertiesOf<K>>>;

export function customInspector<K extends BlockKind>(kind: K, Own: OwnForm<K>): InspectorUnit<K> {
  function CustomKindForm({ properties, context, onCommit }: KindFormProps): ReactElement {
    const mine = properties?.kind === kind ? (properties as PropertiesOf<K>) : undefined;
    return <Own properties={mine} context={context} onCommit={onCommit as (p: PropertiesOf<K> | undefined) => void} />;
  }
  return { kind, Form: CustomKindForm };
}

export function specInspector<K extends BlockKind>(kind: K, spec: KindFormSpec<K>): InspectorUnit<K> {
  function SpecKindForm(props: KindFormProps): ReactElement {
    return <SpecForm kind={kind} spec={spec} {...props} />;
  }
  return { kind, Form: SpecKindForm };
}
