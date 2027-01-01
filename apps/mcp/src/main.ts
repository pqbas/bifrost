#!/usr/bin/env bun
import { loadConfig } from "./config.js";
import { runMcp } from "./run.js";

await runMcp(loadConfig());
