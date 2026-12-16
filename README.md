<img src="assets/icon.svg" width="64" height="64" alt="">

# Gym Log

A phone app to log workouts, meals and bodyweight. It works offline and installs to your home screen. All data stays on your phone.

## What's in it

| Tab | What it does |
| --- | --- |
| **Workout** | Suggests today's day (Push → Pull → Legs) and walks you through it in plan order: the next exercise opens on its own, and after you finish one it moves on and starts the rest timer. Machine taken? Tap any other exercise; skipped ones come back around. Each shows last time and the hint ("Add weight" or "Same weight"). |
| **History** | Every workout day, newest first. Tap a day to open it and see each exercise, weight, reps and notes. Edit or delete from there. |
| **Meals** | Scan a barcode or add meals by hand, and re-add past ones with one tap. Shows today's protein and calories against your targets, plus a bodyweight log with a 7-day average. |
| **Plan** | Edit, add, reorder, pause or delete exercises. |
| **Settings** | Change targets. Export or import a backup. |

**"Add weight"** shows when every planned set hit the top of the rep range. A blank set counts as a miss.

## Run it on your computer

You need Python (already installed).

```sh
python -m http.server 8000
```

Then open <http://localhost:8000>. Stop the server with `Ctrl+C`.

Run the tests (needs Node):

```sh
npm test
```

## Put it on your phone (GitHub Pages)

Offline mode and "Add to Home Screen" only work over `https://`. GitHub Pages gives you that for free.

1. Create an empty repo on GitHub called `gym-log`.
2. Push this code:
   ```sh
   git remote add origin https://github.com/<you>/gym-log.git
   git push -u origin master
   ```
3. On GitHub, open the repo, then go to **Settings → Pages**. Under "Build and deployment", pick **Deploy from a branch**, then branch `master`, folder `/ (root)`, then **Save**.
4. Wait about a minute. Your app is at `https://<you>.github.io/gym-log/`.
5. Open that link on your phone and install it:
   - **iPhone (Safari):** Share button, then **Add to Home Screen**.
   - **Android (Chrome):** the ⋮ menu, then **Install app** (or **Add to Home screen**).

On free GitHub plans the code is public. Your workout data is not: it never leaves the phone.

### Quick try on your Wi-Fi (no install)

Run `python -m http.server 8000`, then open `http://<your-PC-IP>:8000` on your phone. You can find the IP with `ipconfig` (look for "IPv4 Address"). The app works, but it can't install or run offline over plain `http://`.

## Updating the app

Edit the code, then commit and push. The phone uses the saved copy first and fetches the new one in the background, so **the update shows up the second time you open the app**.

## Backups

- Data is stored per web address. The `localhost` app, the Wi-Fi one and the GitHub Pages one each have their own data.
- To move data, or to keep it safe: **Settings → Export**, then **Import** on the other one. Import replaces everything.
- **iPhone:** install the app to the home screen. If you only use it in a Safari tab, Safari may wipe the data after about 7 days without a visit.

## Gotchas

- The rest timer can't beep while the screen is locked. It catches up when you unlock.
- Vibration only works on Android.
- Barcode scanning needs internet. Food data comes from [Open Food Facts](https://world.openfoodfacts.org), a free, open database. Some products (often US store brands) aren't in it yet: add those by hand once and they show up in Quick add.
- On iPhone, the barcode reader loads from a CDN the first time you scan.
- Pull-ups: log only the added weight. Plank: reps are seconds. These rules are in the plan notes, so you can edit them.

## Files

| File | Job |
| --- | --- |
| `index.html` | Page shell and tab bar |
| `styles.css` | Look and layout, built for a phone first |
| `app.js` | Screens and buttons |
| `logic.js` | Pure rules: next-time hint, day rotation, totals (tested in `tests/`) |
| `scan.js` | Barcode scanning and food lookup |
| `db.js` | Saves data in IndexedDB, the browser's built-in database |
| `seed.js` | Starting plan and targets, used on first launch only |
| `sw.js` | Service worker: keeps the app working offline |
| `manifest.webmanifest` | Name and icons for installing |
