import fs from 'fs';
import path from 'path';

const MIGRATIONS_DIR = path.join(import.meta.dirname, '..', 'db', 'migrations');
const NEXT_DEPLOY_DIR = path.join(MIGRATIONS_DIR, 'next-deploy');
const DAY_MS = 24 * 60 * 60 * 1000;

const TEMPLATE = `export async function up(knex) {
}

export async function down(knex) {
}
`;

const args = process.argv.slice(2);
const nextDeploy = args.includes('--next-deploy');
const names = args.filter((arg) => arg !== '--next-deploy');

if (names.length !== 1 || !/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(names[0])) {
  console.error('Usage: bun run db:make <name_in_snake_case> [--next-deploy]');
  process.exit(1);
}

const toStamp = (time) => new Date(time).toISOString().replace(/\D/g, '').slice(0, 14);

const fromDigits = (digits) =>
  Date.UTC(
    Number(digits.slice(0, 4)),
    Number(digits.slice(4, 6)) - 1,
    Number(digits.slice(6, 8)),
    Number(digits.slice(8, 10) || 0),
    Number(digits.slice(10, 12) || 0),
    Number(digits.slice(12, 14) || 0),
  );

const earliestAfter = (file) => {
  const digits = /^(\d+)_/.exec(file)?.[1] ?? '';
  if (digits.length === 14) return fromDigits(digits) + 1000;
  if (digits.length === 8) return fromDigits(digits) + DAY_MS;
  return 0;
};

const existing = [MIGRATIONS_DIR, NEXT_DEPLOY_DIR]
  .filter((dir) => fs.existsSync(dir))
  .flatMap((dir) => fs.readdirSync(dir).filter((file) => file.endsWith('.js')));

const time = Math.max(Date.now(), ...existing.map(earliestAfter));
const target = path.join(nextDeploy ? NEXT_DEPLOY_DIR : MIGRATIONS_DIR, `${toStamp(time)}_${names[0]}.js`);

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, TEMPLATE, { flag: 'wx' });
console.log(path.relative(process.cwd(), target));
