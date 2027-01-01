# Stale project screen after leaving a project

## What failed

After opening a project, going back to the projects list (the **Projects** breadcrumb or the Bifrost logo) changed the URL to `/`, but the project screen stayed on top. Every click then landed on that dead screen, whose React handlers were gone, so the app looked frozen. It happened in the desktop app and in the browser. Two side effects made it look like other bugs:

- **Deploy did nothing:** the button that got the click belonged to the dead copy of the project.
- **Squeezed canvas:** `#root` held two `.app` screens, so the live one only got part of the window.

The native shell, WebKit and the server were idle the whole time, because nothing was waiting. The page was simply covered.

## Mechanism

`App` rendered the page and the tools check as two siblings of one fragment, and both used the project id as their `key`:

```tsx
<>
  <ProjectPage key={route.id} ... />                       // key = project id
  <ToolsCheck key={openProject ?? "home"} ... />           // key = the same project id
</>
```

React reconciles fragment children by key. With two siblings under the same key, its map of old children holds only one of them, so when the route changed from the project to `/` the old `ProjectPage` fiber was dropped from the tree without its DOM being removed. React only warns about duplicate keys in development builds ("Encountered two children with the same key"), and the production build stays silent: no error, no rejection, no `removeChild` call.

The key was added to `ToolsCheck` in #33 so that closing the tools check in one project doesn't hide it in another. The collision with the `key` of `ProjectPage` went unnoticed because nothing rendered `App` in a test and the warning only shows in a development console.

## How it was found

1. A WKWebView harness and a debug build of the Tauri shell evaluated scripts in the page and showed that JS, timers, `MessageChannel` and `requestAnimationFrame` all kept running.
2. `#root` had two children, `div.app.project` and `div.app.home`, while the route state in the React fiber tree was already `home`. The project DOM had a fiber whose parents no longer led to the current root.
3. A `MutationObserver` on `#root` saw `div.app.home` added and nothing removed, so React never tried to delete the old screen.
4. The development build printed the duplicate key warning with the project id, which pointed at the two siblings in `App`.

## Fix (#38)

`ToolsCheck` gets its own key space, `toolsCheckKey(projectId)` in `apps/web/src/system/tools-key.ts`, which returns `tools:<id>` (or `tools:home`), so it can never match the id `ProjectPage` uses.

## Test

`apps/web/tests/app-navigation.test.tsx` mounts `App` on `/projects/<id>` in happy-dom, navigates home and checks that only `div.app.home` is left in the container. With the old key it fails with two `.app` screens.

## Pattern to look for

Two or more siblings in the same parent (a fragment, an array or a component's children) whose `key` can take the same value, usually because both are keyed by the same id (project, node, run) with different meanings. A `key` built from an id should carry a prefix for what it identifies when it can share a parent with another element keyed by that id.
