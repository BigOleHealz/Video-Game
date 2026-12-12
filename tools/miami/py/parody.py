"""Parody names for Miami's businesses (#1342; spec section 8 "Names": brands get parody names, public places keep real ones).

One parody module for every Miami business name:
  - landmarks.DECO_NAMES is the decided table for named landmarks and venues (the Clevelander -> The Brooklyner);
    `curated(real)` looks a real name up in it, ignoring case, accents and punctuation;
  - every other business gets `generated(seed, storefront, banned)`: a deterministic name from the word lists below,
    seeded by the place id. It never reads the real name, and it retries (seed + attempt) until no word, word pair or
    the whole name hashes to a real name in `banned` (the set places.py writes to places-name-hashes.json), so the
    no-real-name test can't fail on a coincidence.

`normalise` and `name_hash` are the one definition of how a name is compared; tools/miami/src/places.test.ts repeats
them (a test runs both over the same strings).
"""
from __future__ import annotations

import hashlib
import re
import unicodedata

from landmarks import DECO_NAMES

HASH_HEX = 16          # 64 bits of SHA-256 per name: plenty to compare ~30k names, a third of the file size
MIN_LEN = 4            # names shorter than this aren't hashed (initials, "Bar")


def normalise(s: str) -> str:
    """Lower case, accents and punctuation stripped, '&' read as 'and', single spaces."""
    s = unicodedata.normalize("NFKD", s.replace("&", " and "))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return s.strip()


def name_hash(s: str) -> str:
    return hashlib.sha256(normalise(s).encode("utf-8")).hexdigest()[:HASH_HEX]


def probes(name: str) -> list[str]:
    """What the no-real-name check hashes for a shipped name: every run of consecutive words (the whole name, each word,
    each pair, each three...), so a real name can't hide inside a longer one."""
    words = normalise(name).split()
    out = [" ".join(words[i:j]) for i in range(len(words)) for j in range(i + 1, len(words) + 1)]
    return [p for p in out if len(p) >= MIN_LEN]


ARTICLES = ("the ", "la ", "el ", "le ", "los ", "las ", "les ")


def real_variants(real: str, categories: set[str] = frozenset()) -> list[str]:
    """A real name as the hash list holds it: normalised, and again without a leading article ("The Orchid House" is
    also "orchid house") when that still identifies someone, so a game name can't carry it by dropping the article."""
    n = normalise(real)
    out = [n]
    for a in ARTICLES:
        if n.startswith(a) and identifying(n[len(a):], categories):
            out.append(n[len(a):])
    return out


# Words that say what a place is, never who it is. A real name made only of these (and STOP words) identifies nobody
# ("Cafe", "The Bar", "Hair Salon") and is left out of the hash list, so the generated names may use them.
GENERIC = {
    "cafe", "coffee", "bakery", "kitchen", "grill", "cocina", "trattoria", "bistro", "burger", "burgers", "bites", "express",
    "lounge", "tavern", "bar", "club", "room", "market", "grocer", "grocery", "mart", "corner", "store", "pharmacy", "drugs",
    "apothecary", "boutique", "maison", "jewelers", "gold", "gifts", "souvenirs", "surf", "swim", "rentals", "bank",
    "savings", "trust", "salon", "studio", "nails", "fitness", "gym", "hotel", "inn", "suites", "gallery", "galeria",
    "partners", "group", "services", "supply", "co", "company", "house", "shop", "deli", "taqueria", "pizzeria", "spa",
    "beach", "miami", "south", "taproom", "social", "atelier", "outfitters", "cantina", "rotisserie", "juice", "creamery",
    "provisions", "bodega", "fresh", "foods", "wellness", "barber", "barbershop", "jewelry", "fashion", "office", "llp", "llc",
    "ocean", "drive", "avenue", "street", "casa", "hotel", "restaurant",
}
# Public place names (neighbourhoods and streets keep their real names, spec section 8): a business named only after
# one ("Brickell") is identified by the place, not the other way round, so it isn't hashed.
PUBLIC_PLACES = {
    "brickell", "downtown", "south beach", "south pointe", "biscayne", "flagler", "collins", "lummus", "espanola",
    "bayfront", "riverwalk", "miami beach", "little havana", "wynwood", "edgewater", "overtown", "brickell key",
    "lincoln road", "ocean drive", "washington avenue", "biscayne bay", "miami river", "watson island", "fisher island",
}
STOP = {"the", "and", "of", "at", "de", "a", "y", "on", "in", "by"}


def identifying(real: str, categories: set[str] = frozenset()) -> bool:
    """Whether a real name says who a business is (and so is hashed), not only what it is. `categories` holds the
    normalised category labels of the extract ("car wash", "tea room"): a business named after its category is not
    identified by the label."""
    norm = normalise(real)
    words = norm.split()
    return len(norm) >= MIN_LEN and norm not in categories and norm not in PUBLIC_PLACES and any(w not in GENERIC and w not in STOP for w in words)


# Miami-flavoured words, none of them a brand ("Royal Palm" and "Compass" were dropped: both are real Miami brands): birds, fish, plants, the sea, Deco and the weather.
ADJ = [
    "Coral", "Azure", "Salt", "Sunlit", "Tidal", "Golden", "Pastel", "Neon", "Breezy", "Balmy", "Sandy", "Bright",
    "Silver", "Turquoise", "Lazy", "Blue", "Pink", "Saltwater", "Sunset", "Moonlit", "Tropic", "Seaside", "Deco",
    "Windward", "Leeward", "Easterly", "Starlit", "Sunny", "Bayside", "Shady", "Lucky", "Mellow", "Sweet", "Wild",
]
NOUN = [
    "Heron", "Pelican", "Mangrove", "Sandbar", "Lagoon", "Reef", "Breaker", "Seagrape", "Driftwood", "Sunray",
    "Hibiscus", "Manatee", "Egret", "Ibis", "Conch", "Tarpon", "Snapper", "Grouper", "Bonefish", "Gumbo Limbo",
    "Poinciana", "Sea Oat", "Jetty", "Cabana", "Veranda", "Terrazzo", "Porthole", "Lantern", "Palmetto", "Coconut",
    "Mango", "Papaya", "Starfish", "Seahorse", "Sandpiper", "Frigatebird", "Spoonbill", "Parrotfish", "Barracuda",
    "Sailfish", "Dolphin", "Stingray", "Tradewind", "Tide Pool", "Sea Turtle", "Cormorant", "Anhinga", "Gecko", "Iguana",
    "Key Lime", "Guava", "Tamarind", "Sapodilla", "Bougainvillea", "Jasmine", "Orchid", "Cypress", "Banyan",
    "Sea Fan", "Sand Dollar", "Moonfish", "Kingfish", "Flamingo", "Lighthouse", "Pier", "Boardwalk", "Sundial",
]
PLACE = ["Biscayne", "Brickell", "Flagler", "Lummus", "Espanola", "Bayfront", "Miami", "South Beach", "Collins", "Riverwalk"]

PATTERNS = {
    "cafe": ["{N} Café", "Café {N}", "{A} {N} Coffee", "{N} Bakery", "The {A} Cup", "{N} Creamery", "{A} Bean"],
    "restaurant": ["{A} {N} Kitchen", "Casa {N}", "{N} Grill", "{A} Cocina", "Trattoria {N}", "The {A} {N}", "{N} Bistro",
                   "{N} Rotisserie", "{P} {N} House"],
    "fast-food": ["{N} Burgers", "{A} Bites", "{N} Express", "{N} Deli", "{A} Taqueria", "{N} Pizzeria", "{N} Shack"],
    "bar": ["The {A} {N}", "{N} Lounge", "{N} Tavern", "{A} {N} Bar", "{N} Taproom", "The {N} Social"],
    "club": ["Club {N}", "The {N} Room", "{A} {N} Club", "{N} Social Club", "Club {A}"],
    "grocery": ["{N} Market", "{A} Grocer", "{P} Fresh Market", "{N} Provisions", "{A} {N} Foods"],
    "convenience": ["{N} Mart", "{A} Corner Store", "{N} Bodega", "{P} Quick Mart", "{N} Stop"],
    "pharmacy": ["{N} Pharmacy", "{A} Drugs", "{N} Apothecary", "{P} Pharmacy"],
    "fashion": ["{N} Boutique", "Maison {N}", "{A} Thread", "{N} Atelier", "{A} {N} Outfitters", "{N} & {M}"],
    "jewelry": ["{N} Jewelers", "{A} Gold", "{N} & {M} Jewelers", "{A} {N} Jewelry"],
    "souvenir": ["{N} Gifts", "{A} Souvenirs", "{P} Gifts", "{N} Trading Post"],
    "beach-shop": ["{N} Surf", "{A} Swim", "{N} Rentals", "{A} {N} Surf Shop", "{P} Beach Rentals"],
    "bank": ["{A} {N} Bank", "{N} Savings", "{P} {N} Trust", "Bank of {P} {N}"],
    "salon": ["{N} Salon", "Studio {N}", "{A} Nails", "{N} Spa", "{A} {N} Barbershop", "{N} Wellness"],
    "gym": ["{N} Fitness", "{A} Iron Gym", "{P} {N} Fitness", "{N} Studio"],
    "hotel-lobby": ["Hotel {N}", "The {N} Inn", "{A} {N} Hotel", "The {N} Suites", "{P} {N} Hotel"],
    "gallery": ["Galería {N}", "{N} Gallery", "{A} {N} Gallery", "{P} Arts {N}"],
    "office": ["{N} Partners", "{A} {N} Group", "{N} & {M} LLP", "{P} {N} Company", "{A} {N} Associates"],
    "service": ["{N} Services", "{A} {N} & Co.", "{N} Supply", "{P} {N} Services", "{A} {N} Shop"],
    "vacant": ["For Lease"],
}


def _pick(h: bytes, i: int, seq: list[str]) -> str:
    return seq[int.from_bytes(h[2 * i:2 * i + 2], "big") % len(seq)]


def generated(seed: str, storefront: str, banned: set[str], used: set[str] | None = None) -> str:
    """A deterministic parody name for a place, never matching a real name in `banned` (hashes). With `used` (the names
    already given out in the place's tile), a name is not repeated next door for the first 48 tries, and the result is
    added to it; callers keep the order fixed so the names are stable."""
    pats = PATTERNS[storefront]
    for attempt in range(96):
        h = hashlib.sha256(f"{seed}/{attempt}".encode()).digest()
        noun = _pick(h, 2, NOUN)
        other = _pick(h, 3, [n for n in NOUN if n != noun])
        name = _pick(h, 0, pats).format(A=_pick(h, 1, ADJ), N=noun, M=other, P=_pick(h, 4, PLACE))
        if any(name_hash(p) in banned for p in probes(name)):
            continue
        if used is not None:
            if name in used and attempt < 48:
                continue
            used.add(name)
        return name
    raise RuntimeError(f"parody: no clean name for {seed} after 96 tries")


_CURATED = {normalise(k): v for k, v in DECO_NAMES.items()}


def curated(real: str | None) -> str | None:
    """The decided parody for a named landmark or venue (landmarks.DECO_NAMES), or None."""
    return _CURATED.get(normalise(real)) if real else None
