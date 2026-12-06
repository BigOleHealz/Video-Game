/**
 * Where Mangrove Key's wading birds feed (shared/birds.ts egret and heron flocks, the same birds as Sawgrass Island's):
 * five shallow edges round the key, each five spots a bird stands in (x, z, and the bed's height there, y), 6 to 30 cm
 * of water. Egrets along the east creek's north mouth (in sight of the overlook), the east shore and the south tail; a
 * heron at the west inlet's mouth and one at the creek's south mouth.
 *
 * Picked once from the key's bed (mangrove-key.ts mangroveGroundAt): clear of the trees' roots, 7 m from every trail
 * (the wade included), 10 m from the gators' banks and out of their waters, and written down here so nothing works the
 * bed out at load. A test checks every spot still stands in wading water if the key changes.
 */
export const MANGROVE_BIRD_SPOTS: readonly { heron: boolean; spots: readonly (readonly [number, number, number])[] }[] = [
  { heron: false, spots: [[1847, -347, -1.186], [1823, -352, -0.963], [1836, -350, -1.153], [1841, -347, -0.975], [1831, -351, -1.093]] },
  { heron: true, spots: [[1702, -380, -1.163], [1697, -404, -0.986], [1691, -390, -1.152], [1693, -398, -1.108], [1695, -384, -1.179]] },
  { heron: false, spots: [[1852, -299, -1.16], [1842, -278, -1.042], [1848, -287, -1.066], [1851, -293, -1.154], [1846, -282, -1.157]] },
  { heron: true, spots: [[1849, -401, -1.186], [1846, -417, -1.16], [1838, -394, -0.965], [1847, -408, -0.985], [1845, -396, -1.179]] },
  { heron: false, spots: [[1797, -536, -1.008], [1773, -534, -0.977], [1784, -539, -1.09], [1791, -541, -1.132], [1778, -537, -1.088]] },
];
