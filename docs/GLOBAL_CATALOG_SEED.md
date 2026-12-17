# Global 1,000-title catalogue seed

This seed fills Situla's existing Movie, TV, Anime, Cartoon Movie and Cartoon TV collections. It does not create new database collections.

| Collection | Target |
|---|---:|
| Movies | 350 |
| TV series | 250 |
| Anime | 250 |
| Cartoon movies (Kids Mode) | 75 |
| Cartoon TV (Kids Mode) | 75 |
| **Total** | **1,000** |

The targets are quotas, not a guarantee that every source can supply every category in every run. Existing eligible records count toward the quotas. Duplicate provider IDs and normalized title/year keys are checked across categories so repeated entries do not inflate the total.

## Content and years

The release/first-air window is 2020–2027. The seed reserves at least 10 future-dated 2027 records in each of Movies, TV and Anime, plus at least 3 in each Cartoon collection, where the data sources provide suitable entries. Upcoming releases are not invented. The filters exclude adult titles, Indian-language or India-origin productions, war/war-politics genres, propaganda and military/extremist keywords, and unsupported genres. Preferred genres include romance, horror, science fiction, fantasy, mystery, thriller, comedy, drama, adventure, crime, action, animation and family.

## API-key-free mode (default)

You do **not** need a TMDB API key to run the seed.

With no TMDB credentials configured, the script:
- inserts eligible, validated Movie, TV and Anime records already bundled with Situla;
- uses the public AniList GraphQL endpoint for additional Anime discovery (no API key);
- skips TMDB-only live discovery for additional Movies, TV and Cartoon titles;
- prints the remaining category shortfalls in the final report rather than making up TMDB IDs, episode guides, artwork or descriptions.

This keyless mode is safe to run and useful for importing the bundled data, but it cannot promise to reach all 1,000 records. The Cartoon collections in particular depend on TMDB discovery unless suitable records already exist in the database.

If TMDB credentials are already configured, the seed also uses TMDB for live Movie/TV/Cartoon discovery and detail enrichment. Credentials are optional; do not add them just to run the keyless seed.

## Required database configuration

Only the database connection is required in `.env`:

    MONGODB_URI=your_mongodb_connection_string
    MONGODB_DB_NAME=situla

The script cannot connect to your MongoDB database without those two values. Keep the real `.env` file private and never commit it.

## Run

From the repository root:

    npm install
    npm run seed:global

Optional modes:

    node scripts/seed-global-catalog.js --dry-run
    node scripts/seed-global-catalog.js --strict
    node scripts/seed-global-catalog.js --refresh

The normal run saves validated records category by category, then writes `data/global-catalog-seed-report.json`. `--dry-run` never writes database records. `--strict` makes the import all-or-nothing and writes nothing unless all quotas are ready. `--refresh` bypasses previously cached API responses.

Public API responses are cached under `data/.global-catalog-seed-cache/`. The first AniList discovery run may take longer than a few seconds. Later runs reuse cached responses and seek only categories still below target. Database writes are insert-only: existing Movie, TV, Anime or Cartoon documents are never updated or deleted.

The final report lists inserted rows, totals, upcoming counts and category shortfalls. Re-running is safe and skips records already present.
