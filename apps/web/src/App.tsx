import { useEffect, useLayoutEffect, useState, type ReactElement, type ReactNode } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import type { ProjectResponse } from "@bifrost/shared";
import { ProjectView } from "./ProjectView";
import { ErrorBoundary } from "./shell/ErrorBoundary";
import { ErrorScreen } from "./shell/ErrorScreen";
import { Crumb, TopBar } from "./shell/Shell";
import { ApiError, getProject } from "./projects/api";
import { trackPressedControl } from "./projects/dialog-stack";
import { Home } from "./projects/Home";
import { Toaster } from "./notices/Notices";
import { homePath, routeKey, useRoute } from "./router";
import { useTheme, type Theme } from "./theme";
import { SetupGuide } from "./setup/SetupGuide";
import { useSetupGuide } from "./setup/store";
import { ToolsCheck, forgetToolsCheck } from "./system/ToolsCheck";
import { toolsCheckKey } from "./system/tools-key";

type ProjectLoad =
  | { state: "loading" }
  | { state: "ready"; project: ProjectResponse }
  | { state: "missing" }
  | { state: "error"; message: string };

function Frame({ projectId = null, children }: { projectId?: string | null; children: ReactNode }): ReactElement {
  return (
    <div className="app">
      <TopBar crumbs={<Crumb href={homePath}>Projects</Crumb>} />
      <main className="workspace">
        {children}
        <Toaster projectId={projectId} />
      </main>
    </div>
  );
}

function Message({ text, projectId = null }: { text: string; projectId?: string | null }): ReactElement {
  return (
    <Frame projectId={projectId}>
      <div className="notice" data-testid="project-message">
        {text}
      </div>
    </Frame>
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

  if (load.state === "loading") return <Message projectId={id} text="Loading project…" />;
  if (load.state === "missing") return <Message projectId={id} text="This project doesn't exist or was deleted." />;
  if (load.state === "error") return <Message projectId={id} text="Couldn't connect to Bifrost." />;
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
  const guide = useSetupGuide();
  const onHome = route.page === "home";
  const guideVisible = guide === "by-hand" || (guide === "launch" && onHome);
  const toolsDialogAllowed = onHome ? guide === "unopened" : !guideVisible;

  useEffect(trackPressedControl, []);

  const place = routeKey(route);
  useLayoutEffect(() => forgetToolsCheck, [place]);

  useEffect(() => {
    if (route.page !== "project") document.title = "Bifrost";
  }, [route.page]);

  const openProject = route.page === "project" ? route.id : null;
  const page =
    route.page === "project" ? (
      <ErrorBoundary
        fallback={({ error, reset }) => (
          <Frame projectId={route.id}>
            <ErrorScreen error={error} onReset={reset} />
          </Frame>
        )}
      >
        <ProjectPage key={route.id} id={route.id} theme={theme} onToggleTheme={toggle} />
      </ErrorBoundary>
    ) : route.page === "missing" ? (
      <Message text="This page doesn't exist." />
    ) : (
      <Home theme={theme} onToggleTheme={toggle} />
    );
  return (
    <ErrorBoundary
      key={place}
      fallback={({ error, reset }) => (
        <div className="app">
          <ErrorScreen error={error} onReset={reset} />
        </div>
      )}
    >
      {page}
      {toolsDialogAllowed && <ToolsCheck key={toolsCheckKey(openProject)} projectId={openProject} />}
      {guideVisible && <SetupGuide key={`setup-guide:${guide}`} />}
    </ErrorBoundary>
  );
}
