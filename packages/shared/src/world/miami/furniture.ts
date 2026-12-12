/**
 * Miami's street furniture recipes (#1340): which lamps, palms, sidewalk widths and café or shelter layout a street
 * gets, and the mapped bus stops, shelters and lamps that keep their real places. Built offline by
 * tools/miami/py/furniture.py into assets/miami/street-furniture.json (packet-local metres). The owner's rule
 * (AUD-13): data where it is mapped, per-class defaults everywhere else; it needn't be perfect.
 *
 * Pure lookups over the parsed table; nothing here loads it. Readers to come: streetlights #1440 (points, lampType),
 * small furniture #1442 (stops, sidewalk widths), palms #1445, Ocean Drive cafés #1449 (design controls), the
 * Washington, Collins, Lincoln Road and Beachwalk dressing (#1443, #1444, #1437/#1438, #1446) and signal poles #1441.
 * When one of them wires it into the game, the table ships through `pnpm assets` (tools/assets/src/miami/registry.ts).
 *
 * Ranges are [min, max] metres; null means not known (or none, for a lamp spacing on an unlit class), never 0.
 */

export type MiamiRange = readonly [number, number];
export type MiamiFurnitureBasis = 'published' | 'estimated';
export type MiamiCompassSide = 'west' | 'east' | 'north' | 'south';

export interface MiamiFurniturePoint {
  /** The source record id (`osm-node-<n>`). */
  readonly id: string;
  readonly kind: 'bus-stop' | 'bus-shelter' | 'street-lamp';
  readonly district: string;
  /** Packet-local metres (world = local + MIAMI_ORIGIN). */
  readonly x: number;
  readonly z: number;
  /** The nearest streets.json item within 15 m (the CSV's street name first), else null. */
  readonly streetId: string | null;
  /** Left or right of that street's digitised direction. */
  readonly side: 'left' | 'right' | null;
  readonly osm: string;
  readonly basis: 'published';
  readonly confidence: string;
}

export interface MiamiFurnitureSection {
  readonly id: string;
  readonly district: string;
  readonly street: string;
  readonly segment: string;
  /** The side of the street this typology dresses (Ocean Drive's two sidewalks), or null for both. */
  readonly side: MiamiCompassSide | null;
  readonly streetIds: readonly string[];
  readonly lampType: string;
  readonly lampSpacingM: MiamiRange | null;
  readonly lampHeightM: MiamiRange | null;
  readonly palmSpecies: string | null;
  readonly palmSpacingM: MiamiRange | null;
  readonly sidewalkWidthM: MiamiRange | null;
  /**
   * 'published' where a design control gives the sidewalk width (Ocean Drive east), 'derived' where we summed published
   * bands (Ocean Drive west: clear path + café band), else the section's basis.
   */
  readonly sidewalkBasis: MiamiFurnitureBasis | 'derived';
  readonly pedestrianClearM: number | null;
  readonly cafeBandM: number | null;
  /** Design controls applied to this section. */
  readonly controls: readonly string[];
  readonly cafeOrShelterLayout: string | null;
  readonly basis: MiamiFurnitureBasis;
  readonly confidence: string;
  readonly source: string;
  /** A photo URL for the build agents (research text, never shipped as an image). */
  readonly photoRef: string | null;
  readonly checked: string;
}

export interface MiamiDesignControl {
  readonly id: string;
  readonly street: string;
  readonly quantity: 'pedestrian-clear' | 'cafe-band' | 'east-sidewalk' | 'lighting';
  readonly valueM: number | null;
  readonly basis: 'published';
  readonly confidence: string;
  readonly source: string;
  readonly note: string;
}

export interface MiamiClassFurniture {
  readonly lampType: string;
  readonly lampSpacingM: MiamiRange | null;
  readonly lampHeightM: MiamiRange | null;
  readonly palmSpacingM: MiamiRange | null;
  readonly sidewalkWidthM: MiamiRange | null;
  /** A stop on a stretch with no mapped stop within this many metres; null adds none. */
  readonly shelterEveryM: number | null;
  readonly basis: 'estimate';
}

export interface MiamiStreetFurnitureTable {
  readonly meta: Readonly<Record<string, unknown>>;
  readonly points: readonly MiamiFurniturePoint[];
  readonly sections: readonly MiamiFurnitureSection[];
  readonly designControls: readonly MiamiDesignControl[];
  readonly classDefaults: Readonly<Record<string, MiamiClassFurniture>>;
}

/** What dresses one side of one street: a mapped section, or the default for the street's class. */
export type MiamiStreetFurniture =
  | { readonly source: 'section'; readonly section: MiamiFurnitureSection }
  | { readonly source: 'class'; readonly streetClass: string; readonly defaults: MiamiClassFurniture };

/** The class whose default stands in for a class the table has none for. */
export const MIAMI_FURNITURE_FALLBACK_CLASS = 'unknown';

/** Indexes a table's sections by street id once, for repeated `furnitureFor` calls. */
export class MiamiFurnitureIndex {
  private readonly byStreet = new Map<string, MiamiFurnitureSection[]>();

  constructor(readonly table: MiamiStreetFurnitureTable) {
    for (const s of table.sections) {
      for (const id of s.streetIds) {
        const list = this.byStreet.get(id);
        if (list) list.push(s);
        else this.byStreet.set(id, [s]);
      }
    }
  }

  /** Every section naming this street, in table order. */
  sectionsFor(streetId: string): readonly MiamiFurnitureSection[] {
    return this.byStreet.get(streetId) ?? [];
  }

  /**
   * The recipe for a street (its streets.json / road-graph id and class). With `side`, a section for that side or for
   * both sides wins; without it, the first section for the street. A street no section covers takes its class default
   * (or the `unknown` class's for a class the table doesn't list).
   */
  furnitureFor(street: { readonly id: string; readonly class: string }, side?: MiamiCompassSide): MiamiStreetFurniture {
    const sections = this.sectionsFor(street.id);
    const section = side === undefined ? sections[0] : sections.find((s) => s.side === side) ?? sections.find((s) => s.side === null);
    if (section) return { source: 'section', section };
    const known = street.class in this.table.classDefaults;
    const streetClass = known ? street.class : MIAMI_FURNITURE_FALLBACK_CLASS;
    const defaults = this.table.classDefaults[streetClass];
    if (!defaults) throw new Error(`Miami street furniture has no default for class ${street.class} or ${MIAMI_FURNITURE_FALLBACK_CLASS}`);
    return { source: 'class', streetClass, defaults };
  }
}

/** One-off lookup (builds the index each call; keep a MiamiFurnitureIndex for many). */
export function furnitureFor(
  table: MiamiStreetFurnitureTable,
  street: { readonly id: string; readonly class: string },
  side?: MiamiCompassSide,
): MiamiStreetFurniture {
  return new MiamiFurnitureIndex(table).furnitureFor(street, side);
}
