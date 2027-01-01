import { useRef, useState, type ReactElement } from "react";
import { Check, Copy } from "lucide-react";

const COPIED_MS = 1600;

export type CopyResult = "Copied" | "Couldn't copy" | "";

interface CopyButtonProps {
  text: string;
  label: string;
  testId: string;
  caption?: string;
  onResult?: (text: CopyResult) => void;
}

export function CopyButton({ text, label, testId, caption = "Copy", onResult }: CopyButtonProps): ReactElement {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const showBriefly = (result: "copied" | "failed"): void => {
    clearTimeout(idleTimer.current);
    setState(result);
    onResult?.(result === "copied" ? "Copied" : "Couldn't copy");
    idleTimer.current = setTimeout(() => {
      setState("idle");
      onResult?.("");
    }, COPIED_MS);
  };
  const copy = (): void => {
    navigator.clipboard.writeText(text).then(
      () => showBriefly("copied"),
      () => showBriefly("failed"),
    );
  };
  return (
    <button type="button" className={`btn small${state === "copied" ? " on" : ""}`} onClick={copy} aria-label={label} data-testid={testId}>
      {state === "copied" ? <Check size={13} /> : <Copy size={13} />}
      {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : caption}
    </button>
  );
}
