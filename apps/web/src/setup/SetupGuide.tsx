import { useEffect, useRef, useState, type ReactElement } from "react";
import { SYSTEM_API, type CloudProvider, type ToolsResponse } from "@bifrost/shared";
import { Callout } from "../design/Callout";
import { Dialog } from "../projects/Dialog";
import { currentRoute, routeKey, subscribeRoute } from "../router";
import { requestTools } from "../system/tools-request";
import { ReadyStep } from "./ReadyStep";
import { ToolsStep } from "./ToolsStep";
import { WelcomeStep } from "./WelcomeStep";
import { SETUP_STEPS } from "./steps";
import { readSetup, saveSetup, type SetupGuideState } from "./storage";
import { closeSetupGuide, setupGuideButton } from "./store";
import "../system/system.css";
import "./setup.css";

const CHECK_TIMEOUT_MS = 10_000;
const NO_CHECK = { result: null as ToolsResponse | null, failed: false, running: false };
const HEADER_STATUS = { done: "Done", current: "Current", upcoming: "Upcoming" } as const;

const activatesItself = (target: EventTarget | null): boolean => target instanceof Element && target.closest("button, a") !== null;

export function SetupGuide(): ReactElement {
  const [{ clouds, step }, setSaved] = useState(readSetup);
  const [check, setCheck] = useState(NO_CHECK);
  const latestCheck = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const steps = SETUP_STEPS;
  const current = steps.findIndex(({ id }) => id === step);
  const previous = steps[current - 1];
  const next = steps[current + 1];
  const missing = check.result?.tools.filter((tool) => tool.required && !tool.found);
  const allFound = missing?.length === 0;

  const save = (patch: Partial<SetupGuideState>): void => {
    saveSetup(patch);
    setSaved((last) => ({ ...last, ...patch }));
  };
  const recheck = (): void => {
    if (step === "welcome") return;
    const id = ++latestCheck.current;
    setCheck((last) => ({ ...last, running: true }));
    void requestTools(SYSTEM_API.cloudTools(clouds), { cache: "no-store", signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) }).then((result) => {
      if (id === latestCheck.current) setCheck({ result, failed: result === null, running: false });
    });
  };
  const chooseClouds = (chosen: CloudProvider[]): void => {
    latestCheck.current++;
    setCheck(NO_CHECK);
    save({ clouds: chosen });
  };
  const leave = (): void => {
    if (allFound) saveSetup({ complete: true });
    closeSetupGuide();
  };
  const advance = (): void => {
    if (clouds.length === 0) return;
    if (next) save({ step: next.id });
    else leave();
  };

  useEffect(() => {
    heading.current?.focus();
    if (step === "tools" || !check.result) recheck();
  }, [step]);

  const continueOnReturn = (e: KeyboardEvent): void => {
    if (e.key !== "Enter" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || activatesItself(e.target)) return;
    e.preventDefault();
    advance();
  };

  useEffect(() => {
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  });

  useEffect(() => {
    const openedAt = routeKey(currentRoute());
    return subscribeRoute(() => {
      if (routeKey(currentRoute()) !== openedAt) closeSetupGuide();
    });
  }, []);

  return (
    <Dialog title="Setup guide" wide onClose={leave} onKeyDown={continueOnReturn} returnFocus={() => setupGuideButton.current}>
      <div data-testid="setup-guide" data-step={step}>
        <ol className="setup-steps" aria-label="Steps">
          {steps.map(({ id, name }, index) => {
            const status = index < current ? "done" : index === current ? "current" : "upcoming";
            return (
              <li key={`setup-step:${id}`} data-testid={`setup-step-${id}`} data-status={status} aria-current={status === "current" ? "step" : undefined}>
                {index + 1} {name} <small>{HEADER_STATUS[status]}</small>
              </li>
            );
          })}
        </ol>
        <h3 className="setup-heading" data-testid="setup-heading" tabIndex={-1} ref={heading}>
          {steps[current]?.heading}
        </h3>
        {step !== "welcome" && check.failed && (
          <Callout tone="error" role="alert" data-testid="setup-check-error">
            Couldn't check the installed tools.{" "}
            <button type="button" className="btn small" onClick={recheck} disabled={check.running}>
              {check.running ? "Checking…" : "Try again"}
            </button>
          </Callout>
        )}
        {step === "welcome" && <WelcomeStep clouds={clouds} onChange={chooseClouds} />}
        {step === "tools" && !check.failed && <ToolsStep result={check.result} running={check.running} onCheck={recheck} />}
        {step === "ready" && <ReadyStep clouds={clouds} missing={missing} running={check.running && !check.failed} />}
        <div className="dialog-actions">
          <button type="button" className="btn ghost setup-skip" onClick={leave} data-testid="setup-skip">
            Skip setup
          </button>
          {previous && (
            <button type="button" className="btn" onClick={() => save({ step: previous.id })} data-testid="setup-back">
              Back
            </button>
          )}
          <button type="button" className="btn primary" onClick={advance} disabled={clouds.length === 0} data-testid={next ? "setup-continue" : "setup-finish"}>
            {next ? "Continue" : allFound ? "Finish" : "Finish later"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
