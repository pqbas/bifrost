export const SETUP_STEPS = [
  { id: "welcome", name: "Welcome", heading: "Welcome to Bifrost" },
  { id: "tools", name: "Tools", heading: "Check your tools" },
  { id: "ready", name: "Ready", heading: "Review your setup" },
] as const;

export type SetupStepId = (typeof SETUP_STEPS)[number]["id"];
