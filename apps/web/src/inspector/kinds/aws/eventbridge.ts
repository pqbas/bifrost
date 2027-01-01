import { awsSpecInspector } from "./contract";

export const eventbridgeInspector = awsSpecInspector("eventbridge", {
  sections: [
    {
      title: "Bus and rule",
      fields: [
        { type: "name", key: "busName", label: "Bus name" },
        { type: "text", key: "eventSource", label: "Event source", mono: true },
      ],
    },
  ],
});
