"""Master Episode Database for the Photorealistic Human Evolution 2.5D Video Factory.

Contains all 5 episodes x 6 historical eras (30 cinematic National Geographic-grade
photorealistic human-in-action prompts + HUD telemetry + procedural audio profiles).
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any, Dict, List

STYLE_SUFFIX = (
    ", ultra-photorealistic National Geographic documentary still, shot on ARRI Alexa 65, "
    "35mm cinema lens, dramatic natural lighting, crisp human facial expression and hands, "
    "rich skin and fabric textures, shallow depth of field, cinematic color grading, 8k UHD, "
    "no text, no watermark, no subtitles"
)

NEGATIVE_PROMPT = (
    "cartoon, anime, 3d render, plastic, toy, low poly, illustration, painting, blurry, "
    "deformed hands, extra fingers, distorted face, text, watermark, logo, border, frame, "
    "split screen, collage"
)

EPISODES: List[Dict[str, Any]] = [
    {
        "id": 1,
        "slug": "episode_01_drinking_water",
        "title": "The Evolution of Drinking Water",
        "short_title": "Evolution of Water",
        "metric_label": "WATER ACCESS & PURITY",
        "metric_unit": "%",
        "metric_decimals": 0,
        "accent_color": "#38bdf8",
        "eras": [
            {
                "era_index": 0,
                "year_start": -3000000,
                "year_end": -10000,
                "era_name": "PRE-STONE AGE",
                "tech_name": "NATURAL PUDDLE",
                "metric_start": 5,
                "metric_end": 15,
                "bar_start": 0.05,
                "bar_end": 0.15,
                "sfx_profile": "primal_rain",
                "motion": "push_in",
                "image_prompt": (
                    "Prehistoric early human kneeling beside a muddy rainwater puddle in a primal savanna during soft rain, "
                    "cupping murky brownish water with weathered bare hands to drink, wet leaves and mud, warm overcast golden hour light"
                ),
            },
            {
                "era_index": 1,
                "year_start": -10000,
                "year_end": -2500,
                "era_name": "STONE AGE",
                "tech_name": "CLAY POTTERY",
                "metric_start": 15,
                "metric_end": 32,
                "bar_start": 0.15,
                "bar_end": 0.32,
                "sfx_profile": "water_stream",
                "motion": "pan_right",
                "image_prompt": (
                    "Neolithic woman in woven linen kneeling beside a crystal-clear mountain river, scooping fresh sparkling water "
                    "into a handcrafted terracotta clay amphora pot, water droplets glistening in warm morning sunlight"
                ),
            },
            {
                "era_index": 2,
                "year_start": -2500,
                "year_end": 100,
                "era_name": "BRONZE AGE",
                "tech_name": "SHADUF & WELL",
                "metric_start": 32,
                "metric_end": 52,
                "bar_start": 0.32,
                "bar_end": 0.52,
                "sfx_profile": "bronze_wood",
                "motion": "push_in",
                "image_prompt": (
                    "Ancient Bronze Age Egyptian farmer operating a tall wooden counterweighted shaduf lever at a circular stone well, "
                    "pouring a splashing leather bucket of fresh water into a stone irrigation channel, sunlit Nile valley mudbrick village behind"
                ),
            },
            {
                "era_index": 3,
                "year_start": 100,
                "year_end": 1880,
                "era_name": "CLASSICAL ERA",
                "tech_name": "ROMAN AQUEDUCT",
                "metric_start": 52,
                "metric_end": 72,
                "bar_start": 0.52,
                "bar_end": 0.72,
                "sfx_profile": "classical_flow",
                "motion": "pan_left",
                "image_prompt": (
                    "Roman citizens in tunics filling bronze pitchers at a carved marble public fountain pouring fresh water, "
                    "towering multi-tiered stone Roman aqueduct arches spanning the sunny Mediterranean valley in the background"
                ),
            },
            {
                "era_index": 4,
                "year_start": 1880,
                "year_end": 2026,
                "era_name": "INDUSTRIAL ERA",
                "tech_name": "FILTRATION & PIPES",
                "metric_start": 72,
                "metric_end": 90,
                "bar_start": 0.72,
                "bar_end": 0.90,
                "sfx_profile": "industrial_steam",
                "motion": "push_in",
                "image_prompt": (
                    "Victorian waterworks engineer in leather apron turning a large brass valve on a gleaming copper and cast-iron "
                    "municipal water filtration pipe network, crystal-clear water pouring from a brass test tap into a glass flask, atmospheric industrial light"
                ),
            },
            {
                "era_index": 5,
                "year_start": 2026,
                "year_end": 2050,
                "era_name": "MODERN & FUTURE",
                "tech_name": "ATMOSPHERIC HARVESTER",
                "metric_start": 90,
                "metric_end": 100,
                "bar_start": 0.90,
                "bar_end": 1.00,
                "sfx_profile": "modern_synth",
                "motion": "orbit_lift",
                "image_prompt": (
                    "Modern scientist in sleek cleanroom attire holding a sparkling crystal glass of pure water beside a glowing "
                    "white glass solar atmospheric water harvesting tower condensing mist from desert air, bright cyan futuristic architecture"
                ),
            },
        ],
    },
    {
        "id": 2,
        "slug": "episode_02_hunting_projectiles",
        "title": "The Evolution of Hunting & Projectiles",
        "short_title": "Evolution of Hunting",
        "metric_label": "EFFECTIVE RANGE",
        "metric_unit": " m",
        "metric_decimals": 0,
        "accent_color": "#f97316",
        "eras": [
            {
                "era_index": 0,
                "year_start": -2500000,
                "year_end": -40000,
                "era_name": "PRE-STONE AGE",
                "tech_name": "THROWN STONE",
                "metric_start": 10,
                "metric_end": 25,
                "bar_start": 0.08,
                "bar_end": 0.16,
                "sfx_profile": "primal_wind",
                "motion": "push_in",
                "image_prompt": (
                    "Early prehistoric hunter crouched on rocky savanna grass, arm drawn back mid-throw with a heavy hand-shaped river stone, "
                    "intense focused eyes, dust kicking up, dramatic amber sunset across wild African plains"
                ),
            },
            {
                "era_index": 1,
                "year_start": -40000,
                "year_end": -8000,
                "era_name": "STONE AGE",
                "tech_name": "FLINT SPEAR & ATLATL",
                "metric_start": 25,
                "metric_end": 90,
                "bar_start": 0.16,
                "bar_end": 0.32,
                "sfx_profile": "primal_wind",
                "motion": "pan_right",
                "image_prompt": (
                    "Ice Age Paleolithic hunter wearing animal pelts aiming a long wooden spear tipped with sharp knapped flint "
                    "mounted on a carved antler atlatl thrower, snow-dusted pine valley and dramatic misty mountains behind"
                ),
            },
            {
                "era_index": 2,
                "year_start": -8000,
                "year_end": 1200,
                "era_name": "NEOLITHIC & BRONZE",
                "tech_name": "BOW & ARROW",
                "metric_start": 90,
                "metric_end": 250,
                "bar_start": 0.32,
                "bar_end": 0.50,
                "sfx_profile": "bronze_wood",
                "motion": "push_in",
                "image_prompt": (
                    "Ancient Bronze Age archer in sunlit forest clearing drawing a curved yew wooden bow to full tension with a feathered "
                    "bronze-tipped arrow, sunbeams piercing tall trees, razor sharp focus on bowstring and archer's eyes"
                ),
            },
            {
                "era_index": 3,
                "year_start": 1200,
                "year_end": 1860,
                "era_name": "MEDIEVAL ERA",
                "tech_name": "TREBUCHET & CROSSBOW",
                "metric_start": 250,
                "metric_end": 500,
                "bar_start": 0.50,
                "bar_end": 0.68,
                "sfx_profile": "classical_flow",
                "motion": "pan_left",
                "image_prompt": (
                    "Medieval siege engineers pulling release ropes on a massive timber counterweight trebuchet hurling a blazing projectile "
                    "into the sky across a misty green hillside toward a distant stone fortress, dramatic clouds and embers"
                ),
            },
            {
                "era_index": 4,
                "year_start": 1860,
                "year_end": 2026,
                "era_name": "INDUSTRIAL ERA",
                "tech_name": "RIFLED BARREL",
                "metric_start": 500,
                "metric_end": 2000,
                "bar_start": 0.68,
                "bar_end": 0.85,
                "sfx_profile": "industrial_steam",
                "motion": "push_in",
                "image_prompt": (
                    "19th-century marksman and master gunsmith in a historic test range inspecting a precision rifled steel and brass long-range barrel "
                    "mounted on a tripod with a crisp plume of smoke from a test shot, moody golden industrial twilight"
                ),
            },
            {
                "era_index": 5,
                "year_start": 2026,
                "year_end": 2050,
                "era_name": "MODERN & FUTURE",
                "tech_name": "AUTONOMOUS DRONE",
                "metric_start": 2000,
                "metric_end": 10000,
                "bar_start": 0.85,
                "bar_end": 1.00,
                "sfx_profile": "modern_synth",
                "motion": "orbit_lift",
                "image_prompt": (
                    "High-tech aerospace operator holding a glowing holographic telemetry tablet on a mountain ridge while a sleek carbon-fiber "
                    "autonomous quad-rotor drone with cyan LIDAR laser scanners hovers in the twilight sky above"
                ),
            },
        ],
    },
    {
        "id": 3,
        "slug": "episode_03_travel_transport",
        "title": "The Evolution of Travel & Transport",
        "short_title": "Evolution of Travel",
        "metric_label": "MAX SPEED",
        "metric_unit": " km/h",
        "metric_decimals": 0,
        "accent_color": "#a855f7",
        "eras": [
            {
                "era_index": 0,
                "year_start": -2000000,
                "year_end": -6000,
                "era_name": "PRE-STONE AGE",
                "tech_name": "ON FOOT",
                "metric_start": 5,
                "metric_end": 10,
                "bar_start": 0.06,
                "bar_end": 0.16,
                "sfx_profile": "primal_wind",
                "motion": "push_in",
                "image_prompt": (
                    "Small group of early human nomads walking barefoot along a rugged dirt ridge across vast untamed savanna grasslands "
                    "carrying wooden staffs, dramatic golden sunrise illuminating dusty footprints"
                ),
            },
            {
                "era_index": 1,
                "year_start": -6000,
                "year_end": -2000,
                "era_name": "STONE AGE",
                "tech_name": "DUGOUT CANOE",
                "metric_start": 10,
                "metric_end": 18,
                "bar_start": 0.16,
                "bar_end": 0.30,
                "sfx_profile": "water_stream",
                "motion": "pan_right",
                "image_prompt": (
                    "Two Neolithic paddlers gliding down a mirror-like emerald forest river in a hand-carved wooden dugout canoe, "
                    "wooden oars dipping into sparkling water with clean V-shaped ripples, misty morning sunbeams"
                ),
            },
            {
                "era_index": 2,
                "year_start": -2000,
                "year_end": 1500,
                "era_name": "BRONZE AGE",
                "tech_name": "SPOKED CHARIOT",
                "metric_start": 18,
                "metric_end": 40,
                "bar_start": 0.30,
                "bar_end": 0.48,
                "sfx_profile": "bronze_wood",
                "motion": "push_in",
                "image_prompt": (
                    "Ancient Bronze Age charioteer gripping leather reins aboard a fast two-wheeled bronze and wood spoked chariot "
                    "pulled by two galloping horses across a sunlit desert road, dramatic clouds of golden dust rising behind the spinning wheels"
                ),
            },
            {
                "era_index": 3,
                "year_start": 1500,
                "year_end": 1850,
                "era_name": "AGE OF SAIL",
                "tech_name": "CARAVEL SHIP",
                "metric_start": 40,
                "metric_end": 55,
                "bar_start": 0.48,
                "bar_end": 0.65,
                "sfx_profile": "classical_flow",
                "motion": "pan_left",
                "image_prompt": (
                    "Renaissance navigator standing on the wooden deck of a grand three-masted caravel sailing ship holding a brass astrolabe, "
                    "enormous white canvas sails billowing in ocean wind over deep blue rolling Atlantic waves and sea spray"
                ),
            },
            {
                "era_index": 4,
                "year_start": 1850,
                "year_end": 2026,
                "era_name": "INDUSTRIAL ERA",
                "tech_name": "STEAM LOCOMOTIVE",
                "metric_start": 55,
                "metric_end": 130,
                "bar_start": 0.65,
                "bar_end": 0.82,
                "sfx_profile": "industrial_steam",
                "motion": "push_in",
                "image_prompt": (
                    "19th-century black-and-brass steam locomotive roaring across a stone mountain viaduct with engineer leaning from the cab, "
                    "huge dramatic plumes of sunlit white steam billowing into crisp golden twilight air"
                ),
            },
            {
                "era_index": 5,
                "year_start": 2026,
                "year_end": 2050,
                "era_name": "MODERN & FUTURE",
                "tech_name": "MAGLEV & ROCKET",
                "metric_start": 600,
                "metric_end": 28000,
                "bar_start": 0.82,
                "bar_end": 1.00,
                "sfx_profile": "modern_synth",
                "motion": "orbit_lift",
                "image_prompt": (
                    "Futuristic spaceport at blue hour: a sleek aerodynamic silver maglev bullet train gliding silently along an elevated neon-lit track "
                    "while a gleaming white reusable orbital rocket ignites on the distant launchpad with brilliant fiery exhaust, awe-struck travelers watching"
                ),
            },
        ],
    },
    {
        "id": 4,
        "slug": "episode_04_food_cooking",
        "title": "The Evolution of Food & Cooking",
        "short_title": "Evolution of Food & Fire",
        "metric_label": "CALORIC EFFICIENCY",
        "metric_unit": "x",
        "metric_decimals": 1,
        "accent_color": "#22c55e",
        "eras": [
            {
                "era_index": 0,
                "year_start": -3000000,
                "year_end": -400000,
                "era_name": "PRE-STONE AGE",
                "tech_name": "WILD FORAGING",
                "metric_start": 1.0,
                "metric_end": 2.0,
                "bar_start": 0.06,
                "bar_end": 0.16,
                "sfx_profile": "primal_wind",
                "motion": "push_in",
                "image_prompt": (
                    "Early prehistoric human gathering ripe wild red berries, figs, and roots from lush sunlit forest bushes into cupped hands, "
                    "dappled emerald sunlight through ancient trees, rich natural documentary realism"
                ),
            },
            {
                "era_index": 1,
                "year_start": -400000,
                "year_end": -8000,
                "era_name": "STONE AGE",
                "tech_name": "OPEN CAMPFIRE",
                "metric_start": 2.0,
                "metric_end": 5.0,
                "bar_start": 0.16,
                "bar_end": 0.32,
                "sfx_profile": "primal_rain",
                "motion": "push_in",
                "image_prompt": (
                    "Stone Age family gathered around a crackling stone-ring campfire at dusk, turning a wooden roasting spit over bright orange flames, "
                    "glowing sparks and embers rising into the twilight sky, warm firelight illuminating faces"
                ),
            },
            {
                "era_index": 2,
                "year_start": -8000,
                "year_end": 1100,
                "era_name": "NEOLITHIC ERA",
                "tech_name": "EARLY AGRICULTURE",
                "metric_start": 5.0,
                "metric_end": 12.0,
                "bar_start": 0.32,
                "bar_end": 0.50,
                "sfx_profile": "bronze_wood",
                "motion": "pan_right",
                "image_prompt": (
                    "Early Neolithic farmers harvesting golden wheat with curved flint sickles beside a woman grinding grain on a stone quern "
                    "and baking fresh flatbread in a glowing dome clay oven, warm Mediterranean golden hour"
                ),
            },
            {
                "era_index": 3,
                "year_start": 1100,
                "year_end": 1900,
                "era_name": "MEDIEVAL ERA",
                "tech_name": "WINDMILL & IRON POT",
                "metric_start": 12.0,
                "metric_end": 22.0,
                "bar_start": 0.50,
                "bar_end": 0.68,
                "sfx_profile": "classical_flow",
                "motion": "pan_left",
                "image_prompt": (
                    "Medieval baker carrying sacks of freshly milled flour past a towering spinning wooden windmill toward a rustic stone hearth "
                    "where a bubbling cast-iron cauldron releases fragrant steam, golden countryside daylight"
                ),
            },
            {
                "era_index": 4,
                "year_start": 1900,
                "year_end": 2026,
                "era_name": "INDUSTRIAL ERA",
                "tech_name": "MECHANIZED HARVEST",
                "metric_start": 22.0,
                "metric_end": 36.0,
                "bar_start": 0.68,
                "bar_end": 0.85,
                "sfx_profile": "industrial_steam",
                "motion": "push_in",
                "image_prompt": (
                    "Mid-20th-century farmer driving a gleaming red steel tractor and combine harvester through an endless ocean of golden wheat "
                    "under dramatic sunlit clouds, kicking up bright chaff dust in crisp cinematic clarity"
                ),
            },
            {
                "era_index": 5,
                "year_start": 2026,
                "year_end": 2050,
                "era_name": "MODERN & FUTURE",
                "tech_name": "VERTICAL HYDROPONICS",
                "metric_start": 36.0,
                "metric_end": 50.0,
                "bar_start": 0.85,
                "bar_end": 1.00,
                "sfx_profile": "modern_synth",
                "motion": "orbit_lift",
                "image_prompt": (
                    "Modern agricultural scientist inspecting towering glass vertical hydroponic farm racks overflowing with lush emerald greens "
                    "bathed in glowing magenta and cyan LED grow lights with fine cooling mist in the air"
                ),
            },
        ],
    },
    {
        "id": 5,
        "slug": "episode_05_shelter_energy",
        "title": "The Evolution of Shelter & Energy",
        "short_title": "Evolution of Shelter & Energy",
        "metric_label": "ENERGY OUTPUT",
        "metric_unit": " kW",
        "metric_decimals": 1,
        "accent_color": "#eab308",
        "eras": [
            {
                "era_index": 0,
                "year_start": -2000000,
                "year_end": -15000,
                "era_name": "PRE-STONE AGE",
                "tech_name": "NATURAL CAVE",
                "metric_start": 0.1,
                "metric_end": 0.5,
                "bar_start": 0.05,
                "bar_end": 0.15,
                "sfx_profile": "primal_rain",
                "motion": "push_in",
                "image_prompt": (
                    "Prehistoric humans huddling safely inside a rugged natural rocky cave mouth beside a warm glowing ember hearth "
                    "while a heavy blue-grey rainstorm pours outside across the wild cliffs"
                ),
            },
            {
                "era_index": 1,
                "year_start": -15000,
                "year_end": -2500,
                "era_name": "STONE AGE",
                "tech_name": "MAMMOTH-BONE HUT",
                "metric_start": 0.5,
                "metric_end": 2.0,
                "bar_start": 0.15,
                "bar_end": 0.30,
                "sfx_profile": "primal_wind",
                "motion": "pan_right",
                "image_prompt": (
                    "Ice Age hunters tending a domed Paleolithic shelter constructed from giant curved ivory mammoth tusks and stitched animal hides "
                    "in a snowy tundra, gentle woodsmoke curling from the top vent into crisp twilight air"
                ),
            },
            {
                "era_index": 2,
                "year_start": -2500,
                "year_end": 1300,
                "era_name": "BRONZE AGE",
                "tech_name": "MUDBRICK & STONE",
                "metric_start": 2.0,
                "metric_end": 10.0,
                "bar_start": 0.30,
                "bar_end": 0.48,
                "sfx_profile": "bronze_wood",
                "motion": "push_in",
                "image_prompt": (
                    "Ancient Mesopotamian builders and families in a terraced sunlit mudbrick and carved stone courtyard house "
                    "with wooden rooftop ladders and warm flickering oil torches lighting the entrance at golden hour"
                ),
            },
            {
                "era_index": 3,
                "year_start": 1300,
                "year_end": 1920,
                "era_name": "MEDIEVAL ERA",
                "tech_name": "WATERWHEEL MILL",
                "metric_start": 10.0,
                "metric_end": 150.0,
                "bar_start": 0.48,
                "bar_end": 0.66,
                "sfx_profile": "water_stream",
                "motion": "pan_left",
                "image_prompt": (
                    "Medieval miller standing on a timber footbridge beside a half-timbered stone watermill as a giant wooden waterwheel "
                    "spins through a rushing sparkling river, spray catching warm afternoon sun"
                ),
            },
            {
                "era_index": 4,
                "year_start": 1920,
                "year_end": 2026,
                "era_name": "INDUSTRIAL ERA",
                "tech_name": "COAL POWER & GRID",
                "metric_start": 150.0,
                "metric_end": 50000.0,
                "bar_start": 0.66,
                "bar_end": 0.84,
                "sfx_profile": "industrial_steam",
                "motion": "push_in",
                "image_prompt": (
                    "Early 20th-century electrical engineer inspecting massive spinning copper generator turbines inside a towering red-brick power station, "
                    "high-voltage steel transmission towers and glowing city streetlights visible through huge arched windows at dusk"
                ),
            },
            {
                "era_index": 5,
                "year_start": 2026,
                "year_end": 2050,
                "era_name": "MODERN & FUTURE",
                "tech_name": "SOLAR & FUSION SMART CITY",
                "metric_start": 50000.0,
                "metric_end": 1000000.0,
                "bar_start": 0.84,
                "bar_end": 1.00,
                "sfx_profile": "modern_synth",
                "motion": "orbit_lift",
                "image_prompt": (
                    "Breathtaking futuristic green smart city at golden twilight: gleaming glass skyscrapers topped with angled solar arrays and sky gardens, "
                    "sleek white wind turbines on the bay, and a luminous clean cyan tokamak fusion dome glowing in the center with people walking along waterfront promenades"
                ),
            },
        ],
    },
]


def get_episode(episode_id: int) -> Dict[str, Any]:
    for ep in EPISODES:
        if ep["id"] == int(episode_id):
            return deepcopy(ep)
    raise ValueError(f"Unknown episode_id: {episode_id}. Valid IDs: {[e['id'] for e in EPISODES]}")
