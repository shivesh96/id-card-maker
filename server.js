'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildQrSvgPath, renderStandaloneQrSvg, MAX_BYTE_CAPACITY } = require('./lib/qr');
const { buildXlsxBuffer, parseXlsxBuffer, parseCsvText } = require('./lib/xlsx');

// Load optional .env file without external dependencies
function loadEnvFile() {
  const envPath = path.resolve(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !Object.prototype.hasOwnProperty.call(process.env, key)) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable .env
  }
}
loadEnvFile();

const PORT = Number(process.env.PORT) || 3000;
const HOST = String(process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const TEMPLATES_DIR = path.resolve(__dirname, 'templates');
const SAVED_CARDS_DIR = path.resolve(__dirname, 'saved_cards');
const DATA_DIR = path.resolve(__dirname, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const MAX_BODY_BYTES = 40 * 1024 * 1024; // 40 MB limit for templates / bulk imports with base64 images

const DEFAULT_BRANDING = {
  appName: 'ID Card Studio',
  tagline: 'Custom Card Designer, Bulk Import & QR Studio',
  badgeText: 'ID',
  logoDataUrl: '',
  primaryColor: '#1d4ed8',
  accentColor: '#0284c7',
  footerText: '',
  defaultOrgName: 'Acme Organization',
  cardFooterText: 'OFFICIAL IDENTITY CARD • RETURN IF FOUND',
  sampleBadgeText: '',
  watermarkText: 'SAMPLE CARD',
  defaultWatermark: false
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const THEMES = {
  ocean: { primary: '#1e3a5f', secondary: '#0284c7', accent: '#38bdf8', tint: '#f0f9ff', text: '#0f172a', muted: '#475569' },
  indigo: { primary: '#312e81', secondary: '#4f46e5', accent: '#818cf8', tint: '#eef2ff', text: '#111827', muted: '#4b5563' },
  teal: { primary: '#134e4a', secondary: '#0d9488', accent: '#2dd4bf', tint: '#f0fdfa', text: '#0f172a', muted: '#475569' },
  slate: { primary: '#1e293b', secondary: '#475569', accent: '#94a3b8', tint: '#f8fafc', text: '#0f172a', muted: '#475569' }
};

// Code 39 patterns (n = narrow, w = wide) for genuine scannable barcode generation
const CODE39 = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw',
  'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn',
  'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww',
  'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn',
  'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw',
  'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn'
};

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function clamp(num, min, max, fallback) {
  const n = Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function safeText(value, maxLen, fallback = '') {
  const str = String(value ?? '').trim().replace(/\s+/g, ' ');
  return (str || fallback).slice(0, maxLen);
}

function sanitizeImageDataUrl(value) {
  if (typeof value !== 'string') return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    return value;
  }
  return '';
}

function sanitizeColor(value, fallback = '#0f172a') {
  const str = String(value ?? '').trim().toLowerCase();
  if (str === 'transparent' || str === 'none') return 'transparent';
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(str)) return str;
  return fallback;
}

function sanitizeTemplateId(raw) {
  const cleaned = String(raw ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned || `tpl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

function sanitizeFieldKey(raw) {
  return String(raw ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
}

const FONT_STACKS = {
  sans: "Inter, 'Segoe UI', Arial, sans-serif",
  arial: "Arial, Helvetica, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'Courier New', Consolas, monospace",
  hindi: "'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Nirmala UI', 'Mangal', 'Devanagari Sangam MN', sans-serif",
  hindiSerif: "'Noto Serif Devanagari', 'Devanagari MT', 'Kokila', 'Utsaah', serif"
};

const VALID_ELEMENT_TYPES = new Set(['field', 'text', 'photo', 'image', 'barcode', 'qr', 'rect']);

function sanitizeElement(el, idx) {
  if (!el || typeof el !== 'object') return null;
  const type = VALID_ELEMENT_TYPES.has(el.type) ? el.type : 'text';
  const id = sanitizeFieldKey(el.id) || `el_${idx + 1}`;
  const x = clamp(el.x, -10, 100, 10);
  const y = clamp(el.y, -10, 100, 10);
  const w = clamp(el.w, 1, 120, 30);
  const h = clamp(el.h, 1, 120, 10);
  const fontFamily = FONT_STACKS[el.fontFamily] ? el.fontFamily : 'sans';
  const fontWeight = [400, 500, 600, 700, 800].includes(Number(el.fontWeight)) ? Number(el.fontWeight) : 600;
  const textAlign = ['left', 'center', 'right'].includes(el.textAlign) ? el.textAlign : 'left';
  const verticalAlign = ['top', 'middle', 'bottom'].includes(el.verticalAlign) ? el.verticalAlign : 'middle';
  const fit = ['cover', 'contain', 'fill'].includes(el.fit) ? el.fit : 'cover';

  return {
    id,
    type,
    fieldKey: sanitizeFieldKey(el.fieldKey) || (type === 'barcode' ? 'idCode' : type === 'qr' ? '__static__' : 'fullName'),
    label: String(el.label ?? '').slice(0, 60),
    text: String(el.text ?? '').slice(0, type === 'qr' ? 2953 : 600),
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    w: Number(w.toFixed(2)),
    h: Number(h.toFixed(2)),
    fontFamily,
    fontSize: Number(clamp(el.fontSize, 8, 160, 28).toFixed(1)),
    fontWeight,
    fontStyle: el.fontStyle === 'italic' ? 'italic' : 'normal',
    uppercase: Boolean(el.uppercase),
    textAlign,
    verticalAlign,
    wrap: Boolean(el.wrap),
    lineHeight: Number(clamp(el.lineHeight, 0.9, 2.5, 1.22).toFixed(2)),
    letterSpacing: Number(clamp(el.letterSpacing, -2, 20, 0).toFixed(1)),
    color: sanitizeColor(el.color, '#0f172a'),
    bgColor: sanitizeColor(el.bgColor, 'transparent'),
    borderColor: sanitizeColor(el.borderColor, 'transparent'),
    borderWidth: Number(clamp(el.borderWidth, 0, 24, 0).toFixed(1)),
    borderRadius: Number(clamp(el.borderRadius, 0, 500, 0).toFixed(1)),
    padding: Number(clamp(el.padding, 0, 80, 4).toFixed(1)),
    opacity: Number(clamp(el.opacity, 0.05, 1, 1).toFixed(2)),
    fit,
    imageDataUrl: sanitizeImageDataUrl(el.imageDataUrl)
  };
}

function sanitizeTemplate(raw, existingId = null) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid template object');
  }
  const id = existingId ? sanitizeTemplateId(existingId) : sanitizeTemplateId(raw.id);
  const name = safeText(raw.name, 60, 'Untitled Custom Format');
  const widthMm = Number(clamp(raw.widthMm, 20, 300, 85.6).toFixed(2));
  const heightMm = Number(clamp(raw.heightMm, 20, 300, 54).toFixed(2));
  const dpi = [96, 150, 300].includes(Number(raw.dpi)) ? Number(raw.dpi) : 300;
  const cornerRadiusPct = Number(clamp(raw.cornerRadiusPct, 0, 15, 0).toFixed(1));

  const customFields = [];
  const seenKeys = new Set();
  if (Array.isArray(raw.customFields)) {
    for (const cf of raw.customFields.slice(0, 30)) {
      if (!cf || typeof cf !== 'object') continue;
      const key = sanitizeFieldKey(cf.key);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      customFields.push({
        key,
        label: safeText(cf.label, 40, key),
        defaultValue: String(cf.defaultValue ?? '').slice(0, 200)
      });
    }
  }

  const sanitizeSide = (sideObj) => {
    const src = sideObj && typeof sideObj === 'object' ? sideObj : {};
    const bgFit = ['fill', 'cover', 'contain'].includes(src.bgFit) ? src.bgFit : 'fill';
    const elements = Array.isArray(src.elements)
      ? src.elements.slice(0, 120).map((el, i) => sanitizeElement(el, i)).filter(Boolean)
      : [];
    return {
      bgColor: sanitizeColor(src.bgColor, '#ffffff'),
      bgImage: sanitizeImageDataUrl(src.bgImage),
      bgFit,
      elements
    };
  };

  const sampleData = {};
  if (raw.sampleData && typeof raw.sampleData === 'object' && !Array.isArray(raw.sampleData)) {
    for (const [k, v] of Object.entries(raw.sampleData).slice(0, 60)) {
      const sk = sanitizeFieldKey(k);
      if (!sk) continue;
      sampleData[sk] = String(v ?? '').slice(0, 200);
    }
  }

  return {
    schema: 'id-card-template-v1',
    id,
    name,
    widthMm,
    heightMm,
    dpi,
    cornerRadiusPct,
    updatedAt: new Date().toISOString(),
    customFields,
    sampleData,
    sides: {
      front: sanitizeSide(raw.sides?.front),
      back: sanitizeSide(raw.sides?.back)
    }
  };
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function ensureTemplatesDir() {
  ensureDir(TEMPLATES_DIR);
}

function sanitizeFolderName(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_\- ]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned;
}

function sanitizeBranding(raw, fallback = DEFAULT_BRANDING) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : DEFAULT_BRANDING;
  const pickStr = (k, maxLen) => {
    if (Object.prototype.hasOwnProperty.call(src, k)) {
      return String(src[k] ?? '').trim().slice(0, maxLen);
    }
    return String(fb[k] ?? DEFAULT_BRANDING[k] ?? '').trim().slice(0, maxLen);
  };
  const appName = pickStr('appName', 60) || DEFAULT_BRANDING.appName;
  const primaryColor = sanitizeColor(
    Object.prototype.hasOwnProperty.call(src, 'primaryColor') ? src.primaryColor : fb.primaryColor,
    DEFAULT_BRANDING.primaryColor
  );
  const accentColor = sanitizeColor(
    Object.prototype.hasOwnProperty.call(src, 'accentColor') ? src.accentColor : fb.accentColor,
    DEFAULT_BRANDING.accentColor
  );
  const logoDataUrl = Object.prototype.hasOwnProperty.call(src, 'logoDataUrl')
    ? sanitizeImageDataUrl(src.logoDataUrl)
    : sanitizeImageDataUrl(fb.logoDataUrl);

  return {
    appName,
    tagline: pickStr('tagline', 120),
    badgeText: (pickStr('badgeText', 4) || 'ID').toUpperCase(),
    logoDataUrl,
    primaryColor: primaryColor === 'transparent' ? DEFAULT_BRANDING.primaryColor : primaryColor,
    accentColor: accentColor === 'transparent' ? DEFAULT_BRANDING.accentColor : accentColor,
    footerText: pickStr('footerText', 140),
    defaultOrgName: pickStr('defaultOrgName', 60) || DEFAULT_BRANDING.defaultOrgName,
    cardFooterText: pickStr('cardFooterText', 80),
    sampleBadgeText: pickStr('sampleBadgeText', 16),
    watermarkText: pickStr('watermarkText', 32) || DEFAULT_BRANDING.watermarkText,
    defaultWatermark: Object.prototype.hasOwnProperty.call(src, 'defaultWatermark')
      ? Boolean(src.defaultWatermark)
      : Boolean(fb.defaultWatermark)
  };
}

function loadSettings() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) {
      return { defaultTemplateId: 'builtin', branding: { ...DEFAULT_BRANDING } };
    }
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    const rawId = String(raw.defaultTemplateId || 'builtin').trim();
    const defaultTemplateId = rawId === 'builtin' ? 'builtin' : (sanitizeFieldKey(rawId) || 'builtin');
    return {
      defaultTemplateId,
      branding: sanitizeBranding(raw.branding, DEFAULT_BRANDING),
      updatedAt: raw.updatedAt || null
    };
  } catch {
    return { defaultTemplateId: 'builtin', branding: { ...DEFAULT_BRANDING } };
  }
}

function saveSettings(next) {
  ensureDir(DATA_DIR);
  const current = loadSettings();
  const hasTplId = next && Object.prototype.hasOwnProperty.call(next, 'defaultTemplateId');
  const rawId = hasTplId ? String(next.defaultTemplateId || 'builtin').trim() : current.defaultTemplateId;
  const defaultTemplateId = rawId === 'builtin' ? 'builtin' : (sanitizeFieldKey(rawId) || 'builtin');
  const branding = next && next.resetBranding
    ? { ...DEFAULT_BRANDING }
    : sanitizeBranding(next?.branding, current.branding);

  const settings = {
    defaultTemplateId,
    branding,
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
  return settings;
}

function getCardFilePath(id, folder = '') {
  const safeId = sanitizeFieldKey(id);
  if (!safeId) return null;
  const safeFolder = sanitizeFolderName(folder);
  const baseDir = safeFolder ? path.resolve(SAVED_CARDS_DIR, safeFolder) : SAVED_CARDS_DIR;
  if (safeFolder && !baseDir.startsWith(SAVED_CARDS_DIR + path.sep)) return null;
  const full = path.resolve(baseDir, `${safeId}.json`);
  if (!full.startsWith(baseDir + path.sep)) return null;
  return { full, baseDir, folder: safeFolder, id: safeId };
}

function sanitizeCardRecord(raw, fallbackFolder = '') {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid card record');
  const id = sanitizeFieldKey(raw.id) || `card_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const folder = sanitizeFolderName(raw.folder ?? fallbackFolder);
  const templateId = raw.templateId && raw.templateId !== 'builtin' ? sanitizeFieldKey(raw.templateId) : 'builtin';
  const fields = {};
  if (raw.fields && typeof raw.fields === 'object') {
    for (const [k, v] of Object.entries(raw.fields).slice(0, 30)) {
      const sk = sanitizeFieldKey(k);
      if (sk) fields[sk] = String(v ?? '').slice(0, 400);
    }
  }
  const customFields = {};
  if (raw.customFields && typeof raw.customFields === 'object') {
    for (const [k, v] of Object.entries(raw.customFields).slice(0, 40)) {
      const sk = sanitizeFieldKey(k);
      if (sk) customFields[sk] = String(v ?? '').slice(0, 400);
    }
  }
  const elementImages = {};
  if (raw.elementImages && typeof raw.elementImages === 'object' && !Array.isArray(raw.elementImages)) {
    for (const [k, v] of Object.entries(raw.elementImages).slice(0, 24)) {
      const sk = sanitizeFieldKey(k);
      const safeUrl = sanitizeImageDataUrl(v);
      if (sk && safeUrl) elementImages[sk] = safeUrl;
    }
  }
  const elementImageNames = {};
  if (raw.elementImageNames && typeof raw.elementImageNames === 'object' && !Array.isArray(raw.elementImageNames)) {
    for (const [k, v] of Object.entries(raw.elementImageNames).slice(0, 24)) {
      const sk = sanitizeFieldKey(k);
      if (sk) elementImageNames[sk] = safeText(v, 120, '');
    }
  }
  const now = new Date().toISOString();
  return {
    schema: 'id-card-record-v1',
    id,
    name: safeText(raw.name || fields.fullName || fields.idCode || id, 80, 'Saved Card'),
    folder,
    templateId,
    templateName: safeText(raw.templateName, 60, templateId === 'builtin' ? 'Built-in Sample Format' : templateId),
    theme: THEMES[raw.theme] ? raw.theme : 'ocean',
    widthMm: Number(clamp(raw.widthMm, 20, 300, 85.6).toFixed(2)),
    heightMm: Number(clamp(raw.heightMm, 20, 300, 54).toFixed(2)),
    dpi: [96, 150, 300].includes(Number(raw.dpi)) ? Number(raw.dpi) : 300,
    cornerRadiusPct: Number(clamp(raw.cornerRadiusPct, 0, 15, 3).toFixed(1)),
    watermark: Boolean(raw.watermark),
    photoDataUrl: sanitizeImageDataUrl(raw.photoDataUrl),
    photoName: safeText(raw.photoName, 120, ''),
    photoZoom: Number(clamp(raw.photoZoom, 1, 2.5, 1).toFixed(2)),
    photoOffsetY: Number(clamp(raw.photoOffsetY, -40, 40, 0).toFixed(1)),
    fields,
    customFields,
    elementImages,
    elementImageNames,
    createdAt: raw.createdAt || now,
    updatedAt: now
  };
}

function listSavedCards() {
  ensureDir(SAVED_CARDS_DIR);
  const cards = [];
  const folderCounts = new Map();

  const scanDir = (dirPath, folderName) => {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && !folderName) {
        const subFolder = sanitizeFolderName(entry.name);
        if (subFolder) {
          if (!folderCounts.has(subFolder)) folderCounts.set(subFolder, 0);
          scanDir(path.join(dirPath, entry.name), subFolder);
        }
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      try {
        const full = path.join(dirPath, entry.name);
        const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
        const id = path.basename(entry.name, '.json');
        const folder = folderName || '';
        if (folder) folderCounts.set(folder, (folderCounts.get(folder) || 0) + 1);
        cards.push({
          id,
          name: safeText(raw.name || raw.fields?.fullName || raw.fields?.idCode || id, 80, id),
          folder,
          templateId: raw.templateId || 'builtin',
          templateName: safeText(raw.templateName, 60, raw.templateId === 'builtin' ? 'Built-in' : raw.templateId),
          idCode: safeText(raw.fields?.idCode, 30, ''),
          hasPhoto: Boolean(raw.photoDataUrl),
          photoName: safeText(raw.photoName, 120, ''),
          updatedAt: raw.updatedAt || raw.createdAt || null
        });
      } catch {
        // skip malformed
      }
    }
  };

  scanDir(SAVED_CARDS_DIR, '');
  cards.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  const folders = Array.from(folderCounts.entries()).map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { cards, folders };
}

function getStandardFieldLabels() {
  return {
    orgName: 'Organization Name',
    cardType: 'Card Type',
    fullName: 'Full Name',
    idCode: 'ID Code',
    role: 'Role / Dept',
    dob: 'DOB / Join Date',
    validThru: 'Valid Thru',
    groupInfo: 'Blood Group / Tag',
    phone: 'Phone',
    email: 'Email',
    address: 'Address',
    notes: 'Note / Instructions'
  };
}

function getTemplateUsedFieldDefs(template) {
  const stdLabels = getStandardFieldLabels();
  if (!template) {
    return Object.entries(stdLabels).map(([key, label]) => ({ key, label, isCustom: false }));
  }
  const usedKeys = new Set();
  let usesPhoto = false;
  for (const side of ['front', 'back']) {
    for (const el of template.sides?.[side]?.elements || []) {
      if (el.type === 'photo') usesPhoto = true;
      if (el.type === 'field' || el.type === 'barcode') {
        if (el.fieldKey) usedKeys.add(el.fieldKey);
      } else if (el.type === 'qr') {
        if (el.fieldKey && el.fieldKey !== '__static__') {
          usedKeys.add(el.fieldKey);
        }
        const matches = String(el.text || '').matchAll(/\{\{([A-Za-z0-9_-]+)\}\}/g);
        for (const m of matches) usedKeys.add(m[1]);
      }
    }
  }
  const defs = [];
  for (const key of usedKeys) {
    if (stdLabels[key]) {
      defs.push({ key, label: stdLabels[key], isCustom: false });
    } else {
      const cf = (template.customFields || []).find((c) => c.key === key);
      defs.push({ key, label: cf ? cf.label : key, isCustom: true });
    }
  }
  return { defs, usesPhoto };
}

function getTemplateFilePath(id) {
  const safeId = String(id ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeId) return null;
  const full = path.resolve(TEMPLATES_DIR, `${safeId}.json`);
  if (!full.startsWith(TEMPLATES_DIR + path.sep)) return null;
  return full;
}

function listSavedTemplates() {
  ensureTemplatesDir();
  const files = fs.readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'));
  const items = [];
  for (const file of files) {
    try {
      const full = path.join(TEMPLATES_DIR, file);
      const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
      const id = path.basename(file, '.json');
      items.push({
        id,
        name: safeText(raw.name, 60, id),
        widthMm: clamp(raw.widthMm, 20, 300, 85.6),
        heightMm: clamp(raw.heightMm, 20, 300, 54),
        dpi: [96, 150, 300].includes(Number(raw.dpi)) ? Number(raw.dpi) : 300,
        cornerRadiusPct: clamp(raw.cornerRadiusPct, 0, 15, 0),
        updatedAt: raw.updatedAt || null,
        frontElements: Array.isArray(raw.sides?.front?.elements) ? raw.sides.front.elements.length : 0,
        backElements: Array.isArray(raw.sides?.back?.elements) ? raw.sides.back.elements.length : 0,
        hasFrontBg: Boolean(raw.sides?.front?.bgImage),
        hasBackBg: Boolean(raw.sides?.back?.bgImage),
        customFieldsCount: Array.isArray(raw.customFields) ? raw.customFields.length : 0
      });
    } catch {
      // Skip malformed template files
    }
  }
  items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return items;
}

function loadTemplateById(id) {
  const filePath = getTemplateFilePath(id);
  if (!filePath || !fs.existsSync(filePath)) return null;
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return sanitizeTemplate(raw, path.basename(filePath, '.json'));
}

function getInitials(text, fallback = 'ID') {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return fallback;
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function buildCode39Svg(rawCode, x, y, maxWidth, height, color) {
  const cleaned = String(rawCode || 'DEMO01')
    .toUpperCase()
    .replace(/[^A-Z0-9.\- ]/g, '-')
    .slice(0, 16) || 'DEMO01';
  const encoded = `*${cleaned}*`;

  // Calculate total units: narrow = 1, wide = 2.5, inter-character gap = 1
  let totalUnits = 0;
  for (let i = 0; i < encoded.length; i++) {
    const pattern = CODE39[encoded[i]];
    if (!pattern) continue;
    for (let j = 0; j < pattern.length; j++) {
      totalUnits += pattern[j] === 'w' ? 2.5 : 1;
    }
    if (i < encoded.length - 1) totalUnits += 1;
  }

  const unit = Math.min(2.6, maxWidth / Math.max(1, totalUnits));
  let cursorX = x;
  const bars = [];

  for (let i = 0; i < encoded.length; i++) {
    const pattern = CODE39[encoded[i]];
    if (!pattern) continue;
    for (let j = 0; j < pattern.length; j++) {
      const w = (pattern[j] === 'w' ? 2.5 : 1) * unit;
      if (j % 2 === 0) {
        bars.push(`<rect x="${cursorX.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${height.toFixed(2)}" fill="${color}"/>`);
      }
      cursorX += w;
    }
    cursorX += unit;
  }
  return bars.join('');
}

function wrapLines(text, maxChars, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function wrapTextPreservingNewlines(text, maxChars, maxLines) {
  const rawParagraphs = String(text ?? '').split(/\r?\n/);
  const lines = [];
  for (const para of rawParagraphs) {
    if (lines.length >= maxLines) break;
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (next.length > maxChars && line) {
        lines.push(line);
        line = word;
        if (lines.length >= maxLines) break;
      } else {
        line = next;
      }
    }
    if (line && lines.length < maxLines) {
      lines.push(line);
    }
  }
  return lines;
}

function resolveFieldValue(fieldKey, input, template) {
  const std = {
    orgName: input.orgName ?? '',
    cardType: input.cardType ?? '',
    fullName: input.fullName ?? '',
    idCode: input.idCode ?? '',
    role: input.role ?? '',
    dob: input.dob ?? '',
    validThru: input.validThru ?? '',
    groupInfo: input.groupInfo ?? '',
    phone: input.phone ?? '',
    email: input.email ?? '',
    address: input.address ?? '',
    notes: input.notes ?? ''
  };
  if (Object.prototype.hasOwnProperty.call(std, fieldKey)) {
    return String(std[fieldKey]);
  }
  if (input.customFields && typeof input.customFields === 'object' && Object.prototype.hasOwnProperty.call(input.customFields, fieldKey)) {
    return String(input.customFields[fieldKey] ?? '');
  }
  const cfDef = template.customFields?.find((cf) => cf.key === fieldKey);
  if (cfDef && cfDef.defaultValue) return cfDef.defaultValue;
  return '';
}

function renderCustomCardSvg(input, rawTemplate) {
  const template = sanitizeTemplate(rawTemplate, rawTemplate?.id);
  const side = input.side === 'back' ? 'back' : 'front';
  const sideData = template.sides[side];
  const width = Math.round(clamp(input.widthPx, 240, 4000, Math.round((template.widthMm / 25.4) * template.dpi)));
  const height = Math.round(clamp(input.heightPx, 200, 4000, Math.round((template.heightMm / 25.4) * template.dpi)));
  const radiusPct = clamp(input.cornerRadiusPct ?? template.cornerRadiusPct, 0, 15, template.cornerRadiusPct);
  const rx = Math.round(Math.min(width, height) * (radiusPct / 100));
  const scale = width / 1000;

  const photoDataUrl = sanitizeImageDataUrl(input.photoDataUrl);
  const photoZoom = clamp(input.photoZoom, 1, 2.5, 1);
  const photoOffsetY = clamp(input.photoOffsetY, -40, 40, 0);

  const bgAspect = sideData.bgFit === 'cover'
    ? 'xMidYMid slice'
    : sideData.bgFit === 'contain'
      ? 'xMidYMid meet'
      : 'none';

  const defs = [
    `<clipPath id="cardClip"><rect x="0" y="0" width="${width}" height="${height}" rx="${rx}" ry="${rx}"/></clipPath>`
  ];
  const body = [];

  if (sideData.bgColor && sideData.bgColor !== 'transparent') {
    body.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${sideData.bgColor}"/>`);
  }
  if (sideData.bgImage) {
    body.push(`<image href="${sideData.bgImage}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="${bgAspect}"/>`);
  }

  sideData.elements.forEach((el, idx) => {
    const x = (el.x / 100) * width;
    const y = (el.y / 100) * height;
    const w = Math.max(4, (el.w / 100) * width);
    const h = Math.max(4, (el.h / 100) * height);
    const pad = el.padding * scale;
    const bw = el.borderWidth * scale;
    const rad = Math.min(el.borderRadius * scale, Math.min(w, h) / 2);
    const clipId = `elClip_${idx}`;
    const hasBg = el.bgColor && el.bgColor !== 'transparent';
    const hasBorder = bw > 0 && el.borderColor && el.borderColor !== 'transparent';
    const opacityAttr = el.opacity < 1 ? ` opacity="${el.opacity}"` : '';

    if (el.type === 'rect') {
      const fill = hasBg ? el.bgColor : 'none';
      const strokeAttr = hasBorder ? ` stroke="${el.borderColor}" stroke-width="${bw.toFixed(2)}"` : '';
      body.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="${fill}"${strokeAttr}${opacityAttr}/>`);
      return;
    }

    if (el.type === 'photo') {
      defs.push(`<clipPath id="${clipId}"><rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}"/></clipPath>`);
      const parts = [];
      if (hasBg) {
        parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${el.bgColor}"/>`);
      }
      if (photoDataUrl) {
        const imgW = w * photoZoom;
        const imgH = h * photoZoom;
        const imgX = x - (imgW - w) / 2;
        const imgY = y - (imgH - h) / 2 + (photoOffsetY / 100) * h;
        const fitAttr = el.fit === 'contain' ? 'xMidYMid meet' : el.fit === 'fill' ? 'none' : 'xMidYMid slice';
        parts.push(`<image href="${photoDataUrl}" x="${imgX.toFixed(2)}" y="${imgY.toFixed(2)}" width="${imgW.toFixed(2)}" height="${imgH.toFixed(2)}" preserveAspectRatio="${fitAttr}"/>`);
      } else {
        const initials = getInitials(input.fullName || 'ID', 'ID');
        parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${hasBg ? el.bgColor : '#e2e8f0'}"/>`);
        parts.push(`<text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 + Math.min(w, h) * 0.1).toFixed(2)}" text-anchor="middle" font-family="${FONT_STACKS.sans}" font-size="${(Math.min(w, h) * 0.28).toFixed(1)}" font-weight="700" fill="#64748b">${escapeXml(initials)}</text>`);
      }
      body.push(`<g clip-path="url(#${clipId})"${opacityAttr}>${parts.join('')}</g>`);
      if (hasBorder) {
        body.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="none" stroke="${el.borderColor}" stroke-width="${bw.toFixed(2)}"${opacityAttr}/>`);
      }
      return;
    }

    if (el.type === 'image') {
      const overrideUrl = input.elementImages && typeof input.elementImages === 'object'
        ? sanitizeImageDataUrl(input.elementImages[el.id])
        : '';
      const imgUrl = overrideUrl || el.imageDataUrl || '';
      defs.push(`<clipPath id="${clipId}"><rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}"/></clipPath>`);
      const parts = [];
      if (hasBg) {
        parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${el.bgColor}"/>`);
      }
      if (imgUrl) {
        const fitAttr = el.fit === 'cover' ? 'xMidYMid slice' : el.fit === 'fill' ? 'none' : 'xMidYMid meet';
        parts.push(`<image href="${imgUrl}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" preserveAspectRatio="${fitAttr}"/>`);
      }
      body.push(`<g clip-path="url(#${clipId})"${opacityAttr}>${parts.join('')}</g>`);
      if (hasBorder) {
        body.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="none" stroke="${el.borderColor}" stroke-width="${bw.toFixed(2)}"${opacityAttr}/>`);
      }
      return;
    }

    if (el.type === 'barcode') {
      const val = resolveFieldValue(el.fieldKey, input, template) || el.text || 'DEMO01';
      const innerX = x + pad;
      const innerY = y + pad;
      const innerW = Math.max(10, w - pad * 2);
      const innerH = Math.max(8, h - pad * 2);
      const fg = el.color === 'transparent' ? '#0f172a' : el.color;
      const parts = [];
      if (hasBg) {
        parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="${el.bgColor}"/>`);
      }
      parts.push(buildCode39Svg(val, innerX, innerY, innerW, innerH, fg));
      if (hasBorder) {
        parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="none" stroke="${el.borderColor}" stroke-width="${bw.toFixed(2)}"/>`);
      }
      body.push(`<g${opacityAttr}>${parts.join('')}</g>`);
      return;
    }

    if (el.type === 'qr') {
      let qrText = '';
      if (el.fieldKey && el.fieldKey !== '__static__') {
        qrText = resolveFieldValue(el.fieldKey, input, template) || el.text || '';
      } else {
        qrText = String(el.text || '').replace(/\{\{([A-Za-z0-9_-]+)\}\}/g, (_, k) => resolveFieldValue(k, input, template));
      }
      if (!qrText.trim()) qrText = input.idCode || 'ID-CARD';
      const innerX = x + pad;
      const innerY = y + pad;
      const innerW = Math.max(10, w - pad * 2);
      const innerH = Math.max(10, h - pad * 2);
      const fg = el.color === 'transparent' ? '#0f172a' : el.color;
      const parts = [];
      if (hasBg) {
        parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="${el.bgColor}"/>`);
      }
      parts.push(buildQrSvgPath(qrText, innerX, innerY, innerW, innerH, fg, 3, { ecc: 'M', autoFallbackEcc: true }));
      if (hasBorder) {
        parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="none" stroke="${el.borderColor}" stroke-width="${bw.toFixed(2)}"/>`);
      }
      body.push(`<g${opacityAttr}>${parts.join('')}</g>`);
      return;
    }

    // field or text
    let rawVal = el.type === 'field' ? resolveFieldValue(el.fieldKey, input, template) : el.text;
    if (el.type === 'field' && !rawVal && el.text && input.useTemplatePlaceholders) {
      rawVal = el.text;
    }
    if (el.uppercase) rawVal = rawVal.toUpperCase();

    const fs = Math.max(6, el.fontSize * scale);
    const lh = fs * el.lineHeight;
    const innerW = Math.max(10, w - pad * 2);
    const innerH = Math.max(6, h - pad * 2);
    const fontFam = FONT_STACKS[el.fontFamily] || FONT_STACKS.sans;
    const anchor = el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start';
    const textX = el.textAlign === 'center' ? x + w / 2 : el.textAlign === 'right' ? x + w - pad : x + pad;
    const maxLines = el.wrap ? Math.max(1, Math.floor(innerH / lh) + 1) : 1;
    const charFactor = el.fontFamily === 'mono' ? 0.61 : el.fontWeight >= 700 ? 0.57 : 0.53;
    const maxChars = Math.max(4, Math.floor(innerW / (fs * charFactor)));
    const lines = el.wrap || rawVal.includes('\n')
      ? wrapTextPreservingNewlines(rawVal, maxChars, maxLines)
      : [rawVal];

    const totalTextH = lines.length * lh;
    let startY;
    if (el.verticalAlign === 'top') {
      startY = y + pad + fs * 0.84;
    } else if (el.verticalAlign === 'bottom') {
      startY = y + h - pad - (totalTextH - lh) - fs * 0.18;
    } else {
      startY = y + (h - totalTextH) / 2 + fs * 0.82;
    }

    defs.push(`<clipPath id="${clipId}"><rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}"/></clipPath>`);
    const parts = [];
    if (hasBg) {
      parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="${el.bgColor}"/>`);
    }
    const fg = el.color === 'transparent' ? '#0f172a' : el.color;
    const lsAttr = el.letterSpacing ? ` letter-spacing="${(el.letterSpacing * scale).toFixed(2)}"` : '';
    const styleAttr = el.fontStyle === 'italic' ? ' font-style="italic"' : '';
    const textNodes = lines
      .map((ln, li) => `<text x="${textX.toFixed(2)}" y="${(startY + li * lh).toFixed(2)}" text-anchor="${anchor}" font-family="${fontFam}" font-size="${fs.toFixed(2)}" font-weight="${el.fontWeight}"${styleAttr}${lsAttr} fill="${fg}">${escapeXml(ln)}</text>`)
      .join('');
    parts.push(`<g clip-path="url(#${clipId})">${textNodes}</g>`);
    if (hasBorder) {
      parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}" ry="${rad.toFixed(2)}" fill="none" stroke="${el.borderColor}" stroke-width="${bw.toFixed(2)}"/>`);
    }
    body.push(`<g${opacityAttr}>${parts.join('')}</g>`);
  });

  if (input.watermark === true) {
    const wmText = safeText(input.watermarkText || loadSettings().branding?.watermarkText, 32, 'SAMPLE CARD');
    body.push(`<g opacity="0.065" transform="translate(${width / 2}, ${height / 2}) rotate(-22)"><text x="0" y="0" text-anchor="middle" font-family="${FONT_STACKS.sans}" font-size="${Math.round(Math.min(width, height) * 0.14)}" font-weight="800" letter-spacing="8" fill="#0f172a">${escapeXml(wmText)}</text></g>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>${defs.join('')}</defs>
  <g clip-path="url(#cardClip)">${body.join('\n    ')}</g>
</svg>`;
}

function renderCardSvg(input) {
  const side = input.side === 'back' ? 'back' : 'front';
  const theme = THEMES[input.theme] || THEMES.ocean;
  const width = Math.round(clamp(input.widthPx, 320, 3000, 1011));
  const height = Math.round(clamp(input.heightPx, 220, 3000, 638));
  const radiusPct = clamp(input.cornerRadiusPct, 0, 12, 4);
  const scale = Math.min(width / 1011, height / 638);
  const rx = Math.round(Math.min(width, height) * (radiusPct / 100));

  const branding = loadSettings().branding || DEFAULT_BRANDING;
  const orgName = safeText(input.orgName, 48, branding.defaultOrgName || 'Acme Organization');
  const cardType = safeText(input.cardType, 24, 'MEMBER ID CARD');
  const fullName = safeText(input.fullName, 36, 'Alex Morgan');
  const idCode = safeText(input.idCode, 20, 'ID-2026-0001');
  const role = safeText(input.role, 32, 'Team Member');
  const dob = safeText(input.dob, 20, '1995-06-15');
  const validThru = safeText(input.validThru, 20, '2028-12');
  const groupInfo = safeText(input.groupInfo, 16, 'O+');
  const phone = safeText(input.phone, 20, '+1 (555) 010-0100');
  const email = safeText(input.email, 42, 'member@example.com');
  const address = safeText(input.address, 120, '100 Main Street, Suite 200, Metro City 10001');
  const notes = safeText(input.notes, 160, 'This card remains the property of the issuing organization. If found, please return to the address above.');
  const cardFooterText = safeText(input.cardFooterText ?? branding.cardFooterText, 80, '');
  const sampleBadgeText = safeText(input.sampleBadgeText ?? branding.sampleBadgeText, 16, '');
  const watermarkText = safeText(input.watermarkText ?? branding.watermarkText, 32, 'SAMPLE CARD');
  const photoDataUrl = sanitizeImageDataUrl(input.photoDataUrl);
  const photoZoom = clamp(input.photoZoom, 1, 2.5, 1);
  const photoOffsetY = clamp(input.photoOffsetY, -40, 40, 0);
  const watermarkEnabled = input.watermark === true;

  const isPortrait = height > width * 1.05;
  const headerH = Math.round(height * (isPortrait ? 0.17 : 0.22));
  const footerH = cardFooterText ? Math.round(height * 0.068) : Math.round(height * 0.025);
  const pad = Math.round(Math.min(width, height) * 0.055);
  const fontFamily = "Inter, 'Segoe UI', Arial, sans-serif";

  const watermarkSvg = watermarkEnabled
    ? `<g opacity="0.065" transform="translate(${width / 2}, ${height / 2}) rotate(-22)">
         <text x="0" y="0" text-anchor="middle" font-family="${fontFamily}" font-size="${Math.round(Math.min(width, height) * 0.14)}" font-weight="800" letter-spacing="8" fill="${theme.primary}">${escapeXml(watermarkText)}</text>
       </g>`
    : '';
  const footerLabelSvg = cardFooterText
    ? `<text x="${width / 2}" y="${height - footerH + Math.round(footerH * 0.62)}" text-anchor="middle" font-family="${fontFamily}" font-size="${Math.max(10, Math.round(16 * scale))}" font-weight="700" letter-spacing="1.6" fill="#e2e8f0">${escapeXml(cardFooterText.toUpperCase())}</text>`
    : '';
  const orgFontSize = orgName.length > 32
    ? Math.max(13, Math.round(23 * scale))
    : orgName.length > 24
      ? Math.max(14, Math.round(27 * scale))
      : Math.max(15, Math.round(33 * scale));
  const backOrgFontSize = orgName.length > 30
    ? Math.max(13, Math.round(21 * scale))
    : Math.max(16, Math.round(28 * scale));
  const badgePillSvg = sampleBadgeText
    ? `<rect x="${width - pad - Math.round(132 * scale)}" y="${Math.round(headerH * 0.3)}" width="${Math.round(132 * scale)}" height="${Math.round(headerH * 0.4)}" rx="${Math.round(headerH * 0.2)}" fill="#ffffff" fill-opacity="0.18"/>
    <text x="${width - pad - Math.round(66 * scale)}" y="${Math.round(headerH * 0.56)}" text-anchor="middle" font-family="${fontFamily}" font-size="${Math.max(10, Math.round(15 * scale))}" font-weight="800" letter-spacing="1.2" fill="#ffffff">${escapeXml(sampleBadgeText.toUpperCase())}</text>`
    : '';

  if (side === 'back') {
    const addrLines = wrapLines(address, isPortrait ? 30 : 48, 3);
    const noteLines = wrapLines(notes, isPortrait ? 36 : 62, 3);
    const backHeaderH = Math.round(height * 0.14);
    const fsLabel = Math.max(11, Math.round(17 * scale));
    const fsVal = Math.max(13, Math.round(23 * scale));
    const fsSmall = Math.max(10, Math.round(15 * scale));
    const infoY = backHeaderH + pad * 1.15;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <clipPath id="cardClip"><rect x="0" y="0" width="${width}" height="${height}" rx="${rx}" ry="${rx}"/></clipPath>
    <linearGradient id="hdrGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.primary}"/>
      <stop offset="100%" stop-color="${theme.secondary}"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#cardClip)">
    <rect width="${width}" height="${height}" fill="#ffffff"/>
    <rect width="${width}" height="${backHeaderH}" fill="url(#hdrGrad)"/>
    <text x="${pad}" y="${Math.round(backHeaderH * 0.62)}" font-family="${fontFamily}" font-size="${backOrgFontSize}" font-weight="700" letter-spacing="1.2" fill="#ffffff">${escapeXml(orgName.toUpperCase())}</text>
    <text x="${width - pad}" y="${Math.round(backHeaderH * 0.6)}" text-anchor="end" font-family="${fontFamily}" font-size="${Math.max(11, Math.round(18 * scale))}" font-weight="600" letter-spacing="1.4" fill="${theme.accent}">CARD INFO</text>

    ${watermarkSvg}

    <text x="${pad}" y="${infoY}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" fill="${theme.secondary}" letter-spacing="1">ADDRESS / BRANCH</text>
    ${addrLines.map((ln, idx) => `<text x="${pad}" y="${infoY + Math.round((idx + 1) * fsVal * 1.25)}" font-family="${fontFamily}" font-size="${fsVal}" font-weight="500" fill="${theme.text}">${escapeXml(ln)}</text>`).join('\n    ')}

    <line x1="${pad}" y1="${infoY + Math.round(fsVal * 4.5)}" x2="${width - pad}" y2="${infoY + Math.round(fsVal * 4.5)}" stroke="#e2e8f0" stroke-width="${Math.max(1, 2 * scale)}"/>

    <text x="${pad}" y="${infoY + Math.round(fsVal * 5.8)}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" fill="${theme.secondary}" letter-spacing="1">CONTACT</text>
    <text x="${pad}" y="${infoY + Math.round(fsVal * 7.1)}" font-family="${fontFamily}" font-size="${fsVal}" font-weight="600" fill="${theme.text}">${escapeXml(phone)}</text>
    <text x="${pad}" y="${infoY + Math.round(fsVal * 8.35)}" font-family="${fontFamily}" font-size="${Math.round(fsVal * 0.88)}" fill="${theme.muted}">${escapeXml(email)}</text>

    <rect x="${pad}" y="${height - footerH - pad - Math.round(height * 0.27)}" width="${width - pad * 2}" height="${Math.round(height * 0.17)}" rx="${Math.round(12 * scale)}" fill="${theme.tint}" stroke="${theme.accent}" stroke-opacity="0.45"/>
    ${noteLines.map((ln, idx) => `<text x="${pad + Math.round(20 * scale)}" y="${height - footerH - pad - Math.round(height * 0.27) + Math.round((idx + 1.25) * fsSmall * 1.55)}" font-family="${fontFamily}" font-size="${fsSmall}" fill="${theme.muted}">${escapeXml(ln)}</text>`).join('\n    ')}

    <line x1="${width - pad - Math.round(240 * scale)}" y1="${height - footerH - Math.round(48 * scale)}" x2="${width - pad}" y2="${height - footerH - Math.round(48 * scale)}" stroke="${theme.muted}" stroke-width="${Math.max(1, 2 * scale)}"/>
    <text x="${width - pad - Math.round(120 * scale)}" y="${height - footerH - Math.round(22 * scale)}" text-anchor="middle" font-family="${fontFamily}" font-size="${fsSmall}" font-weight="600" fill="${theme.muted}">Authorized Signatory</text>

    <rect x="0" y="${height - footerH}" width="${width}" height="${footerH}" fill="${theme.primary}"/>
    ${footerLabelSvg}
  </g>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${rx}" ry="${rx}" fill="none" stroke="#cbd5e1" stroke-width="2"/>
</svg>`;
  }

  // Front card layout (supports both landscape and portrait cleanly)
  const logoSize = Math.round(headerH * 0.56);
  const logoX = pad;
  const logoY = Math.round((headerH - logoSize) / 2);
  const logoInnerSvg = branding.logoDataUrl
    ? `<rect x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" rx="${Math.round(logoSize * 0.22)}" fill="#ffffff" fill-opacity="0.92"/>
    <image href="${branding.logoDataUrl}" x="${logoX + Math.round(logoSize * 0.1)}" y="${logoY + Math.round(logoSize * 0.1)}" width="${Math.round(logoSize * 0.8)}" height="${Math.round(logoSize * 0.8)}" preserveAspectRatio="xMidYMid meet"/>`
    : `<rect x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" rx="${Math.round(logoSize * 0.22)}" fill="#ffffff" fill-opacity="0.18"/>
    <text x="${logoX + logoSize / 2}" y="${logoY + logoSize / 2 + Math.round(logoSize * 0.16)}" text-anchor="middle" font-family="${fontFamily}" font-size="${Math.round(logoSize * 0.42)}" font-weight="800" fill="#ffffff">${escapeXml(getInitials(orgName, branding.badgeText || 'ID'))}</text>`;

  let bodySvg = '';
  if (isPortrait) {
    const photoW = Math.round(width * 0.48);
    const photoH = Math.round(photoW * 1.18);
    const photoX = Math.round((width - photoW) / 2);
    const photoY = headerH + Math.round(pad * 0.85);
    const fsName = Math.max(18, Math.round(42 * scale));
    const fsRole = Math.max(13, Math.round(24 * scale));
    const fsLabel = Math.max(10, Math.round(15 * scale));
    const fsVal = Math.max(13, Math.round(22 * scale));
    const textY = photoY + photoH + Math.round(pad * 1.05);

    const imgW = Math.round(photoW * photoZoom);
    const imgH = Math.round(photoH * photoZoom);
    const imgX = photoX - Math.round((imgW - photoW) / 2);
    const imgY = photoY - Math.round((imgH - photoH) / 2) + Math.round((photoOffsetY / 100) * photoH);

    const photoContent = photoDataUrl
      ? `<image href="${photoDataUrl}" x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect x="${photoX}" y="${photoY}" width="${photoW}" height="${photoH}" fill="${theme.tint}"/>
         <text x="${photoX + photoW / 2}" y="${photoY + photoH / 2 + Math.round(fsName * 0.5)}" text-anchor="middle" font-family="${fontFamily}" font-size="${Math.round(photoW * 0.34)}" font-weight="800" fill="${theme.secondary}">${escapeXml(getInitials(fullName, 'ID'))}</text>`;

    const barcodeY = height - footerH - Math.round(height * 0.14);
    const barcodeW = width - pad * 2;
    const barcodeH = Math.round(height * 0.07);

    bodySvg = `
    <defs><clipPath id="photoClip"><rect x="${photoX}" y="${photoY}" width="${photoW}" height="${photoH}" rx="${Math.round(18 * scale)}"/></clipPath></defs>
    <g clip-path="url(#photoClip)">${photoContent}</g>
    <rect x="${photoX}" y="${photoY}" width="${photoW}" height="${photoH}" rx="${Math.round(18 * scale)}" fill="none" stroke="${theme.secondary}" stroke-width="${Math.max(2, 4 * scale)}"/>

    <text x="${width / 2}" y="${textY}" text-anchor="middle" font-family="${fontFamily}" font-size="${fsName}" font-weight="800" fill="${theme.text}">${escapeXml(fullName)}</text>
    <text x="${width / 2}" y="${textY + Math.round(fsRole * 1.45)}" text-anchor="middle" font-family="${fontFamily}" font-size="${fsRole}" font-weight="600" fill="${theme.secondary}">${escapeXml(role)}</text>

    <line x1="${pad}" y1="${textY + Math.round(fsRole * 2.25)}" x2="${width - pad}" y2="${textY + Math.round(fsRole * 2.25)}" stroke="#e2e8f0" stroke-width="${Math.max(1, 2 * scale)}"/>

    <text x="${pad}" y="${textY + Math.round(fsRole * 3.5)}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" fill="${theme.muted}">ID CODE</text>
    <text x="${width - pad}" y="${textY + Math.round(fsRole * 3.5)}" text-anchor="end" font-family="${fontFamily}" font-size="${fsVal}" font-weight="700" fill="${theme.text}">${escapeXml(idCode)}</text>

    <text x="${pad}" y="${textY + Math.round(fsRole * 4.85)}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" fill="${theme.muted}">DOB / JOINED</text>
    <text x="${width - pad}" y="${textY + Math.round(fsRole * 4.85)}" text-anchor="end" font-family="${fontFamily}" font-size="${fsVal}" font-weight="600" fill="${theme.text}">${escapeXml(dob)}</text>

    <text x="${pad}" y="${textY + Math.round(fsRole * 6.2)}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" fill="${theme.muted}">VALID THRU</text>
    <text x="${width - pad}" y="${textY + Math.round(fsRole * 6.2)}" text-anchor="end" font-family="${fontFamily}" font-size="${fsVal}" font-weight="600" fill="${theme.text}">${escapeXml(validThru)}</text>

    <text x="${pad}" y="${textY + Math.round(fsRole * 7.55)}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" fill="${theme.muted}">GROUP</text>
    <text x="${width - pad}" y="${textY + Math.round(fsRole * 7.55)}" text-anchor="end" font-family="${fontFamily}" font-size="${fsVal}" font-weight="600" fill="${theme.text}">${escapeXml(groupInfo)}</text>

    ${buildCode39Svg(idCode, pad, barcodeY, barcodeW, barcodeH, theme.primary)}
    <text x="${width / 2}" y="${barcodeY + barcodeH + Math.round(24 * scale)}" text-anchor="middle" font-family="monospace" font-size="${Math.max(11, Math.round(18 * scale))}" font-weight="700" letter-spacing="2" fill="${theme.muted}">${escapeXml(idCode)}</text>`;
  } else {
    const photoW = Math.round(width * 0.25);
    const photoH = Math.round(height * 0.49);
    const photoX = pad;
    const photoY = headerH + Math.round(pad * 0.72);
    const infoX = photoX + photoW + Math.round(pad * 0.8);
    const col2X = infoX + Math.round((width - infoX - pad) * 0.54);
    const fsName = Math.max(18, Math.round(46 * scale));
    const fsRole = Math.max(12, Math.round(25 * scale));
    const fsLabel = Math.max(10, Math.round(16 * scale));
    const fsVal = Math.max(12, Math.round(24 * scale));

    const imgW = Math.round(photoW * photoZoom);
    const imgH = Math.round(photoH * photoZoom);
    const imgX = photoX - Math.round((imgW - photoW) / 2);
    const imgY = photoY - Math.round((imgH - photoH) / 2) + Math.round((photoOffsetY / 100) * photoH);

    const photoContent = photoDataUrl
      ? `<image href="${photoDataUrl}" x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect x="${photoX}" y="${photoY}" width="${photoW}" height="${photoH}" fill="${theme.tint}"/>
         <text x="${photoX + photoW / 2}" y="${photoY + photoH / 2 + Math.round(fsName * 0.45)}" text-anchor="middle" font-family="${fontFamily}" font-size="${Math.round(photoW * 0.34)}" font-weight="800" fill="${theme.secondary}">${escapeXml(getInitials(fullName, 'ID'))}</text>`;

    const row1Y = photoY + Math.round(fsName * 2.55);
    const row2Y = row1Y + Math.round(fsVal * 3.15);
    const barcodeY = photoY + photoH + Math.round(height * 0.032);
    const barcodeH = Math.max(24, Math.round(height * 0.082));
    const barcodeW = Math.round(width * 0.52);

    bodySvg = `
    <defs><clipPath id="photoClip"><rect x="${photoX}" y="${photoY}" width="${photoW}" height="${photoH}" rx="${Math.round(16 * scale)}"/></clipPath></defs>
    <g clip-path="url(#photoClip)">${photoContent}</g>
    <rect x="${photoX}" y="${photoY}" width="${photoW}" height="${photoH}" rx="${Math.round(16 * scale)}" fill="none" stroke="${theme.secondary}" stroke-width="${Math.max(2, 4 * scale)}"/>

    <text x="${infoX}" y="${photoY + Math.round(fsName * 0.88)}" font-family="${fontFamily}" font-size="${fsName}" font-weight="800" fill="${theme.text}">${escapeXml(fullName)}</text>
    <text x="${infoX}" y="${photoY + Math.round(fsName * 1.52)}" font-family="${fontFamily}" font-size="${fsRole}" font-weight="600" fill="${theme.secondary}">${escapeXml(role)}</text>
    <line x1="${infoX}" y1="${photoY + Math.round(fsName * 1.92)}" x2="${width - pad}" y2="${photoY + Math.round(fsName * 1.92)}" stroke="#e2e8f0" stroke-width="${Math.max(1, 2 * scale)}"/>

    <text x="${infoX}" y="${row1Y}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" letter-spacing="0.8" fill="${theme.muted}">ID CODE</text>
    <text x="${infoX}" y="${row1Y + Math.round(fsVal * 1.25)}" font-family="monospace" font-size="${fsVal}" font-weight="700" fill="${theme.text}">${escapeXml(idCode)}</text>

    <text x="${col2X}" y="${row1Y}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" letter-spacing="0.8" fill="${theme.muted}">DOB / JOINED</text>
    <text x="${col2X}" y="${row1Y + Math.round(fsVal * 1.25)}" font-family="${fontFamily}" font-size="${fsVal}" font-weight="600" fill="${theme.text}">${escapeXml(dob)}</text>

    <text x="${infoX}" y="${row2Y}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" letter-spacing="0.8" fill="${theme.muted}">VALID THRU</text>
    <text x="${infoX}" y="${row2Y + Math.round(fsVal * 1.25)}" font-family="${fontFamily}" font-size="${fsVal}" font-weight="600" fill="${theme.text}">${escapeXml(validThru)}</text>

    <text x="${col2X}" y="${row2Y}" font-family="${fontFamily}" font-size="${fsLabel}" font-weight="700" letter-spacing="0.8" fill="${theme.muted}">GROUP</text>
    <text x="${col2X}" y="${row2Y + Math.round(fsVal * 1.25)}" font-family="${fontFamily}" font-size="${fsVal}" font-weight="600" fill="${theme.text}">${escapeXml(groupInfo)}</text>

    <line x1="${pad}" y1="${barcodeY - Math.round(14 * scale)}" x2="${width - pad}" y2="${barcodeY - Math.round(14 * scale)}" stroke="#e2e8f0" stroke-width="${Math.max(1, 2 * scale)}"/>
    ${buildCode39Svg(idCode, pad, barcodeY, barcodeW, barcodeH, theme.primary)}
    <text x="${width - pad}" y="${barcodeY + Math.round(barcodeH * 0.45)}" text-anchor="end" font-family="monospace" font-size="${Math.max(11, Math.round(20 * scale))}" font-weight="700" letter-spacing="1.5" fill="${theme.primary}">${escapeXml(idCode)}</text>
    <text x="${width - pad}" y="${barcodeY + Math.round(barcodeH * 0.88)}" text-anchor="end" font-family="${fontFamily}" font-size="${Math.max(10, Math.round(14 * scale))}" font-weight="600" fill="${theme.muted}">${escapeXml(phone)}</text>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <clipPath id="cardClip"><rect x="0" y="0" width="${width}" height="${height}" rx="${rx}" ry="${rx}"/></clipPath>
    <linearGradient id="hdrGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.primary}"/>
      <stop offset="100%" stop-color="${theme.secondary}"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#cardClip)">
    <rect width="${width}" height="${height}" fill="#ffffff"/>
    <circle cx="${width - Math.round(60 * scale)}" cy="${height - Math.round(120 * scale)}" r="${Math.round(260 * scale)}" fill="${theme.tint}"/>
    <rect width="${width}" height="${headerH}" fill="url(#hdrGrad)"/>
    <circle cx="${width - Math.round(30 * scale)}" cy="${Math.round(headerH * 0.15)}" r="${Math.round(headerH * 0.9)}" fill="${theme.accent}" fill-opacity="0.18"/>

    ${logoInnerSvg}

    <text x="${logoX + logoSize + Math.round(20 * scale)}" y="${Math.round(headerH * 0.46)}" font-family="${fontFamily}" font-size="${orgFontSize}" font-weight="800" letter-spacing="1" fill="#ffffff">${escapeXml(orgName.toUpperCase())}</text>
    <text x="${logoX + logoSize + Math.round(20 * scale)}" y="${Math.round(headerH * 0.74)}" font-family="${fontFamily}" font-size="${Math.max(10, Math.round(18 * scale))}" font-weight="600" letter-spacing="2" fill="${theme.accent}">${escapeXml(cardType.toUpperCase())}</text>

    ${badgePillSvg}

    ${watermarkSvg}
    ${bodySvg}

    <rect x="0" y="${height - footerH}" width="${width}" height="${footerH}" fill="${theme.primary}"/>
    ${footerLabelSvg}
  </g>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${rx}" ry="${rx}" fill="none" stroke="#cbd5e1" stroke-width="2"/>
</svg>`;
}

function sendJson(res, status, data, headOnly = false) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store'
  });
  res.end(headOnly ? undefined : payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        fail(new Error('Payload too large'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', fail);
  });
}

function serveStatic(reqPath, res, headOnly = false) {
  let decodedPath = reqPath;
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    sendJson(res, 400, { error: 'Invalid path' }, headOnly);
    return;
  }
  const safePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, safePath);

  if (fullPath !== PUBLIC_DIR && !fullPath.startsWith(PUBLIC_DIR + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' }, headOnly);
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') {
        sendJson(res, 404, { error: 'Not found' }, headOnly);
        return;
      }
      sendJson(res, 500, { error: 'Internal server error' }, headOnly);
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const isVendor = safePath.startsWith('vendor/');
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': content.length,
      'Cache-Control': isVendor ? 'public, max-age=86400' : 'no-cache'
    });
    res.end(headOnly ? undefined : content);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendJson(res, 400, { error: 'Malformed request URL' });
    return;
  }
  const isHead = req.method === 'HEAD';
  const isGetOrHead = req.method === 'GET' || isHead;

  if (isGetOrHead && url.pathname === '/api/health') {
    const branding = loadSettings().branding;
    sendJson(res, 200, {
      status: 'ok',
      service: branding.appName,
      version: '2.0.0',
      qrMaxBytes: MAX_BYTE_CAPACITY.L,
      node: process.version
    }, isHead);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/templates') {
    try {
      const settings = loadSettings();
      sendJson(res, 200, {
        templates: listSavedTemplates(),
        defaultTemplateId: settings.defaultTemplateId
      });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/settings') {
    sendJson(res, 200, loadSettings());
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settings') {
    try {
      const payload = await readJsonBody(req);
      const saved = saveSettings(payload);
      sendJson(res, 200, saved);
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      sendJson(res, status, { error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/qr-svg') {
    try {
      const payload = await readJsonBody(req);
      const rawText = payload.text === undefined || payload.text === null ? '' : String(payload.text);
      const text = rawText.length > 0 ? rawText : 'ID-CARD';
      const sizePx = clamp(payload.sizePx, 80, 2400, 320);
      const fg = sanitizeColor(payload.color, '#0f172a');
      const bg = sanitizeColor(payload.bgColor, '#ffffff');
      const ecc = String(payload.ecc || 'M').toUpperCase();
      const autoFallbackEcc = payload.autoFallbackEcc !== false;
      const quietModules = Number.isInteger(Number(payload.quietModules))
        ? Math.max(0, Math.min(8, Number(payload.quietModules)))
        : 4;
      const result = renderStandaloneQrSvg(
        text,
        sizePx,
        fg === 'transparent' ? '#0f172a' : fg,
        bg,
        { ecc, strict: true, autoFallbackEcc, quietModules }
      );
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Length': Buffer.byteLength(result.svg),
        'Cache-Control': 'no-store',
        'X-QR-Version': String(result.version),
        'X-QR-ECC': result.ecc,
        'X-QR-Bytes': String(result.byteLength),
        'X-QR-Modules': String(result.totalModules),
        'X-QR-Truncated': result.truncated ? '1' : '0'
      });
      res.end(result.svg);
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      sendJson(res, status, {
        error: err.message,
        code: err.code || 'QR_ERROR',
        byteLength: err.byteLength,
        maxBytes: err.maxBytes || MAX_BYTE_CAPACITY.L
      });
    }
    return;
  }

  const sampleExcelMatch = url.pathname.match(/^\/api\/templates\/([A-Za-z0-9_-]+)\/sample-excel$/);
  if (sampleExcelMatch && req.method === 'GET') {
    try {
      const tplId = sampleExcelMatch[1];
      let headers = [];
      let sampleRow = [];
      let fileBase = 'sample-cards';

      if (tplId === 'builtin') {
        const defs = getTemplateUsedFieldDefs(null);
        headers = [...defs.map((d) => d.key), 'photo'];
        const branding = loadSettings().branding || DEFAULT_BRANDING;
        const defaults = {
          orgName: branding.defaultOrgName || 'Acme Organization',
          cardType: 'MEMBER ID CARD',
          fullName: 'Alex Morgan',
          idCode: 'ID-2026-0001',
          role: 'Team Member',
          dob: '1995-06-15',
          validThru: '2028-12',
          groupInfo: 'O+',
          phone: '+1 (555) 010-0100',
          email: 'member@example.com',
          address: '100 Main Street, Suite 200, Metro City 10001',
          notes: 'Sample card row for bulk import.'
        };
        sampleRow = [...defs.map((d) => defaults[d.key] || ''), 'alex.jpg'];
        fileBase = 'builtin-sample-format';
      } else {
        const tpl = loadTemplateById(tplId);
        if (!tpl) {
          sendJson(res, 404, { error: 'Template not found' });
          return;
        }
        const { defs, usesPhoto } = getTemplateUsedFieldDefs(tpl);
        headers = defs.map((d) => d.key);
        if (usesPhoto) headers.push('photo');
        sampleRow = defs.map((d) => {
          if (tpl.sampleData && tpl.sampleData[d.key]) return tpl.sampleData[d.key];
          const cf = (tpl.customFields || []).find((c) => c.key === d.key);
          return cf?.defaultValue || `Sample ${d.label}`;
        });
        if (usesPhoto) sampleRow.push('photo1.jpg');
        fileBase = `${sanitizeFolderName(tpl.name) || tpl.id}_sample`;
      }

      const xlsxBuf = buildXlsxBuffer(headers, [sampleRow], 'Cards');
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fileBase}.xlsx"`,
        'Content-Length': xlsxBuf.length,
        'Cache-Control': 'no-store'
      });
      res.end(xlsxBuf);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/bulk/parse') {
    try {
      const payload = await readJsonBody(req);
      const fileName = String(payload.fileName || 'bulk_import.xlsx');
      const baseName = sanitizeFolderName(path.basename(fileName, path.extname(fileName))) || `import_${Date.now()}`;
      const base64Data = String(payload.base64Data || '').replace(/^data:[^;]+;base64,/, '');
      if (!base64Data) {
        sendJson(res, 400, { error: 'Missing file data' });
        return;
      }
      const buf = Buffer.from(base64Data, 'base64');
      let parsed;
      if (/\.csv$/i.test(fileName)) {
        parsed = parseCsvText(buf.toString('utf8'));
      } else {
        parsed = parseXlsxBuffer(buf);
      }
      sendJson(res, 200, {
        folderName: baseName,
        fileName,
        headers: parsed.headers,
        rows: parsed.rows.slice(0, 500),
        rowCount: parsed.rows.length
      });
    } catch (err) {
      sendJson(res, 400, { error: `Could not parse file: ${err.message}` });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/bulk/save-batch') {
    try {
      const payload = await readJsonBody(req);
      const folderName = sanitizeFolderName(payload.folderName || 'bulk_cards') || 'bulk_cards';
      const items = Array.isArray(payload.cards) ? payload.cards.slice(0, 500) : [];
      const saved = [];
      const folderPath = path.resolve(SAVED_CARDS_DIR, folderName);
      if (!folderPath.startsWith(SAVED_CARDS_DIR + path.sep)) {
        sendJson(res, 400, { error: 'Invalid folder name' });
        return;
      }
      ensureDir(folderPath);

      for (let i = 0; i < items.length; i++) {
        const rec = sanitizeCardRecord(items[i], folderName);
        const fp = getCardFilePath(rec.id, folderName);
        if (!fp) continue;
        fs.writeFileSync(fp.full, JSON.stringify(rec, null, 2), 'utf8');
        saved.push({ id: rec.id, name: rec.name, folder: folderName, photoName: rec.photoName });
      }
      sendJson(res, 200, {
        folderName,
        folderPath: `saved_cards/${folderName}`,
        savedCount: saved.length,
        cards: saved
      });
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      sendJson(res, status, { error: err.message });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/cards') {
    try {
      sendJson(res, 200, listSavedCards());
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/cards') {
    try {
      const payload = await readJsonBody(req);
      const rec = sanitizeCardRecord(payload);
      const fp = getCardFilePath(rec.id, rec.folder);
      if (!fp) {
        sendJson(res, 400, { error: 'Invalid card id or folder' });
        return;
      }
      ensureDir(fp.baseDir);
      fs.writeFileSync(fp.full, JSON.stringify(rec, null, 2), 'utf8');
      sendJson(res, 200, { saved: true, card: rec });
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      sendJson(res, status, { error: err.message });
    }
    return;
  }

  const cardFolderDeleteMatch = url.pathname.match(/^\/api\/card-folders\/([A-Za-z0-9_-]+)$/);
  if (cardFolderDeleteMatch && req.method === 'DELETE') {
    try {
      const folder = sanitizeFolderName(cardFolderDeleteMatch[1]);
      const fullDir = path.resolve(SAVED_CARDS_DIR, folder);
      if (!folder || !fullDir.startsWith(SAVED_CARDS_DIR + path.sep) || !fs.existsSync(fullDir)) {
        sendJson(res, 404, { error: 'Folder not found' });
        return;
      }
      fs.rmSync(fullDir, { recursive: true, force: true });
      sendJson(res, 200, { deleted: true, folder });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  const cardMatch = url.pathname.match(/^\/api\/cards\/([A-Za-z0-9_-]+)$/);
  if (cardMatch && req.method === 'GET') {
    try {
      const folder = url.searchParams.get('folder') || '';
      const fp = getCardFilePath(cardMatch[1], folder);
      if (!fp || !fs.existsSync(fp.full)) {
        sendJson(res, 404, { error: 'Card not found' });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(fp.full, 'utf8'));
      sendJson(res, 200, sanitizeCardRecord(raw, fp.folder));
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (cardMatch && req.method === 'DELETE') {
    try {
      const folder = url.searchParams.get('folder') || '';
      const fp = getCardFilePath(cardMatch[1], folder);
      if (!fp || !fs.existsSync(fp.full)) {
        sendJson(res, 404, { error: 'Card not found' });
        return;
      }
      fs.unlinkSync(fp.full);
      sendJson(res, 200, { deleted: true, id: fp.id, folder: fp.folder });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  const templateMatch = url.pathname.match(/^\/api\/templates\/([A-Za-z0-9_-]+)$/);
  if (templateMatch && req.method === 'GET') {
    try {
      const tpl = loadTemplateById(templateMatch[1]);
      if (!tpl) {
        sendJson(res, 404, { error: 'Template not found' });
        return;
      }
      sendJson(res, 200, tpl);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (templateMatch && req.method === 'DELETE') {
    try {
      const filePath = getTemplateFilePath(templateMatch[1]);
      if (!filePath || !fs.existsSync(filePath)) {
        sendJson(res, 404, { error: 'Template not found' });
        return;
      }
      fs.unlinkSync(filePath);
      const currentSettings = loadSettings();
      if (currentSettings.defaultTemplateId === templateMatch[1]) {
        saveSettings({ defaultTemplateId: 'builtin' });
      }
      sendJson(res, 200, { deleted: true, id: templateMatch[1] });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/templates') {
    try {
      const payload = await readJsonBody(req);
      const tpl = sanitizeTemplate(payload);
      ensureTemplatesDir();
      const filePath = getTemplateFilePath(tpl.id);
      if (!filePath) {
        sendJson(res, 400, { error: 'Invalid template id' });
        return;
      }
      fs.writeFileSync(filePath, JSON.stringify(tpl, null, 2), 'utf8');
      sendJson(res, 200, { saved: true, template: tpl });
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      sendJson(res, status, { error: err.message });
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/render-svg') {
    try {
      const payload = await readJsonBody(req);
      let svg;
      if (payload.customTemplate && typeof payload.customTemplate === 'object') {
        svg = renderCustomCardSvg(payload, payload.customTemplate);
      } else if (payload.templateId && payload.templateId !== 'builtin') {
        const saved = loadTemplateById(payload.templateId);
        if (!saved) {
          sendJson(res, 404, { error: 'Custom template not found' });
          return;
        }
        svg = renderCustomCardSvg(payload, saved);
      } else {
        svg = renderCardSvg(payload);
      }
      const side = payload.side === 'back' ? 'back' : 'front';
      const safeName = safeText(payload.idCode, 20, 'sample-card').replace(/[^A-Za-z0-9_-]/g, '_');

      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Disposition': `inline; filename="${safeName}-${side}.svg"`,
        'Content-Length': Buffer.byteLength(svg),
        'Cache-Control': 'no-store'
      });
      res.end(svg);
    } catch (err) {
      const status = err.message === 'Payload too large' ? 413 : 400;
      sendJson(res, status, { error: err.message });
    }
    return;
  }

  if (isGetOrHead) {
    serveStatic(url.pathname, res, isHead);
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed' });
});

server.on('error', (err) => {
  console.error('Server failed to start:', err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const branding = loadSettings().branding;
  console.log(`${branding.appName} running at http://localhost:${PORT} (bind: ${HOST})`);
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down gracefully...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
