import { useCallback, useMemo, useRef, useState, type ReactElement } from "react";
import type { CloudProvider, DeployKind, ProjectResponse } from "@bifrost/shared";
import { useEdgesState, useNodesState, useReactFlow } from "@xyflow/react";
import { BLOCKS, BLOCK_KINDS, deployBlockers, lambdaSettings, projectSlug, uniqueBlockIdentifiers, type BlockProperties, type Diagram } from "@bifrost/shared";
import { fromFlow, toFlow } from "./diagram/mapping";
import { useDiagramSync } from "./diagram/useDiagramSync";
import type { BlockFlowNode, FlowEdge, FlowNode, PaletteItem } from "./diagram/flow-types";
import { BlockInspector } from "./inspector/BlockInspector";
import type { BlockContext } from "./inspector/kinds";
import { Canvas, makeNode } from "./canvas/Canvas";
import { Palette } from "./canvas/Palette";
import { EditableText } from "./canvas/EditableText";
import { nameErrorText, renameProject } from "./projects/api";
import { homePath, navigate, wantsDeployPanel } from "./router";
import {
  Blocks,
  Eraser,
  FileArchive,
  FileCode,
  GitBranch,
  LayoutGrid,
  Layers,
  PanelLeft,
  Plug,
  Rocket,
  ScrollText,
  SlidersHorizontal,
  SunMoon,
  TriangleExclamationPoint,
  Bomb,
  ArrowDown,
  ArrowUp,
} from "lucide-react";
import { openAgentDialog } from "./agent/store";
import { GitHubMark } from "./design/brand";
import { ActivityBar, Crumb, StatusBar, StatusItem, TopBar, type ActivityItem } from "./shell/Shell";
import { CommandPalette, type PaletteCommand } from "./shell/CommandPalette";
import { MOD_KEY, useHotkeys, usePersisted, useResizer } from "./shell/layout";
import { BlockIcon } from "./canvas/icons";
import type { Theme } from "./theme";
import { TerraformPanel } from "./terraform/TerraformPanel";
import { latestTerraform, useTerraform } from "./terraform/useTerraform";
import { EdgeWarningsContext, edgeWarningsOf } from "./canvas/edges/edge-warnings";
import { DeployPanel } from "./deploy/DeployPanel";
import { decorateEdges, decorateNodes, deployLabels, deployMarksOf } from "./deploy/marks";
import { StartRunDialog } from "./deploy/StartRunDialog";
import { useDeploy } from "./deploy/useDeploy";
import { downloadHandoff as downloadHandoffZip } from "./handoff/api";
import { HandoffSection } from "./handoff/HandoffSection";
import { decoratePlaceholders } from "./handoff/marks";
import { blockHandoff, placeholderIds, useHandoff } from "./handoff/store";
import { GitHubPanel } from "./github/GitHubPanel";
import { PublishDialog } from "./github/PublishDialog";
import { useGitHub } from "./github/store";

type DockView = "terraform" | "deploy" | "github";
const DOCK_KEY = "bifrost-dock";
const DOCK_VIEWS: readonly DockView[] = ["terraform", "deploy", "github"];
const isDockView = (v: unknown): v is DockView => DOCK_VIEWS.includes(v as DockView);

function initialDock(): DockView | null {
  if (wantsDeployPanel()) return "deploy";
  try {
    const stored = localStorage.getItem(DOCK_KEY);
    if (isDockView(stored) && stored !== "github") return stored;
    return localStorage.getItem("bifrost-terraform-open") === "1" ? "terraform" : null;
  } catch {
    return null;
  }
}

function rememberDock(view: DockView | null): void {
  try {
    localStorage.setItem(DOCK_KEY, view ?? "");
    localStorage.removeItem("bifrost-terraform-open");
  } catch {
    return;
  }
}

function downloadHandoff(projectId: string): void {
  void downloadHandoffZip(projectId).catch(() => undefined);
}

type Load = { state: "loading" } | { state: "ready"; name: string; provider?: CloudProvider | undefined } | { state: "error"; message: string };

interface Props {
  project: ProjectResponse;
  theme: Theme;
  onToggleTheme: () => void;
  onProjectChange: (project: ProjectResponse) => void;
}

const slugOf = (name: string): string =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "bifrost";

function blockContext(diagram: Diagram, nodeId: string, project: string): BlockContext {
  const identifiers = uniqueBlockIdentifiers(diagram.nodes);
  const index = diagram.nodes.findIndex((n) => n.id === nodeId);
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  const consumerTimeouts = diagram.edges
    .filter((e) => e.source === nodeId)
    .map((e) => byId.get(e.target))
    .filter((n) => n?.kind === "lambda")
    .map((n) => lambdaSettings(n?.properties?.kind === "lambda" ? n.properties : undefined).timeoutSeconds);
  return { identifier: identifiers[index] ?? "", projectSlug: projectSlug(project), consumerTimeouts };
}

function keepViewState<T extends FlowNode | FlowEdge>(current: readonly T[], next: T[]): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  return next.map((item) => {
    const before = byId.get(item.id) as (T & { measured?: unknown }) | undefined;
    if (!before) return item;
    return { ...item, ...(before.selected ? { selected: true } : {}), ...(before.measured ? { measured: before.measured } : {}) };
  });
}

export function ProjectView({ project, theme, onToggleTheme, onProjectChange }: Props): ReactElement {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([]);
  const { screenToFlowPosition, fitView } = useReactFlow<FlowNode, FlowEdge>();
  const [renameError, setRenameError] = useState<string | null>(null);

  const diagram: Diagram | null = useMemo(
    () => (load.state === "ready" ? fromFlow(load.name, nodes, edges, load.provider) : null),
    [load, nodes, edges],
  );
  const handoff = useHandoff(project.id);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const applyRemote = useCallback(
    (d: Diagram, initial: boolean) => {
      const flow = toFlow(d);
      if (initial) {
        setNodes(flow.nodes);
        setEdges(flow.edges);
        if (flow.nodes.length) requestAnimationFrame(() => requestAnimationFrame(() => void fitView({ padding: 0.3, maxZoom: 1 })));
      } else {
        const known = new Set(nodesRef.current.map((n) => n.id));
        const grew = flow.nodes.some((n) => !known.has(n.id));
        setNodes((current) => keepViewState(current, flow.nodes));
        setEdges((current) => keepViewState(current, flow.edges));
        if (grew) requestAnimationFrame(() => requestAnimationFrame(() => void fitView({ padding: 0.2, maxZoom: 1, duration: 300 })));
      }
      setLoad((l) => (l.state === "ready" && l.name === d.name && l.provider === d.provider ? l : { state: "ready", name: d.name, provider: d.provider }));
    },
    [setNodes, setEdges, fitView],
  );
  const { status } = useDiagramSync(project.id, diagram, {
    onRemote: applyRemote,
    onLoadError: (message) => setLoad({ state: "error", message }),
    onSaved: handoff.store.refresh,
  });
  const [dock, setDockState] = useState<DockView | null>(initialDock);
  const [lastDock, setLastDock] = useState<DockView>(() => initialDock() ?? "terraform");
  const [sidebarOpen, setSidebarOpen] = usePersisted<boolean>("bifrost-sidebar", () => true);
  const [dockWidth, setDockWidth] = usePersisted<number>("bifrost-dock-width", () => 520);
  const startResize = useResizer(dockWidth, setDockWidth, 360, 900);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const terraform = useTerraform(project.id, diagram, true);
  const terraformResult = latestTerraform(terraform);
  const edgeWarnings = useMemo(() => edgeWarningsOf(terraformResult), [terraformResult]);
  const selectedKey = [...nodes.filter((n) => n.selected).map((n) => n.id), ...edges.filter((e) => e.selected).map((e) => e.id)].join("|");
  const selectedIds = useMemo(() => new Set(selectedKey ? selectedKey.split("|") : []), [selectedKey]);
  const deploy = useDeploy(project.id);
  const github = useGitHub(project.id);
  const githubSync = github.state.status?.sync ?? null;
  const githubPending = githubSync ? githubSync.behind > 0 || githubSync.bifrostChanges.length > 0 || githubSync.ahead > 0 : false;
  const setDock = useCallback(
    (view: DockView | null) => {
      if (view === "github") github.store.refresh();
      if (view) setLastDock(view);
      rememberDock(view);
      if (dock !== view) requestAnimationFrame(() => requestAnimationFrame(() => void fitView({ padding: 0.2, maxZoom: 1, duration: 220 })));
      setDockState(view);
    },
    [github.store, fitView, dock],
  );
  const toggleDock = (view: DockView): void => setDock(dock === view ? null : view);
  const deployOpen = dock === "deploy";
  const deployStatus = deploy.state.status;
  const deployMarks = useMemo(() => deployMarksOf(deployStatus?.run ?? null, deployOpen || (deployStatus?.busy ?? false)), [deployStatus, deployOpen]);
  const placeholders = useMemo(() => placeholderIds(handoff.state.data), [handoff.state.data]);
  const flowNodes = useMemo(() => decoratePlaceholders(decorateNodes(nodes, deployMarks), placeholders), [nodes, deployMarks, placeholders]);
  const flowEdges = useMemo(() => decorateEdges(edges, deployMarks), [edges, deployMarks]);
  const deployedCount = deployStatus?.deployment?.resources.length ?? 0;
  const deployBusy = deployStatus?.busy ?? false;
  const [starting, setStarting] = useState<DeployKind | null>(null);
  const askToStart = (kind: DeployKind): void => {
    deploy.store.clearError();
    deploy.store.checkIdentity();
    setStarting(kind);
  };

  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const selectedNodes = nodes.filter((n) => n.selected);
  const soleSelectedBlock = selectedNodes.length === 1 && selectedNodes[0]?.type === "block" ? selectedNodes[0].id : null;
  const shownId = inspectedId && soleSelectedBlock ? soleSelectedBlock : inspectedId;
  const inspected = nodes.find((n): n is BlockFlowNode => n.id === shownId && n.type === "block") ?? null;
  const closeInspector = useCallback(() => setInspectedId(null), []);
  const openInspector = useCallback(
    (id: string) => {
      setInspectedId(id);
      setNodes((ns) => ns.map((n) => (n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })));
    },
    [setNodes],
  );
  const updateInspected = useCallback(
    (patch: { name?: string | undefined; properties?: BlockProperties | undefined }) => {
      if (!shownId) return;
      setNodes((ns) => ns.map((n) => (n.id === shownId && n.type === "block" ? { ...n, data: { ...n.data, ...patch } } : n)));
    },
    [shownId, setNodes],
  );

  const addAtCenter = useCallback(
    (item: PaletteItem) => {
      const el = document.querySelector(".canvas");
      const r = el?.getBoundingClientRect();
      const jitter = () => (Math.random() - 0.5) * 80;
      const center = r
        ? screenToFlowPosition({ x: r.left + r.width / 2 + jitter(), y: r.top + r.height / 2 + jitter() })
        : { x: 0, y: 0 };
      setNodes((ns) => [...ns, makeNode(item, center)]);
    },
    [screenToFlowPosition, setNodes],
  );

  const dropAt = useCallback(
    (item: PaletteItem, x: number, y: number) => {
      if (!document.elementFromPoint(x, y)?.closest(".canvas")) return;
      setNodes((ns) => [...ns, makeNode(item, screenToFlowPosition({ x, y }))]);
    },
    [screenToFlowPosition, setNodes],
  );

  const clear = useCallback(() => {
    if (!window.confirm("¿Borrar todo el diagrama?")) return;
    setNodes([]);
    setEdges([]);
  }, [project.id, setNodes, setEdges]);

  const rename = useCallback(
    (name: string) => {
      if (!name) return;
      setRenameError(null);
      renameProject(project.id, name).then(onProjectChange, (err: unknown) => setRenameError(nameErrorText(err)));
    },
    [project.id, onProjectChange],
  );

  const ready = load.state === "ready";
  const run = deployStatus?.run ?? null;
  const warnings = terraformResult?.warnings.length ?? 0;
  const blockers = useMemo(() => deployBlockers(terraformResult?.warnings ?? []), [terraformResult]);
  const deployBlocked = blockers.length > 0;
  const blockedReason = deployBlocked
    ? `${blockers.length === 1 ? "Hay una conexión que no existe" : `Hay ${blockers.length} conexiones que no existen`} en AWS. Corrige o borra las conexiones en rojo para desplegar.`
    : null;
  const repo = github.state.status?.repo ?? null;
  const githubReady = github.state.status?.account.state === "ready";
  const [publishing, setPublishing] = useState(false);
  const startPublish = (): void => {
    if (!githubReady) return setDock("github");
    github.store.dismiss();
    github.store.loadOwners();
    setPublishing(true);
  };
  const canInspect = Boolean(inspected || soleSelectedBlock);
  const toggleInspector = (): void => {
    if (inspected) return closeInspector();
    if (soleSelectedBlock) openInspector(soleSelectedBlock);
  };
  const locateBlockers = (): void => {
    const edgeIds = new Set(blockers.flatMap((w) => w.edgeIds));
    const nodeIds = [...new Set(blockers.flatMap((w) => w.nodeIds))];
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((e) => (Boolean(e.selected) === edgeIds.has(e.id) ? e : { ...e, selected: edgeIds.has(e.id) })));
    setDock("terraform");
    const afterDockFit = (fn: () => void): number => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(fn)));
    afterDockFit(() => void fitView({ nodes: nodeIds.map((id) => ({ id })), padding: 0.4, maxZoom: 1, duration: 220 }));
  };
  const startDeploy = (): void => (deployBusy ? setDock("deploy") : deployBlocked ? locateBlockers() : askToStart("deploy"));
  const toggleSidebar = (): void => setSidebarOpen((open) => !open);

  const hotkeys = useHotkeys([
    { key: "k", mod: true, allowInInputs: true, run: () => setPaletteOpen((o) => !o) },
    { key: "b", mod: true, run: toggleSidebar },
    { key: "j", mod: true, run: () => setDock(dock ? null : lastDock) },
    { key: "i", mod: true, run: toggleInspector },
  ]);

  const deployTone = deployBusy ? "run" : run?.status === "failed" ? "danger" : deployedCount > 0 ? "ok" : "";
  const deployText = deployBusy
    ? `${run?.kind === "destroy" ? "Destruyendo" : "Desplegando"}…`
    : run?.status === "failed"
      ? "Última ejecución falló"
      : deployedCount > 0
        ? `Desplegado · ${deployedCount} ${deployedCount === 1 ? "recurso" : "recursos"}`
        : "Sin desplegar";
  const runningStep = deployBusy ? run?.steps.find((s) => s.status === "running" || s.status === "waiting") : undefined;

  const activity: ActivityItem[] = [
    { id: "blocks", label: "Bloques", icon: <Blocks size={18} />, active: sidebarOpen, shortcut: `${MOD_KEY}B`, testId: "blocks-toggle", onClick: toggleSidebar },
    {
      id: "terraform",
      label: "Terraform",
      icon: <FileCode size={18} />,
      active: dock === "terraform",
      disabled: !ready,
      badge: warnings > 0 ? <span className="activity-badge warn">{warnings}</span> : undefined,
      testId: "terraform-toggle",
      onClick: () => toggleDock("terraform"),
    },
    {
      id: "deploy",
      label: "Ejecuciones",
      icon: <ScrollText size={18} />,
      active: dock === "deploy",
      disabled: !ready,
      badge: deployBusy || deployedCount > 0 ? <span className={`activity-badge dot-badge ${deployBusy ? "run" : "ok"}`} aria-hidden="true" /> : undefined,
      testId: "deploy-toggle",
      onClick: () => toggleDock("deploy"),
    },
    ...(repo ? [{
      id: "github",
      label: "GitHub",
      icon: <GitHubMark size={17} />,
      active: dock === "github",
      disabled: !ready,
      badge: repo ? <span className={`activity-badge dot-badge ${githubPending ? "warn" : "ok"}`} aria-hidden="true" /> : undefined,
      testId: "github-toggle",
      onClick: () => toggleDock("github"),
    } satisfies ActivityItem] : []),
  ];

  const commands: PaletteCommand[] = [
    { id: "deploy", group: "Acciones", label: "Desplegar", icon: <Rocket size={15} />, disabled: !ready || !deployStatus, run: startDeploy },
    { id: "destroy", group: "Acciones", label: "Destruir la infraestructura…", icon: <Bomb size={15} />, disabled: !ready || deployBusy || deployedCount === 0, run: () => askToStart("destroy") },
    { id: "handoff", group: "Acciones", label: "Descargar entrega .zip", icon: <FileArchive size={15} />, run: () => downloadHandoff(project.id) },
    { id: "clear", group: "Acciones", label: "Limpiar el diagrama", icon: <Eraser size={15} />, disabled: !ready, run: clear },
    { id: "mcp", group: "Acciones", label: "Conectar Claude", keywords: ["mcp", "claude", "ia", "agente"], icon: <Plug size={15} />, run: openAgentDialog },
    { id: "theme", group: "Acciones", label: theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro", icon: <SunMoon size={15} />, run: onToggleTheme },
    { id: "view-terraform", group: "Vistas", label: "Terraform", icon: <FileCode size={15} />, disabled: !ready, run: () => setDock("terraform") },
    { id: "view-deploy", group: "Vistas", label: "Ejecuciones", icon: <ScrollText size={15} />, disabled: !ready, run: () => setDock("deploy") },
    { id: "view-github", group: "Vistas", label: "GitHub", icon: <GitHubMark size={14} />, disabled: !ready, run: () => setDock("github") },
    { id: "publish", group: "Acciones", label: "Publicar en GitHub", icon: <GitHubMark size={14} />, disabled: !ready || Boolean(repo), run: startPublish },
    { id: "view-inspector", group: "Vistas", label: "Propiedades del bloque", icon: <SlidersHorizontal size={15} />, shortcut: `${MOD_KEY}I`, disabled: !canInspect, run: toggleInspector },
    { id: "view-blocks", group: "Vistas", label: sidebarOpen ? "Ocultar bloques" : "Mostrar bloques", icon: <PanelLeft size={15} />, shortcut: `${MOD_KEY}B`, run: toggleSidebar },
    { id: "home", group: "Vistas", label: "Ir a proyectos", icon: <LayoutGrid size={15} />, run: () => navigate(homePath) },
    ...BLOCK_KINDS.map(
      (kind): PaletteCommand => ({
        id: `add-${kind}`,
        group: "Agregar bloque",
        label: `${BLOCKS[kind].label}`,
        icon: <BlockIcon kind={kind} size={16} />,
        keywords: [kind, BLOCKS[kind].tech, "agregar"],
        disabled: !ready,
        run: () => addAtCenter(kind),
      }),
    ),
    { id: "add-zone", group: "Agregar bloque", label: "Zona", icon: <Layers size={15} />, disabled: !ready, run: () => addAtCenter("zone") },
  ];

  return (
    <div className="app project" ref={hotkeys}>
      <TopBar
        onOpenPalette={() => setPaletteOpen(true)}
        crumbs={
          <>
            <Crumb href={homePath}>Proyectos</Crumb>
            <Crumb current>
              <EditableText value={project.name} className="project-title" onCommit={rename} />
            </Crumb>
            {renameError && (
              <span className="crumb-error" role="alert">
                {renameError}
              </span>
            )}
          </>
        }
        actions={
          <>
            {!repo && (
              <button className="btn ghost" onClick={startPublish} disabled={!ready || !github.state.status || github.state.action !== null} data-testid="github-publish">
                <GitHubMark size={14} />
                Publicar
              </button>
            )}
            <button
              className={`btn accent deploy-start${deployBusy ? " busy" : ""}${deployBlocked && !deployBusy ? " blocked" : ""}`}
              onClick={startDeploy}
              disabled={!ready || !deployStatus}
              aria-disabled={deployBlocked && !deployBusy ? true : undefined}
              title={blockedReason ?? undefined}
              data-testid="deploy-start"
            >
              {deployBusy ? <span className="spinner" aria-hidden="true" /> : deployBlocked ? <TriangleExclamationPoint size={14} /> : <Rocket size={14} />}
              {deployBusy ? "Desplegando…" : "Desplegar"}
            </button>
          </>
        }
      />
      <div className="workspace">
        <ActivityBar top={activity} />
        {sidebarOpen && (
          <aside className="sidebar" aria-label="Bloques">
            <Palette onDrop={dropAt} />
          </aside>
        )}
        <section className="canvas">
          {load.state === "loading" && <div className="notice">Cargando diagrama…</div>}
          {load.state === "error" && (
            <div className="notice">
              No se pudo conectar con Bifrost.
            </div>
          )}
          {ready && (
            <>
              <EdgeWarningsContext.Provider value={edgeWarnings}>
                <Canvas
                  nodes={flowNodes}
                  edges={flowEdges}
                  setNodes={setNodes}
                  setEdges={setEdges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onOpenBlock={openInspector}
                  openBlockId={inspected?.id ?? null}
                />
              </EdgeWarningsContext.Provider>
            </>
          )}
        </section>
        {inspected && diagram && (
          <BlockInspector
            key={inspected.id}
            node={inspected}
            context={blockContext(diagram, inspected.id, project.name)}
            onRename={(name) => updateInspected({ name })}
            onPropertiesChange={(properties) => updateInspected({ properties })}
            onClose={closeInspector}
            extra={<HandoffSection key={inspected.id} projectId={project.id} block={blockHandoff(handoff.state.data, inspected.id)} loading={handoff.state.loading} />}
          />
        )}
        {dock && ready && (
          <div className="dock" style={{ width: dockWidth }}>
            <div className="dock-resizer" onPointerDown={startResize} role="separator" aria-orientation="vertical" aria-label="Cambiar el ancho del panel" />
            {dock === "deploy" && (
              <DeployPanel
                store={deploy.store}
                state={deploy.state}
                labels={deployLabels(diagram)}
                onDeploy={startDeploy}
                blockedReason={blockedReason}
                onDestroy={() => askToStart("destroy")}
                onClose={() => setDock(null)}
              />
            )}
            {dock === "github" && (repo || !githubReady) && <GitHubPanel store={github.store} state={github.state} onClose={() => setDock(null)} />}
            {publishing && <PublishDialog
                store={github.store}
                state={github.state}
                onClose={() => setPublishing(false)}
                onPublished={() => {
                  setPublishing(false);
                  setDock("github");
                }}
              />}
            {dock === "terraform" && (
              <TerraformPanel state={terraform} selectedIds={selectedIds} projectSlug={slugOf(project.name)} onClose={() => setDock(null)} />
            )}
          </div>
        )}
      </div>
      <StatusBar
        left={
          <>
            <StatusItem tone={deployTone} onClick={() => setDock("deploy")} testId="status-deploy">
              {deployBusy ? <span className="spinner" aria-hidden="true" /> : <span className={`dot${deployTone ? ` ${deployTone}` : " hollow"}`} aria-hidden="true" />}
              {deployText}
              {runningStep && <span className="mono">{runningStep.id}</span>}
              {deployStatus?.simulated && <span className="badge mono warn">simulado</span>}
            </StatusItem>
            {repo && (
              <StatusItem onClick={() => setDock("github")} tone={githubPending ? "warn" : ""} testId="status-git">
                <GitBranch size={12} />
                <span className="mono">
                  {repo.owner}/{repo.name}:{repo.branch}
                </span>
                {githubSync && githubSync.behind > 0 && (
                  <span className="mono">
                    <ArrowDown size={10} />
                    {githubSync.behind}
                  </span>
                )}
                {githubSync && (githubSync.ahead > 0 || githubSync.bifrostChanges.length > 0) && (
                  <span className="mono">
                    <ArrowUp size={10} />
                    {githubSync.bifrostChanges.length || githubSync.ahead}
                  </span>
                )}
              </StatusItem>
            )}
          </>
        }
        right={
          status === "error" ? (
            <StatusItem tone="danger" testId="save-status">
              No se pudo guardar
            </StatusItem>
          ) : null
        }
      />
      {paletteOpen && <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />}
      {starting && deployStatus && (
        <StartRunDialog
          kind={starting}
          store={deploy.store}
          state={deploy.state}
          status={deployStatus}
          saving={status === "saving"}
          onStarted={() => {
            setStarting(null);
            setDock("deploy");
          }}
          onClose={() => setStarting(null)}
        />
      )}
    </div>
  );
}
