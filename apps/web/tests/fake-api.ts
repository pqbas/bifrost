import {
  ACCESS_API,
  API,
  DEPLOY_API,
  GITHUB_API,
  NOT_DEPLOYED_STACK,
  SERVICE_KEYS_API,
  SYSTEM_API,
  WEB_CRASH_API,
  type AccessTicketResponse,
  type DeployProfilesResponse,
  type DeployStatusResponse,
  type Diagram,
  type ErrorResponse,
  type GitHubStatusResponse,
  type HandoffResponse,
  type ProjectListResponse,
  type ProjectResponse,
  type ProjectSummaryResponse,
  type ProjectSync,
  type ServiceKeysResponse,
  type TerraformResponse,
  type ToolsResponse,
} from "@bifrost/shared";

export interface FakeProject {
  id: string;
  name: string;
  diagram: Diagram;
}

export interface FakeApi {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** Every request so far, as "METHOD /path?query". */
  requests: readonly string[];
}

const ROOT = "/fake/bifrost";
const CREATED_AT = "2026-12-01T10:00:00.000Z";
const UPDATED_AT = "2026-12-02T10:00:00.000Z";
const NO_SYNC: ProjectSync = { state: null, checking: false, checkedAt: null, clouds: [] };

const projectResponse = ({ id, name }: FakeProject): ProjectResponse => ({
  id,
  name,
  folder: `${ROOT}/${id}`,
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
});

const projectSummary = (project: FakeProject): ProjectSummaryResponse => ({
  ...projectResponse(project),
  editedAt: UPDATED_AT,
  blocks: project.diagram.nodes.length,
  connections: project.diagram.edges.length,
  cloud: { resources: 0, account: null, region: null, gcp: null, busy: false },
  lastRun: null,
  repo: null,
  sync: NO_SYNC,
  stack: NOT_DEPLOYED_STACK,
});

/** Answers by "METHOD /path". The query never changes an answer. */
function answersFor(projects: readonly FakeProject[]): Map<string, unknown> {
  const answers = new Map<string, unknown>([
    [`GET ${API.projects}`, { root: ROOT, projects: projects.map(projectSummary) } satisfies ProjectListResponse],
    [`GET ${SYSTEM_API.tools}`, { tools: [], ready: true } satisfies ToolsResponse],
    [`POST ${ACCESS_API.ticket}`, { ticket: "test" } satisfies AccessTicketResponse],
  ]);
  for (const project of projects) {
    const { id, diagram } = project;
    const folder = `${ROOT}/${id}`;
    answers
      .set(`GET ${API.project(id)}`, projectResponse(project))
      .set(`GET ${API.diagram(id)}`, diagram)
      .set(`POST ${API.terraform(id)}`, { files: [], warnings: [] } satisfies TerraformResponse)
      .set(`GET ${API.handoff(id)}`, {
        projectFolder: folder,
        codeFolder: `${folder}/code`,
        projectDoc: `${folder}/PROJECT.md`,
        blocks: [],
        orphans: [],
      } satisfies HandoffResponse)
      .set(`GET ${SERVICE_KEYS_API.list(id)}`, { keys: [] } satisfies ServiceKeysResponse)
      .set(`GET ${DEPLOY_API.status(id)}`, {
        settings: { profile: "default", region: "us-east-1", gcp: null, reviewPlan: true },
        run: null,
        deployment: null,
        targets: { deploy: ["aws"], destroy: [] },
        busy: false,
        simulated: true,
        sync: { ...NO_SYNC, blocks: [], others: [] },
        stack: NOT_DEPLOYED_STACK,
      } satisfies DeployStatusResponse)
      .set(`GET ${DEPLOY_API.profiles(id)}`, { profiles: ["default"] } satisfies DeployProfilesResponse)
      .set(`GET ${GITHUB_API.status(id)}`, {
        account: { state: "logged-out", login: null, detail: null },
        simulated: true,
        suggestedName: id,
        repo: null,
        sync: null,
      } satisfies GitHubStatusResponse);
  }
  return answers;
}

/** `NativeResponse` is the runtime's own `Response`, because happy-dom replaces the global one. */
export function createFakeApi(projects: readonly FakeProject[], NativeResponse: typeof Response): FakeApi {
  const answers = answersFor(projects);
  const requests: string[] = [];
  return {
    requests,
    async fetch(input, init) {
      const request = typeof input === "object" && "url" in input ? input : null;
      const url = new URL(request?.url ?? String(input), location.href);
      const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
      const local = url.origin === location.origin;
      const line = `${method} ${local ? url.pathname + url.search : url.href}`;
      requests.push(line);

      if (local && method === "POST" && url.pathname === WEB_CRASH_API) return new NativeResponse(null, { status: 204 });
      const answer = local ? answers.get(`${method} ${url.pathname}`) : undefined;
      if (answer !== undefined) return NativeResponse.json(answer);
      // Reported through the console, so a caller that catches the failure can't hide it.
      const error = `Fake API: unknown request ${line}`;
      console.error(error);
      return NativeResponse.json({ error } satisfies ErrorResponse, { status: 501 });
    },
  };
}
