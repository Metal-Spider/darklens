# DarkLens — Dark Pattern Detector & Shorts Focus Guard

A privacy-first cross-browser extension (Manifest V3) for **Chrome, Edge, Brave, Firefox, and LibreWolf** that detects manipulative UI **dark patterns** while you shop **and** caps hourly short-form video doomscrolling (YouTube Shorts, Instagram Reels, TikTok, Facebook Reels).

- **100% local & offline** — zero network requests, zero tracking, zero npm dependencies.
- **Shorts Focus Guard** — set a custom **maximum shorts per hour** limit (e.g. `5`, `10`, `15`, `25`, or any number 1–100) across YouTube Shorts, Instagram Reels, TikTok, and Facebook Reels. Tracks a rolling 60-minute window, auto-pauses videos when you hit the cap, and shows a calm Focus Shield with a live unlock countdown.
- **LibreWolf & privacy-browser friendly** — automatic `storage.local` fallback when Firefox Sync is disabled, zero external fonts or CDNs.
- **Tuned for Indian & global e-commerce** — catches patterns common across Flipkart, Amazon, Swiggy, Zomato, BookMyShow, travel portals, and SaaS checkouts (`Platform Fee`, `Secured Packaging Fee`, `Offer Handling Fee`, pre-checked donations/insurance, WhatsApp opt-ins, etc.).
- **Interactive demo included** — test all 7 detectors immediately on the built-in mock storefront.

![DarkLens detecting 12 dark patterns on the MegaKart demo storefront](assets/demo-preview.png)

---

## Quick Start

### Chrome / Edge / Brave / Vivaldi
1. Clone this repository:
   ```bash
   git clone https://github.com/Metal-Spider/darklens.git
   ```
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the `darklens` folder.

### Firefox & LibreWolf
1. Build the Firefox/LibreWolf bundle (zero dependencies, requires Node.js 20+):
   ```bash
   cd darklens
   node scripts/build.mjs firefox
   ```
   This generates `dist/firefox/` and `dist/darklens-firefox.xpi`.
2. **Temporary install (quickest for testing):**
   - Open `about:debugging#/runtime/this-firefox`
   - Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`
3. **Permanent install in LibreWolf (or Firefox Developer Edition / Nightly):**
   - Open `about:config`, set `xpinstall.signatures.required` to `false` (or sign the `.xpi` via [addons.mozilla.org](https://addons.mozilla.org/developers/) for standard Firefox)
   - Open `about:addons` → gear icon → **Install Add-on From File…** → select `dist/darklens-firefox.xpi`
4. **Site access tip:** In Firefox/LibreWolf MV3, if DarkLens does not auto-scan a page right away, click the Extensions (puzzle) button → **DarkLens** → **Always Allow on This Site** (or grant all-sites permission in `about:addons` → DarkLens → **Permissions**).

### Try the Built-In Demo Shop
```bash
cd darklens
python -m http.server 8000
# Open http://localhost:8000/demo/index.html
```

---

## Detected Dark Patterns (7 Categories)

| Detector | Severity | What it catches | Examples |
| :--- | :---: | :--- | :--- |
| **Fake Urgency** (`urgency`) | High | Countdown clocks paired with sales pressure, artificial deadlines, and timers that reset across reloads | `Flash Sale ends in 04:59`, `Order within 5 minutes` |
| **Confirmshaming** (`confirmshaming`) | High | Guilt-tripping copy on opt-out buttons or links | `No thanks, I prefer paying full price`, `I'll risk it without protection` |
| **Pre-Selected Add-Ons** (`preselected`) | High | Checkboxes/switches pre-ticked for paid extras, donations, or marketing | `Extended Warranty (+₹499)`, `Donate ₹20`, `WhatsApp updates` |
| **Drip / Junk Fees** (`hidden-costs`) | High | Unexpected surcharges added late in checkout (skips `FREE` / `₹0` fees) | `Platform Fee ₹15`, `Secured Packaging Fee ₹59`, `Convenience Fee` |
| **False Scarcity** (`scarcity`) | Medium | Low-stock pressure messages nudging impulse purchases | `Only 2 left in stock`, `Almost sold out`, `Only 1 room left` |
| **Pressured Social Proof** (`social-proof`) | Medium | Unverifiable live viewer counters and purchase toast popups | `43 people are viewing this right now`, `Someone from Mumbai just bought this` |
| **Subscription Traps** (`subscription`) | Medium | Silent trial-to-paid auto-renewals and "Roach Motel" cancellation hurdles | `Automatically renews at ₹299/mo`, `Call support to cancel` |

---

## Shorts Focus Guard (Anti-Doomscroll)

Infinite vertical feeds are one of the most pervasive attention dark patterns on the web. Open the **Focus** tab in the DarkLens popup to:

- Set your **maximum shorts per hour** (`1–100`, with `5 / 10 / 15 / 25` quick presets).
- Track views across **YouTube Shorts**, **Instagram Reels**, **TikTok**, and **Facebook Reels** in a shared rolling 60-minute window (normal long-form YouTube videos and homepages are unaffected).
- Watch a subtle bottom-left progress pill (`Shorts: 4 / 10 this hour`) while browsing.
- Automatically pause playback and display the **Focus Shield** once you hit your hourly cap, with a live countdown until the oldest view expires, a **Leave Shorts Feed** button, and a 3-second mindful-friction **Allow 5 more** override.

---

## How It Works

```mermaid
flowchart LR
    A["Page DOM + MutationObserver"] --> B["dom.js\n(Visible text & form helpers)"]
    B --> C["7 Modular Detectors\n(src/detectors/*.js)"]
    C --> D["scanner.js\n(Dedupe & 0–100 Score)"]
    D --> E["highlighter.js\n(Outlines, Tooltip & Pill)"]
    D --> F["service-worker.js\n(Live Toolbar Badge)"]
    D --> G["Popup UI\n(Score Ring, Filters, JSON Export)"]
```

- **False-positive guards**: Context-aware checks ignore media durations (`video duration: 06:42`), timestamps (`10:30 AM IST`), neutral decline buttons (`No thanks`), benign checkboxes (`Same as billing address`), and waived fees (`FREE (₹0)`).
- **Zero-dependency core**: All detectors share a lightweight isolated-world namespace (`globalThis.DarkLens`), so you can load the repo directly into Chrome without bundlers or `node_modules`.
- **Dynamic pages**: A debounced `MutationObserver` re-scans React/SPA checkouts and modals as they load, ignoring DarkLens's own UI attributes.

---

## Project Structure

```text
darklens/
├── manifest.json                 # Chrome / Chromium Manifest V3 config
├── manifests/
│   └── firefox.json              # Firefox & LibreWolf Manifest V3 config (gecko ID + event page)
├── scripts/
│   └── build.mjs                 # Zero-dependency packager -> dist/chrome (.zip) & dist/firefox (.xpi)
├── icons/                        # Extension icons (16, 32, 48, 128px)
├── src/
│   ├── core/
│   │   ├── namespace.js          # Detector registry & severity weights
│   │   ├── dom.js                # Visibility, text walking & label helpers
│   │   ├── scanner.js            # Orchestrator, deduplication & scoring
│   │   └── shorts-guard.js       # Rolling 1-hour Shorts/Reels focus limiter
│   ├── detectors/                # 7 independent pattern detectors
│   ├── content/
│   │   ├── content.js            # Boot, sync/local storage fallback & MutationObserver
│   │   ├── highlighter.js        # Non-destructive outlines, tooltip & page pill
│   │   └── content.css           # Scoped dark-theme overlay styles
│   ├── background/
│   │   └── service-worker.js     # Per-tab toolbar badge count & color
│   └── popup/                    # Extension popup (score ring, filters, toggles, JSON export)
├── demo/
│   └── index.html                # Interactive "MegaKart" test storefront (works standalone too)
└── tests/
    ├── mini-dom.mjs              # Zero-dependency DOM shim for CI
    ├── detectors.test.mjs        # Unit, demo-page & cross-browser manifest tests
    └── shorts-guard.test.mjs     # Shorts Focus Guard URL, window & limit tests
```

---

## Running Tests & Builds

Requires **Node.js 20+** (zero npm dependencies):

```bash
# Run unit & manifest parity tests
node --test tests/*.test.mjs

# Build dist/darklens-chrome.zip and dist/darklens-firefox.xpi
node scripts/build.mjs
```

---

## Roadmap

- [x] Firefox & LibreWolf Manifest V3 build (`.xpi` + `storage.local` fallback)
- [ ] Optional on-device / BYO-LLM classifier toggle for subtle deceptive copy
- [ ] Crowdsourced community report log (anonymized domain scores)
- [ ] Cookie-banner asymmetry detector ("Accept All" vs hidden "Manage Preferences")

## License

MIT — see [LICENSE](LICENSE).
