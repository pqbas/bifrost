import { CLOUD_IDS, type CloudProvider, type InstallStep, type ToolId } from "@bifrost/shared";
import { awsTool } from "./aws/tool.js";
import { googleTool } from "./google/tool.js";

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
  install: InstallStep[];
  installUrl: string;
}

export interface ToolBins {
  terraform: string;
  aws: string;
  gcloud: string;
  gh: string;
}

/** Command line tool of a cloud. Its id is also the command it runs as. */
export interface CloudTool extends Pick<ToolSpec, "label" | "purpose" | "install" | "installUrl"> {
  id: ToolId & keyof ToolBins;
}

const CLOUD_TOOLS: Readonly<Record<CloudProvider, CloudTool>> = { aws: awsTool, gcp: googleTool };

const unique = (items: string[]): string[] => [...new Set(items)];

/** The CLI of a cloud is only required by a project that uses that cloud. */
export function toolSpecs(bins: ToolBins, requiredBy: readonly CloudProvider[] = [], offered: readonly CloudProvider[] = CLOUD_IDS): ToolSpec[] {
  return [
    {
      id: "terraform",
      label: "Terraform or OpenTofu",
      commands: unique([bins.terraform, "terraform", "tofu"]),
      required: true,
      purpose: "Builds the plan and deploys the architecture to your cloud.",
      install: [
        { kind: "install", note: null, command: "brew tap hashicorp/tap && brew install hashicorp/tap/terraform" },
        { kind: "install", note: "Or, with OpenTofu", command: "brew install opentofu" },
      ],
      installUrl: "https://developer.hashicorp.com/terraform/install",
    },
    ...CLOUD_IDS.filter((cloud) => offered.includes(cloud)).map((cloud): ToolSpec => {
      const { id, ...tool } = CLOUD_TOOLS[cloud];
      return { ...tool, id, commands: unique([bins[id], id]), required: requiredBy.includes(cloud) };
    }),
    {
      id: "gh",
      label: "GitHub CLI",
      commands: unique([bins.gh, "gh"]),
      required: false,
      purpose: "Publishes the project to GitHub and invites your team.",
      install: [
        { kind: "install", note: null, command: "brew install gh" },
        { kind: "sign-in", note: "Then sign in", command: "gh auth login" },
      ],
      installUrl: "https://cli.github.com/",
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
