# Together We Can Hair Salon — Website

A single-page, self-contained website for **Together We Can Hair Salon** (1194 Blue Hill Ave, Mattapan, Boston, MA 02126), with a live booking system that emails the salon and logs every request to a Google Sheet — no backend server, database, or hosting bill required.


## Features

- **Responsive single-page site** — sticky/transparent header, hero, services, gallery, testimonials, booking form, location, footer.
- **Interactive service & price calculator** — clients select services and see a live estimated price range.
- **Before/after slider** — drag-to-reveal comparison, built with pure CSS `clip-path`, no image assets required.
- **Multi-step booking form** — Info → Service & Time → Review, with inline validation and a progress indicator.
- **Serverless booking backend** ([`Code.gs`](./Code.gs)) — a Google Apps Script Web App that:
  - Appends every booking to a Google Sheet with an auto-incrementing **Booking #**
  - Sets a **Status** dropdown per row: `Upcoming` / `Completed` / `Did Not Come`
  - Emails the salon owner and the customer automatically
  - Exposes a `GET` endpoint the site polls to show a live *"X completed today · Y upcoming"* badge
- **LocalStorage backup** — bookings are always saved in the visitor's browser as a fallback, even if the network request fails.
- **SEO-ready** — full `HairSalon` JSON-LD structured data (address, geo-coordinates, phone, price range, service area) in the `<head>`.
- **Accessible by default** — visible focus states, semantic HTML, `prefers-reduced-motion` support.

---

## Tech stack

| Layer      | Choice                                    |
|------------|--------------------------------------------|
| Markup/CSS | HTML5 + [Tailwind CSS](https://tailwindcss.com) (Play CDN) |
| Fonts      | Fraunces (display), Work Sans (body), IBM Plex Mono (data/labels) — via Google Fonts |
| JS         | Vanilla JavaScript, no build step, no framework |
| Backend    | [Google Apps Script](https://developers.google.com/apps-script) Web App + Google Sheets |
| Hosting    | Any static host (GitHub Pages, Netlify, Vercel, or a single `.html` file) |

No `npm install`, no build pipeline — it's one HTML file that runs anywhere.

---

## File structure

```
.
├── index.html                        # The entire website (HTML + Tailwind + JS)
├── Code.gs                           # Google Apps Script backend (Sheets + email)
├── .env.example                      # Documents required Apps Script Script Properties
├── .gitignore                        # Keeps any local .env out of version control
└── README.md
```

---

## Configuration

The booking form works out of the box using localStorage only, until you connect the Google Sheets backend. No credentials are ever stored in this repo — the salon's email lives in Apps Script's own **Script Properties** (its equivalent of environment variables), not in the source code.

1. Create a new Google Sheet.
2. In the Sheet, open **Extensions → Apps Script**, delete the placeholder code, and paste in the full contents of [`Code.gs`](./Code.gs).
3. Set the required config value as a Script Property (see [`.env.example`](./.env.example) for the full list):
   - Click the gear icon **(Project Settings)** in the left sidebar.
   - Scroll to **Script Properties → Add script property**.
   - Property: `OWNER_EMAIL`, Value: the salon's real inbox.
   - Click **Save script properties**.
4. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Authorize the requested permissions (Google will warn the app is unverified — this is expected for your own script; click **Advanced → Go to [project] (unsafe)**).
5. Copy the generated Web App URL (`https://script.google.com/macros/s/.../exec`).
6. In `together-we-can-hair-salon.html`, find the `CONFIG` block near the bottom of the `<script>` tag and paste the URL in:
   ```js
   const CONFIG = {
     SHEET_ENDPOINT: 'https://script.google.com/macros/s/XXXXXXXX/exec',
   };
   ```
7. Submit a test booking on the site and confirm:
   - A new row appears in the **Bookings** tab of your Sheet, with a `Status` dropdown.
   - You and the test email address both receive a confirmation email.

> Every time you edit `Code.gs`, create a **new deployment version** (Deploy → Manage deployments → Edit → New version) for changes to take effect.

---

## Customizing

- **Pricing / services** — edit the `SERVICES` array inside the `<script>` tag in the HTML file (id, name, description, min/max price).
- **Colors & type** — edit the `tailwind.config` block in the `<head>` (`charcoal`, `gold`, `burgundy`, `cream`, font families).
- **Reviews** — edit the `REVIEWS` array in the same script block.
- **Hours / address / phone** — update directly in the HTML markup and in the JSON-LD block in `<head>`.
