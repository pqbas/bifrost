import { awsSpecInspector } from "./contract";

export const snsInspector = awsSpecInspector("sns", { sections: [{ title: "Topic", fields: [{ type: "name", key: "topicName", label: "Topic name" }] }] });
