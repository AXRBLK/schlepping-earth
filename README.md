# Schlepping.Earth

Save your **bags** to your **trunk**, log your **schleps**, and see the whole world of schlepping on a wireframe globe.

Static front end (no build step) + Google Sheets/Drive backend behind a small Apps Script API.

## What the MVP does

- **Globe to map**: a wireframe globe (canvas + d3-geo) that hands off to a styled Google Map once you zoom to city level, and back again when you zoom out.
- **Schlepers**: Google Sign-In, a unique handle, and a required home base (city level only).
- **Trunk**: look up brand and model from a crowdsourced catalog, or add a new one for everyone. Photos get their background cut out in the browser before upload.
- **Schleps**: any origin to any destination, with dates, bags carried and notes. Add notes, pictures, map pins and significant dates to a schlep afterwards. Lines draw in neon green.
- **Votes**: Reddit-style up/down on bags and schleps. One vote per schleper per item; the same arrow again clears it.
- **Kindred schlepers**: similarity = 3 points per identical model, 1 per shared brand, 1 per shared style tag. Click any brand, model or tag chip to light up everyone who carries it.
- **Follow** other schlepers. **Light and dark mode** (follows the system setting until you pick one).
- **Languages**: a flag picker in the upper right offers 47 languages. A schleper's language defaults from their home base's country and is saved to their profile; visitors get their browser's language. App text and other schlepers' posts (titles, notes, bios, moments) are translated by Google through the Apps Script backend, with a "Translated by Google · Show original" line on every translated post. Posts already in the reader's language are left alone.
- **Bag form**: brand and model display in caps. Style tags and "Places it's been" are chip fields (comma or semicolon makes a chip; popular tags and matching countries/cities are tap-to-add). Tags added to a model already in the catalog are merged into it for everyone. Places can be added later from the bag card.
- **Moments**: pins start with a place search (Google Places: shops, landmarks, addresses), which fills in the title. The date defaults to today.

- **Product photos**: when a bag has no photo of its own, the form searches Brave Search for product shots of that brand and model and offers up to six; the schleper taps one or skips. The pick becomes the catalog photo for every bag of that model without its own picture (first pick wins). Photos stay on their original site: the card links the image from its source, credits the site, and falls back to Brave's thumbnail, then the outline, if the link breaks. Needs the `BRAVE_API_KEY` script property; switch off with `product_photos` in the config sheet.
- **Multi-city schleps**: Start, From, To, and a + beside each stop to add one right below it, with a small arrival date that also ends the stop before it. End closes the last stop. Stored as JSON in `Schleps.stops`; the globe draws one line per leg and km add up across legs.
- **Points**: pins earn points. A pin proven by your phone's location or a photo's GPS tag to be in the pin's own country earns 20 (verified, with a stamp badge and a star on the globe); any other pin earns 2. Repairs earn 10, plus 10 with a photo. Points build named levels on each profile, a Leaders tab, and bag mileage (km, points and repairs per bag). The backend decides the country with Google's reverse geocoder, so codes sent by the browser don't count.
- **Repairs**: log what broke, how you fixed it, parts added, the story and a photo, from any bag in your trunk.

### Config sheet

**Schleping.Net Config** (same Drive folder) runs the site without code changes. Changes show up within about a minute.

| Tab | What it holds |
| --- | --- |
| Settings | On/off switches (`demo_mode`, `show_demo_switch`, `translation`, `place_search`, `leaderboard`, `repairs`), point values, the tagline and an optional site-wide announcement |
| Levels | Level names and the points each one starts at |
| Demo Schlepers / Demo Bags / Demo Schleps | Sample data. With `demo_mode` TRUE it is mixed in with real schlepers, labeled "Sample", and can't be voted on or followed. Bags name a brand and model; places are a `;`-separated list |

**Live / Demo switch** (bottom left, shown when `show_demo_switch` is TRUE): Demo shows fictional sample schlepers and keeps changes in that browser only. `?demo=1` or `?demo=0` in the URL does the same. With `API_URL` empty the site is always in demo mode.

## Layout

| Path | What |
| --- | --- |
| `index.html`, `css/`, `js/` | The site. `js/app.js` UI, `js/globe.js` globe, `js/map.js` Google Maps, `js/api.js` data layer + demo backend, `js/cutout.js` photo pipeline |
| `js/config.js` | The three values you fill in (below) |
| `js/data/` | Starter bag catalog, city gazetteer, demo world |
| `backend/Code.gs` | Apps Script API. Mirrors the rules in `js/api.js`; change both together |
| `vendor/` | d3-array and d3-geo (ISC) |

## Going live

Backend files already exist in Google Drive, folder **Schleping.Net**:
`Schleping.Net Database` (spreadsheet, one tab per table, catalog pre-seeded) and `Bag Images` (uploads).

1. **Google Cloud project** (console.cloud.google.com, signed in with the project's Google account)
   - Enable **Maps JavaScript API**, **Geocoding API** and **Places API (New)**. Create an API key, restrict it to those three APIs and to the HTTP referrer of the site (for example `https://www.schlepping.earth/*`).
   - Create an **OAuth client ID** of type *Web application*. Authorised JavaScript origins: the site origin (for example `https://www.schlepping.earth`) and `http://localhost:8000` for local work.
2. **Apps Script** (script.google.com, same account)
   - New project named `Schleping.Net API`, paste in `backend/Code.gs`.
   - Project Settings > Script properties: `GOOGLE_CLIENT_ID` = the OAuth client ID from step 1, and `BRAVE_API_KEY` = a key from the Brave Search API dashboard (for product photos).
   - Run `authorize` once and accept the permissions (Sheets, Drive, external requests, and Google Translate). Its log line shows a test translation.
   - Deploy > New deployment > Web app. Execute as **Me**, access **Anyone**. Copy the `/exec` URL.
3. **`js/config.js`**: fill in `API_URL`, `GOOGLE_CLIENT_ID`, `MAPS_API_KEY`. All three are public values by design; the restrictions in step 1 are what protect them.
4. **Hosting**: any static host. Serve the repo root as it is; there is nothing to build.

**Updating the backend** after `backend/Code.gs` changes: paste the new file into the Apps Script editor, then Deploy > Manage deployments > edit (pencil) > Version: **New version** > Deploy. The `/exec` URL stays the same. A brand-new deployment would get a new URL.

The spreadsheet also has a **Translations** tab. It is a cache (key = kind|language|hash of the source text) and is safe to clear; translations are simply fetched again.

Run locally with `python3 -m http.server 8000` and open http://localhost:8000.

## Known limits (deliberate for an MVP)

- **Sheets as a database**: every response sends the whole world. Fine for hundreds of schlepers, not thousands. Apps Script also caps daily runtime and allows about 30 simultaneous executions.
- **Background removal** uses `@imgly/background-removal`, which is **AGPL-3.0**. That is fine while this repo is public. If the code ever goes private, swap the library or buy a licence. First use downloads a model of tens of MB.
- **Public data**: profiles, trunks and schleps are readable by anyone. Emails and Google account IDs stay in the sheet and are never sent to the browser.
- **No moderation tools yet**: remove bad rows directly in the sheet.
- **Translation quota**: Apps Script's built-in Google Translate has a daily limit. When it runs out, app text stays English and posts show untranslated until the next day. Each string is translated once and cached, so normal use stays well under it. Translation needs no sign-in, so anyone could spend that quota; the backend only translates post text that already exists in the sheet, and caps UI requests at 200 short strings.
- **Product photos belong to whoever shot them.** They're linked, not copied, with a credit to the source page. If a brand asks, clear the `image_*` cells on that row of the Models tab.
- **Proof can be faked** by someone determined (a spoofed browser location or an edited photo). It keeps honest schlepers honest; it is not anti-cheat.
- **Photo location** is read only from JPEGs, and many apps strip it when sharing. iPhone HEIC photos are usually converted to JPEG on upload, but whether the location survives depends on the phone's settings.
- **Right-to-left languages** (Arabic, Hebrew, Persian, Urdu): posts display right to left, but the app layout stays left to right.
- **Trading bags** is not built. The follow graph and the catalog are the groundwork for it.
