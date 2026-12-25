import { useCallback, useEffect, useState, type ReactElement } from "react";
import type { ProjectListResponse, TemplateResponse } from "@bifrost/shared";
import { FolderGit2, LayoutGrid, Plug, Plus, Rocket, Search, SunMoon } from "lucide-react";
import { openAgentDialog } from "../agent/store";
import { navigate, projectPath } from "../router";
import { Crumb, ThemeToggle, TopBar } from "../shell/Shell";
import { CommandPalette, type PaletteCommand } from "../shell/CommandPalette";
import { useHotkeys } from "../shell/layout";
import type { Theme } from "../theme";
import { listProjects, listTemplates } from "./api";
import { DeleteProjectDialog } from "./DeleteProjectDialog";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectRow, stackState } from "./ProjectRow";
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
      Nuevo proyecto
    </button>
  );
}

export function Home({ theme, onToggleTheme }: Props): ReactElement {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [creating, setCreating] = useState<Promise<TemplateResponse[]> | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    listProjects().then(
      (list) => setLoad({ state: "ready", list }),
      () => setLoad({ state: "error" }),
    );
  }, []);

  useEffect(refresh, [refresh]);

  const list = load.state === "ready" ? load.list : null;
  const deleting = list?.projects.find((p) => p.id === deletingId) ?? null;
  const count = list?.projects.length ?? 0;
  const openNew = (): void => setCreating(listTemplates());

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const hotkeys = useHotkeys([{ key: "k", mod: true, allowInInputs: true, run: () => setPaletteOpen((o) => !o) }]);
  const projects = list?.projects ?? [];
  const q = filter.trim().toLowerCase();
  const shown = q ? projects.filter((p) => [p.name, p.folder, p.cloud.region ?? "", p.repo ? `${p.repo.owner}/${p.repo.name}` : ""].some((t) => t.toLowerCase().includes(q))) : projects;
  const deployed = projects.filter((p) => p.cloud.resources > 0).length;
  const resources = projects.reduce((sum, p) => sum + p.cloud.resources, 0);
  const running = projects.filter((p) => p.cloud.busy).length;
  const repos = projects.filter((p) => p.repo).length;
  const regions = [...new Set(projects.map((p) => p.cloud.region).filter((r): r is string => Boolean(r)))];
  const commands: PaletteCommand[] = [
    { id: "new", group: "Acciones", label: "Nuevo proyecto", icon: <Plus size={15} />, disabled: !list, run: openNew },
    { id: "mcp", group: "Acciones", label: "Conectar una IA por MCP", hint: "Claude Code, Claude Desktop", keywords: ["mcp", "claude", "ia", "agente"], icon: <Plug size={15} />, run: openAgentDialog },
    { id: "theme", group: "Acciones", label: theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro", icon: <SunMoon size={15} />, run: onToggleTheme },
    ...projects.map(
      (p): PaletteCommand => ({
        id: `open-${p.id}`,
        group: "Abrir proyecto",
        label: p.name,
        hint: stackState(p).text.toLowerCase(),
        icon: <LayoutGrid size={15} />,
        run: () => navigate(projectPath(p.id)),
      }),
    ),
  ];

  return (
    <div className="app home" ref={hotkeys}>
      <TopBar
        onOpenPalette={() => setPaletteOpen(true)}
        crumbs={<Crumb current>Proyectos</Crumb>}
        actions={<ThemeToggle theme={theme} onToggle={onToggleTheme} />}
      />
      <main className="home-body">
        <div className="home-inner">
          <header className="page-head">
            <div className="page-head-text">
              <h1>Proyectos</h1>
              <p className="page-sub">
                {list ? (
                  <>
                    {count} {count === 1 ? "stack de arquitectura" : "stacks de arquitectura"} en <code>{list.root}</code>
                  </>
                ) : (
                  "Tus stacks de arquitectura"
                )}
              </p>
            </div>
            {count > 0 && (
              <div className="page-actions">
                <label className="search-field">
                  <Search size={13} />
                  <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar por nombre, región o repo" aria-label="Filtrar proyectos" spellCheck={false} />
                </label>
                <NewButton onClick={openNew} />
              </div>
            )}
          </header>
          {load.state === "loading" && <p className="home-note">Cargando proyectos…</p>}
          {load.state === "error" && (
            <p className="home-note">
              No se pudo conectar con el servidor local. Ejecuta <code>bun run dev</code> en la raíz y recarga.
            </p>
          )}
          {list && count === 0 && (
            <div className="home-empty" data-testid="home-empty">
              <span className="home-empty-icon">
                <LayoutGrid size={20} />
              </span>
              <h2>Aún no hay proyectos</h2>
              <p>Empieza desde un lienzo vacío o desde una arquitectura de ejemplo, y despliégala en AWS en un clic.</p>
              <NewButton onClick={openNew} />
            </div>
          )}
          {list && count > 0 && (
            <>
              <section className="stats" aria-label="Resumen">
                <div className="stat">
                  <span className="caps">Proyectos</span>
                  <strong>{count}</strong>
                  <small>{projects.reduce((n, p) => n + p.blocks, 0)} bloques en total</small>
                </div>
                <div className="stat">
                  <span className="caps">Desplegados</span>
                  <strong>
                    {deployed}
                    <span className="stat-of">/{count}</span>
                  </strong>
                  <small>{running ? `${running} en curso` : regions.length ? regions.join(", ") : "ninguno en la nube"}</small>
                </div>
                <div className="stat">
                  <span className="caps">Recursos en AWS</span>
                  <strong>{resources}</strong>
                  <small>
                    <Rocket size={11} /> según el estado de Terraform
                  </small>
                </div>
                <div className="stat">
                  <span className="caps">Con repositorio</span>
                  <strong>
                    {repos}
                    <span className="stat-of">/{count}</span>
                  </strong>
                  <small>
                    <FolderGit2 size={11} /> publicados en GitHub
                  </small>
                </div>
              </section>
              <section className="stack-table" aria-label="Proyectos">
                <div className="stack-row stack-head" aria-hidden="true">
                  <span>Proyecto</span>
                  <span>Estado</span>
                  <span className="num">Recursos</span>
                  <span>Región</span>
                  <span>Última ejecución</span>
                  <span>Repositorio</span>
                  <span>Diagrama</span>
                  <span>Editado</span>
                  <span />
                </div>
                <ul className="stack-list" data-testid="project-grid">
                  {shown.map((p) => (
                    <ProjectRow key={p.id} project={p} root={list.root} onRenamed={refresh} onDelete={(p) => setDeletingId(p.id)} />
                  ))}
                </ul>
                {shown.length === 0 && <p className="stack-empty">Ningún proyecto coincide con «{filter}».</p>}
              </section>
            </>
          )}
        </div>
      </main>
      {paletteOpen && <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />}
      {creating && list && (
        <NewProjectDialog root={list.root} templates={creating} onClose={() => setCreating(null)} onCreated={(p) => navigate(projectPath(p.id))} />
      )}
      {deleting && list && (
        <DeleteProjectDialog
          project={deleting}
          root={list.root}
          onClose={() => setDeletingId(null)}
          onRefused={refresh}
          onDeleted={() => {
            setDeletingId(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
