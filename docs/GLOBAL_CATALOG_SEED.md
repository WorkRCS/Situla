# Global 1,000-title catalogue seed

This seed fills Situla's existing Movie, TV, Anime, Cartoon Movie and Cartoon TV collections. It does not introduce a new database collection.

| Collection | Eligible target |
|---|---:|
| Movies | 350 |
| TV series | 250 |
| Anime | 250 |
| Cartoon movies (Kids Mode) | 75 |
| Cartoon TV (Kids Mode) | 75 |
| **Total** | **1,000** |

Existing eligible records count toward these quotas. IDs and normalized title/year keys are checked across categories so repeated entries do not inflate the total.

## Content and years

The release/first-air window is 2020–2027. The seed also reserves at least 10 future-dated 2027 records in each of Movies, TV and Anime, plus at least 3 in each Cartoon collection. These are counted within the category quota where space remains; where an existing category is already full with older releases, they are added on top rather than replacing/deleting an existing record. A 2027 title with a future release date is stored as Upcoming where the collection schema supports that state. The filters exclude adult records, Indian-language or India-origin productions, war/war-politics genres, propaganda and military-extremist keywords, and unsupported genres. Preferred genres include romance, horror, science fiction, fantasy, mystery, thriller, comedy, drama, adventure, crime, action, animation and family.

Movie, TV and cartoon discovery and detail/artwork use TMDB. Anime discovery uses AniList and its matching MyAnimeList ID. Each stored record includes available titles, synopsis, genres, dates, ratings, source IDs/links and poster/backdrop artwork URLs. Movie cast/directors/writers and trailer URLs are included when supplied; TV and Cartoon TV include season/episode guides and stills when available. Anime uses the existing validated offline packs first, preserving their complete episode guides and stills.

Image URLs are stored as HTTPS references from the metadata providers. The seed does not download poster files or video streams.

## Configure

Copy .env.example to .env and set MongoDB plus one TMDB credential:

    MONGODB_URI=your_mongodb_connection_string
    MONGODB_DB_NAME=situla
    TMDB_API_KEY=your_tmdb_v3_api_key

Alternatively, set TMDB_READ_ACCESS_TOKEN to a TMDB v4 Read Access Token instead of TMDB_API_KEY. AniList does not require a key.

## Run

From the repository root:

    npm install
    npm run seed:global

Optional modes:

    node scripts/seed-global-catalog.js --dry-run
    node scripts/seed-global-catalog.js --strict
    node scripts/seed-global-catalog.js --refresh

The normal run saves validated records category by category, then writes data/global-catalog-seed-report.json. --dry-run never writes records. --strict makes the import all-or-nothing and writes nothing unless every quota is ready. --refresh bypasses previously cached API responses.

API responses are cached under data/.global-catalog-seed-cache/. The first discovery run makes many public metadata requests and cannot be promised to finish in seconds. Later runs reuse the cache and seek only categories still below target. The seed uses insert-only database writes; it does not update or delete existing Movie, TV, Anime or Cartoon documents.

If providers do not return enough qualifying titles, the report shows the category shortfall rather than inventing metadata. Re-run npm run seed:global after the provider catalogue has more entries or to continue using the cache.