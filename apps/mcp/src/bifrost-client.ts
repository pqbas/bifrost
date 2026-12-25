import {
  AGENT_API,
  AGENT_CLIENT_HEADER,
  AGENT_SESSION_HEADER,
  API,
  API_TOKEN_ERROR,
  API_TOKEN_HEADER,
  DEPLOY_API,
  DIAGRAM_WRITER_HEADER,
  parseDiagram,
  type CreateProjectRequest,
  type Diagram,
  type DiagramChange,
  type DiagramChangesResponse,
  type DeployRunLogResponse,
  type DeployRunsResponse,
  type DeployStatusResponse,
  type ErrorResponse,
  type ProjectListResponse,
  type ProjectResponse,
  type ProjectSummaryResponse,
  type TemplateListResponse,
  type TerraformResponse,
} from "@bifrost/shared";

export const MCP_WRITER = "mcp";

export class BifrostUnavailable extends Error {
  constructor(url: string) {
    super(`No pude conectar con Bifrost en ${url}. Ejecuta \`bun run dev\` en la raíz del repo de Bifrost y vuelve a intentarlo.`);
  }
}

export class BifrostError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class BifrostUnauthorized extends BifrostError {
  constructor() {
    super("Bifrost rechazó el token de acceso. Si reiniciaste Bifrost, vuelve a intentarlo; si sigue fallando, revisa que BIFROST_URL y BIFROST_TOKEN_FILE apunten al servidor en ejecución.", 401);
  }
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface AgentIdentity {
  session: string;
  client: () => string | null;
}

const ANONYMOUS: AgentIdentity = { session: "", client: () => null };

export class BifrostClient {
  constructor(
    readonly baseUrl: string,
    private readonly fetchImpl: Fetch = (input, init) => fetch(input, init),
    private readonly identity: AgentIdentity = ANONYMOUS,
    private readonly token: () => string | null = () => null,
  ) {}

  private identityHeaders(): Record<string, string> {
    const token = this.token();
    const auth: Record<string, string> = token ? { [API_TOKEN_HEADER]: token } : {};
    if (!this.identity.session) return auth;
    const client = this.identity.client();
    return { ...auth, [AGENT_SESSION_HEADER]: this.identity.session, ...(client ? { [AGENT_CLIENT_HEADER]: client } : {}) };
  }

  async heartbeat(): Promise<boolean> {
    return this.ping("POST", AGENT_API.heartbeat);
  }

  async leave(): Promise<boolean> {
    return this.identity.session ? this.ping("DELETE", AGENT_API.session(encodeURIComponent(this.identity.session))) : false;
  }

  private async ping(method: string, path: string): Promise<boolean> {
    try {
      const res = await this.fetchImpl(new URL(path, this.baseUrl).href, { method, headers: { "content-type": "application/json", ...this.identityHeaders() } });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = new URL(path, this.baseUrl).href;
    let res: Response;
    try {
      res = await this.fetchImpl(url, { ...init, headers: { "content-type": "application/json", [DIAGRAM_WRITER_HEADER]: MCP_WRITER, ...this.identityHeaders(), ...(init.headers ?? {}) } });
    } catch {
      throw new BifrostUnavailable(this.baseUrl);
    }
    const body = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const error = body as ErrorResponse | null;
      if (res.status === 401 && error?.code === API_TOKEN_ERROR) throw new BifrostUnauthorized();
      const message = error?.error ?? `HTTP ${res.status}`;
      if (res.status === 404 && path.startsWith("/api/projects/") && path.includes("/deploy")) throw new BifrostError("Este servidor de Bifrost no tiene la función de despliegue activa.", 404);
      throw new BifrostError(message, res.status);
    }
    return body as T;
  }

  listProjects(): Promise<ProjectListResponse> {
    return this.request(API.projects);
  }

  listTemplates(): Promise<TemplateListResponse> {
    return this.request(API.templates);
  }

  createProject(body: CreateProjectRequest): Promise<ProjectResponse> {
    return this.request(API.projects, { method: "POST", body: JSON.stringify(body) });
  }

  async getDiagram(projectId: string): Promise<Diagram> {
    const parsed = parseDiagram(await this.request(API.diagram(encodeURIComponent(projectId))));
    if (!parsed.ok) throw new BifrostError(`Bifrost devolvió un diagrama inválido: ${parsed.error}`, 500);
    return parsed.diagram;
  }

  changeDiagram(projectId: string, changes: DiagramChange[]): Promise<DiagramChangesResponse> {
    return this.request(API.diagramChanges(encodeURIComponent(projectId)), { method: "POST", body: JSON.stringify({ changes }) });
  }

  terraform(projectId: string): Promise<TerraformResponse> {
    return this.request(API.terraform(encodeURIComponent(projectId)));
  }

  deployStatus(projectId: string): Promise<DeployStatusResponse> {
    return this.request(DEPLOY_API.status(encodeURIComponent(projectId)));
  }

  runs(projectId: string): Promise<DeployRunsResponse> {
    return this.request(DEPLOY_API.runs(encodeURIComponent(projectId)));
  }

  runLog(projectId: string, runId: string): Promise<DeployRunLogResponse> {
    return this.request(DEPLOY_API.runLog(encodeURIComponent(projectId), encodeURIComponent(runId)));
  }

  async resolveProject(ref: string): Promise<ProjectSummaryResponse> {
    const { projects } = await this.listProjects();
    const byId = projects.find((p) => p.id === ref);
    if (byId) return byId;
    const key = ref.trim().toLowerCase();
    const byName = projects.filter((p) => p.name.toLowerCase() === key);
    if (byName.length === 1 && byName[0]) return byName[0];
    const known = projects.map((p) => `"${p.name}" (${p.id})`).join(", ");
    throw new BifrostError(`No existe el proyecto "${ref}". ${known ? `Proyectos: ${known}.` : "Todavía no hay proyectos, crea uno con create_project."}`, 404);
  }
}
