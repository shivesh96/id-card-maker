# Generic ID Card Maker (Zero-Dependency Node.js Studio)

A **zero-dependency Node.js** web application for designing, generating, saving, and bulk-creating two-sided ID cards — complete with a **Custom Format Designer**, **QR Code Box & Reader**, **Hindi (Devanagari) fonts + EN→हि typing**, **Excel (`.xlsx` / `.csv`) Bulk Import**, and **editable saved cards**.

> **Note:** The built-in generator uses a generic, non-government **Sample / Organization ID Card** layout meant for personal learning, demos, clubs, employees, students, and event passes. It intentionally does not replicate any government ID format.

---

## Key Features

### 1. Card Generator (`Generator` tab)
- Live front/back card preview powered by `POST /api/render-svg` (rendered safely via Blob URLs).
- **Used-fields-only mode:** When a custom template is active, only the standard/custom fields (and Photo Upload) actually placed in that template are shown.
- **Hindi (Devanagari) fonts & EN→हि typing:** Turn on the `EN→हि (अ)` toggle and press `Space` / `Enter` after any English word to transliterate it to Hindi (uses Google Input Tools API with offline phonetic fallback).
- **Photo upload** with zoom and vertical offset sliders.
- **Per-card Logo / Stamp / Image uploads:** Any `Logo / Stamp` (`image`) element placed in a custom template automatically gets an upload control in Generator with a checkerboard transparency preview (supports transparent **PNG**, **WebP**, **GIF**, and **JPEG**), saved per card in `saved_cards/`.
- **Chroma Filter (Background Color Removal):** Client-side canvas filter for **Photo Box**, **Logo / Stamp / Images**, and Designer element images — remove any target color (quick presets: `White`, `Black`, `Green`, or custom color picker) with adjustable **Tolerance** (`0–150`) and edge **Softness** (`0–50`), outputting a transparent PNG live.
- **Size & DPI controls:** `CR80`, `Vertical Badge`, `Event Pass`, `Square Pass`, `Custom mm`, `96 / 150 / 300 DPI`, corner radius, and optional sample watermark.
- **Exact-resolution export:** `PNG`, `JPEG`, `WebP`, or raw vector `SVG`.
- **Save Card:** Saves the card in editable JSON format under `saved_cards/`.
- **Default Template:** Click `☆ Set Default` / `★ Default` to auto-load any template on startup.

### 2. Custom Format Designer (`Designer` tab)
- Drag-and-drop canvas editor for front and back sides with optional blank background images.
- Element types: **Field**, **Static Text**, **Photo Box**, **Logo / Stamp Image**, **Code 39 Barcode**, **QR Box**, and **Box / Line (`rect`)**.
- **QR Box** supports field binding or custom/template text with `{{fieldKey}}` interpolation (e.g., `{{idCode}} - {{fullName}}`), including UTF-8/Hindi.
- **Hindi typography options:** `Hindi Sans (Noto Devanagari)` and `Hindi Serif (Devanagari)` alongside Latin stacks.
- **Template Sample Data modal:** Save sample values (including custom fields) right inside each template — used in Designer preview, Generator `Load Sample`, and Sample Excel exports.
- Extra custom fields, layer ordering, snap-to-grid, alignment helpers, arrow-key nudging, `Ctrl/Cmd+D` duplicate, `Delete/Backspace` remove, and portable `.idtemplate.json` import/export.

### 3. Saved Editable Cards (`Saved Cards` tab)
- Browse, search, and filter all saved single cards and Excel bulk-imported folders stored in `saved_cards/`.
- Click **Edit / Open** to reload any saved card back into the Generator with its template, fields, custom fields, and photo intact.
- Delete individual cards or entire bulk import folders.

### 4. Bulk Excel / CSV Import (`Bulk Excel` tab)
- Select a template to view the **Sample Excel Format** table (automatically derived from the template's used fields + `photo` column).
- Click **Download Sample Excel (`.xlsx`)** for a ready-to-fill real Excel file.
- Upload `.xlsx` or `.csv` data (uses zero-dependency `lib/xlsx.js`).
- Put **image filenames only** (e.g., `rahul.jpg`) in the `photo` column and pick your photos folder — images are auto-matched by filename.
- Imported cards are stored inside a subfolder named after your Excel file: `saved_cards/<ExcelFileName>/`.

### 5. Tools (`Tools` tab)
- **QR Code Reader (from Image):** Upload, drag & drop, or paste (`Ctrl+V` / `Cmd+V`) an image containing a QR code. Copy decoded text or open detected URLs. Uses the browser's native `BarcodeDetector` API (supported in Chrome, Edge, and Safari on macOS).
- **Quick QR Code Generator:** Generate crisp vector SVG or 600×600 PNG QR codes from any text, URL, or Unicode/Hindi string.

---

## Requirements & Running

- **Node.js `>= 18.0.0`** (verified on `v24.22.1`)
- **Zero npm packages** — no `npm install` needed!

```bash
npm start        # Runs at http://localhost:3000
npm run dev      # Auto-restarts on file changes (node --watch)
PORT=4000 npm start
```

Open **http://localhost:3000** in your browser.

---

## Project Structure

```text
ID Maker/
├── package.json              # Metadata & scripts (zero dependencies)
├── server.js                 # HTTP server, REST APIs, SVG renderers, persistence
├── lib/
│   ├── qr.js                 # Pure-JS UTF-8 QR encoder (ECC M, versions 1–10)
│   └── xlsx.js               # Pure-JS XLSX / CSV reader & writer (node:zlib)
├── public/
│   ├── index.html            # 5-tab SPA UI + sample data modal
│   ├── styles.css            # Responsive styling for all views
│   └── app.js                # State, live preview, Designer, Bulk, Tools, Hindi typing
├── templates/                # Saved custom templates (<id>.json)
├── saved_cards/              # Editable saved cards (and bulk <ExcelName>/ subfolders)
├── data/
│   └── settings.json         # App settings (defaultTemplateId)
├── AGENTS.md                 # Engineering guide & conventions for AI agents
├── MEMORY.md                 # Durable project memory & changelog
└── README.md                 # This file
```

---

## Notes & Limitations

- **QR Code Reader** relies on the browser's built-in `BarcodeDetector` API (works in Chrome/Edge/Safari; older Firefox may not support it).
- **EN→हि typing** uses Google Input Tools when online and falls back to a built-in offline dictionary for common words.
- **Code 39 barcode** supports `[A-Z0-9.- ]` (uppercased, max 16 chars). Use **QR Box** for longer text, URLs, or Hindi/Unicode content.
- **Local single-user design:** No authentication or CORS hardening is configured. Intended for local use on `localhost`.
