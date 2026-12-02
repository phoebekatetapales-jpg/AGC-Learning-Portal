# AGC Learning Portal

Live: https://agc-learning-portal.vercel.app (deployed by Vercel from the `main` branch).

The learning portal for students, parents, tutors, admins and developers. Accounts and data live in
**Supabase** (project `ciovgnpdhagsbckhqfdg`): everyone signs in with their own email and password, and the
database itself decides what each person can see (`supabase/schema.sql`):

| Role | Sees |
|---|---|
| Super Admin, Developer | Everything, plus the Accounts page |
| Admin | What the Super Admin allows on the Admin access page |
| Tutor | Only students whose **Tutor** field has the tutor's full name |
| Parent, Student | Only their own student |
| New account | Nothing, until the Super Admin gives it a role |

To preview it on your computer, run `npm run dev` in this folder and open http://localhost:8081
(nothing to install; stop with Ctrl+C). The preview uses the same Supabase database as the live site.

## Install as an app

The portal can be installed like an app (it's a Progressive Web App), with no app store:

- **Android, Windows, Mac, Chromebook (Chrome or Edge):** open the portal and tap **Install the app**
  (login page or sidebar), or use the install icon in the address bar.
- **iPhone / iPad:** open the portal in **Safari** → Share → **Add to Home Screen**.
  The portal's **Install the app** button shows these steps.

The app always loads the latest version when online. Offline it opens but shows a message, because
lessons and notes come from the database. Files: `manifest.webmanifest` (name, colours, icons),
`sw.js` (offline copy; change `VERSION` to clear old copies), `js/pwa.js` (install button),
`images/icon-*.png`.

## Connect to Supabase (one-time setup)

1. **Keys.** Supabase → Project Settings → API. Put the **Project URL** and the **publishable** (anon public) key in
   `js/config.js`. (The anon key is meant to be public. Never put the `service_role` key in the portal.)
2. **Database.** Supabase → SQL Editor → New query. Paste all of `supabase/schema.sql` and click **Run**.
   Run it again whenever that file changes (it's safe to re-run).
3. **Links in emails.** Authentication → URL Configuration: set **Site URL** to
   `https://agc-learning-portal.vercel.app` and add `http://localhost:8081` under **Redirect URLs**.
4. **Sign-ups.** Authentication → Sign In / Providers → Email: keep **Allow new users to sign up** on.
   The portal's *Invite someone* form needs it. Anyone who signs up on their own gets no access until
   you give them a role.
5. **First Super Admin.** Authentication → Users → **Add user** (tick *Auto confirm*), then in SQL Editor:
   ```sql
   update public.profiles set role = 'superadmin', full_name = 'Rochelle Concepcion'
   where email = 'YOUR-EMAIL@agctutorials.com';
   ```
6. **Load the starting data.** Log in to the portal as that Super Admin. The *Set up the portal* page offers
   **Load courses** (for going live) or **Load demo data** (for trying it out).
7. **Email sending.** Supabase's built-in email only sends a few emails an hour. Before inviting families,
   connect your own email service under Authentication → Emails → SMTP Settings.

### Adding people

Super Admin → **Accounts** → *Invite someone*: enter their email, name and role (and the student, for parents
and students). They get an email link, log in, and choose a password. People who forget their password use
**Forgot password?** on the login page.

- A tutor's **full name** must match the name typed in students' Tutor field.
- Each account has one role. Someone who is both a tutor and the Super Admin needs two accounts (two emails).

## Folders

```
index.html              The page: loads the stylesheets and scripts below
supabase/schema.sql     Database tables, who-can-see-what rules, and the package renewal function

css/
  base.css              Colour tokens (light + dark mode), fonts, resets
  login.css             Login screens
  layout.css            Sidebar, top bar and main area
  pages.css             Cards, tables, forms, buttons, calendar, badges, accounts

js/                     Loaded in this order; they share one global scope
  helpers.js            Settings and small helpers (dates, money, escaping, toast)
  data.js               Starter data (courses, demo students), permissions and data helpers
  config.js             Supabase URL and anon key
  pwa.js                Install-as-app button (with manifest.webmanifest and sw.js)
  db.js                 Supabase: loads data after sign-in and saves each change
  components.js         UI pieces used by several views
  views/
    student.js          Student pages
    parent.js           Parent pages
    tutor-hours.js      Tutor hours & payments
    calendar.js         Calendar (tutor, admin, super admin)
    tutor.js            Tutor pages
    admin.js            Admin & Super Admin pages
    developer.js        Developer pages and error log
    profiles.js         Student profiles
    accounts.js         Accounts page and first-time setup
  app.js                Navigation, sign-in, rendering and click/form handling (starts the app)

images/logo.jpg
```

## Common edits

| To change… | Edit |
|---|---|
| Colours or dark mode | `css/base.css` (the `--navy`, `--gold`… tokens) |
| A role's pages | the matching file in `js/views/` |
| Sidebar menu for a role | `NAV` and `ALLOWED` in `js/app.js` |
| Who can see or change what | `supabase/schema.sql` (then run it again in the SQL Editor) |
| Package prices | `PACKAGES` in `js/data.js` **and** `renew_package` in `supabase/schema.sql` |
| Starter courses and demo students | `seed()` in `js/data.js` |
| What happens when a button or form is used | `js/app.js` (events section) |

A new script must be added to `index.html` **after** the scripts it depends on.
