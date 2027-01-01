import { defineAwsBlock, type AwsBlockDefinition } from "../src/blocks/aws/contract.js";
import { defineGoogleBlock, type GoogleBlockDefinition } from "../src/blocks/google/contract.js";

interface SampleProperties {
  kind: "sample";
}

type AwsSample = AwsBlockDefinition<SampleProperties, object>;
type GoogleSample = GoogleBlockDefinition<SampleProperties, object>;

const common = {
  kind: "sample",
  fields: {},
  parse: (): SampleProperties => ({ kind: "sample" }),
  validate: (): void => undefined,
  settings: (): object => ({}),
  handoff: null,
} as const;

const looks = { label: "Sample", tech: "sample", description: "A sample block.", category: "data" } as const;
const awsSpec = { ...looks, terraformType: "aws_sample" } as const;
const googleSpec = { ...looks, terraformType: "google_sample" } as const;

export const awsDefinition = defineAwsBlock<SampleProperties, object>()({ ...common, provider: "aws", spec: awsSpec, wiring: { targets: { lambda: "consumeQueue", s3: "access" }, compute: true } });
export const googleDefinition = defineGoogleBlock<SampleProperties, object>()({ ...common, provider: "gcp", spec: googleSpec, wiring: { targets: { cloudRun: "pubsubPush", cloudStorage: "access" } } });

const { parse: _parse, ...withoutParse } = common;

// @ts-expect-error
export const awsWithoutParse: AwsSample = { ...withoutParse, provider: "aws", spec: awsSpec, wiring: { targets: {} } };
// @ts-expect-error
export const googleWithoutParse: GoogleSample = { ...withoutParse, provider: "gcp", spec: googleSpec, wiring: { targets: {} } };
// @ts-expect-error
export const awsWithoutTargets: AwsSample = { ...common, provider: "aws", spec: awsSpec, wiring: {} };
// @ts-expect-error
export const googleWithoutTargets: GoogleSample = { ...common, provider: "gcp", spec: googleSpec, wiring: {} };
// @ts-expect-error
export const awsWithGoogleConnection: AwsSample = { ...common, provider: "aws", spec: awsSpec, wiring: { targets: { lambda: "pubsubPush" } } };
// @ts-expect-error
export const googleWithAwsConnection: GoogleSample = { ...common, provider: "gcp", spec: googleSpec, wiring: { targets: { cloudRun: "consumeQueue" } } };
// @ts-expect-error
export const googleWithCompute: GoogleSample = { ...common, provider: "gcp", spec: googleSpec, wiring: { targets: {}, compute: true } };
// @ts-expect-error
export const awsWithGoogleResource: AwsSample = { ...common, provider: "aws", spec: googleSpec, wiring: { targets: {} } };
// @ts-expect-error
export const googleWithAwsResource: GoogleSample = { ...common, provider: "gcp", spec: awsSpec, wiring: { targets: {} } };
