/**
 * LovePlan 全站公共底座 (common.js)
 * 提供：HTML转义、本地日期/相对时间、UTF-8 Base64、iOS兼容复制、
 *      防连点Toast、图片压缩、GitHub Contents API (409重试 + ETag缓存) 及全站积分经济引擎。
 */
(function (global) {
    'use strict';

    const REPO_OWNER = '878481881-jpg';
    const REPO_NAME = 'loveplan';
    const TOKEN_KEY = 'loveGacha_githubToken';
    const IDENTITY_KEY = 'loveGacha_myIdentity';
    const ETAG_CACHE_PREFIX = 'lp_etag_v1:';
    const WALLET_CACHE_PREFIX = 'lp_wallet_cache_v1:';
    const INDEX_DIRTY_KEY = 'lp_index_dirty_at';

    const toastTimers = typeof WeakMap !== 'undefined' ? new WeakMap() : new Map();
    let uploadLockCount = 0;

    function hasOtherBlockingOverlay() {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return false;
        const waitEl = document.getElementById('waitingModal');
        const checkInEl = document.getElementById('autoCheckInLoadingOverlay');
        return Boolean(
            (waitEl && waitEl.classList && !waitEl.classList.contains('hidden')) ||
            (checkInEl && checkInEl.classList && !checkInEl.classList.contains('hidden'))
        );
    }

    function ensureUploadModal() {
        if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return null;
        let modal = document.getElementById('lpUploadModal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'lpUploadModal';
        modal.className = 'lp-upload-overlay lp-hidden';
        modal.setAttribute('role', 'alertdialog');
        modal.setAttribute('aria-busy', 'true');
        modal.setAttribute('aria-live', 'polite');
        modal.innerHTML =
            '<div class="lp-upload-card">' +
                '<div class="lp-upload-spinner-wrap">' +
                    '<div class="lp-upload-spinner"></div>' +
                    '<span class="lp-upload-icon">☁️</span>' +
                '</div>' +
                '<p id="lpUploadTitle" class="lp-upload-title">正在上传同步到云端...</p>' +
                '<p id="lpUploadSub" class="lp-upload-sub">请稍候，请勿重复点击~</p>' +
                '<div id="lpUploadProgressWrap" class="lp-upload-progress-wrap lp-hidden">' +
                    '<div class="lp-upload-progress-track">' +
                        '<div id="lpUploadProgressBar" class="lp-upload-progress-bar"></div>' +
                    '</div>' +
                    '<div id="lpUploadProgressText" class="lp-upload-progress-text">0%</div>' +
                '</div>' +
            '</div>';
        document.body.appendChild(modal);
        return modal;
    }

    function showUploading(text = '正在上传同步到云端...', sub = '请稍候，请勿重复点击~') {
        uploadLockCount++;
        if (typeof document === 'undefined') return;
        const modal = ensureUploadModal();
        if (!modal) return;
        const titleEl = document.getElementById('lpUploadTitle');
        const subEl = document.getElementById('lpUploadSub');
        const progWrap = document.getElementById('lpUploadProgressWrap');
        if (titleEl && text) titleEl.innerText = String(text);
        if (subEl && sub) subEl.innerText = String(sub);
        if (progWrap && progWrap.classList) progWrap.classList.add('lp-hidden');
        if (!hasOtherBlockingOverlay() && modal.classList) {
            modal.classList.remove('lp-hidden');
        }
    }

    function updateUploading(text, sub, progressPct) {
        if (typeof document === 'undefined') return;
        const modal = ensureUploadModal();
        if (!modal) return;
        const titleEl = document.getElementById('lpUploadTitle');
        const subEl = document.getElementById('lpUploadSub');
        const progWrap = document.getElementById('lpUploadProgressWrap');
        const progBar = document.getElementById('lpUploadProgressBar');
        const progTxt = document.getElementById('lpUploadProgressText');
        if (titleEl && text !== undefined && text !== null) titleEl.innerText = String(text);
        if (subEl && sub !== undefined && sub !== null) subEl.innerText = String(sub);
        if (typeof progressPct === 'number' && !Number.isNaN(progressPct)) {
            const pct = Math.max(0, Math.min(100, Math.round(progressPct)));
            if (progWrap && progWrap.classList) progWrap.classList.remove('lp-hidden');
            if (progBar && progBar.style) progBar.style.width = `${pct}%`;
            if (progTxt) progTxt.innerText = `${pct}%`;
        }
    }

    function hideUploading() {
        uploadLockCount = Math.max(0, uploadLockCount - 1);
        if (uploadLockCount > 0 || typeof document === 'undefined') return;
        const modal = document.getElementById('lpUploadModal');
        const progWrap = document.getElementById('lpUploadProgressWrap');
        const progBar = document.getElementById('lpUploadProgressBar');
        if (modal && modal.classList) modal.classList.add('lp-hidden');
        if (progWrap && progWrap.classList) progWrap.classList.add('lp-hidden');
        if (progBar && progBar.style) progBar.style.width = '0%';
    }

    async function withUploading(text, asyncFn, sub) {
        showUploading(text, sub);
        try {
            return await asyncFn();
        } finally {
            hideUploading();
        }
    }

    async function withRefreshing(asyncFn, title = '正在刷新...') {
        showUploading(title, '正在同步云端最新内容，请稍候~');
        const iconEl = typeof document !== 'undefined' ? document.querySelector('#lpUploadModal .lp-upload-icon') : null;
        if (iconEl) iconEl.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fb7185" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>';
        try {
            return await asyncFn();
        } finally {
            if (iconEl) iconEl.textContent = '☁️';
            hideUploading();
        }
    }

    function isUploading() {
        return uploadLockCount > 0;
    }

    // ================= 1. 启动清理（重置旧版夜间模式状态） =================
    if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.classList.remove('night-mode');
        try { localStorage.removeItem('loveGacha_themeMode'); } catch (e) {}
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', '#fdf2f8');
    }

    // ================= 2. 安全转义与日期时间 =================
    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeAttr(str) {
        return escapeHtml(str).replace(/`/g, '&#96;');
    }

    function getLocalDateStr(d) {
        const dt = d instanceof Date ? d : new Date();
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const day = String(dt.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function getLocalDateTimeStr(d) {
        const dt = d instanceof Date ? d : new Date();
        const hh = String(dt.getHours()).padStart(2, '0');
        const mm = String(dt.getMinutes()).padStart(2, '0');
        const ss = String(dt.getSeconds()).padStart(2, '0');
        return `${getLocalDateStr(dt)}T${hh}:${mm}:${ss}`;
    }

    function parseLocalYMD(ymdStr) {
        if (!ymdStr || typeof ymdStr !== 'string') return null;
        const m = ymdStr.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (!m) {
            const parsed = new Date(ymdStr);
            return isNaN(parsed.getTime()) ? null : parsed;
        }
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    }

    function formatRelativeTime(ts) {
        if (!ts) return '刚刚';
        const t = typeof ts === 'number' ? ts : new Date(ts).getTime();
        if (isNaN(t)) return String(ts);
        const now = Date.now();
        const diffMs = now - t;
        const d = new Date(t);
        const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        if (diffMs < 60000 && diffMs >= -10000) return '刚刚';
        if (diffMs < 3600000 && diffMs >= 0) return `${Math.floor(diffMs / 60000)}分钟前`;

        const todayStr = getLocalDateStr(new Date(now));
        const targetStr = getLocalDateStr(d);
        if (todayStr === targetStr) return `今天 ${hhmm}`;

        const yesterday = new Date(now);
        yesterday.setDate(yesterday.getDate() - 1);
        if (getLocalDateStr(yesterday) === targetStr) return `昨天 ${hhmm}`;

        return `${d.getMonth() + 1}月${d.getDate()}日 ${hhmm}`;
    }

    // ================= 3. UTF-8 Base64 与工具 =================
    function utf8ToB64(str) {
        const bytes = new TextEncoder().encode(String(str));
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        if (typeof btoa === 'function') return btoa(binary);
        return Buffer.from(bytes).toString('base64');
    }

    function b64ToUtf8(b64) {
        const clean = String(b64 || '').replace(/\s+/g, '');
        if (!clean) return '';
        let binary;
        if (typeof atob === 'function') {
            binary = atob(clean);
        } else {
            binary = Buffer.from(clean, 'base64').toString('binary');
        }
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new TextDecoder().decode(bytes);
    }

    async function copyText(text) {
        const str = String(text ?? '');
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
            try {
                await navigator.clipboard.writeText(str);
                return true;
            } catch (e) {}
        }
        if (typeof document === 'undefined') return false;
        try {
            const ta = document.createElement('textarea');
            ta.value = str;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;user-select:text;-webkit-user-select:text;font-size:16px;';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            ta.setSelectionRange(0, str.length);
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return !!ok;
        } catch (e) {
            return false;
        }
    }

    function showToast(elOrId, msg, duration = 2600) {
        if (typeof document === 'undefined') return;
        const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
        if (!el) return;
        const prevTimer = toastTimers.get(el);
        if (prevTimer) clearTimeout(prevTimer);

        el.innerText = msg;
        el.classList.remove('hidden', 'opacity-0', 'toast-animate', 'lp-toast-animate');
        void el.offsetWidth;
        el.classList.add('toast-animate', 'lp-toast-animate');
        const timer = setTimeout(() => {
            el.classList.add('hidden');
            el.classList.remove('toast-animate', 'lp-toast-animate');
            toastTimers.delete(el);
        }, duration);
        toastTimers.set(el, timer);
    }

    function compressImageFile(file, { maxDim = 1600, quality = 0.84, mime = 'image/jpeg' } = {}) {
        return new Promise((resolve, reject) => {
            if (!file) return reject(new Error('No file'));
            const objUrl = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                try {
                    let w = img.naturalWidth || img.width || maxDim;
                    let h = img.naturalHeight || img.height || maxDim;
                    if (w > maxDim || h > maxDim) {
                        if (w >= h) {
                            h = Math.round((h * maxDim) / w);
                            w = maxDim;
                        } else {
                            w = Math.round((w * maxDim) / h);
                            h = maxDim;
                        }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, w);
                    canvas.height = Math.max(1, h);
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    const dataUrl = canvas.toDataURL(mime, quality);
                    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
                    canvas.toBlob((blob) => {
                        URL.revokeObjectURL(objUrl);
                        resolve({ blob, dataUrl, base64, width: canvas.width, height: canvas.height });
                    }, mime, quality);
                } catch (err) {
                    URL.revokeObjectURL(objUrl);
                    reject(err);
                }
            };
            img.onerror = () => {
                URL.revokeObjectURL(objUrl);
                reject(new Error('图片加载失败'));
            };
            img.src = objUrl;
        });
    }

    function initStandaloneLinks() {
        if (typeof window === 'undefined' || typeof document === 'undefined') return;
        const isStandalone = window.navigator.standalone === true ||
            (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
        if (!isStandalone) return;
        document.addEventListener('click', (e) => {
            const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
            if (!a) return;
            const href = a.getAttribute('href');
            if (!href || href.startsWith('http') || href.startsWith('#') || href.startsWith('mailto:') || a.target === '_blank') return;
            e.preventDefault();
            window.location.href = href;
        });
    }

    // ================= 4. 身份与 GitHub Contents API =================
    function getToken() {
        try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
    }

    function getIdentity() {
        try { return localStorage.getItem(IDENTITY_KEY) || ''; } catch (e) { return ''; }
    }

    function getPartner(identity) {
        const id = identity || getIdentity();
        return id === '哼哼' ? '亲亲' : '哼哼';
    }

    function requireAuth(redirectUrl = 'index.html') {
        const token = getToken();
        const id = getIdentity();
        if (!token || (id !== '哼哼' && id !== '亲亲')) {
            if (typeof window !== 'undefined') window.location.href = redirectUrl;
            return '';
        }
        return id;
    }

    function buildContentsUrl(path, withBust = true) {
        const cleanPath = String(path).replace(/^\/+/, '');
        const base = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/contents/${cleanPath}`;
        return withBust ? `${base}?t=${Date.now()}` : base;
    }

    function readEtagCache(path) {
        try {
            const raw = localStorage.getItem(ETAG_CACHE_PREFIX + path);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    function writeEtagCache(path, etag, sha, data) {
        if (!etag || data === undefined) return;
        try {
            const serialized = JSON.stringify({ etag, sha: sha || null, data });
            if (serialized.length <= 250000) {
                localStorage.setItem(ETAG_CACHE_PREFIX + path, serialized);
            }
        } catch (e) {}
    }

    async function fetchJson(path, { token, etag, cacheBust = true, useEtagCache = false } = {}) {
        const tk = token || getToken();
        if (!tk) return { ok: false, authError: true, status: 401, data: null, sha: null };
        const cached = useEtagCache ? readEtagCache(path) : null;
        const reqEtag = etag || (cached && cached.etag) || null;
        const headers = {
            'Authorization': `Bearer ${tk}`,
            'Accept': 'application/vnd.github.v3+json'
        };
        if (reqEtag) {
            headers['If-None-Match'] = reqEtag;
        }
        try {
            const url = buildContentsUrl(path, !reqEtag && cacheBust);
            const res = await fetch(url, { headers, cache: reqEtag ? 'no-cache' : 'no-store' });
            if (res.status === 304) {
                return {
                    ok: true,
                    notModified: true,
                    status: 304,
                    data: cached ? cached.data : null,
                    sha: cached ? cached.sha : null,
                    etag: res.headers.get('ETag') || reqEtag
                };
            }
            if (res.status === 404) {
                return { ok: true, notFound: true, status: 404, data: null, sha: null };
            }
            if (res.status === 401 || res.status === 403) {
                return { ok: false, authError: true, status: res.status, data: null, sha: null };
            }
            if (!res.ok) {
                return { ok: false, status: res.status, data: null, sha: null };
            }
            const json = await res.json();
            const parsed = JSON.parse(b64ToUtf8(json.content || ''));
            const respEtag = res.headers.get('ETag') || null;
            const respSha = json.sha || null;
            if (useEtagCache && respEtag) {
                writeEtagCache(path, respEtag, respSha, parsed);
            }
            return {
                ok: true,
                status: res.status,
                data: parsed,
                sha: respSha,
                etag: respEtag
            };
        } catch (err) {
            return { ok: false, error: err, status: 0, data: null, sha: null };
        }
    }

    async function putJson(path, dataObj, sha, message, { token, silent = false, loadingText } = {}) {
        const tk = token || getToken();
        if (!tk) return { ok: false, authError: true, status: 401 };
        if (!silent) showUploading(loadingText || '正在同步云端数据...');
        try {
            const payload = Array.isArray(dataObj)
                ? dataObj
                : Object.assign({}, dataObj);
            if (!Array.isArray(payload) && Object.prototype.hasOwnProperty.call(payload, 'sha')) {
                delete payload.sha;
            }
            const body = {
                message: message || `Update ${path}`,
                content: utf8ToB64(JSON.stringify(payload, null, 2))
            };
            if (sha) body.sha = sha;
            const res = await fetch(buildContentsUrl(path, false), {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${tk}`,
                    'Accept': 'application/vnd.github.v3+json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(body)
            });
            if (res.status === 401 || res.status === 403) {
                return { ok: false, authError: true, status: res.status };
            }
            if (res.status === 409 || res.status === 422) {
                return { ok: false, conflict: true, status: res.status };
            }
            if (!res.ok) {
                return { ok: false, status: res.status };
            }
            const resJson = await res.json();
            markIndexDirty();
            return {
                ok: true,
                status: res.status,
                sha: resJson.content ? resJson.content.sha : null,
                data: payload
            };
        } catch (err) {
            return { ok: false, error: err, status: 0 };
        } finally {
            if (!silent) hideUploading();
        }
    }

    async function mutateJson(path, mutatorFn, { token, message, defaultValue = {}, maxRetries = 2, silent = false, loadingText } = {}) {
        const tk = token || getToken();
        if (!silent) showUploading(loadingText || '正在同步云端数据...');
        try {
            for (let attempt = 0; attempt <= maxRetries; attempt++) {
                const fetched = await fetchJson(path, { token: tk, cacheBust: true });
                if (!fetched.ok) {
                    return { ok: false, authError: fetched.authError, status: fetched.status };
                }
                const baseObj = fetched.notFound || !fetched.data
                    ? JSON.parse(JSON.stringify(defaultValue))
                    : fetched.data;
                const draft = JSON.parse(JSON.stringify(baseObj));
                const res = await mutatorFn(draft, fetched.sha);
                if (res === false || (res && res.abort)) {
                    return { ok: false, aborted: true, reason: res && res.reason, data: baseObj, sha: fetched.sha };
                }
                const finalData = (res && typeof res === 'object' && !res.abort && res.__useReturnData)
                    ? res.data
                    : (res && typeof res === 'object' && res !== draft && !res.abort ? res : draft);

                const saved = await putJson(path, finalData, fetched.sha, message || `Update ${path}`, { token: tk, silent: true });
                if (saved.ok) {
                    return { ok: true, data: finalData, sha: saved.sha };
                }
                if (saved.conflict && attempt < maxRetries) {
                    await new Promise(r => setTimeout(r, 220 * (attempt + 1)));
                    continue;
                }
                return { ok: false, conflict: saved.conflict, authError: saved.authError, status: saved.status };
            }
            return { ok: false, conflict: true };
        } finally {
            if (!silent) hideUploading();
        }
    }

    // ================= 5. 全站统一积分经济引擎 =================
    function getWalletFile(identity) {
        return identity === '哼哼' ? 'data/hck.json' : 'data/qck.json';
    }

    function getCachedWallet(identity) {
        const id = identity || getIdentity();
        if (!id) return null;
        try {
            const raw = localStorage.getItem(WALLET_CACHE_PREFIX + id);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    function setCachedWallet(identity, walletObj) {
        const id = identity || getIdentity();
        if (!id || !walletObj || typeof walletObj !== 'object') return;
        try {
            const existing = getCachedWallet(id) || {};
            const merged = Object.assign({}, existing, walletObj, { _cachedAt: Date.now() });
            localStorage.setItem(WALLET_CACHE_PREFIX + id, JSON.stringify(merged));
            if (id === getIdentity()) {
                updatePointsBadgesDom(Number(merged.points || 0));
            }
        } catch (e) {}
    }

    function getCachedPoints(identity) {
        const w = getCachedWallet(identity);
        if (!w || typeof w.points !== 'number') {
            return w && w.points !== undefined ? Number(w.points) : null;
        }
        return w.points;
    }

    function markIndexDirty() {
        try {
            localStorage.setItem(INDEX_DIRTY_KEY, String(Date.now()));
        } catch (e) {}
    }

    function updatePointsBadgesDom(points, delta) {
        if (typeof document === 'undefined') return;
        const val = Number.isFinite(Number(points)) ? Number(points) : null;
        const dockPts = document.getElementById('lpDockPoints');
        if (dockPts && val !== null) dockPts.innerText = String(val);
        document.querySelectorAll('[data-lp-points]').forEach((el) => {
            if (val !== null) el.innerText = String(val);
        });
        if (typeof delta === 'number' && delta !== 0 && document.body) {
            const toast = document.createElement('div');
            toast.className = 'lp-pts-float-toast ' + (delta > 0 ? 'pos' : 'neg');
            toast.innerText = `🪙 ${delta > 0 ? '+' : ''}${delta} 分` + (val !== null ? ` · 余额 ${val}` : '');
            document.body.appendChild(toast);
            setTimeout(() => { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 1850);
        }
    }

    async function syncWalletPoints(identity) {
        const id = identity || getIdentity();
        const tk = getToken();
        if (!id || !tk) return null;
        const res = await fetchJson(getWalletFile(id), { token: tk, useEtagCache: true });
        if (res && res.ok && res.data) {
            setCachedWallet(id, res.data);
            return Number(res.data.points || 0);
        }
        return getCachedPoints(id);
    }

    async function awardPoints(identity, delta, reason, { dedupeKey, token, silent = true, loadingText } = {}) {
        if (!identity || (identity !== '哼哼' && identity !== '亲亲')) {
            return { ok: false, aborted: true, reason: 'invalid_identity' };
        }
        const numDelta = Number(delta || 0);
        if (!numDelta) return { ok: true, skipped: true };

        const walletFile = getWalletFile(identity);
        let skippedFlag = false;

        const res = await mutateJson(walletFile, (draft) => {
            if (!draft || typeof draft !== 'object') return false;
            if (typeof draft.points !== 'number') draft.points = Number(draft.points || 0);
            if (!Array.isArray(draft.history)) draft.history = [];
            if (!Array.isArray(draft.rewardKeys)) draft.rewardKeys = [];

            if (dedupeKey && draft.rewardKeys.includes(dedupeKey)) {
                skippedFlag = true;
                return { abort: true, reason: 'duplicate_reward' };
            }

            const nextPoints = draft.points + numDelta;
            if (numDelta < 0 && nextPoints < 0) {
                return { abort: true, reason: 'insufficient_points' };
            }
            draft.points = Math.max(0, nextPoints);

            draft.history.unshift({
                id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                delta: numDelta,
                reason: String(reason || (numDelta >= 0 ? '系统奖励' : '积分消费')),
                time: Date.now()
            });
            if (draft.history.length > 80) draft.history = draft.history.slice(0, 80);

            if (dedupeKey) {
                draft.rewardKeys.unshift(dedupeKey);
                if (draft.rewardKeys.length > 300) draft.rewardKeys = draft.rewardKeys.slice(0, 300);
            }
            return draft;
        }, {
            token,
            silent,
            loadingText,
            defaultValue: { points: 0, inventory: {}, pendingUses: [], verifiedHistory: [], history: [], rewardKeys: [] },
            message: `Points (${numDelta >= 0 ? '+' : ''}${numDelta}): ${reason || ''}`
        });

        if (skippedFlag) return { ok: true, skipped: true };
        if (res && res.ok && res.data) {
            setCachedWallet(identity, res.data);
            markIndexDirty();
            if (identity === getIdentity()) {
                updatePointsBadgesDom(res.data.points, numDelta);
            }
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('lp:points-changed', {
                    detail: { identity, delta: numDelta, points: res.data.points, reason }
                }));
            }
        }
        return res;
    }

    async function awardBothPoints(delta, reason, { dedupeKey, token, silent = true, loadingText } = {}) {
        const k1 = dedupeKey ? `${dedupeKey}_哼哼` : undefined;
        const k2 = dedupeKey ? `${dedupeKey}_亲亲` : undefined;
        const r1 = await awardPoints('哼哼', delta, reason, { dedupeKey: k1, token, silent, loadingText });
        const r2 = await awardPoints('亲亲', delta, reason, { dedupeKey: k2, token, silent, loadingText });
        return { ok: r1.ok && r2.ok, heng: r1, qin: r2 };
    }

    // ================= 6. 子页面通用快捷传送门 =================
    const SUBPAGE_ITEMS = [
        { key: 'index', file: 'index.html', icon: '🏠', name: '秘密基地' },
        { key: 'diary', file: 'diary.html', icon: '💌', name: '悄悄话' },
        { key: 'photowall', file: 'photowall.html', icon: '🖼️', name: '照片墙' },
        { key: 'travel', file: 'travel.html', icon: '🗺️', name: '旅游足迹' },
        { key: 'djs', file: 'djs.html', icon: '⏳', name: '纪念馆' },
        { key: 'hehao', file: 'hehao.html', icon: '🕊️', name: '和好急救' },
        { key: 'task', file: 'task.html', icon: '📖', name: '每日任务' },
        { key: 'shop', file: 'shop.html', icon: '🛍️', name: '心愿商城' },
        { key: 'pet', file: 'pet.html', icon: '🐾', name: '养儿子' },
        { key: 'wishlist', file: 'wishlist.html', icon: '🍜', name: '共同清单' },
        { key: 'recap', file: 'recap.html', icon: '📊', name: '时光报告' },
        { key: 'care', file: 'care.html', icon: '🎁', name: '喜好礼物' },
        { key: 'play', file: 'play.html', icon: '🎨', name: '游乐场' },
        { key: 'ledger', file: 'ledger.html', icon: '💳', name: '小账本' }
    ];

    function getCurrentPageFile() {
        if (typeof window === 'undefined' || !window.location) return '';
        const p = window.location.pathname || '';
        const seg = p.split('/').pop() || '';
        return seg.toLowerCase();
    }

    function readPendingBadgeMap(identity) {
        const map = {};
        let totalOther = 0;
        if (!identity) return { map, totalOther };
        try {
            const raw = localStorage.getItem(`loveGacha_pendingCache_${identity}`);
            if (!raw) return { map, totalOther };
            const parsed = JSON.parse(raw);
            const items = Array.isArray(parsed && parsed.items) ? parsed.items : [];
            const curFile = getCurrentPageFile();
            const curKey = curFile.replace('.html', '');
            items.forEach((it) => {
                if (!it || !it.cardKey) return;
                const pri = it.cardPriority || 10;
                if (!map[it.cardKey] || pri > map[it.cardKey].pri) {
                    map[it.cardKey] = { text: it.cardBadgeText || it.tagText || '待办', pri };
                }
                if (it.cardKey !== curKey) totalOther++;
            });
        } catch (e) {}
        return { map, totalOther };
    }

    function closeQuickNav() {
        if (typeof document === 'undefined') return;
        const ov = document.getElementById('lpQuickNavModal');
        if (ov) ov.classList.add('lp-hidden');
    }

    function openQuickNav() {
        if (typeof document === 'undefined' || !document.body) return;
        const identity = getIdentity();
        const curFile = getCurrentPageFile();
        const { map } = readPendingBadgeMap(identity);
        const cachedPts = getCachedPoints(identity);

        let ov = document.getElementById('lpQuickNavModal');
        if (!ov) {
            ov = document.createElement('div');
            ov.id = 'lpQuickNavModal';
            ov.className = 'lp-nav-overlay lp-hidden';
            ov.addEventListener('click', (e) => {
                if (e.target === ov) closeQuickNav();
            });
            document.body.appendChild(ov);
        }

        const cardsHtml = SUBPAGE_ITEMS.map((item) => {
            const isCur = curFile === item.file;
            const badge = map[item.key];
            const subHtml = isCur
                ? '<span class="lp-nav-sub">当前页</span>'
                : (badge && badge.text ? `<span class="lp-nav-sub">${escapeHtml(badge.text)}</span>` : '');
            return `<a href="${item.file}" class="lp-nav-card${isCur ? ' current' : ''}">` +
                `<span class="lp-nav-icon">${item.icon}</span>` +
                `<span class="lp-nav-name">${escapeHtml(item.name)}</span>` +
                subHtml +
                `</a>`;
        }).join('');

        ov.innerHTML =
            '<div class="lp-nav-sheet">' +
                '<div class="lp-nav-header">' +
                    '<h3 class="lp-nav-title">🧭 基地快捷传送门</h3>' +
                    '<div class="lp-nav-header-actions">' +
                        '<a href="shop.html" id="lpDockPointsBtn" class="lp-nav-pts-pill">' +
                            '<span>🪙</span>' +
                            `<span id="lpDockPoints">${cachedPts !== null ? cachedPts : '--'}</span>` +
                            '<span>分 ›</span>' +
                        '</a>' +
                        '<button type="button" class="lp-nav-close" id="lpQuickNavCloseBtn">✕</button>' +
                    '</div>' +
                '</div>' +
                `<div class="lp-nav-grid">${cardsHtml}</div>` +
                '<div class="lp-nav-footer">' +
                    '<a href="shop.html?tab=arcade" class="lp-nav-action spend">🎁 盲盒/花积分</a>' +
                    '<a href="index.html?modal=points" class="lp-nav-action earn">🪙 赚分清单</a>' +
                '</div>' +
            '</div>';

        const closeBtn = document.getElementById('lpQuickNavCloseBtn');
        if (closeBtn) closeBtn.addEventListener('click', closeQuickNav);
        ov.classList.remove('lp-hidden');
        syncWalletPoints(identity).catch(() => {});
    }

    function initSubpageDock() {
        if (typeof document === 'undefined' || !document.body) return;
        const curFile = getCurrentPageFile();
        if (!curFile || curFile === 'index.html') return;
        const isKnownSubpage = SUBPAGE_ITEMS.some((it) => it.key !== 'index' && it.file === curFile);
        if (!isKnownSubpage) return;
        const token = getToken();
        const identity = getIdentity();
        if (!token || (identity !== '哼哼' && identity !== '亲亲')) return;
        if (document.getElementById('lpSubpageDock')) return;

        const { totalOther } = readPendingBadgeMap(identity);

        const navBtn = document.createElement('button');
        navBtn.type = 'button';
        navBtn.id = 'lpDockNavBtn';
        navBtn.className = 'lp-mini-nav-btn';
        navBtn.title = '基地快捷传送门';
        navBtn.innerHTML =
            '<span>🧭</span>' +
            `<span id="lpDockHomeBadge" class="lp-mini-nav-dot${totalOther > 0 ? '' : ' lp-hidden'}">${totalOther > 9 ? '9+' : totalOther}</span>`;
        navBtn.addEventListener('click', openQuickNav);

        const backLink = document.querySelector('header a[href="index.html"]');
        if (backLink && backLink.parentNode) {
            const group = document.createElement('div');
            group.id = 'lpSubpageDock';
            group.className = 'lp-header-nav-group';
            backLink.parentNode.insertBefore(group, backLink);
            group.appendChild(backLink);
            group.appendChild(navBtn);
        } else {
            navBtn.id = 'lpSubpageDock';
            navBtn.classList.add('lp-mini-nav-fab');
            document.body.appendChild(navBtn);
        }

        if (typeof window !== 'undefined') {
            window.addEventListener('lp:points-changed', (ev) => {
                if (ev && ev.detail && ev.detail.identity === getIdentity()) {
                    const p = document.getElementById('lpDockPoints');
                    if (p) p.innerText = String(ev.detail.points);
                }
            });
        }
        syncWalletPoints(identity).catch(() => {});
    }

    global.LoveCommon = {
        REPO_OWNER,
        REPO_NAME,
        REPO: `${REPO_OWNER}/${REPO_NAME}`,
        escapeHtml,
        escapeAttr,
        getLocalDateStr,
        getLocalDateTimeStr,
        parseLocalYMD,
        formatRelativeTime,
        utf8ToB64,
        b64ToUtf8,
        copyText,
        showToast,
        showUploading,
        updateUploading,
        hideUploading,
        withUploading,
        withRefreshing,
        isUploading,
        compressImageFile,
        initStandaloneLinks,
        getToken,
        getIdentity,
        getPartner,
        requireAuth,
        fetchJson,
        putJson,
        mutateJson,
        getWalletFile,
        getCachedWallet,
        setCachedWallet,
        getCachedPoints,
        markIndexDirty,
        syncWalletPoints,
        awardPoints,
        awardBothPoints,
        openQuickNav,
        closeQuickNav
    };

    if (typeof document !== 'undefined') {
        const onReady = () => {
            initStandaloneLinks();
            initSubpageDock();
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', onReady);
        } else {
            onReady();
        }
        if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.serviceWorker) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./travel-sw.js').catch(() => {});
            });
        }
    }
})(typeof window !== 'undefined' ? window : globalThis);
