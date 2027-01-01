export const WEB_CRASH_API = "/api/web/crashes";
export const WEB_CRASH_MESSAGE_MAX = 2000;
export const WEB_CRASH_STACK_MAX = 16_000;

export interface WebCrashReport {
  message: string;
  stack: string;
}
