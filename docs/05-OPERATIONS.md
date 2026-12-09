# 05 — Operations guide (provider)

You (the provider) are the only one who can create client businesses. Clients cannot sign up themselves.

## Admin website

**https://bsl-store-api.vercel.app/admin** — username `admin`.

| Task | Where |
|---|---|
| Create a client (business + owner login) | **+ New client**. Give the owner: business code, their phone, the password shown. |
| See employee accounts, phones, last activity | Client list (Employees = active / limit) and **Manage** |
| Lock access (e.g. unpaid) | **Lock** in the list. Phones stop on their next contact with the server, and within 7 days at most even if kept offline. Data is kept. **Unlock** restores access with no re-login. |
| Limit employee accounts | Manage → *Max employee accounts* (includes the owner). The owner gets "User limit reached" beyond it. |
| Track payment | Manage → *Paid until*. Overdue clients are flagged in the list (locking stays manual). |
| Load products / retailers | Manage → *Import (CSV)*. Download the template, fill it in Excel, save as **CSV UTF-8**. A file with any bad row imports nothing and lists the rows to fix. |
| Owner forgot password | Manage → *Reset password* |
| Get a client's data | Manage → *Download all data (JSON)* |
| Remove a client | Manage → *Delete client permanently…* (type the business code). Irreversible: download the data first. |

### Changing the admin password

```bash
npm run admin:hash -w @mm/server -- "new-strong-password"
cd deploy/vercel
vercel env rm ADMIN_PASSWORD_HASH production --yes
vercel env add ADMIN_PASSWORD_HASH production --sensitive   # paste the hash
vercel deploy --prod
```
Also update `apps/server/.env` for local runs. The password itself is never stored, only its scrypt hash.

## Client branding

Admin site → client → **Manage → Branding**: pick the brand colour and upload their logo (PNG/JPEG; it is resized to 192 px in your browser).
Their app then shows their logo, business name and colours on the home screen, settings and unlock screen. Phones pick it up on their next sync.
The phone's app-drawer icon and name stay **BSL Store** (one APK for all clients).

## Releasing an app update (no Play Store, no USB)

1. Raise `version` and `android.versionCode` in `apps/mobile/app.json` (e.g. 1.0.1 / 2 → 1.0.2 / 3).
2. Write what changed in `apps/mobile/release-notes.txt` (shown in the update prompt).
3. Build: `powershell -ExecutionPolicy Bypass -File scriptsuild-android-apk.ps1 -Fast` (drop `-Fast` after adding native modules if a build misbehaves).
4. Publish: `npm run deploy:vercel -w @mm/server`. This uploads the APK and `/app/latest.json` with the server.

Every phone checks `/app/latest.json` when the app starts (and via Settings → *Check for updates*), shows **Update available**,
downloads the APK and opens Android's installer. The first time, Android asks the user to allow installs from BSL Store.
Because every build is signed with your key, updates install over the old app and keep all data.
The admin site header shows the current version with a **Download APK** / **Copy link** you can send to new clients.



| Piece | Where |
|---|---|
| API + admin site | Vercel project `bsl-store-api`, one function in `sin1` (Singapore) |
| Database | Neon Postgres (free plan), `sin1`, provisioned via Vercel Marketplace (`bsl-store-db`) |
| Secrets | Vercel env vars: `JWT_SECRET`, `BACKUP_MASTER_KEY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` (+ Neon's `DATABASE_URL`) |

Redeploy after server changes:

```bash
npm run deploy:vercel -w @mm/server     # bundles apps/server into deploy/vercel and deploys to production
```

Free-plan limits to watch as you grow: Neon free storage/compute hours, Vercel Hobby function limits. Vercel's Hobby plan is for non-commercial use; since you charge clients, move the project to **Vercel Pro** before going commercial. Neon's paid plans add longer point-in-time restore.

Backups: Neon keeps a short point-in-time restore window on the free plan. For each client you can also download a full JSON export from the admin site. Do this regularly for paying clients (e.g. monthly).

## Building the Android app

The app talks to the API URL baked in at build time (`EXPO_PUBLIC_API_URL`, set in `apps/mobile/eas.json`).

### Build the client APK on this PC (one command)

```powershell
powershell -ExecutionPolicy Bypass -File scriptsuild-android-apk.ps1
# → dist\BSL-Store-<version>.apk  (signed with your release key, talks to https://bsl-store-api.vercel.app)
```

Before each new release, raise `version` and `android.versionCode` in `apps/mobile/app.json`, otherwise phones won't treat it as an update.

What the script relies on:
- **Your release key:** `%USERPROFILE%\BSL-keyssl-release.keystore` + `signing.properties`. **Back up this folder somewhere safe (not in the project).** Every future update must be signed with the same key, or phones refuse to install it over the old app.
- **Short build folder `C:` and CMake 3.31 / ninja 1.12 in `C:-tools\cmake`:** React Native's native code creates paths longer than Windows' 260-character limit, and the Android SDK's bundled CMake 3.22 / ninja 1.10 can't handle them.
- **`~/.gradle/init.d/sm-local-mirror.gradle`** (your global Gradle setup) serves `react-android`/`hermes-android` from `~/.sm-maven`. The release AARs were added there, checksum-verified against the mirror's own `.module` files.
- `ALLOW_HTTP=1` (see `app.config.ts`) is only for test builds against an `http://` dev server. The script never sets it.

### Alternative: Expo cloud build

```bash
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview      # .apk
npx eas-cli@latest build -p android --profile production   # .aab for the Play Store
```

### Quick testing without building: Expo Go

```bash
cd apps/mobile
$env:EXPO_PUBLIC_API_URL="https://bsl-store-api.vercel.app"
npx expo start          # scan the QR code with the Expo Go app on an Android phone
```
Everything works in Expo Go except background sync (foreground sync still runs).

iOS builds need a Mac with Xcode, or `npx eas-cli build -p ios` with an Apple Developer account. They can't be built on Windows.
