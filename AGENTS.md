# AGENTS.md

Instructions for AI agents working in this repository. The owner is building an
Academic Decathlon practice game called Acadellion; the most common task is **writing
new questions**.

## What this repo is

A static web app (no build step) that plays a Krillion-style "deep dive" quiz:

- `index.html` / `style.css` / `app.js` - the app. `app.js` holds the game logic.
- `questions/manifest.json` - lists every section/subsection the start screen shows.
- `questions/<section>/<subsection>.json` - the question bank, one file per
  Power Guide subsection.
- `questions/_template.json` - the copy-me submission template.
- `Questions.gs` - optional Apps Script that serves the bank from a Google Sheet.
- `Code.gs` - optional Apps Script for the class leaderboard.
- `templates/*.csv` - CSV templates for importing into Google Sheets.
- `guides/` - local, copyrighted Power Guide PDFs. **Git-ignored. Never read, move,
  copy or commit this folder's contents.**

## Question file format

```json
{
  "subject": "Art Fundamentals",
  "section": "Art",
  "prompts": [
    {
      "prompt": "Name a moon of Saturn.",
      "answers": [
        { "text": "Titan", "aliases": ["Saturn VI"], "tier": "plankton" },
        { "text": "Enceladus", "aliases": [], "tier": "schooler" },
        { "text": "Mimas", "aliases": [], "tier": "rare" },
        { "text": "Iapetus", "aliases": [], "tier": "deep-cut" },
        { "text": "Hyperion", "aliases": [], "tier": "one-in-an-acadellion" },
        { "text": "Pan", "aliases": [], "tier": "too-clever" }
      ]
    }
  ]
}
```

- `prompts` is required. `subject` and `section` are optional labels; keep them on
  each file (they match the file's folder and the manifest entry).
- Each answer needs `text` and a `tier`. `aliases` is optional (default `[]`).
- A prompt with no valid answers is silently dropped by the app, so bad JSON shapes
  turn into missing questions - validate carefully.

### Tiers (only these six ids are valid)

| id | Display name | Points |
| --- | --- | --- |
| `one-in-an-acadellion` | One in an Acadellion | 100 |
| `deep-cut` | Deep Cut | 85 |
| `rare` | Rare | 60 |
| `schooler` | Schooler | 30 |
| `too-clever` | Too Clever | 15 |
| `plankton` | Plankton | 10 |

Rarer/more obscure correct answers get the higher tiers. A wrong or timed-out answer
scores 0 automatically - never add a "miss" answer.

## Rules for writing good questions

1. **One prompt, many valid answers.** The prompt must have several genuinely correct
   answers so the answer pool can span tiers. Do not write prompts that need two
   answers typed at once ("Name X and Y") or that have exactly one answer.
2. **Stock the whole column.** Each prompt should have answers at most tiers, from
   `plankton` (the obvious answer) up to `one-in-an-acadellion` (the obscure one).
3. **Aliases are for the same answer, not other answers.** Use them for last-name-only
   forms, abbreviations, alternate spellings ("Émile Durkheim" -> "Durkheim",
   "gross domestic product" -> "GDP"). Different facts get different answer entries
   with their own tier.
4. **Never give two answers the same `text` or alias.** Exact matches award the
   highest tier among all matching answers, so duplicates inflate scores.
5. **Matching is forgiving but limited.** Input is lowercased, trimmed, punctuation
   stripped, leading articles ("a", "an", "the") dropped, "&" turned into "and",
   apostrophes removed, and word order is ignored; a single typo is corrected when
   the match is unambiguous. Do not rely on punctuation, capitalization or exact
   spelling to tell answers apart.
6. **Be unambiguous and factually correct.** A student reading only the prompt must
   know what counts. Avoid trick questions, disputed facts, or prompts whose answer
   depends on the year.
7. **Keep answers short.** One to five words; students type them under a 25-second
   clock.
8. **At least 7 prompts per subsection file** so every 7-round dive can fill up.
   Prefer more (10-20) so dives vary between plays.
9. **Stay on topic.** A file holds the questions for its subsection; general
   knowledge prompts belong in a general subsection, not in a specific one.

## Where to put a question

1. Open `questions/manifest.json` and find the section/subsection that matches the
   topic (e.g. `Science` -> `The Biology of Animal Behavior`).
2. Append the prompt to that file's `prompts` array
   (e.g. `questions/science/the-biology-of-animal-behavior.json`).
3. If no subsection fits, add one: create `questions/<section>/<subsection>.json`
   from this template and add an entry to the manifest:

   ```json
   {
     "id": "science-migratory-behavior",
     "name": "Migratory Behavior",
     "section": "Science",
     "file": "./questions/science/migratory-behavior.json",
     "blurb": "Optional one-liner."
   }
   ```

   The `id` is the section slug plus the subsection slug, used in the URL hash-free
   dropdown, so keep it unique. `section` groups the entry in the dropdown.

## Verify your work

```sh
python3 -m json.tool questions/science/the-biology-of-animal-behavior.json > /dev/null
node --check app.js
python3 -m http.server 8000   # then open http://localhost:8000 and play a round
```

Play one full dive with your new subsection: answer each round and confirm the tier,
points and depth are what you intended, then check the Study Review at the end.

## Do not

- Do not edit `guides/`, commit PDFs, or paste large chunks of the guides into the
  repo - questions should be your own summaries.
- Do not change `app.js` scoring, tiers, timers or the ocean scene when the task is
  only to add questions.
- Do not reformat unrelated files, reorder the manifest, or rename existing entries.
- Do not commit. Leave changes in the working tree unless the owner asks for a commit.
