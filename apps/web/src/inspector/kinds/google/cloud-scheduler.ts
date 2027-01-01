import { name } from "../spec-form";
import { googleSpecInspector } from "./contract";

export const cloudSchedulerInspector = googleSpecInspector("cloudScheduler", {
  sections: [
    {
      title: "Schedule",
      fields: [name("jobName", "Job name"), { type: "text", key: "schedule", label: "Cron", mono: true }, { type: "text", key: "timeZone", label: "Time zone", mono: true }],
    },
  ],
});
