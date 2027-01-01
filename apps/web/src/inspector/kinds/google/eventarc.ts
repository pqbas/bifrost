import { EVENTARC_STORAGE_EVENTS, type EventarcStorageEvent } from "@bifrost/shared";
import { labelled, name } from "../spec-form";
import { googleSpecInspector } from "./contract";

const EVENT_LABELS: Record<EventarcStorageEvent, string> = { finalized: "Created", deleted: "Deleted", archived: "Archived", metadataUpdated: "Metadata updated" };

export const eventarcInspector = googleSpecInspector("eventarc", {
  sections: [
    { title: "Trigger", fields: [name("triggerName", "Trigger name"), { type: "select", key: "storageEvent", label: "Cloud Storage event", options: labelled(EVENTARC_STORAGE_EVENTS, EVENT_LABELS) }] },
  ],
});
