import { useEffect, useState, type ReactElement } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import type { ProjectResponse } from "@bifrost/shared";
import { ProjectView } from "./ProjectView";
import { Crumb, ThemeToggle, TopBar } from "./shell/Shell";
import { ApiError, getProject } from "./projects/api";
import { Home } from "./projects/Home";
import { homePath, useRoute } from "./router";
import { useTheme, type Theme } from "./theme";
import { ToolsCheck } from "./system/ToolsCheck";

type ProjectLoad =
  | { state: "loading" }
  | { state: "ready"; project: ProjectResponse }
  | { state: "missing" }
  | { state: "error"; message: string };

function Message({ text, theme, onToggleTheme }: { text: string; theme: Theme; onToggleTheme: () => void }): ReactElement {
  return (
    <div className="app">
      <TopBar crumbs={<Crumb href={homePath}>Proyectos</Crumb>} actions={<ThemeToggle theme={theme} onToggle={onToggleTheme} />} />
      <main className="workspace">
        <div className="notice" data-testid="project-message">
          {text}
        </div>
      </main>
    </div>
  );
}

function ProjectPage({ id, theme, onToggleTheme }: { id: string; theme: Theme; onToggleTheme: () => void }): ReactElement {
  const [load, setLoad] = useState<ProjectLoad>({ state: "loading" });

  useEffect(() => {
    let alive = true;
    setLoad({ state: "loading" });
    getProject(id).then(
      (project) => alive && setLoad({ state: "ready", project }),
      (err: unknown) => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 404) setLoad({ state: "missing" });
        else setLoad({ state: "error", message: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const name = load.state === "ready" ? load.project.name : null;
  useEffect(() => {
    document.title = name ? `${name} · Bifrost` : "Bifrost";
  }, [name]);

  if (load.state === "loading") return <Message text="Cargando proyecto…" theme={theme} onToggleTheme={onToggleTheme} />;
  if (load.state === "missing") return <Message text="Este proyecto no existe o fue eliminado." theme={theme} onToggleTheme={onToggleTheme} />;
  if (load.state === "error")
    return <Message text={`No se pudo conectar con el servidor local (${load.message}). Vuelve a abrir Bifrost o, desde el código, ejecuta bun run dev en la raíz.`} theme={theme} onToggleTheme={onToggleTheme} />;
  return (
    <ReactFlowProvider key={load.project.id}>
      <ProjectView
        project={load.project}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onProjectChange={(project) => setLoad({ state: "ready", project })}
      />
    </ReactFlowProvider>
  );
}

export function App(): ReactElement {
  const route = useRoute();
  const { theme, toggle } = useTheme();

  useEffect(() => {
    if (route.page !== "project") document.title = "Bifrost";
  }, [route.page]);

  const page =
    route.page === "project" ? (
      <ProjectPage key={route.id} id={route.id} theme={theme} onToggleTheme={toggle} />
    ) : route.page === "missing" ? (
      <Message text="Esta página no existe." theme={theme} onToggleTheme={toggle} />
    ) : (
      <Home theme={theme} onToggleTheme={toggle} />
    );
  return (
    <>
      {page}
      <ToolsCheck />
    </>
  );
}
