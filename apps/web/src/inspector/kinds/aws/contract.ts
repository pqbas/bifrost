import type { AwsKind } from "@bifrost/shared";
import { customInspector, specInspector, type InspectorUnit, type Inspectors, type KindFormSpec, type OwnForm } from "../contract";

export type AwsInspectors = Inspectors<AwsKind>;

export const awsSpecInspector = <K extends AwsKind>(kind: K, spec: KindFormSpec<K>): InspectorUnit<K> => specInspector(kind, spec);

export const awsCustomInspector = <K extends AwsKind>(kind: K, Form: OwnForm<K>): InspectorUnit<K> => customInspector(kind, Form);
