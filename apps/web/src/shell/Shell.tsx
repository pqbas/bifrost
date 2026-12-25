import type { ReactElement, ReactNode } from "react";
import { Moon, Search, Sun } from "lucide-react";
import { McpButton } from "../agent/McpButton";
import { LogoMark } from "../design/brand";
import { followLink, homePath } from "../router";
import type { Theme } from "../theme";
import { MOD_KEY } from "./layout";
import "./shell.css";

export function TopBar({ crumbs, actions, onOpenPalette }: { crumbs?: ReactNode; actions?: ReactNode; onOpenPalette?: () => void }): ReactElement {
  return (
    <header className="topbar">
      <nav className="topbar-crumbs" aria-label="Ubicación">
        <a className="topbar-brand" href={homePath} onClick={followLink(homePath)} data-testid="back-home" aria-label="Bifrost, ir a proyectos">
          <LogoMark />
          <span>Bifrost</span>
        </a>
        {crumbs}
      </nav>
      <div className="topbar-actions">
        {onOpenPalette && (
          <button type="button" className="palette-trigger" onClick={onOpenPalette} data-testid="command-palette-open" title="Buscar y ejecutar comandos">
            <Search size={13} />
            <span>Buscar o ejecutar…</span>
            <kbd>{MOD_KEY}K</kbd>
          </button>
        )}
        <McpButton />
        {actions}
      </div>
    </header>
  );
}

export function Crumb({ children, href, current = false }: { children: ReactNode; href?: string; current?: boolean }): ReactElement {
  return (
    <>
      <span className="crumb-sep" aria-hidden="true">
        /
      </span>
      {href ? (
        <a className="crumb" href={href} onClick={followLink(href)}>
          {children}
        </a>
      ) : (
        <span className={`crumb${current ? " current" : ""}`} aria-current={current ? "page" : undefined}>
          {children}
        </span>
      )}
    </>
  );
}

export function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }): ReactElement {
  const toDark = theme === "light";
  const label = toDark ? "Cambiar a modo oscuro" : "Cambiar a modo claro";
  return (
    <button type="button" className="btn ghost icon theme-toggle" onClick={onToggle} aria-label={label} title={label} data-testid="theme-toggle">
      {toDark ? <Moon size={15} /> : <Sun size={15} />}
    </button>
  );
}

export interface ActivityItem {
  id: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  disabled?: boolean;
  badge?: ReactNode;
  shortcut?: string;
  testId?: string;
  onClick: () => void;
}

export function ActivityBar({ top, bottom }: { top: ActivityItem[]; bottom?: ActivityItem[] }): ReactElement {
  const render = (item: ActivityItem): ReactElement => (
    <button
      key={item.id}
      type="button"
      className={`activity-item${item.active ? " active" : ""}`}
      onClick={item.onClick}
      disabled={item.disabled}
      aria-pressed={item.active}
      aria-label={item.label}
      data-tip={item.shortcut ? `${item.label}  ${item.shortcut}` : item.label}
      data-testid={item.testId}
    >
      {item.icon}
      {item.badge && <span className="activity-badge">{item.badge}</span>}
    </button>
  );
  return (
    <nav className="activity-bar" aria-label="Vistas">
      <div className="activity-group">{top.map(render)}</div>
      {bottom && <div className="activity-group">{bottom.map(render)}</div>}
    </nav>
  );
}

export function StatusBar({ left, right }: { left: ReactNode; right: ReactNode }): ReactElement {
  return (
    <footer className="statusbar" data-testid="status-bar">
      <div className="statusbar-side">{left}</div>
      <div className="statusbar-side">{right}</div>
    </footer>
  );
}

export function StatusItem({ children, onClick, title, tone, testId }: { children: ReactNode; onClick?: () => void; title?: string; tone?: string; testId?: string }): ReactElement {
  const className = `status-item${tone ? ` ${tone}` : ""}`;
  return onClick ? (
    <button type="button" className={className} onClick={onClick} title={title} data-testid={testId}>
      {children}
    </button>
  ) : (
    <span className={className} title={title} data-testid={testId}>
      {children}
    </span>
  );
}

export function PanelHeader({ title, meta, actions, onClose, closeLabel }: { title: ReactNode; meta?: ReactNode; actions?: ReactNode; onClose?: () => void; closeLabel?: string }): ReactElement {
  return (
    <div className="panel-head">
      <div className="panel-head-title">
        <span className="panel-title">{title}</span>
        {meta && <span className="panel-meta">{meta}</span>}
      </div>
      <div className="panel-head-actions">
        {actions}
        {onClose && (
          <button type="button" className="icon-btn" onClick={onClose} aria-label={closeLabel ?? "Cerrar panel"} title={closeLabel ?? "Cerrar panel"}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
