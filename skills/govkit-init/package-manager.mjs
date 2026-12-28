/**
 * The repo's package manager, and its own status docs, as the files init writes name them (#102).
 *
 * Both are optional settings in govkit.json `project`. Without them, everything renders as it did
 * up to 0.25.0: npm commands, and the hub and the roadmap. A repo that has govkit already is never
 * switched by what is on its disk; it opts in by adding the setting.
 *
 * Dependency-free: Node built-ins.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** RUN: run a package.json script. EXEC: run a package's command. ARGS: what goes before a script's own arguments. */
export const PACKAGE_MANAGERS = {
  npm: { RUN: "npm run", EXEC: "npx", ARGS: "-- ", ADD_DEV: "npm i -D" },
  // pnpm hands a "--" on to the script, so its arguments follow the script name directly.
  pnpm: { RUN: "pnpm run", EXEC: "pnpm exec", ARGS: "", ADD_DEV: "pnpm add -D" },
};

/** The commands for govkit.json's recorded package manager; npm when it is absent or unknown. */
export const commandsFor = (manifest) => {
  const name = manifest?.project?.packageManager;
  return Object.hasOwn(PACKAGE_MANAGERS, name ?? "") ? PACKAGE_MANAGERS[name] : PACKAGE_MANAGERS.npm;
};

/**
 * What a repo without govkit uses: package.json `packageManager` first, then the lockfile. npm when
 * neither says pnpm, which includes yarn and bun: govkit has no commands for them yet. Read-only.
 */
export function detectPackageManager(root) {
  let declared = null;
  try {
    declared = JSON.parse(readFileSync(join(root, "package.json"), "utf-8")).packageManager;
  } catch {
    // no package.json, or one that does not parse: the lockfile decides
  }
  if (typeof declared === "string") return /^pnpm@/.test(declared) ? "pnpm" : "npm";
  return existsSync(join(root, "pnpm-lock.yaml")) && !existsSync(join(root, "package-lock.json")) ? "pnpm" : "npm";
}

const DEFAULT_CONTEXT = [
  "- Architecture decisions, current status, and session handoffs live in [`docs/PROJECT-HUB.md`](docs/PROJECT-HUB.md).",
  "- What to work on next lives in [`docs/PRIORITY-ROADMAP.md`](docs/PRIORITY-ROADMAP.md).",
].join("\n");

/** The CLAUDE.md block's lines that say where status lives: govkit's two docs, or `project.statusDocs`. */
export function contextLines(manifest) {
  const docs = manifest?.project?.statusDocs;
  const own = Array.isArray(docs) ? docs.filter((d) => typeof d === "string" && d.trim()) : [];
  if (!own.length) return DEFAULT_CONTEXT;
  return `- Current status and what to work on next live in ${own.map((d) => `[\`${d}\`](${d})`).join(", ")}.`;
}
