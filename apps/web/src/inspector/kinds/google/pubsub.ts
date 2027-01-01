import { name } from "../spec-form";
import { googleSpecInspector } from "./contract";

export const pubsubInspector = googleSpecInspector("pubsub", {
  sections: [{ title: "Topic", fields: [name("topicName", "Topic name"), { type: "int", key: "ackDeadlineSeconds", label: "Acknowledge deadline", suffix: "s" }] }],
});
