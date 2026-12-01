# RoadLog (Supabase + Cloudflare Pages, installable phone app)

Daily car journey log. Real accounts (email + password), private data per user, profile photo, monthly PDF report.
Works online and offline: journeys are saved on the phone first, then synced to Supabase automatically.

## Files
- `index.html`     page structure, icons and install tags
- `styles.css`     all styling
- `app.js`         all logic: accounts, offline storage, sync, screens, PDF
- `config.js`      YOUR Supabase URL and anon key (edit this)
- `schema.sql`     database tables and security rules (run once in Supabase)
- `manifest.json`  makes the app installable on a phone
- `sw.js`          service worker: lets the app open with no internet
- `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-32.png`, `icon.svg`, `icon-maskable.svg`: app icons (all sit next to index.html, no subfolder)
- `favicon.svg`    browser tab icon
- `_headers`       Cloudflare Pages headers (keeps sw.js and manifest.json fresh)

## 1. Supabase setup
1. Create a project at https://supabase.com.
2. SQL Editor > New query > paste all of `schema.sql` > Run. (Check Table Editor: you should see `profiles` and `trips`.)
3. Project Settings > API: copy **Project URL** and **anon public** key into `config.js`. Never use the `service_role` key.
4. Authentication > Providers > Email: keep "Confirm email" on, minimum password length 8.
5. Authentication > URL Configuration: set **Site URL** to your Cloudflare address (for example `https://roadlog.pages.dev`) and add it under **Redirect URLs**.
6. For real users, add your own SMTP sender (Project Settings > Authentication > SMTP). The built-in sender allows only a few emails per hour.

## 2. GitHub
In the project folder (rename `master` to `main` first if needed):

    git init
    git add .
    git commit -m "RoadLog"
    git branch -M main
    git remote add origin https://github.com/YOUR-NAME/RoadLog.git
    git push -u origin main

Make sure every file in this folder (all the icon files, `sw.js`, `manifest.json`, `favicon.svg`) is in the commit. If you upload on the GitHub website, upload ALL files from inside the folder.

## 3. Cloudflare Pages
Workers & Pages > Create > Pages > connect the GitHub repository. Framework preset: None. Build command: leave empty. Output directory: `/` (or leave empty).
After every `git push`, Cloudflare redeploys. Phones pick up the new version the next time the app opens with internet.

## 4. Install on a phone
- Android (Chrome): open your Cloudflare address, then Profile > **Install RoadLog**, or menu > Install app.
- iPhone (Safari): Share button > **Add to Home Screen**.
Open the app once with internet so it can save its files, then it also opens with no internet.

## How offline works
- Every journey and profile change is saved on the phone immediately, then queued and sent to Supabase when there is a connection. Nothing is lost if the signal drops.
- The top bar shows `Saved`, `Offline`, `Syncing…` or `N to sync`.
- You can open the app and add journeys with no internet after you have logged in once on that phone.
- Creating an account, the first log in, password reset and changing the password need internet.
- If a sync fails for a non-network reason (for example the tables are missing), a banner shows the real error text and a **Try again** button. The changes stay safe on the phone.
- Logging out is blocked while changes are still waiting to sync, so nothing is lost.

## Troubleshooting
- Banner says the tables are missing: run `schema.sql` again in the Supabase SQL Editor.
- Banner says `permission denied for table trips`: run the GRANT lines at the bottom of `schema.sql` (or the whole file again).
- Banner mentions security rules: run `schema.sql` again (it recreates the policies).
- No install option on the phone: Profile > **Check why install is not available** lists exactly what is missing.
- Banner mentions an invalid API key: check the URL and anon key in `config.js`.
- App does not update on a phone: open it once with internet and close it, or raise `VERSION` in `sw.js` (for example `roadlog-v3`) and push.
- No install button: it needs https (Cloudflare gives you this) and the icon files must be deployed. Test: open `your-site/icon-192.png`, it must show the icon.
