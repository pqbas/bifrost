import { WEB_CRASH_MESSAGE_MAX, WEB_CRASH_STACK_MAX, type WebCrashReport } from "@bifrost/shared";
import { InvalidInput } from "#server/shared/errors.js";

export function parseCrashReport(raw: unknown): WebCrashReport {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new InvalidInput("The crash report must be an object.");
  const { message, stack } = raw as Record<string, unknown>;
  if (typeof message !== "string" || !message.trim() || message.length > WEB_CRASH_MESSAGE_MAX)
    throw new InvalidInput(`message must be a string of 1 to ${WEB_CRASH_MESSAGE_MAX} characters`);
  if (typeof stack !== "string" || stack.length > WEB_CRASH_STACK_MAX)
    throw new InvalidInput(`stack must be a string of up to ${WEB_CRASH_STACK_MAX} characters`);
  return { message, stack };
}
