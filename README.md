# ID Card Studio (Whitelabel, Zero-Dependency Node.js)

A **production-ready, zero-dependency Node.js** web application for designing, generating, saving, and bulk-creating two-sided ID cards — complete with **Whitelabel Branding**, a **Custom Format Designer**, **Offline QR Code Reader**, **High-Capacity QR Generator (Versions 1–40, up to 2,953 bytes)**, **Hindi (Devanagari) fonts + EN→हि typing**, **Excel (`.xlsx` / `.csv`) Bulk Import**, and **editable saved cards**.

---

## Key Features

### 1. Whitelabel Branding (`Branding` button)
- Customize **Application Name**, **Tagline**, **Badge Initials**, or upload a **Custom Brand Logo** (PNG/JPG/WebP).
- Set **Primary** & **Accent** brand colors (applied dynamically across the entire UI via CSS variables).
- Optional **App Footer / Copyright Text**.
- Customize built-in card **Default Organization Name**, **Card Footer Strip**, optional **Header Pill Badge**, and **Watermark Text / Default Toggle**.
- All settings persist cleanly in `data/settings.json`.

### 2. Card Generator (`Generator` tab)
- Live front/back card preview powered by `POST /api/render-svg` (rendered safely via Blob URLs).
- **Used-fields-only mode:** When a custom template is active, only the standard/custom fields (and Photo Upload) placed in that template are shown.
- **Hindi (Devanagari) fonts & EN→हि typing:** Turn on the `EN→हि (अ)` toggle and press `Space` / `Enter` after any English word to transliterate it to Hindi (uses Google Input Tools API with offline phonetic fallback).
- **Photo upload** with zoom, vertical offset, and **Chroma Filter** (remove white/black/green or custom background color with Tolerance & Softness sliders).
- **Per-card Logo / Stamp / Image uploads** with transparency preview and Chroma Filter.
- **Size & DPI controls:** `CR80`, `Vertical Badge`, `Event Pass`, `Square Pass`, `Custom mm`, `96 / 150 / 300 DPI`, corner radius, and optional watermark overlay.
- **Exact-resolution export:** `PNG`, `JPEG`, `WebP`, or raw vector `SVG`.
- **Save Card** to editable JSON under `saved_cards/` and **Set Default** template.

### 3. Custom Format Designer (`Designer` tab)
- Drag-and-drop canvas editor for front and back sides with optional blank background images.
- Element types: **Field**, **Static Text**, **Photo Box**, **Logo / Stamp Image**, **Code 39 Barcode**, **QR Box**, and **Box / Line (`rect`)**.
- **QR Box** supports field binding or custom/template text with `{{fieldKey}}` interpolation (UTF-8/Hindi, up to 2,953 bytes).
- **Template Sample Data modal**, extra custom fields, layer ordering, snap-to-grid, alignment helpers, arrow-key nudging, `Ctrl/Cmd+D` duplicate, `Delete/Backspace` remove, and portable `.idtemplate.json` import/export.

### 4. Saved Editable Cards (`Saved Cards` tab)
- Browse, search, filter by folder, reopen for editing, or delete individual cards and bulk import folders.

### 5. Bulk Excel / CSV Import (`Bulk Excel` tab)
- Automatically builds sample Excel columns from the selected template's used fields + `photo` column.
- Download ready-to-fill `.xlsx`, upload `.xlsx` or `.csv` (powered by zero-dependency `lib/xlsx.js`), and match local photos folder by filename.
- Saves imported cards inside `saved_cards/<ExcelFileName>/`.

### 6. Tools (`Tools` tab)
- **QR Code Reader (from Image):** Upload, drag & drop, or paste (`Ctrl+V` / `Cmd+V`) an image containing a QR code. Uses the bundled offline **`jsQR`** pure-JS decoder (patched for ISO/IEC 18004 Version 23 alignment patterns) with multi-scale, quiet-zone padding, and inversion detection — works **100% offline in all browsers and OSes**, with native `BarcodeDetector` as a secondary fallback.
- **Quick QR Code Generator:** Full ISO/IEC 18004 **Versions 1–40** with **ECC Levels L / M / Q / H** (up to **2,953 UTF-8 bytes**), live byte/version/ECC readout, run-length optimized vector SVG export, and razor-sharp auto-scaled PNG export.

---

## Requirements & Running

- **Node.js `>= 18.0.0`**
- **Zero npm packages** — no `npm install` needed!

```bash
# Optional: copy env.example to .env to customize PORT / HOST
npm start        # Runs at http://localhost:3000
npm run dev      # Auto-restarts on file changes (node --watch)
```

Or run `start.bat` (Windows) / `./start.sh` (macOS/Linux).

---

## Project Structure

```text
ID Maker/
├── package.json              # Metadata & scripts (zero dependencies)
├── env.example               # Optional .env configuration template
├── server.js                 # HTTP server, security headers, REST APIs, SVG renderers
├── lib/
│   ├── qr.js                 # Pure-JS ISO/IEC 18004 UTF-8 QR encoder (v1–40, ECC L/M/Q/H)
│   └── xlsx.js               # Pure-JS XLSX / CSV reader & writer (node:zlib)
├── public/
│   ├── index.html            # 5-tab SPA UI + branding & sample data modals
│   ├── styles.css            # Responsive theming with CSS custom properties
│   ├── app.js                # State, preview, Designer, Bulk, Tools, Branding, Hindi typing
│   └── vendor/
│       └── jsQR.js           # Vendored offline pure-JS QR decoder (v23 ISO patch)
├── templates/                # Saved custom templates (<id>.json)
├── saved_cards/              # Editable saved cards (and bulk <ExcelName>/ subfolders)
└── data/
    └── settings.json         # Persistent settings (defaultTemplateId, branding)
```

---

## Production Notes

- Standard security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) are enabled on all responses.
- All user-controlled text rendered in HTML tables/cards is properly escaped.
- Supports `HOST` & `PORT` environment variables (and `.env` files), `HEAD` healthchecks, and graceful `SIGINT`/`SIGTERM` shutdown.
- For public multi-user deployments, place behind a reverse proxy (Nginx/Caddy/Cloudflare) with TLS and authentication.
