import type { DeploySettings } from "@bifrost/shared";

type AwsPlace = Pick<DeploySettings, "profile" | "region">;

const awsTargetText = ({ profile, region }: AwsPlace): string => `AWS profile ${profile}, region ${region}`;

export const awsTargetLine = (settings: AwsPlace): string => `${awsTargetText(settings)}.`;
