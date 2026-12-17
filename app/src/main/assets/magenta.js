
(function() {
    if (window.__modSettingsInjected) return;
    window.__modSettingsInjected = true;

    // ==================== Константы ====================
    const FIREBASE_DB_URL = 'https://pixelbattle-a085d-default-rtdb.firebaseio.com';
    const DB_COSMETICS_PATH = 'itd_magenta/cosmetics';
    const DB_BACKGROUNDS_PATH = 'itd_magenta/backgrounds';
    const SYSTEM_COLOR_DEFAULT = '#f91880';
    const SYSTEM_COLOR_RGB = 'rgb(249, 24, 128)';
    const OVERRIDE_PROPS = [
        'color', 'background-color',
        'border-top-color', 'border-right-color',
        'border-bottom-color', 'border-left-color',
        'outline-color', 'fill', 'stroke'
    ];
    const PRESET_COLORS = [
        '#f91880', '#ff0000', '#ff4500', '#ffa500', '#ffff00',
        '#00ff00', '#00ced1', '#0000ff', '#8a2be2', '#ff69b4',
        '#000000', '#ffffff'
    ];

    const KEY_SYS_COLOR = 'magenta_system_color';
    const KEY_BG_MODE   = 'magenta_bg_mode';
    const KEY_BG_COLOR  = 'magenta_bg_color';
    const IDB_FILE_KEY  = 'bg_file';

    const FONTS_CDN = 'https://fonts.googleapis.com/css2?family=Comic+Neue:wght@400;700&family=Anton&family=Rock+Salt&display=swap';

    const PIXEL_FONT = "'Fixedsys', 'Terminal', 'Lucida Console', 'Courier New', monospace";
    const FONTS = [
        { name: 'По умолчанию',  value: '' },
        { name: 'Pixel',         value: PIXEL_FONT },
        { name: 'Comic Sans',    value: "'Comic Neue', 'Comic Sans MS', cursive" },
        { name: 'Impact',        value: "'Anton', 'Impact', 'Haettenschweiler', 'Arial Narrow Bold', sans-serif" },
        { name: 'Rok',           value: "'Rock Salt', 'Comic Sans MS', cursive" },
        { name: 'Arial Black',   value: "'Arial Black', 'Arial Bold', Gadget, sans-serif" },
        { name: 'Sans-serif',    value: "'Helvetica Neue', Helvetica, Arial, sans-serif" },
    ];

    const HEX_RE = /^#[0-9a-fA-F]{6}$/;
    const DEFAULT_NAME_COLOR_1 = '#ff6b6b';
    const DEFAULT_NAME_COLOR_2 = '#feca57';

    const BG_MAX_BYTES = 250 * 1024;               // макс. размер base64-строки
    const BG_COOLDOWN_MS = 24 * 60 * 60 * 1000;    // 24 часа

    // ==================== IndexedDB ====================
    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open('magenta_db', 1);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains('files')) {
                    req.result.createObjectStore('files');
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }
    function saveFile(key, value) {
        return openDB().then(db => new Promise((res, rej) => {
            const tx = db.transaction('files', 'readwrite');
            tx.objectStore('files').put(value, key);
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
        }));
    }
    function loadFile(key) {
        return openDB().then(db => new Promise((res, rej) => {
            const tx = db.transaction('files', 'readonly');
            const r = tx.objectStore('files').get(key);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        }));
    }
    function deleteFile(key) {
        return openDB().then(db => new Promise((res, rej) => {
            const tx = db.transaction('files', 'readwrite');
            tx.objectStore('files').delete(key);
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
        }));
    }

    // ==================== Системный цвет ====================
    function getStoredColor() {
        try { return localStorage.getItem(KEY_SYS_COLOR) || SYSTEM_COLOR_DEFAULT; }
        catch (e) { return SYSTEM_COLOR_DEFAULT; }
    }
    function resetAllOverrides() {
        document.querySelectorAll('*').forEach(el => {
            if (el.__magentaOverride) {
                el.__magentaOverride.forEach(p => el.style.removeProperty(p));
                delete el.__magentaOverride;
            }
        });
    }
    function overrideElement(el, color) {
        if (el.__magentaOverride) return;
        const cs = window.getComputedStyle(el);
        const matched = OVERRIDE_PROPS.filter(p => cs.getPropertyValue(p) === SYSTEM_COLOR_RGB);
        if (matched.length > 0) {
            el.__magentaOverride = matched;
            matched.forEach(p => el.style.setProperty(p, color, 'important'));
        }
    }
    function applySystemColorFull(color) {
        if (!color) color = SYSTEM_COLOR_DEFAULT;
        resetAllOverrides();
        if (color.toLowerCase() === SYSTEM_COLOR_DEFAULT.toLowerCase()) return;
        document.querySelectorAll('*').forEach(el => overrideElement(el, color));
    }
    function applyStoredColorIncremental() {
        const c = getStoredColor();
        if (c.toLowerCase() === SYSTEM_COLOR_DEFAULT.toLowerCase()) return;
        document.querySelectorAll('*').forEach(el => {
            if (!el.__magentaOverride) overrideElement(el, c);
        });
    }

    // ==================== Фон ====================
    let currentBgURL = null;
    let currentBgSignature = '';

    function ensureBgStyle() {
        if (document.querySelector('[data-magenta-bg-style]')) return;
        const style = document.createElement('style');
        style.setAttribute('data-magenta-bg-style', '1');
        style.textContent = `
            html, body { background-color: transparent !important; background-image: none !important; }
            body > div:first-child, body > main:first-child, #root, #app { background-color: transparent !important; }
        `;
        document.head.appendChild(style);
    }
    function removeBgStyle() {
        const s = document.querySelector('[data-magenta-bg-style]');
        if (s) s.remove();
    }

    async function computeEffectiveBackground() {
        const username = detectProfileUsername();
        if (username) {
            const cosmetics = await loadCosmeticsFor(username).catch(() => null);
            if (cosmetics) {
                if (cosmetics.hasBgImage) {
                    const dataUrl = await loadBackgroundFor(username).catch(() => '');
                    if (dataUrl && dataUrl.length > 0) {
                        return { type: 'image_dataurl', dataUrl: dataUrl };
                    }
                }
                if (cosmetics.bgColor1 || cosmetics.bgColor2) {
                    const c1 = cosmetics.bgColor1 || cosmetics.bgColor2;
                    const c2 = cosmetics.bgColor2 || cosmetics.bgColor1;
                    return { type: 'gradient', c1, c2 };
                }
            }
        }
        const mode = localStorage.getItem(KEY_BG_MODE) || 'color';
        if (mode === 'image') {
            const data = await loadFile(IDB_FILE_KEY).catch(() => null);
            if (data && data.blob && data.type === 'image') {
                return { type: 'image', blob: data.blob };
            }
        }
        return { type: 'color', color: localStorage.getItem(KEY_BG_COLOR) || '' };
    }

    function signatureOf(bg) {
        if (bg.type === 'gradient') return 'gradient|' + bg.c1 + '|' + bg.c2;
        if (bg.type === 'image')   return 'image|' + (bg.blob ? bg.blob.size : 0);
        if (bg.type === 'image_dataurl') return 'image_dataurl|' + bg.dataUrl.length + '|' + bg.dataUrl.slice(0, 200);
        return 'color|' + bg.color;
    }

    async function applyEffectiveBackground() {
        const bg = await computeEffectiveBackground();
        const sig = signatureOf(bg);
        if (sig === currentBgSignature) return;
        currentBgSignature = sig;

        const existing = document.querySelector('[data-magenta-bg]');
        if (existing) existing.remove();
        if (currentBgURL) { URL.revokeObjectURL(currentBgURL); currentBgURL = null; }
        removeBgStyle();

        [document.documentElement, document.body].forEach(el => {
            el.style.removeProperty('background');
            el.style.removeProperty('background-color');
            el.style.removeProperty('background-image');
            el.style.removeProperty('background-attachment');
            el.style.removeProperty('background-repeat');
            el.style.removeProperty('background-size');
        });

        if (bg.type === 'gradient') {
            const grad = `linear-gradient(180deg, ${bg.c1}, ${bg.c2})`;
            [document.documentElement, document.body].forEach(el => {
                el.style.setProperty('background', grad, 'important');
                el.style.setProperty('background-attachment', 'fixed', 'important');
                el.style.setProperty('background-repeat', 'no-repeat', 'important');
                el.style.setProperty('background-size', 'cover', 'important');
            });
        } else if (bg.type === 'image_dataurl') {
            ensureBgStyle();
            const div = document.createElement('div');
            div.setAttribute('data-magenta-bg', '1');
            div.style.cssText = `position:fixed;inset:0;background-image:url('${bg.dataUrl}');background-size:cover;background-position:center;z-index:-1;pointer-events:none;`;
            document.body.appendChild(div);
        } else if (bg.type === 'image') {
            ensureBgStyle();
            currentBgURL = URL.createObjectURL(bg.blob);
            const div = document.createElement('div');
            div.setAttribute('data-magenta-bg', '1');
            div.style.cssText = `position:fixed;inset:0;background-image:url('${currentBgURL}');background-size:cover;background-position:center;z-index:-1;pointer-events:none;`;
            document.body.appendChild(div);
        } else if (bg.type === 'color' && bg.color) {
            [document.documentElement, document.body].forEach(el => {
                el.style.setProperty('background', bg.color, 'important');
                el.style.setProperty('background-attachment', 'fixed', 'important');
            });
        }
    }


    // ==================== Android Firebase REST bridge ====================
    async function firebaseRequest(path, method = 'GET', body = undefined, timeoutMs = 15000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const options = { method, signal: controller.signal, headers: {} };
            if (body !== undefined) {
                options.headers['Content-Type'] = 'application/json';
                options.body = JSON.stringify(body);
            }
            const response = await fetch(`${FIREBASE_DB_URL}/${path}.json`, options);
            if (!response.ok) throw new Error(`Firebase HTTP ${response.status}`);
            return method === 'DELETE' ? true : await response.json();
        } finally { clearTimeout(timer); }
    }
    async function fetchCosmetics(username) {
        try {
            const v = await firebaseRequest(`${DB_COSMETICS_PATH}/${encodeURIComponent(username)}`);
            return v ? sanitizeCosmetics(v) : null;
        } catch (e) { console.error('[magenta] fetchCosmetics:', e); return null; }
    }
    async function saveCosmetics(username, data) {
        try {
            await firebaseRequest(`${DB_COSMETICS_PATH}/${encodeURIComponent(username)}`, 'PATCH', data);
            return { ok: true };
        } catch (e) { console.error('[magenta] saveCosmetics:', e); return { ok: false }; }
    }
    async function fetchBackground(username) {
        try {
            const v = await firebaseRequest(`${DB_BACKGROUNDS_PATH}/${encodeURIComponent(username)}`, 'GET', undefined, 20000);
            return typeof v === 'string' ? v : '';
        } catch (e) { console.error('[magenta] fetchBackground:', e); return ''; }
    }
    async function saveBackground(username, data) {
        try {
            if (data) await firebaseRequest(`${DB_BACKGROUNDS_PATH}/${encodeURIComponent(username)}`, 'PUT', data, 35000);
            else await firebaseRequest(`${DB_BACKGROUNDS_PATH}/${encodeURIComponent(username)}`, 'DELETE', undefined, 35000);
            return true;
        } catch (e) { console.error('[magenta] saveBackground:', e); return false; }
    }
    const cosmeticsCache = new Map();
    const backgroundCache = new Map();
    function loadCosmeticsFor(username) {
        const k = username.toLowerCase();
        if (!cosmeticsCache.has(k)) cosmeticsCache.set(k, fetchCosmetics(username));
        return cosmeticsCache.get(k);
    }
    function loadBackgroundFor(username) {
        const k = username.toLowerCase();
        if (!backgroundCache.has(k)) backgroundCache.set(k, fetchBackground(username));
        return backgroundCache.get(k);
    }
    let lastCacheClear = Date.now();
    function maybeClearCosmeticsCache() {
        if (Date.now() - lastCacheClear > 60000) {
            cosmeticsCache.clear(); backgroundCache.clear(); lastCacheClear = Date.now();
        }
    }

    // ==================== Косметика: цели ====================
    function detectProfileUsername() {
        const path = window.location.pathname;
        const m = path.match(/^\/@([^\/?#]+)/);
        if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
        return null;
    }

    function findProfileHeaderNameSpans(username) {
        const spans = [];
        if (!username) return spans;
        const targetLower = '@' + username.toLowerCase();
        document.querySelectorAll('span.gKGu').forEach(sp => {
            if (sp.textContent.trim().toLowerCase() !== targetLower) return;
            let container = null;
            if (sp.previousElementSibling && sp.previousElementSibling.hasAttribute('data-user-name')) {
                container = sp.previousElementSibling;
            } else {
                let p = sp.parentElement;
                let depth = 0;
                while (p && depth < 10) {
                    if (p.hasAttribute('data-user-name')) { container = p; break; }
                    if (p.previousElementSibling && p.previousElementSibling.hasAttribute('data-user-name')) {
                        container = p.previousElementSibling; break;
                    }
                    p = p.parentElement;
                    depth++;
                }
            }
            if (container) {
                container.querySelectorAll('span.eGBn').forEach(e => spans.push(e));
            }
        });
        return spans;
    }

    function collectAllNameTargets() {
        const map = new Map();
        function addTarget(username, span) {
            if (!username || !span) return;
            const key = username.toLowerCase();
            if (!map.has(key)) map.set(key, new Set());
            map.get(key).add(span);
        }
        document.querySelectorAll('a[href^="/@"]').forEach(a => {
            const href = a.getAttribute('href') || '';
            const m = href.match(/^\/@([^\/?#]+)/);
            if (!m) return;
            let username;
            try { username = decodeURIComponent(m[1]); } catch (e) { username = m[1]; }
            a.querySelectorAll('span.eGBn').forEach(sp => addTarget(username, sp));
        });
        const currentUsername = detectProfileUsername();
        if (currentUsername) {
            findProfileHeaderNameSpans(currentUsername).forEach(sp => addTarget(currentUsername, sp));
        }
        return map;
    }

    // ==================== Верификационный бейдж ====================
    function showVerificationToast() {
        document.querySelectorAll('.magenta-verification-toast').forEach(t => t.remove());
        const toast = document.createElement('div');
        toast.className = 'magenta-verification-toast';
        toast.style.cssText = `
            position: fixed;
            bottom: 32px;
            left: 50%;
            transform: translateX(-50%);
            background: linear-gradient(135deg, #ff00aa, #cc00ff);
            color: #fff;
            padding: 14px 28px;
            border-radius: 28px;
            font-size: 15px;
            font-weight: 600;
            z-index: 2147483647;
            box-shadow: 0 12px 32px rgba(255, 0, 170, 0.5);
            opacity: 0;
            transition: opacity 0.3s;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            pointer-events: none;
        `;
        toast.textContent = 'Пользователь верифицирован — итд маджента';
        document.body.appendChild(toast);
        requestAnimationFrame(() => { toast.style.opacity = '1'; });
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    function ensureVerifiedBadge(el) {
        if (el.querySelector('.magenta-verified-badge')) return;
        const badge = document.createElement('span');
        badge.className = 'magenta-verified-badge';
        badge.textContent = '✓';
        badge.style.cssText = `
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 16px !important;
            height: 16px !important;
            border-radius: 50% !important;
            background: #ff00aa !important;
            background-image: none !important;
            background-clip: border-box !important;
            -webkit-background-clip: border-box !important;
            color: #fff !important;
            -webkit-text-fill-color: #fff !important;
            margin-left: 4px !important;
            vertical-align: middle !important;
            cursor: pointer !important;
            font-size: 11px !important;
            font-weight: bold !important;
            line-height: 1 !important;
            padding: 0 !important;
            box-sizing: border-box !important;
        `;
        badge.title = 'Пользователь верифицирован — итд маджента';
        badge.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            showVerificationToast();
        }, true);
        el.appendChild(badge);
    }

    function removeVerifiedBadge(el) {
        el.querySelectorAll('.magenta-verified-badge').forEach(b => b.remove());
    }

    function applyCosmeticsToElement(el, cosmetics) {
        if (!cosmetics) cosmetics = {};
        const key = JSON.stringify([
            cosmetics.font || '',
            cosmetics.color1 || '',
            cosmetics.color2 || '',
            !!cosmetics.magentaF,
        ]);
        if (el.__magentaAppliedKey === key) return;
        el.__magentaAppliedKey = key;

        el.style.removeProperty('font-family');
        el.style.removeProperty('background');
        el.style.removeProperty('-webkit-background-clip');
        el.style.removeProperty('background-clip');
        el.style.removeProperty('-webkit-text-fill-color');
        el.style.removeProperty('color');

        if (cosmetics.font) el.style.setProperty('font-family', cosmetics.font, 'important');

        const c1 = cosmetics.color1 || cosmetics.color2;
        const c2 = cosmetics.color2 || cosmetics.color1;
        if (c1 && c2) {
            el.style.setProperty('background', `linear-gradient(90deg, ${c1}, ${c2})`, 'important');
            el.style.setProperty('-webkit-background-clip', 'text', 'important');
            el.style.setProperty('background-clip', 'text', 'important');
            el.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
            el.style.setProperty('color', 'transparent', 'important');
        }

        if (cosmetics.magentaF) ensureVerifiedBadge(el);
        else removeVerifiedBadge(el);
    }

    function clearCosmeticsOnElement(el) {
        applyCosmeticsToElement(el, { font: '', color1: '', color2: '', magentaF: false });
    }

    async function updateAllCosmetics() {
        const map = collectAllNameTargets();
        if (map.size === 0) {
            document.querySelectorAll('span.eGBn').forEach(sp => {
                if (sp.__magentaCosmeticsDirty) {
                    clearCosmeticsOnElement(sp);
                    delete sp.__magentaCosmeticsDirty;
                }
            });
            return;
        }
        const entries = Array.from(map.entries());
        const results = await Promise.all(entries.map(([username, spans]) =>
            loadCosmeticsFor(username).catch(() => null).then(cosmetics => ({ cosmetics, spans }))
        ));
        const allTargets = new Set();
        results.forEach(({ cosmetics, spans }) => {
            const hasAny = cosmetics && (
                cosmetics.font || cosmetics.color1 || cosmetics.color2 || cosmetics.magentaF
            );
            spans.forEach(sp => {
                allTargets.add(sp);
                if (hasAny) {
                    applyCosmeticsToElement(sp, cosmetics);
                    sp.__magentaCosmeticsDirty = true;
                } else if (sp.__magentaCosmeticsDirty) {
                    clearCosmeticsOnElement(sp);
                    delete sp.__magentaCosmeticsDirty;
                }
            });
        });
        document.querySelectorAll('span.eGBn').forEach(sp => {
            if (sp.__magentaCosmeticsDirty && !allTargets.has(sp)) {
                clearCosmeticsOnElement(sp);
                delete sp.__magentaCosmeticsDirty;
            }
        });
    }

    // ==================== Шрифты ====================
    function loadGoogleFonts() {
        if (document.querySelector('[data-magenta-fonts]')) return;
        const link = document.createElement('link');
        link.setAttribute('data-magenta-fonts', '1');
        link.rel = 'stylesheet';
        link.href = FONTS_CDN;
        document.head.appendChild(link);
    }

    // ==================== UI helpers ====================
    function makeDivider() {
        const d = document.createElement('hr');
        d.style.cssText = 'border:none;border-top:1px solid #e0e0e0;margin:16px 0;';
        return d;
    }
    function makeStyledBtn(text, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'POns erJs fR4N';
        b.textContent = text;
        b.style.setProperty('color', 'rgb(65, 105, 225)', 'important');
        b.style.setProperty('background-color', 'rgb(255, 255, 255)', 'important');
        b.style.cursor = 'pointer';
        b.addEventListener('click', onClick);
        return b;
    }
    function makeSmallBtn(text, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.style.cssText = 'padding:6px 12px;border:1px solid #ddd;background:#fff;color:#333;border-radius:8px;cursor:pointer;font-size:13px;';
        b.addEventListener('click', onClick);
        return b;
    }
    function makeLabel(text) {
        const l = document.createElement('label');
        l.textContent = text;
        l.style.cssText = 'display:block;margin-bottom:8px;font-size:14px;color:#444;font-weight:500;';
        return l;
    }
    function makeSublabel(text) {
        const l = document.createElement('div');
        l.textContent = text;
        l.style.cssText = 'font-size:13px;color:#666;margin:10px 0 6px 0;';
        return l;
    }

    function createColorPicker(initialColor, onChange) {
        let currentColor = initialColor || '';
        const wrap = document.createElement('div');

        const palette = document.createElement('div');
        palette.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;';
        PRESET_COLORS.forEach(c => {
            const sw = document.createElement('button');
            sw.type = 'button';
            sw.dataset.color = c;
            const borderColor = c === currentColor ? '#333' : '#d0d0d0';
            sw.style.cssText = `width:26px;height:26px;border-radius:50%;border:2px solid ${borderColor};background:${c};cursor:pointer;box-sizing:border-box;`;
            sw.addEventListener('click', () => {
                currentColor = c; hexInput.value = c;
                updateBorders(); onChange(c);
            });
            palette.appendChild(sw);
        });

        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;';
        const lbl = document.createElement('span');
        lbl.textContent = 'HEX:';
        lbl.style.cssText = 'font-size:13px;color:#444;';
        const hexInput = document.createElement('input');
        hexInput.type = 'text';
        hexInput.value = currentColor;
        hexInput.style.cssText = 'flex:1;padding:6px 10px;border:1px solid #ddd;border-radius:8px;font-family:monospace;font-size:13px;color:#222;background:#fff;';
        hexInput.addEventListener('input', () => {
            const v = hexInput.value.trim();
            if (HEX_RE.test(v)) { currentColor = v; updateBorders(); onChange(v); }
            else if (v === '') { currentColor = ''; updateBorders(); onChange(''); }
        });
        row.appendChild(lbl); row.appendChild(hexInput);
        wrap.appendChild(palette); wrap.appendChild(row);

        function updateBorders() {
            palette.querySelectorAll('button').forEach(b => {
                b.style.border = b.dataset.color === currentColor
                    ? '2px solid #333'
                    : '2px solid #d0d0d0';
            });
        }

        return {
            element: wrap,
            setColor: (c) => {
                currentColor = c || '';
                hexInput.value = currentColor;
                updateBorders();
            },
            getColor: () => currentColor,
        };
    }

    // ==================== Сжатие картинки ====================
    function drawToCanvas(img, w, h, quality) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        return canvas.toDataURL('image/jpeg', quality);
    }

    function compressImage(file, maxBase64Bytes) {
        maxBase64Bytes = maxBase64Bytes || BG_MAX_BYTES;
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = e => {
                const img = new Image();
                img.onload = () => {
                    let w = img.width, h = img.height;
                    const maxDim = 1280;
                    if (w > maxDim || h > maxDim) {
                        const r = Math.min(maxDim / w, maxDim / h);
                        w = Math.round(w * r);
                        h = Math.round(h * r);
                    }
                    let dataUrl = '';
                    for (let q = 0.85; q >= 0.3; q -= 0.1) {
                        dataUrl = drawToCanvas(img, w, h, q);
                        if (dataUrl.length <= maxBase64Bytes) { resolve(dataUrl); return; }
                    }
                    while (w > 320 && dataUrl.length > maxBase64Bytes) {
                        w = Math.round(w * 0.75);
                        h = Math.round(h * 0.75);
                        dataUrl = drawToCanvas(img, w, h, 0.7);
                    }
                    if (dataUrl.length <= maxBase64Bytes) resolve(dataUrl);
                    else reject(new Error('Image too large even after compression'));
                };
                img.onerror = () => reject(new Error('Image load failed'));
                img.src = e.target.result;
            };
            reader.onerror = () => reject(new Error('File read failed'));
            reader.readAsDataURL(file);
        });
    }

    // ==================== Модалка ====================
    let __modalOpening = false;

    async function openSettingsModal() {
        if (__modalOpening || document.querySelector('[data-magenta-modal]')) return;
        __modalOpening = true;
        try {
            loadGoogleFonts();
            const profileUsername = detectProfileUsername();
            let initialCosmetics = sanitizeCosmetics(null);
            let initialBgImageDataUrl = '';
            if (profileUsername) {
                const c = await loadCosmeticsFor(profileUsername).catch(() => null);
                if (c) initialCosmetics = { ...initialCosmetics, ...c };
                if (initialCosmetics.hasBgImage) {
                    initialBgImageDataUrl = await loadBackgroundFor(profileUsername).catch(() => '');
                }
            }
            buildModal(profileUsername, initialCosmetics, initialBgImageDataUrl);
        } finally {
            __modalOpening = false;
        }
    }

    function buildModal(profileUsername, initialCosmetics, initialBgImageDataUrl) {
        let pendingColor   = getStoredColor();
        let pendingBgMode  = localStorage.getItem(KEY_BG_MODE) || 'color';
        let pendingBgColor = localStorage.getItem(KEY_BG_COLOR) || '#ffffff';
        let pendingBgFile  = null;
        let pendingFileURL = null;
        let existingFileURL = null;

        const pendingCosmetics = {
            font: initialCosmetics.font || '',
            color1: initialCosmetics.color1 || DEFAULT_NAME_COLOR_1,
            color2: initialCosmetics.color2 || DEFAULT_NAME_COLOR_2,
            bgColor1: initialCosmetics.bgColor1 || '',
            bgColor2: initialCosmetics.bgColor2 || '',
        };

        const overlay = document.createElement('div');
        overlay.setAttribute('data-magenta-modal', '1');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:2147483647;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px);';

        const modal = document.createElement('div');
        modal.style.cssText = 'background:#fff;border-radius:16px;padding:24px;min-width:460px;max-width:620px;max-height:85vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,0.4);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#222;';

        const title = document.createElement('h2');
        title.textContent = 'Настройки мода';
        title.style.cssText = 'margin:0 0 20px 0;font-size:20px;color:#222;font-weight:600;';
        modal.appendChild(title);

        const tabsBar = document.createElement('div');
        tabsBar.style.cssText = 'display:flex;gap:4px;margin-bottom:16px;border-bottom:2px solid #e0e0e0;';
        const tabLocal = document.createElement('button');
        tabLocal.type = 'button';
        tabLocal.textContent = 'Локальный интерфейс';
        tabLocal.style.cssText = 'padding:10px 16px;border:none;background:transparent;cursor:pointer;font-size:14px;color:#666;border-bottom:2px solid transparent;margin-bottom:-2px;font-weight:500;';
        const tabCosm = document.createElement('button');
        tabCosm.type = 'button';
        tabCosm.textContent = 'Косметика профиля';
        tabCosm.style.cssText = tabLocal.style.cssText;
        tabsBar.appendChild(tabLocal);
        tabsBar.appendChild(tabCosm);
        modal.appendChild(tabsBar);

        const tabLocalContent = document.createElement('div');
        const tabCosmContent = document.createElement('div');
        tabCosmContent.style.display = 'none';
        modal.appendChild(tabLocalContent);
        modal.appendChild(tabCosmContent);

        function setActiveTab(name) {
            if (name === 'local') {
                tabLocal.style.color = '#222'; tabLocal.style.borderBottomColor = '#222';
                tabCosm.style.color = '#666'; tabCosm.style.borderBottomColor = 'transparent';
                tabLocalContent.style.display = 'block'; tabCosmContent.style.display = 'none';
            } else {
                tabCosm.style.color = '#222'; tabCosm.style.borderBottomColor = '#222';
                tabLocal.style.color = '#666'; tabLocal.style.borderBottomColor = 'transparent';
                tabLocalContent.style.display = 'none'; tabCosmContent.style.display = 'block';
            }
        }
        tabLocal.addEventListener('click', () => setActiveTab('local'));
        tabCosm.addEventListener('click', () => setActiveTab('cosmetics'));

        buildLocalTab(tabLocalContent, {
            getColor: () => pendingColor,
            setColor: c => { pendingColor = c; },
            getBgMode: () => pendingBgMode,
            setBgMode: m => { pendingBgMode = m; },
            getBgColor: () => pendingBgColor,
            setBgColor: c => { pendingBgColor = c; },
            getFileURL: () => pendingFileURL,
            setFile: f => {
                if (pendingFileURL) { URL.revokeObjectURL(pendingFileURL); pendingFileURL = null; }
                pendingBgFile = f;
                if (f) pendingFileURL = URL.createObjectURL(f);
            },
            getExistingFileURL: () => existingFileURL,
            setExistingFileURL: v => { existingFileURL = v; },
            getFile: () => pendingBgFile,
            onSave: async () => {
                if (pendingBgMode === 'image' && !pendingBgFile) {
                    try {
                        const data = await loadFile(IDB_FILE_KEY);
                        if (!data || data.type !== 'image') {
                            pendingBgMode = 'color';
                            try { localStorage.setItem(KEY_BG_MODE, 'color'); } catch (e) {}
                        }
                    } catch (e) {
                        pendingBgMode = 'color';
                        try { localStorage.setItem(KEY_BG_MODE, 'color'); } catch (e) {}
                    }
                }
                try { localStorage.setItem(KEY_SYS_COLOR, pendingColor); } catch (e) {}
                try {
                    localStorage.setItem(KEY_BG_MODE, pendingBgMode);
                    localStorage.setItem(KEY_BG_COLOR, pendingBgColor);
                } catch (e) {}
                if (pendingBgMode === 'color') {
                    try { await deleteFile(IDB_FILE_KEY); } catch (e) {}
                } else if (pendingBgMode === 'image' && pendingBgFile) {
                    try { await saveFile(IDB_FILE_KEY, { blob: pendingBgFile, type: 'image' }); }
                    catch (e) { console.error(e); }
                }
                applySystemColorFull(pendingColor);
                await applyEffectiveBackground();
            },
            onClose: () => closeModal()
        });

        buildCosmeticsTab(
            tabCosmContent,
            profileUsername,
            pendingCosmetics,
            initialCosmetics,
            initialBgImageDataUrl,
            {
                onSave: async (payload) => {
                    if (!profileUsername) return { ok: false };
                    const saveResult = await saveCosmetics(profileUsername, payload.cosmetics);
                    if (!saveResult.ok) return { ok: false };
                    if (payload.uploadImage !== undefined) {
                        const ok = await saveBackground(profileUsername, payload.uploadImage);
                        if (!ok) return { ok: false };
                    }
                    cosmeticsCache.set(profileUsername.toLowerCase(), Promise.resolve(sanitizeCosmetics(payload.cosmetics)));
                    backgroundCache.delete(profileUsername.toLowerCase());
                    updateAllCosmetics().catch(e => console.error(e));
                    applyEffectiveBackground().catch(e => console.error(e));
                    return { ok: true };
                },
                onClose: () => closeModal()
            }
        );

        function closeModal() {
            overlay.remove();
            document.body.style.overflow = prevOverflow;
            document.removeEventListener('keydown', escHandler);
            if (pendingFileURL) { URL.revokeObjectURL(pendingFileURL); pendingFileURL = null; }
            if (existingFileURL) { URL.revokeObjectURL(existingFileURL); existingFileURL = null; }
        }
        const prevOverflow = document.body.style.overflow;
        const escHandler = e => { if (e.key === 'Escape') closeModal(); };
        document.addEventListener('keydown', escHandler);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        document.body.style.overflow = 'hidden';
        overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

        setActiveTab('local');
    }

    function buildLocalTab(container, ctx) {
        container.appendChild(makeLabel('Изменить системный цвет (лайки, уведомления и т.д.)'));
        container.appendChild(createColorPicker(ctx.getColor(), c => ctx.setColor(c)).element);
        container.appendChild(makeDivider());

        container.appendChild(makeLabel('Фон приложения'));

        const radioRow = document.createElement('div');
        radioRow.style.cssText = 'display:flex;gap:16px;margin-bottom:14px;flex-wrap:wrap;';
        const radios = {};
        [['color', 'Сплошной цвет'], ['image', 'Картинка']].forEach(([v, text]) => {
            const lb = document.createElement('label');
            lb.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;font-size:14px;color:#333;';
            const r = document.createElement('input');
            r.type = 'radio'; r.name = 'magenta_bg_mode'; r.value = v;
            r.checked = ctx.getBgMode() === v;
            r.addEventListener('change', () => {
                if (r.checked) {
                    if (ctx.getBgMode() !== v) ctx.setFile(null);
                    ctx.setBgMode(v);
                    updateModeUI();
                }
            });
            radios[v] = r;
            lb.appendChild(r); lb.appendChild(document.createTextNode(text));
            radioRow.appendChild(lb);
        });
        container.appendChild(radioRow);

        const colorSection = document.createElement('div');
        colorSection.appendChild(createColorPicker(ctx.getBgColor(), c => ctx.setBgColor(c)).element);
        container.appendChild(colorSection);

        const imageSection = document.createElement('div');
        imageSection.style.cssText = 'display:none;';
        const imageRow = document.createElement('div');
        imageRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:8px;';
        const imageInput = document.createElement('input');
        imageInput.type = 'file';
        imageInput.accept = 'image/png,image/jpeg,image/*';
        imageInput.style.cssText = 'flex:1;font-size:14px;color:#222;';
        imageInput.addEventListener('change', () => {
            const f = imageInput.files[0];
            if (f) { ctx.setFile(f); refreshPreview(); }
        });
        imageRow.appendChild(imageInput);
        imageRow.appendChild(makeSmallBtn('Сбросить', () => {
            ctx.setFile(null);
            ctx.setBgMode('color');
            radios.color.checked = true;
            updateModeUI();
        }));
        imageSection.appendChild(imageRow);
        container.appendChild(imageSection);

        const preview = document.createElement('div');
        preview.style.cssText = 'margin-top:8px;border-radius:8px;overflow:hidden;background:#f0f0f0;';
        container.appendChild(preview);
        container.appendChild(makeDivider());

        const btnRow = document.createElement('div');
        btnRow.style.cssText = 'display:flex;gap:12px;justify-content:flex-end;align-items:center;';
        const status = document.createElement('span');
        status.style.cssText = 'font-size:13px;color:#28a745;opacity:0;transition:opacity 0.3s;margin-right:auto;';
        btnRow.appendChild(status);
        btnRow.appendChild(makeStyledBtn('Отмена', () => ctx.onClose()));
        btnRow.appendChild(makeStyledBtn('Сохранить', async () => {
            await ctx.onSave();
            const curMode = ctx.getBgMode();
            if (radios[curMode] && !radios[curMode].checked) {
                radios[curMode].checked = true;
                updateModeUI();
            }
            status.textContent = 'Сохранено ✓';
            status.style.opacity = '1';
            setTimeout(() => { status.style.opacity = '0'; }, 2000);
        }));
        container.appendChild(btnRow);

        function updateModeUI() {
            colorSection.style.display = ctx.getBgMode() === 'color' ? 'block' : 'none';
            imageSection.style.display = ctx.getBgMode() === 'image' ? 'block' : 'none';
            refreshPreview();
        }

        async function refreshPreview() {
            preview.innerHTML = '';
            preview.style.minHeight = ctx.getBgMode() === 'color' ? '0' : '120px';
            if (ctx.getBgMode() === 'color') return;
            let url = ctx.getFileURL();
            if (!url) {
                try {
                    const data = await loadFile(IDB_FILE_KEY);
                    if (data && data.blob && data.type === 'image') {
                        const old = ctx.getExistingFileURL();
                        if (old) URL.revokeObjectURL(old);
                        const newUrl = URL.createObjectURL(data.blob);
                        ctx.setExistingFileURL(newUrl);
                        url = newUrl;
                    }
                } catch (e) { console.error(e); }
            }
            if (!url) {
                preview.innerHTML = '<div style="padding:20px;text-align:center;color:#999;font-size:13px;">Файл не выбран</div>';
                return;
            }
            const img = document.createElement('img');
            img.src = url;
            img.style.cssText = 'width:100%;max-height:200px;object-fit:cover;display:block;';
            preview.appendChild(img);
        }
        updateModeUI();
    }

    function buildCosmeticsTab(container, username, pendingCosmetics, initialCosmetics, initialBgImageDataUrl, ctx) {
        if (!username) {
            const msg = document.createElement('div');
            msg.style.cssText = 'padding:60px 20px;text-align:center;color:#999;font-size:14px;line-height:1.6;';
            msg.innerHTML = 'Откройте страницу своего профиля<br>(<b>итд.com/@ваш_ник</b>),<br>чтобы настроить косметику';
            container.appendChild(msg);
            return;
        }

        const info = document.createElement('div');
        info.innerHTML = `Настройка для профиля <b>@${username}</b>`;
        info.style.cssText = 'margin-bottom:16px;font-size:14px;color:#666;';
        container.appendChild(info);
        container.appendChild(makeDivider());

        // ---- Шрифт ----
        container.appendChild(makeLabel('Шрифт имени'));
        const fontSelect = document.createElement('select');
        fontSelect.style.cssText = 'width:100%;padding:8px;border:1px solid #ddd;border-radius:8px;font-size:14px;margin-bottom:16px;color:#222;background:#fff;';
        FONTS.forEach(f => {
            const opt = document.createElement('option');
            opt.value = f.value;
            opt.textContent = f.name;
            opt.style.color = '#222';
            opt.style.background = '#fff';
            if (f.value === pendingCosmetics.font) opt.selected = true;
            fontSelect.appendChild(opt);
        });
        fontSelect.addEventListener('change', () => {
            pendingCosmetics.font = fontSelect.value;
            updatePreview();
        });
        container.appendChild(fontSelect);
        container.appendChild(makeDivider());

        // ---- Градиент имени ----
        container.appendChild(makeLabel('Градиент имени (слева направо)'));
        container.appendChild(makeSublabel('Цвет 1'));
        const nameColor1Picker = createColorPicker(pendingCosmetics.color1, c => {
            pendingCosmetics.color1 = c; updatePreview();
        });
        container.appendChild(nameColor1Picker.element);
        container.appendChild(makeSublabel('Цвет 2'));
        const nameColor2Picker = createColorPicker(pendingCosmetics.color2, c => {
            pendingCosmetics.color2 = c; updatePreview();
        });
        container.appendChild(nameColor2Picker.element);
        container.appendChild(makeDivider());

        // ---- Фон профиля ----
        container.appendChild(makeLabel('Фон профиля'));

        // State for bg mode
        let bgMode = 'none';
        if (initialCosmetics.hasBgImage) bgMode = 'image';
        else if (initialCosmetics.bgColor1 || initialCosmetics.bgColor2) bgMode = 'gradient';

        let newImageDataUrl = null;
        let newImageFile = null;
        let removeExistingImage = false;
        const hadImage = Boolean(initialCosmetics.hasBgImage);

        // Rate limit
        const lastUpload = initialCosmetics.bgImageUploadedAt || 0;
        const isRateLimited = lastUpload > 0 && (Date.now() - lastUpload) < BG_COOLDOWN_MS;
        const rateLimitRemaining = isRateLimited ? BG_COOLDOWN_MS - (Date.now() - lastUpload) : 0;

        // Mode radios
        const bgModeRow = document.createElement('div');
        bgModeRow.style.cssText = 'display:flex;gap:16px;margin-bottom:10px;flex-wrap:wrap;';
        const bgRadios = {};
        [['none', 'Не использовать'], ['gradient', 'Градиент'], ['image', 'Картинка']].forEach(([v, text]) => {
            const lb = document.createElement('label');
            lb.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;font-size:14px;color:#333;';
            const r = document.createElement('input');
            r.type = 'radio'; r.name = 'magenta_bg_prof_mode'; r.value = v;
            r.checked = bgMode === v;
            r.addEventListener('change', () => {
                if (r.checked) {
                    bgMode = v;
                    updateBgModeUI();
                }
            });
            bgRadios[v] = r;
            lb.appendChild(r); lb.appendChild(document.createTextNode(text));
            bgModeRow.appendChild(lb);
        });
        container.appendChild(bgModeRow);

        // Gradient section
        const gradSection = document.createElement('div');
        gradSection.appendChild(makeSublabel('Цвет 1'));
        const bgColor1Picker = createColorPicker(pendingCosmetics.bgColor1 || DEFAULT_NAME_COLOR_1, c => {
            pendingCosmetics.bgColor1 = c; updatePreview();
        });
        gradSection.appendChild(bgColor1Picker.element);
        gradSection.appendChild(makeSublabel('Цвет 2'));
        const bgColor2Picker = createColorPicker(pendingCosmetics.bgColor2 || DEFAULT_NAME_COLOR_2, c => {
            pendingCosmetics.bgColor2 = c; updatePreview();
        });
        gradSection.appendChild(bgColor2Picker.element);
        container.appendChild(gradSection);

        // Image section
        const imgSection = document.createElement('div');
        const imgRow = document.createElement('div');
        imgRow.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:8px;';

        const imgInput = document.createElement('input');
        imgInput.type = 'file';
        imgInput.accept = 'image/png,image/jpeg,image/webp,image/*';
        imgInput.style.cssText = 'flex:1;font-size:14px;color:#222;';
        if (isRateLimited) imgInput.disabled = true;

        imgInput.addEventListener('change', async () => {
            const f = imgInput.files[0];
            if (!f) return;
            try {
                // Show "loading" state
                const statusMsg = document.createElement('div');
                statusMsg.textContent = 'Сжатие изображения…';
                statusMsg.style.cssText = 'font-size:12px;color:#666;margin-top:6px;';
                imgSection.appendChild(statusMsg);
                const compressed = await compressImage(f);
                statusMsg.remove();
                newImageDataUrl = compressed;
                newImageFile = f;
                removeExistingImage = false;
                refreshImagePreview();
                updatePreview();
            } catch (e) {
                console.error('[magenta] compress:', e);
                alert('Не удалось сжать изображение: ' + e.message);
            }
        });
        imgRow.appendChild(imgInput);

        const removeImgBtn = makeSmallBtn('Убрать картинку', () => {
            newImageDataUrl = null;
            newImageFile = null;
            removeExistingImage = true;
            refreshImagePreview();
            updatePreview();
        });
        imgRow.appendChild(removeImgBtn);
        imgSection.appendChild(imgRow);

        if (isRateLimited) {
            const msg = document.createElement('div');
            const hours = Math.floor(rateLimitRemaining / 3600000);
            const minutes = Math.floor((rateLimitRemaining % 3600000) / 60000);
            msg.textContent = `Следующая загрузка возможна через ${hours}ч ${minutes}м (лимит: 1 раз в сутки)`;
            msg.style.cssText = 'font-size:12px;color:#dc3545;margin-top:6px;';
            imgSection.appendChild(msg);
        }

        const imgPreview = document.createElement('div');
        imgPreview.style.cssText = 'margin-top:8px;border-radius:8px;overflow:hidden;background:#f0f0f0;min-height:0;';
        imgSection.appendChild(imgPreview);

        container.appendChild(imgSection);
        container.appendChild(makeDivider());

        // ---- Превью косметики ----
        container.appendChild(makeLabel('Предпросмотр'));
        const previewBox = document.createElement('div');
        previewBox.style.cssText = 'padding:32px 24px;border-radius:8px;text-align:center;min-height:140px;display:flex;align-items:center;justify-content:center;transition:background 0.2s;background-size:cover;background-position:center;';

        const headerSpans = findProfileHeaderNameSpans(username);
        let displayName = username;
        if (headerSpans.length > 0) {
            displayName = headerSpans.map(s => s.textContent).join('').trim() || username;
        } else {
            const any = document.querySelector('span.eGBn');
            if (any) displayName = any.textContent.trim() || username;
        }

        const previewSpan = document.createElement('span');
        previewSpan.textContent = displayName;
        previewSpan.style.cssText = 'font-size:28px;font-weight:600;color:#222;display:inline-flex;align-items:center;';
        previewBox.appendChild(previewSpan);
        container.appendChild(previewBox);

        // If magentaF true, show badge in preview too
        if (initialCosmetics.magentaF) {
            ensureVerifiedBadge(previewSpan);
        }

        function refreshImagePreview() {
            imgPreview.innerHTML = '';
            const showUrl = newImageDataUrl || (removeExistingImage ? null : (hadImage ? initialBgImageDataUrl : null));
            if (showUrl) {
                const img = document.createElement('img');
                img.src = showUrl;
                img.style.cssText = 'width:100%;max-height:180px;object-fit:cover;display:block;';
                imgPreview.appendChild(img);
            } else {
                imgPreview.innerHTML = '<div style="padding:16px;text-align:center;color:#999;font-size:13px;">Картинка не выбрана</div>';
            }
        }

        function updateBgModeUI() {
            gradSection.style.display = bgMode === 'gradient' ? 'block' : 'none';
            imgSection.style.display = bgMode === 'image' ? 'block' : 'none';
            updatePreview();
        }

        function updatePreview() {
            // Background
            if (bgMode === 'gradient' && pendingCosmetics.bgColor1 && pendingCosmetics.bgColor2) {
                previewBox.style.backgroundImage = 'none';
                previewBox.style.background = `linear-gradient(180deg, ${pendingCosmetics.bgColor1}, ${pendingCosmetics.bgColor2})`;
            } else if (bgMode === 'image') {
                const url = newImageDataUrl || (removeExistingImage ? null : (hadImage ? initialBgImageDataUrl : null));
                if (url) {
                    previewBox.style.background = 'transparent';
                    previewBox.style.backgroundImage = `url('${url}')`;
                    previewBox.style.backgroundSize = 'cover';
                    previewBox.style.backgroundPosition = 'center';
                } else {
                    previewBox.style.background = '#e8e8e8';
                    previewBox.style.backgroundImage = 'none';
                }
            } else {
                previewBox.style.background = '#f5f5f5';
                previewBox.style.backgroundImage = 'none';
            }
            // Name
            applyCosmeticsToElement(previewSpan, pendingCosmetics);
        }

        refreshImagePreview();
        updateBgModeUI();

        container.appendChild(makeDivider());

        const btnRow = document.createElement('div');
        btnRow.style.cssText = 'display:flex;gap:12px;justify-content:flex-end;align-items:center;';
        const status = document.createElement('span');
        status.style.cssText = 'font-size:13px;color:#28a745;opacity:0;transition:opacity 0.3s;margin-right:auto;';
        btnRow.appendChild(status);

        btnRow.appendChild(makeStyledBtn('Отмена', () => ctx.onClose()));
        btnRow.appendChild(makeStyledBtn('Сохранить', async () => {
            // Determine what needs to happen with image
            const wantImage = bgMode === 'image' && (
                newImageDataUrl !== null || (!removeExistingImage && hadImage)
            );
            const needUploadImage = bgMode === 'image' && newImageDataUrl !== null;
            const needDeleteImage = hadImage && !wantImage;

            // Rate limit check on upload
            if (needUploadImage && isRateLimited) {
                status.textContent = 'Нельзя загрузить сейчас — лимит';
                status.style.color = '#dc3545';
                status.style.opacity = '1';
                setTimeout(() => { status.style.opacity = '0'; }, 3000);
                return;
            }

            // Build payload for PATCH
            const cosmeticsPayload = {
                font: pendingCosmetics.font || '',
                color1: bgMode !== 'image' ? '' : '',  // unused
                color2: '',
                bgColor1: bgMode === 'gradient' ? (pendingCosmetics.bgColor1 || '') : '',
                bgColor2: bgMode === 'gradient' ? (pendingCosmetics.bgColor2 || '') : '',
                hasBgImage: wantImage,
            };
            // Name colors — save only valid hex (already validated by picker's HEX_RE)
            cosmeticsPayload.color1 = HEX_RE.test(pendingCosmetics.color1 || '') ? pendingCosmetics.color1 : '';
            cosmeticsPayload.color2 = HEX_RE.test(pendingCosmetics.color2 || '') ? pendingCosmetics.color2 : '';
            if (needUploadImage) {
                cosmeticsPayload.bgImageUploadedAt = Date.now();
            }

            const savePayload = { cosmetics: cosmeticsPayload };
            if (needUploadImage) savePayload.uploadImage = newImageDataUrl;
            else if (needDeleteImage) savePayload.uploadImage = '';

            status.textContent = 'Сохранение…';
            status.style.color = '#666';
            status.style.opacity = '1';

            const result = await ctx.onSave(savePayload);
            if (result.ok) {
                status.textContent = 'Сохранено ✓';
                status.style.color = '#28a745';
            } else {
                status.textContent = 'Ошибка сохранения';
                status.style.color = '#dc3545';
            }
            status.style.opacity = '1';
            setTimeout(() => { status.style.opacity = '0'; }, 2500);
        }));
        container.appendChild(btnRow);
    }

    function tryInject() {
        document.querySelectorAll('div.J9Kt button.POns.erJs.fR4N').forEach(btn => {
            if (btn.textContent.trim() !== 'Редактировать') return;
            const parent = btn.parentElement;
            if (!parent) return;
            if (btn.nextElementSibling && btn.nextElementSibling.classList.contains('mod-settings-btn')) return;
            const newBtn = btn.cloneNode(true);
            newBtn.textContent = 'Настройки мода';
            newBtn.classList.add('mod-settings-btn');
            newBtn.addEventListener('click', e => {
                e.preventDefault(); e.stopPropagation();
                openSettingsModal().catch(err => console.error('[magenta]', err));
            }, true);
            parent.insertBefore(newBtn, btn.nextSibling);
        });
    }

    function bootstrap() {
        if (!document.body) return;

        loadGoogleFonts();
        applyStoredColorIncremental();
        applyEffectiveBackground().catch(e => console.error(e));
        tryInject();

        ensureBridge().catch(e => console.error('[magenta] bridge init:', e));
        updateAllCosmetics().catch(e => console.error(e));

        (function(history) {
            const oPush = history.pushState;
            const oRepl = history.replaceState;
            const after = () => {
                setTimeout(() => { applyStoredColorIncremental(); tryInject(); applyEffectiveBackground().catch(e => console.error(e)); updateAllCosmetics().catch(e => console.error(e)); }, 100);
                setTimeout(() => { applyStoredColorIncremental(); tryInject(); applyEffectiveBackground().catch(e => console.error(e)); updateAllCosmetics().catch(e => console.error(e)); }, 600);
            };
            history.pushState = function() { oPush.apply(this, arguments); after(); };
            history.replaceState = function() { oRepl.apply(this, arguments); after(); };
        })(window.history);

        let t1 = null;
        new MutationObserver(() => {
            clearTimeout(t1);
            t1 = setTimeout(() => {
                tryInject();
                updateAllCosmetics().catch(e => console.error(e));
            }, 200);
        }).observe(document.body, { childList: true, subtree: true });

        let t2 = null;
        new MutationObserver(muts => {
            clearTimeout(t2);
            t2 = setTimeout(() => {
                const c = getStoredColor();
                if (c.toLowerCase() === SYSTEM_COLOR_DEFAULT.toLowerCase()) return;
                const fresh = new Set();
                muts.forEach(m => m.addedNodes.forEach(n => {
                    if (n.nodeType === 1) {
                        fresh.add(n);
                        if (n.querySelectorAll) n.querySelectorAll('*').forEach(el => fresh.add(el));
                    }
                }));
                fresh.forEach(el => overrideElement(el, c));
            }, 250);
        }).observe(document.body, { childList: true, subtree: true });

        setInterval(() => {
            maybeClearCosmeticsCache();
            applyStoredColorIncremental();
            applyEffectiveBackground().catch(e => console.error(e));
            tryInject();
            updateAllCosmetics().catch(e => console.error(e));
        }, 1000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
    } else {
        bootstrap();
    }
})();
