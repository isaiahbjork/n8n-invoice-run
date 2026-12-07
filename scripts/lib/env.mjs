// Reads .env.example, then .env if present, then the process environment.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) =>
  fs.existsSync(path.join(root, f))
    ? Object.fromEntries(fs.readFileSync(path.join(root, f), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)))
    : {};
export const env = { ...read('.env.example'), ...read('.env'), ...process.env };
