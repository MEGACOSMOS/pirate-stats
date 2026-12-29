# Pirate Stats

**Statistics for every movie and series you've watched on Stremio and Nuvio — from either app, or from both together.**

👉 **[piratestats.stream](https://piratestats.stream)** · [see the example](https://piratestats.stream/?exemplo&lang=en)

![The Pirate Stats dashboard](docs/dashboard.jpg)

[Stremio](https://www.stremio.com) and [Nuvio](https://nuvio.tv) both keep a history of everything you watch, but
neither shows you anything about it. Pirate Stats reads that history (with your permission) — from your Stremio
account, your Nuvio account, or both at once — adds the details of each title, and shows you how many movies and how
many episodes you've watched, how many hours you've spent on them, which genres, decades, directors and actors you
like most, and on which days and at what times you watch.

## Stremio, Nuvio, or both

Sign in with the app you use. If you use both, sign in with both: the dashboard joins the two histories into one.

| | Stremio | Nuvio |
|---|---|---|
| **Sign in** | A 4-letter code you confirm on Stremio's official page, or email and password | A 6-character code you confirm at [nuvio.tv/link](https://nuvio.tv/link), or email and password |
| **Profiles** | One history per account | You pick a profile (profiles with a PIN ask for it); **Switch profile** changes it |
| **The dashboard** | ✓ | ✓ |
| **Actual playback time and rewatches** | ✓ | — Nuvio doesn't record them |
| **Statistics inside the app** | ✓ The add-on adds them to Stremio's home screen | ✓ The add-on adds them to Nuvio's home screen |

**Both together** — once you're in with one app, click **Add my Nuvio account** (or **Add my Stremio account**)
above the numbers. A movie or series that's in both counts once, and a switch (**Stremio + Nuvio** / **Stremio** / **Nuvio**)
shows the two together or one at a time. The **Watched on both** tile says how many movies and series are in both apps
and how many are in only one. Clicking a movie opens it in the app you watched it on — the more recent one when it's in both.

## What it shows

**In the dashboard** (in any web browser, for Stremio, Nuvio or both)

- **Pirate Rewind** — every December (and through January), a banner at the top opens a short story of your
  year, one simple screen at a time: your first movie of the year; how many movies and episodes you watched, the
  hours, and how that compares with the year before; your best month; your top five genres; your most-watched movie
  (if you watched any more than once) and series; the actor and director you saw most; how many countries it all came
  from; your movie age (how old someone who was 18 when your typical title came out is now); your pirate profile
  (night owl, new-release hunter, marathoner…), with a chart of how much of each; and a summary you can **save as an
  image** to share. Add `?retrospetiva=2025` to the address to see any year.
- **The headline numbers** — movies and episodes watched, side by side, and the hours of each; how many series, what you
  watched this year, average IMDb rating, favourite genre, decade and director; from Stremio, the actual playback time
  and what you rewatched; with both apps, what's in both.
- **Key stats** — a row of movies and, below it, the same for series: the most watched (for movies, only if you watched any
  more than once), the best and worst rated, the longest, the shortest and the oldest. The longest series is the one with
  the most episodes.
- **Most-watched series**, with the number of episodes you've watched of each.
- **Over time** — by month (last two years) or by year.
- **Genres, release decades, days of the week and times of day.**
- **The directors, actors and countries** that show up most in what you watch. Directors and actors have their photo;
  click one to see who they are, their Wikipedia page and everything of theirs you've watched.
- **What you left halfway** — movies, with how much of each you've watched, and series, with the episode you're on and how
  many are left. In Stremio, clicking a series opens it at that episode.
- **Everything you've watched**, movies and series, with posters. The funnel icon opens the sort order and the filters by
  genre and by the year you watched them.
- **Share my page** — the **Share** button makes a link that shows your dashboard, as it is that day, to anyone who opens
  it, with or without your name on it. The link gives no access to your account (see [Privacy](#privacy)).

The headline numbers and the charts mix movies (purple) and series (orange), and **each series counts as one title**
however many episodes you've watched. Every poster has a dot of its colour in the corner. **You choose what to see:** the
menu at the top switches the whole page between movies, series and both, and the purple and orange dots on each tile and
card do the same for that one alone. It always starts with both.

Every chart in the dashboard has hover tooltips (listing the titles), and **clicking any bar opens a page with everything in it** — every movie from March 2025, every drama, every Christopher Nolan film, everything you watched on Fridays…

![Charts for genres, decades, days, times of day, directors, actors and countries](docs/charts.jpg)

**Inside Stremio or Nuvio (add-on)**

Once installed, the add-on adds two rows to the app's home screen:

- **My statistics** — cards with the headline numbers. Each card opens a page with more detail
  (your latest movies, your series, the most rewatched, days of the week as bars, your best months…).
- **Movies I've watched** — every movie you've watched, which you can sort in *Discover* by most recent,
  oldest, most rewatched (in Stremio only) or A to Z.

The add-on's **Configure** button opens the full dashboard.

![Statistics cards inside Stremio](docs/stremio-cards.jpg)

**Ten languages** — English, Portuguese (Portugal and Brazil), French, Spanish, Italian, German, Dutch, Polish and Turkish. The dashboard follows your browser's
language (and has a language picker at the top); the add-on uses the language chosen when you install it.

## How to use it

1. Go to **[piratestats.stream](https://piratestats.stream)**.
2. Click **Sign in with my Stremio account** or **Sign in with my Nuvio account**. A short code appears: confirm it
   on Stremio's official page or at [nuvio.tv/link](https://nuvio.tv/link) — the same system each app uses to
   connect a TV. Signing in with email and password also works.
3. See your statistics. Use both apps? Click **Add my Nuvio account** (or **Add my Stremio account**) to join them.
4. To get your statistics inside the app as well, click **Install in Stremio** or **Install in Nuvio** at the bottom of
   the page. For Nuvio you confirm one more code, because the add-on has its own connection to your account. (A small card
   also offers the add-on after two minutes on the dashboard, until you answer it.)

Want to see what it looks like first? There's an **[example with a made-up history](https://piratestats.stream/?exemplo&lang=en)**.

## Privacy

- **Your password never goes through Pirate Stats.** With the code you don't even type it; with email
  and password it goes straight from your browser to Stremio or Nuvio.
- The dashboard keeps, only in your browser, the session keys Stremio and Nuvio give it to read your history.
  **Sign out** deletes them (and, on Nuvio, ends that session on Nuvio's side too). An installed add-on keeps working.
- **The add-on for Stremio** keeps nothing on the server: its install link carries your Stremio key, **encrypted**
  (AES-GCM).
- **The add-on for Nuvio** has a session of its own, which stays on the Pirate Stats server: Nuvio replaces a session's
  key every time it's used, so the key can't travel in the link. It's stored **encrypted** with a secret that only your
  link has — without the link, nobody can read it, Pirate Stats included — together with your profile's number, your time
  zone and your language. It's deleted when you click **Disconnect the add-on** (in the window that **Install in Nuvio**
  opens), when that session ends on Nuvio's side, or after 180 days without use.
- Either install link is personal: anyone who saw it would get your statistics, not access to your account. Don't share it.
- **Share** puts your statistics inside the link itself, after the `#` — the part of an address that browsers never send
  to a server. It holds the movies and series you've watched, the hour you watched them and how many times, plus your name
  if you leave it there; no session keys, and not what you left halfway. Because nothing is stored, a link doesn't
  update itself and can't be revoked once sent: anyone who has it can open it.
- **The details of each title** come from Cinemeta, Stremio's official catalogue, and the release years of movies and the
  countries of origin from Wikidata: your browser sends them the IMDb ids of the titles, and nothing else — not when you
  watched them, nor who you are. As with any website, they see your IP address.
- **Photos of directors and actors** come from Wikipedia: your browser asks it for the up to 16 names shown on the
  dashboard, and nothing else — not which movies you watched, nor who you are. As with any website, it sees your IP address.
- No logs, and none of your history is stored on the server.

## Limitations

**Both apps**

- **Series are counted in episodes**: each different episode counts once, however many times you've watched it. In the
  charts and in the full list, each series counts as one title, on the date you last watched it.
- **Episodes marked as watched all at once** (3 or more less than 2 minutes apart, a whole season for example) count in
  your total but not in any year.
- **The most-watched genre of the year** is the one with the most titles; each series counts as one title.
- **Only the last time you watched each title counts.** The month, day and time charts use that date: a movie
  watched in 2021 and again in 2023 counts in 2023.
- **Movies marked as watched all at once** (or imported) get the date of that moment. Pirate Stats recognises them
  (3 or more movies less than 10 minutes apart, or 2 less than a minute apart — nobody finishes movies that fast),
  leaves them out of the date-based charts and lists them as "no reliable date".
- Genres, directors, actors, countries, ratings and runtimes come from **Cinemeta**, Stremio's official catalogue, which
  sometimes has mistakes. It gives only the first three names of each cast, and hardly ever the director of a series.
- **Release years**: for almost one movie in five, Cinemeta has the year of a later release (2004 for *City of God*, when
  it reached the United States). Pirate Stats compares it with the first release date on **Wikidata** and uses the
  earlier one; if Wikidata doesn't answer, Cinemeta's year stays.
- **Countries**: Cinemeta lists every country that put money or work into a title (seven for *Dune: Part Two*). Pirate
  Stats counts each title once, in its main country. It chooses among the countries that **Wikidata** also gives, by
  where the cast, directors, writers and production companies are from and by the original language, so a few choices
  are debatable. If Wikidata doesn't know the title or doesn't answer, Cinemeta's first one stays. Titles with no known
  country are in a row of their own.
- **Titles from catalogues with ids other than IMDb's** (TMDB, for example) get their details only when the app recorded
  the IMDb id of what you played. Without it they still count, with just their name, and could count twice if you also
  watched them from another catalogue.
- **Photos are looked up by name** on Wikipedia. Pirate Stats checks that the page is about a director or an actor and
  shows initials when it can't find one, but two actors with the same name can still be mixed up.

**Stremio**

- **Stremio keeps one date per series, not per episode** — the last time you watched it. In the year in review, a
  series therefore counts with all the episodes you've ever watched of it, in the year you last watched it (the same
  rule as movies). The year in review says so in a note.
- **Series you only marked as watched by hand** count in your total but not in any year: Stremio gives them the release
  date of an episode, or the moment you marked them. A series marked all at once counts the episodes that were already
  out by then.
- **The playback time of series is halved**, because Stremio adds the time of each episode twice, the second time when
  you move on to the next one.
- Playing a title again changes its date, even if you don't finish it.
- A movie counts as watched exactly when Stremio says so: once 70 % of it has played, or when you mark it as
  watched. Unmarking it removes it.
- **Rewatches are estimated.** Stremio only counts a movie as watched once — rewatching it never raises its
  counter — so Pirate Stats works out how many times you watched each movie from its total playback time divided by
  its length. The length is the one Stremio's player recorded for the stream you played; when Cinemeta has a longer
  runtime for the movie, that one is used (a stream that reported a wrong, shorter length would otherwise multiply
  the rewatches). A movie left playing for hours can still count more than once.

**Nuvio**

- Nuvio keeps a date for every episode, so the episodes of each year are exact.
- A movie counts as watched exactly when Nuvio says so: once 90 % of it has played, or when you mark it as watched.
- Nuvio doesn't keep the playback time or how many times you watched a movie, so the "time playing" and
  "rewatched" numbers are left out, and each movie counts once.
- Each Nuvio profile has its own history.
- **The add-on shows the profile that was open in the dashboard when you installed it.** Nuvio lets the other profiles use
  the main profile's add-ons; those see the main profile's statistics.

**Both together**

- A movie in both apps counts once, with the most recent date. Its rewatches are the higher of the two, not the sum
  (a history imported from one app into the other would otherwise count twice). The same goes for the episodes of a
  series.

These rules are checked by scripts: `scripts/testar-registos.mjs` (a small simulation of Stremio's own recording
logic) and `scripts/testar-datas.mjs` for Stremio, `scripts/testar-nuvio.mjs` for Nuvio, for series and for joining the
two apps, `scripts/testar-geral.mjs` for the statistics that mix movies and series, `scripts/testar-pessoas.mjs` for
the photos and profiles, `scripts/testar-wikidata.mjs` for the release years and the countries of origin, `scripts/testar-retrospetiva.mjs` for the year in review, `scripts/testar-partilha.mjs` for shared links, `scripts/testar-linguas.mjs` for every text in every language, and
`scripts/testar-extensao.mjs` (this one with Node) for the add-on, from end to end, against a make-believe Nuvio and Stremio.

## For developers

It runs on a **Cloudflare Worker**, with no frameworks and no client-side dependencies: plain HTML, CSS and
JavaScript. The dashboard talks to Stremio and Nuvio straight from your browser; the Worker serves it and runs the
add-on. The only storage is a small Durable Object for each add-on installed in Nuvio, with its encrypted session. (The code
and its comments are in Portuguese.)

| File | What it does |
|---|---|
| `src/worker.js` | The add-on for Stremio and Nuvio (manifest, catalogs, stat cards) and the dashboard server |
| `src/sessao-nuvio.js` | The Nuvio session of each installed add-on (a Durable Object): keeps it encrypted, renews it and forgets it |
| `src/cifra.js` | The encryption of the install links and of the stored sessions |
| `src/cartao.js` | The stat-card design (SVG), turned into PNG with [resvg](https://github.com/RazrFalcon/resvg) because Stremio's phone and TV apps don't show SVG |
| `public/index.html`, `painel.js`, `estilo.css` | The dashboard |
| `public/estatisticas.js` | The statistics, the same for Stremio and Nuvio, and joining the two — shared by the dashboard and the Worker |
| `public/pessoas.js` | The photos and profiles of directors and actors, from Wikipedia |
| `public/wikidata.js` | The release years of movies and the countries of origin, from Wikidata |
| `public/retrospetiva.js` | The year in review: its screens and the image to download |
| `public/partilhar.js` | The **Share** link: packs the statistics into the address and reads them back |
| `public/nuvio.js` | Nuvio sign-in (code, email and password, profiles) and reading its history, turned into the same shape as Stremio's library — shared by the dashboard and the Worker |
| `public/textos.js`, `textos-mais.js` | Every piece of text in the ten languages — shared by the dashboard and the Worker |
| `public/textos-partilha.js` | The phrases that change on a shared page, where the reader isn't the one who watched the movies |
| `src/demo.json` | Example library (real movies and series, made-up dates); regenerate it with `bun run demo` |
| `ponte/` | A tiny Worker under the old name (`stremio-estatisticas`) that passes every request to the main one, so install links made before the custom domain (on `stremio-estatisticas.malhaviva.workers.dev`) keep working; publish it with `bun run deploy:ponte` |

**Running your own copy** (needs [Bun](https://bun.sh) and a Cloudflare account):

```bash
bun install
echo "SEGREDO=$(openssl rand -base64 32)" > .dev.vars   # key used to encrypt install links
bun run dev                                           # http://localhost:8010 (the example is at /?exemplo)
```

To publish: `bunx wrangler secret put SEGREDO` (once) and `bun run deploy`, which also creates the storage for the Nuvio
sessions (it works on Cloudflare's free plan). Changing `SEGREDO` invalidates any
existing install links. The custom domains are set in `wrangler.toml`: piratestats.stream, and the old
stremiostats.stream, kept for add-ons installed from it.

**Add-on routes:** `/<cfg>/manifest.json`, `/<cfg>/catalog/movie/…`, `/<cfg>/meta/movie/mvest:….json`,
`/<cfg>/configure` (dashboard). `<cfg>` is the encrypted Stremio key, `nuvio-` and the encrypted secret of a stored Nuvio
session, or `demo` / `demo-en` / `demo-fr`… for the example. `POST /api/ligar` makes a link (or changes the language of one),
and `POST /api/desligar` deletes a stored Nuvio session.
`/capa/<IMDb id>` serves a movie's poster from the same site, so the year-in-review image can draw it.

---

*Independent project, not affiliated with Stremio or Nuvio. "Stremio" and "Nuvio" are trademarks of their owners.*
