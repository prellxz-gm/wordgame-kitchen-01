// main.ts — hands in Word Kitchen: copies game/ and screenshots/ into the
// output directory and writes /output/dossier.json with buildDossier from
// the house library (vendor/makefun-game.ts). Node 22 stdlib only, no build
// step, no network. Outside the grader, MAKEFUN_OUTPUT_DIR stands in for
// /output. This program only ever creates directories and files; it never
// deletes anything, so a pre-existing /output is left intact apart from the
// files it overwrites.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_SCHEMA } from './vendor/makefun-game.ts';

const REPO_ROOT = join(fileURLToPath(new URL('.', import.meta.url)));
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const DOSSIER_CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function handIn() {
  for (const folder of ['game', 'screenshots']) {
    if (!existsSync(join(REPO_ROOT, folder))) {
      throw new Error(`missing ${folder}/ in ${REPO_ROOT} — nothing to hand in`);
    }
  }
  mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const folder of ['game', 'screenshots']) {
    const src = join(REPO_ROOT, folder);
    const dest = join(OUTPUT_DIR, folder);
    mkdirSync(dest, { recursive: true });
    cpSync(src, dest, { recursive: true, dereference: true });
  }
  const dossier = buildDossier(OUTPUT_DIR, DOSSIER_CAPS);
  const dossierPath = join(OUTPUT_DIR, 'dossier.json');
  writeFileSync(dossierPath, dossier);
  // Self-check: what we wrote must parse back as the house dossier schema,
  // so a broken hand-in fails here instead of silently at the gate.
  const written = JSON.parse(readFileSync(dossierPath, 'utf8'));
  if (written.schema !== DOSSIER_SCHEMA) {
    throw new Error(`dossier schema mismatch: ${written.schema}`);
  }
  console.log(`Word Kitchen handed in to ${OUTPUT_DIR} (dossier ${dossier.length} bytes)`);
}

handIn();
