import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { CloudProvider, DeployKind, ProjectResponse } from "@bifrost/shared";
import { useEdgesState, useNodesState, useReactFlow } from "@xyflow/react";
import { BLOCKS, BLOCK_KINDS, deployBlockers, lambdaSettings, lastRunNote, projectSlug, STACK_TONE, uniqueBlockIdentifiers, type BlockProperties, type Diagram } from "@bifrost/shared";
import { DiagramHistory } from "./diagram/history";
import { fromFlow, toFlow } from "./diagram/mapping";
import { useDiagramSync } from "./diagram/useDiagramSync";
import type { BlockFlowNode, FlowEdge, FlowNode, PaletteItem } from "./diagram/flow-types";
import { BlockInspector } from "./inspector/BlockInspector";
import type { BlockContext } from "./inspector/kinds";
import { Canvas, makeNode } from "./canvas/Canvas";
import { Palette } from "./canvas/Palette";
import { EditableText } from "./canvas/EditableText";
import { nameErrorText, renameProject } from "./projects/api";
import { ConfirmDialog } from "./projects/ConfirmDialog";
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
  ListChecks,
} from "lucide-react";
import { openAgentDialog } from "./agent/store";
import { GitHubMark } from "./design/brand";
import { ActivityBar, Crumb, StatusBar, StatusItem, TopBar, type ActivityItem } from "./shell/Shell";
import { openSetupGuide } from "./setup/store";
import { CommandPalette, type PaletteCommand } from "./shell/CommandPalette";
import { MOD_KEY, useHotkeys, usePersisted, useResizer } from "./shell/layout";
import { BlockIcon } from "./canvas/icons";
import { blockWords, cloudName, ZONE_ITEMS, ZONES, zoneWords } from "./canvas/palette-items";
import type { Theme } from "./theme";
import { TerraformPanel } from "./terraform/TerraformPanel";
import { latestTerraform, useTerraform } from "./terraform/useTerraform";
import { EdgeWarningsContext, edgeWarningsOf } from "./canvas/edges/edge-warnings";
import { DeployPanel } from "./deploy/DeployPanel";
import { decorateEdges, decorateNodes, deployLabels, deployMarksOf } from "./deploy/marks";
import { StartRunDialog } from "./deploy/StartRunDialog";
import { LastRun, MissingWork, StackMark, stackTextWithCount } from "./deploy/ProjectState";
import { useDeploy } from "./deploy/useDeploy";
import { BlockSyncContext, blockSyncMarks } from "./deploy/block-sync";
import { SyncStatus } from "./deploy/SyncStatus";
import { Toaster } from "./notices/Notices";
import { clearNotice, clearProjectNotices, noticeId, showNotice } from "./notices/store";
import { downloadHandoff as downloadHandoffZip } from "./handoff/api";
import { HandoffSection } from "./handoff/HandoffSection";
import { decoratePlaceholders } from "./handoff/marks";
import { blockHandoff, placeholderIds, useHandoff } from "./handoff/store";
import { GitHubPanel } from "./github/GitHubPanel";
import { PublishDialog } from "./github/PublishDialog";
import { useGitHub } from "./github/store";
import { KeySection } from "./service-keys/KeySection";
import { useServiceKeys } from "./service-keys/store";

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
  const serviceKeys = useServiceKeys(project.id);
  const deploy = useDeploy(project.id);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const history = useRef<DiagramHistory | null>(null);
  const inGesture = nodes.some((n) => n.dragging || n.resizing);
  useLayoutEffect(() => {
    if (diagram) history.current?.record(diagram, Date.now(), inGesture);
  }, [diagram, inGesture]);
  const applyRemote = useCallback(
    (d: Diagram, initial: boolean) => {
      const flow = toFlow(d);
      // As the canvas will give it back, with rounded positions, so showing it isn't a local change.
      const shown = fromFlow(d.name, flow.nodes, flow.edges, d.provider);
      if (initial) history.current = new DiagramHistory(shown);
      else history.current?.rebase(shown);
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
  const undoLast = useCallback(() => {
    const restored = history.current?.undo();
    if (!restored) return;
    const flow = toFlow(restored);
    setNodes((current) => keepViewState(current, flow.nodes));
    setEdges((current) => keepViewState(current, flow.edges));
  }, [setNodes, setEdges]);
  const { status } = useDiagramSync(project.id, diagram, {
    onRemote: (d, initial) => {
      applyRemote(d, initial);
      if (initial) return;
      serviceKeys.refresh();
      deploy.store.reload();
    },
    onLoadError: (message) => setLoad({ state: "error", message }),
    onSaved: () => {
      handoff.store.refresh();
      serviceKeys.refresh();
      deploy.store.reload();
    },
  });
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearProjectNotices(project.id);
    };
  }, [project.id]);
  const latestDownload = useRef(0);
  const downloadHandoff: () => void = useCallback(() => {
    const request = ++latestDownload.current;
    const id = noticeId("handoff", project.id);
    downloadHandoffZip(project.id).then(
      () => {
        if (request === latestDownload.current) clearNotice(id);
      },
      () => {
        if (mounted.current && request === latestDownload.current) showNotice({ id, projectId: project.id, message: "Couldn't download the handoff.", retry: downloadHandoff });
      },
    );
  }, [project.id]);
  const [dock, setDockState] = useState<DockView | null>(initialDock);
  const [lastDock, setLastDock] = useState<DockView>(() => initialDock() ?? "terraform");
  const [sidebarOpen, setSidebarOpen] = usePersisted<boolean>("bifrost-sidebar", () => true);
  const [dockWidth, setDockWidth] = usePersisted<number>("bifrost-dock-width", () => 520);
  const startResize = useResizer(dockWidth, setDockWidth, 360, 900);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const terraform = useTerraform(project.id, diagram, true, serviceKeys.revision);
  const terraformResult = latestTerraform(terraform);
  const edgeWarnings = useMemo(() => edgeWarningsOf(terraformResult), [terraformResult]);
  const selectedKey = [...nodes.filter((n) => n.selected).map((n) => n.id), ...edges.filter((e) => e.selected).map((e) => e.id)].join("|");
  const selectedIds = useMemo(() => new Set(selectedKey ? selectedKey.split("|") : []), [selectedKey]);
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
  const blockSync = useMemo(() => blockSyncMarks(deployStatus, diagram), [deployStatus, diagram]);
  const flowNodes = useMemo(() => decoratePlaceholders(decorateNodes(nodes, deployMarks), placeholders), [nodes, deployMarks, placeholders]);
  const flowEdges = useMemo(() => decorateEdges(edges, deployMarks), [edges, deployMarks]);
  const deployedCount = deployStatus?.deployment?.resources.length ?? 0;
  const deployBusy = deployStatus?.busy ?? false;
  const [starting, setStarting] = useState<DeployKind | null>(null);
  const askToStart = (kind: DeployKind): void => {
    deploy.store.clearError();
    deploy.store.openConfirmation(kind);
    setStarting(kind);
  };
  const closeStart = (): void => {
    deploy.store.closeConfirmation();
    setStarting(null);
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

  const [clearing, setClearing] = useState(false);
  const closeClear = useCallback(() => setClearing(false), []);
  const clear = useCallback(() => {
    setClearing(false);
    setNodes([]);
    setEdges([]);
  }, [setNodes, setEdges]);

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
  const wireBlockers = blockers.filter((w) => w.edgeIds.length > 0);
  const blockedReason = !deployBlocked
    ? null
    : wireBlockers.length
      ? `${wireBlockers.length === 1 ? "1 connection isn't supported" : `${wireBlockers.length} connections aren't supported`}. Fix or delete the red connections to deploy.`
      : (blockers[0]?.message ?? null);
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
    const keyBlocker = wireBlockers.length ? undefined : blockers.find((w) => w.nodeIds.length > 0)?.nodeIds[0];
    if (keyBlocker) {
      openInspector(keyBlocker);
      requestAnimationFrame(() => void fitView({ nodes: [{ id: keyBlocker }], padding: 0.6, maxZoom: 1, duration: 220 }));
      return;
    }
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
    { key: "z", mod: true, run: undoLast },
  ]);

  const stack = deployStatus?.stack;
  const stackTone = stack && STACK_TONE[stack.state];
  const runningStep = deployBusy ? run?.steps.find((s) => s.status === "running" || s.status === "waiting") : undefined;

  const activity: ActivityItem[] = [
    { id: "blocks", label: "Blocks", icon: <Blocks size={18} />, active: sidebarOpen, shortcut: `${MOD_KEY}B`, testId: "blocks-toggle", onClick: toggleSidebar },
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
      label: "Runs",
      icon: <ScrollText size={18} />,
      active: dock === "deploy",
      disabled: !ready,
      badge: stackTone && stackTone !== "idle" ? <span className={`activity-badge dot-badge ${stackTone}`} aria-hidden="true" data-testid="deploy-toggle-dot" /> : undefined,
      testId: "deploy-toggle",
      ...(stackTone ? { tone: stackTone } : {}),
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
    { id: "deploy", group: "Actions", label: "Deploy", icon: <Rocket size={15} />, disabled: !ready || !deployStatus, run: startDeploy },
    { id: "destroy", group: "Actions", label: "Destroy infrastructure…", icon: <Bomb size={15} />, disabled: !ready || deployBusy || deployedCount === 0, run: () => askToStart("destroy") },
    { id: "handoff", group: "Actions", label: "Download handoff .zip", icon: <FileArchive size={15} />, run: downloadHandoff },
    { id: "clear", group: "Actions", label: "Clear diagram", icon: <Eraser size={15} />, disabled: !ready, run: () => setClearing(true) },
    { id: "mcp", group: "Actions", label: "Connect Claude", keywords: ["mcp", "claude", "ai", "agent"], icon: <Plug size={15} />, run: openAgentDialog },
    { id: "setup-guide", group: "Actions", label: "Setup guide", icon: <ListChecks size={15} />, run: openSetupGuide },
    { id: "theme", group: "Actions", label: theme === "dark" ? "Switch to light mode" : "Switch to dark mode", icon: <SunMoon size={15} />, run: onToggleTheme },
    { id: "view-terraform", group: "Views", label: "Terraform", icon: <FileCode size={15} />, disabled: !ready, run: () => setDock("terraform") },
    { id: "view-deploy", group: "Views", label: "Runs", icon: <ScrollText size={15} />, disabled: !ready, run: () => setDock("deploy") },
    { id: "view-github", group: "Views", label: "GitHub", icon: <GitHubMark size={14} />, disabled: !ready, run: () => setDock("github") },
    { id: "publish", group: "Actions", label: "Publish to GitHub", icon: <GitHubMark size={14} />, disabled: !ready || Boolean(repo), run: startPublish },
    { id: "view-inspector", group: "Views", label: "Block properties", icon: <SlidersHorizontal size={15} />, shortcut: `${MOD_KEY}I`, disabled: !canInspect, run: toggleInspector },
    { id: "view-blocks", group: "Views", label: sidebarOpen ? "Hide blocks" : "Show blocks", icon: <PanelLeft size={15} />, shortcut: `${MOD_KEY}B`, run: toggleSidebar },
    { id: "home", group: "Views", label: "Go to projects", icon: <LayoutGrid size={15} />, run: () => navigate(homePath) },
    ...BLOCK_KINDS.map(
      (kind): PaletteCommand => ({
        id: `add-${kind}`,
        group: "Add block",
        label: `${BLOCKS[kind].label}`,
        icon: <BlockIcon kind={kind} size={16} />,
        hint: cloudName(kind),
        keywords: [...blockWords(kind), "add"],
        disabled: !ready,
        run: () => addAtCenter(kind),
      }),
    ),
    ...ZONE_ITEMS.map(
      (item): PaletteCommand => ({
        id: `add-${item}`,
        group: "Add block",
        label: ZONES[item].label,
        icon: <Layers size={15} />,
        keywords: zoneWords(item),
        disabled: !ready,
        run: () => addAtCenter(item),
      }),
    ),
  ];

  return (
    <div className="app project" ref={hotkeys}>
      <TopBar
        onOpenPalette={() => setPaletteOpen(true)}
        crumbs={
          <>
            <Crumb href={homePath}>Projects</Crumb>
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
                Publish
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
              {deployBusy ? "Deploying…" : "Deploy"}
            </button>
          </>
        }
      />
      <div className="workspace">
        <ActivityBar top={activity} />
        {sidebarOpen && (
          <aside className="sidebar" aria-label="Blocks">
            <Palette onDrop={dropAt} />
          </aside>
        )}
        <section className="canvas">
          {load.state === "loading" && <div className="notice">Loading diagram…</div>}
          {load.state === "error" && (
            <div className="notice">
              Couldn't connect to Bifrost.
            </div>
          )}
          {ready && (
            <>
              <BlockSyncContext.Provider value={blockSync}>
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
              </BlockSyncContext.Provider>
            </>
          )}
          <Toaster projectId={project.id} />
        </section>
        {inspected && diagram && (
          <BlockInspector
            key={inspected.id}
            node={inspected}
            context={blockContext(diagram, inspected.id, project.name)}
            onRename={(name) => updateInspected({ name })}
            onPropertiesChange={(properties) => updateInspected({ properties })}
            onClose={closeInspector}
            extra={
              <>
                {inspected.data.kind === "externalService" && (
                  <KeySection key={`key-${inspected.id}`} projectId={project.id} nodeId={inspected.id} properties={inspected.data.properties} keys={serviceKeys} />
                )}
                <HandoffSection key={inspected.id} projectId={project.id} block={blockHandoff(handoff.state.data, inspected.id)} loading={handoff.state.loading} />
              </>
            }
          />
        )}
        {dock && ready && (
          <div className="dock" style={{ width: dockWidth }}>
            <div className="dock-resizer" onPointerDown={startResize} role="separator" aria-orientation="vertical" aria-label="Resize panel" />
            {dock === "deploy" && (
              <DeployPanel
                projectId={project.id}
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
            {stack ? (
              <>
                <StatusItem onClick={() => setDock("deploy")} testId="status-deploy" data-tone={STACK_TONE[stack.state]} data-stack-state={stack.state}>
                  <StackMark stack={stack} />
                  {stackTextWithCount(stack)}
                </StatusItem>
                {runningStep ? (
                  <StatusItem>
                    <span className="mono">{runningStep.id}</span>
                  </StatusItem>
                ) : null}
                <LastRun note={lastRunNote(stack, run)} className="status-item" testId="status-last-run" />
                <MissingWork stack={stack} className="status-missing" buttonClass="status-item" testId="status-missing" />
              </>
            ) : null}
            {deployStatus?.simulated ? <span className="badge mono warn">simulated</span> : null}
            {deployStatus ? <SyncStatus status={deployStatus} marks={blockSync} onCheck={() => deploy.store.check()} /> : null}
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
              Couldn't save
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
            closeStart();
            setDock("deploy");
          }}
          onClose={closeStart}
        />
      )}
      {clearing && <ConfirmDialog title="Clear the whole diagram?" confirmLabel="Clear diagram" onConfirm={clear} onClose={closeClear} />}
    </div>
  );
}
