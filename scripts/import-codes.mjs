// Importe des codes déjà distribués. Usage : node scripts/import-codes.mjs fichier.txt [--tier pro] [--days 365] [--note "texte"]
import { createHash } from 'node:crypto';
import fs from 'node:fs';
const a = process.argv.slice(2), file = a.find(x => !x.startsWith('--') && a[a.indexOf(x) - 1] !== '--tier' && a[a.indexOf(x) - 1] !== '--days' && a[a.indexOf(x) - 1] !== '--note');
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
if (!file) { console.error('Usage : node scripts/import-codes.mjs fichier.txt'); process.exit(1); }
const tier = opt('tier', 'pro'), days = +opt('days', 365), note = opt('note', 'importé'), now = Date.now();
const codes = [...new Set((fs.readFileSync(file, 'utf8').toUpperCase().match(/[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/g) || []).map(c => c.replace(/-/g, '')))];
const hash = c => createHash('sha256').update('kassa-pro|' + c).digest('hex');
fs.mkdirSync('licenses', { recursive: true });
fs.appendFileSync('licenses/seed.sql', codes.map(c => `INSERT OR IGNORE INTO licenses(code_hash,tier,days,note,created_at) VALUES('${hash(c)}','${tier}',${days},'${note.replace(/'/g, "''")}',${now});`).join('\n') + '\n');
console.log(`${codes.length} codes importés dans licenses/seed.sql (empreintes seulement).`);
