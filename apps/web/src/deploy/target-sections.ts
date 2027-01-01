import type { ComponentType } from "react";
import type { CloudProvider } from "@bifrost/shared";
import { AwsTargetSection } from "./aws/TargetSection";
import { GoogleTargetSection } from "./google/TargetSection";
import type { TargetSectionProps } from "./target-parts";

export const TARGET_SECTIONS: Readonly<Record<CloudProvider, ComponentType<TargetSectionProps>>> = { aws: AwsTargetSection, gcp: GoogleTargetSection };
