import { AWS_INSPECTORS } from "../src/inspector/kinds/aws";
import { awsCustomInspector, awsSpecInspector, type AwsInspectors } from "../src/inspector/kinds/aws/contract";
import type { InspectorUnit } from "../src/inspector/kinds/contract";
import { GCP_INSPECTORS } from "../src/inspector/kinds/google";
import { googleCustomInspector, googleSpecInspector, type GoogleInspectors } from "../src/inspector/kinds/google/contract";

export const awsUnit = awsSpecInspector("sns", { sections: [{ title: "Topic", fields: [{ type: "name", key: "topicName", label: "Topic name" }] }] });
export const googleUnit = googleSpecInspector("workflows", { sections: [{ title: "Workflow", fields: [{ type: "name", key: "workflowName", label: "Name" }] }] });
export const awsCustomUnit = awsCustomInspector("sns", () => null);
export const googleCustomUnit = googleCustomInspector("workflows", () => null);

// @ts-expect-error
export const awsCustomUnitForGoogleKind = awsCustomInspector("workflows", () => null);
// @ts-expect-error
export const googleCustomUnitForAwsKind = googleCustomInspector("sns", () => null);
// @ts-expect-error
export const unitWithoutForm: InspectorUnit<"sns"> = { kind: "sns" };
// @ts-expect-error
export const awsUnitForGoogleKind = awsSpecInspector("workflows", { sections: [] });
// @ts-expect-error
export const googleUnitForAwsKind = googleSpecInspector("sns", { sections: [] });
// @ts-expect-error
export const unitWithUnknownProperty = awsSpecInspector("sns", { sections: [{ title: "Topic", fields: [{ type: "name", key: "workflowName", label: "Name" }] }] });

const { lambda, ...awsWithoutLambda } = AWS_INSPECTORS;
const { cloudRun, ...googleWithoutCloudRun } = GCP_INSPECTORS;

export const awsRecord: AwsInspectors = { ...awsWithoutLambda, lambda };
export const googleRecord: GoogleInspectors = { ...googleWithoutCloudRun, cloudRun };
// @ts-expect-error
export const awsRecordWithoutLambda: AwsInspectors = awsWithoutLambda;
// @ts-expect-error
export const googleRecordWithoutCloudRun: GoogleInspectors = googleWithoutCloudRun;
