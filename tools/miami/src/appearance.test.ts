/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Codex lane B ingest (appearance.json, transit.json, photo-register.json, photo-credits.json): shape, county-free,
 * reference-only photos, credits reproducible. Regenerate with tools/miami/py/codex_appearance.py.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';

const path = (n: string) => join(MIAMI_DATA_DIR, n);
const raw = (n: string) => readFileSync(path(n), 'utf8');
const json = (n: string) => JSON.parse(raw(n));
const FILES = ['appearance.json', 'transit.json', 'photo-register.json', 'photo-credits.json'];
const HEX = /^#[0-9A-F]{6}$/;

const appearance = json('appearance.json');
const transit = json('transit.json');
const register = json('photo-register.json');
const credits = json('photo-credits.json');

describe('codex lane B outputs', () => {
  it('carry no county-derived markers (public repo)', () => {
    for (const f of FILES) expect(raw(f), f).not.toMatch(/arcgis|miamidade|miami-dade\.gov|mdc\.|gis-mdc/i);
  });

  it('stay under 1.5 MB, with one generated date and sorted keys', () => {
    for (const f of FILES) {
      expect(statSync(path(f)).size, f).toBeLessThan(1.5 * 1024 * 1024);
      const o = json(f);
      expect(o.meta.generated, f).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Object.keys(o)).toEqual(Object.keys(sortKeys(o) as object));
      expect(JSON.stringify(o)).toBe(JSON.stringify(sortKeys(o)));
    }
  });
});

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
  }
  return v;
}

describe('photo register (reference only)', () => {
  const lms = Object.entries(register.landmarks) as [string, any][];
  const photos = lms.flatMap(([id, l]) => l.photos.map((p: any) => ({ ...p, landmark: id })));

  it('holds links, never image bytes', () => {
    expect(photos.length).toBeGreaterThan(300);
    for (const p of photos) {
      expect(p.url).toMatch(/^https:\/\//);
      expect(JSON.stringify(p)).not.toMatch(/data:image|base64/);
    }
    for (const [, l] of lms) for (const f of l.fallbacks) expect(f.linkOnly).toBe(true);
  });

  it('never claims a URL is verified, and flags NOAA tiles as not-a-photo', () => {
    for (const p of photos) {
      expect(p.quality.status).toBe('unverified');
      expect(Array.isArray(p.quality.flags)).toBe(true);
      if (p.kind === 'ortho-tile') {
        expect(p.quality.flags).toContain('not-a-photo');
        expect(p.usable).toBe(false);
      }
      if (p.quality.audit === 'visual-mismatch') expect(p.quality.flags).toContain('subject-mismatch');
    }
    expect(photos.filter((p) => !p.usable).length).toBeGreaterThan(0);
  });

  it('gives every landmark a coverage summary consistent with its photos', () => {
    for (const [id, l] of lms) {
      const c = l.coverage;
      const strong = l.photos.filter((p: any) => p.strong);
      expect(c.strong, id).toBe(strong.length);
      for (const v of Object.keys(c.views)) {
        expect(c.views[v], `${id} ${v}`).toBe(strong.filter((p: any) => p.view === v).length);
      }
      expect(typeof c.needsFallback).toBe('boolean');
      if (c.groundPhotos < 2) expect(c.needs).toContain('ground');
      if (c.needsFallback) expect(c.needs.length).toBeGreaterThan(0);
    }
    // Santander has no qualifying photo of the rising tower: it must be flagged, not hidden.
    expect(register.landmarks['santander-tower'].coverage.groundPhotos).toBe(0);
  });
});

describe('photo credits', () => {
  it('has author, licence and source for every usable licensed photo (CC BY and CC BY-SA included)', () => {
    const used = Object.values(register.landmarks as Record<string, any>).flatMap((l) => l.photos).filter((p: any) => p.usable && p.license);
    expect(used.length).toBeGreaterThan(300);
    for (const p of used) {
      const c = credits.credits[p.id];
      expect(c, p.url).toBeTruthy();
      expect(c.source).toBe(p.url);
      expect(c.license).toBe(p.license);
      if (c.attributionRequired) expect(c.author, p.url).toBeTruthy();
    }
    const licenses = new Set(Object.values(credits.credits as Record<string, any>).map((c) => c.license));
    expect(licenses.has('CC-BY-4.0') || licenses.has('CC-BY-2.0')).toBe(true);
    expect(licenses.has('CC-BY-SA-4.0')).toBe(true);
  });

  it('credits NAIP aerials as USDA public domain', () => {
    const naip = Object.values(credits.credits as Record<string, any>).filter((c) => /NAIP/.test(c.author ?? ''));
    expect(naip.length).toBeGreaterThan(0);
    for (const c of naip) expect(c.license).toBe('PD');
  });
});

describe('appearance', () => {
  it('has night looks with valid hex and the hero set', () => {
    const looks = Object.entries(appearance.nightLooks) as [string, any][];
    expect(looks.length).toBeGreaterThan(100);
    expect(looks.filter(([, l]) => l.hero).length).toBe(11);
    for (const [id, l] of looks) {
      for (const h of [l.crownHex, l.neonHex]) if (h) expect(h, id).toMatch(HEX);
    }
    expect(appearance.nightLooks['four-seasons'].crownHex).toBe('#F1EFE3');
    expect(appearance.coverage.nightLooksMissing.length).toBeLessThan(40) // landmarks.json grew by the 20 civic rows;
  });

  it('has all ten lifeguard stands with ground-sampled paint and the aerial hex kept separate', () => {
    const lg = appearance.lifeguards;
    expect(Object.keys(lg)).toHaveLength(10);
    for (const [id, l] of Object.entries(lg) as [string, any][]) {
      expect(l.wallHex, id).toMatch(HEX);
      expect(l.trimHex, id).toMatch(HEX);
      expect(l.confidence).toBeTruthy();
      expect(l.aerialRoofReflectanceHex).toMatch(HEX);
    }
    expect(lg['lifeguard-8th'].variant?.displayDate).toBeTruthy();
  });

  it('gives each shaft a fallback and says when its levels are unverified', () => {
    const s = appearance.shafts;
    expect(Object.keys(s).length).toBeGreaterThanOrEqual(13);
    for (const [id, v] of Object.entries(s) as [string, any][]) {
      expect(v.fallback.plan, id).toBeTruthy();
      expect(typeof v.levelsVerified).toBe('boolean');
      if (!v.levelsVerified) expect(v.setbackLevels).toEqual([]);
    }
    expect(s['santander-tower'].levelsVerified).toBe(false);
    expect(s['legacy-hotels-and-residences'].setbackLevels).toEqual(expect.arrayContaining([40, 45]));
  });

  it('records construction stage floors and status', () => {
    const st = appearance.constructionStages;
    expect(Object.keys(st)).toHaveLength(11);
    expect(st['legacy-hotels-and-residences']).toMatchObject({ framedFloor: 16, toppedOut: false, status: 'rising' });
    expect(st['cipriani'].toppedOut).toBe(true);
    expect(st['baccarat'].cladFloorRange).toEqual([32, 35]);
  });

  it('flags downtown-6th height as a duplicate of lofty-brickell', () => {
    const d = appearance.downtown6th;
    expect(d.verified).toBe(false);
    expect(d.duplicatesHeightOf).toContain('lofty-brickell');
    expect(d.flag).toBeTruthy();
  });
});

describe('transit', () => {
  const st = transit.stations as any[];
  it('has 23 stations ordered south to north, Brickell segment verified', () => {
    expect(st).toHaveLength(23);
    expect(st.map((s) => s.order)).toEqual(st.map((_, i) => i + 1));
    for (let i = 1; i < st.length; i++) expect(st[i].z).toBeLessThanOrEqual(st[i - 1].z);
    expect(transit.meta.orderMismatches).toEqual([]);
    expect(st.filter((s) => s.orderVerified)).toHaveLength(4);
    expect(st.filter((s) => s.line === 'metrorail')).toHaveLength(2);
  });

  it('has levels in metres, with county-document levels blanked and a line default instead', () => {
    for (const s of st) if (s.levelM !== null) expect(s.levelM).toBeGreaterThan(4);
    expect(st.filter((s) => s.levelM === null).length).toBe(transit.meta.levelsBlanked);
    expect(transit.defaults.levelM.metromover).toBeGreaterThan(5);
  });
});
