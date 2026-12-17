-- Kassa Cloud : schéma initial (Cloudflare D1 = SQLite)
CREATE TABLE IF NOT EXISTS licenses(
  code_hash TEXT PRIMARY KEY,            -- SHA-256 de « kassa-pro| » + code (jamais le code en clair)
  tier TEXT NOT NULL DEFAULT 'pro',      -- pro, business…
  days INTEGER NOT NULL DEFAULT 365,
  note TEXT,
  created_at INTEGER NOT NULL,
  shop_id TEXT,                          -- renseigné à l'activation
  activated_at INTEGER);
CREATE TABLE IF NOT EXISTS shops(
  id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  license_hash TEXT);
CREATE TABLE IF NOT EXISTS devices(
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  dn INTEGER NOT NULL,                   -- numéro d'appareil, jamais réutilisé (sert aux identifiants)
  token_hash TEXT NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL,
  last_seen INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0,
  UNIQUE(shop_id,dn));
CREATE TABLE IF NOT EXISTS records(      -- toutes les données de la boutique (produits, ventes, comptes…)
  shop_id TEXT NOT NULL,
  coll TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,                    -- JSON
  u INTEGER NOT NULL,                    -- date de dernière modification (côté appareil)
  del INTEGER NOT NULL DEFAULT 0,        -- 1 = supprimé
  ts INTEGER NOT NULL,                   -- date d'écriture côté serveur (curseur de synchronisation)
  PRIMARY KEY(shop_id,coll,id));
CREATE INDEX IF NOT EXISTS records_ts ON records(shop_id,ts);
CREATE TABLE IF NOT EXISTS enrollments(  -- codes temporaires pour ajouter un appareil
  code_hash TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS attempts(     -- limitation des essais (anti force brute)
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  t INTEGER NOT NULL);
