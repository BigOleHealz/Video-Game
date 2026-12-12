/**
 * Builds the in-game credits list (packages/client/src/credits-data.json) from the repo's credit records:
 * CREDITS.md, assets/audio/CREDITS.md and assets/audio/sfx/CREDITS.md, plus the few third-party sources whose
 * records are not in a machine-readable shape (CREDITS_MANUAL below). `pnpm assets:credits` rewrites the file;
 * credits.test.ts fails when it is stale, so a new credit in CREDITS.md cannot be forgotten on the screen.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CreditEntry {
  title: string;
  author: string;
  license: string;
  url: string;
  note?: string;
}
export interface CreditGroup {
  id: string;
  title: string;
  blurb?: string;
  entries: CreditEntry[];
}
export interface CreditsData {
  groups: CreditGroup[];
}

const LICENSE_URLS: Record<string, string> = {
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  MIT: 'https://opensource.org/license/mit',
  'Apache-2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
};
export const licenseUrl = (license: string): string | undefined => LICENSE_URLS[license];

const URL_LINE = /^<?(https?:\/\/\S+?)>?[.,]?$/;
const LICENSE_HOSTS = /creativecommons\.org|polyhaven\.com\/license|opensource\.org/;

export function detectLicense(text: string): string | null {
  const head = text.split('\n').slice(0, 7).join(' ');
  if (/CC0|public domain|Creative Commons Zero/i.test(head) && !/CC BY|Attribution/i.test(head.replace(/attribution (is )?not required/gi, ''))) return 'CC0 1.0';
  if (/CC BY 3\.0|by\/3\.0|Attribution 3\.0/i.test(text)) return 'CC BY 3.0';
  if (/CC BY 4\.0|by\/4\.0|Attribution 4\.0|Creative Commons Attribution\b/i.test(text)) return 'CC BY 4.0';
  if (/CC0|public domain/i.test(text)) return 'CC0 1.0';
  return null;
}

function cleanAuthor(a: string): string {
  return a
    .replace(/\s+for Poly Haven$/, ' (Poly Haven)')
    .replace(/,?\s*(?:from )?Poly Haven$/, '')
    .replace(/\s+on Sketchfab$/, '')
    .replace(/\s*\(@[\w.]+\)\s*$/, '')
    .replace(/\.$/, '')
    .trim() || 'Poly Haven';
}

/** Model-style records: a `"Title" by Author` (or `Title from Poly Haven`) line followed within a few lines by its source URL. */
export function parseBlocks(lines: string[]): CreditEntry[] {
  const out: CreditEntry[] = [];
  const starts: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || /^(Source|Downloaded|Licensed|Released|Both|Based|Scan)\b/.test(line)) continue;
    if (!/ (by|from) /.test(line) || line.startsWith('|') || line.startsWith('-')) continue;
    for (let j = i + 1; j <= i + 4 && j < lines.length; j++) {
      const next = lines[j]!.trim();
      if (!next) continue;
      if (URL_LINE.test(next)) starts.push(i);
      break;
    }
  }
  starts.forEach((s, k) => {
    const end = starts[k + 1] ?? lines.length;
    const chunk = lines.slice(s, end);
    const first = chunk[0]!.trim();
    let title: string;
    let author: string;
    const quoted = /^"(.*)"\s+(?:by|from)\s+(.+)$/.exec(first);
    if (quoted) {
      title = quoted[1]!.replace(/\\"/g, '"');
      author = quoted[2]!;
    } else {
      const m = /^(.+?)\s+(?:by|from)\s+(.+)$/.exec(first);
      if (!m) return;
      title = m[1]!;
      author = m[2]!;
    }
    const url = chunk.map((l) => URL_LINE.exec(l.trim())?.[1]).find((u) => u && !LICENSE_HOSTS.test(u));
    const license = detectLicense(chunk.join('\n'));
    if (!url || !license) return;
    out.push({ title, author: cleanAuthor(author), license, url });
  });
  return out;
}

export function sections(md: string): { heading: string; lines: string[] }[] {
  const out: { heading: string; lines: string[] }[] = [];
  let cur: { heading: string; lines: string[] } | null = null;
  for (const line of md.split('\n')) {
    const m = /^##+ (.+)$/.exec(line);
    if (m) {
      cur = { heading: m[1]!.trim(), lines: [] };
      out.push(cur);
    } else cur?.lines.push(line);
  }
  return out;
}

const SOUND_HOSTS = /freesound\.org|opengameart\.org|kenney\.nl/;

/** Every linked recording in the audio records. The records are mostly CC0; a line that says CC BY (3.0 or 4.0) is credited under that. */
export function parseSounds(md: string): CreditEntry[] {
  const out = new Map<string, CreditEntry>();
  const text = md.replace(/\r/g, '');
  const rows = text.split('\n');
  // Paragraph-level licence: a paragraph or table row naming CC BY covers the links in it.
  for (const row of rows) {
    const links = [...row.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)].filter((m) => SOUND_HOSTS.test(m[2]!) && /\/\/[^/]+\/.+/.test(m[2]!));
    if (!links.length) continue;
    const rowLicense = /CC BY 3\.0|by\/3\.0/.test(row) ? 'CC BY 3.0' : /CC BY 4\.0|by\/4\.0/.test(row) ? 'CC BY 4.0' : 'CC0 1.0';
    const cells = row.startsWith('|') ? row.split('|').slice(1, -1).map((c) => c.trim()) : [];
    for (const m of links) {
      const raw = m[1]!;
      const url = m[2]!.replace(/\/$/, '/');
      const byText = /^(.*?)\s+by\s+(.+)$/.exec(raw);
      const person = /freesound\.org\/people\/([^/]+)\//.exec(url)?.[1];
      let title = raw;
      let author = '';
      if (byText) {
        title = byText[1]!;
        author = byText[2]!;
      } else if (cells.length === 2 && cells[1] && !cells[1].includes('[') && cells[1].length < 40) {
        author = cells[1];
      } else if (person) {
        author = person;
      }
      if (!author) author = authorFromUrl(url, row);
      const lic = rowLicense === 'CC0 1.0' && cells.length === 0 ? paragraphLicense(rows, row) : rowLicense;
      if (!out.has(url)) out.set(url, { title: title.replace(/[“”]/g, '"'), author, license: lic, url });
    }
  }
  return [...out.values()];
}

function paragraphLicense(rows: string[], row: string): string {
  const i = rows.indexOf(row);
  let s = i;
  while (s > 0 && rows[s - 1]!.trim()) s--;
  let e = i;
  while (e < rows.length - 1 && rows[e + 1]!.trim()) e++;
  const para = rows.slice(s, e + 1).join(' ');
  if (/CC BY 3\.0|by\/3\.0/.test(para)) return 'CC BY 3.0';
  if (/CC BY 4\.0|by\/4\.0/.test(para)) return 'CC BY 4.0';
  return 'CC0 1.0';
}

function authorFromUrl(url: string, row: string): string {
  const person = /freesound\.org\/people\/([^/]+)\//.exec(url)?.[1];
  if (person) return person;
  const m = /\bby ([A-Z][\w .]+)/.exec(row);
  return m?.[1]?.trim() ?? 'unknown';
}

/** Per-link fixes where the record's wording does not give the recordist (`Same recordings as...`, packs). */
const SOUND_FIXES: Record<string, Partial<CreditEntry>> = {
  'https://freesound.org/people/pyro13djt/packs/18677/': { author: 'pyro13djt' },
  'https://freesound.org/people/tonsil5/packs/23509/': { author: 'tonsil5' },
};

const ambientTable = (md: string): CreditEntry[] => {
  const out: CreditEntry[] = [];
  for (const m of md.matchAll(/^\|[^|\n]+\|\s*([A-Za-z]+\d{3}[A-Za-z]?)\s*\|\s*(https:\/\/ambientcg\.com\/view\?id=\S+?)\s*\|/gm)) {
    out.push({ title: m[1]!, author: 'ambientCG', license: 'CC0 1.0', url: m[2]! });
  }
  return out;
};

const AMBIENT_EXTRA = ['Marble021', 'Marble016', 'Tiles074', 'Wood066', 'Fabric026', 'Carpet016', 'Onyx015'];

/** What the records give in prose that no parser should guess at. */
export const CREDITS_MANUAL: Record<string, CreditEntry[]> = {
  models: [
    { title: 'Common Dolphin (animated)', author: 'kenchoo, from the mesh by CGreature (Modbuff)', license: 'CC BY 4.0', url: 'https://sketchfab.com/3d-models/common-dolphin-12c27d41204f4b92895e36072b0ba8a6' },
    { title: 'Sculpture: Young Centaur (Smiling Centaur)', author: 'Virtual Museums of Małopolska, Wawel Royal Castle collection', license: 'CC0 1.0', url: 'https://sketchfab.com/3d-models/sculpture-young-centaur-smiling-centaur-fd4e493639f84a6db992ed56d0be5ef4' },
    { title: 'Lifebuoy', author: 'Hank Kaamura (Poly Haven)', license: 'CC0 1.0', url: 'https://polyhaven.com/a/lifebuoy' },
    { title: 'Mid Century Lounge Chair', author: 'Kuutti Siitonen (Poly Haven)', license: 'CC0 1.0', url: 'https://polyhaven.com/a/mid_century_lounge_chair' },
    { title: 'Sofa 03', author: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com/a/sofa_03' },
    { title: 'Gallinera Chair', author: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com/a/gallinera_chair' },
    { title: 'Side Table Tall 01', author: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com/a/side_table_tall_01' },
    { title: 'Planter Box 02', author: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com/a/planter_box_02' },
    { title: 'Stone Fire Pit', author: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com/a/stone_fire_pit' },
    { title: 'Ceramic Vase 03', author: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com/a/ceramic_vase_03' },
    { title: 'Modern Coffee Table 02', author: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com/a/modern_coffee_table_02' },
    { title: 'Rigged T-Pose Human Male w 50 Face Blendshapes', author: 'Mike Alger (scan by Doob; optimization and rig by High Fidelity)', license: 'CC BY 4.0', url: 'https://sketchfab.com/3d-models/rigged-t-pose-human-male-w-50-face-blendshapes-cc7e4596bcd145208a6992c757854c07' },
    { title: 'Realistic Shark Hammer (base mesh)', author: 'WildMesh 3D Free', license: 'CC BY 4.0', url: 'https://skfb.ly/pvrpU' },
    { title: 'Common Dolphin (base mesh)', author: 'CGreature (Modbuff)', license: 'CC BY 4.0', url: 'https://sketchfab.com/3d-models/common-dolphin-26f38bee544346918d432cc54fe9678d' },
    { title: 'Rose bush (textures)', author: 'RosticOstafi', license: 'CC BY 4.0', url: 'https://sketchfab.com/3d-models/rose-bush-3f97dc47b0fd4b1382f169d2f1d3b309' },
  ],
  characters: [
    { title: 'Rocketbox Avatar Library (pedestrians, characters and their idle, walk, run and crouch animations)', author: 'Microsoft', license: 'MIT', url: 'https://github.com/microsoft/Microsoft-Rocketbox', note: 'Copyright (c) 2020 Microsoft.' },
    { title: 'CMU Graphics Lab Motion Capture Database (basketball, club dancing, party dancing, hostages)', author: 'Carnegie Mellon University', license: 'Free to use, with credit', url: 'http://mocap.cs.cmu.edu', note: 'Used through Bruce Hahne’s BVH conversion (cgspeed.com). The database asks that it be credited: “The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.”' },
    { title: 'Universal Animation Library (swimming, punches, hit reactions, sitting)', author: 'Quaternius', license: 'CC0 1.0', url: 'https://quaternius.itch.io/universal-animation-library' },
  ],
  software: [
    { title: 'three.js', author: 'mrdoob and the three.js authors', license: 'MIT', url: 'https://threejs.org' },
    { title: 'Rapier physics engine', author: 'Dimforge', license: 'Apache-2.0', url: 'https://rapier.rs' },
    { title: 'ws', author: 'Einar Otto Stangvik and contributors', license: 'MIT', url: 'https://github.com/websockets/ws' },
    { title: 'glTF Transform', author: 'Don McCurdy', license: 'MIT', url: 'https://gltf-transform.dev' },
    { title: 'Saira Semi Condensed (home screen type)', author: 'The Saira Project Authors (Omnibus-Type)', license: 'SIL Open Font License 1.1', url: 'https://fonts.google.com/specimen/Saira+Semi+Condensed' },
  ],
  icons: [
    { title: 'Weapon and gear icons (fist, rocket, grenade, molotov, time bomb, land mine, jetpack, parachute)', author: 'Lorc (game-icons.net)', license: 'CC BY 3.0', url: 'https://lorcblog.blogspot.com' },
    { title: 'Weapon and gear icons (bat, katana, uzi, sawed-off shotgun, missile launcher, flamethrower, mortar, drone, bomb, dog, jet, hang glider)', author: 'Delapouite (game-icons.net)', license: 'CC BY 3.0', url: 'https://delapouite.com' },
    { title: 'Weapon icons (glock, AK-47, machine gun, Winchester rifle)', author: 'Skoll (game-icons.net)', license: 'CC BY 3.0', url: 'https://game-icons.net' },
  ],
  music: [
    { title: 'Greatest Rhymes Ever', author: 'Big Ole Healz', license: 'Supplied by the artist', url: '' },
    { title: 'Alligator Chedda', author: 'Crawdaddy Healz', license: 'Supplied by the artist', url: '' },
    { title: 'Leaky Garbage Drip', author: 'TrashThug Healz x Yung Katsu', license: 'Supplied by the artist', url: '' },
    { title: 'Country Healy Trap', author: 'Healy', license: 'Supplied by the artist', url: '' },
    { title: 'Scoopin Dung (Poppin)', author: 'Trash Thug Healz', license: 'Supplied by the artist', url: '' },
    { title: 'Trojan Magnum Opus', author: 'Big Ole Healz', license: 'Supplied by the artist', url: '' },
    { title: 'Final Stand (home screen theme)', author: 'Big Ole Healz, made with Suno', license: 'Supplied by the artist', url: '' },
  ],
  mapData: [
    { title: 'Map data for Miami: building footprints (the islands too, with Key Biscayne and southern Virginia Key), streets, rail, parks, land use, bus stops, street lamps, waterfront paths, piers and marinas, island streets and their access, island parks and marinas, and the landmark footprint links and positions (South Beach additions, lifeguard stands and nightlife venues included)', author: '© OpenStreetMap contributors, via Overture Maps (2026-11-18.0) and the native OpenStreetMap extract of 2026-12-10', license: 'ODbL 1.0', url: 'https://www.openstreetmap.org/copyright' },
    { title: '2021 Miami-Dade ITD Lidar (building heights, ground levels, seawall crests, and the island building footprints traced from it where OpenStreetMap has none)', author: 'NOAA Office for Coastal Management (dataset 10338, InPort 76028)', license: 'CC0 1.0', url: 'https://www.fisheries.noaa.gov/inport/item/76028' },
    { title: '2023 orthophoto (Miami waterfront edge and marina traces, island landmark controls, planting density)', author: 'NOAA Office for Coastal Management', license: 'CC0 1.0', url: 'https://www.fisheries.noaa.gov/inport/item/71599' },
    { title: 'Continually Updated Shoreline Product (Miami shoreline and island outlines)', author: 'NOAA National Geodetic Survey', license: 'Public domain', url: 'https://www.fisheries.noaa.gov/inport/item/60812' },
    { title: '2021 bare-earth elevation model (Miami island ground summaries)', author: 'NOAA Office for Coastal Management', license: 'CC0 1.0', url: 'https://www.fisheries.noaa.gov/inport/item/76039' },
    { title: 'NAIP imagery (Key Biscayne landmark locator)', author: 'USDA Farm Production and Conservation Business Center', license: 'Public domain', url: 'https://www.fsa.usda.gov/programs-and-services/aerial-photography/imagery-programs/naip-imagery/' },
    { title: 'Miami shops, bars and restaurants (categories and positions only; names generated)', author: 'Overture Maps Foundation places, release 2026-11-18.0', license: 'CDLA Permissive 2.0', url: 'https://cdla.dev/permissive-2-0/' },
  ],
  sounds: [
    { title: 'Chrysler LHS tire squeal 04', author: 'audible-edge', license: 'CC0 1.0', url: 'https://freesound.org/people/audible-edge/sounds/71739/' },
    { title: 'Dull thud', author: 'Gregory Weir (gregoryweir)', license: 'Public domain', url: 'https://commons.wikimedia.org/wiki/File:Dull_thud.ogg' },
    { title: 'Helicopter Sounds', author: 'aquinn', license: 'CC0 1.0', url: 'https://opengameart.org/content/helicopter-sounds' },
  ],
};

const SECTION_SKIP = /^(Miami map data|animations\/|models\/characters|Pedestrians|Reef scans$|props\/casa|kit\/|Casino interior|materials \(ambientCG|Gulls|Shark-kill|Lounge chair|dolphin$|statue$|props\/garden\/rose-cards|Round 2|Weapons|Bullet|Footsteps|Vehicles and|tire-squeal|vehicle-person-hit)/;

export function buildCredits(root: string): CreditsData {
  const main = readFileSync(join(root, 'CREDITS.md'), 'utf8');
  const audioMain = readFileSync(join(root, 'assets/audio/CREDITS.md'), 'utf8');
  const audioSfx = readFileSync(join(root, 'assets/audio/sfx/CREDITS.md'), 'utf8');

  const models: CreditEntry[] = [];
  for (const sec of sections(main)) {
    if (SECTION_SKIP.test(sec.heading)) continue;
    models.push(...parseBlocks(sec.lines));
  }
  // Reef scans have one record per ### heading (parsed with the block parser too).
  const reef = sections(main).filter((s) => /^reef\//.test(s.heading));
  for (const sec of reef) models.push(...parseBlocks(sec.lines));
  models.push(...CREDITS_MANUAL.models!);
  // The same model can be credited under several records (two chandeliers, a urn): list each source once.
  const byUrl = new Map<string, CreditEntry>();
  for (const e of models) {
    const key = /[0-9a-f]{32}$/.exec(e.url)?.[0] ?? e.url;
    if (!byUrl.has(key)) byUrl.set(key, e);
  }

  const sounds = new Map<string, CreditEntry>();
  for (const e of [...parseSounds(main), ...parseSounds(audioMain), ...parseSounds(audioSfx), ...CREDITS_MANUAL.sounds!]) {
    const fixed = { ...e, ...(SOUND_FIXES[e.url] ?? {}) };
    if (!sounds.has(fixed.url)) sounds.set(fixed.url, fixed);
  }

  const materials = [...ambientTable(main), ...AMBIENT_EXTRA.map((id): CreditEntry => ({ title: id, author: 'ambientCG', license: 'CC0 1.0', url: `https://ambientcg.com/view?id=${id}` }))];
  const hdrUrl = 'https://polyhaven.com/a/music_hall_01';
  const hdr = [...byUrl.values()].find((e) => e.url === hdrUrl);
  if (hdr) {
    byUrl.delete(hdrUrl);
    hdr.title = 'Music Hall 01 (HDRI)';
    hdr.author = 'Sergej Majboroda (Poly Haven)';
  }
  const matUnique = new Map(materials.map((e) => [e.url, e]));

  const sortBy = (a: CreditEntry, b: CreditEntry): number => a.title.localeCompare(b.title);
  return {
    groups: [
      { id: 'models', title: '3D models', blurb: 'Vehicles, aircraft, props, animals and buildings, mostly from Sketchfab and Poly Haven. Models were resized, reduced and re-textured for the game.', entries: [...byUrl.values()].sort(sortBy) },
      { id: 'characters', title: 'Characters and animation', entries: CREDITS_MANUAL.characters! },
      { id: 'materials', title: 'Textures and lighting', entries: [...matUnique.values(), ...(hdr ? [hdr] : [])].sort(sortBy) },
      { id: 'sounds', title: 'Sound effects', blurb: 'Recordings from Freesound and OpenGameArt, trimmed, looped and mixed for the game.', entries: [...sounds.values()].sort(sortBy) },
      { id: 'music', title: 'Music', blurb: 'Played on the home screen, the car radio, at Club Lucero and at the Harbor Key beach club.', entries: CREDITS_MANUAL.music! },
      { id: 'icons', title: 'Icons', blurb: 'The holster selector’s weapon and gear icons, from game-icons.net.', entries: CREDITS_MANUAL.icons! },
      { id: 'map-data', title: 'Map data', blurb: 'The real Miami area is built from open map data.', entries: CREDITS_MANUAL.mapData! },
      { id: 'software', title: 'Software', entries: CREDITS_MANUAL.software! },
    ],
  };
}

export const CREDITS_JSON = resolve(dirname(fileURLToPath(import.meta.url)), '../../../packages/client/src/credits-data.json');
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const serialize = (data: CreditsData): string => `${JSON.stringify(data, null, 1)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const data = buildCredits(REPO_ROOT);
  writeFileSync(CREDITS_JSON, serialize(data));
  for (const g of data.groups) console.log(`${g.id}: ${g.entries.length}`);
}
