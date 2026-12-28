import {ClaudeIcon} from '@/ui/icons/claude';
import {CodexIcon} from '@/ui/icons/codex';
import {CursorIcon} from '@/ui/icons/cursor';

const THIS_COMPUTER = ['localhost', '127.0.0.1', '[::1]'];

/** Where the agent connects, or null when the key would travel unprotected: a plain HTTP address of another computer. */
export function agentAddress(saved: string | null, site: Pick<Location, 'protocol' | 'hostname' | 'origin'> = window.location): string | null {
  if (saved) return saved;
  return site.protocol === 'https:' || THIS_COMPUTER.includes(site.hostname) ? `${site.origin}/mcp` : null;
}

const VARIABLE = 'ASKBASE_KEY';
export const KEY_PLACEHOLDER = 'YOUR_KEY';

/** What to run or save for each agent. Codex and Cursor read the key from an environment variable. */
export const AGENTS = {
  claude: {label: 'Claude Code', Mark: ClaudeIcon, field: 'Run this command', rows: 7, text: (address: string, key: string) =>
    `claude mcp add --transport http askbase ${address} --header "Authorization: Bearer ${key}"`, hint: undefined},
  codex: {label: 'Codex', Mark: CodexIcon, field: 'Run this command', rows: 5, text: (address: string) =>
    `codex mcp add askbase --url ${address} --bearer-token-env-var ${VARIABLE}`, hint: `Set ${VARIABLE} to the key where Codex runs.`},
  cursor: {label: 'Cursor', Mark: CursorIcon, field: 'Add to ~/.cursor/mcp.json', rows: 11, text: (address: string) =>
    JSON.stringify({mcpServers: {askbase: {url: address, headers: {Authorization: `Bearer \${env:${VARIABLE}}`}}}}, null, 2), hint: `Set ${VARIABLE} to the key before you open Cursor.`},
} as const;
export type Agent = keyof typeof AGENTS;
