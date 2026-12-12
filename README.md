<div align="center">

<img src="public/brand-mark.svg" alt="DripCheck logo" width="88" height="88" />

# DripCheck

**Stop guessing. Start fitting.**

A digital fitting studio that compares your measurements with a brand’s size chart to find your closest size.

![Node.js](https://img.shields.io/badge/Node.js-22%2B-20221d?logo=nodedotjs&logoColor=d2f34c)
![JavaScript](https://img.shields.io/badge/JavaScript-ES_Modules-20221d?logo=javascript&logoColor=d2f34c)
![OCR](https://img.shields.io/badge/Chart_reader-PaddleOCR_on--device-20221d)
![Storage](https://img.shields.io/badge/Storage-Browser_Local_Storage-20221d)
![Status](https://img.shields.io/badge/Status-Local_Prototype-d2f34c?labelColor=20221d)

[Getting started](#-getting-started) · [Features](#-highlights) · [Architecture](#-architecture) · [Testing](#-testing) · [Roadmap](#-roadmap)

</div>

> [!NOTE]
> DripCheck provides **rule-based fit estimates**, not a guarantee of comfort or sizing accuracy. Size charts are read by a deep-learning text recogniser (PaddleOCR) that runs inside your browser: no account, no key, nothing uploaded.

---

## 📸 Screenshots

![DripCheck hero: the liquid wordmark and a 3D tee](docs/screenshots/studio.jpg)

<table>
<tr>
<td width="50%" valign="top"><img src="docs/screenshots/hoodie.jpg" alt="Scrolling the hero turns the tee into a hoodie" /><br><sub><b>Scroll story.</b> The 3D piece melts from tee to hoodie, shirt, sweatshirt and pants as you scroll.</sub></td>
<td width="50%" valign="top"><img src="docs/screenshots/results.jpg" alt="Closest size, fit score and size breakdown" /><br><sub><b>Your size.</b> The closest size, a fit score and every size side by side.</sub></td>
</tr>
</table>

<p align="center"><img src="docs/screenshots/mobile.jpg" alt="DripCheck on a phone" width="260" />&nbsp;&nbsp;<img src="docs/screenshots/chart.jpg" alt="Product link and size chart upload on a phone" width="260" /><br><sub><b>Mobile.</b> The studio and the size-chart drop on a phone.</sub></p>

---

## ✨ Highlights

<table>
<tr>
<td width="33%" valign="top">

### 📏 Your measurements
Enter body measurements in centimetres or inches. Choose close, regular or relaxed fit, and save your profile in the current browser.

</td>
<td width="33%" valign="top">

### 📷 Read a size chart
Upload a chart photo or screenshot. An on-device PaddleOCR model finds every piece of text, DripCheck rebuilds the table from where each piece sits, and cells it is unsure of are read again on their own.

</td>
<td width="33%" valign="top">

### 🧵 A fitting studio
An open specification-sheet layout, oversized type and a garment illustration with rotation controls and measurement guides.

</td>
</tr>
<tr>
<td valign="top">

### 🔗 Import a product
Paste a public HTTPS product link. DripCheck reads HTML size tables, follows the store's size-guide page, and reads size-chart pictures on the page with the same on-device reader. Failed imports keep your existing chart intact.

</td>
<td valign="top">

### 🎯 See your closest size
Get a fit score, the closest chart size and measurement-level reasoning. Missing measurements reduce the reported confidence.

</td>
<td valign="top">

### ⚡ Compare in the browser
Chart parsing and scoring run locally after the page loads. Photo comparisons continue if the backend stops; link imports need it running.

</td>
</tr>
</table>

<details>
<summary><b>Explore all features</b></summary>

| Area | Current behaviour |
|---|---|
| **Measurements** | Height, chest, waist, hips, shoulders, desired top length and inseam, with numeric validation. |
| **Units** | Convert body inputs between cm and inches; detect chart units and ask for confirmation when uncertain. |
| **Filters** | Women / men and tops / bottoms selections, with checks against recognized chart content. |
| **Fit preference** | Close, regular and relaxed preferences adjust the garment ease used in scoring. |
| **Photo input** | PNG, JPG and WebP up to 10 MB; file selection, drag and drop, image preview and removal. |
| **Chart layouts** | Parse supported tables with sizes down the first column or across the header row. OCR success still depends on layout and image quality. |
| **Results** | Score out of 100, closest size, fit label, confidence and an expandable breakdown of chart sizes. |
| **Saved profile** | Measurements and preference stored in browser local storage; clear-data control removes the saved profile. |
| **Interaction** | Garment rotation/reset, focus-driven measurement guides, processing feedback, keyboard focus styles and reduced-motion support. |
| **Recovery** | Distinguish server connection problems from chart-reading failures, and preserve the loaded chart when a product import fails. |

</details>

---

## 🧭 How it works

1. **Measure yourself.** Enter your chest measurement for tops or waist for bottoms. Add relevant measurements to refine the comparison.
2. **Choose your fit.** Select the clothing category, gender filter and preferred fit.
3. **Bring the chart.** Upload a size-chart image or import an accessible product table from a link.
4. **Compare sizes.** Review the score and closest size, then expand the details to see where the garment may feel tight, loose, short or long.

The scoring logic distinguishes **finished garment measurements** from **body-size ranges**. Garment charts are compared using general ease allowances; body charts are compared against the listed body ranges. A score is a heuristic comparison, not a probability.

---

## 🏗 Architecture

A small Node.js HTTP server serves the interface and handles retailer imports. The browser performs OCR, chart parsing and fit scoring, reusing the same parsing and scoring modules exposed by the server API.

```mermaid
flowchart TD
  Photo["Size-chart photo"] --> OCR["On-device PaddleOCR (ONNX Runtime Web)"]
  OCR --> Grid["Table rebuilt from text positions, unclear cells reread"]
  Grid --> Parse["Chart parsing and unit conversion"]
  URL["Product URL"] --> Server["Local Node.js API"]
  Server --> Store["Product page and size-guide page"]
  Store --> Server
  Server -->|HTML table| Parse
  Server -->|chart picture| OCR
  Parse --> Fit["Browser fit scoring"]
  Body["Measurements and fit preference"] --> Fit
  Fit --> Result["Score, closest size and reasoning"]
```

| File | Responsibility |
|---|---|
| [`server.mjs`](server.mjs) | Static routes, health check, product import, parsing and comparison endpoints. |
| [`extract.mjs`](extract.mjs) | Product details (JSON-LD, meta tags), HTML and embedded-JSON tables, dual-unit columns, fractions, half widths and transposed tables. |
| [`fit.mjs`](fit.mjs) | Shared fit scoring, garment ease, body ranges and measurement reasoning. |
| [`public/app.js`](public/app.js) | Form state, saved settings, photo preparation, chart selection and result rendering. |
| [`public/ocr-engine.mjs`](public/ocr-engine.mjs) | Loads the on-device reader (ONNX Runtime Web, esearch-ocr, PaddleOCR models) and reads a picture, rereading skipped or misread cells. |
| [`public/chart-ocr.mjs`](public/chart-ocr.mjs) | Rebuilds the table from text boxes: rows, columns, two-line headers, the chart's unit and notes around it. |
| [`public/photo-table.mjs`](public/photo-table.mjs) | Checks on a read chart: valid rows, gender/clothing mismatch, unit guess. |
| [`scripts/chart-benchmark.mjs`](scripts/chart-benchmark.mjs) | Runs the real reader on the fixture pictures in a headless browser and reports accuracy. |
| [`public/api-client.mjs`](public/api-client.mjs) | Product-import requests, timeout handling and useful connection errors. |
| [`public/style.css`](public/style.css) | Studio styling, responsive layouts, interaction states and reduced-motion rules. |
| [`start-fitcheck.mjs`](start-fitcheck.mjs) | Startup health check, server launch and Windows browser opening. |
| [`test/`](test/) | Scoring, parsing, OCR reconstruction, API and recovery tests. |

<details>
<summary><b>Technology stack</b></summary>

| Layer | Technology |
|---|---|
| Interface | Semantic HTML, CSS and vanilla JavaScript modules |
| Runtime | Node.js 22+ and built-in HTTP, HTTPS and DNS modules |
| Recognition | PaddleOCR PP-OCRv4 models (text detection + English recognition) run with ONNX Runtime Web through esearch-ocr, all served by DripCheck itself |
| Image preparation | Browser Canvas and ImageBitmap APIs |
| Persistence | Browser local storage |
| Testing | Built-in Node.js test runner and assertions |
| Visual interaction | Lightweight SVG/CSS garment with perspective and measurement guides |

There is no frontend framework, database or API key. `npm install` fetches the reader's runtime and models (about 20 MB used at run time).

</details>

---

## 🚀 Getting started

**Requirement:** Node.js 22 or newer.

```bash
git clone https://github.com/KevinDhyanesh/DripCheck.git
cd DripCheck
npm start
```

Open **http://127.0.0.1:3000/**. Keep the server terminal open while using the app.

### Chart reader

The size-chart reader runs entirely in your browser with a PaddleOCR deep-learning model, so it needs no account, key or internet connection once installed, and the same picture always gives the same result. The first read loads the model (a few seconds); later reads take about 2 to 5 seconds.

Run `npm install` once after downloading or updating DripCheck (the Windows launcher does this for you).

### Windows quick start

Double-click **[`Start Fitcheck.cmd`](Start%20Fitcheck.cmd)** in the downloaded project folder. It starts the server and opens the browser when ready. If DripCheck is already running and responds to its health check, the launcher reuses it.

In PowerShell, you can also run:

```powershell
npm.cmd start
```

> [!IMPORTANT]
> Closing the server terminal stops product-link imports. A page that is already open may still display the interface and run photo comparisons. Start DripCheck again before importing another link.

<details>
<summary><b>Use a different port</b></summary>

```powershell
$env:PORT="3001"
npm.cmd start
```

Open the address printed by the server. The default port is 3000.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

| Message or problem | What to do |
|---|---|
| **Cannot reach its server / connection refused** | Run the launcher or `npm.cmd start` in the project folder. Keep that terminal open, then reload the app. |
| **PowerShell blocks npm.ps1** | Use `npm.cmd start` or `node server.mjs`. |
| **Port already in use** | Reuse the running DripCheck instance, stop the conflicting application, or choose another port. |
| **Store unavailable / request timed out** | Check the server’s internet connection. Some retailer pages block automated access or load charts with JavaScript; upload the chart photo instead. |
| **An older DripCheck is still running** | After updating, close every old DripCheck command window (or end *Node.js JavaScript Runtime* in Task Manager), then start DripCheck again. |
| **Chart reader is not installed** | Start DripCheck with the launcher or `npm.cmd start`; both install the reader when it is missing. Or run `npm.cmd install` in the folder. |
| **Chart rows could not be read reliably** | Use a larger screenshot cropped to one chart. Keep headers, units and all size rows visible. |
| **Chart unit is uncertain** | Confirm inches or centimetres using the unit-choice buttons. |

</details>

---

## 🌐 Hosting online (Render)

DripCheck runs on Render's free web service with the included `render.yaml`:

1. Sign in at [render.com](https://render.com) with GitHub and allow access to this repository.
2. Choose **New → Blueprint**, pick this repository and apply. Render builds with `npm ci --omit=dev` and starts `node server.mjs`.
3. Open the `fitcheck-….onrender.com` address it shows. That address is allowed automatically.
4. For your own domain, add it in Render, then set `PUBLIC_HOSTS` to it (comma-separated for several).

When hosted, the server listens on all interfaces, accepts only the configured host names, sends security headers (CSP, HSTS, no framing), rate-limits each visitor (10 product imports, 20 chart pictures and 120 checks a minute) and runs at most 20 store fetches at once (`MAX_OUTBOUND`). Store fetches stay HTTPS-only, with private and local addresses blocked. The free plan sleeps after 15 minutes idle, so the first visit after a quiet spell takes about a minute.

## 🧪 Testing

```bash
npm test
```

On Windows PowerShell, use `npm.cmd test` if script execution is restricted.

The suite currently contains **65 tests** and runs on every push and pull request (Ubuntu and Windows) through GitHub Actions. It covers:

- Garment ease, body ranges, tight-fit penalties and missing-measurement handling.
- Inch conversion, HTML extraction, transposed tables and sleeve-length separation.
- Column mapping (shoulder-to-hem length, under-bust), combined and tall sizes, unit notes above tables and choosing the chart that matches the selected filters.
- Between-sizes advice and single-value body charts.
- Table rebuilding from the reader's recorded output for 16 fixture charts (banded headers, ranges, transposed, dual units, two-line headers, small JPEG, phone-photo skew, product-page screenshot, comma decimals, tight grids), plus gap and misread-cell detection.
- Size-guide link following and chart-picture collection for product links.
- Server routes, private-address rejection, origin and host checks, and HTTPS validation.
- Offline API errors, static-server responses and store error messages.

To check the model itself on the fixture pictures, run `node scripts/chart-benchmark.mjs` (needs Playwright). It currently reads all 16 exactly. These checks do not establish accuracy across every retailer chart or confirm that every live store is reachable.

---

## 🔐 Privacy and boundaries

| Topic | Current implementation |
|---|---|
| **Measurements** | Saved in the current browser when requested and after a completed comparison. The clear-data action removes the saved profile. |
| **Photo processing** | The chart reader runs in the browser. Uploaded photos never leave the page. |
| **Sizing** | Chart parsing and comparison run in the browser after the page loads. The server also exposes parse/check endpoints for callers. |
| **External connections** | None for photos. For link imports the server requests the product page, its size-guide page and size-chart pictures. |
| **Import restrictions** | Public HTTPS URLs only, with DNS validation, private-address rejection, pinned DNS answers, request timeouts and response-size limits. |
| **Hosting** | Locally the server binds to loopback and refuses other host names, which blocks DNS-rebinding pages. Hosted, it accepts only `PUBLIC_HOSTS` (and Render's address), rate-limits each visitor and sends CSP and HSTS headers. There are no accounts: nothing about a visitor is stored on the server. |

**Known limits:** The reader may still misread very small, blurred or handwritten charts; check the numbers it shows. Fabric stretch, cut, tailoring and personal comfort can change the real fit. The garment illustration does not simulate cloth or body shape. GitHub Pages alone cannot run the Node.js product-import API.

---

## 🗺 Roadmap

| Status | Area | Scope |
|---|---|---|
| ✅ Implemented | Core comparison | Measurements, preferences, units, scores and size reasoning |
| ✅ Implemented | Photo workflow | On-device PaddleOCR reader, table rebuilding, cell rereading, preview and removal |
| ✅ Implemented | Studio interface | Responsive editorial layout and interactive garment guides |
| ✅ Implemented | Recovery | Local parsing/scoring, retained charts after failed imports and startup launcher |
| 💡 Proposed | Image tools | Crop, rotate and zoom before recognition |
| 💡 Proposed | Reading review | Let users correct uncertain size labels or numeric cells |
| 💡 Proposed | Personal fit reference | Compare with a favourite garment’s measurements |
| 💡 Proposed | Import coverage | Retailer-specific adapters and a broader collection of chart fixtures |

Proposed items are ideas for future work and are not available in the current app.

---

## 🙏 Credits

The chart reader uses [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv4 models and English dictionary (Apache-2.0), converted to ONNX by [paddle-ocr-onnx-models](https://github.com/ocavue/paddle-ocr-onnx-models), run by [esearch-ocr](https://github.com/xushengfeng/eSearch-OCR) (Apache-2.0) on [ONNX Runtime Web](https://onnxruntime.ai) (MIT).

---

## 📚 Project guide

| Resource | Purpose |
|---|---|
| [`public/index.html`](public/index.html) | Page structure, forms and studio illustration |
| [`fit.mjs`](fit.mjs) | Read the actual fit calculation |
| [`extract.mjs`](extract.mjs) | Read the chart parser and product extractor |
| [`test/`](test/) | Explore expected behaviour through test cases |
| [`public/fonts/Scota-Readme.txt`](public/fonts/Scota-Readme.txt) | Terms accompanying the retained, unused Scota demo font |

**Typography:** the active UI references system fonts—Impact, Arial and Courier New—with fallbacks. Those fonts are not bundled or downloaded by the interface. The retained Scota demo is by Limitype; no commercial licence is included.

<div align="center">
<br />
<sub>Built by <a href="https://github.com/KevinDhyanesh">Kevin Dhyanesh</a> · Measurements over labels.</sub>
</div>
