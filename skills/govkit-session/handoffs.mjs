#!/usr/bin/env node
/**
 * handoffs — the two close-of-session steps that keep a project's memory usable (#48).
 *
 * WHY THIS EXISTS
 * ---------------
 * 1. The hub's Session Handoff grows by one entry per session. After a few months, every new
 *    session reads thousands of lines of old context before it starts. `archive` keeps the newest
 *    entries in the hub and moves the rest, unchanged, to an archive file.
 * 2. A surprise or a workaround that a session found is lost when it lives only in a transcript.
 *    `lessons next` gives the next lesson number, so the close checklist can add an `L-NNN` entry
 *    to the lessons file.
 *
 * Both are set in govkit.json, under guardrails.trackers, and each is skipped when it is not set:
 *   "handoffs": { "archive": "docs/archive/SESSION-HANDOFFS.md", "keep": 5 }
 *   "lessons":  "docs/LESSONS.md"
 *
 * Entries are `### Session <n> — …` headings under `## Session Handoff`, in either order. The
 * entries with the highest numbers stay. The text of an entry is never changed.
 *
 * Dependency-free: Node built-ins. Writes only the hub and the archive file, only on `archive`
 * without --dry-run.
 *
 * Usage, from the repo root:
 *   node handoffs.mjs archive --dry-run   # say what would move; write nothing
 *   node handoffs.mjs archive             # move it
 *   node handoffs.mjs lessons next        # the next lesson id, e.g. L-004
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
export const DEFAULT_KEEP = 5;
const SECTION = /^## Session Handoff\s*$/m;
const ENTRY = /^### Session (\d+)\b/;

/** The settings, from govkit.json. Each part is null when it is not set. */
export function config(root) {
  let m = null;
  try {
    m = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8"));
  } catch {
    // no govkit.json: nothing is set
  }
  const t = m?.guardrails?.trackers ?? {};
  const h = t.handoffs;
  const keep = Number.isInteger(h?.keep) && h.keep > 0 ? h.keep : DEFAULT_KEEP;
  return {
    hub: t.hub ?? "docs/PROJECT-HUB.md",
    handoffs: typeof h?.archive === "string" && h.archive.trim() ? { archive: h.archive, keep } : null,
    lessons: typeof t.lessons === "string" && t.lessons.trim() ? t.lessons : null,
  };
}

/**
 * Split the hub's Session Handoff section into entries.
 * Returns { before, intro, entries: [{ n, text }], after } or null when there is no section.
 */
export function splitHub(text) {
  const src = text.replace(/\r\n/g, "\n");
  const m = SECTION.exec(src);
  if (!m) return null;
  const start = m.index + m[0].length;
  const next = /^## /m.exec(src.slice(start));
  const end = next ? start + next.index : src.length;
  const body = src.slice(start, end);
  const lines = body.split("\n");
  const intro = [];
  const entries = [];
  for (const line of lines) {
    const e = ENTRY.exec(line);
    if (e) entries.push({ n: Number(e[1]), lines: [line] });
    else if (entries.length) entries.at(-1).lines.push(line);
    else intro.push(line);
  }
  return {
    before: src.slice(0, start),
    intro: intro.join("\n"),
    entries: entries.map((e) => ({ n: e.n, text: e.lines.join("\n").replace(/\n+$/, "") })),
    after: src.slice(end),
  };
}

/** What `archive` would do: the entry numbers that stay and the ones that move. Pure. */
export function plan(hubText, keep) {
  const s = splitHub(hubText);
  if (!s) return { ok: false, reason: "no `## Session Handoff` section in the hub" };
  const sorted = [...s.entries].sort((a, b) => b.n - a.n);
  const stay = new Set(sorted.slice(0, keep).map((e) => e.n));
  return {
    ok: true,
    split: s,
    stay: s.entries.filter((e) => stay.has(e.n)),
    move: s.entries.filter((e) => !stay.has(e.n)),
  };
}

const ARCHIVE_HEAD = (hub, archive) =>
  `# Session handoffs: archive\n\nOlder entries from the Session Handoff in [${posix.basename(hub)}](${posix.relative(posix.dirname(archive), hub)}), moved here unchanged by \`/govkit-session close\`. Oldest first.\n`;

/** The new hub text and the new archive text. Pure. */
export function apply(hubText, archiveText, p, hubPath, archivePath) {
  const { split, stay, move } = p;
  const kept = stay.map((e) => e.text).join("\n\n");
  const hub = `${split.before}${split.intro.replace(/\n+$/, "")}\n\n${kept}${kept ? "\n" : ""}${split.after ? `\n${split.after}` : ""}`;
  const existing = archiveText ?? ARCHIVE_HEAD(hubPath, archivePath);
  const have = new Set([...existing.matchAll(/^### Session (\d+)\b/gm)].map((m) => Number(m[1])));
  const add = move.filter((e) => !have.has(e.n)).sort((a, b) => a.n - b.n);
  const archive = add.length ? `${existing.replace(/\n+$/, "")}\n\n${add.map((e) => e.text).join("\n\n")}\n` : existing;
  return { hub: hub.replace(/\n{3,}/g, "\n\n"), archive };
}

/** The next lesson id: one more than the highest `L-NNN` in the file, three digits. */
export function nextLesson(text) {
  const ids = [...String(text ?? "").matchAll(/\bL-(\d{3,})\b/g)].map((m) => Number(m[1]));
  const n = (ids.length ? Math.max(...ids) : 0) + 1;
  return `L-${String(n).padStart(3, "0")}`;
}

const read = (p) => (existsSync(p) ? readFileSync(p, "utf-8") : null);

function main(argv, root = process.cwd()) {
  const [cmd, sub] = argv;
  const cfg = config(root);
  if (cmd === "archive") {
    if (!cfg.handoffs) {
      console.log("Handoff archive: not set (govkit.json guardrails.trackers.handoffs.archive). Skipped.");
      return 0;
    }
    const hubText = read(join(root, cfg.hub));
    if (hubText === null) {
      console.error(`${cfg.hub} not found.`);
      return 1;
    }
    const p = plan(hubText, cfg.handoffs.keep);
    if (!p.ok) {
      console.error(`${cfg.hub}: ${p.reason}.`);
      return 1;
    }
    if (!p.move.length) {
      console.log(`Handoff archive: ${p.stay.length} entr${p.stay.length === 1 ? "y" : "ies"} in the hub, keep ${cfg.handoffs.keep}. Nothing to move.`);
      return 0;
    }
    const nums = p.move.map((e) => e.n).sort((a, b) => a - b).join(", ");
    if (argv.includes("--dry-run")) {
      console.log(`Handoff archive: would move session(s) ${nums} from ${cfg.hub} to ${cfg.handoffs.archive}, keeping the newest ${cfg.handoffs.keep}.`);
      return 0;
    }
    const out = apply(hubText, read(join(root, cfg.handoffs.archive)), p, cfg.hub, cfg.handoffs.archive);
    mkdirSync(dirname(join(root, cfg.handoffs.archive)), { recursive: true });
    writeFileSync(join(root, cfg.handoffs.archive), out.archive);
    writeFileSync(join(root, cfg.hub), out.hub);
    console.log(`Handoff archive: moved session(s) ${nums} to ${cfg.handoffs.archive}. Review the diff and commit both files.`);
    return 0;
  }
  if (cmd === "lessons" && sub === "next") {
    if (!cfg.lessons) {
      console.log("Lessons file: not set (govkit.json guardrails.trackers.lessons). Skipped.");
      return 0;
    }
    console.log(nextLesson(read(join(root, cfg.lessons))));
    return 0;
  }
  console.error("usage: handoffs.mjs archive [--dry-run] | lessons next");
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) process.exitCode = main(process.argv.slice(2));
