import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { registerDialog } from "../src/projects/dialog-stack";

let panel: HTMLElement;
let unregister: () => void;

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

beforeEach(() => {
  document.body.innerHTML = `
    <button id="outside"></button>
    <div id="panel" tabindex="-1"><button id="first"></button><button id="middle"></button><button id="last"></button></div>`;
  panel = byId("panel");
  unregister = registerDialog({ panel, isBusy: () => false, close: () => undefined, onKeyDown: () => undefined });
});

afterEach(() => {
  unregister();
  document.body.replaceChildren();
});

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} is not in the document`);
  return element;
}

function pressTab(from: HTMLElement, shiftKey = false): { focused: string | undefined; prevented: boolean } {
  from.focus();
  const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
  from.dispatchEvent(event);
  return { focused: document.activeElement?.id, prevented: event.defaultPrevented };
}

test("Tab on the last control goes to the first and cancels the native move", () => {
  expect(pressTab(byId("last"))).toEqual({ focused: "first", prevented: true });
});

test("Shift+Tab on the first control goes to the last", () => {
  expect(pressTab(byId("first"), true)).toEqual({ focused: "last", prevented: true });
});

test("Tab in the middle goes to the next control", () => {
  expect(pressTab(byId("middle"))).toEqual({ focused: "last", prevented: true });
});

test("a disabled last control is skipped when wrapping", () => {
  byId("last").setAttribute("disabled", "");
  expect(pressTab(byId("middle"))).toEqual({ focused: "first", prevented: true });
  expect(pressTab(byId("first"), true)).toEqual({ focused: "middle", prevented: true });
});

test("Tab with the focus on the body enters the dialog", () => {
  expect(pressTab(document.body)).toEqual({ focused: "first", prevented: true });
});
