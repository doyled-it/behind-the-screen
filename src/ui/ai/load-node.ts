import { Platform } from "obsidian";
import type { NodeModules } from "./node-runner";

/** The only file that requires Node modules. It refuses to run anywhere but the desktop app. */
export function loadNode(): NodeModules {
  if (!Platform.isDesktopApp) throw new Error("Node modules are only available on desktop.");
  const childProcess = require("child_process") as typeof import("child_process");
  const fs = require("fs") as typeof import("fs");
  const os = require("os") as typeof import("os");
  const path = require("path") as typeof import("path");
  const proc = require("process") as typeof import("process");
  return { childProcess, fs, os, path, env: proc.env, platform: proc.platform };
}
