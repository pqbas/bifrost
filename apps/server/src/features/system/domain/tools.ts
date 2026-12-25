import type { ToolId } from "@bifrost/shared";

export interface FoundTool {
  path: string;
  version: string | null;
}

/** Finds a command line tool on this computer. */
export interface ToolProbe {
  find(command: string): Promise<FoundTool | null>;
  refresh?(): Promise<void>;
}

export interface ToolSpec {
  id: ToolId;
  label: string;
  /** Commands tried in order; the first one found wins. */
  commands: string[];
  required: boolean;
  purpose: string;
  install: string[];
}

export interface ToolBins {
  terraform: string;
  aws: string;
  gh: string;
}

const unique = (items: string[]): string[] => [...new Set(items)];

export function toolSpecs(bins: ToolBins): ToolSpec[] {
  return [
    {
      id: "terraform",
      label: "Terraform u OpenTofu",
      commands: unique([bins.terraform, "terraform", "tofu"]),
      required: true,
      purpose: "Genera el plan y despliega la arquitectura en AWS.",
      install: ["brew tap hashicorp/tap && brew install hashicorp/tap/terraform", "o, con OpenTofu: brew install opentofu"],
    },
    {
      id: "aws",
      label: "AWS CLI",
      commands: unique([bins.aws, "aws"]),
      required: true,
      purpose: "Lee tus perfiles de AWS y confirma la cuenta antes de desplegar.",
      install: ["brew install awscli", "luego inicia sesión con: aws login (o aws configure sso)"],
    },
    {
      id: "gh",
      label: "GitHub CLI",
      commands: unique([bins.gh, "gh"]),
      required: false,
      purpose: "Publica el proyecto en GitHub e invita a tu equipo. Es opcional.",
      install: ["brew install gh", "luego inicia sesión con: gh auth login"],
    },
  ];
}

export interface ToolStatus extends Omit<ToolSpec, "commands"> {
  found: FoundTool | null;
}

export async function checkTools(specs: ToolSpec[], probe: ToolProbe): Promise<ToolStatus[]> {
  await probe.refresh?.();
  return Promise.all(
    specs.map(async ({ commands, ...spec }) => {
      for (const command of commands) {
        const found = await probe.find(command);
        if (found) return { ...spec, found };
      }
      return { ...spec, found: null };
    }),
  );
}
