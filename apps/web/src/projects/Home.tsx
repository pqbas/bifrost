import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { stackStateText, type ProjectListResponse, type TemplateResponse } from "@bifrost/shared";
import { LayoutGrid, ListChecks, Plug, Plus, Search, SunMoon } from "lucide-react";
import { openAgentDialog } from "../agent/store";
import { navigate, projectPath } from "../router";
import { Toaster } from "../notices/Notices";
import { Crumb, TopBar } from "../shell/Shell";
import { openSetupGuide } from "../setup/store";
import { CommandPalette, type PaletteCommand } from "../shell/CommandPalette";
import { useHotkeys } from "../shell/layout";
import type { Theme } from "../theme";
import { listProjects, listTemplates } from "./api";
import { DeleteProjectDialog } from "./DeleteProjectDialog";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectRow } from "./ProjectRow";
import "./projects.css";

type Load = { state: "loading" } | { state: "ready"; list: ProjectListResponse } | { state: "error" };

interface Props {
  theme: Theme;
  onToggleTheme: () => void;
}

function NewButton({ onClick }: { onClick: () => void }): ReactElement {
  return (
    <button type="button" className="btn accent" onClick={onClick} data-testid="new-project">
      <Plus size={14} />
      New project
    </button>
  );
}

export function Home({ theme, onToggleTheme }: Props): ReactElement {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [creating, setCreating] = useState<TemplateResponse[] | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const latestRequest = useRef(0);
  const refresh = useCallback(() => {
    const request = ++latestRequest.current;
    const show = (next: Load): void => {
      if (request === latestRequest.current) setLoad(next);
    };
    listProjects().then(
      (list) => show({ state: "ready", list }),
      () => show({ state: "error" }),
    );
  }, []);

  useEffect(refresh, [refresh]);

  const list = load.state === "ready" ? load.list : null;
  const deleting = list?.projects.find((p) => p.id === deletingId) ?? null;
  const count = list?.projects.length ?? 0;
  const openNew = (): void => {
    listTemplates().then(setCreating, () => setCreating([]));
  };

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const hotkeys = useHotkeys([{ key: "k", mod: true, allowInInputs: true, run: () => setPaletteOpen((o) => !o) }]);
  const projects = list?.projects ?? [];
  const q = filter.trim().toLowerCase();
  const shown = q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : projects;
  const commands: PaletteCommand[] = [
    { id: "new", group: "Actions", label: "New project", icon: <Plus size={15} />, disabled: !list, run: openNew },
    { id: "mcp", group: "Actions", label: "Connect Claude", keywords: ["mcp", "claude", "ai", "agent"], icon: <Plug size={15} />, run: openAgentDialog },
    { id: "setup-guide", group: "Actions", label: "Setup guide", icon: <ListChecks size={15} />, run: openSetupGuide },
    { id: "theme", group: "Actions", label: theme === "dark" ? "Switch to light mode" : "Switch to dark mode", icon: <SunMoon size={15} />, run: onToggleTheme },
    ...projects.map(
      (p): PaletteCommand => ({
        id: `open-${p.id}`,
        group: "Open project",
        label: p.name,
        hint: stackStateText(p.stack).toLowerCase(),
        icon: <LayoutGrid size={15} />,
        run: () => navigate(projectPath(p.id)),
      }),
    ),
  ];

  return (
    <div className="app home" ref={hotkeys}>
      <TopBar
        onOpenPalette={() => setPaletteOpen(true)}
        crumbs={<Crumb current>Projects</Crumb>}
      />
      <main className="home-body">
        <div className="home-inner">
          <header className="page-head">
            <h1>Projects</h1>
            {count > 0 && (
              <div className="page-actions">
                {count > 5 && (
                  <label className="search-field">
                    <Search size={13} />
                    <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter projects" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
                  </label>
                )}
                <NewButton onClick={openNew} />
              </div>
            )}
          </header>
          {load.state === "loading" && <p className="home-note">Loading projects…</p>}
          {load.state === "error" && <p className="home-note">Couldn't connect to Bifrost.</p>}
          {list && count === 0 && (
            <div className="home-empty" data-testid="home-empty">
              <span className="home-empty-icon">
                <LayoutGrid size={20} />
              </span>
              <h2>No projects yet</h2>
              <NewButton onClick={openNew} />
            </div>
          )}
          {list && count > 0 && (
            <>
              <section className="stack-table" aria-label="Projects">
                <div className="stack-row stack-head" aria-hidden="true">
                  <span>Project</span>
                  <span>Status</span>
                  <span>Cloud state</span>
                  <span>Edited</span>
                  <span />
                </div>
                <ul className="stack-list" data-testid="project-grid">
                  {shown.map((p) => (
                    <ProjectRow key={p.id} project={p} onRenamed={refresh} onDelete={(p) => setDeletingId(p.id)} />
                  ))}
                </ul>
                {shown.length === 0 && <p className="stack-empty">No projects match “{filter}”.</p>}
              </section>
            </>
          )}
        </div>
      </main>
      {paletteOpen && <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />}
      {creating && list && (
        <NewProjectDialog templates={creating} onClose={() => setCreating(null)} onCreated={(p) => navigate(projectPath(p.id))} />
      )}
      {deleting && list && (
        <DeleteProjectDialog
          project={deleting}
          onClose={() => setDeletingId(null)}
          onRefused={refresh}
          onDeleted={() => {
            setDeletingId(null);
            refresh();
          }}
        />
      )}
      <Toaster projectId={null} />
    </div>
  );
}
