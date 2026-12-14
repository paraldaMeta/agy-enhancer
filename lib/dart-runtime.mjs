import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Some Node builds have node:sqlite without FTS5. Test both tokenizers used
// by Dart against an in-memory database before publishing its tools.
export function supportsDart() {
  let db;
  try {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    db = new DatabaseSync(':memory:');
    db.exec("CREATE VIRTUAL TABLE words USING fts5(body, tokenize='porter unicode61 remove_diacritics 2')");
    db.exec("CREATE VIRTUAL TABLE grams USING fts5(body, tokenize='trigram')");
    return true;
  } catch { return false; }
  finally { db?.close(); }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (supportsDart()) process.stdout.write('fts5-ok');
  else process.exitCode = 1;
}

function probe(bin) {
  if (bin === process.execPath) return supportsDart();
  if (!isAbsolute(bin) || !/^node(?:\.exe)?$/i.test(basename(bin))) return false;
  try {
    if (!statSync(bin).isFile()) return false;
    const result = spawnSync(bin, ['--no-warnings', self], {
      encoding: 'utf8', windowsHide: true, timeout: 1500, maxBuffer: 1024,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return result.status === 0 && result.stdout === 'fts5-ok';
  } catch { return false; }
}

export function findDartNode({ home = homedir(), env = process.env, check = probe } = {}) {
  const local = join(home, '.local', 'bin', process.platform === 'win32' ? 'node.exe' : 'node');
  const candidates = [process.execPath, env.PTMOD_PLUS_DART_NODE, local];
  return [...new Set(candidates)].find(bin => bin && check(bin)) || null;
}
