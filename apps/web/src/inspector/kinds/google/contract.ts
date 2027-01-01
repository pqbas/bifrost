import type { GoogleKind } from "@bifrost/shared";
import { customInspector, specInspector, type InspectorUnit, type Inspectors, type KindFormSpec, type OwnForm } from "../contract";

export type GoogleInspectors = Inspectors<GoogleKind>;

export const googleSpecInspector = <K extends GoogleKind>(kind: K, spec: KindFormSpec<K>): InspectorUnit<K> => specInspector(kind, spec);

export const googleCustomInspector = <K extends GoogleKind>(kind: K, Form: OwnForm<K>): InspectorUnit<K> => customInspector(kind, Form);
