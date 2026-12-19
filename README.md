# Yumcha ☕ — Where to Lepak?

Yumcha helps you and your friends find a good place to *lepak* (hang out). Start with cafes near you, see what they're like before you go, and read or share real experiences from other people.

> **Status:** early development. Version 1 is a mobile-friendly website. Features below marked with 🚧 are planned, not built yet.

## Features

**Version 1 (built)**
- Browse cafe suggestions as cards
- Each cafe shows its **price range**, **environment/vibe** (quiet, aesthetic, good for groups, etc.) and **rating**
- Filter by spend per person, vibe and rating
- Sort by highest rated, lowest price, or nearest to you (uses your device's location)
- A picture on every card, and a swipeable photo gallery on each cafe's page (drawn sample illustrations for now; swap in real photos any time)
- Tap a card to open that cafe's own page (like `/kopi-kawan/`) with all the details and a link to the area on a map

**Version 2 (built, needs one-time setup: see "Set up the community" below)**
- Sign in on a **Sign in page** (`/login/`) with Google, or with a one-time code emailed to you (no password to remember)
- Share an experience on a cafe's page: a 1 to 5 rating and a short text (one per person per cafe)
- Everyone sees the posts and the community average rating
- Delete your own post; report anyone else's

**Version 3 (built, needs `supabase/community.sql` once)**
- A separate **Community** page, reachable from the menu on every page
- **Recommend a place**: pick one of the cafes on the site or any place, add a Google Maps link, up to 3 photos, and rate it for **environment**, **food & drinks** and **price** (5 = great value)
- **Start a discussion** with a plain text post
- **React** to posts with Like, Yum or Helpful
- A "Recommend this cafe" button on each cafe page opens the form with that cafe filled in
- Photos are shrunk to 1600px JPEGs in the browser before uploading, which also removes hidden location data

**Map view**
- A **List | Map** switch on the cafes page. The map shows only the cafes that match your filters, as pins with the rating on them
- Tap a pin to see the cafe's area, rating, price and a link to its page
- "Show me on the map" uses your location, and the "near me" distance appears in the pin cards
- The map is only downloaded when someone opens it, and `?view=map` opens it directly

**Next**
- 🚧 Replies and comment threads

**Later**
- 🚧 Other kinds of places (restaurants, dessert spots, activities)
- 🚧 Installable app for Android and iOS (Play Store / TestFlight)

## Tech stack

- HTML, CSS and JavaScript (no framework for now)
- Look and feel: a quiet vintage cafe style in `css/styles.css`. The colors and fonts are set once at the top of that file (`:root`). Headings use [Fraunces](https://fonts.google.com/specimen/Fraunces) and body text uses [Instrument Sans](https://fonts.google.com/specimen/Instrument+Sans), both loaded from Google Fonts
- Cafe data stored in a JavaScript file (`data/cafes.js`) for v1
- [Leaflet](https://leafletjs.com) for the map (a copy is in `js/vendor/`, version 1.9.4, BSD 2-Clause licence) with map pictures from [OpenStreetMap](https://www.openstreetmap.org)
- [Supabase](https://supabase.com) for accounts, posts and reports (a copy of its browser library is in `js/vendor/`, version 2.117.3, MIT licence)

## Getting started

1. Clone the repository:
   ```bash
   git clone https://github.com/Pie0625/yumcha.git
   cd yumcha
   ```
2. Start a simple local server (needed because each cafe has its own folder address, and browsers only allow location on `localhost` or `https`):
   ```bash
   python3 -m http.server 8000
   ```
   Then visit `http://localhost:8000`. It forwards to `/home/`, and each cafe lives at an address like `/kopi-kawan/`.

The cafes in `data/cafes.js` are made-up samples for testing, not real places.

### Adding or changing a cafe

Each cafe has its own page address (`/kopi-kawan/`), made from its `id` in `data/cafes.js`. After you add, rename or remove a cafe, regenerate the pages (needs [Node.js](https://nodejs.org)):

```bash
node tools/build-pages.js
```

Use lowercase letters, numbers and dashes in the `id`. Then commit the new folder along with the data change.

### The map

Every cafe needs `lat` and `lng` in `data/cafes.js` to show up on the map (right-click a place in Google Maps and click the numbers to copy them). The map pictures come from OpenStreetMap's free public servers, which is fine for a small site but not for heavy traffic. If the site grows a lot, switch to a map provider with a free plan and change `TILES` at the top of `js/map.js`. Keep the OpenStreetMap credit that shows in the corner of the map.

### Nearby (real location)

The **Nearby** page (`nearby/`) asks the visitor for their location, looks up real cafes around them live from OpenStreetMap (through the free Overpass API), and lists them nearest first with distance, walking time, a Directions link, phone and website when OpenStreetMap has them, plus a map. "Follow me" keeps the list updated as they move. OpenStreetMap has no photos or reviews, so those come from the Community: posts that were started from a Nearby cafe's **Recommend this place** link are shown under that cafe. To turn that on, run `supabase/place_ref.sql` once in the SQL Editor, after `schema.sql` and `community.sql`. Without it Nearby still works and posts still save, they just are not linked to the cafe. The Overpass servers are free and shared, so results are cached for 10 minutes. Keep the OpenStreetMap credit. Google Places can be added later for Google photos and reviews, but it needs an API key and billing.

### Adding photos to a cafe

A cafe can have one photo or several. In `data/cafes.js`:

```js
id: 'kopi-kawan',
photos: [
  'https://res.cloudinary.com/your-name/image/upload/kopi-kawan-1.jpg',
  'https://res.cloudinary.com/your-name/image/upload/kopi-kawan-2.jpg',
],
```

- **Links (recommended):** upload photos to an image host (such as Cloudinary or Supabase Storage) and paste each link. Nothing is added to this repository.
- **Files:** or put images in the `images/` folder and write the path (`'images/kopi-kawan-1.jpg'`).
- The cafe list shows the first photo. The cafe page shows all of them as a swipeable gallery.
- Landscape photos around 1200 px wide work best.
- Only use photos you took yourself or have permission to use. Cafes with no photo get a brown placeholder, and a link that fails to load falls back to the placeholder too.

The pictures in `images/` right now are drawn sample illustrations (`.svg`) that stand in for photos of the made-up cafes.

## Set up the community (Supabase)

The community needs a free Supabase project. Until you do this, cafe pages just say "coming soon". You only do it once.

1. **Create a project** at [supabase.com](https://supabase.com) (free plan). Pick a region near you, for example Singapore. Save the database password somewhere safe.
2. **Create the tables.** In the project, open **SQL Editor**, paste all of `supabase/schema.sql`, and press **Run**. This also switches on the security rules, so please don't skip it.
3. **Add your project's details.** Open **Project Settings, then API** (or **Data API**). Copy the **Project URL** and the **anon / publishable key** into `js/config.js`. These two are public and are meant to be in the website. **Never** copy the `service_role` or `secret` key into this repository.
4. **Tell Supabase where your site lives.** Open **Authentication, then URL Configuration**. Set **Site URL** to `https://pie0625.github.io/yumcha/` and add these under **Redirect URLs**:
   - `https://pie0625.github.io/yumcha/**`
   - `http://localhost:8000/**` (for testing on your computer)
5. **Make the email send a code.** People sign in by typing a code from their email. Supabase sends a link unless you change the templates. Open **Authentication, then Emails (Email Templates)** and edit both **Magic Link** and **Confirm signup**: replace the link in the body with the code, for example:
   ```html
   <h2>Your Yumcha code</h2>
   <p>Type this code to sign in: <strong>{{ .Token }}</strong></p>
   <p>If you did not ask for it, ignore this email.</p>
   ```
   Open **Authentication, then Sign In / Providers, then Email** and check that **Enable email provider** is on. You can change the code length there too (the site accepts 6 to 10 digits). The built-in email sender only allows a few emails an hour, so for real use add your own email service under **Authentication, then SMTP Settings**.
6. **Optional: Google sign-in.**
   1. In the [Google Cloud console](https://console.cloud.google.com), create a project, then an **OAuth client ID** of type **Web application**.
   2. Add this **Authorized redirect URI**: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback` (Supabase shows the exact address on the Google provider page).
   3. In Supabase, open **Authentication, then Sign In / Providers, then Google**, switch it on, and paste the Client ID and Client secret.
   4. In `js/config.js`, set `enableGoogle: true`.
   5. The button on the login page uses Google's own white pill button style (from Google's [sign-in branding guidelines](https://developers.google.com/identity/branding-guidelines)). Please don't change its colors or logo.
7. Commit the `js/config.js` change, merge it into `main`, and open a cafe page on your site.

### Turn on the Community page

After `schema.sql` has run, do the same with the second file: **SQL Editor**, paste all of `supabase/community.sql`, press **Run**. It creates the posts, reactions and reports tables, their security rules, and a public storage bucket called `post-photos` (JPEG only, 2 MB per photo, and people can only add or delete files in their own folder). It is safe to run again.

### Looking after the community

- **Read reports and remove bad posts:** in Supabase, open **Table Editor**. The `reports` table lists what people reported. To remove a post, delete its row from `experiences`. For the Community page, read `post_reports` and delete the post from the `posts` table. Photo files stay in **Storage, then post-photos** until you delete them there.
- **Posts and names are public.** People choose the name shown with their posts, and emails are never shown. Consider adding a short privacy note and community rules before you share the site widely, because you will be holding other people's emails.
- **Editing a post:** there is no edit button on purpose. People delete a post and write a new one.

## Project structure

```
yumcha/
├── index.html      # forwards to /home/
├── home/           # the list of cafes (yumcha/home/)
├── kopi-kawan/ ... # one folder per cafe, made by the script (yumcha/kopi-kawan/)
├── tools/          # build-pages.js and the cafe page template
├── css/styles.css  # styles
├── js/app.js       # list page: filters, sorting, location
├── js/map.js       # map view on the list page
├── js/nearby.js    # Nearby page: real location + live cafes from OpenStreetMap
├── nearby/         # the Nearby page (yumcha/nearby/)
├── js/detail.js    # cafe page
├── js/common.js    # shared helpers (photos, escaping)
├── community/      # the Community page (yumcha/community/)
├── login/          # the Sign in page (yumcha/login/)
├── js/auth.js      # shared Supabase connection, sign out, report dialog
├── js/login.js     # the Sign in page: Google or emailed code
├── js/community.js # experiences on the cafe pages
├── js/feed.js      # the Community page: posts, photos, ratings, reactions
├── js/config.js    # your Supabase project URL and public key
├── js/vendor/      # copies of the Supabase and Leaflet (map) libraries, so no outside download
├── css/vendor/     # Leaflet's own styles
├── supabase/       # schema.sql, community.sql and place_ref.sql: tables and security rules, run once each, in that order
├── data/cafes.js   # sample cafe data
├── images/         # cafe pictures (sample illustrations for now)
├── icons/          # logo and favicons (logo.svg is the master)
└── README.md
```

## Roadmap

- [x] Cafe list with cards and sample data
- [x] Filters (spend, vibe, rating)
- [x] "Nearest" sorting
- [x] Cafe detail page
- [x] Map view
- [x] Accounts, posts and reports (needs the Supabase setup)
- [x] Community page with recommendations, photos, ratings and reactions
- [ ] Replies and comment threads
- [ ] Package as a mobile app

## Contributing

This is a personal learning project. Ideas and suggestions are welcome. Open an issue to share one.

## Author

Made by [@Pie0625](https://github.com/Pie0625).
