// Génère des codes d'activation. Usage : node scripts/new-codes.mjs 20 [--tier pro] [--days 365] [--note "texte"]
// - les codes EN CLAIR vont dans codes/ (jamais commité : à donner à vos clients)
// - seules les empreintes (hash) vont dans licenses/seed.sql, importé automatiquement dans la base au déploiement
import { randomInt, createHash } from 'node:crypto';
import fs from 'node:fs';
const AL = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const n = +a.find(x => /^\d+$/.test(x)) || 10, tier = opt('tier', 'pro'), days = +opt('days', 365), note = opt('note', '');
const hash = c => createHash('sha256').update('kassa-pro|' + c).digest('hex');
const code = () => Array.from({ length: 16 }, () => AL[randomInt(AL.length)]).join('');
const fmt = c => c.match(/.{4}/g).join('-');
const codes = Array.from({ length: n }, code), now = Date.now();
const esc = s => s.replace(/'/g, "''");
fs.mkdirSync('licenses', { recursive: true }); fs.mkdirSync('codes', { recursive: true });
fs.appendFileSync('licenses/seed.sql', codes.map(c => `INSERT OR IGNORE INTO licenses(code_hash,tier,days,note,created_at) VALUES('${hash(c)}','${esc(tier)}',${days},'${esc(note)}',${now});`).join('\n') + '\n');
const f = `codes/codes-${tier}-${new Date().toISOString().slice(0, 10)}-${now % 100000}.txt`;
fs.writeFileSync(f, `Codes ${tier} (${days} jours) - CONFIDENTIEL, ne jamais mettre en ligne\n\n` + codes.map((c, i) => String(i + 1).padStart(2, '0') + '   ' + fmt(c) + '   ->  client : ____________').join('\n') + '\n');
console.log(`${n} codes créés : ${f}\nEmpreintes ajoutées à licenses/seed.sql : envoyez ce fichier sur GitHub (git add/commit/push) pour les importer dans la base.`);
