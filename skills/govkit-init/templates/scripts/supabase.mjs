#!/usr/bin/env node
/**
 * Run the Supabase CLI as *this repo's* account, whatever you are globally
 * logged into.
 *
 *   npm run supabase -- projects list
 *   npm run supabase -- functions deploy market-data
 *   npm run supabase:whoami
 *
 * ## Why this exists
 *
 * `supabase login` stores one access token for the whole machine. Working
 * across several Supabase accounts, whichever you logged into last wins — and
 * nothing tells you which that is. The failure mode is not an error message;
 * it is a migration applied to the wrong company's database.
 *
 * So: a per-repo token in the gitignored `.env` as SUPABASE_ACCESS_TOKEN, which
 * the CLI honours over the global login, and a check before every command that
 * the token can actually see the projects in supabase/projects.json.
 *
 * The check reads each project in projects.json by its ref (GET /v1/projects/{ref}),
 * so a project-scoped token, the kind Supabase recommends, passes when it can see
 * those projects (#51). Listing the whole account (GET /v1/projects) is used only
 * to show what a wrong token *can* see, and only if the token is allowed to list.
 *
 * Being pointed at the wrong account now fails loudly, before the command runs,
 * instead of succeeding against the wrong database.
 *
 * Dependency-free: Node built-ins, and the CLI you already have.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const SELF = fileURLToPath(import.meta.url)
const API = 'https://api.supabase.com/v1'

/** A failure with the message and the hint the user sees. */
export class Refusal extends Error {
  constructor(message, hint) {
    super(message)
    this.hint = hint
  }
}

// --- the token, from .env rather than the machine-wide login -----------------

export function tokenFromEnv(root, env = process.env) {
  if (env.SUPABASE_ACCESS_TOKEN) return env.SUPABASE_ACCESS_TOKEN
  const path = join(root, '.env')
  if (!existsSync(path)) return null
  const m = readFileSync(path, 'utf8').match(/^SUPABASE_ACCESS_TOKEN=(.*)$/m)
  return m ? m[1].trim() : null
}

// --- what this repo expects to see ------------------------------------------

export function loadManifest(root) {
  const manifestPath = join(root, 'supabase', 'projects.json')
  if (!existsSync(manifestPath)) throw new Refusal('supabase/projects.json is missing — cannot verify which account this repo belongs to')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const expected = Object.entries(manifest.projects).map(([env, p]) => ({ env, ...p }))

  // Scaffolded unedited, every ref is a placeholder. Say that plainly rather than
  // reporting "wrong account", which would send someone hunting a real problem.
  if (expected.some(p => String(p.ref).startsWith('REPLACE_ME'))) {
    throw new Refusal(
      'supabase/projects.json still contains placeholder values',
      `  It was scaffolded as an example and gates nothing until edited.

  Fill in this project's account, organization and project refs. You can read
  them from the URL of any project in the Supabase dashboard:
  https://supabase.com/dashboard/project/<ref>`
    )
  }
  return { manifest, expected }
}

// --- verify before running anything -----------------------------------------

/**
 * Read each expected project by its ref. Returns { live, orgMismatch } where live
 * maps ref -> the project as the API returns it. Throws a Refusal when the token is
 * rejected, the API can't be reached, or any expected project can't be seen.
 */
export async function verify({ token, manifest, expected, fetchImpl = fetch }) {
  const get = path => fetchImpl(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } })
  const live = new Map()
  const missing = []

  for (const p of expected) {
    const res = await get(`/projects/${encodeURIComponent(p.ref)}`)
    if (res.status === 401) {
      throw new Refusal(
        'Supabase rejected the token in .env (401)',
        '  It may have been revoked, or copied incompletely. Generate a new one at\n  https://supabase.com/dashboard/account/tokens'
      )
    }
    if (res.status === 403 || res.status === 404) {
      missing.push(p)
      continue
    }
    if (!res.ok) throw new Refusal(`Could not reach the Supabase management API (HTTP ${res.status})`)
    live.set(p.ref, await res.json())
  }

  if (missing.length > 0) {
    // What the token *can* see, to help spot the account it belongs to. A
    // project-scoped token may not list the account; then say so instead.
    let sample = '      (this token is not allowed to list the account\'s projects)'
    const list = await get('/projects').catch(() => null)
    if (list?.ok) {
      const visible = await list.json()
      sample = visible.slice(0, 6).map(v => `      ${v.name}  (${v.ref})`).join('\n') || '      (no projects)'
    }
    throw new Refusal(
      `The token in .env cannot see this repo's projects — it belongs to a different account`,
      `  Expected (per supabase/projects.json, account ${manifest.account}):
${missing.map(p => `      ${p.name}  (${p.ref})`).join('\n')}

  This token can see:
${sample}

  Generate a token from the account that owns these projects (a project-scoped
  token with read access to them is enough) and replace SUPABASE_ACCESS_TOKEN in .env.`
    )
  }

  // A project in another organization than projects.json names is worth a line,
  // not a refusal: the token can see the project, which is what the check is for.
  const orgMismatch = manifest.organization
    ? expected.filter(p => {
        const org = live.get(p.ref)?.organization_id
        return org && org !== manifest.organization
      })
    : []

  return { live, orgMismatch }
}

/** The whoami report, as lines. */
export function whoamiLines({ manifest, expected, live, orgMismatch }) {
  const lines = ['', `  account       ${manifest.account}`, `  organization  ${manifest.organization}`, '']
  for (const p of expected) {
    const v = live.get(p.ref)
    lines.push(`  ${p.env.padEnd(5)} ${p.name.padEnd(16)} ${p.ref}  ${v?.status ?? 'not visible'}`)
  }
  for (const p of orgMismatch) {
    lines.push('', `  ⚠ ${p.name} (${p.ref}) is in organization ${live.get(p.ref).organization_id}, not ${manifest.organization} as projects.json says.`)
  }
  lines.push(
    '',
    '  Token verified against these projects. CLI commands from this repo',
    '  will use it regardless of the machine-wide supabase login.',
    ''
  )
  return lines
}

// --- commands ----------------------------------------------------------------

/** Quote one argument for the shell, so it is passed, never executed. */
export const quote = a => {
  const s = String(a)
  if (/^[\w.@/:=-]+$/.test(s)) return s
  // Inside double quotes a POSIX shell still expands $, `, \ and ".
  return `"${s.replace(/(["\\$`])/g, '\\$1')}"`
}

async function main() {
  const root = join(dirname(SELF), '..')
  const token = tokenFromEnv(root)
  if (!token) {
    throw new Refusal(
      'SUPABASE_ACCESS_TOKEN is not set in .env',
      `  This repo does not use the machine-wide 'supabase login', so that commands
  here always run against the right account.

  1. Sign in to supabase.com as the account that owns this project
  2. https://supabase.com/dashboard/account/tokens -> Generate new token
  3. Add to .env:   SUPABASE_ACCESS_TOKEN=sbp_...`
    )
  }
  const { manifest, expected } = loadManifest(root)
  const args = process.argv.slice(2)

  if (args[0] === '--whoami' || args.length === 0) {
    const result = await verify({ token, manifest, expected })
    console.log(whoamiLines({ manifest, expected, ...result }).join('\n'))
    return
  }

  await verify({ token, manifest, expected })

  // Pass everything through, with the repo's token in the environment.
  //
  // Invoke the shell explicitly rather than using spawn(cmd, args, {shell:true}).
  // Node deprecated that combination because a shell concatenates the args array
  // instead of escaping it, so an argument containing shell syntax gets executed.
  // A shell is still needed on Windows (npx is a .cmd), so we build one command
  // string and quote every argument ourselves.
  const command = ['npx', '--yes', 'supabase', ...args].map(quote).join(' ')

  const [shellPath, shellArgs] =
    process.platform === 'win32'
      ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command]]
      : ['/bin/sh', ['-c', command]]

  const child = spawn(shellPath, shellArgs, {
    stdio: 'inherit',
    env: { ...process.env, SUPABASE_ACCESS_TOKEN: token },
  })
  child.on('exit', code => {
    process.exitCode = code ?? 0
  })
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  // process.exitCode, never process.exit(): exiting while fetch's handles are
  // still closing aborts Node 24 on Windows (libuv "UV_HANDLE_CLOSING", #51).
  main().catch(e => {
    if (e instanceof Refusal) {
      console.error(`\n  ✗ ${e.message}\n`)
      if (e.hint) console.error(`${e.hint}\n`)
    } else {
      console.error(`\n  ✗ ${e.message}\n`)
    }
    process.exitCode = 1
  })
}
