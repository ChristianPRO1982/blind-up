# BlindUp — Product Specification

## Overview

BlindUp is a **local application** used to host music quiz sessions. The [Python version](architecture_python.md) runs in the browser. The [Electron target](architecture_overview.md) uses its own desktop window and runs offline. The public website provides information, tutorials and downloads.

The game is based on a classic **blind test** but introduces additional rounds inspired by the board game **Time’s Up**.

BlindUp is designed for **single-host usage**:

* one person controls the game
* the audience listens and answers verbally
* there are **no connected players**

The application runs locally and uses a **local music library** provided by the user.

Blindtests may also be exchanged through portable files:

* blindtest JSON exports
* a JSON contract describing the format
* `song_list.tsv` exports for prompt-driven generation workflows

The host can also edit source audio tags directly from the application through a dedicated library panel.

---

# Core Concepts

## Song

A song is an audio file present in the user's music library.

Supported formats include common audio formats such as:

* MP3
* FLAC
* AAC
* M4A

Each song contains metadata extracted from audio tags:

* title
* artist
* album
* year
* genre

These tags may be edited later from the dedicated Audio Tag Editor panel.

Songs are identified internally using a **file hash**.

If a song cover is displayed in the UI, it must be accessible through a URL served by the application.

The browser must never receive a raw filesystem path as an image source.

---

## Blindtest

A blindtest is a collection of songs configured for gameplay.

A blindtest defines:

* the order of songs
* `La la la...` segments for each song
* optional metadata overrides
* gameplay parameters

Blindtests are stored in the application database.

Blindtests may also be exported to and imported from a portable JSON format.

If a blindtest uses a background image, that image must also be referenced through a backend-served URL.

---

## Song Configuration in a Blindtest

Each song inside a blindtest defines:

* `start_sec` — starting point of the `La la la...`
* `duration_sec` — `La la la...` duration
* optional metadata overrides
* an optional **custom hint**

Overrides allow modifying displayed metadata without altering the original library data.

Blindtest song slots may remain in place even if the source audio disappears from the library later.

In that case:

* the slot is preserved
* the blindtest keeps the last known source metadata
* the slot is marked as broken and must be repaired manually

Because blindtest overrides and source file tags are distinct concepts:

* the Audio Tag Editor panel modifies the source audio file tags
* the Blindtest Editor panel modifies only blindtest-specific overrides

---

# Game Modes

BlindUp supports two game modes.

## Blind Test Mode

Only the **first round** is played.

This mode corresponds to a classic blind test.

---

## BlindUp Mode

Three rounds are played using the same songs.

1. Classic round
2. Reverse round
3. Escalation round

Songs in rounds 2 and 3 are played in **random order**.

---

# Round 1 — Classic Blind Test

Songs are played in the order defined by the blindtest creator.

Gameplay:

1. Waiting panel
2. `La la la...` playback
3. Answer panel

`La la la...` behaviour:

* playback starts after a configurable delay
* the `La la la...` plays **once**
* the `La la la...` segment is defined by `start_sec` and `duration_sec`

Hints may appear during the `La la la...`.

---

# Round 2 — Reverse Round

Songs are played in **random order**.

`La la la...` behaviour:

* the same segment as round 1
* audio is **played in reverse**

Answer panel behaviour:

* the same `La la la...` segment is played **normally**
* the full song is not played

Hints:

* only the **custom hint** is allowed
* metadata hints are disabled

---

# Round 3 — Escalation Round

Songs are played in **random order**.

The `La la la...` is played using **progressive durations**.

Example preset:

```id="example_round3_steps"
0.5
1
1.5
2
3
4
5
```

The host can advance the `La la la...` duration manually.

A pause occurs between steps.

The pause duration is configurable.

---

## Round 3 Progression Modes

Two progression modes exist.

### Fixed Start

Each step starts from the same position.

Example:

```id="fixed_start_example"
start_sec = 60

0.5s → 60 → 60.5
1s   → 60 → 61
2s   → 60 → 62
```

---

### Continuous

Steps continue from the previous end position.

Example:

```id="continuous_example"
start_sec = 60

0.5s → 60 → 60.5
1s   → 60.5 → 61.5
2s   → 61.5 → 63.5
```

---

# Hints

Hints may appear progressively during a `La la la...`.

Possible hints:

* custom hint
* year
* genre
* album
* cover
* artist

Hint availability depends on the round:

| Round   | Hints            |
| ------- | ---------------- |
| Round 1 | All hints        |
| Round 2 | Custom hint only |
| Round 3 | No hints         |

Hints appear every **5 seconds** when enabled.

The host can toggle hint visibility during gameplay.

---

# Automatic Transitions

BlindUp supports an **Auto mode**.

When Auto is enabled:

* `La la la...` → answer transitions occur automatically
* answer → next song transitions occur automatically

Answer panels can display a countdown timer.

The timer duration is configurable.

---

# Host Controls

The host can control the game using keyboard shortcuts.

| Action                         | Keys                            |
| ------------------------------ | ------------------------------- |
| Play / Pause `La la la...`     | Space                           |
| Next panel                     | ArrowRight / ArrowDown          |
| Previous panel                 | ArrowLeft / ArrowUp / Backspace |
| Toggle hints                   | I / H                           |
| Toggle auto mode               | A                               |
| Next escalation step (round 3) | Enter / N / D                   |
| Exit / Close modal             | Escape / Q                      |

---

# Panels

The application contains several UI panels.

Main panels include:

* Home panel
* Library scan panel
* Blindtest editor panel
* Game player panel

Each panel focuses on a single task.

## Home Panel

The application opens on the **Home panel**.

The Home panel is the default entry point for normal usage.

It allows the host to:

* browse the full list of blindtests stored locally
* create a new blindtest
* open an existing blindtest in the editor
* open the Library scan panel

The blindtest list must:

* include all blindtests stored in the local database
* be ordered by `updated_at` descending
* show the most recently modified blindtest first

Opening a blindtest from the Home panel loads that specific blindtest in the editor.

The application must not automatically open the first blindtest on startup.

## Library Scan Panel

The Library scan panel is opened from the Home panel.

It allows the host to:

* view the configured library folder and choose it through a native dialog in Electron
* start a scan in that folder
* stop the current scan
* generate `song_list.tsv` at the root of the music library
* read the result summary after the scan finishes

The panel remains visible after the scan finishes.

The summary must show at minimum:

* number of new songs
* number of removed songs
* list of blindtests impacted by removed songs

---

# Library

The music library is located in a **user-defined folder**.

Example:

```id="library_example_path"
/users/moi/music/
```

The application scans this directory recursively.

The scan extracts:

* file hash
* metadata tags
* cover images

The scan can:

* add new songs
* remove missing songs

Manual edits are done inside the application.

---

# Error Handling

If an audio file cannot be played, the application displays:

```id="audio_error_text"
Schrouunntch
```

The host can skip the problematic song.

---

# Design Goals

BlindUp prioritizes:

* simple operation
* fast configuration
* reliable gameplay
* host-friendly controls

The application is intentionally designed to remain **lightweight and predictable**.
