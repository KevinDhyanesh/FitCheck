<div align="center">

<img src="public/brand-mark.svg" alt="Fitcheck logo" width="88" height="88" />

# Fitcheck

**Stop guessing. Start fitting.**

A digital fitting studio that compares your measurements with a brand’s size chart to find your closest size.

![Node.js](https://img.shields.io/badge/Node.js-22%2B-20221d?logo=nodedotjs&logoColor=d2f34c)
![JavaScript](https://img.shields.io/badge/JavaScript-ES_Modules-20221d?logo=javascript&logoColor=d2f34c)
![OCR](https://img.shields.io/badge/OCR-Tesseract.js-20221d)
![Storage](https://img.shields.io/badge/Storage-Browser_Local_Storage-20221d)
![Status](https://img.shields.io/badge/Status-Local_Prototype-d2f34c?labelColor=20221d)

[Getting started](#-getting-started) · [Features](#-highlights) · [Architecture](#-architecture) · [Testing](#-testing) · [Roadmap](#-roadmap)

</div>

> [!NOTE]
> Fitcheck provides **rule-based fit estimates**, not a guarantee of comfort or sizing accuracy. Size charts are read by an AI vision model when one is configured, with on-device OCR as the fallback.

---

## 📸 Screenshots

![Fitcheck studio on desktop](docs/screenshots/studio.png)

<table>
<tr>
<td width="62%" valign="top"><img src="docs/screenshots/results.png" alt="Fit score, closest size and size breakdown" /><br><sub><b>Results.</b> Fit score, closest size and a per-size breakdown.</sub></td>
<td width="38%" valign="top"><img src="docs/screenshots/chart.png" alt="Product link, chart upload and filters" /><br><sub><b>The piece.</b> Paste a product link or upload a size-chart photo.</sub></td>
</tr>
</table>

<p align="center"><img src="docs/screenshots/mobile.png" alt="Fitcheck on a phone" width="300" /><br><sub><b>Mobile.</b> The same studio on a phone.</sub></p>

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
Upload a chart photo. The reader enhances small text, reconstructs table rows and rereads uncertain numeric cells before comparing sizes.

</td>
<td width="33%" valign="top">

### 🧵 A fitting studio
An open specification-sheet layout, oversized type and a garment illustration with rotation controls and measurement guides.

</td>
</tr>
<tr>
<td valign="top">

### 🔗 Import a product
Paste a public HTTPS product link to look for an accessible HTML size table. Failed imports keep your existing chart intact.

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
  Photo["Size-chart photo"] --> OCR["Browser OCR and image enhancement"]
  OCR --> Parse["Chart parsing and unit conversion"]
  URL["Product URL"] --> Server["Local Node.js API"]
  Server --> Store["Retailer HTML page"]
  Store --> Server
  Server --> Parse
  Parse --> Fit["Browser fit scoring"]
  Body["Measurements and fit preference"] --> Fit
  Fit --> Result["Score, closest size and reasoning"]
```

| File | Responsibility |
|---|---|
| [`server.mjs`](server.mjs) | Static routes, health check, product import, parsing and comparison endpoints. |
| [`extract.mjs`](extract.mjs) | Product details (JSON-LD, meta tags), HTML and embedded-JSON tables, dual-unit columns, fractions, half widths and transposed tables. |
| [`vision.mjs`](vision.mjs) | Optional Claude reader for chart images and product-page text, using a strict JSON schema. |
| [`fit.mjs`](fit.mjs) | Shared fit scoring, garment ease, body ranges and measurement reasoning. |
| [`public/app.js`](public/app.js) | Form state, saved settings, photo preparation, chart selection and result rendering. |
| [`public/photo-table.mjs`](public/photo-table.mjs) | On-device OCR helpers: rebuild size tables from recognised words, reread unclear cells and validate rows. |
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
| Recognition | Tesseract.js 5.1.1, loaded on demand from a CDN |
| Image preparation | Browser Canvas and ImageBitmap APIs |
| Persistence | Browser local storage |
| Testing | Built-in Node.js test runner and assertions |
| Visual interaction | Lightweight SVG/CSS garment with perspective and measurement guides |

There is no frontend framework, database, API key or server npm dependency required for the current implementation.

</details>

---

## 🚀 Getting started

**Requirement:** Node.js 22 or newer.

```bash
git clone https://github.com/KevinDhyanesh/FitCheck.git
cd FitCheck
npm start
```

Open **http://127.0.0.1:3000/**. Keep the server terminal open while using the app.

### AI chart reader (recommended)

On-device OCR struggles with real size charts: coloured header bands, merged cells, ranges like `81–86`, two units side by side, or charts that are only a picture on the store page. With an Anthropic API key, Fitcheck sends the chart image (or the product page text) to Claude and gets back a structured table, which is then converted and checked by the same parser as everything else.

```bash
npm install
# macOS / Linux
ANTHROPIC_API_KEY=sk-ant-... npm start
# Windows PowerShell
$env:ANTHROPIC_API_KEY="sk-ant-..."; npm.cmd start
```

Get a key at https://console.anthropic.com. Optional settings: `FITCHECK_MODEL` (default `claude-opus-5-5`), `FITCHECK_VISION=off` to force on-device OCR only, `FITCHECK_VISION=on` to use a credential the SDK finds itself (for example `ant auth login`).

With the reader on:

- **Chart photos** go to the server and are read by the model first; if that fails, the browser OCR runs as before.
- **Product links** are parsed for HTML tables, structured product data (JSON-LD), tables hidden inside the page's JSON (Shopify, Next.js) and Shopify's product JSON. If none hold a chart, the page text and then any "size chart" images on the page are read by the model.

Each read costs roughly a cent. Chart images leave your computer when the reader is on; leave the key unset to keep everything local.

### Windows quick start

Double-click **[`Start Fitcheck.cmd`](Start%20Fitcheck.cmd)** in the downloaded project folder. It starts the server and opens the browser when ready. If Fitcheck is already running and responds to its health check, the launcher reuses it.

In PowerShell, you can also run:

```powershell
npm.cmd start
```

> [!IMPORTANT]
> Closing the server terminal stops product-link imports. A page that is already open may still display the interface and run photo comparisons. Start Fitcheck again before importing another link.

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
| **Port already in use** | Reuse the running Fitcheck instance, stop the conflicting application, or choose another port. |
| **Store unavailable / request timed out** | Check the server’s internet connection. Some retailer pages block automated access or load charts with JavaScript; upload the chart photo instead. |
| **Photo reader cannot load** | Internet access is needed to load Tesseract.js and its worker/language assets. Check the connection and retry. |
| **Chart rows could not be read reliably** | Use a larger screenshot cropped to one chart. Keep headers, units and all size rows visible. |
| **Chart unit is uncertain** | Confirm inches or centimetres using the unit-choice buttons. |

</details>

---

## 🧪 Testing

```bash
npm test
```

On Windows PowerShell, use `npm.cmd test` if script execution is restricted.

The suite currently contains **48 tests** and runs on every push and pull request (Ubuntu and Windows) through GitHub Actions. It covers:

- Garment ease, body ranges, tight-fit penalties and missing-measurement handling.
- Inch conversion, HTML extraction, transposed tables and sleeve-length separation.
- Column mapping (shoulder-to-hem length, under-bust), combined and tall sizes, unit notes above tables and choosing the chart that matches the selected filters.
- Between-sizes advice and single-value body charts.
- OCR row reconstruction, targeted numeric rereading and missing-size detection.
- Server routes, private-address rejection, origin and host checks, and HTTPS validation.
- Offline API errors, static-server responses and store error messages.

These checks validate the code paths and fixtures. They do not establish OCR accuracy across every retailer chart or confirm that every live store is reachable.

---

## 🔐 Privacy and boundaries

| Topic | Current implementation |
|---|---|
| **Measurements** | Saved in the current browser when requested and after a completed comparison. The clear-data action removes the saved profile. |
| **Photo processing** | OCR runs in the browser. The app’s photo flow does not upload the image to the local API. |
| **Sizing** | Chart parsing and comparison run in the browser after the page loads. The server also exposes parse/check endpoints for callers. |
| **External connections** | The browser downloads OCR assets from a CDN; the server requests retailer pages for link imports. |
| **Import restrictions** | Public HTTPS URLs only, with DNS validation, private-address rejection, pinned DNS answers, request timeouts and response-size limits. |
| **Hosting** | The server binds to loopback and refuses requests addressed to any other host name, which blocks DNS-rebinding pages. This repository is a local prototype, without authentication or a production multi-user backend. |

**Known limits:** OCR may misread small or complex charts. Fabric stretch, cut, tailoring and personal comfort can change the real fit. The garment illustration does not simulate cloth or body shape. GitHub Pages alone cannot run the Node.js product-import API.

---

## 🗺 Roadmap

| Status | Area | Scope |
|---|---|---|
| ✅ Implemented | Core comparison | Measurements, preferences, units, scores and size reasoning |
| ✅ Implemented | Photo workflow | Enhancement, OCR, row reconstruction, preview and removal |
| ✅ Implemented | Studio interface | Responsive editorial layout and interactive garment guides |
| ✅ Implemented | Recovery | Local parsing/scoring, retained charts after failed imports and startup launcher |
| 💡 Proposed | Image tools | Crop, rotate and zoom before recognition |
| 💡 Proposed | Reading review | Let users correct uncertain size labels or numeric cells |
| 💡 Proposed | Personal fit reference | Compare with a favourite garment’s measurements |
| 💡 Proposed | Import coverage | Retailer-specific adapters and a broader collection of chart fixtures |

Proposed items are ideas for future work and are not available in the current app.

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
