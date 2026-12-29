# Shiron (formerly ChordsApp) — instructions for Claude (read fully before touching anything)

This repo (`talbus96-pixel/chords-app`) IS the app. Its root is served as-is by GitHub Pages:
**https://talbus96-pixel.github.io/chords-app/**. A commit to `main` goes live in ~1-2 minutes.
The owner uses it on the phone as an app installed from Chrome (PWA). The old Android APK
(Capacitor) is abandoned — do not work on it.

---

## 0. How to work with the owner (most important)

The owner (Tal) has ~0% programming knowledge and often works from the phone.

1. **Language: Hebrew.** Code, file names and commands stay in English.
2. **Hebrew style: imperative instructions** ("לחץ", "פתח", "העלה"), never present-tense
   narration ("אני עכשיו בודק..."). The owner explicitly asked for this.
3. **Micro-steps** for anything the owner must do. Never assume they know what a branch,
   a commit, a PR or a terminal is.
4. **No building before a green light ("אור ירוק").** Explain options simply, recommend one,
   wait. Do NOT add unrequested features/refactors. Fixing a bug the owner reported is fine.
   (Once Claude built an unrequested auto-scroll and the owner was upset.)
5. **Be honest about what was and was not tested** (stubbed Firebase vs. real phone).
6. **Going live:** after the owner approves a change, commit it to `main` (or open a PR and
   tell the owner exactly which button to press to merge). Then tell them: wait 2 minutes,
   reopen the app (on the phone: ⋮ → refresh). Always say what to check.

---

## 1. What the app is

Personal chord-sheet app (Hebrew + English songs), UI in Hebrew/RTL:
- Search a song -> server scrapes chords from Tab4U / E-Chords.
- Personal library: tree of folders and songs, separate Hebrew and English libraries
  (English library flips the sidebar to the left/LTR).
- Transposition, font size, Google login, cloud sync (Firestore), offline copies, PWA offline.
- Design: 3 designs chosen in ⚙️ settings (text buttons, no color swatches): `scroll` (DEFAULT;
  parchment + soft rollers on the song card; owner LOVES it, don't change), `irish`, `sea`. The
  owner does NOT want more designs. List = `window.SHIRON_THEMES` in the inline `<head>` script of
  index.html (also sets `<html data-theme>` before paint). Saved in localStorage `shironTheme`
  ONLY when the user clicks a design; nothing saved -> `scroll` (the old `appTheme` key is ignored). irish and sea share one structure
  (`html:where([data-theme]:not([data-theme="scroll"]))` rules, low specificity so night mode
  wins) and differ by one variables line each. They are NOT pastel any more (owner: "pleasant
  colors, the background may be a gradient"): colored gradient header (`--header-bg`, white
  title), gradient page background (`--page-bg`: irish sage->cream, sea sky->sand). 
  Base variables = the "מזכרת אירית" block; night mode (`body.night`) comes after the themes.
  The owner wants it pleasant and gentle ("not a blackjack table").
- Font: the ORIGINAL system font everywhere ("Segoe UI", Tahoma, ... sans-serif), titles too.
  No Google Fonts (owner asked to go back to the original font).

## 2. Files and services

```
repo root (= website):
  index.html, style.css
  app.js            <- all UI/library logic (classic script)
  firebase-sync.js  <- Google login + Firestore sync (type="module")
  sw.js             <- service worker: network-first for own files, cache-first for
                       gstatic firebasejs + Google Fonts. Bump CACHE ("chords-vN") when
                       changing it. Each file is cached separately (a 404 must not break install).
  manifest.webmanifest (app name: "Shiron", also in <title> and headers), icons/icon-192.png, icons/icon-512.png
  icons/source/logo.svg      <- current logo: cream guitar in a gold ring on mocha brown (#6b5639);
                                icon PNGs are rendered from it (playwright screenshot at 192/512)
  icons/alt-option-3/        <- owner's second choice, kept aside: the same guitar on Irish green
  CLAUDE.md (this file)

Other repo: talbus96-pixel/chords-scraper (private) -> scraper.js, deployed by Render.com
  "chords-scraper" (https://chords-scraper.onrender.com), auto-deploy on commit to main.
  UptimeRobot pings /health every 5 min so it does not sleep.
Firebase project "chordsapp-e4a85": Auth (Google) + Firestore.
  Authorized domain: talbus96-pixel.github.io.
```

- Firebase Web SDK 10.8.1 from `https://www.gstatic.com/firebasejs/10.8.1/...` (ES modules;
  must be served over http(s)).
- Web OAuth clientId: `678717011887-3gh7chfl1fc8j3d10g0fma01h4qltnfb.apps.googleusercontent.com`.
- Firestore uses `initializeFirestore(app, { experimentalForceLongPolling: true })` — needed:
  on the owner's phone the default transport failed ("client is offline" / endless ⏳).
- The repo must stay **public** (GitHub Pages on a free plan). It once became private and the
  site returned 404.

## 3. Data model and storage

Library tree: `{ id, type: "folder"|"file", name (folder) / title (song), color, isExpanded,
content, source, children: [...] }`. Root `id: "root"`. Two libraries `libs.he`, `libs.en`;
`myLibrary` = active one (`activeLang`, localStorage `activeLibLang`). Songs may have `transpose`
(semitones, -11..11): `content` always stays the ORIGINAL text, the display applies `transpose`.
Song language = Hebrew-letter regex on title+content (`songLang`). Folder colors: `PRESET_COLORS` (30 colors
grouped by hue, includes the original 10; the owner asked for many folder colors), `DEFAULT_FOLDER_COLOR` = `#1f6b3a`.

localStorage (per origin):
- `chordLibraryData` / `_en` — guest libraries = the active offline copy.
- `chordLibraryData_<uid>` / `_en` — local mirror of the logged-in user.
- `offlineCopies` (max 5), `offlineActiveId` (set + not logged in => read-only mode).
- `pendingSync_<uid>` — timestamp of a local change not yet acknowledged by the cloud.
- `cloudBase_<uid>` — last library known to be in the cloud (base for 3-way merge).
- `songFontSize`, `activeLibLang`, `scrollLevel` (1-12; old `scrollSpeed` ignored), `colorChords` / `nightMode` ("1"/"0"), `shironTheme`,
  `guitarTuning` ("standard" / "halfdown" = the guitar tuned a semitone down; device only, never synced).
- `recentSongs_<libraryStorageKey>` (song ids, newest first, max 15; per user, device only), `favOpen` ("1"/"0").
- `lastBackupAt` (ms, set when "גיבוי לקובץ" succeeds), `backupCountFrom` (ms, first open of the version
  with the reminder on this device), `backupRemindedAt` (ms) — backup reminder, device only.

Firestore: `users_libraries/<uid>` with `libraryData` (he), `libraryDataEn` (en),
`lastUpdated`. `mergeLibraries` FIELDS include `transpose` and `fav`. (A `setLists` field existed briefly in
Oct 2026; set lists were removed and the next write drops it.) Rules: read/write only if `request.auth.uid == userId`.

## 4. Cloud sync rules (do not break)

- `cloudReady` is true only after a **server-confirmed** snapshot; nothing is written before.
- Snapshots with `hasPendingWrites` are ignored.
- On login `window.loadUserLibrariesForStart(email)` shows the user's local mirror at once
  (offline copy only if it belongs to the same e-mail, else empty) until the cloud answers.
- `saveLibrary()` = persistLocal + render + `markPendingSync()` + `saveLibraryToCloud()`.
  Folder expand/collapse uses `saveLocalOnly()` (no cloud write).
- Confirmed snapshot + pending changes (or first run on a device = no `cloudBase`, unless the
  active offline copy belongs to another e-mail) => `window.mergeLibraries(cloud, local, base)`
  (3-way: local adds/edits/deletes kept, remote deletes respected; no base = union, cloud wins
  conflicts), applied and written. Cache snapshots are ignored while pending.
- No confirmed snapshot after 15 s => `getDocFromServer`; result is applied or its error shown
  in `#syncError` (friendly Hebrew text when `navigator.onLine === false`).
- `readGuestLibraries()` returns nulls when an offline copy is active (no cross-account upload).
- If the Firestore schema changes, every open device must get the new version (warn the owner).

## 5. Search / scraper (repo chords-scraper)

- `GET /scrape?q=...[&source=echords|tab4u]` -> `{title, source, url, content, results}` where
  `results` = up to 5 `{title, source, url}` (chosen song first); the app shows them under
  "לא השיר הנכון?". `GET /song?url=...` fetches one chosen Tab4U / E-Chords page (other hosts
  rejected, same browser fallback + cache). `GET /health`.
- `POST /export` (export.js, body limit 30mb): `{format: "pdf"|"docx", title, libraries: [{name,
  items: [{type:"folder", name, children} | {type:"song", title, rtl, lines:[{text, chord}]}]}],
  backup: {he, en, ...}}` -> the file. Each library/folder = heading (PDF bookmarks via puppeteer
  `outline: true`; Word built-in "heading N" styles = collapsible), each song starts on a new page,
  empty folders skipped. The `backup` JSON is embedded as `SHIRON-BACKUP-V1:<base64>:END-SHIRON-BACKUP`
  (PDF: uncompressed stream /ShironBackup added with pdf-lib; Word: hidden text at the end of
  word/document.xml). PDF fonts: bundled Liberation Sans/Mono (OFL, have Hebrew) in fonts/.
  Locally `--single-process` crashes the playwright chromium; test buildPdf with your own launcher.
- Hebrew -> Tab4U. Other -> Tab4U "quick" (plain HTTP, only if all words match), then E-Chords,
  then Tab4U. Tab4U: plain HTTP + cheerio (`resultsSimple?tab=songs&q=`, links
  `tabs/songs/...`, best word match, content from `#songContentTPL` table rows), Puppeteer
  fallback. Real title from the song URL. ~1-2 s.
- E-Chords blocks plain HTTP (403) => Puppeteer (one browser at a time, queue max 4, lean
  flags; Render free = 512MB). HTTP attempt skipped for 6 h after a 403. 12 h result cache.
- The app pings `/health` on open and on search focus.
- Scraping is for personal use only; don't expand it.

## 6. Testing (reuse this)

Stub Firebase with an import map in a test copy of `index.html`:
`{"imports": {"https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js": "./stub/app.js", ...}}`
with stub modules for app / auth (`onAuthStateChanged`, a `__login(user)` helper) / firestore
(`initializeFirestore`, `doc`, `setDoc` recording writes, `onSnapshot` with a `__snap(data,
{fromCache})` helper, `getDocFromServer`). Test: no writes before confirmation, merge after
offline edits, first-run rescue, no cross-account copy, folder toggle = no write, `#syncError`.
`mergeLibraries` can be unit-tested in Node by extracting it from `app.js`.

## 7. Features and ideas

**The owner wants the app MINIMAL and calm: more features = more visual load.** Keep the song
screen clean; put rarely used toggles in the ⚙️ settings panel or a ⋮ menu, not above the chords.

Song screen: the ORIGINAL two buttons "העלה חצי טון (+)" / "הורד חצי טון (-)" + "A− 13 A+"
(owner rejected a reset-to-original button and a compact "− 0 +" control), the scroll row
"▶ גלילה 🐢 3 🐇" (`#scrollRow`), then a row with "מקור: X" (shown ONLY when logged in with an owner account: `SOURCE_VIEWERS` in
app.js = talbus96@gmail.com, tal123t123@gmail.com; other users never see the source) and a small "✏️ עריכה" button (only for
library songs; opens the same editor as the song's ⋮ menu) and the small chip `#transposeInfoBtn`
("🎵 -2.5", plus "♭" when the tuning is not standard; shown only when `transpose` != 0 or the
tuning is lowered), then the song. Tapping the chip opens `#capoModal` ("מול המקור"): how far the shown
chords are from the original, first chord original -> shown, the tuning when it is not standard, and the
capo badge. Capo math: the displayed chord sounds `transpose + capo + tuningOffset` from the original, so
**capo = -transpose - tuningOffset** (`TUNINGS`: standard 0, "חצי טון נמוך (Eb)" -1). A capo only raises:
capo 0 => "בלי קאפו", negative (the shown chords are above the original) => "אין קאפו" plus how many tones
to go down for capo 1. The original is always assumed to be recorded without a capo. The tuning is picked
in ⚙️ ("כיוון הגיטרה", `#tuningPicker`), is per device and does NOT change the displayed chords. When `#scrollRow` is
off screen (auto or manual scrolling; IntersectionObserver) a FLOATING round ▶ button appears
(`#scrollFloat`, left, 84px above the bottom); while scrolling it shows ⏸ and a pill "🐢 n 🐇".
Both share the `.js-scroll-*` classes and stay in sync. Speeds: 12 levels `SCROLL_SPEEDS` (px/s),
default 3 (= the old slowest; owner asked for 2 slower levels below it), saved as `scrollLevel`.
Transposition is stored per song (`transpose`, original text kept; "שמור שינויים בשיר" saves it).
Other features: pick from up to 5 search results ("לא השיר הנכון?"); search inside the library
(sidebar box, title or lyrics, both libraries); screen stays awake while a song is open (Wake
Lock); auto-scroll speed 1-12; song editing from the song's ⋮ menu ("✏️ ערוך שיר") or the
"✏️ עריכה" button above the song; in the
settings panel (the ⚙️ button, top corner; ids still `accountMenu` / `accountPanel`): account
(login/logout, sync status), design picker + night mode + colored chords, offline copies,
"גיבוי לקובץ" (asks PDF or Word, built by the server's POST /export; songs exported with their saved
transpose) and "שחזור מגיבוי" (reads the embedded data from our PDF/Word, incl. a Word file re-saved
elsewhere via a tiny zip reader + DecompressionStream, or an old JSON backup; restore only ADDS what
is missing, via `mergeLibraries(current, backup, null)`).

Added Nov 2026 (owner approved):
- "💾 שמור שיר" (search result) opens the folder picker (`openFolderPicker`, the same `#moveModal` as
  "העבר לתיקייה...", title in `#moveTitle`) for the library of the song's language; no folders => saved
  straight to the root. The folder is re-found by id at pick time (cloud may have replaced the tree).
- Delete still uses the native `confirm()`, now with the name (and the song count of a folder).
- Folder ⋮ menu + root ⋮ menu: "🔤 סדר לפי א-ב" (`sortFolder`: that level only, folders first, then songs,
  `localeCompare(["he","en"], numeric)`). The root row now has a ⋮ button (no delete / color) so the phone
  can reach it.
- Song ⋮ menu: "💬 שתף שיר" (`shareSong`): `navigator.share` (fallback wa.me) with title + text with the
  saved transpose inside ``` (WhatsApp monospace); in Hebrew songs chord lines get RLM at the start + LRM
  after the last chord.
- Backup reminder `#backupRemindModal`: 30 days without a successful file backup (counted from
  `lastBackupAt`, else `backupCountFrom`) => "💾 גבה עכשיו" (opens `#exportModal`) / "אחר כך" (again in
  7 days). Checked 8 s after open; skipped offline, in read-only offline mode, with no songs, or while
  another modal is open (retry in 1 min).

Never use the word "לשאוב"/"שאיבה"/"נשאב" in the UI (owner asked).
Removed at the owner's request: set lists. Not wanted: chord diagrams. Postponed: share a song.
Fixed (Oct 2026): in Hebrew (RTL) songs a chord ending in "#" at the end of a chord line showed
as "#F". `songHtml` now puts an invisible LRM (U+200E) right after the last chord of each chord
line; only lines ending in "#" (or another neutral char) change.

Added Nov 30 2026 (owner approved): reorder mode "✋ סידור (גרירה)" in the root/folder ⋮ menu (`setSortMode`, bar `#sortBar`
with "סיום"). Each row gets a ☰ handle (pointer events, works with finger); `startSortDrag` + `placeItem(id, targetId,
"before"|"after"|"inside")`: top/bottom edge of a row = before/after (reorder, also across folders), middle of a folder = inside.
`mergeLibraries` keeps moves and new order made on the device (compared with base). The old desktop HTML5 drag is off in sort mode.

Added Dec 29 2026 (owner approved):
- Phone back button: every open thing (song/search view, drawer, sort mode, settings panel, modals, context menu) is a
  layer in `NAV_LAYERS` (bottom to top) with one browser-history entry each (`history.state.shironDepth`). `syncNav` keeps
  the history equal to the number of open layers (MutationObserver on the class of the layers + `leaveHome` / `goHome`);
  `popstate` closes the top layer. **A new modal/panel must be added to `NAV_LAYERS`.** With nothing open, back leaves the
  app. Chrome skips history entries pushed without a user tap, so never
  open (or re-open) a layer from back itself. Unsaved editor text is kept as a draft on every input (`editDrafts_<libraryStorageKey>`,
  device only; cleared by save / cancel) and comes back the next time the same editor is opened.
- Home screen = `homeShown`; `goHome()` / `leaveHome()`. `viewSeq` makes late search answers get ignored.
  "שירים אחרונים" (`#recentSongs`, up to 5) is shown only there.
- Undo delete: `#undoToast` for 8 s after a delete (`confirm()` is still asked), restores to the same folder and place.
- Manual song: "➕ שיר חדש" in the sidebar, "🎵 הוסף שיר ידנית" in the root/folder ⋮ menu (`newSong`), same `#editModal`
  as editing (`newSongFolderId` not null = new song). From the sidebar the library is chosen by the song's language + folder picker.
- Favorites: `fav` on the song (synced), toggled in the song's ⋮ menu; "⭐ מועדפים" at the top of the tree is virtual
  (`createFavoritesElement`, never saved as a folder) and shows the favorites of BOTH libraries, whichever is active. `fav` = order
  number, highest on top (owner chose: newest first, `newFavOrder()` = now); `true` = marked in the first version, shown last.
  Own order: ⋮ on "מועדפים" => "✋ סידור (גרירה)" (`setSortMode(true, true)`, `favSort`, `placeFavorite`; only the
  favorites are shown then, songs stay in their folders). Never sorted א-ב. Since a favorite may be from the inactive library,
  item actions find the library with `langOf(id)`, not `myLibrary`.
