export type FocusTarget = HTMLElement | SVGElement;

export interface DialogEntry {
  readonly panel: HTMLElement;
  isBusy(): boolean;
  close(): void;
  onKeyDown(e: KeyboardEvent): void;
}

const CONTROLS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]';
const FIRST_CONTROLS = 'input:not([type="hidden"]), button';

const openDialogs = new Set<DialogEntry>();
let keyAimedAtTop: KeyboardEvent | null = null;
let pressedControl: HTMLElement | null = null;

const follows = (node: Node, other: Node): boolean => (other.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

function topDialog(): DialogEntry | null {
  let top: DialogEntry | null = null;
  for (const entry of openDialogs) if (!top || follows(entry.panel, top.panel)) top = entry;
  return top;
}

export const topPanel = (): HTMLElement | null => topDialog()?.panel ?? null;

const isGroupedRadio = (el: HTMLElement): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === "radio" && el.name !== "";

function tabStopOfGroup(radio: HTMLInputElement, controls: readonly HTMLElement[]): HTMLInputElement {
  const group = controls.filter((el): el is HTMLInputElement => isGroupedRadio(el) && el.name === radio.name && el.form === radio.form);
  return group.find((el) => el === document.activeElement) ?? group.find((el) => el.checked) ?? group[0] ?? radio;
}

export function focusableIn(panel: HTMLElement): HTMLElement[] {
  const controls = [...panel.querySelectorAll<HTMLElement>(CONTROLS)].filter(
    (el) => Number(el.getAttribute("tabindex") ?? 0) >= 0 && !el.matches(":disabled") && !el.closest("[hidden], [inert]"),
  );
  return controls.filter((el) => !isGroupedRadio(el) || tabStopOfGroup(el, controls) === el);
}

function acceptsFocus(el: HTMLElement): boolean {
  el.focus();
  return document.activeElement === el;
}

function nextIndex(controls: readonly HTMLElement[], panel: HTMLElement, back: boolean): number {
  const active = document.activeElement;
  if (!active || !panel.contains(active)) return 0;
  const index = controls.findIndex((el) => el === active);
  if (index >= 0) return index + 1;
  const nearest = controls.findIndex((el) => (back ? follows(active, el) && !el.contains(active) : follows(el, active)));
  return Math.max(nearest, 0);
}

function moveFocus(panel: HTMLElement, back: boolean): void {
  const controls = focusableIn(panel);
  if (back) controls.reverse();
  const start = nextIndex(controls, panel, back);
  const wrapped = [...controls.slice(start), ...controls.slice(0, start)];
  if (!wrapped.some(acceptsFocus)) panel.focus();
}

export function focusFirstControl(panel: HTMLElement): void {
  const first = [...panel.querySelectorAll<HTMLElement>(FIRST_CONTROLS)].find((el) => !el.matches(":disabled"));
  (first ?? panel).focus();
}

function handleKey(e: KeyboardEvent, top: DialogEntry): void {
  if (e.defaultPrevented || e.isComposing) return;
  if (e.key === "Tab") {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    moveFocus(top.panel, e.shiftKey);
  } else if (e.key === "Escape") {
    e.preventDefault();
    if (!e.repeat && !top.isBusy()) top.close();
  } else {
    top.onKeyDown(e);
  }
}

function takeKeysOutsideTop(e: KeyboardEvent): void {
  const top = topDialog();
  if (!top) return;
  if (e.target instanceof Node && top.panel.contains(e.target)) {
    keyAimedAtTop = e;
    return;
  }
  e.stopPropagation();
  handleKey(e, top);
}

function keepKeysFromApp(e: KeyboardEvent): void {
  if (e !== keyAimedAtTop) return;
  keyAimedAtTop = null;
  e.stopPropagation();
  const top = topDialog();
  if (top) handleKey(e, top);
}

export function registerDialog(entry: DialogEntry): () => void {
  if (openDialogs.size === 0) {
    window.addEventListener("keydown", takeKeysOutsideTop, true);
    document.body.addEventListener("keydown", keepKeysFromApp);
  }
  openDialogs.add(entry);
  return () => {
    if (!openDialogs.delete(entry) || openDialogs.size > 0) return;
    window.removeEventListener("keydown", takeKeysOutsideTop, true);
    document.body.removeEventListener("keydown", keepKeysFromApp);
    keyAimedAtTop = null;
  };
}

export function trackPressedControl(): () => void {
  const remember = (e: MouseEvent): void => {
    const target = e.target instanceof Element ? e.target : null;
    if (target && [...openDialogs].some(({ panel }) => panel.contains(target))) return;
    pressedControl = target?.closest<HTMLElement>("button, a[href]") ?? null;
  };
  const forget = (e: KeyboardEvent): void => {
    if (openDialogs.size === 0 && e.key !== "Enter" && e.key !== " ") pressedControl = null;
  };
  window.addEventListener("click", remember, true);
  window.addEventListener("keydown", forget, true);
  return () => {
    window.removeEventListener("click", remember, true);
    window.removeEventListener("keydown", forget, true);
    pressedControl = null;
  };
}

export function openerOfDialog(): FocusTarget | null {
  const active = document.activeElement;
  const pressed = pressedControl?.isConnected ? pressedControl : null;
  const clickLeftControlUnfocused = !active || active === document.body || (pressed !== null && active.contains(pressed));
  if (clickLeftControlUnfocused) return pressed;
  return active instanceof HTMLElement || active instanceof SVGElement ? active : null;
}
