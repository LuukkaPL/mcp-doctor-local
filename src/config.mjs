import { readFile, stat, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';

export const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const safeString = x => typeof x === 'string' && !x.includes('\0');
export async function readConfig(file) {
  const full = path.resolve(file);
  let raw;
  try {
    if ((await stat(full)).size > 1024 * 1024) throw Error();
    raw = JSON.parse((await readFile(full, 'utf8')).replace(/^\uFEFF/, ''));
  } catch { throw Error('Cannot read config: expected a readable JSON file (max 1 MiB).'); }
  if (!object(raw) || !object(raw.mcpServers)) throw Error('Expected an mcpServers object.');
  return raw.mcpServers;
}

export function inspectEntry(entry) {
  if (!object(entry)) return {status:'FAIL', code:'INVALID_ENTRY'};
  if (typeof entry.url === 'string' || (entry.type && entry.type !== 'stdio')) return {status:'SKIP',code:'NOT_STDIO'};
  if (!safeString(entry.command) || !entry.command.trim()) return {status:'FAIL',code:'INVALID_COMMAND'};
  if (entry.args !== undefined && (!Array.isArray(entry.args) || !entry.args.every(safeString))) return {status:'FAIL',code:'INVALID_ARGS'};
  if (entry.cwd !== undefined && (!safeString(entry.cwd) || !entry.cwd.trim())) return {status:'FAIL',code:'INVALID_CWD'};
  if (entry.env !== undefined && (!object(entry.env) || !Object.entries(entry.env).every(([k,v])=> k && !k.includes('=') && safeString(k) && safeString(v)))) return {status:'FAIL',code:'INVALID_ENV'};
  return {status:'PASS',code:'VALID_CONFIG'};
}

const win = process.platform === 'win32';
function envFor(entry) {
  // On Windows environment variable names are case-insensitive.
  const env = Object.create(null);
  for (const [k,v] of [...Object.entries(process.env), ...Object.entries(entry.env ?? {})]) {
    env[win ? k.toUpperCase() : k] = v;
  }
  return env;
}
async function executable(file) {
  try {
    if (!(await stat(file)).isFile()) return false;
    await access(file, win ? constants.F_OK : constants.X_OK);
    return true;
  } catch { return false; }
}
export async function locate(entry) {
  const shape = inspectEntry(entry);
  if (shape.status !== 'PASS') return {check:shape};
  const cwd = path.resolve(entry.cwd ?? process.cwd());
  try { if (!(await stat(cwd)).isDirectory()) throw Error(); }
  catch { return {check:{status:'FAIL',code:'CWD_NOT_FOUND'}}; }
  const env = envFor(entry);
  const cmd = entry.command;
  const hasPath = path.isAbsolute(cmd) || cmd.includes('/') || (win && cmd.includes('\\'));
  const roots = hasPath ? [cwd] : (env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const suffixes = win && !path.extname(cmd) ? ['', '.exe', '.com', '.cmd', '.bat'] : [''];
  for (const root of roots) for (const suffix of suffixes) {
    const file = path.resolve(cwd, root.replace(/^"|"$/g,''), cmd + suffix);
    if (!(await executable(file))) continue;
    if (win && !/\.(exe|com)$/i.test(file)) return {check:{status:'FAIL',code:'WINDOWS_WRAPPER_UNSUPPORTED'}};
    return {check:{status:'PASS',code:'EXECUTABLE_FOUND'}, executable:file, cwd, env};
  }
  return {check:{status:'FAIL',code:'COMMAND_NOT_FOUND'}};
}
