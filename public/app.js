'use strict';

const PRESETS = {
  cr80: { widthMm: 85.6, heightMm: 54 },
  vertical: { widthMm: 54, heightMm: 86 },
  event: { widthMm: 100, heightMm: 70 },
  square: { widthMm: 70, heightMm: 70 }
};

const SAMPLE_DEFAULTS = {
  orgName: 'Shivesh Chandra',
  cardType: 'MEMBER ID CARD',
  theme: 'ocean',
  fullName: 'Shivesh Chandra',
  idCode: '1234-0101-9876',
  role: 'Software Learner',
  dob: '1989-11-04',
  validThru: '2028-12',
  groupInfo: 'AB+',
  phone: '+91 82920 00123',
  email: 'shivesh96@gmail.com',
  address: '42 Learning Park, Tech Hub, Saharsa, 852201',
  notes: 'Sample ID card created for personal learning and UI testing. Not a government-issued document.'
};

const QR_ECC_MAX_BYTES = { L: 2953, M: 2331, Q: 1663, H: 1273 };

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function darkenHex(hex, factor = 0.84) {
  const clean = String(hex || '#1d4ed8').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const clampByte = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clampByte(parseInt(full.slice(0, 2), 16) * factor);
  const g = clampByte(parseInt(full.slice(2, 4), 16) * factor);
  const b = clampByte(parseInt(full.slice(4, 6), 16) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

const STANDARD_FIELDS = [
  { key: 'fullName', label: 'Full Name' },
  { key: 'orgName', label: 'Organization Name' },
  { key: 'cardType', label: 'Card Type' },
  { key: 'idCode', label: 'ID Code' },
  { key: 'role', label: 'Role / Dept' },
  { key: 'dob', label: 'DOB / Join Date' },
  { key: 'validThru', label: 'Valid Thru' },
  { key: 'groupInfo', label: 'Blood Group / Tag' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'address', label: 'Address' },
  { key: 'notes', label: 'Note / Instructions' }
];

const FONT_CSS = {
  sans: "Inter, 'Segoe UI', Arial, sans-serif",
  arial: "Arial, Helvetica, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'Courier New', Consolas, monospace",
  hindi: "'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Nirmala UI', 'Mangal', 'Devanagari Sangam MN', sans-serif",
  hindiSerif: "'Noto Serif Devanagari', 'Devanagari MT', 'Kokila', 'Utsaah', serif"
};

function createBlankTemplate() {
  return {
    schema: 'id-card-template-v1',
    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: 'My Custom Card',
    widthMm: 85.6,
    heightMm: 54,
    dpi: 300,
    cornerRadiusPct: 3,
    updatedAt: new Date().toISOString(),
    customFields: [],
    sampleData: {},
    sides: {
      front: { bgColor: '#ffffff', bgImage: '', bgFit: 'fill', elements: [] },
      back: { bgColor: '#ffffff', bgImage: '', bgFit: 'fill', elements: [] }
    }
  };
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function slugKey(label) {
  const words = String(label || '')
    .trim()
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return `field_${Date.now().toString(36)}`;
  return words
    .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join('')
    .slice(0, 32);
}

function sanitizeFileSlug(name) {
  return String(name || 'custom-format')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'custom-format';
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const state = {
  mode: 'generator',
  sideView: 'front',
  photoDataUrl: '',
  photoRawDataUrl: '',
  photoChroma: { enabled: false, color: '#ffffff', tolerance: 35, softness: 15 },
  lastSvg: { front: '', back: '' },
  renderTimer: null,
  renderSeq: 0,
  savedTemplates: [],
  defaultTemplateId: 'builtin',
  branding: {
    appName: 'ID Card Studio',
    tagline: 'Custom Card Designer, Bulk Import & QR Studio',
    badgeText: 'ID',
    logoDataUrl: '',
    primaryColor: '#000000',
    accentColor: '#9D9D9E',
    footerText: '',
    defaultOrgName: 'Cybolite Techservices Pvt. Ltd.',
    cardFooterText: 'OFFICIAL IDENTITY CARD • RETURN IF FOUND',
    sampleBadgeText: '',
    watermarkText: 'SAMPLE CARD',
    defaultWatermark: false
  },
  brandingLogoDraft: '',
  activeTemplateId: 'builtin',
  activeTemplateObj: null,
  customFieldValues: {},
  elementImages: {},
  elementImageRaw: {},
  elementImageChroma: {},
  elementImageNames: {},
  editingCardId: null,
  editingCardFolder: '',
  photoFileName: '',
  savedCards: [],
  savedCardFolders: [],
  qrCache: new Map(),
  lastQrReaderUrl: '',
  lastToolQrUrl: '',
  lastToolQrMeta: null,
  bulk: {
    templateId: 'builtin',
    folderName: '',
    headers: [],
    rows: [],
    photoMap: new Map()
  },
  designer: {
    template: createBlankTemplate(),
    side: 'front',
    selectedId: null,
    zoom: 100,
    samplePreview: false,
    showGrid: true,
    snapGrid: true,
    bgNatural: { front: null, back: null },
    dirty: false
  }
};

let toastTimer = null;
function showToast(msg, kind = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 2800);
}

const els = {
  // Topbar / Modes
  pageTitle: document.getElementById('pageTitle'),
  brandBadge: document.getElementById('brandBadge'),
  brandAppName: document.getElementById('brandAppName'),
  brandTagline: document.getElementById('brandTagline'),
  appFooter: document.getElementById('appFooter'),
  btnOpenBranding: document.getElementById('btnOpenBranding'),
  brandingModal: document.getElementById('brandingModal'),
  btnCloseBrandingModal: document.getElementById('btnCloseBrandingModal'),
  btnCancelBrandingModal: document.getElementById('btnCancelBrandingModal'),
  btnSaveBranding: document.getElementById('btnSaveBranding'),
  btnResetBranding: document.getElementById('btnResetBranding'),
  brandInputAppName: document.getElementById('brandInputAppName'),
  brandInputBadgeText: document.getElementById('brandInputBadgeText'),
  brandInputTagline: document.getElementById('brandInputTagline'),
  brandLogoThumb: document.getElementById('brandLogoThumb'),
  brandLogoInput: document.getElementById('brandLogoInput'),
  brandLogoLabel: document.getElementById('brandLogoLabel'),
  btnClearBrandLogo: document.getElementById('btnClearBrandLogo'),
  brandInputPrimaryColor: document.getElementById('brandInputPrimaryColor'),
  brandInputAccentColor: document.getElementById('brandInputAccentColor'),
  brandInputFooterText: document.getElementById('brandInputFooterText'),
  brandInputDefaultOrg: document.getElementById('brandInputDefaultOrg'),
  brandInputCardFooter: document.getElementById('brandInputCardFooter'),
  brandInputSampleBadge: document.getElementById('brandInputSampleBadge'),
  brandInputWatermarkText: document.getElementById('brandInputWatermarkText'),
  brandInputDefaultWatermark: document.getElementById('brandInputDefaultWatermark'),
  tabGenerator: document.getElementById('tabGenerator'),
  tabDesigner: document.getElementById('tabDesigner'),
  tabCards: document.getElementById('tabCards'),
  tabBulk: document.getElementById('tabBulk'),
  tabTools: document.getElementById('tabTools'),
  generatorView: document.getElementById('generatorView'),
  designerView: document.getElementById('designerView'),
  cardsView: document.getElementById('cardsView'),
  bulkView: document.getElementById('bulkView'),
  toolsView: document.getElementById('toolsView'),
  btnImportGlobal: document.getElementById('btnImportGlobal'),
  importTemplateInput: document.getElementById('importTemplateInput'),
  btnSample: document.getElementById('btnSample'),
  btnReset: document.getElementById('btnReset'),

  // Generator Template picker
  activeTemplateSelect: document.getElementById('activeTemplateSelect'),
  savedCountHint: document.getElementById('savedCountHint'),
  btnOpenDesignerNew: document.getElementById('btnOpenDesignerNew'),
  btnEditSelectedTemplate: document.getElementById('btnEditSelectedTemplate'),
  btnSetDefaultTemplate: document.getElementById('btnSetDefaultTemplate'),
  btnExportSelectedTemplate: document.getElementById('btnExportSelectedTemplate'),
  themeFieldWrap: document.getElementById('themeFieldWrap'),
  standardFieldsGrid: document.getElementById('standardFieldsGrid'),
  customFieldsSection: document.getElementById('customFieldsSection'),
  customFieldsInputs: document.getElementById('customFieldsInputs'),
  photoUploadSection: document.getElementById('photoUploadSection'),
  elementImagesSection: document.getElementById('elementImagesSection'),
  elementImagesInputs: document.getElementById('elementImagesInputs'),
  chkHindiTyping: document.getElementById('chkHindiTyping'),
  editingCardBanner: document.getElementById('editingCardBanner'),
  btnSaveCard: document.getElementById('btnSaveCard'),

  // Designer Sample Data Modal
  btnEditSampleData: document.getElementById('btnEditSampleData'),
  sampleDataModal: document.getElementById('sampleDataModal'),
  sampleDataFields: document.getElementById('sampleDataFields'),
  btnCloseSampleModal: document.getElementById('btnCloseSampleModal'),
  btnCancelSampleModal: document.getElementById('btnCancelSampleModal'),
  btnApplySampleModal: document.getElementById('btnApplySampleModal'),

  // Saved Cards View
  cardsSearchInput: document.getElementById('cardsSearchInput'),
  cardsFolderFilter: document.getElementById('cardsFolderFilter'),
  btnDeleteFolder: document.getElementById('btnDeleteFolder'),
  btnRefreshCards: document.getElementById('btnRefreshCards'),
  savedCardsGrid: document.getElementById('savedCardsGrid'),

  // Bulk Excel View
  bulkTemplateSelect: document.getElementById('bulkTemplateSelect'),
  btnDownloadSampleExcel: document.getElementById('btnDownloadSampleExcel'),
  bulkSampleTable: document.getElementById('bulkSampleTable'),
  bulkExcelInput: document.getElementById('bulkExcelInput'),
  bulkExcelLabel: document.getElementById('bulkExcelLabel'),
  bulkPhotosInput: document.getElementById('bulkPhotosInput'),
  bulkPhotosLabel: document.getElementById('bulkPhotosLabel'),
  bulkPreviewSection: document.getElementById('bulkPreviewSection'),
  bulkPreviewTitle: document.getElementById('bulkPreviewTitle'),
  bulkFolderReadout: document.getElementById('bulkFolderReadout'),
  btnBulkSaveAll: document.getElementById('btnBulkSaveAll'),
  bulkPreviewTable: document.getElementById('bulkPreviewTable'),

  // Tools View
  qrDropZone: document.getElementById('qrDropZone'),
  qrReadInput: document.getElementById('qrReadInput'),
  qrReadLabel: document.getElementById('qrReadLabel'),
  qrReaderPreviewWrap: document.getElementById('qrReaderPreviewWrap'),
  qrReaderImg: document.getElementById('qrReaderImg'),
  qrReadResult: document.getElementById('qrReadResult'),
  btnCopyQrResult: document.getElementById('btnCopyQrResult'),
  btnClearQrResult: document.getElementById('btnClearQrResult'),
  btnOpenQrLink: document.getElementById('btnOpenQrLink'),
  qrReadStatus: document.getElementById('qrReadStatus'),
  toolQrText: document.getElementById('toolQrText'),
  toolQrEcc: document.getElementById('toolQrEcc'),
  toolQrPngSize: document.getElementById('toolQrPngSize'),
  toolQrFg: document.getElementById('toolQrFg'),
  toolQrBg: document.getElementById('toolQrBg'),
  toolQrMeta: document.getElementById('toolQrMeta'),
  toolQrPreview: document.getElementById('toolQrPreview'),
  btnDownloadToolQrSvg: document.getElementById('btnDownloadToolQrSvg'),
  btnDownloadToolQrPng: document.getElementById('btnDownloadToolQrPng'),

  // Generator fields
  orgName: document.getElementById('orgName'),
  cardType: document.getElementById('cardType'),
  theme: document.getElementById('theme'),
  fullName: document.getElementById('fullName'),
  idCode: document.getElementById('idCode'),
  role: document.getElementById('role'),
  dob: document.getElementById('dob'),
  validThru: document.getElementById('validThru'),
  groupInfo: document.getElementById('groupInfo'),
  phone: document.getElementById('phone'),
  email: document.getElementById('email'),
  address: document.getElementById('address'),
  notes: document.getElementById('notes'),
  photoInput: document.getElementById('photoInput'),
  photoLabel: document.getElementById('photoLabel'),
  photoZoom: document.getElementById('photoZoom'),
  photoZoomVal: document.getElementById('photoZoomVal'),
  photoOffsetY: document.getElementById('photoOffsetY'),
  photoOffsetYVal: document.getElementById('photoOffsetYVal'),
  btnRemovePhoto: document.getElementById('btnRemovePhoto'),
  photoChromaEnabled: document.getElementById('photoChromaEnabled'),
  photoChromaControls: document.getElementById('photoChromaControls'),
  photoChromaThumb: document.getElementById('photoChromaThumb'),
  photoChromaColor: document.getElementById('photoChromaColor'),
  photoChromaColorHex: document.getElementById('photoChromaColorHex'),
  photoChromaTolerance: document.getElementById('photoChromaTolerance'),
  photoChromaToleranceVal: document.getElementById('photoChromaToleranceVal'),
  photoChromaSoftness: document.getElementById('photoChromaSoftness'),
  photoChromaSoftnessVal: document.getElementById('photoChromaSoftnessVal'),
  sizePreset: document.getElementById('sizePreset'),
  widthMm: document.getElementById('widthMm'),
  heightMm: document.getElementById('heightMm'),
  dpi: document.getElementById('dpi'),
  exportFormat: document.getElementById('exportFormat'),
  cornerRadius: document.getElementById('cornerRadius'),
  cornerRadiusVal: document.getElementById('cornerRadiusVal'),
  watermark: document.getElementById('watermark'),
  previewZoom: document.getElementById('previewZoom'),
  previewZoomVal: document.getElementById('previewZoomVal'),
  frontSlot: document.getElementById('frontSlot'),
  backSlot: document.getElementById('backSlot'),
  frontPreview: document.getElementById('frontPreview'),
  backPreview: document.getElementById('backPreview'),
  pixelSummary: document.getElementById('pixelSummary'),
  dimReadout: document.getElementById('dimReadout'),
  apiStatus: document.getElementById('apiStatus'),
  btnDownloadFront: document.getElementById('btnDownloadFront'),
  btnDownloadBack: document.getElementById('btnDownloadBack'),

  // Designer Setup
  btnDesignerNew: document.getElementById('btnDesignerNew'),
  tplName: document.getElementById('tplName'),
  tplSizePreset: document.getElementById('tplSizePreset'),
  tplWidthMm: document.getElementById('tplWidthMm'),
  tplHeightMm: document.getElementById('tplHeightMm'),
  tplDpi: document.getElementById('tplDpi'),
  tplCornerRadius: document.getElementById('tplCornerRadius'),
  bgSideLabel: document.getElementById('bgSideLabel'),
  btnClearBg: document.getElementById('btnClearBg'),
  tplBgInput: document.getElementById('tplBgInput'),
  tplBgLabel: document.getElementById('tplBgLabel'),
  tplBgFit: document.getElementById('tplBgFit'),
  tplBgColor: document.getElementById('tplBgColor'),
  btnMatchImageRatio: document.getElementById('btnMatchImageRatio'),
  addFieldSelect: document.getElementById('addFieldSelect'),
  btnAddField: document.getElementById('btnAddField'),
  newCustomFieldLabel: document.getElementById('newCustomFieldLabel'),
  btnAddCustomField: document.getElementById('btnAddCustomField'),
  customFieldsList: document.getElementById('customFieldsList'),
  layerCount: document.getElementById('layerCount'),
  layersList: document.getElementById('layersList'),
  btnImportInDesigner: document.getElementById('btnImportInDesigner'),
  savedTemplatesList: document.getElementById('savedTemplatesList'),

  // Designer Center
  chkSamplePreview: document.getElementById('chkSamplePreview'),
  chkShowGrid: document.getElementById('chkShowGrid'),
  chkSnapGrid: document.getElementById('chkSnapGrid'),
  designerZoom: document.getElementById('designerZoom'),
  designerZoomVal: document.getElementById('designerZoomVal'),
  selectedSummary: document.getElementById('selectedSummary'),
  btnCenterH: document.getElementById('btnCenterH'),
  btnCenterV: document.getElementById('btnCenterV'),
  btnDuplicateEl: document.getElementById('btnDuplicateEl'),
  btnDeleteEl: document.getElementById('btnDeleteEl'),
  designerCanvas: document.getElementById('designerCanvas'),
  canvasBgImg: document.getElementById('canvasBgImg'),
  canvasEmptyHint: document.getElementById('canvasEmptyHint'),
  canvasElements: document.getElementById('canvasElements'),
  designerDimReadout: document.getElementById('designerDimReadout'),
  btnExportTplFile: document.getElementById('btnExportTplFile'),
  btnSaveTemplate: document.getElementById('btnSaveTemplate'),
  btnUseTemplate: document.getElementById('btnUseTemplate'),

  // Designer Inspector
  inspTypeBadge: document.getElementById('inspTypeBadge'),
  inspEmpty: document.getElementById('inspEmpty'),
  inspControls: document.getElementById('inspControls'),
  inspLabel: document.getElementById('inspLabel'),
  inspFieldKeyWrap: document.getElementById('inspFieldKeyWrap'),
  inspFieldKey: document.getElementById('inspFieldKey'),
  inspTextWrap: document.getElementById('inspTextWrap'),
  inspTextLabel: document.getElementById('inspTextLabel'),
  inspText: document.getElementById('inspText'),
  inspImageWrap: document.getElementById('inspImageWrap'),
  inspImageInput: document.getElementById('inspImageInput'),
  inspImageLabel: document.getElementById('inspImageLabel'),
  inspChromaColor: document.getElementById('inspChromaColor'),
  inspChromaTolerance: document.getElementById('inspChromaTolerance'),
  inspChromaToleranceVal: document.getElementById('inspChromaToleranceVal'),
  inspChromaSoftness: document.getElementById('inspChromaSoftness'),
  inspChromaSoftnessVal: document.getElementById('inspChromaSoftnessVal'),
  btnApplyInspChroma: document.getElementById('btnApplyInspChroma'),
  btnResetInspChroma: document.getElementById('btnResetInspChroma'),
  btnClearInspImage: document.getElementById('btnClearInspImage'),
  inspFitWrap: document.getElementById('inspFitWrap'),
  inspFit: document.getElementById('inspFit'),
  inspX: document.getElementById('inspX'),
  inspY: document.getElementById('inspY'),
  inspW: document.getElementById('inspW'),
  inspH: document.getElementById('inspH'),
  inspTypographyWrap: document.getElementById('inspTypographyWrap'),
  inspFontFamily: document.getElementById('inspFontFamily'),
  inspFontSize: document.getElementById('inspFontSize'),
  inspFontWeight: document.getElementById('inspFontWeight'),
  inspTextAlign: document.getElementById('inspTextAlign'),
  inspVerticalAlign: document.getElementById('inspVerticalAlign'),
  inspLineHeight: document.getElementById('inspLineHeight'),
  inspLetterSpacing: document.getElementById('inspLetterSpacing'),
  inspItalic: document.getElementById('inspItalic'),
  inspUppercase: document.getElementById('inspUppercase'),
  inspWrap: document.getElementById('inspWrap'),
  inspColorWrap: document.getElementById('inspColorWrap'),
  inspColor: document.getElementById('inspColor'),
  inspOpacity: document.getElementById('inspOpacity'),
  inspBgColor: document.getElementById('inspBgColor'),
  inspBgTransparent: document.getElementById('inspBgTransparent'),
  inspBorderColor: document.getElementById('inspBorderColor'),
  inspBorderTransparent: document.getElementById('inspBorderTransparent'),
  inspBorderWidth: document.getElementById('inspBorderWidth'),
  inspBorderRadius: document.getElementById('inspBorderRadius'),
  inspPadding: document.getElementById('inspPadding'),
  btnBringFront: document.getElementById('btnBringFront'),
  btnSendBack: document.getElementById('btnSendBack')
};

/* ==================== MODE SWITCHING ==================== */
function setMode(mode) {
  const valid = ['generator', 'designer', 'cards', 'bulk', 'tools'];
  state.mode = valid.includes(mode) ? mode : 'generator';
  els.generatorView.classList.toggle('hidden', state.mode !== 'generator');
  els.designerView.classList.toggle('hidden', state.mode !== 'designer');
  els.cardsView.classList.toggle('hidden', state.mode !== 'cards');
  els.bulkView.classList.toggle('hidden', state.mode !== 'bulk');
  els.toolsView.classList.toggle('hidden', state.mode !== 'tools');

  els.tabGenerator.classList.toggle('active', state.mode === 'generator');
  els.tabDesigner.classList.toggle('active', state.mode === 'designer');
  els.tabCards.classList.toggle('active', state.mode === 'cards');
  els.tabBulk.classList.toggle('active', state.mode === 'bulk');
  els.tabTools.classList.toggle('active', state.mode === 'tools');

  const isGen = state.mode === 'generator';
  els.btnSample.classList.toggle('hidden', !isGen);
  els.btnReset.classList.toggle('hidden', !isGen);

  if (state.mode === 'designer') {
    syncDesignerSetupInputs();
    renderDesignerCanvas();
    renderLayersList();
    renderInspector();
    renderSavedTemplatesLists();
  } else if (state.mode === 'cards') {
    loadSavedCards();
  } else if (state.mode === 'bulk') {
    renderBulkTemplateOptions();
    renderBulkSampleTable();
  } else if (state.mode === 'tools') {
    renderToolQrPreview();
  } else {
    refreshPreviews();
  }
}

/* ==================== GENERATOR HELPERS ==================== */
function mmToPx(mm, dpi) {
  return Math.round((Number(mm) / 25.4) * Number(dpi));
}

function getDimensions() {
  const widthMm = clampNum(els.widthMm.value, 20, 300, 85.6);
  const heightMm = clampNum(els.heightMm.value, 20, 300, 54);
  const dpi = Number(els.dpi.value) || 300;
  return {
    widthMm,
    heightMm,
    dpi,
    widthPx: mmToPx(widthMm, dpi),
    heightPx: mmToPx(heightMm, dpi)
  };
}

function collectPayload(side) {
  const dims = getDimensions();
  const payload = {
    side,
    orgName: els.orgName.value,
    cardType: els.cardType.value,
    theme: els.theme.value,
    fullName: els.fullName.value,
    idCode: els.idCode.value,
    role: els.role.value,
    dob: els.dob.value,
    validThru: els.validThru.value,
    groupInfo: els.groupInfo.value,
    phone: els.phone.value,
    email: els.email.value,
    address: els.address.value,
    notes: els.notes.value,
    customFields: state.customFieldValues,
    elementImages: state.elementImages,
    photoDataUrl: state.photoDataUrl,
    photoZoom: Number(els.photoZoom.value),
    photoOffsetY: Number(els.photoOffsetY.value),
    cornerRadiusPct: Number(els.cornerRadius.value),
    watermark: els.watermark.checked,
    widthPx: dims.widthPx,
    heightPx: dims.heightPx
  };

  if (state.activeTemplateId !== 'builtin' && state.activeTemplateObj) {
    payload.customTemplate = state.activeTemplateObj;
  }
  return payload;
}

function updateReadouts() {
  const dims = getDimensions();
  els.photoZoomVal.textContent = `${Number(els.photoZoom.value).toFixed(2)}×`;
  els.photoOffsetYVal.textContent = `${els.photoOffsetY.value}%`;
  els.cornerRadiusVal.textContent = `${els.cornerRadius.value}%`;
  els.previewZoomVal.textContent = `${els.previewZoom.value}%`;
  els.pixelSummary.textContent = `${dims.widthPx} × ${dims.heightPx} px`;
  els.dimReadout.textContent = `${dims.widthMm} × ${dims.heightMm} mm • ${dims.widthPx} × ${dims.heightPx} px @ ${dims.dpi} DPI`;

  const zoomScale = Number(els.previewZoom.value) / 100;
  els.frontPreview.style.transform = `scale(${zoomScale})`;
  els.backPreview.style.transform = `scale(${zoomScale})`;
  els.frontPreview.style.transformOrigin = 'top center';
  els.backPreview.style.transformOrigin = 'top center';
}

function updateSideVisibility() {
  els.frontSlot.classList.toggle('hidden', state.sideView === 'back');
  els.backSlot.classList.toggle('hidden', state.sideView === 'front');
  document.querySelectorAll('.seg-btn[data-side]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.side === state.sideView);
  });
}

function getTemplateUsedFields(tpl) {
  if (!tpl) {
    return {
      keys: new Set(STANDARD_FIELDS.map((f) => f.key)),
      usesPhoto: true,
      isCustomTemplate: false
    };
  }
  const keys = new Set();
  let usesPhoto = false;
  for (const side of ['front', 'back']) {
    for (const el of tpl.sides?.[side]?.elements || []) {
      if (el.type === 'photo') usesPhoto = true;
      if (el.type === 'field' || el.type === 'barcode') {
        if (el.fieldKey) keys.add(el.fieldKey);
      } else if (el.type === 'qr') {
        if (el.fieldKey && el.fieldKey !== '__static__') {
          keys.add(el.fieldKey);
        }
        const matches = String(el.text || '').matchAll(/\{\{([A-Za-z0-9_-]+)\}\}/g);
        for (const m of matches) keys.add(m[1]);
      }
    }
  }
  return { keys, usesPhoto, isCustomTemplate: true };
}

function updateGeneratorVisibleFields() {
  const tpl = state.activeTemplateId !== 'builtin' ? state.activeTemplateObj : null;
  const { keys, usesPhoto, isCustomTemplate } = getTemplateUsedFields(tpl);

  // Show only standard fields actually used in custom template
  els.standardFieldsGrid.querySelectorAll('[data-field-key]').forEach((wrap) => {
    const key = wrap.dataset.fieldKey;
    const show = !isCustomTemplate || keys.has(key);
    wrap.classList.toggle('hidden', !show);
  });

  // Hide photo upload if custom template has no photo box
  els.photoUploadSection.classList.toggle('hidden', isCustomTemplate && !usesPhoto);
}

function renderGeneratorCustomFields() {
  const tpl = state.activeTemplateId !== 'builtin' ? state.activeTemplateObj : null;
  const { keys } = getTemplateUsedFields(tpl);
  const allCustom = tpl?.customFields || [];
  const fields = tpl ? allCustom.filter((cf) => keys.has(cf.key)) : [];
  els.customFieldsInputs.innerHTML = '';

  if (fields.length === 0) {
    els.customFieldsSection.classList.add('hidden');
    return;
  }

  els.customFieldsSection.classList.remove('hidden');
  fields.forEach((cf) => {
    const label = document.createElement('label');
    label.className = 'field span-2';
    const span = document.createElement('span');
    span.textContent = cf.label || cf.key;
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 120;
    input.dataset.hindiCandidate = /hindi|हिंदी|देवनागरी/i.test(cf.label || cf.key) ? '1' : '0';
    input.placeholder = cf.defaultValue || tpl.sampleData?.[cf.key] || `Enter ${cf.label || cf.key}`;
    if (state.customFieldValues[cf.key] === undefined && cf.defaultValue) {
      state.customFieldValues[cf.key] = cf.defaultValue;
    }
    input.value = state.customFieldValues[cf.key] ?? '';
    input.addEventListener('input', () => {
      state.customFieldValues[cf.key] = input.value;
      scheduleRender();
    });
    attachHindiTypingListener(input);
    label.appendChild(span);
    label.appendChild(input);
    els.customFieldsInputs.appendChild(label);
  });
}

function updateDefaultTemplateButton() {
  const isDefault = state.defaultTemplateId === state.activeTemplateId;
  els.btnSetDefaultTemplate.textContent = isDefault ? '★ Default' : '☆ Set Default';
  els.btnSetDefaultTemplate.classList.toggle('default-star', isDefault);
}

async function setDefaultTemplate(id) {
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultTemplateId: id || 'builtin' })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update default');
    state.defaultTemplateId = data.defaultTemplateId;
    updateDefaultTemplateButton();
    renderSavedTemplatesLists();
    showToast(id === 'builtin' ? 'Built-in format set as default' : 'Saved format set as default', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/* ==================== CHROMA KEY (BACKGROUND COLOR REMOVAL) ==================== */
function hexToRgb(hex) {
  const clean = String(hex || '#ffffff').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, 'f').slice(0, 6);
  return {
    r: parseInt(full.slice(0, 2), 16) || 0,
    g: parseInt(full.slice(2, 4), 16) || 0,
    b: parseInt(full.slice(4, 6), 16) || 0
  };
}

async function applyChromaKey(dataUrl, options = {}) {
  if (!dataUrl) return '';
  const { color = '#ffffff', tolerance = 35, softness = 15 } = options;
  const target = hexToRgb(color);
  const tol = clampNum(tolerance, 0, 150, 35);
  const soft = clampNum(softness, 0, 50, 15);
  // Map tolerance (0–150) & softness (0–50) onto Euclidean RGB distance (0–441)
  const tDist = tol * 2.2;
  const sDist = soft * 2.2;

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image for chroma filter'));
    el.src = dataUrl;
  });

  const maxSide = 1600;
  let w = img.naturalWidth || img.width || 1;
  let h = img.naturalHeight || img.height || 1;
  if (Math.max(w, h) > maxSide) {
    const ratio = maxSide / Math.max(w, h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const d = imageData.data;

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0) continue;
    const dr = d[i] - target.r;
    const dg = d[i + 1] - target.g;
    const db = d[i + 2] - target.b;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    if (dist <= tDist) {
      d[i + 3] = 0;
    } else if (sDist > 0 && dist < tDist + sDist) {
      const factor = (dist - tDist) / sDist;
      d[i + 3] = Math.round(a * factor);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

function updatePhotoChromaThumb() {
  if (!els.photoChromaThumb) return;
  els.photoChromaThumb.innerHTML = '';
  if (state.photoDataUrl) {
    const img = document.createElement('img');
    img.src = state.photoDataUrl;
    img.alt = 'Photo preview';
    els.photoChromaThumb.appendChild(img);
  } else {
    els.photoChromaThumb.textContent = 'PNG';
  }
}

let photoChromaSeq = 0;
async function reprocessPhotoChroma() {
  const raw = state.photoRawDataUrl || state.photoDataUrl;
  const cfg = state.photoChroma;
  els.photoChromaControls.classList.toggle('hidden', !cfg.enabled);
  els.photoChromaColor.value = cfg.color;
  els.photoChromaColorHex.textContent = cfg.color;
  els.photoChromaTolerance.value = String(cfg.tolerance);
  els.photoChromaToleranceVal.textContent = String(cfg.tolerance);
  els.photoChromaSoftness.value = String(cfg.softness);
  els.photoChromaSoftnessVal.textContent = String(cfg.softness);

  if (!raw) {
    updatePhotoChromaThumb();
    return;
  }

  const seq = ++photoChromaSeq;
  if (!cfg.enabled) {
    state.photoDataUrl = raw;
    updatePhotoChromaThumb();
    if (state.mode === 'designer') renderDesignerCanvas();
    else scheduleRender();
    return;
  }

  try {
    const processed = await applyChromaKey(raw, cfg);
    if (seq !== photoChromaSeq) return;
    state.photoDataUrl = processed;
    updatePhotoChromaThumb();
    if (state.mode === 'designer') renderDesignerCanvas();
    else scheduleRender();
  } catch (err) {
    showToast(err.message, 'err');
  }
}

const elementChromaSeq = {};
async function reprocessElementImageChroma(elId, thumbEl) {
  const raw = state.elementImageRaw[elId] || state.elementImages[elId];
  if (!raw) return;
  const cfg = state.elementImageChroma[elId] || { enabled: false, color: '#ffffff', tolerance: 35, softness: 15 };
  const seq = (elementChromaSeq[elId] || 0) + 1;
  elementChromaSeq[elId] = seq;

  const result = cfg.enabled ? await applyChromaKey(raw, cfg) : raw;
  if (elementChromaSeq[elId] !== seq) return;
  state.elementImages[elId] = result;
  if (thumbEl) {
    thumbEl.innerHTML = '';
    const img = document.createElement('img');
    img.src = result;
    thumbEl.appendChild(img);
  }
  scheduleRender();
}

function getTemplateImageElements(tpl) {
  if (!tpl) return [];
  const items = [];
  for (const side of ['front', 'back']) {
    for (const el of tpl.sides?.[side]?.elements || []) {
      if (el.type === 'image') {
        items.push({
          id: el.id,
          side,
          label: el.label || 'Logo / Stamp',
          defaultImage: el.imageDataUrl || ''
        });
      }
    }
  }
  return items;
}

function renderGeneratorElementImages() {
  const tpl = state.activeTemplateId !== 'builtin' ? state.activeTemplateObj : null;
  const items = getTemplateImageElements(tpl);
  if (!els.elementImagesSection || !els.elementImagesInputs) return;
  els.elementImagesInputs.innerHTML = '';

  if (items.length === 0) {
    els.elementImagesSection.classList.add('hidden');
    return;
  }

  els.elementImagesSection.classList.remove('hidden');
  items.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'element-image-card';

    const head = document.createElement('div');
    head.className = 'element-image-head';
    const title = document.createElement('span');
    title.textContent = `${item.label} (${item.side === 'front' ? 'Front' : 'Back'})`;
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn-link';
    clearBtn.textContent = state.elementImages[item.id] ? 'Reset' : 'Clear';
    clearBtn.disabled = !state.elementImages[item.id];
    clearBtn.addEventListener('click', () => {
      delete state.elementImages[item.id];
      delete state.elementImageRaw[item.id];
      delete state.elementImageChroma[item.id];
      delete state.elementImageNames[item.id];
      renderGeneratorElementImages();
      scheduleRender();
    });
    head.appendChild(title);
    head.appendChild(clearBtn);

    const row = document.createElement('div');
    row.className = 'element-image-row';

    const thumb = document.createElement('div');
    thumb.className = 'checker-thumb';
    const activeUrl = state.elementImages[item.id] || item.defaultImage;
    if (activeUrl) {
      const img = document.createElement('img');
      img.src = activeUrl;
      img.alt = item.label;
      thumb.appendChild(img);
    } else {
      thumb.textContent = 'PNG';
    }

    const drop = document.createElement('label');
    drop.className = 'file-drop compact-drop';
    drop.style.flex = '1';
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/webp,image/gif,image/jpeg';
    const span = document.createElement('span');
    span.textContent = state.elementImageNames[item.id]
      ? `Uploaded: ${state.elementImageNames[item.id]}`
      : item.defaultImage
        ? 'Using template image (click to replace)'
        : 'Upload transparent PNG / WebP / JPG';

    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 4 * 1024 * 1024) {
        showToast('Please choose an image smaller than 4 MB.', 'err');
        input.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        state.elementImageRaw[item.id] = rawUrl;
        state.elementImages[item.id] = rawUrl;
        state.elementImageNames[item.id] = file.name;
        if (!state.elementImageChroma[item.id]) {
          state.elementImageChroma[item.id] = { enabled: false, color: '#ffffff', tolerance: 35, softness: 15 };
        }
        renderGeneratorElementImages();
        if (state.elementImageChroma[item.id].enabled) {
          reprocessElementImageChroma(item.id, null);
        } else {
          scheduleRender();
        }
        showToast(`Loaded "${file.name}" for ${item.label}`, 'ok');
      };
      reader.readAsDataURL(file);
    });

    drop.appendChild(input);
    drop.appendChild(span);
    row.appendChild(thumb);
    row.appendChild(drop);

    card.appendChild(head);
    card.appendChild(row);

    // Chroma filter controls for each Logo / Stamp / Image
    if (activeUrl) {
      if (!state.elementImageRaw[item.id]) {
        state.elementImageRaw[item.id] = activeUrl;
      }
      if (!state.elementImageChroma[item.id]) {
        state.elementImageChroma[item.id] = { enabled: false, color: '#ffffff', tolerance: 35, softness: 15 };
      }
      const cfg = state.elementImageChroma[item.id];

      const chromaBox = document.createElement('div');
      chromaBox.className = 'chroma-box';

      const cHead = document.createElement('div');
      cHead.className = 'chroma-head';

      const cToggleLabel = document.createElement('label');
      cToggleLabel.className = 'mini-check';
      const cToggle = document.createElement('input');
      cToggle.type = 'checkbox';
      cToggle.checked = Boolean(cfg.enabled);
      const cToggleText = document.createElement('span');
      cToggleText.textContent = 'Remove BG (Chroma)';
      cToggleLabel.appendChild(cToggle);
      cToggleLabel.appendChild(cToggleText);

      const presets = document.createElement('div');
      presets.className = 'chroma-presets';
      [['White', '#ffffff'], ['Black', '#000000'], ['Green', '#00ff00']].forEach(([pLbl, pHex]) => {
        const pb = document.createElement('button');
        pb.type = 'button';
        pb.className = 'chroma-chip';
        pb.textContent = pLbl;
        pb.addEventListener('click', () => {
          cfg.enabled = true;
          cfg.color = pHex;
          cToggle.checked = true;
          cColor.value = pHex;
          cControls.classList.remove('hidden');
          reprocessElementImageChroma(item.id, thumb);
        });
        presets.appendChild(pb);
      });

      cHead.appendChild(cToggleLabel);
      cHead.appendChild(presets);

      const cControls = document.createElement('div');
      cControls.className = `chroma-sliders mt-6${cfg.enabled ? '' : ' hidden'}`;

      const cLine = document.createElement('div');
      cLine.className = 'chroma-color-line';
      const cColor = document.createElement('input');
      cColor.type = 'color';
      cColor.value = cfg.color;
      const cTolLabel = document.createElement('span');
      cTolLabel.className = 'hint';
      cTolLabel.textContent = `Tol: ${cfg.tolerance}`;
      const cTol = document.createElement('input');
      cTol.type = 'range';
      cTol.min = '0';
      cTol.max = '150';
      cTol.value = String(cfg.tolerance);
      cTol.style.flex = '1';
      cLine.appendChild(cColor);
      cLine.appendChild(cTolLabel);
      cLine.appendChild(cTol);

      const cSoftRow = document.createElement('div');
      cSoftRow.className = 'range-row compact-range';
      const cSoftLabel = document.createElement('label');
      cSoftLabel.textContent = `Softness: ${cfg.softness}`;
      const cSoft = document.createElement('input');
      cSoft.type = 'range';
      cSoft.min = '0';
      cSoft.max = '50';
      cSoft.value = String(cfg.softness);
      cSoftRow.appendChild(cSoftLabel);
      cSoftRow.appendChild(cSoft);

      cControls.appendChild(cLine);
      cControls.appendChild(cSoftRow);

      cToggle.addEventListener('change', () => {
        cfg.enabled = cToggle.checked;
        cControls.classList.toggle('hidden', !cfg.enabled);
        reprocessElementImageChroma(item.id, thumb);
      });
      cColor.addEventListener('input', () => {
        cfg.color = cColor.value;
        reprocessElementImageChroma(item.id, thumb);
      });
      cTol.addEventListener('input', () => {
        cfg.tolerance = Number(cTol.value);
        cTolLabel.textContent = `Tol: ${cfg.tolerance}`;
        reprocessElementImageChroma(item.id, thumb);
      });
      cSoft.addEventListener('input', () => {
        cfg.softness = Number(cSoft.value);
        cSoftLabel.textContent = `Softness: ${cfg.softness}`;
        reprocessElementImageChroma(item.id, thumb);
      });

      chromaBox.appendChild(cHead);
      chromaBox.appendChild(cControls);
      card.appendChild(chromaBox);
    }

    els.elementImagesInputs.appendChild(card);
  });
}

async function selectActiveTemplate(id, preserveCardFields = false) {
  if (!id || id === 'builtin') {
    state.activeTemplateId = 'builtin';
    state.activeTemplateObj = null;
    els.activeTemplateSelect.value = 'builtin';
    els.btnEditSelectedTemplate.disabled = true;
    els.btnExportSelectedTemplate.disabled = true;
    els.themeFieldWrap.classList.remove('hidden');
    if (!preserveCardFields) els.watermark.checked = true;
    updateDefaultTemplateButton();
    updateGeneratorVisibleFields();
    renderGeneratorCustomFields();
    renderGeneratorElementImages();
    refreshPreviews();
    return;
  }

  try {
    const tpl = await fetchTemplateById(id);
    state.activeTemplateId = tpl.id;
    state.activeTemplateObj = tpl;
    els.activeTemplateSelect.value = tpl.id;
    els.btnEditSelectedTemplate.disabled = false;
    els.btnExportSelectedTemplate.disabled = false;
    els.themeFieldWrap.classList.add('hidden');
    if (!preserveCardFields) {
      els.widthMm.value = tpl.widthMm;
      els.heightMm.value = tpl.heightMm;
      els.dpi.value = String(tpl.dpi || 300);
      els.cornerRadius.value = String(tpl.cornerRadiusPct ?? 0);
      els.sizePreset.value = 'custom';
      els.watermark.checked = false;
    }
    updateDefaultTemplateButton();
    updateGeneratorVisibleFields();
    renderGeneratorCustomFields();
    renderGeneratorElementImages();
    refreshPreviews();
  } catch (err) {
    showToast(`Could not load format: ${err.message}`, 'err');
  }
}

async function fetchSvgFromServer(side) {
  const res = await fetch('/api/render-svg', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(collectPayload(side))
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `API error (${res.status})`);
  }
  return res.text();
}

function setPreviewImage(container, svgMarkup, altText) {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const nextUrl = URL.createObjectURL(blob);
  const oldUrl = container.dataset.blobUrl;

  let img = container.querySelector('img');
  if (!img) {
    img = document.createElement('img');
    container.appendChild(img);
  }
  img.alt = altText;
  img.src = nextUrl;
  container.dataset.blobUrl = nextUrl;

  if (oldUrl) {
    setTimeout(() => URL.revokeObjectURL(oldUrl), 250);
  }
}

async function refreshPreviews() {
  const seq = ++state.renderSeq;
  updateReadouts();

  try {
    const [frontSvg, backSvg] = await Promise.all([
      fetchSvgFromServer('front'),
      fetchSvgFromServer('back')
    ]);
    if (seq !== state.renderSeq) return;

    state.lastSvg.front = frontSvg;
    state.lastSvg.back = backSvg;
    setPreviewImage(els.frontPreview, frontSvg, 'Front ID card preview');
    setPreviewImage(els.backPreview, backSvg, 'Back ID card preview');
    const label = state.activeTemplateObj ? `Custom: ${state.activeTemplateObj.name}` : 'Node.js API connected';
    els.apiStatus.textContent = label;
    els.apiStatus.className = 'status-dot ok';
  } catch (err) {
    if (seq !== state.renderSeq) return;
    els.apiStatus.textContent = `Server unavailable: ${err.message}`;
    els.apiStatus.className = 'status-dot err';
  }
}

function scheduleRender() {
  updateReadouts();
  clearTimeout(state.renderTimer);
  state.renderTimer = setTimeout(refreshPreviews, 140);
}

function triggerDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadCard(side) {
  const format = els.exportFormat.value;
  const dims = getDimensions();
  const baseName = sanitizeFileSlug(els.idCode.value || state.activeTemplateObj?.name || 'sample-card');
  const filename = `${baseName}-${side}-${dims.widthPx}x${dims.heightPx}.${format}`;

  const svgMarkup = await fetchSvgFromServer(side);

  if (format === 'svg') {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 500);
    return;
  }

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not rasterize card SVG'));
      el.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = dims.widthPx;
    canvas.height = dims.heightPx;
    const ctx = canvas.getContext('2d');

    if (format === 'jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const mime = `image/${format}`;
    const dataUrl = canvas.toDataURL(mime, format === 'png' ? undefined : 0.94);
    triggerDownload(dataUrl, filename);
    showToast(`Downloaded ${filename}`, 'ok');
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/* ==================== TEMPLATES API + IMPORT / EXPORT ==================== */
async function loadTemplatesList() {
  try {
    const res = await fetch('/api/templates');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.savedTemplates = Array.isArray(data.templates) ? data.templates : [];
    if (data.defaultTemplateId) {
      state.defaultTemplateId = data.defaultTemplateId;
    }
  } catch {
    state.savedTemplates = [];
  }
  renderSavedTemplatesLists();
  updateDefaultTemplateButton();
}

async function fetchTemplateById(id) {
  const res = await fetch(`/api/templates/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('Template not found');
  return res.json();
}

async function saveTemplateToServer(tpl) {
  const res = await fetch('/api/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tpl)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Save failed (${res.status})`);
  }
  return data.template;
}

async function deleteTemplateOnServer(id) {
  const res = await fetch(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Delete failed');
}

function downloadTemplateJson(tpl) {
  const payload = {
    ...tpl,
    schema: 'id-card-template-v1',
    exportedAt: new Date().toISOString()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const filename = `${sanitizeFileSlug(tpl.name)}.idtemplate.json`;
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 600);
  showToast(`Exported ${filename}`, 'ok');
}

async function handleImportTemplateFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || !parsed.sides) {
      throw new Error('Invalid format file — missing sides data.');
    }
    // Assign a fresh ID if no ID or let server sanitize; keeping imported ID allows re-importing cleanly
    if (!parsed.id) {
      parsed.id = `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    }
    const saved = await saveTemplateToServer(parsed);
    await loadTemplatesList();
    state.designer.template = deepClone(saved);
    state.designer.selectedId = null;
    state.designer.side = 'front';
    state.designer.bgNatural = { front: null, back: null };
    setMode('designer');
    showToast(`Imported & saved "${saved.name}"`, 'ok');
  } catch (err) {
    showToast(`Import failed: ${err.message}`, 'err');
  } finally {
    els.importTemplateInput.value = '';
  }
}

function renderSavedTemplatesLists() {
  // Generator dropdown
  const prevVal = state.activeTemplateId;
  els.activeTemplateSelect.innerHTML = `<option value="builtin">${state.defaultTemplateId === 'builtin' ? '★ ' : ''}Built-in Sample Format</option>`;
  state.savedTemplates.forEach((t) => {
    const opt = document.createElement('option');
    opt.value = t.id;
    const star = state.defaultTemplateId === t.id ? '★ ' : '';
    opt.textContent = `${star}${t.name} (${t.widthMm}×${t.heightMm}mm)`;
    els.activeTemplateSelect.appendChild(opt);
  });
  if (prevVal !== 'builtin' && state.savedTemplates.some((t) => t.id === prevVal)) {
    els.activeTemplateSelect.value = prevVal;
  } else if (prevVal !== 'builtin') {
    els.activeTemplateSelect.value = 'builtin';
  }
  els.savedCountHint.textContent = `${state.savedTemplates.length} saved`;

  // Designer saved list
  els.savedTemplatesList.innerHTML = '';
  if (state.savedTemplates.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = 'No saved custom formats yet.';
    els.savedTemplatesList.appendChild(empty);
    return;
  }

  state.savedTemplates.forEach((t) => {
    const row = document.createElement('div');
    row.className = `saved-item${t.id === state.designer.template.id ? ' active' : ''}`;

    const meta = document.createElement('div');
    meta.className = 'layer-meta';
    const name = document.createElement('div');
    name.className = 'layer-name';
    name.textContent = t.name;
    const sub = document.createElement('div');
    sub.className = 'layer-sub';
    sub.textContent = `${t.widthMm}×${t.heightMm}mm • F:${t.frontElements} B:${t.backElements}`;
    meta.appendChild(name);
    meta.appendChild(sub);

    meta.addEventListener('click', async () => {
      try {
        const full = await fetchTemplateById(t.id);
        state.designer.template = deepClone(full);
        state.designer.selectedId = null;
        state.designer.bgNatural = { front: null, back: null };
        syncDesignerSetupInputs();
        renderDesignerCanvas();
        renderLayersList();
        renderInspector();
        renderSavedTemplatesLists();
        showToast(`Loaded "${full.name}"`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    const btns = document.createElement('div');
    btns.className = 'layer-btns';

    const defBtn = document.createElement('button');
    defBtn.type = 'button';
    const isDef = state.defaultTemplateId === t.id;
    defBtn.className = `icon-mini-btn${isDef ? ' default-star' : ''}`;
    defBtn.title = isDef ? 'Default format' : 'Set as default format';
    defBtn.textContent = isDef ? '★' : '☆';
    defBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setDefaultTemplate(t.id);
    });
    btns.appendChild(defBtn);

    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'icon-mini-btn';
    expBtn.title = 'Download format JSON';
    expBtn.textContent = '↓';
    expBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const full = await fetchTemplateById(t.id);
        downloadTemplateJson(full);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-mini-btn danger';
    delBtn.title = 'Delete format';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm(`Delete saved format "${t.name}"?`)) return;
      try {
        await deleteTemplateOnServer(t.id);
        if (state.activeTemplateId === t.id) {
          await selectActiveTemplate('builtin');
        }
        await loadTemplatesList();
        showToast(`Deleted "${t.name}"`);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    btns.appendChild(expBtn);
    btns.appendChild(delBtn);
    row.appendChild(meta);
    row.appendChild(btns);
    els.savedTemplatesList.appendChild(row);
  });
}

/* ==================== DESIGNER CORE ==================== */
function getActiveSideData() {
  return state.designer.template.sides[state.designer.side];
}

function getAllFieldOptions() {
  const custom = (state.designer.template.customFields || []).map((cf) => ({
    key: cf.key,
    label: `${cf.label} (Custom)`
  }));
  return [...STANDARD_FIELDS, ...custom];
}

function getFieldLabel(key) {
  const std = STANDARD_FIELDS.find((f) => f.key === key);
  if (std) return std.label;
  const cf = (state.designer.template.customFields || []).find((f) => f.key === key);
  if (cf) return cf.label;
  return key;
}

function getSampleValueForField(key) {
  const tplSample = state.designer.template?.sampleData;
  if (tplSample && Object.prototype.hasOwnProperty.call(tplSample, key) && tplSample[key]) {
    return tplSample[key];
  }
  const stdMap = {
    orgName: els.orgName.value || SAMPLE_DEFAULTS.orgName,
    cardType: els.cardType.value || SAMPLE_DEFAULTS.cardType,
    fullName: els.fullName.value || SAMPLE_DEFAULTS.fullName,
    idCode: els.idCode.value || SAMPLE_DEFAULTS.idCode,
    role: els.role.value || SAMPLE_DEFAULTS.role,
    dob: els.dob.value || SAMPLE_DEFAULTS.dob,
    validThru: els.validThru.value || SAMPLE_DEFAULTS.validThru,
    groupInfo: els.groupInfo.value || SAMPLE_DEFAULTS.groupInfo,
    phone: els.phone.value || SAMPLE_DEFAULTS.phone,
    email: els.email.value || SAMPLE_DEFAULTS.email,
    address: els.address.value || SAMPLE_DEFAULTS.address,
    notes: els.notes.value || SAMPLE_DEFAULTS.notes
  };
  if (Object.prototype.hasOwnProperty.call(stdMap, key)) return stdMap[key];
  const cf = (state.designer.template.customFields || []).find((f) => f.key === key);
  return state.customFieldValues[key] || cf?.defaultValue || cf?.label || key;
}

function getSelectedElement() {
  const sideData = getActiveSideData();
  return sideData.elements.find((el) => el.id === state.designer.selectedId) || null;
}

function refreshFieldDropdowns() {
  const opts = getAllFieldOptions();
  const prevAdd = els.addFieldSelect.value;
  els.addFieldSelect.innerHTML = '';
  opts.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.key;
    opt.textContent = o.label;
    els.addFieldSelect.appendChild(opt);
  });
  if (opts.some((o) => o.key === prevAdd)) els.addFieldSelect.value = prevAdd;

  const sel = getSelectedElement();
  const prevInsp = els.inspFieldKey.value;
  els.inspFieldKey.innerHTML = '';
  if (sel && sel.type === 'qr') {
    const staticOpt = document.createElement('option');
    staticOpt.value = '__static__';
    staticOpt.textContent = 'Custom / Static Text (supports {{field}})';
    els.inspFieldKey.appendChild(staticOpt);
  }
  opts.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.key;
    opt.textContent = o.label;
    els.inspFieldKey.appendChild(opt);
  });
  if (sel && sel.type === 'qr' && prevInsp === '__static__') {
    els.inspFieldKey.value = '__static__';
  } else if (opts.some((o) => o.key === prevInsp)) {
    els.inspFieldKey.value = prevInsp;
  }
}

function renderCustomFieldsChips() {
  els.customFieldsList.innerHTML = '';
  const list = state.designer.template.customFields || [];
  list.forEach((cf, idx) => {
    const chip = document.createElement('span');
    chip.className = 'cf-chip';
    chip.textContent = cf.label;
    const xBtn = document.createElement('button');
    xBtn.type = 'button';
    xBtn.textContent = '×';
    xBtn.title = `Remove ${cf.label}`;
    xBtn.addEventListener('click', () => {
      list.splice(idx, 1);
      renderCustomFieldsChips();
      refreshFieldDropdowns();
    });
    chip.appendChild(xBtn);
    els.customFieldsList.appendChild(chip);
  });
}

function syncDesignerSetupInputs() {
  const tpl = state.designer.template;
  const sideData = getActiveSideData();

  els.tplName.value = tpl.name || 'My Custom Card';
  els.tplWidthMm.value = tpl.widthMm;
  els.tplHeightMm.value = tpl.heightMm;
  els.tplDpi.value = String(tpl.dpi || 300);
  els.tplCornerRadius.value = String(tpl.cornerRadiusPct ?? 0);
  els.tplSizePreset.value = 'custom';
  Object.entries(PRESETS).forEach(([k, p]) => {
    if (Math.abs(p.widthMm - tpl.widthMm) < 0.2 && Math.abs(p.heightMm - tpl.heightMm) < 0.2) {
      els.tplSizePreset.value = k;
    }
  });

  els.bgSideLabel.textContent = state.designer.side === 'front' ? 'Front' : 'Back';
  els.tplBgFit.value = sideData.bgFit || 'fill';
  els.tplBgColor.value = /^#[0-9a-fA-F]{6}$/.test(sideData.bgColor) ? sideData.bgColor : '#ffffff';
  els.tplBgLabel.textContent = sideData.bgImage
    ? `Blank ${state.designer.side} image loaded (click to change)`
    : `Upload Blank ${state.designer.side === 'front' ? 'Front' : 'Back'} Image (PNG/JPG/WebP)`;
  els.btnMatchImageRatio.disabled = !sideData.bgImage;

  document.querySelectorAll('.seg-btn[data-dside]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dside === state.designer.side);
  });

  els.designerZoom.value = String(state.designer.zoom);
  els.designerZoomVal.textContent = `${state.designer.zoom}%`;
  els.chkSamplePreview.checked = state.designer.samplePreview;
  els.chkShowGrid.checked = state.designer.showGrid;
  els.chkSnapGrid.checked = state.designer.snapGrid;

  refreshFieldDropdowns();
  renderCustomFieldsChips();
}

function getCanvasDisplaySize() {
  const tpl = state.designer.template;
  const ratio = Math.max(0.25, Math.min(4, tpl.widthMm / Math.max(1, tpl.heightMm)));
  const stageEl = document.getElementById('designerStage');
  const stageW = stageEl && stageEl.clientWidth > 0 ? stageEl.clientWidth - 28 : window.innerWidth - 48;
  const maxBaseW = Math.max(220, Math.min(620, stageW));
  const maxBaseH = window.innerWidth <= 640 ? 360 : 440;
  let baseW = maxBaseW;
  let baseH = baseW / ratio;
  if (baseH > maxBaseH) {
    baseH = maxBaseH;
    baseW = baseH * ratio;
  }
  const zoom = state.designer.zoom / 100;
  return {
    width: Math.round(baseW * zoom),
    height: Math.round(baseH * zoom)
  };
}

function createDefaultElement(type, fieldKey = 'fullName') {
  const id = `el_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const sideData = getActiveSideData();
  const offset = (sideData.elements.length % 6) * 2.5;

  const base = {
    id,
    type,
    fieldKey,
    label: '',
    text: '',
    x: 10 + offset,
    y: 10 + offset,
    w: 40,
    h: 10,
    fontFamily: 'sans',
    fontSize: 32,
    fontWeight: 700,
    fontStyle: 'normal',
    uppercase: false,
    textAlign: 'left',
    verticalAlign: 'middle',
    wrap: false,
    lineHeight: 1.22,
    letterSpacing: 0,
    color: '#0f172a',
    bgColor: 'transparent',
    borderColor: 'transparent',
    borderWidth: 0,
    borderRadius: 0,
    padding: 4,
    opacity: 1,
    fit: 'cover',
    imageDataUrl: ''
  };

  if (type === 'field') {
    const lbl = getFieldLabel(fieldKey);
    base.label = lbl;
    base.text = `{{${lbl}}}`;
    if (fieldKey === 'address' || fieldKey === 'notes') {
      base.w = 60;
      base.h = 18;
      base.fontSize = 24;
      base.fontWeight = 500;
      base.wrap = true;
      base.verticalAlign = 'top';
    }
  } else if (type === 'text') {
    base.label = 'Static Text';
    base.text = 'Label Text';
    base.w = 34;
    base.h = 9;
    base.fontSize = 26;
    base.fontWeight = 600;
  } else if (type === 'photo') {
    base.label = 'Photo Box';
    base.w = 24;
    base.h = 44;
    base.x = 6;
    base.y = 24;
    base.bgColor = '#e2e8f0';
    base.borderColor = '#1e293b';
    base.borderWidth = 3;
    base.borderRadius = 12;
  } else if (type === 'barcode') {
    base.label = 'Barcode';
    base.fieldKey = 'idCode';
    base.w = 45;
    base.h = 12;
    base.x = 6;
    base.y = 80;
    base.bgColor = '#ffffff';
    base.padding = 4;
  } else if (type === 'qr') {
    base.label = 'QR Box';
    base.fieldKey = '__static__';
    base.text = '{{idCode}} - {{fullName}}';
    base.w = 20;
    base.h = 30;
    base.x = 74;
    base.y = 62;
    base.bgColor = '#ffffff';
    base.color = '#0f172a';
    base.borderColor = '#cbd5e1';
    base.borderWidth = 1;
    base.padding = 4;
  } else if (type === 'image') {
    base.label = 'Logo / Stamp';
    base.w = 18;
    base.h = 22;
    base.fit = 'contain';
    base.bgColor = 'transparent';
    base.borderColor = '#64748b';
    base.borderWidth = 2;
  } else if (type === 'rect') {
    base.label = 'Box / Line';
    base.w = 40;
    base.h = 14;
    base.bgColor = '#e2e8f0';
    base.borderColor = '#94a3b8';
    base.borderWidth = 2;
  }
  return base;
}

function addElement(type, fieldKey) {
  const el = createDefaultElement(type, fieldKey);
  getActiveSideData().elements.push(el);
  state.designer.selectedId = el.id;
  renderDesignerCanvas();
  renderLayersList();
  renderInspector();
  showToast(`Added ${el.label}`);
}

function applyElementVisualStyles(node, el, canvasW) {
  const scale = canvasW / 1000;
  node.style.left = `${el.x}%`;
  node.style.top = `${el.y}%`;
  node.style.width = `${el.w}%`;
  node.style.height = `${el.h}%`;
  node.style.opacity = String(el.opacity ?? 1);

  const inner = node.querySelector('.d-el-inner');
  if (!inner) return;
  inner.style.background = el.bgColor && el.bgColor !== 'transparent' ? el.bgColor : 'transparent';
  inner.style.border =
    el.borderWidth > 0 && el.borderColor && el.borderColor !== 'transparent'
      ? `${(el.borderWidth * scale).toFixed(2)}px solid ${el.borderColor}`
      : 'none';
  inner.style.borderRadius = `${(el.borderRadius * scale).toFixed(2)}px`;
  inner.style.padding = `${(el.padding * scale).toFixed(2)}px`;

  if (el.type === 'field' || el.type === 'text') {
    inner.style.alignItems =
      el.verticalAlign === 'top' ? 'flex-start' : el.verticalAlign === 'bottom' ? 'flex-end' : 'center';
    const textEl = inner.querySelector('.d-el-text');
    if (textEl) {
      let display = el.type === 'field'
        ? (state.designer.samplePreview ? getSampleValueForField(el.fieldKey) : `{{${getFieldLabel(el.fieldKey)}}}`)
        : el.text;
      if (el.uppercase) display = display.toUpperCase();
      textEl.textContent = display;
      textEl.classList.toggle('wrap', Boolean(el.wrap));
      textEl.style.fontFamily = FONT_CSS[el.fontFamily] || FONT_CSS.sans;
      textEl.style.fontSize = `${Math.max(6, el.fontSize * scale).toFixed(2)}px`;
      textEl.style.fontWeight = String(el.fontWeight || 600);
      textEl.style.fontStyle = el.fontStyle === 'italic' ? 'italic' : 'normal';
      textEl.style.lineHeight = String(el.lineHeight || 1.22);
      textEl.style.letterSpacing = `${((el.letterSpacing || 0) * scale).toFixed(2)}px`;
      textEl.style.textAlign = el.textAlign || 'left';
      textEl.style.color = el.color && el.color !== 'transparent' ? el.color : '#0f172a';
    }
  }
}

function renderDesignerCanvas() {
  const tpl = state.designer.template;
  const sideData = getActiveSideData();
  const { width, height } = getCanvasDisplaySize();
  const rx = Math.round(Math.min(width, height) * ((tpl.cornerRadiusPct || 0) / 100));

  els.designerCanvas.style.width = `${width}px`;
  els.designerCanvas.style.height = `${height}px`;
  els.designerCanvas.style.borderRadius = `${rx}px`;
  els.designerCanvas.style.backgroundColor = sideData.bgColor || '#ffffff';
  els.designerCanvas.classList.toggle('show-grid', state.designer.showGrid);

  if (sideData.bgImage) {
    els.canvasBgImg.src = sideData.bgImage;
    els.canvasBgImg.style.objectFit = sideData.bgFit === 'cover' ? 'cover' : sideData.bgFit === 'contain' ? 'contain' : 'fill';
    els.canvasBgImg.classList.remove('hidden');
    els.canvasEmptyHint.classList.add('hidden');
  } else {
    els.canvasBgImg.removeAttribute('src');
    els.canvasBgImg.classList.add('hidden');
    els.canvasEmptyHint.classList.toggle('hidden', sideData.elements.length > 0);
  }

  const pxW = mmToPx(tpl.widthMm, tpl.dpi || 300);
  const pxH = mmToPx(tpl.heightMm, tpl.dpi || 300);
  els.designerDimReadout.textContent = `${tpl.widthMm} × ${tpl.heightMm} mm (${pxW} × ${pxH} px @ ${tpl.dpi} DPI) • Arrow keys nudge • Del removes`;

  els.canvasElements.innerHTML = '';
  sideData.elements.forEach((el) => {
    const node = document.createElement('div');
    node.className = `d-el${el.id === state.designer.selectedId ? ' selected' : ''}`;
    node.dataset.elId = el.id;

    const inner = document.createElement('div');
    inner.className = 'd-el-inner';

    if (el.type === 'field' || el.type === 'text') {
      const textEl = document.createElement('div');
      textEl.className = 'd-el-text';
      inner.appendChild(textEl);
    } else if (el.type === 'photo') {
      if (state.designer.samplePreview && state.photoDataUrl) {
        const img = document.createElement('img');
        img.src = state.photoDataUrl;
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = el.fit === 'contain' ? 'contain' : el.fit === 'fill' ? 'fill' : 'cover';
        inner.appendChild(img);
      } else {
        const stub = document.createElement('div');
        stub.className = 'd-el-photo-stub';
        stub.textContent = 'PHOTO';
        inner.appendChild(stub);
      }
    } else if (el.type === 'image') {
      if (el.imageDataUrl) {
        const img = document.createElement('img');
        img.src = el.imageDataUrl;
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = el.fit === 'cover' ? 'cover' : el.fit === 'fill' ? 'fill' : 'contain';
        inner.appendChild(img);
      } else {
        const stub = document.createElement('div');
        stub.className = 'd-el-photo-stub';
        stub.textContent = 'LOGO / IMG';
        inner.appendChild(stub);
      }
    } else if (el.type === 'barcode') {
      const bar = document.createElement('div');
      bar.className = 'd-el-barcode-stub';
      inner.appendChild(bar);
    } else if (el.type === 'qr') {
      const qrBox = document.createElement('div');
      qrBox.className = 'd-el-qr-stub';
      const qrText = el.fieldKey && el.fieldKey !== '__static__'
        ? getSampleValueForField(el.fieldKey)
        : String(el.text || 'QR').replace(/\{\{([A-Za-z0-9_-]+)\}\}/g, (_, k) => getSampleValueForField(k));
      const cacheKey = `${qrText}|${el.color || '#0f172a'}|${el.bgColor || '#ffffff'}`;
      if (state.qrCache.has(cacheKey)) {
        const img = document.createElement('img');
        img.src = state.qrCache.get(cacheKey);
        qrBox.appendChild(img);
      } else {
        qrBox.textContent = 'QR';
        fetchQrBlobUrl(qrText, 180, el.color || '#0f172a', el.bgColor || '#ffffff').then((url) => {
          if (!url) return;
          state.qrCache.set(cacheKey, url);
          const img = document.createElement('img');
          img.src = url;
          qrBox.innerHTML = '';
          qrBox.appendChild(img);
        });
      }
      inner.appendChild(qrBox);
    }

    node.appendChild(inner);
    applyElementVisualStyles(node, el, width);

    if (el.id === state.designer.selectedId) {
      ['nw', 'ne', 'sw', 'se'].forEach((dir) => {
        const h = document.createElement('div');
        h.className = `resize-handle ${dir}`;
        h.dataset.handle = dir;
        node.appendChild(h);
      });
    }

    node.addEventListener('pointerdown', (e) => onElementPointerDown(e, el, node));
    els.canvasElements.appendChild(node);
  });

  // Update quick align bar
  const sel = getSelectedElement();
  els.btnCenterH.disabled = !sel;
  els.btnCenterV.disabled = !sel;
  els.btnDuplicateEl.disabled = !sel;
  els.btnDeleteEl.disabled = !sel;
  els.selectedSummary.textContent = sel
    ? `Selected: ${sel.label || sel.type} — X:${sel.x}% Y:${sel.y}% W:${sel.w}% H:${sel.h}%`
    : 'Nothing selected — drag items on canvas or add from left';
}

function snapValue(val) {
  if (!state.designer.snapGrid) return Number(val.toFixed(1));
  return Number((Math.round(val * 2) / 2).toFixed(1));
}

function onElementPointerDown(e, el, node) {
  e.stopPropagation();
  const handle = e.target.dataset?.handle || null;
  const alreadySelected = state.designer.selectedId === el.id;

  if (!alreadySelected) {
    state.designer.selectedId = el.id;
    renderDesignerCanvas();
    renderLayersList();
    renderInspector();
    // Grab newly rendered node so drag starts immediately on first click!
    const fresh = els.canvasElements.querySelector(`.d-el[data-el-id="${el.id}"]`);
    if (fresh && !handle) node = fresh;
  }

  const rect = els.designerCanvas.getBoundingClientRect();
  const startX = e.clientX;
  const startY = e.clientY;
  const orig = { x: el.x, y: el.y, w: el.w, h: el.h };

  const onMove = (ev) => {
    const dxPct = ((ev.clientX - startX) / rect.width) * 100;
    const dyPct = ((ev.clientY - startY) / rect.height) * 100;

    if (handle) {
      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.w;
      let nh = orig.h;

      if (handle.includes('e')) nw = Math.max(2, orig.w + dxPct);
      if (handle.includes('s')) nh = Math.max(2, orig.h + dyPct);
      if (handle.includes('w')) {
        const nextW = Math.max(2, orig.w - dxPct);
        nx = orig.x + (orig.w - nextW);
        nw = nextW;
      }
      if (handle.includes('n')) {
        const nextH = Math.max(2, orig.h - dyPct);
        ny = orig.y + (orig.h - nextH);
        nh = nextH;
      }
      el.x = clampNum(snapValue(nx), -10, 100, el.x);
      el.y = clampNum(snapValue(ny), -10, 100, el.y);
      el.w = clampNum(snapValue(nw), 2, 120, el.w);
      el.h = clampNum(snapValue(nh), 2, 120, el.h);
    } else {
      el.x = clampNum(snapValue(orig.x + dxPct), -10, 100 - Math.min(2, el.w), el.x);
      el.y = clampNum(snapValue(orig.y + dyPct), -10, 100 - Math.min(2, el.h), el.y);
    }

    node.style.left = `${el.x}%`;
    node.style.top = `${el.y}%`;
    node.style.width = `${el.w}%`;
    node.style.height = `${el.h}%`;
    els.inspX.value = el.x;
    els.inspY.value = el.y;
    els.inspW.value = el.w;
    els.inspH.value = el.h;
    els.selectedSummary.textContent = `Selected: ${el.label || el.type} — X:${el.x}% Y:${el.y}% W:${el.w}% H:${el.h}%`;
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function renderLayersList() {
  const sideData = getActiveSideData();
  els.layerCount.textContent = String(sideData.elements.length);
  els.layersList.innerHTML = '';

  if (sideData.elements.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = 'No elements placed on this side yet.';
    els.layersList.appendChild(empty);
    return;
  }

  // Show top-most layer first
  for (let i = sideData.elements.length - 1; i >= 0; i--) {
    const el = sideData.elements[i];
    const row = document.createElement('div');
    row.className = `layer-item${el.id === state.designer.selectedId ? ' active' : ''}`;

    const meta = document.createElement('div');
    meta.className = 'layer-meta';
    const name = document.createElement('div');
    name.className = 'layer-name';
    name.textContent = el.label || (el.type === 'field' ? getFieldLabel(el.fieldKey) : el.type);
    const sub = document.createElement('div');
    sub.className = 'layer-sub';
    sub.textContent = el.type === 'field' ? `Field → ${el.fieldKey}` : el.type.toUpperCase();
    meta.appendChild(name);
    meta.appendChild(sub);

    meta.addEventListener('click', () => {
      state.designer.selectedId = el.id;
      renderDesignerCanvas();
      renderLayersList();
      renderInspector();
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon-mini-btn danger';
    del.title = 'Remove element';
    del.textContent = '×';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      sideData.elements.splice(i, 1);
      if (state.designer.selectedId === el.id) state.designer.selectedId = null;
      renderDesignerCanvas();
      renderLayersList();
      renderInspector();
    });

    row.appendChild(meta);
    row.appendChild(del);
    els.layersList.appendChild(row);
  }
}

function renderInspector() {
  const el = getSelectedElement();
  if (!el) {
    els.inspEmpty.classList.remove('hidden');
    els.inspControls.classList.add('hidden');
    els.inspTypeBadge.textContent = '—';
    return;
  }

  els.inspEmpty.classList.add('hidden');
  els.inspControls.classList.remove('hidden');
  els.inspTypeBadge.textContent = el.type.toUpperCase();
  refreshFieldDropdowns();

  els.inspLabel.value = el.label || '';
  els.inspFieldKeyWrap.classList.toggle('hidden', el.type !== 'field' && el.type !== 'barcode' && el.type !== 'qr');
  els.inspFieldKey.value = el.fieldKey || (el.type === 'qr' ? '__static__' : 'fullName');

  els.inspTextWrap.classList.toggle('hidden', el.type !== 'text' && el.type !== 'field' && el.type !== 'qr');
  els.inspTextLabel.textContent = el.type === 'text'
    ? 'Static Text'
    : el.type === 'qr'
      ? 'QR Text (use {{fieldKey}} to mix fields)'
      : 'Placeholder Hint';
  els.inspText.value = el.text || '';

  els.inspImageWrap.classList.toggle('hidden', el.type !== 'image');
  els.inspImageLabel.textContent = el.imageDataUrl ? 'Change element image' : 'Upload Logo / Signature / Stamp';
  els.inspFitWrap.classList.toggle('hidden', el.type !== 'photo' && el.type !== 'image');
  els.inspFit.value = el.fit || 'cover';

  els.inspX.value = el.x;
  els.inspY.value = el.y;
  els.inspW.value = el.w;
  els.inspH.value = el.h;

  const isText = el.type === 'field' || el.type === 'text';
  els.inspTypographyWrap.classList.toggle('hidden', !isText);
  if (isText) {
    els.inspFontFamily.value = el.fontFamily || 'sans';
    els.inspFontSize.value = el.fontSize ?? 28;
    els.inspFontWeight.value = String(el.fontWeight ?? 600);
    els.inspTextAlign.value = el.textAlign || 'left';
    els.inspVerticalAlign.value = el.verticalAlign || 'middle';
    els.inspLineHeight.value = el.lineHeight ?? 1.22;
    els.inspLetterSpacing.value = el.letterSpacing ?? 0;
    els.inspItalic.checked = el.fontStyle === 'italic';
    els.inspUppercase.checked = Boolean(el.uppercase);
    els.inspWrap.checked = Boolean(el.wrap);
  }

  els.inspColorWrap.classList.toggle('hidden', !isText && el.type !== 'barcode' && el.type !== 'qr');
  els.inspColor.value = /^#[0-9a-fA-F]{6}$/.test(el.color) ? el.color : '#0f172a';
  els.inspOpacity.value = el.opacity ?? 1;

  const bgTrans = !el.bgColor || el.bgColor === 'transparent';
  els.inspBgTransparent.checked = bgTrans;
  els.inspBgColor.disabled = bgTrans;
  if (!bgTrans && /^#[0-9a-fA-F]{6}$/.test(el.bgColor)) els.inspBgColor.value = el.bgColor;

  const borderTrans = !el.borderColor || el.borderColor === 'transparent';
  els.inspBorderTransparent.checked = borderTrans;
  els.inspBorderColor.disabled = borderTrans;
  if (!borderTrans && /^#[0-9a-fA-F]{6}$/.test(el.borderColor)) els.inspBorderColor.value = el.borderColor;

  els.inspBorderWidth.value = el.borderWidth ?? 0;
  els.inspBorderRadius.value = el.borderRadius ?? 0;
  els.inspPadding.value = el.padding ?? 4;
}

function updateSelectedElement(updater, rerenderLayers = false) {
  const el = getSelectedElement();
  if (!el) return;
  updater(el);
  renderDesignerCanvas();
  if (rerenderLayers) renderLayersList();
}

function duplicateSelectedElement() {
  const el = getSelectedElement();
  if (!el) return;
  const copy = deepClone(el);
  copy.id = `el_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  copy.x = clampNum(copy.x + 3, 0, 95, copy.x);
  copy.y = clampNum(copy.y + 3, 0, 95, copy.y);
  getActiveSideData().elements.push(copy);
  state.designer.selectedId = copy.id;
  renderDesignerCanvas();
  renderLayersList();
  renderInspector();
}

function deleteSelectedElement() {
  const sideData = getActiveSideData();
  const idx = sideData.elements.findIndex((el) => el.id === state.designer.selectedId);
  if (idx === -1) return;
  sideData.elements.splice(idx, 1);
  state.designer.selectedId = null;
  renderDesignerCanvas();
  renderLayersList();
  renderInspector();
}

function moveLayerOrder(delta) {
  const arr = getActiveSideData().elements;
  const idx = arr.findIndex((el) => el.id === state.designer.selectedId);
  if (idx === -1) return;
  const target = idx + delta;
  if (target < 0 || target >= arr.length) return;
  const [item] = arr.splice(idx, 1);
  arr.splice(target, 0, item);
  renderDesignerCanvas();
  renderLayersList();
}

/* ==================== BIND EVENTS ==================== */
function bindEvents() {
  // Branding modal
  els.btnOpenBranding.addEventListener('click', openBrandingModal);
  els.btnCloseBrandingModal.addEventListener('click', closeBrandingModal);
  els.btnCancelBrandingModal.addEventListener('click', closeBrandingModal);
  els.btnSaveBranding.addEventListener('click', saveBrandingSettings);
  els.btnResetBranding.addEventListener('click', resetBrandingSettings);
  els.btnClearBrandLogo.addEventListener('click', () => {
    state.brandingLogoDraft = '';
    updateBrandingLogoThumb();
    els.brandLogoInput.value = '';
    els.brandLogoLabel.textContent = 'Upload custom brand logo';
  });
  els.brandLogoInput.addEventListener('change', () => {
    const file = els.brandLogoInput.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('Please choose a brand logo smaller than 2 MB.', 'err');
      els.brandLogoInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.brandingLogoDraft = String(reader.result || '');
      updateBrandingLogoThumb();
      els.brandLogoLabel.textContent = `Loaded: ${file.name}`;
    };
    reader.readAsDataURL(file);
  });

  // Mode tabs
  els.tabGenerator.addEventListener('click', () => setMode('generator'));
  els.tabDesigner.addEventListener('click', () => setMode('designer'));
  els.tabCards.addEventListener('click', () => setMode('cards'));
  els.tabBulk.addEventListener('click', () => setMode('bulk'));
  els.tabTools.addEventListener('click', () => setMode('tools'));

  // Default template toggle
  els.btnSetDefaultTemplate.addEventListener('click', () => {
    setDefaultTemplate(state.activeTemplateId);
  });

  // Save editable card
  els.btnSaveCard.addEventListener('click', saveCurrentCard);

  // Sample data modal
  els.btnEditSampleData.addEventListener('click', openSampleDataModal);
  els.btnCloseSampleModal.addEventListener('click', closeSampleDataModal);
  els.btnCancelSampleModal.addEventListener('click', closeSampleDataModal);
  els.btnApplySampleModal.addEventListener('click', applySampleDataModal);

  // Saved cards view
  els.cardsSearchInput.addEventListener('input', renderSavedCards);
  els.cardsFolderFilter.addEventListener('change', () => {
    els.btnDeleteFolder.classList.toggle('hidden', !els.cardsFolderFilter.value);
    renderSavedCards();
  });
  els.btnRefreshCards.addEventListener('click', loadSavedCards);
  els.btnDeleteFolder.addEventListener('click', deleteSelectedCardFolder);

  // Bulk Excel view
  els.bulkTemplateSelect.addEventListener('change', () => {
    state.bulk.templateId = els.bulkTemplateSelect.value || 'builtin';
    renderBulkSampleTable();
    renderBulkPreviewTable();
  });
  els.btnDownloadSampleExcel.addEventListener('click', () => {
    const id = state.bulk.templateId || 'builtin';
    triggerDownload(`/api/templates/${encodeURIComponent(id)}/sample-excel`, `${id}_sample.xlsx`);
    showToast('Downloading sample Excel (.xlsx)...', 'ok');
  });
  els.bulkExcelInput.addEventListener('change', () => {
    const f = els.bulkExcelInput.files?.[0];
    if (f) handleBulkExcelUpload(f);
  });
  els.bulkPhotosInput.addEventListener('change', () => {
    if (els.bulkPhotosInput.files?.length) handleBulkPhotosUpload(els.bulkPhotosInput.files);
  });
  els.btnBulkSaveAll.addEventListener('click', saveBulkBatch);

  // Tools: QR Reader
  els.qrReadInput.addEventListener('change', () => {
    const f = els.qrReadInput.files?.[0];
    if (f) decodeQrFromImageFile(f);
  });
  ['dragover', 'dragenter'].forEach((ev) => {
    els.qrDropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.qrDropZone.classList.add('drag-over');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    els.qrDropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.qrDropZone.classList.remove('drag-over');
    });
  });
  els.qrDropZone.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) decodeQrFromImageFile(f);
  });
  window.addEventListener('paste', (e) => {
    if (state.mode !== 'tools') return;
    const item = Array.from(e.clipboardData?.items || []).find((it) => it.type.startsWith('image/'));
    if (item) {
      const f = item.getAsFile();
      if (f) decodeQrFromImageFile(f);
    }
  });
  els.btnCopyQrResult.addEventListener('click', () => {
    if (!els.qrReadResult.value) return;
    navigator.clipboard?.writeText(els.qrReadResult.value).then(() => showToast('Copied QR text!', 'ok'));
  });
  els.btnClearQrResult.addEventListener('click', clearQrReader);

  // Tools: QR Generator
  [els.toolQrText, els.toolQrEcc, els.toolQrFg, els.toolQrBg].forEach((el) => {
    el.addEventListener('input', () => {
      clearTimeout(state.toolQrTimer);
      state.toolQrTimer = setTimeout(renderToolQrPreview, 180);
    });
    el.addEventListener('change', () => {
      clearTimeout(state.toolQrTimer);
      state.toolQrTimer = setTimeout(renderToolQrPreview, 80);
    });
  });
  els.btnDownloadToolQrSvg.addEventListener('click', () => downloadToolQr('svg'));
  els.btnDownloadToolQrPng.addEventListener('click', () => downloadToolQr('png'));

  // Attach Hindi typing helper to standard Generator text inputs
  [els.orgName, els.fullName, els.role, els.address, els.notes].forEach((inp) => {
    attachHindiTypingListener(inp);
  });

  // Import triggers
  const openImport = () => els.importTemplateInput.click();
  els.btnImportGlobal.addEventListener('click', openImport);
  els.btnImportInDesigner.addEventListener('click', openImport);
  els.importTemplateInput.addEventListener('change', () => {
    const file = els.importTemplateInput.files?.[0];
    if (file) handleImportTemplateFile(file);
  });

  // Generator template picker
  els.activeTemplateSelect.addEventListener('change', () => {
    selectActiveTemplate(els.activeTemplateSelect.value);
  });
  els.btnOpenDesignerNew.addEventListener('click', () => {
    state.designer.template = createBlankTemplate();
    state.designer.selectedId = null;
    state.designer.side = 'front';
    state.designer.bgNatural = { front: null, back: null };
    setMode('designer');
  });
  els.btnEditSelectedTemplate.addEventListener('click', () => {
    if (!state.activeTemplateObj) return;
    state.designer.template = deepClone(state.activeTemplateObj);
    state.designer.selectedId = null;
    state.designer.side = 'front';
    state.designer.bgNatural = { front: null, back: null };
    setMode('designer');
  });
  els.btnExportSelectedTemplate.addEventListener('click', () => {
    if (!state.activeTemplateObj) return;
    downloadTemplateJson(state.activeTemplateObj);
  });

  // Generator live inputs
  const liveInputs = [
    els.orgName, els.cardType, els.theme, els.fullName, els.idCode,
    els.role, els.dob, els.validThru, els.groupInfo, els.phone,
    els.email, els.address, els.notes, els.photoZoom, els.photoOffsetY,
    els.widthMm, els.heightMm, els.dpi, els.cornerRadius, els.watermark
  ];
  liveInputs.forEach((el) => {
    el.addEventListener('input', scheduleRender);
    el.addEventListener('change', scheduleRender);
  });

  els.sizePreset.addEventListener('change', () => {
    const preset = PRESETS[els.sizePreset.value];
    if (preset) {
      els.widthMm.value = preset.widthMm;
      els.heightMm.value = preset.heightMm;
      scheduleRender();
    }
  });
  [els.widthMm, els.heightMm].forEach((el) => {
    el.addEventListener('input', () => {
      els.sizePreset.value = 'custom';
    });
  });

  els.previewZoom.addEventListener('input', updateReadouts);

  document.querySelectorAll('.seg-btn[data-side]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.sideView = btn.dataset.side;
      updateSideVisibility();
    });
  });

  els.photoInput.addEventListener('change', () => {
    const file = els.photoInput.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      showToast('Please choose a photo smaller than 6 MB.', 'err');
      els.photoInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      state.photoRawDataUrl = rawUrl;
      state.photoDataUrl = rawUrl;
      state.photoFileName = file.name;
      els.photoLabel.textContent = `Loaded: ${file.name}`;
      if (state.photoChroma.enabled) {
        reprocessPhotoChroma();
      } else {
        updatePhotoChromaThumb();
        if (state.mode === 'designer') renderDesignerCanvas();
        else scheduleRender();
      }
    };
    reader.readAsDataURL(file);
  });

  // Photo Chroma Filter controls
  els.photoChromaEnabled.addEventListener('change', () => {
    state.photoChroma.enabled = els.photoChromaEnabled.checked;
    reprocessPhotoChroma();
  });
  els.photoChromaColor.addEventListener('input', () => {
    state.photoChroma.color = els.photoChromaColor.value;
    reprocessPhotoChroma();
  });
  els.photoChromaTolerance.addEventListener('input', () => {
    state.photoChroma.tolerance = Number(els.photoChromaTolerance.value);
    reprocessPhotoChroma();
  });
  els.photoChromaSoftness.addEventListener('input', () => {
    state.photoChroma.softness = Number(els.photoChromaSoftness.value);
    reprocessPhotoChroma();
  });
  document.querySelectorAll('.chroma-chip[data-photo-chroma]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.photoChroma.enabled = true;
      state.photoChroma.color = btn.dataset.photoChroma;
      els.photoChromaEnabled.checked = true;
      reprocessPhotoChroma();
    });
  });

  els.btnRemovePhoto.addEventListener('click', () => {
    state.photoDataUrl = '';
    state.photoRawDataUrl = '';
    state.photoFileName = '';
    state.photoChroma.enabled = false;
    els.photoChromaEnabled.checked = false;
    els.photoChromaControls.classList.add('hidden');
    updatePhotoChromaThumb();
    els.photoInput.value = '';
    els.photoZoom.value = '1';
    els.photoOffsetY.value = '0';
    els.photoLabel.textContent = 'Click to choose a portrait photo (PNG / JPG / WebP)';
    scheduleRender();
  });

  els.btnSample.addEventListener('click', () => {
    const tpl = state.activeTemplateId !== 'builtin' ? state.activeTemplateObj : null;
    if (tpl && tpl.sampleData && Object.keys(tpl.sampleData).length > 0) {
      STANDARD_FIELDS.forEach((f) => {
        if (els[f.key] && tpl.sampleData[f.key] !== undefined) {
          els[f.key].value = tpl.sampleData[f.key];
        }
      });
      (tpl.customFields || []).forEach((cf) => {
        if (tpl.sampleData[cf.key] !== undefined) {
          state.customFieldValues[cf.key] = tpl.sampleData[cf.key];
        }
      });
      renderGeneratorCustomFields();
      scheduleRender();
      showToast(`Loaded sample data for "${tpl.name}"`, 'ok');
      return;
    }
    Object.entries(SAMPLE_DEFAULTS).forEach(([key, val]) => {
      els[key].value = key === 'orgName' ? (state.branding.defaultOrgName || val) : val;
    });
    if (state.activeTemplateId === 'builtin') {
      els.sizePreset.value = 'cr80';
      els.widthMm.value = 85.6;
      els.heightMm.value = 54;
      els.dpi.value = '300';
      els.cornerRadius.value = '4';
      els.watermark.checked = Boolean(state.branding.defaultWatermark);
    }
    scheduleRender();
  });

  els.btnReset.addEventListener('click', () => {
    state.editingCardId = null;
    state.editingCardFolder = '';
    els.editingCardBanner.style.display = 'none';
    els.orgName.value = '';
    els.fullName.value = '';
    els.idCode.value = '';
    els.role.value = '';
    els.dob.value = '';
    els.validThru.value = '';
    els.groupInfo.value = '';
    els.phone.value = '';
    els.email.value = '';
    els.address.value = '';
    els.notes.value = '';
    state.customFieldValues = {};
    state.elementImages = {};
    state.elementImageRaw = {};
    state.elementImageChroma = {};
    state.elementImageNames = {};
    state.photoDataUrl = '';
    state.photoRawDataUrl = '';
    state.photoFileName = '';
    state.photoChroma.enabled = false;
    els.photoChromaEnabled.checked = false;
    els.photoChromaControls.classList.add('hidden');
    updatePhotoChromaThumb();
    els.photoInput.value = '';
    els.photoLabel.textContent = 'Click to choose a portrait photo (PNG / JPG / WebP)';
    renderGeneratorCustomFields();
    renderGeneratorElementImages();
    scheduleRender();
  });

  els.btnDownloadFront.addEventListener('click', () => {
    downloadCard('front').catch((err) => showToast(err.message, 'err'));
  });
  els.btnDownloadBack.addEventListener('click', () => {
    downloadCard('back').catch((err) => showToast(err.message, 'err'));
  });

  // Designer setup bindings
  els.btnDesignerNew.addEventListener('click', () => {
    state.designer.template = createBlankTemplate();
    state.designer.selectedId = null;
    state.designer.side = 'front';
    state.designer.bgNatural = { front: null, back: null };
    syncDesignerSetupInputs();
    renderDesignerCanvas();
    renderLayersList();
    renderInspector();
    renderSavedTemplatesLists();
    showToast('Started a new blank format');
  });

  els.tplName.addEventListener('input', () => {
    state.designer.template.name = els.tplName.value;
  });

  els.tplSizePreset.addEventListener('change', () => {
    const p = PRESETS[els.tplSizePreset.value];
    if (p) {
      state.designer.template.widthMm = p.widthMm;
      state.designer.template.heightMm = p.heightMm;
      els.tplWidthMm.value = p.widthMm;
      els.tplHeightMm.value = p.heightMm;
      renderDesignerCanvas();
    }
  });

  els.tplWidthMm.addEventListener('input', () => {
    state.designer.template.widthMm = clampNum(els.tplWidthMm.value, 20, 300, 85.6);
    els.tplSizePreset.value = 'custom';
    renderDesignerCanvas();
  });
  els.tplHeightMm.addEventListener('input', () => {
    state.designer.template.heightMm = clampNum(els.tplHeightMm.value, 20, 300, 54);
    els.tplSizePreset.value = 'custom';
    renderDesignerCanvas();
  });
  els.tplDpi.addEventListener('change', () => {
    state.designer.template.dpi = Number(els.tplDpi.value) || 300;
    renderDesignerCanvas();
  });
  els.tplCornerRadius.addEventListener('input', () => {
    state.designer.template.cornerRadiusPct = clampNum(els.tplCornerRadius.value, 0, 15, 0);
    renderDesignerCanvas();
  });

  // Designer side switch
  document.querySelectorAll('.seg-btn[data-dside]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.designer.side = btn.dataset.dside === 'back' ? 'back' : 'front';
      state.designer.selectedId = null;
      syncDesignerSetupInputs();
      renderDesignerCanvas();
      renderLayersList();
      renderInspector();
    });
  });

  // Blank background image upload
  els.tplBgInput.addEventListener('change', () => {
    const file = els.tplBgInput.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('Please choose an image smaller than 10 MB.', 'err');
      els.tplBgInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const side = state.designer.side;
      getActiveSideData().bgImage = dataUrl;
      const probe = new Image();
      probe.onload = () => {
        state.designer.bgNatural[side] = { w: probe.naturalWidth, h: probe.naturalHeight };
      };
      probe.src = dataUrl;
      syncDesignerSetupInputs();
      renderDesignerCanvas();
      showToast(`Uploaded blank ${side} image`, 'ok');
      els.tplBgInput.value = '';
    };
    reader.readAsDataURL(file);
  });

  els.btnClearBg.addEventListener('click', () => {
    getActiveSideData().bgImage = '';
    state.designer.bgNatural[state.designer.side] = null;
    syncDesignerSetupInputs();
    renderDesignerCanvas();
  });

  els.tplBgFit.addEventListener('change', () => {
    getActiveSideData().bgFit = els.tplBgFit.value;
    renderDesignerCanvas();
  });

  els.tplBgColor.addEventListener('input', () => {
    getActiveSideData().bgColor = els.tplBgColor.value;
    renderDesignerCanvas();
  });

  els.btnMatchImageRatio.addEventListener('click', () => {
    const sideData = getActiveSideData();
    if (!sideData.bgImage) return;
    const applyRatio = (nw, nh) => {
      if (!nw || !nh) return;
      const wMm = state.designer.template.widthMm;
      const newH = Number(clampNum((wMm * nh) / nw, 20, 300, 54).toFixed(1));
      state.designer.template.heightMm = newH;
      els.tplHeightMm.value = newH;
      els.tplSizePreset.value = 'custom';
      renderDesignerCanvas();
      showToast(`Card height adjusted to ${newH} mm to match image ratio`, 'ok');
    };
    const cached = state.designer.bgNatural[state.designer.side];
    if (cached) {
      applyRatio(cached.w, cached.h);
    } else {
      const img = new Image();
      img.onload = () => applyRatio(img.naturalWidth, img.naturalHeight);
      img.src = sideData.bgImage;
    }
  });

  // Add elements
  els.btnAddField.addEventListener('click', () => {
    addElement('field', els.addFieldSelect.value || 'fullName');
  });
  document.querySelectorAll('.tool-btn[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => addElement(btn.dataset.add));
  });

  // Custom fields management
  els.btnAddCustomField.addEventListener('click', () => {
    const label = els.newCustomFieldLabel.value.trim();
    if (!label) return;
    const key = slugKey(label);
    const list = state.designer.template.customFields || [];
    if (list.some((cf) => cf.key === key) || STANDARD_FIELDS.some((sf) => sf.key === key)) {
      showToast('A field with this name already exists.', 'err');
      return;
    }
    list.push({ key, label, defaultValue: '' });
    state.designer.template.customFields = list;
    els.newCustomFieldLabel.value = '';
    renderCustomFieldsChips();
    refreshFieldDropdowns();
    els.addFieldSelect.value = key;
    showToast(`Created custom field "${label}"`, 'ok');
  });

  // Designer view toggles
  els.chkSamplePreview.addEventListener('change', () => {
    state.designer.samplePreview = els.chkSamplePreview.checked;
    renderDesignerCanvas();
  });
  els.chkShowGrid.addEventListener('change', () => {
    state.designer.showGrid = els.chkShowGrid.checked;
    renderDesignerCanvas();
  });
  els.chkSnapGrid.addEventListener('change', () => {
    state.designer.snapGrid = els.chkSnapGrid.checked;
  });
  els.designerZoom.addEventListener('input', () => {
    state.designer.zoom = Number(els.designerZoom.value) || 100;
    els.designerZoomVal.textContent = `${state.designer.zoom}%`;
    renderDesignerCanvas();
  });

  // Deselect on clicking empty canvas
  els.designerCanvas.addEventListener('pointerdown', (e) => {
    if (e.target === els.designerCanvas || e.target === els.canvasElements) {
      state.designer.selectedId = null;
      renderDesignerCanvas();
      renderLayersList();
      renderInspector();
    }
  });

  // Quick align bar
  els.btnCenterH.addEventListener('click', () => {
    updateSelectedElement((el) => {
      el.x = Number(((100 - el.w) / 2).toFixed(1));
    });
    renderInspector();
  });
  els.btnCenterV.addEventListener('click', () => {
    updateSelectedElement((el) => {
      el.y = Number(((100 - el.h) / 2).toFixed(1));
    });
    renderInspector();
  });
  els.btnDuplicateEl.addEventListener('click', duplicateSelectedElement);
  els.btnDeleteEl.addEventListener('click', deleteSelectedElement);

  // Inspector bindings
  els.inspLabel.addEventListener('input', () => {
    updateSelectedElement((el) => { el.label = els.inspLabel.value; }, true);
  });
  els.inspFieldKey.addEventListener('change', () => {
    updateSelectedElement((el) => {
      el.fieldKey = els.inspFieldKey.value;
      if (el.type === 'field') {
        const lbl = getFieldLabel(el.fieldKey);
        el.label = lbl;
        el.text = `{{${lbl}}}`;
        els.inspLabel.value = lbl;
        els.inspText.value = el.text;
      }
    }, true);
  });
  els.inspText.addEventListener('input', () => {
    updateSelectedElement((el) => { el.text = els.inspText.value; });
  });
  els.inspImageInput.addEventListener('change', () => {
    const file = els.inspImageInput.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showToast('Please choose an image smaller than 4 MB.', 'err');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      updateSelectedElement((el) => {
        el.imageDataUrl = url;
        state.designer.inspImageRaw = state.designer.inspImageRaw || {};
        state.designer.inspImageRaw[el.id] = url;
      });
      els.inspImageLabel.textContent = 'Change element image';
      els.inspImageInput.value = '';
    };
    reader.readAsDataURL(file);
  });
  els.inspChromaTolerance.addEventListener('input', () => {
    els.inspChromaToleranceVal.textContent = els.inspChromaTolerance.value;
  });
  els.inspChromaSoftness.addEventListener('input', () => {
    els.inspChromaSoftnessVal.textContent = els.inspChromaSoftness.value;
  });
  document.querySelectorAll('.chroma-chip[data-insp-chroma]').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.inspChromaColor.value = btn.dataset.inspChroma;
    });
  });
  els.btnApplyInspChroma.addEventListener('click', async () => {
    const el = getSelectedElement();
    if (!el || !el.imageDataUrl) {
      showToast('Upload an element image first.', 'err');
      return;
    }
    state.designer.inspImageRaw = state.designer.inspImageRaw || {};
    if (!state.designer.inspImageRaw[el.id]) {
      state.designer.inspImageRaw[el.id] = el.imageDataUrl;
    }
    try {
      const processed = await applyChromaKey(state.designer.inspImageRaw[el.id], {
        color: els.inspChromaColor.value,
        tolerance: Number(els.inspChromaTolerance.value),
        softness: Number(els.inspChromaSoftness.value)
      });
      updateSelectedElement((item) => { item.imageDataUrl = processed; });
      showToast('Applied chroma background removal!', 'ok');
    } catch (err) {
      showToast(err.message, 'err');
    }
  });
  els.btnResetInspChroma.addEventListener('click', () => {
    const el = getSelectedElement();
    if (!el) return;
    const orig = state.designer.inspImageRaw?.[el.id];
    if (orig) {
      updateSelectedElement((item) => { item.imageDataUrl = orig; });
      showToast('Restored original image');
    }
  });
  els.btnClearInspImage.addEventListener('click', () => {
    updateSelectedElement((el) => {
      el.imageDataUrl = '';
      if (state.designer.inspImageRaw) delete state.designer.inspImageRaw[el.id];
    });
    els.inspImageLabel.textContent = 'Upload Logo / Signature / Stamp';
  });
  els.inspFit.addEventListener('change', () => {
    updateSelectedElement((el) => { el.fit = els.inspFit.value; });
  });

  ['X', 'Y', 'W', 'H'].forEach((axis) => {
    const key = axis.toLowerCase();
    els[`insp${axis}`].addEventListener('input', () => {
      updateSelectedElement((el) => {
        const min = key === 'w' || key === 'h' ? 1 : -10;
        const max = key === 'w' || key === 'h' ? 120 : 100;
        el[key] = clampNum(els[`insp${axis}`].value, min, max, el[key]);
      });
    });
  });

  els.inspFontFamily.addEventListener('change', () => updateSelectedElement((el) => { el.fontFamily = els.inspFontFamily.value; }));
  els.inspFontSize.addEventListener('input', () => updateSelectedElement((el) => { el.fontSize = clampNum(els.inspFontSize.value, 8, 160, 28); }));
  els.inspFontWeight.addEventListener('change', () => updateSelectedElement((el) => { el.fontWeight = Number(els.inspFontWeight.value) || 600; }));
  els.inspTextAlign.addEventListener('change', () => updateSelectedElement((el) => { el.textAlign = els.inspTextAlign.value; }));
  els.inspVerticalAlign.addEventListener('change', () => updateSelectedElement((el) => { el.verticalAlign = els.inspVerticalAlign.value; }));
  els.inspLineHeight.addEventListener('input', () => updateSelectedElement((el) => { el.lineHeight = clampNum(els.inspLineHeight.value, 0.9, 2.5, 1.22); }));
  els.inspLetterSpacing.addEventListener('input', () => updateSelectedElement((el) => { el.letterSpacing = clampNum(els.inspLetterSpacing.value, -2, 20, 0); }));
  els.inspItalic.addEventListener('change', () => updateSelectedElement((el) => { el.fontStyle = els.inspItalic.checked ? 'italic' : 'normal'; }));
  els.inspUppercase.addEventListener('change', () => updateSelectedElement((el) => { el.uppercase = els.inspUppercase.checked; }));
  els.inspWrap.addEventListener('change', () => updateSelectedElement((el) => { el.wrap = els.inspWrap.checked; }));

  els.inspColor.addEventListener('input', () => updateSelectedElement((el) => { el.color = els.inspColor.value; }));
  els.inspOpacity.addEventListener('input', () => updateSelectedElement((el) => { el.opacity = clampNum(els.inspOpacity.value, 0.1, 1, 1); }));

  els.inspBgTransparent.addEventListener('change', () => {
    const trans = els.inspBgTransparent.checked;
    els.inspBgColor.disabled = trans;
    updateSelectedElement((el) => { el.bgColor = trans ? 'transparent' : els.inspBgColor.value; });
  });
  els.inspBgColor.addEventListener('input', () => {
    if (!els.inspBgTransparent.checked) {
      updateSelectedElement((el) => { el.bgColor = els.inspBgColor.value; });
    }
  });

  els.inspBorderTransparent.addEventListener('change', () => {
    const trans = els.inspBorderTransparent.checked;
    els.inspBorderColor.disabled = trans;
    updateSelectedElement((el) => { el.borderColor = trans ? 'transparent' : els.inspBorderColor.value; });
  });
  els.inspBorderColor.addEventListener('input', () => {
    if (!els.inspBorderTransparent.checked) {
      updateSelectedElement((el) => { el.borderColor = els.inspBorderColor.value; });
    }
  });

  els.inspBorderWidth.addEventListener('input', () => updateSelectedElement((el) => { el.borderWidth = clampNum(els.inspBorderWidth.value, 0, 24, 0); }));
  els.inspBorderRadius.addEventListener('input', () => updateSelectedElement((el) => { el.borderRadius = clampNum(els.inspBorderRadius.value, 0, 500, 0); }));
  els.inspPadding.addEventListener('input', () => updateSelectedElement((el) => { el.padding = clampNum(els.inspPadding.value, 0, 80, 0); }));

  els.btnBringFront.addEventListener('click', () => moveLayerOrder(1));
  els.btnSendBack.addEventListener('click', () => moveLayerOrder(-1));

  // Save / Download / Use Template
  els.btnExportTplFile.addEventListener('click', () => {
    downloadTemplateJson(state.designer.template);
  });

  els.btnSaveTemplate.addEventListener('click', async () => {
    try {
      const saved = await saveTemplateToServer(state.designer.template);
      state.designer.template = deepClone(saved);
      await loadTemplatesList();
      if (state.activeTemplateId === saved.id) {
        state.activeTemplateObj = deepClone(saved);
      }
      showToast(`Saved "${saved.name}" to library`, 'ok');
    } catch (err) {
      showToast(`Save failed: ${err.message}`, 'err');
    }
  });

  els.btnUseTemplate.addEventListener('click', async () => {
    try {
      const saved = await saveTemplateToServer(state.designer.template);
      state.designer.template = deepClone(saved);
      await loadTemplatesList();
      await selectActiveTemplate(saved.id);
      setMode('generator');
      showToast(`Using "${saved.name}" in Card Generator`, 'ok');
    } catch (err) {
      showToast(`Save failed: ${err.message}`, 'err');
    }
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.mode === 'designer') {
        renderDesignerCanvas();
      }
    }, 120);
  });

  // Keyboard nudging in designer
  window.addEventListener('keydown', (e) => {
    if (state.mode !== 'designer') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const sel = getSelectedElement();
    if (!sel) return;

    const step = e.shiftKey ? 2 : 0.5;
    if (e.key === 'ArrowLeft') { e.preventDefault(); sel.x = Number(clampNum(sel.x - step, -10, 100, sel.x).toFixed(1)); renderDesignerCanvas(); renderInspector(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); sel.x = Number(clampNum(sel.x + step, -10, 100, sel.x).toFixed(1)); renderDesignerCanvas(); renderInspector(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel.y = Number(clampNum(sel.y - step, -10, 100, sel.y).toFixed(1)); renderDesignerCanvas(); renderInspector(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); sel.y = Number(clampNum(sel.y + step, -10, 100, sel.y).toFixed(1)); renderDesignerCanvas(); renderInspector(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelectedElement(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelectedElement(); }
  });
}

/* ==================== WHITELABEL BRANDING ==================== */
function applyBranding(rawBranding) {
  const b = { ...state.branding, ...(rawBranding || {}) };
  state.branding = b;
  if (els.pageTitle) {
    els.pageTitle.textContent = b.tagline ? `${b.appName} — ${b.tagline}` : b.appName;
  }
  if (els.brandAppName) els.brandAppName.textContent = b.appName || 'ID Card Studio';
  if (els.brandTagline) els.brandTagline.textContent = b.tagline || '';
  if (els.brandBadge) {
    els.brandBadge.innerHTML = '';
    if (b.logoDataUrl) {
      const img = document.createElement('img');
      img.src = b.logoDataUrl;
      img.alt = b.appName || 'Brand Logo';
      els.brandBadge.appendChild(img);
    } else {
      els.brandBadge.textContent = (b.badgeText || 'ID').slice(0, 4).toUpperCase();
    }
  }
  if (b.primaryColor) {
    document.documentElement.style.setProperty('--primary', b.primaryColor);
    document.documentElement.style.setProperty('--primary-hover', darkenHex(b.primaryColor, 0.85));
    const metaTheme = document.getElementById('themeColorMeta');
    if (metaTheme) metaTheme.setAttribute('content', b.primaryColor);
  }
  if (b.accentColor) {
    document.documentElement.style.setProperty('--accent', b.accentColor);
  }
  if (els.appFooter) {
    if (b.footerText) {
      els.appFooter.textContent = b.footerText;
      els.appFooter.classList.remove('hidden');
    } else {
      els.appFooter.classList.add('hidden');
    }
  }
  if (b.defaultOrgName && !state.editingCardId && els.orgName.value === 'Acme Organization') {
    els.orgName.value = b.defaultOrgName;
  }
}

function updateBrandingLogoThumb() {
  if (!els.brandLogoThumb) return;
  els.brandLogoThumb.innerHTML = '';
  if (state.brandingLogoDraft) {
    const img = document.createElement('img');
    img.src = state.brandingLogoDraft;
    img.alt = 'Brand Logo Preview';
    els.brandLogoThumb.appendChild(img);
  } else {
    els.brandLogoThumb.textContent = (els.brandInputBadgeText.value || 'ID').slice(0, 4).toUpperCase();
  }
}

function openBrandingModal() {
  const b = state.branding;
  els.brandInputAppName.value = b.appName || '';
  els.brandInputBadgeText.value = b.badgeText || 'ID';
  els.brandInputTagline.value = b.tagline || '';
  state.brandingLogoDraft = b.logoDataUrl || '';
  els.brandLogoLabel.textContent = b.logoDataUrl ? 'Logo loaded (click to replace)' : 'Upload custom brand logo';
  updateBrandingLogoThumb();
  els.brandInputPrimaryColor.value = /^#[0-9a-fA-F]{6}$/.test(b.primaryColor) ? b.primaryColor : '#1d4ed8';
  els.brandInputAccentColor.value = /^#[0-9a-fA-F]{6}$/.test(b.accentColor) ? b.accentColor : '#0284c7';
  els.brandInputFooterText.value = b.footerText || '';
  els.brandInputDefaultOrg.value = b.defaultOrgName || '';
  els.brandInputCardFooter.value = b.cardFooterText || '';
  els.brandInputSampleBadge.value = b.sampleBadgeText || '';
  els.brandInputWatermarkText.value = b.watermarkText || 'SAMPLE CARD';
  els.brandInputDefaultWatermark.checked = Boolean(b.defaultWatermark);
  els.brandingModal.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeBrandingModal() {
  els.brandingModal.classList.add('hidden');
  document.body.classList.remove('modal-open');
}

async function saveBrandingSettings() {
  const branding = {
    appName: els.brandInputAppName.value.trim() || 'ID Card Studio',
    badgeText: (els.brandInputBadgeText.value.trim() || 'ID').slice(0, 4).toUpperCase(),
    tagline: els.brandInputTagline.value.trim(),
    logoDataUrl: state.brandingLogoDraft,
    primaryColor: els.brandInputPrimaryColor.value,
    accentColor: els.brandInputAccentColor.value,
    footerText: els.brandInputFooterText.value.trim(),
    defaultOrgName: els.brandInputDefaultOrg.value.trim() || 'Acme Organization',
    cardFooterText: els.brandInputCardFooter.value.trim(),
    sampleBadgeText: els.brandInputSampleBadge.value.trim(),
    watermarkText: els.brandInputWatermarkText.value.trim() || 'SAMPLE CARD',
    defaultWatermark: els.brandInputDefaultWatermark.checked
  };
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branding })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save branding');
    applyBranding(data.branding);
    els.watermark.checked = Boolean(data.branding.defaultWatermark);
    closeBrandingModal();
    refreshPreviews();
    showToast('Whitelabel branding saved!', 'ok');
  } catch (err) {
    showToast(`Save failed: ${err.message}`, 'err');
  }
}

async function resetBrandingSettings() {
  if (!confirm('Reset all whitelabel branding settings back to defaults?')) return;
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetBranding: true })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not reset branding');
    applyBranding(data.branding);
    els.watermark.checked = Boolean(data.branding.defaultWatermark);
    closeBrandingModal();
    refreshPreviews();
    showToast('Branding reset to defaults', 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function loadSettings() {
  try {
    const res = await fetch('/api/settings');
    if (!res.ok) return;
    const data = await res.json();
    if (data.defaultTemplateId) state.defaultTemplateId = data.defaultTemplateId;
    if (data.branding) {
      applyBranding(data.branding);
      els.watermark.checked = Boolean(data.branding.defaultWatermark);
    }
  } catch {
    // Keep defaults
  }
}

/* ==================== QR HELPERS ==================== */
async function fetchQrBlobUrl(text, sizePx = 220, color = '#0f172a', bgColor = '#ffffff', ecc = 'M') {
  try {
    const res = await fetch('/api/qr-svg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, sizePx, color, bgColor, ecc, autoFallbackEcc: true })
    });
    if (!res.ok) return '';
    const svg = await res.text();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    return URL.createObjectURL(blob);
  } catch {
    return '';
  }
}

/* ==================== ENGLISH → HINDI TYPING (TRANSLITERATION) ==================== */
const OFFLINE_HINDI_MAP = {
  namaste: 'नमस्ते', bharat: 'भारत', india: 'इंडिया', shri: 'श्री', shree: 'श्री',
  shrimati: 'श्रीमती', kumar: 'कुमार', kumari: 'कुमारी', devi: 'देवी', singh: 'सिंह',
  sharma: 'शर्मा', verma: 'वर्मा', gupta: 'गुप्ता', yadav: 'यादव', mishra: 'मिश्रा',
  jha: 'झा', pandey: 'पांडेय', chandra: 'चंद्रा', ram: 'राम', shyam: 'श्याम',
  rahul: 'राहुल', amit: 'अमित', rohit: 'रोहित', priya: 'प्रिया', neha: 'नेहा',
  pita: 'पिता', mata: 'माता', naam: 'नाम', pata: 'पता', purush: 'पुरुष',
  mahila: 'महिला', male: 'पुरुष', female: 'महिला', gram: 'ग्राम', post: 'पोस्ट',
  zila: 'जिला', jila: 'जिला', rajya: 'राज्य', bihar: 'बिहार', delhi: 'दिल्ली',
  mumbai: 'मुंबई', patna: 'पटना', saharsa: 'सहरसा', ward: 'वार्ड', road: 'रोड',
  nagar: 'नगर', colony: 'कॉलोनी', school: 'स्कूल', college: 'कॉलेज', card: 'कार्ड'
};

async function transliterateWordToHindi(word) {
  const clean = word.trim();
  if (!clean || !/^[A-Za-z]+$/.test(clean)) return word;
  const lower = clean.toLowerCase();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    const url = `https://inputtools.google.com/request?text=${encodeURIComponent(clean)}&itc=hi-t-i0-und&num=1&cp=0&cs=1&ie=utf-8&oe=utf-8`;
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const first = data?.[1]?.[0]?.[1]?.[0];
      if (first) return first;
    }
  } catch {
    // fallback below
  }
  return OFFLINE_HINDI_MAP[lower] || word;
}

function attachHindiTypingListener(inputEl) {
  if (!inputEl || inputEl.dataset.hindiBound === '1') return;
  inputEl.dataset.hindiBound = '1';
  inputEl.addEventListener('keydown', async (e) => {
    if (!els.chkHindiTyping.checked) return;
    if (e.key !== ' ' && e.key !== 'Enter') return;
    const pos = inputEl.selectionStart ?? inputEl.value.length;
    const before = inputEl.value.slice(0, pos);
    const match = before.match(/([A-Za-z]+)$/);
    if (!match) return;
    const word = match[1];
    const startIdx = pos - word.length;
    const converted = await transliterateWordToHindi(word);
    if (converted && converted !== word) {
      const curVal = inputEl.value;
      const curBefore = curVal.slice(0, startIdx);
      const curAfter = curVal.slice(pos);
      inputEl.value = curBefore + converted + curAfter;
      const newPos = curBefore.length + converted.length + (e.key === ' ' ? 1 : 0);
      inputEl.setSelectionRange(newPos, newPos);
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
}

/* ==================== TEMPLATE SAMPLE DATA MODAL ==================== */
function openSampleDataModal() {
  const tpl = state.designer.template;
  const { keys } = getTemplateUsedFields(tpl);
  const allFields = getAllFieldOptions();
  const displayFields = allFields.filter((f) => keys.has(f.key));
  const list = displayFields.length > 0 ? displayFields : allFields;

  els.sampleDataFields.innerHTML = '';
  tpl.sampleData = tpl.sampleData || {};

  list.forEach((f) => {
    const label = document.createElement('label');
    label.className = 'field span-2';
    const span = document.createElement('span');
    span.textContent = f.label;
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 200;
    input.dataset.sampleKey = f.key;
    input.value = tpl.sampleData[f.key] ?? '';
    input.placeholder = `Sample value for ${f.label}`;
    label.appendChild(span);
    label.appendChild(input);
    els.sampleDataFields.appendChild(label);
  });
  els.sampleDataModal.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeSampleDataModal() {
  els.sampleDataModal.classList.add('hidden');
  document.body.classList.remove('modal-open');
}

function applySampleDataModal() {
  const tpl = state.designer.template;
  tpl.sampleData = tpl.sampleData || {};
  els.sampleDataFields.querySelectorAll('input[data-sample-key]').forEach((inp) => {
    tpl.sampleData[inp.dataset.sampleKey] = inp.value;
  });
  closeSampleDataModal();
  renderDesignerCanvas();
  showToast('Template sample data updated (click Save Format to persist)', 'ok');
}

/* ==================== SAVED EDITABLE CARDS ==================== */
async function saveCurrentCard() {
  const fields = {};
  STANDARD_FIELDS.forEach((f) => {
    if (els[f.key]) fields[f.key] = els[f.key].value;
  });
  const payload = {
    id: state.editingCardId || undefined,
    folder: state.editingCardFolder || '',
    name: fields.fullName || fields.idCode || state.activeTemplateObj?.name || 'Saved Card',
    templateId: state.activeTemplateId,
    templateName: state.activeTemplateObj?.name || 'Built-in Sample Format',
    theme: els.theme.value,
    widthMm: Number(els.widthMm.value) || 85.6,
    heightMm: Number(els.heightMm.value) || 54,
    dpi: Number(els.dpi.value) || 300,
    cornerRadiusPct: Number(els.cornerRadius.value) || 3,
    watermark: els.watermark.checked,
    photoDataUrl: state.photoDataUrl,
    photoName: state.photoFileName || '',
    photoZoom: Number(els.photoZoom.value) || 1,
    photoOffsetY: Number(els.photoOffsetY.value) || 0,
    fields,
    customFields: state.customFieldValues,
    elementImages: state.elementImages,
    elementImageNames: state.elementImageNames
  };

  try {
    const res = await fetch('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save card');
    state.editingCardId = data.card.id;
    state.editingCardFolder = data.card.folder || '';
    els.editingCardBanner.textContent = `Editing saved card: ${data.card.name}${data.card.folder ? ` (${data.card.folder})` : ''}`;
    els.editingCardBanner.style.display = 'block';
    showToast(`Saved editable card "${data.card.name}"`, 'ok');
  } catch (err) {
    showToast(`Save failed: ${err.message}`, 'err');
  }
}

async function loadSavedCards() {
  try {
    const res = await fetch('/api/cards');
    const data = await res.json();
    state.savedCards = Array.isArray(data.cards) ? data.cards : [];
    state.savedCardFolders = Array.isArray(data.folders) ? data.folders : [];
  } catch {
    state.savedCards = [];
    state.savedCardFolders = [];
  }
  const prevFolder = els.cardsFolderFilter.value;
  els.cardsFolderFilter.innerHTML = '<option value="">All Folders</option>';
  state.savedCardFolders.forEach((f) => {
    const opt = document.createElement('option');
    opt.value = f.name;
    opt.textContent = `${f.name} (${f.count})`;
    els.cardsFolderFilter.appendChild(opt);
  });
  if (state.savedCardFolders.some((f) => f.name === prevFolder)) {
    els.cardsFolderFilter.value = prevFolder;
  }
  els.btnDeleteFolder.classList.toggle('hidden', !els.cardsFolderFilter.value);
  renderSavedCards();
}

function renderSavedCards() {
  const q = (els.cardsSearchInput.value || '').trim().toLowerCase();
  const folder = els.cardsFolderFilter.value || '';
  const list = state.savedCards.filter((c) => {
    if (folder && c.folder !== folder) return false;
    if (!q) return true;
    return [c.name, c.idCode, c.folder, c.templateName].some((s) => String(s || '').toLowerCase().includes(q));
  });

  els.savedCardsGrid.innerHTML = '';
  if (list.length === 0) {
    els.savedCardsGrid.innerHTML = '<div class="hint">No saved cards found. Click "Save Card" in Generator or import an Excel sheet in Bulk Excel.</div>';
    return;
  }

  list.forEach((c) => {
    const tile = document.createElement('div');
    tile.className = 'saved-card-tile';
    if (c.folder) {
      const badge = document.createElement('span');
      badge.className = 'folder-badge';
      badge.textContent = `📁 ${c.folder}`;
      tile.appendChild(badge);
    }
    const h = document.createElement('h4');
    h.textContent = c.name;
    tile.appendChild(h);

    const meta = document.createElement('div');
    meta.className = 'saved-card-meta';
    meta.innerHTML = `
      <span>Format: <strong>${escapeHtml(c.templateName)}</strong></span>
      ${c.idCode ? `<span>ID: ${escapeHtml(c.idCode)}</span>` : ''}
      <span>Photo: ${c.hasPhoto ? `✅ ${escapeHtml(c.photoName || 'Attached')}` : 'None'}</span>
    `;
    tile.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'saved-card-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-primary btn-xs';
    editBtn.textContent = 'Edit / Open';
    editBtn.addEventListener('click', () => openSavedCardForEdit(c.id, c.folder));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger-ghost btn-xs';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!confirm(`Delete saved card "${c.name}"?`)) return;
      const qs = c.folder ? `?folder=${encodeURIComponent(c.folder)}` : '';
      await fetch(`/api/cards/${encodeURIComponent(c.id)}${qs}`, { method: 'DELETE' });
      loadSavedCards();
      showToast(`Deleted "${c.name}"`);
    });

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    tile.appendChild(actions);
    els.savedCardsGrid.appendChild(tile);
  });
}

async function openSavedCardForEdit(id, folder = '') {
  try {
    const qs = folder ? `?folder=${encodeURIComponent(folder)}` : '';
    const res = await fetch(`/api/cards/${encodeURIComponent(id)}${qs}`);
    if (!res.ok) throw new Error('Could not load saved card');
    const card = await res.json();

    state.editingCardId = card.id;
    state.editingCardFolder = card.folder || '';
    state.customFieldValues = { ...(card.customFields || {}) };
    state.elementImages = { ...(card.elementImages || {}) };
    state.elementImageRaw = { ...(card.elementImages || {}) };
    state.elementImageChroma = {};
    state.elementImageNames = { ...(card.elementImageNames || {}) };
    state.photoDataUrl = card.photoDataUrl || '';
    state.photoRawDataUrl = card.photoDataUrl || '';
    state.photoFileName = card.photoName || '';
    state.photoChroma.enabled = false;
    els.photoChromaEnabled.checked = false;
    els.photoChromaControls.classList.add('hidden');
    updatePhotoChromaThumb();
    els.photoLabel.textContent = state.photoDataUrl ? `Loaded: ${card.photoName || 'Saved Photo'}` : 'Click to choose a portrait photo (PNG / JPG / WebP)';

    STANDARD_FIELDS.forEach((f) => {
      if (els[f.key] && card.fields?.[f.key] !== undefined) {
        els[f.key].value = card.fields[f.key];
      }
    });
    if (card.theme) els.theme.value = card.theme;
    els.widthMm.value = card.widthMm || 85.6;
    els.heightMm.value = card.heightMm || 54;
    els.dpi.value = String(card.dpi || 300);
    els.cornerRadius.value = String(card.cornerRadiusPct ?? 3);
    els.photoZoom.value = String(card.photoZoom || 1);
    els.photoOffsetY.value = String(card.photoOffsetY || 0);
    els.watermark.checked = Boolean(card.watermark);

    await selectActiveTemplate(card.templateId || 'builtin', true);
    els.editingCardBanner.textContent = `Editing saved card: ${card.name}${card.folder ? ` (${card.folder})` : ''}`;
    els.editingCardBanner.style.display = 'block';
    setMode('generator');
    showToast(`Opened "${card.name}" for editing`, 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function deleteSelectedCardFolder() {
  const folder = els.cardsFolderFilter.value;
  if (!folder) return;
  if (!confirm(`Delete entire folder "${folder}" and all cards inside it?`)) return;
  try {
    const res = await fetch(`/api/card-folders/${encodeURIComponent(folder)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Delete failed');
    els.cardsFolderFilter.value = '';
    loadSavedCards();
    showToast(`Deleted folder "${folder}"`);
  } catch (err) {
    showToast(err.message, 'err');
  }
}

/* ==================== BULK EXCEL IMPORT ==================== */
function renderBulkTemplateOptions() {
  const prev = state.bulk.templateId || state.activeTemplateId || 'builtin';
  els.bulkTemplateSelect.innerHTML = '<option value="builtin">Built-in Sample Format</option>';
  state.savedTemplates.forEach((t) => {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = `${t.name} (${t.widthMm}×${t.heightMm}mm)`;
    els.bulkTemplateSelect.appendChild(opt);
  });
  state.bulk.templateId = state.savedTemplates.some((t) => t.id === prev) ? prev : 'builtin';
  els.bulkTemplateSelect.value = state.bulk.templateId;
}

async function renderBulkSampleTable() {
  const tplId = state.bulk.templateId || 'builtin';
  let cols = [];
  let row = [];

  if (tplId === 'builtin') {
    cols = [...STANDARD_FIELDS.map((f) => f.key), 'photo'];
    row = cols.map((k) => (k === 'photo' ? 'rahul.jpg' : (SAMPLE_DEFAULTS[k] || '')));
  } else {
    try {
      const tpl = await fetchTemplateById(tplId);
      const { keys, usesPhoto } = getTemplateUsedFields(tpl);
      cols = Array.from(keys);
      if (usesPhoto) cols.push('photo');
      row = cols.map((k) => {
        if (k === 'photo') return 'photo1.jpg';
        if (tpl.sampleData?.[k]) return tpl.sampleData[k];
        const cf = (tpl.customFields || []).find((c) => c.key === k);
        return cf?.defaultValue || `Sample ${k}`;
      });
    } catch {
      cols = ['fullName', 'idCode', 'photo'];
      row = ['Rahul Verma', 'DEMO-001', 'rahul.jpg'];
    }
  }

  els.bulkSampleTable.innerHTML = `
    <thead><tr>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>
    <tbody><tr>${row.map((v) => `<td>${escapeHtml(v)}</td>`).join('')}</tr></tbody>
  `;
}

async function handleBulkExcelUpload(file) {
  try {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const chunkSize = 0x8000;
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    const base64Data = btoa(chunks.join(''));

    const res = await fetch('/api/bulk/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: file.name, base64Data })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Parse failed');

    state.bulk.folderName = data.folderName;
    state.bulk.headers = data.headers || [];
    state.bulk.rows = data.rows || [];
    els.bulkExcelLabel.textContent = `Loaded: ${file.name} (${data.rowCount} rows)`;
    els.bulkFolderReadout.textContent = `Target folder: saved_cards/${data.folderName}/${data.rowCount > 500 ? ' • Showing first 500 rows max' : ''}`;
    els.bulkPreviewTitle.textContent = `Parsed ${data.rowCount} Row(s)`;
    els.bulkPreviewSection.classList.remove('hidden');
    renderBulkPreviewTable();
    showToast(`Parsed ${data.rowCount} rows from ${file.name}`, 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

function handleBulkPhotosUpload(files) {
  state.bulk.photoMap.clear();
  Array.from(files).forEach((f) => {
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(f.type)) return;
    state.bulk.photoMap.set(f.name.toLowerCase(), f);
  });
  els.bulkPhotosLabel.textContent = `Matched ${state.bulk.photoMap.size} image(s) from folder`;
  renderBulkPreviewTable();
  showToast(`Loaded ${state.bulk.photoMap.size} photo file(s)`, 'ok');
}

function renderBulkPreviewTable() {
  if (!state.bulk.headers.length) return;
  const headers = state.bulk.headers;
  const rows = state.bulk.rows.slice(0, 50);
  const photoCol = headers.find((h) => /^photo|image$/i.test(h));

  const ths = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('') + (photoCol ? '<th>Photo Match</th>' : '');
  const trs = rows.map((r) => {
    const tds = headers.map((h) => `<td>${escapeHtml(r[h] || '')}</td>`).join('');
    let matchCell = '';
    if (photoCol) {
      const fn = String(r[photoCol] || '').trim().toLowerCase();
      if (!fn) matchCell = '<td>—</td>';
      else if (state.bulk.photoMap.has(fn)) matchCell = '<td class="photo-ok">✅ Found</td>';
      else matchCell = '<td class="photo-miss">⚠ Missing</td>';
    }
    return `<tr>${tds}${matchCell}</tr>`;
  }).join('');

  els.bulkPreviewTable.innerHTML = `<thead><tr>${ths}</tr></thead><tbody>${trs}</tbody>`;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function saveBulkBatch() {
  if (!state.bulk.rows.length) return;
  const tplId = state.bulk.templateId || 'builtin';
  let tpl = null;
  if (tplId !== 'builtin') {
    tpl = await fetchTemplateById(tplId).catch(() => null);
  }
  const stdKeys = new Set(STANDARD_FIELDS.map((f) => f.key));
  const photoCol = state.bulk.headers.find((h) => /^photo|image$/i.test(h));
  const cards = [];

  els.btnBulkSaveAll.disabled = true;
  els.btnBulkSaveAll.textContent = 'Saving...';

  try {
    for (let i = 0; i < state.bulk.rows.length; i++) {
      const r = state.bulk.rows[i];
      const fields = {};
      const customFields = {};
      state.bulk.headers.forEach((h) => {
        if (h === photoCol) return;
        if (stdKeys.has(h)) fields[h] = r[h] || '';
        else customFields[h] = r[h] || '';
      });
      let photoDataUrl = '';
      let photoName = '';
      if (photoCol && r[photoCol]) {
        photoName = String(r[photoCol]).trim();
        const fileObj = state.bulk.photoMap.get(photoName.toLowerCase());
        if (fileObj) photoDataUrl = await readFileAsDataUrl(fileObj);
      }
      cards.push({
        id: `bulk_${Date.now().toString(36)}_${i + 1}`,
        folder: state.bulk.folderName,
        name: fields.fullName || fields.idCode || `Card_${i + 1}`,
        templateId: tplId,
        templateName: tpl?.name || 'Built-in Sample Format',
        widthMm: tpl?.widthMm || 85.6,
        heightMm: tpl?.heightMm || 54,
        dpi: tpl?.dpi || 300,
        cornerRadiusPct: tpl?.cornerRadiusPct ?? 3,
        watermark: tplId === 'builtin',
        photoDataUrl,
        photoName,
        fields,
        customFields
      });
    }

    const res = await fetch('/api/bulk/save-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderName: state.bulk.folderName, cards })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Bulk save failed');

    showToast(`Saved ${data.savedCount} cards in ${data.folderPath}`, 'ok');
    els.cardsFolderFilter.value = data.folderName;
    setMode('cards');
  } catch (err) {
    showToast(err.message, 'err');
  } finally {
    els.btnBulkSaveAll.disabled = false;
    els.btnBulkSaveAll.textContent = 'Save All Cards to Folder';
  }
}

/* ==================== TOOLS: QR READER & GENERATOR ==================== */
function clearQrReader() {
  if (state.lastQrReaderUrl) {
    URL.revokeObjectURL(state.lastQrReaderUrl);
    state.lastQrReaderUrl = '';
  }
  els.qrReaderImg.removeAttribute('src');
  els.qrReaderPreviewWrap.classList.add('hidden');
  els.qrReadInput.value = '';
  els.qrReadLabel.textContent = 'Click, drop image here, or paste screenshot to scan QR';
  els.qrReadResult.value = '';
  els.btnCopyQrResult.disabled = true;
  els.btnClearQrResult.disabled = true;
  els.btnOpenQrLink.classList.add('hidden');
  els.btnOpenQrLink.removeAttribute('href');
  els.qrReadStatus.textContent = '';
}

function scanCanvasWithJsQr(img, targetWidth, targetHeight, smooth = true) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(targetWidth));
  canvas.height = Math.max(1, Math.round(targetHeight));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = smooth;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return window.jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth'
  });
}

function addQuietMarginAndScanJsQr(img, targetWidth, targetHeight, marginPx = 24) {
  const w = Math.max(1, Math.round(targetWidth));
  const h = Math.max(1, Math.round(targetHeight));
  const canvas = document.createElement('canvas');
  canvas.width = w + marginPx * 2;
  canvas.height = h + marginPx * 2;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, marginPx, marginPx, w, h);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return window.jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth'
  });
}

async function decodeQrFromImageFile(file) {
  if (state.lastQrReaderUrl) {
    URL.revokeObjectURL(state.lastQrReaderUrl);
  }
  const url = URL.createObjectURL(file);
  state.lastQrReaderUrl = url;
  els.qrReaderImg.src = url;
  els.qrReaderPreviewWrap.classList.remove('hidden');
  els.qrReadLabel.textContent = `Scanning: ${file.name || 'Pasted image'}...`;
  els.qrReadResult.value = '';
  els.btnCopyQrResult.disabled = true;
  els.btnClearQrResult.disabled = false;
  els.btnOpenQrLink.classList.add('hidden');
  els.btnOpenQrLink.removeAttribute('href');
  els.qrReadStatus.textContent = 'Scanning image...';

  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not load image file'));
      i.src = url;
    });

    const natW = img.naturalWidth || img.width || 0;
    const natH = img.naturalHeight || img.height || 0;
    if (!natW || !natH) throw new Error('Image has invalid dimensions');

    let decodedValues = [];
    let engineUsed = '';

    // Primary offline pure-JS decoder (works across Windows/Linux/macOS in ALL browsers)
    if (typeof window.jsQR === 'function') {
      const maxDim = Math.max(natW, natH);
      const candidates = [];

      // Pass 1: native (capped at 2200px to keep decoding fast)
      if (maxDim <= 2200) {
        candidates.push({ w: natW, h: natH, smooth: maxDim > 500 });
      } else {
        const s = 2200 / maxDim;
        candidates.push({ w: natW * s, h: natH * s, smooth: true });
      }
      // Pass 2: upscaled crisp pass for tiny QR images
      if (maxDim < 400) {
        const scale = Math.min(4, Math.ceil(600 / maxDim));
        candidates.push({ w: natW * scale, h: natH * scale, smooth: false });
      }
      // Pass 3: downscaled passes for large/noisy phone photos or dense QR
      [1400, 900, 600].forEach((limit) => {
        if (maxDim > limit) {
          const s = limit / maxDim;
          candidates.push({ w: natW * s, h: natH * s, smooth: true });
        }
      });

      let match = null;
      for (const c of candidates) {
        match = scanCanvasWithJsQr(img, c.w, c.h, c.smooth);
        if (match && match.data) break;
      }
      // Pass 4: white quiet-zone padding for tightly cropped QR images
      if (!match || !match.data) {
        const s = maxDim > 1400 ? 1400 / maxDim : (maxDim < 320 ? Math.min(3, 480 / maxDim) : 1);
        match = addQuietMarginAndScanJsQr(img, natW * s, natH * s, 32);
      }

      if (match && match.data) {
        decodedValues = [match.data];
        engineUsed = `jsQR${match.version ? ` (v${match.version})` : ''}`;
      }
    }

    // Secondary fallback: browser BarcodeDetector (if available and jsQR didn't find anything)
    if (!decodedValues.length && 'BarcodeDetector' in window) {
      try {
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        const results = await detector.detect(img);
        if (results && results.length) {
          decodedValues = results.map((r) => r.rawValue).filter(Boolean);
          engineUsed = 'BarcodeDetector';
        }
      } catch {
        // Ignore unsupported BarcodeDetector error
      }
    }

    if (!decodedValues.length) {
      els.qrReadStatus.textContent = 'No QR code detected in this image. Try a sharper, well-lit image with a white border around the QR code.';
      els.qrReadLabel.textContent = 'Try another image';
      return;
    }

    const text = decodedValues.join('\n---\n');
    const byteLen = new TextEncoder().encode(text).length;
    els.qrReadResult.value = text;
    els.btnCopyQrResult.disabled = false;
    els.qrReadStatus.textContent = `✅ Decoded ${decodedValues.length} QR code(s) • ${byteLen} bytes • Engine: ${engineUsed}`;
    els.qrReadLabel.textContent = `Scanned: ${file.name || 'Pasted image'}`;
    if (/^https?:\/\/\S+$/i.test(text.trim())) {
      els.btnOpenQrLink.href = text.trim();
      els.btnOpenQrLink.classList.remove('hidden');
    }
    showToast('QR code decoded!', 'ok');
  } catch (err) {
    els.qrReadStatus.textContent = `Scan failed: ${err.message}`;
    els.qrReadLabel.textContent = 'Click, drop image here, or paste screenshot to scan QR';
  }
}

async function renderToolQrPreview() {
  const text = els.toolQrText.value.length > 0 ? els.toolQrText.value : 'ID-CARD';
  const requestedEcc = els.toolQrEcc ? els.toolQrEcc.value : 'M';
  const requestedBytes = new TextEncoder().encode(text).length;
  const maxForEcc = QR_ECC_MAX_BYTES[requestedEcc] || 2331;

  try {
    const res = await fetch('/api/qr-svg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        sizePx: 360,
        color: els.toolQrFg.value,
        bgColor: els.toolQrBg.value,
        ecc: requestedEcc,
        autoFallbackEcc: true,
        quietModules: 4
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      els.toolQrPreview.innerHTML = `<div class="hint" style="color:#b91c1c;text-align:center;">${escapeHtml(errData.error || 'Could not generate QR code')}</div>`;
      if (els.toolQrMeta) {
        els.toolQrMeta.textContent = `⚠ ${requestedBytes} / ${maxForEcc} bytes — ${errData.error || 'Too large for QR code'}`;
        els.toolQrMeta.className = 'qr-meta-bar err mt-6';
      }
      state.lastToolQrMeta = null;
      return;
    }

    const version = res.headers.get('X-QR-Version') || '?';
    const actualEcc = res.headers.get('X-QR-ECC') || requestedEcc;
    const byteLen = Number(res.headers.get('X-QR-Bytes') || requestedBytes);
    const totalModules = Number(res.headers.get('X-QR-Modules') || 0);
    state.lastToolQrMeta = { version, actualEcc, byteLen, totalModules };

    const svg = await res.text();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    if (state.lastToolQrUrl) URL.revokeObjectURL(state.lastToolQrUrl);
    state.lastToolQrUrl = url;

    els.toolQrPreview.innerHTML = '';
    const img = document.createElement('img');
    img.src = url;
    img.alt = 'Generated QR code preview';
    els.toolQrPreview.appendChild(img);

    if (els.toolQrMeta) {
      const downgraded = actualEcc !== requestedEcc;
      const maxCap = QR_ECC_MAX_BYTES[actualEcc] || 2953;
      els.toolQrMeta.textContent = downgraded
        ? `⚠ ${byteLen} / ${maxCap} bytes • Version ${version} (${totalModules}×${totalModules}) • ECC auto-switched ${requestedEcc}→${actualEcc}`
        : `✅ ${byteLen} / ${maxCap} bytes • Version ${version} (${totalModules}×${totalModules}) • ECC ${actualEcc}`;
      els.toolQrMeta.className = `qr-meta-bar ${downgraded ? 'warn' : 'ok'} mt-6`;
    }
  } catch (err) {
    if (els.toolQrMeta) {
      els.toolQrMeta.textContent = `⚠ Error: ${err.message}`;
      els.toolQrMeta.className = 'qr-meta-bar err mt-6';
    }
  }
}

async function downloadToolQr(format) {
  const text = els.toolQrText.value.length > 0 ? els.toolQrText.value : 'ID-CARD';
  const requestedEcc = els.toolQrEcc ? els.toolQrEcc.value : 'M';
  const selectedSize = els.toolQrPngSize ? els.toolQrPngSize.value : 'auto';
  const reqPx = selectedSize === 'auto' ? 1200 : Number(selectedSize) || 1200;

  try {
    const res = await fetch('/api/qr-svg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        sizePx: reqPx,
        color: els.toolQrFg.value,
        bgColor: els.toolQrBg.value,
        ecc: requestedEcc,
        autoFallbackEcc: true,
        quietModules: 4
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Could not generate QR code');
    }

    const totalModules = Number(res.headers.get('X-QR-Modules') || 100);
    const svg = await res.text();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    if (format === 'svg') {
      triggerDownload(url, 'qr-code.svg');
      setTimeout(() => URL.revokeObjectURL(url), 500);
      showToast('Downloaded qr-code.svg', 'ok');
      return;
    }

    const outPx = selectedSize === 'auto'
      ? Math.min(2400, Math.max(800, Math.ceil(totalModules * Math.max(4, Math.floor(1200 / Math.max(1, totalModules))))))
      : reqPx;

    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Could not rasterize QR SVG'));
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = outPx;
    canvas.height = outPx;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = els.toolQrBg.value || '#ffffff';
    ctx.fillRect(0, 0, outPx, outPx);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, outPx, outPx);
    triggerDownload(canvas.toDataURL('image/png'), `qr-code-${outPx}px.png`);
    URL.revokeObjectURL(url);
    showToast(`Downloaded qr-code-${outPx}px.png`, 'ok');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      els.apiStatus.textContent = data.service ? `${data.service} API connected` : 'API connected';
      els.apiStatus.className = 'status-dot ok';
    }
  } catch {
    els.apiStatus.textContent = 'Server API unreachable';
    els.apiStatus.className = 'status-dot err';
  }
}

async function init() {
  bindEvents();
  updateSideVisibility();
  updateReadouts();
  await loadSettings();
  await checkHealth();
  await loadTemplatesList();
  // Auto-load default template if configured
  if (state.defaultTemplateId && state.defaultTemplateId !== 'builtin' && state.savedTemplates.some((t) => t.id === state.defaultTemplateId)) {
    await selectActiveTemplate(state.defaultTemplateId);
  } else {
    updateDefaultTemplateButton();
    updateGeneratorVisibleFields();
    await refreshPreviews();
  }
}

init();
