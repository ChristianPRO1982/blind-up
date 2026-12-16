# BlindUp — Database Schema Specification

This document describes the **Python version’s SQLite schema**. The executable schema and migrations live in [app/db.py](../../app/db.py). Electron starts with a new database and uses the [target storage design](../architecture_overview.md#stockage-et-échanges).

The database stores:

* the music library
* blindtests
* song configuration inside blindtests
* gameplay settings

The schema is intentionally simple and optimized for **local usage**.

---

# Entity Overview

```text id="entities_overview"
songs
blindtests
blindtest_tags
blindtest_tag_links
blindtest_songs
```

Relationships:

```text id="relationships_overview"
songs 1 ── n blindtest_songs
blindtests 1 ── n blindtest_songs
blindtests n ── n blindtest_tags
```

---

# Table: songs

Stores songs discovered in the music library.

```sql id="songs_table"
CREATE TABLE songs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_hash TEXT UNIQUE NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER,
    file_mtime_ns INTEGER,
    duration_sec REAL,

    title TEXT,
    artist TEXT,
    album TEXT,
    year INTEGER,
    genre TEXT,
    cover_path TEXT,

    created_at TEXT,
    updated_at TEXT
);
```

### Fields

| Field        | Description                    |
| ------------ | ------------------------------ |
| id           | internal identifier            |
| file_hash    | hash used to identify the file |
| file_path    | absolute path to audio file    |
| duration_sec | full song duration             |
| title        | current file tag snapshot      |
| artist       | current file tag snapshot      |
| album        | current file tag snapshot      |
| year         | current file tag snapshot      |
| genre        | current file tag snapshot      |
| cover_path   | optional backend-served cover path |
| created_at   | creation timestamp             |
| updated_at   | update timestamp               |

---

# Table: blindtests

Stores blindtest definitions.

```sql id="blindtests_table"
CREATE TABLE blindtests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    background_image TEXT,

    game_mode TEXT,

    pre_play_delay_sec REAL,

    auto_enabled_default INTEGER,
    hints_enabled_default INTEGER,

    answer_timer_enabled INTEGER,
    answer_duration_sec REAL,

    round3_step_durations TEXT,
    round3_step_gap_sec REAL,
    round3_progression_mode TEXT,

    created_at TEXT,
    updated_at TEXT
);
```

### Fields

| Field                   | Description               |
| ----------------------- | ------------------------- |
| title                   | blindtest name            |
| background_image        | backend-served image path |
| game_mode               | `blind_test` or `blindup` |
| pre_play_delay_sec      | delay before `La la la...`       |
| auto_enabled_default    | default auto mode         |
| hints_enabled_default   | default hints visibility  |
| answer_timer_enabled    | enable answer timer       |
| answer_duration_sec     | answer timer duration     |
| round3_step_durations   | comma separated list      |
| round3_step_gap_sec     | delay between steps       |
| round3_progression_mode | fixed_start or continuous |

### Blindtest Ordering

The Home panel uses `blindtests.updated_at` to sort blindtests by most recent modification first.

No additional ordering column is required for MVP.

---

# Table: blindtest_tags

Tags used to categorize blindtests.

```sql id="blindtest_tags_table"
CREATE TABLE blindtest_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL
);
```

Example tags:

```text id="tags_examples"
Disney
Scout
80s
Rock
```

---

# Table: blindtest_tag_links

Many-to-many relationship between blindtests and tags.

```sql id="blindtest_tag_links_table"
CREATE TABLE blindtest_tag_links (
    blindtest_id INTEGER,
    tag_id INTEGER,
    PRIMARY KEY (blindtest_id, tag_id)
);
```

---

# Table: blindtest_songs

Stores the configuration of songs inside a blindtest.

```sql id="blindtest_songs_table"
CREATE TABLE blindtest_songs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    blindtest_id INTEGER NOT NULL,
    song_id INTEGER,

    order_index INTEGER,

    slot_status TEXT,

    start_sec REAL,
    duration_sec REAL,

    source_title TEXT,
    source_artist TEXT,
    source_album TEXT,
    source_year INTEGER,
    source_genre TEXT,
    source_cover TEXT,

    override_title TEXT,
    override_artist TEXT,
    override_album TEXT,
    override_year INTEGER,
    override_genre TEXT,
    override_cover TEXT,

    custom_hint TEXT
);
```

### Fields

| Field         | Description                                  |
| ------------- | -------------------------------------------- |
| blindtest_id  | reference to blindtest                       |
| song_id       | reference to song, nullable when slot broken |
| order_index   | order used in round 1                        |
| slot_status   | `ok` or `missing`                            |
| start_sec     | `La la la...` start                                 |
| duration_sec  | `La la la...` duration                              |
| source_*      | last known library metadata snapshot         |
| override_*    | metadata overrides, including image URLs     |
| custom_hint   | optional hint                                |

### Image Path Rules

Any image-related field stored in the database must be usable directly by the browser.

This means:

* `songs.cover_path` must be a backend-served URL or app-relative HTTP path
* `blindtests.background_image` must be a backend-served URL or app-relative HTTP path
* `override_cover` and `source_cover` follow the same rule

Raw filesystem-only paths must not be stored as UI-facing values.

### Broken Slot Rules

A blindtest slot must survive even if its source song disappears from the library.

When a library song becomes unavailable:

* `songs` may remove the row
* `blindtest_songs` keeps the slot
* `song_id` becomes null
* `slot_status` becomes `missing`
* `source_*` keeps the last known metadata used for display and recovery

The goal is to preserve the blindtest structure without hiding that manual action is needed.

---

# Indexes

Indexes improve lookup performance.

```sql id="indexes_sql"
CREATE INDEX idx_song_hash ON songs(file_hash);
CREATE INDEX idx_song_path ON songs(file_path);

CREATE INDEX idx_blindtest_song_order
ON blindtest_songs(blindtest_id, order_index);
```

---

# Data Flow

Typical flow:

### Library scan

```text id="scan_flow"
filesystem → metadata extraction → songs table
```

### Blindtest creation

```text id="creation_flow"
songs + metadata snapshot → blindtest_songs
```

### Gameplay

```text id="gameplay_flow"
blindtest → blindtest_songs → songs or missing slot snapshot
```

---

# Constraints

The database enforces several constraints:

* `file_hash` must be unique
* blindtest songs may reference a valid song or preserve a missing slot
* blindtest tags must be unique

---

# Future Extensions

Possible schema extensions:

* playlists
* statistics
* scoring system
* multiplayer support

These features are **not required** in the current version.

---
