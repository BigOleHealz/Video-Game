import { describe, expect, it } from 'vitest';
import { creditMatches } from './credits';
import data from './credits-data.json';

const tank = { title: 'Simple Tank', author: 'Haider Al_Asady', license: 'CC BY 4.0', url: 'https://sketchfab.com/x' };

describe('credits search', () => {
  it('matches every typed word against title, author and licence', () => {
    expect(creditMatches(tank, '')).toBe(true);
    expect(creditMatches(tank, 'tank')).toBe(true);
    expect(creditMatches(tank, 'haider cc by')).toBe(true);
    expect(creditMatches(tank, 'tank boat')).toBe(false);
  });

  it('has the generated data the screen shows', () => {
    expect(data.groups.map((g) => g.id)).toEqual(['models', 'characters', 'materials', 'sounds', 'music', 'icons', 'map-data', 'software']);
    expect(data.groups.every((g) => g.entries.length > 0)).toBe(true);
  });
});
