# Acadellion

> Dive deep into the Acadec curriculum—rarer facts score deeper.

Acadellion is a static Academic Decathlon practice game inspired by the ocean-descent
format of [Krillion](https://krillion.io) (built from the open-source
[Deep-Dive](https://github.com/Lionel-Messi-10/deep-dive) player). Each prompt gives you
25 seconds to answer; the rarer your correct answer, the deeper your dive and the more
points you bank.

- **7 prompts** per dive
- **25-second** countdown per prompt
- **1 point = 10 metres** of depth (a perfect dive is 700 points = 7,000 m)
- Pixel-ocean visuals, synthesized sound feedback, and a Study Review at the end

## Scoring tiers

| Tier | Points |
| --- | --- |
| One in an Acadellion | 100 |
| Deep Cut | 85 |
| Rare | 60 |
| Schooler | 30 |
| Too Clever | 15 |
| Plankton | 10 |
| Miss / Time Out | 0 |

Answers are matched forgivingly: input is lowercased, trimmed, stripped of punctuation
and leading articles ("a", "an", "the"), and matched against every answer's aliases.
Word order doesn't matter, and a single typo is corrected when the match is unambiguous
(for example "einstien" still finds "Albert Einstein").

## Files

```
index.html            the app shell
style.css             the pixel-ocean look
app.js                game logic, matching, audio, ocean scene, leaderboard
questions/manifest.json   section/subsection list for the start-screen dropdown
questions/_template.json  copy-me template for submitting new questions
questions/<section>/*.json   your question banks, one file per subsection
templates/*.csv       CSV templates to import into Google Sheets
Code.gs               Google Apps Script backend for the class leaderboard
Questions.gs          Google Apps Script backend that serves questions from a Sheet
guides/               local Power Guide PDFs (git-ignored, never committed)
```

The subsection split in `questions/manifest.json` follows the tables of contents of
the Power Guides in `guides/`. That folder only exists on your computer - `.gitignore`
keeps the copyrighted PDFs out of the repository.

## Run it locally

Browsers block `fetch()` of local JSON from `file://`, so serve the folder:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy on GitHub Pages

1. Push this repository to GitHub.
2. Open the repository's **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*.
4. Choose your branch (`main`) and the folder `/ (root)`, then **Save**.
5. GitHub publishes the site at `https://<username>.github.io/<repo>/`.

All fetches use relative paths (`./questions/...`), so the app works cleanly under a
subpath such as `/acadellion/`.

## Class leaderboard (Google Sheets + Apps Script)

The class score sheet lives at
[Acadellion Leaderboard](https://docs.google.com/spreadsheets/d/1nSDdVR59WAgKIRVUjqyx3h8XfF6w2pjUOO_NQicVxy0/edit?usp=sharing)
and is linked from the end screen of the site. The deployed Web App URL is already
set in `app.js` (`APPS_SCRIPT_URL`).

The leaderboard is optional. Without it, Acadellion still saves your run history to
`localStorage` and shows your personal best and recent runs.

### 1. Create the Sheet and deploy `Code.gs`

1. Create a new Google Sheet (any name, e.g. "Acadellion Leaderboard"). To start
   from the expected layout, import `templates/leaderboard.csv` into a tab named
   `Scores` (`Timestamp | Name | Subject | Score`).
2. In the Sheet: **Extensions → Apps Script**.
3. Delete the placeholder code, paste in `Code.gs`, and save.
4. Click **Deploy → New deployment**, choose type **Web app**, and set:
   - **Description:** Acadellion leaderboard (optional)
   - **Execute as:** *Me*
   - **Who has access:** *Anyone*
5. **Deploy**, authorize the script, and copy the **Web App URL**
   (it looks like `https://script.google.com/macros/s/…/exec`).

The script creates a `Scores` tab automatically with the columns
`Timestamp | Name | Subject | Score` the first time it runs.

### 2. Paste the URL into the app

Open `app.js` and fill in the constant at the top:

```js
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/…/exec";
```

That's it. The end screen will now show a **Class Leaderboard** with a name field,
a **Submit Score** button and a subject filter. Leave the constant empty (`""`) to hide
the leaderboard and stay fully local.

> Note: the app posts with the default `text/plain` content type and no custom headers.
> That keeps the request "simple", so Google Apps Script doesn't need to answer a CORS
> preflight. If you change the fetch to send `Content-Type: application/json`, submissions
> will start failing with CORS errors.

## Adding Acadec questions

The question bank starts empty - everything in it is yours. Questions are split by
section and subsection, one file per subsection:
`questions/<section>/<subsection>.json`, all listed in `questions/manifest.json`.
Each file looks like:

```json
{
  "subject": "The Biology of Animal Behavior",
  "section": "Science",
  "prompts": [
    {
      "prompt": "Name a moon of Saturn.",
      "answers": [
        { "text": "Titan", "aliases": ["Saturn VI"], "tier": "plankton" },
        { "text": "Hyperion", "aliases": [], "tier": "one-in-an-acadellion" }
      ]
    }
  ]
}
```

- `prompt` is what the student sees.
- `answers` is the answer pool. `text` is the canonical answer, `aliases` are other
  accepted forms (last name only, abbreviations, alternate spellings…).
- `tier` is one of `plankton`, `too-clever`, `schooler`, `rare`, `deep-cut`,
  `one-in-an-acadellion`. The tier decides the points for everyone who matches that answer.

### Submitting questions with the template

`questions/_template.json` is a copy-me starter: it is general on purpose (any
topic works, like the original Krillion prompts), and every tier is shown once.
Copy it, rename it, and edit the prompts.

`subject` and `section` are optional everywhere:

- At the **top of the file** they label the whole file (`"subject": "General"`).
- On a **single prompt** they label just that prompt, so general questions can live
  in any file and still show their label during play.

Keep at least **7 prompts** per subsection file so every dive can fill its 7 rounds.
To add a brand-new subsection, create its file and add an entry to
`questions/manifest.json`:

```json
{ "id": "art-art-fundamentals", "name": "Art Fundamentals", "section": "Art", "file": "./questions/art/art-fundamentals.json", "blurb": "Optional one-liner." }
```

`section` groups the entry in the start-screen dropdown. Entries without one are
listed on their own.

**Mixed Super Quiz** needs no file: it draws one random prompt from each section.

## Load questions from your own Google Sheet

Instead of editing JSON files you can keep every question in a Google Sheet and have
Acadellion read it directly.

1. Create a Google Sheet and add a tab named `Questions`, then import
   `templates/questions.csv` (File → Import) - it already lists every section and
   subsection. The columns are
   `Section | Subsection | Prompt | Answer | Aliases | Tier` - one row per accepted
   answer. Rows with the same Section, Subsection and Prompt are answers of the same
   prompt; separate aliases with `|` or `;`. Tier is `One in an Acadellion`,
   `Deep Cut`, `Rare`, `Schooler`, `Too Clever` or `Plankton`. Rows with no Prompt
   and no Answer are ignored, so the pre-filled template rows can stay as they are.
2. In the Sheet: **Extensions → Apps Script**, paste in `Questions.gs`, and save.
3. **Deploy → New deployment → Web app** with **Execute as: Me** and
   **Who has access: Anyone**; copy the Web App URL.
4. Open `app.js` and paste the URL into:

   ```js
   const QUESTIONS_SHEET_URL = "https://script.google.com/macros/s/…/exec";
   ```

That's it. With the constant set, the app ignores `questions/manifest.json` and builds
the subject dropdown from your sheet; it re-reads the sheet on every page load, so edits
appear without touching the repo. Leave the constant empty (`""`) to use the local
files again. (The leaderboard and the question bank can each use their own deployment,
or the same Sheet with a second Web App.)

## Credits

Game design inspired by Krillion. Built from the Deep-Dive HTML player
(MIT-spirited community project). Pixel font: VT323 by Peter Hull (SIL Open Font License),
with a monospace fallback. Sounds are synthesized in the browser with the Web Audio API.
