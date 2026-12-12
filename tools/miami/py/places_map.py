"""Overture place categories -> our storefront types (#1342, docs/MIAMI-ISLAND.md section 8).

`storefront_of(basic, primary, root)` reads, in order:
  1. NOT_STOREFRONT: places that are not a business in a building (beaches, parks, ATMs, parking, bridges), civic and
     public places (they keep real names and come from civic.json/landmarks.json, #1346), and homes. These never
     become a storefront: the build counts them by reason in meta.counts.notStorefront;
  2. PRIMARY: the release's specific `taxonomy.primary` (jewelry_store, swimwear_store, bank...), where it picks a
     better type than the broad category;
  3. BASIC: Overture's `basic_category` (the release's 241 broad categories);
  4. ROOT: the first word of `taxonomy.hierarchy`, for a basic category this table doesn't list;
  5. otherwise 'service'.
The build lists, in meta.counts, every category that reached 'service' through ROOT or the default (serviceByRoot,
defaultedToService), so the broad mappings are visible.

Generic non-food retail (electronics, hardware, books, malls) has no type of its own in the ticket's list and maps to
'service'; #1356 can split it when the storefront pieces want a 'shop' look.
"""
from __future__ import annotations

STOREFRONTS = (
    "cafe", "restaurant", "fast-food", "bar", "club", "grocery", "convenience", "pharmacy", "fashion", "jewelry",
    "souvenir", "beach-shop", "bank", "salon", "gym", "hotel-lobby", "gallery", "office", "service", "vacant",
)

# taxonomy.primary -> storefront (checked first)
PRIMARY = {
    # fashion_and_apparel_store
    "jewelry_store": "jewelry", "watch_store": "jewelry", "gemstone_and_mineral_store": "jewelry",
    "swimwear_store": "beach-shop", "surf_store": "beach-shop", "dive_store": "beach-shop", "skate_store": "beach-shop",
    "sunglasses_store": "beach-shop",
    # gifts
    "souvenir_store": "souvenir", "gift_shop": "souvenir", "flowers_and_gifts_store": "souvenir", "florist": "service",
    # food stores
    "liquor_store": "convenience", "beer_wine_spirits_store": "convenience", "tobacco_shop": "convenience",
    "vitamin_and_supplement_store": "pharmacy", "smoke_and_vape_store": "convenience",
    # casual eateries
    "bakery": "cafe", "ice_cream_shop": "cafe", "gelato_shop": "cafe", "frozen_yogurt_shop": "cafe", "dessert_shop": "cafe",
    "donut_shop": "cafe", "bagel_shop": "cafe", "candy_store": "souvenir",
    "sandwich_shop": "fast-food", "delicatessen": "fast-food", "pizza_restaurant": "restaurant",
    "burger_restaurant": "fast-food", "hot_dog_restaurant": "fast-food", "chicken_restaurant": "fast-food",
    "taco_restaurant": "fast-food", "tapas_bar": "bar", "gastropub": "bar", "wine_bar": "bar", "cocktail_bar": "bar",
    "sports_bar": "bar", "pub": "bar", "beer_bar": "bar", "hookah_bar": "bar",
    # banks and money
    "bank": "bank", "credit_union": "bank", "money_transfer_service": "bank", "currency_exchange": "bank",
    "check_cashing_service": "bank",
    # rentals at the beach
    "boat_rental_and_training": "beach-shop", "boat_hire_service": "beach-shop", "bike_rental": "beach-shop",
    "jet_skis_rental": "beach-shop", "scooter_rental": "beach-shop", "sport_equipment_rental": "beach-shop",
    "canoe_and_kayak_hire_service": "beach-shop", "paddleboard_rental": "beach-shop", "beach_equipment_rental": "beach-shop",
    "boat_tour": "beach-shop",
    # personal care
    "tattoo_and_piercing": "salon", "tattoo": "salon", "life_coach": "office",
    # personal care stores sell cosmetics
    "beauty_supply_store": "pharmacy", "cosmetics_and_fragrance_store": "pharmacy", "hair_supply_store": "pharmacy",
    # tourism
    "visitor_center": "souvenir", "luggage_storage": "service",
}

# basic_category -> reason it is not a storefront (checked before BASIC)
NOT_STOREFRONT = {
    # outdoors, water and things that are not a business in a building
    **{k: "outdoor" for k in (
        "beach", "park", "dog_park", "sport_field", "sport_court", "golf_course", "playground", "recreational_trail_or_path",
        "skate_park", "national_park", "swimming_pool", "marina", "bridge", "river", "lake", "island", "garden", "pier",
        "waterfall", "geographic_entities", "building", "campground", "rv_park", "farm", "public_fountain",
        "public_plaza", "public_restroom", "sculpture_statue", "monument", "historic_site", "lighthouse", "castle",
        "fairgrounds", "festival_venue", "food_truck_stand",
    )},
    # infrastructure: parking, transit, fuel and cash machines
    **{k: "infrastructure" for k in (
        "atm", "parking", "parking_lot", "parking_garage", "ev_charging_station", "train_station",
        "public_transit_facility_or_service", "airport", "air_transport_facility_or_service", "ferry_service",
        "public_utility", "electric_utility_provider", "water_utility_provider", "natural_gas_utility_provider",
    )},
    # civic and public places: they keep their real names, from civic.json and landmarks.json (#1346)
    **{k: "civic" for k in (
        "government_office", "government_department", "courthouse", "police_station", "fire_station", "embassy",
        "community_and_government", "community_center", "civic_organization", "social_or_community_service",
        "political_organization", "youth_organization", "labor_union", "military_site", "military_base", "jail_or_prison",
        "college_university", "place_of_learning", "education", "educational_facility", "campus_building", "library",
        "elementary_school", "middle_school", "high_school", "preschool", "school_district_office", "education_office",
        "christian_place_of_worship", "jewish_place_of_worship", "muslim_place_of_worship", "buddhist_place_of_worship",
        "place_of_worship", "religious_organization", "cultural_center", "hospital", "emergency_department", "museum",
        "stadium_arena", "zoo", "amusement_park", "animal_attraction", "amusement_attraction", "research_institute",
    )},
    # homes: condominium towers, apartments and holiday lets are not shops
    **{k: "residential" for k in ("condominium", "apartment", "senior_living_facility", "private_lodging")},
}

# basic_category -> storefront
BASIC = {
    # food and drink
    "restaurant": "restaurant", "casual_eatery": "restaurant", "food_and_drink": "restaurant", "food_service": "restaurant",
    "food_court": "fast-food", "fast_food_restaurant": "fast-food",
    "cafe": "cafe", "coffee_shop": "cafe", "smoothie_juice_bar": "cafe", "non_alcoholic_beverage_venue": "cafe",
    "bar": "bar", "lounge": "bar", "alcoholic_beverage_venue": "bar", "brewery": "bar", "winery": "bar", "distillery": "bar",
    "social_club": "bar",
    "dance_club": "club", "nightlife_venue": "club", "adult_entertainment_venue": "club", "music_venue": "club",
    "comedy_club": "club",
    # shops
    "fashion_and_apparel_store": "fashion", "personal_care_and_beauty_store": "pharmacy",
    "food_and_beverage_store": "grocery", "market": "grocery", "farmers_market": "grocery", "warehouse_club_store": "grocery",
    "convenience_store": "convenience", "discount_store": "convenience", "kiosk": "convenience",
    "pharmacy_and_drug_store": "pharmacy",
    "flowers_and_gifts_store": "souvenir", "sporting_goods_store": "beach-shop",
    "art_gallery": "gallery", "arts_and_crafts_space": "gallery",
    # money
    "bank_or_credit_union": "bank",
    # personal care and fitness
    "personal_or_beauty_service": "salon", "wellness_service": "salon",
    "gym": "gym", "fitness_studio": "gym", "sport_or_fitness_facility": "gym", "sport_or_recreation_club": "gym",
    "sports_and_recreation": "gym",
    # rentals and lodging
    "recreational_equipment_rental": "beach-shop",
    "hotel": "hotel-lobby", "resort": "hotel-lobby", "lodging": "hotel-lobby", "bed_and_breakfast": "hotel-lobby",
    # offices
    **{k: "office" for k in (
        "real_estate_service", "financial_service", "professional_service", "attorney_or_law_firm", "legal_service",
        "corporate_or_business_office", "media_service", "design_service", "technical_service", "b2b_service",
        "b2b_office_and_professional_service", "b2b_science_and_technology_service", "b2b_energy_and_utility_service",
        "b2b_industrial_and_machine_service", "b2b_transportation_and_storage_service", "building_or_construction_service",
        "event_or_party_service", "telecommunications_service", "security_service", "manufacturer",
        "supplier_or_distributor", "wholesaler", "travel_service", "radio_station", "television_station",
        "environmental_or_ecological_service", "agricultural_service", "industrial_facility_or_service",
        "housing_or_property_service", "services_and_business", "sport_league", "sport_team", "specialty_school",
        "educational_service", "tutoring_service", "class_venue",
    )},
}

# taxonomy.hierarchy[0] -> storefront, for a basic category nobody listed
ROOT = {
    "food_and_drink": "restaurant", "shopping": "service", "services_and_business": "office", "lodging": "hotel-lobby",
    "lifestyle_services": "salon", "health_care": "service", "sports_and_recreation": "gym",
    "arts_and_entertainment": "service", "travel_and_transportation": "service",
}


def storefront_of(basic: str | None, primary: str | None, root: str | None) -> tuple[str | None, str | None, str]:
    """(storefront, notStorefront reason, route: 'primary' | 'basic' | 'root' | 'default' | 'not'). Exactly one of the
    first two is set."""
    if basic in NOT_STOREFRONT:
        return None, NOT_STOREFRONT[basic], "not"
    if primary in PRIMARY:
        return PRIMARY[primary], None, "primary"
    if basic in BASIC:
        return BASIC[basic], None, "basic"
    if root in ROOT:
        return ROOT[root], None, "root"
    return "service", None, "default"
