import { CLOUD_FUNCTIONS_RUNTIMES, type CloudFunctionsRuntime } from "@bifrost/shared";
import { environment, labelled, name, publicAccess } from "../spec-form";
import { googleSpecInspector } from "./contract";

const RUNTIME_LABELS: Record<CloudFunctionsRuntime, string> = { nodejs24: "Node.js 24", nodejs22: "Node.js 22", python313: "Python 3.13", python312: "Python 3.12" };

export const cloudFunctionsInspector = googleSpecInspector("cloudFunctions", {
  sections: [
    {
      title: "Function",
      fields: [
        name("functionName", "Function name"),
        [
          { type: "select", key: "runtime", label: "Runtime", options: labelled(CLOUD_FUNCTIONS_RUNTIMES, RUNTIME_LABELS) },
          { type: "text", key: "entryPoint", label: "Entry point", mono: true },
        ],
        [
          { type: "int", key: "memoryMb", label: "Memory", suffix: "MiB" },
          { type: "int", key: "timeoutSeconds", label: "Timeout", suffix: "s" },
        ],
        { type: "int", key: "maxInstances", label: "Max instances" },
        publicAccess,
      ],
    },
    environment,
  ],
});
