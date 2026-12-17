// Crée automatiquement la base D1 si elle n'existe pas, applique les migrations, importe les licences et (avec --deploy) déploie l'API.
// Fonctionne à la main (npx wrangler login) comme dans GitHub Actions (CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const NAME = 'kassa-db', deploy = process.argv.includes('--deploy');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const wr = args => execFileSync(npx, ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' });
const list = () => { try { const o = wr(['d1', 'list', '--json']); return JSON.parse(o.slice(o.indexOf('['))); } catch { return null; } };

let dbs = list();
if (!dbs) { console.error("Impossible de lister les bases D1. Êtes-vous connecté à Cloudflare ? (npx wrangler login, ou variables CLOUDFLARE_API_TOKEN et CLOUDFLARE_ACCOUNT_ID)"); process.exit(1); }
let db = dbs.find(d => d.name === NAME);
if (!db) {
  console.log(`Création de la base « ${NAME} »…`);
  wr(['d1', 'create', NAME]);
  db = (list() || []).find(d => d.name === NAME);
  if (!db) { console.error('La base a été demandée mais n’apparaît pas encore : relancez la commande.'); process.exit(1); }
} else console.log(`Base « ${NAME} » déjà présente.`);
const id = db.uuid || db.database_id || db.id;
let t = fs.readFileSync('wrangler.toml', 'utf8');
t = t.replace(/database_id\s*=\s*"[^"]*"/, `database_id = "${id}"`);
fs.writeFileSync('wrangler.toml', t);
console.log('Application des migrations…');
console.log(wr(['d1', 'migrations', 'apply', NAME, '--remote']));
if (fs.existsSync('licenses/seed.sql') && fs.statSync('licenses/seed.sql').size > 0) {
  console.log('Import des licences…');
  console.log(wr(['d1', 'execute', NAME, '--remote', '--file=licenses/seed.sql', '--yes']));
}
if (deploy) {
  console.log('Déploiement de l’API…');
  const out = wr(['deploy']);
  console.log(out);
  const m = out.match(/https:\/\/[^\s]+\.workers\.dev/);
  if (m) {
    fs.writeFileSync('config.generated.js', `window.KASSA_API='${m[0]}';\n`);
    console.log(`\n=== API en ligne : ${m[0]}\n=== Copiez cette adresse dans config.js du site (fichier config.generated.js créé).`);
  }
}
