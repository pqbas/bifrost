import type { ReactElement, ReactNode } from "react";
import { ListChecks, Search } from "lucide-react";
import { McpButton } from "../agent/McpButton";
import { LogoMark } from "../design/brand";
import { followLink, homePath } from "../router";
import { openSetupGuide, setupGuideButton } from "../setup/store";
import { MOD_KEY } from "./layout";
import "./shell.css";

export function TopBar({ crumbs, actions, onOpenPalette }: { crumbs?: ReactNode; actions?: ReactNode; onOpenPalette?: () => void }): ReactElement {
  return (
    <header className="topbar">
      <nav className="topbar-crumbs" aria-label="Location">
        <a className="topbar-brand" href={homePath} onClick={followLink(homePath)} data-testid="back-home" aria-label="Bifrost, go to projects">
          <LogoMark />
          <span>Bifrost</span>
        </a>
        {crumbs}
      </nav>
      <div className="topbar-actions">
        {onOpenPalette && (
          <button type="button" className="btn ghost icon" onClick={onOpenPalette} data-testid="command-palette-open" aria-label="Search" title={`Search  ${MOD_KEY}K`}>
            <Search size={15} />
          </button>
        )}
        <button type="button" className="btn ghost" onClick={openSetupGuide} ref={setupGuideButton} data-testid="setup-guide-open">
          <ListChecks size={14} />
          Setup guide
        </button>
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

export interface ActivityItem {
  id: string;
  label: string;
  icon: ReactNode;
  active: boolean;
  disabled?: boolean;
  badge?: ReactNode;
  shortcut?: string;
  testId?: string;
  tone?: string;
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
      data-tone={item.tone}
    >
      {item.icon}
      {item.badge}
    </button>
  );
  return (
    <nav className="activity-bar" aria-label="Views">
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

interface StatusItemProps {
  children: ReactNode;
  onClick?: () => void;
  title?: string;
  tone?: string;
  testId?: string;
  "data-tone"?: string;
  "data-stack-state"?: string;
}

export function StatusItem({ children, onClick, title, tone, testId, ...data }: StatusItemProps): ReactElement {
  const className = `status-item${tone ? ` ${tone}` : ""}`;
  return onClick ? (
    <button type="button" className={className} onClick={onClick} title={title} data-testid={testId} {...data}>
      {children}
    </button>
  ) : (
    <span className={className} title={title} data-testid={testId} {...data}>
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
          <button type="button" className="icon-btn" onClick={onClose} aria-label={closeLabel ?? "Close panel"} title={closeLabel ?? "Close panel"}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
