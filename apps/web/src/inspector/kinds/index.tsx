import type { BlockKind } from "@bifrost/shared";
import { AWS_INSPECTORS } from "./aws";
import type { InspectorUnit, Inspectors, KindForm } from "./contract";
import { externalServiceInspector } from "./external-service";
import { GCP_INSPECTORS } from "./google";

const BLOCK_INSPECTORS: Inspectors<BlockKind> = { ...AWS_INSPECTORS, ...GCP_INSPECTORS, externalService: externalServiceInspector };

export const BLOCK_FORMS = Object.fromEntries(Object.values<InspectorUnit>(BLOCK_INSPECTORS).map(({ kind, Form }) => [kind, Form])) as Readonly<Record<BlockKind, KindForm>>;

export type { BlockContext, KindFormProps } from "./context";
