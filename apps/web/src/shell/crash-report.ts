import { WEB_CRASH_MESSAGE_MAX, WEB_CRASH_STACK_MAX, type WebCrashReport } from "@bifrost/shared";

function messageOf(error: unknown): string {
  try {
    const text = String(error instanceof Error ? error.message : error);
    return text.trim() ? text : "Unknown error";
  } catch {
    return "Unknown error";
  }
}

const cutAtLast = (separator: string, text: string, max: number): string =>
  text.length <= max ? text : text.slice(0, Math.max(0, text.lastIndexOf(separator, max)));

const withWholeWords = (message: string): string => {
  const cut = cutAtLast(" ", message, WEB_CRASH_MESSAGE_MAX);
  return cut.trim() ? cut : "Message too long";
};

const withWholeLines = (stack: string): string => cutAtLast("\n", stack, WEB_CRASH_STACK_MAX);

export function crashReportOf(error: unknown): WebCrashReport {
  const stack: unknown = error instanceof Error ? error.stack : "";
  return { message: withWholeWords(messageOf(error)), stack: typeof stack === "string" ? withWholeLines(stack) : "" };
}
