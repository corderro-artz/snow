# A Little Winter World

An interactive snowglobe that treats the screen as the glass of a snowglobe. A real 3D figure drifts in liquid while pixel snow and pastel glitter follow the device's gravity. No account, backend, third-party scripts, music or analytics. Every model is loaded locally from the built site.

## Open on Windows

Requires Node.js 24+ and npm. Double-click **Start.cmd** and open **http://127.0.0.1:4173/** in your browser, or:

```powershell
Set-Location <your-local-clone>
npm ci
npm start
```

Stop the local server with Ctrl+C. `npm run dev` watches changes, rebuilds and serves only the production bundle on loopback; refresh your browser after a build. `npm run preview` serves an existing build. Do not run a generic web or file server in the repository root.

## Controls

- Tilt the device to change gravity; turn it over to reverse the direction. The model and particles conserve motion rather than moving with the camera.
- On a touch-capable phone or tablet over HTTPS, the globe listens for tilt and shake immediately. Browsers that require permission ask on the first touch of the globe; tap **Allow** if prompted. The permission touch never shuffles Ashley. Dragging always works. Turn motion off or back on under **Settings**; an off choice or denial is remembered. Reduced-motion mode never enables sensors. Desktop mouse users can still explicitly enable tilt. Offline and Home Screen launches use the same rules; the browser controls permission.
- Shake gently or press **Stir snow**. Snow and finer glitter have different settling speeds. The body uses soft wall contacts and approximated flake contact, not a full fluid solve.
- Tap the figure or press **Shuffle outfit** to choose a random complete outfit. The scene stays text-free; no note or greeting is shipped. Use the three small controls for Wardrobe, Goodies, or Settings; only one panel is open at a time. Press Escape or click outside to dismiss.
- Desktop pointer drag gives both the figure and the liquid more momentum. Touch keeps the gentler tilt response.
- Snow amount controls the active count (0–1,200). Ground buildup sets the maximum settled share of snowflakes (excluding glitter); once the limit is reached, new arrivals recirculate to the top. Shake or turn the globe to release the pile.
- Select a pastel mixed palette, white, pink, blue or a custom snow color. Choose from five wallpapers. Display preferences are stored only in this browser; Reset restores defaults.
- Free float is the default figure movement: tilt, shake or drag to drift throughout the globe, then settle and gently return home to center after a short inactivity grace. Renewed meaningful tilt, dragging or shaking interrupts the return. Center orbit is available in Settings for a gentle centered spring motion. Expand Motion sensitivity to set tilt, shake / stir, pointer drag and roll / tumble independently from 0% to 200%; values are stored in this browser and Reset to original restores 100% and Free float. Free roll is enabled by default. Vigorous drags, tilts, shakes and impacts impart angular momentum in all three dimensions. Liquid damping gradually settles the figure upright and front-facing. Free roll can be turned off in the settings. The original rainbow-heart tank is the default for fresh sessions and Reset to original; existing saved looks are otherwise preserved. Reduced motion is still by default. Looks, color and wallpaper controls remain usable; no continuous rendering. A neutral ornament and wallpaper remain available if WebGL is unavailable.

## Wardrobe

Open **Wardrobe** using the shirt icon. Pick Hair, Tops, Bottoms or Shoes. Her entire figure stays above the picker on phones or beside it on larger screens. Closing the wardrobe returns the figure to the running snow simulation. The preview tiles are rendered from the same voxel models, not flat concept drawings. Pick a hair base and face-framing streak separately, or choose **Match base**. Under **Shoes → Barefoot**, choose a nail color. A tap on the figure or **Shuffle outfit** randomizes her outfit without touching the weather. Your last successful outfit is remembered on this browser; no account or upload.

The closet has 18 tops, 18 bottoms, and eight one-piece looks: six dresses, denim overalls, and a utility jumpsuit. Wear a one-piece in place of the top and bottom; return to your previous separates whenever you like. Twelve hairstyles, six hair base colors, five streak hues, optional glasses, six shoes, and four barefoot finishes combine with either. The **Hair streaks** switch remembers the last chosen hue. **Patchwork tattoos** toggles the ink on exposed arms and legs without changing fabric. The Details tab offers independent lipstick and fingernail polish, including Natural, without changing toe polish. Both switches persist across reloads. Shuffle can choose a look with or without face-framing streaks; it keeps the tattoo setting. Santa hat and crown fit each hairstyle independently of glasses. The original rainbow-heart tank is still the first-visit default. A look loads only its three or four required native NFTY modules plus optional glasses; pigment changes reuse the selected geometry. A complete outfit replaces the old one only when all parts are ready; a failed load leaves the old outfit visible.

## Customize the keepsake

Edit **public/keepsake.json**. It contains the display label, original full-look fallback list, and the optional name of the public wardrobe catalog. The live state list accepts entries with `id`, `label` and a relative `model` path under `models/`. Use lowercase stable file names where possible.

- Export each approved NFTY look as a standalone binary glTF 2.0 file with embedded textures/buffers. Keep Y up, front toward +Z, identical coordinate origin, units and scale for all variants. The first state's bounds determine the shared camera framing and pivot; subsequent poses do not jump in size.
- Place only finished shareable exports in `public/models/`. Keep source photos, NFTY authoring files, Cookbooks, recipes, private metadata, personal provenance and intermediate lookbooks out of Git. `.local-assets/`, `private/`, `.qa/` and common NFTY source extensions are ignored.
- The eight original combined looks remain available as a fallback if the modular catalog cannot load. The gallery otherwise uses the native modules listed in **public/wardrobe.json**. Only approved exports, the thumbnail sheet and public presentation data belong there. A neutral ornament remains available if WebGL is unavailable.
- Do not publish until the owner has approved the final likenesses. A normal GitHub Pages site and everything downloaded by the browser is public.

## Phone/tablet checks

`npm run preview:lan` explicitly exposes **only built, allowlisted assets** to your trusted LAN at port 4173. Ordinary HTTP on a LAN IP can verify touch, rendering and poses; it usually **cannot** grant physical sensor access. Use a trusted HTTPS origin on the actual phone/tablet for tilt/shake testing (for example the eventual approved GitHub Pages site). A desktop emulator cannot validate the device's actual sensor permission dialogs or hardware.

Acceptance pass: iOS Safari and Android Chrome; portrait, both landscape rotations, flat and inverted; permission accepted/denied; no-sensor drag; shake then settle; tap to change looks; menu keyboard/focus and close; reduced motion; rotate/resize and background/foreground. Inspect normal views at readable sizes, not just tiny test thumbnails.

## Verify and host

```powershell
npm test
npm run build
npm run test:e2e
```

Tests use installed Microsoft Edge on Windows; install Playwright Chromium on Linux (`npx playwright install --with-deps chromium`). The browser suite serves the production build under `/snow/`, mimicking a GitHub Pages project path. Set `SNOW_CAPTURE=1` to save normal-size screenshots under ignored `.qa/`. No physical-device or published-host claim is implied by headless tests.

The Vite build copies the declared models and public ornaments, not an entire source tree. The preview serves only the generated page, referenced script/style and manifest assets. A GitHub Actions workflow is prepared, **not activated**: after approving publication, choose Pages → GitHub Actions for the intended repository. PRs validate; a main push/dispatch can deploy the reviewed `dist/` only. A private Git repository does not automatically make a Pages site private.

## Structure

`src/physics.ts` deterministic fixed-step dynamics and frame conversion; `src/motion.ts` sensor permissions, fallbacks, shake detection; `src/scene.ts` voxel/particle instancing, GLB lifetime, frame budget and foliage; `src/main.ts` input/state/accessible settings; `src/preferences.ts` validated browser-only preferences; `tools/public-assets.mjs` release asset allowlist; `tools/preview-core.mjs` dist-only server.

## Install & offline

Open the HTTPS Snowglobe link in Safari (iPhone/iPad: **Share → Add to Home Screen**, select **Open as Web App** if offered) or an install-capable Android/desktop browser (browser menu → **Install**). There is no account or app store. Use **Settings → Install & offline** to see readiness: the original look and previously worn pieces work offline on this device after the first online visit. Choose **Save all looks offline** before disconnecting to make every outfit available. Device storage limits or clearing site data can remove downloaded files.

The worker, manifest, cache names and paths are scoped to this project. Versioned, integrity-checked resources stay together; after a release, close all open Snowglobe windows and reopen to switch to the prepared update. Save the full offline wardrobe again after an update if needed. Sensor permissions still depend on the browser/device, even after installation. Secure HTTPS (or same-device localhost) is required; a plain LAN-IP preview is not installable.
### Box of goodies

Open **Goodies** using the gift-box icon. Drop in hot coffee, iced coffee, a ball of wool, or an Almond Joy, one of each. Tap the same card to remove or re-add it. Tap a floating treat to nudge it; drag, tilt or stir to tumble the whole globe. Your selection is saved on this device; **Reset to original** returns all goodies to the box. The original Ashley look starts with an empty globe. Goodies are loaded on demand. **Save all looks offline** also prepares every goodie for offline use.
