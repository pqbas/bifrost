import { AWS_ACCESS_TARGETS } from "./access.js";
import { PORT_LIMITS } from "../common.js";
import { checkInt, checkName, choice, compact, flag, number, overridesOf, text } from "../fields.js";
import { derivedName } from "./fields.js";
import { defineAwsBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export const EC2_INSTANCE_TYPES = ["t3.nano", "t3.micro", "t3.small", "t3.medium", "t4g.nano", "t4g.micro", "t4g.small", "t4g.medium"] as const;
export type Ec2InstanceType = (typeof EC2_INSTANCE_TYPES)[number];

export interface Ec2Properties {
  kind: "ec2";
  instanceName?: string;
  instanceType?: Ec2InstanceType;
  appPort?: number;
  openToInternet?: boolean;
}

export type Ec2Settings = Settings<Ec2Properties, "instanceName">;

const defaults = { instanceType: "t3.micro", appPort: 80, openToInternet: false } as const satisfies Omit<Ec2Settings, "instanceName">;

export const ec2Settings = (p?: Ec2Properties): Ec2Settings => ({ ...defaults, ...overridesOf(p) });

export const isArmInstanceType = (type: string): boolean => /^[a-z]+\d+[a-z]*g[a-z]*\./.test(type);

export const EC2_USER_DATA_FILE = "user-data.sh";

export const ec2Block = defineAwsBlock<Ec2Properties, Ec2Settings>()({
  kind: "ec2",
  provider: "aws",
  spec: {
    label: "EC2",
    tech: "instance",
    terraformType: "aws_instance",
    description: "Virtual machine in the default VPC with a placeholder web server.",
    category: "compute",
  },
  defaults,
  settings: ec2Settings,
  nameField: "instanceName",
  fields: {
    instanceName: derivedName("the instance"),
    instanceType: { type: "enum", hint: "Instance type.", values: EC2_INSTANCE_TYPES, default: defaults.instanceType },
    appPort: { type: "integer", hint: "Port the app listens on.", range: PORT_LIMITS, default: defaults.appPort },
    openToInternet: { type: "boolean", hint: "Opens the app port to the internet.", default: defaults.openToInternet },
  },
  parse: (i) =>
    compact<Ec2Properties>({
      kind: "ec2",
      instanceName: text(i, "instanceName"),
      instanceType: choice(i, "instanceType", EC2_INSTANCE_TYPES),
      appPort: number(i, "appPort"),
      openToInternet: flag(i, "openToInternet"),
    }),
  validate: (p, errors) => {
    checkName(errors, "instanceName", p.instanceName, (v) => (v.length <= 255 ? null : "Up to 255 characters."));
    if (p.instanceType !== undefined && !EC2_INSTANCE_TYPES.includes(p.instanceType)) errors.instanceType = "Unsupported type.";
    checkInt(errors, "appPort", p.appPort, PORT_LIMITS);
  },
  handoff: "code",
  wiring: { targets: AWS_ACCESS_TARGETS, compute: true },
});
