# RoadLog (Supabase + Cloudflare)

Daily car journey log with real accounts: email and password sign-up with email confirmation, log in, password reset, private data per user, profile photo, and a monthly PDF report.

## Files
- `index.html`  page structure and script tags
- `styles.css`  all styling (colors and fonts are variables in `:root`)
- `app.js`      all logic: Supabase auth and data, screens, PDF report
- `config.js`   your Supabase URL and anon key (the only file you must edit to deploy)
- `schema.sql`  database tables, security rules and sign-up trigger
- `_headers`    basic security headers for Cloudflare Pages

## 1. Set up Supabase
1. Create a project at https://supabase.com.
2. Open **SQL Editor**, paste all of `schema.sql`, and run it.
3. Open **Project Settings > API** and copy the **Project URL** and the **anon public** key into `config.js`.
   Never use the `service_role` key here.
4. Open **Authentication > Providers > Email**: keep "Confirm email" on, and set the minimum password length to 8.
5. Open **Authentication > URL Configuration**: set **Site URL** to your Cloudflare address (for example `https://roadlog.pages.dev`), and add the same address under **Redirect URLs**. Add `http://localhost:8000` too if you test locally. Confirmation and reset links come back to these addresses.
6. For real users, set up your own email sender under **Project Settings > Authentication > SMTP Settings**. Supabase's built-in sender only allows a few emails per hour and is meant for testing.

## 2. Deploy on Cloudflare Pages
Option A, no Git: Cloudflare dashboard > Workers & Pages > Create > Pages > **Upload assets**, then upload this folder.
Option B, Git: push this folder to a GitHub repository, connect it in Pages, leave the build command empty and set the output directory to `/`.
Then update the Site URL in Supabase if your address changed.

## 3. Run locally
    python3 -m http.server 8000
then open http://localhost:8000.

## How it works
- Sign-up: name, email and password. Supabase emails a confirmation link; after confirming, the user logs in.
- Every table has row level security, so a user can only read and write rows that belong to them, even though the anon key is public.
- `km` is computed in the database from the two meter readings, and the database rejects an end reading lower than the start.
- The PDF is made in the browser with jsPDF and downloads directly.

## Good to know
- Email text, redirect addresses and the confirmation setting are managed in the Supabase dashboard, not in this code.
- To delete a user's data, delete the user under Authentication > Users; their rows are removed automatically.
