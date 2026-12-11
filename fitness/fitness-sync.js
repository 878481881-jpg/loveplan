// 安全转义、角色数据、GitHub 云端分片同步与冲突合并、备份导入导出
function escapeHtml(raw) {
  return String(raw == null ? '' : raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeJsAttr(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeTokenStr(raw) {
  return String(raw || '').replace(/[^\x21-\x7E]/g, '').trim();
}

function loadSavedGithubToken() {
  try {
    const url = new URL(window.location.href);
    const searchToken = url.searchParams.get('token') || '';
    const hashStr = (url.hash || '').replace(/^#/, '');
    const hashParams = new URLSearchParams(hashStr);
    const hashToken = hashParams.get('token') || '';
    const urlToken = sanitizeTokenStr(searchToken || hashToken || '');
    if (urlToken) {
      localStorage.setItem('loveGacha_githubToken', urlToken);
      if (searchToken) url.searchParams.delete('token');
      if (hashToken) {
        hashParams.delete('token');
        const remHash = hashParams.toString();
        url.hash = remHash ? ('#' + remHash) : '';
      }
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
      return urlToken;
    }
  } catch (e) {}
  return sanitizeTokenStr(
    localStorage.getItem('loveGacha_githubToken') ||
    localStorage.getItem('engPlan_githubToken') ||
    localStorage.getItem('github_token') ||
    ''
  );
}

let GITHUB_TOKEN = loadSavedGithubToken();
let myIdentity = localStorage.getItem('loveGacha_myIdentity') || '哼哼';
let dataH = {
  role: '哼哼', height: 165, weight: 53,
  records: [], dateIndex: {}, plans: getDefaultPlansForRole('哼哼'),
  customExercises: [], bodyMetrics: [], dailyHabits: {}, readinessLogs: {}
};
let dataQ = {
  role: '亲亲', height: 178, weight: 67,
  records: [], dateIndex: {}, plans: getDefaultPlansForRole('亲亲'),
  customExercises: [], bodyMetrics: [], dailyHabits: {}, readinessLogs: {}
};

const dailyFileShas = {};
const loadedDateKeys = new Set();
let shaPlanH = null, shaPlanQ = null;
let shaDailyH = null, shaDailyQ = null;
let pollInterval = null;
let isLoading = true;
let githubAuthScheme = 'Bearer';
let lastCloudSyncError = null;
let dirtySyncFlags = { dailyH: false, dailyQ: false, planH: false, planQ: false, dirtyDates: [] };
let cloudSyncTimer = null;
let isFlushingCloud = false;
let isBlockingActionRunning = false;
let isPrefetchingRecent = false;

const recentlyDeletedIds = new Set();
const recentlyDeletedDates = new Set();
const recentlyDeletedPlanIds = new Set();
const recentlyDeletedCustomExIds = new Set();

function getMyData() {
  return myIdentity === '亲亲' ? dataQ : dataH;
}

function sortBodyMetricsDesc(list) {
  if (!Array.isArray(list)) return [];
  return list.sort((a, b) => {
    const da = (a && a.date) ? String(a.date) : '';
    const db = (b && b.date) ? String(b.date) : '';
    if (db !== da) return db.localeCompare(da);
    return (Number(b && b.id) || 0) - (Number(a && a.id) || 0);
  });
}

function getRoleCurrentWeight(roleName) {
  const r = (roleName === '亲亲') ? '亲亲' : '哼哼';
  const rData = (r === '亲亲') ? dataQ : dataH;
  if (rData && Array.isArray(rData.bodyMetrics) && rData.bodyMetrics.length > 0) {
    sortBodyMetricsDesc(rData.bodyMetrics);
    const latestW = parseFloat(rData.bodyMetrics[0].weight);
    if (latestW > 30 && latestW < 150) return Number(latestW.toFixed(1));
  }
  return r === '亲亲' ? 67.0 : 55.0;
}

function refreshRoleDynamicMeta() {
  ['哼哼', '亲亲'].forEach(r => {
    const curW = getRoleCurrentWeight(r);
    ROLES[r].weight = curW;
    ROLES[r].desc = r === '哼哼'
      ? `哼哼 165cm/${curW}kg→60kg`
      : `亲亲 178cm/${curW}kg`;
  });
  const wH = getRoleCurrentWeight('哼哼');
  const wQ = getRoleCurrentWeight('亲亲');
  BUILTIN_EXERCISES.forEach(ex => {
    if (BODYWEIGHT_EX_IDS.includes(ex.id)) {
      ex.weightHeng = wH;
      ex.weightQin = wQ;
    }
  });
}

function recordCloudSyncError(filePath, status, rawMsg) {
  let shortReason = rawMsg || '网络请求失败';
  if (status === 401) shortReason = 'Token 无效或已过期 (401)';
  else if (status === 403) shortReason = 'Token 缺少仓库写入权限 (403)';
  else if (status === 404) shortReason = '仓库或分支路径不可访问 (404)';
  else if (status === 409) shortReason = '云端文件冲突 (409)';
  else if (status === 422) shortReason = '提交参数校验失败 (422)';
  else if (status) shortReason = `HTTP ${status}: ${rawMsg || '请求被拒绝'}`;
  lastCloudSyncError = {
    time: formatHHMMSS(Date.now()),
    filePath: filePath || '',
    status: status || 0,
    rawMsg: rawMsg || '',
    shortReason
  };
}

function clearCloudSyncError() {
  lastCloudSyncError = null;
}

async function githubApiFetch(url, options = {}, tokenOverride = null) {
  const tk = tokenOverride || GITHUB_TOKEN;
  const makeHeaders = (scheme) => ({
    'Accept': 'application/vnd.github+json',
    ...(options.headers || {}),
    'Authorization': `${scheme} ${tk}`
  });
  const reqOpts = { ...options, cache: 'no-store', headers: makeHeaders(githubAuthScheme) };
  let res = await fetch(url, reqOpts);
  if (res.status === 401) {
    const altScheme = (githubAuthScheme === 'Bearer') ? 'token' : 'Bearer';
    const altRes = await fetch(url, { ...options, cache: 'no-store', headers: makeHeaders(altScheme) });
    if (altRes.status !== 401) {
      githubAuthScheme = altScheme;
      res = altRes;
    }
  }
  return res;
}

function encodeBase64UTF8(str) {
  if (typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  return btoa(unescape(encodeURIComponent(str)));
}

function decodeBase64UTF8(b64) {
  const bin = atob((b64 || '').replace(/\s/g, ''));
  if (typeof TextDecoder !== 'undefined') {
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  return decodeURIComponent(escape(bin));
}

async function fetchFile(filePath) {
  if (!GITHUB_TOKEN) return { error: true, message: '未配置 GitHub Token' };
  try {
    const timestamp = Date.now();
    const response = await githubApiFetch(`https://api.github.com/repos/${OWNER_REPO}/contents/${filePath}?t=${timestamp}`, { method: 'GET' });
    if (response.status === 404) return { data: {}, sha: null, notFound: true };
    if (response.status === 401 || response.status === 403) {
      const errJson = await response.json().catch(() => ({}));
      const msg = errJson.message || `HTTP ${response.status}`;
      recordCloudSyncError(filePath, response.status, msg);
      return { authError: true, status: response.status, message: msg };
    }
    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      const msg = errJson.message || `HTTP ${response.status}`;
      recordCloudSyncError(filePath, response.status, msg);
      return { error: true, status: response.status, message: msg };
    }
    const result = await response.json();
    const contentStr = decodeBase64UTF8(result.content || '');
    return { data: JSON.parse(contentStr || '{}'), sha: result.sha };
  } catch (error) {
    const msg = (error && error.message) ? error.message : 'NetworkError';
    recordCloudSyncError(filePath, 0, msg);
    return { error: true, networkError: true, message: msg };
  }
}

async function updateFile(filePath, newData, sha) {
  if (!GITHUB_TOKEN) {
    recordCloudSyncError(filePath, 0, '未配置 GitHub Token');
    return { success: false, sha, offline: true, message: '未配置 GitHub Token' };
  }
  try {
    const encodedContent = encodeBase64UTF8(JSON.stringify(newData, null, 2));
    const body = { message: `Update ${filePath}`, content: encodedContent };
    if (sha) body.sha = sha;
    const response = await githubApiFetch(`https://api.github.com/repos/${OWNER_REPO}/contents/${filePath}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (response.status === 401 || response.status === 403) {
      const errJson = await response.json().catch(() => ({}));
      const msg = errJson.message || `HTTP ${response.status}`;
      recordCloudSyncError(filePath, response.status, msg);
      return { success: false, authError: true, status: response.status, message: msg };
    }
    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      const msg = errJson.message || `HTTP ${response.status}`;
      recordCloudSyncError(filePath, response.status, msg);
      return { success: false, sha, status: response.status, message: msg };
    }
    const result = await response.json();
    clearCloudSyncError();
    return { success: true, sha: result && result.content ? result.content.sha : sha };
  } catch (error) {
    const msg = (error && error.message) ? error.message : 'NetworkError';
    recordCloudSyncError(filePath, 0, msg);
    return { success: false, sha, networkError: true, message: msg };
  }
}

function normalizeRoleData(rawPlan, roleName, rawDaily) {
  const defaults = ROLES[roleName];
  const pObj = (rawPlan && typeof rawPlan === 'object') ? rawPlan : {};
  const dObj = (rawDaily && typeof rawDaily === 'object') ? rawDaily : {};
  const dailyRecs = Array.isArray(dObj.records) ? dObj.records : [];
  const legacyRecs = Array.isArray(pObj.records) ? pObj.records : [];
  const recMap = new Map();
  [...dailyRecs, ...legacyRecs].forEach(r => {
    if (r) recMap.set(String(r.id || r.time), r);
  });
  const mergedRecords = Array.from(recMap.values()).sort((a, b) => (b.time || 0) - (a.time || 0));
  const dailyMetrics = Array.isArray(dObj.bodyMetrics) ? dObj.bodyMetrics : [];
  const legacyMetrics = Array.isArray(pObj.bodyMetrics) ? pObj.bodyMetrics : [];
  const bmMap = new Map();
  [...dailyMetrics, ...legacyMetrics].forEach(m => {
    if (m) bmMap.set(String(m.id || m.date), m);
  });
  const mergedMetrics = sortBodyMetricsDesc(Array.from(bmMap.values()));
  const dateIndex = (dObj.dateIndex && typeof dObj.dateIndex === 'object') ? { ...dObj.dateIndex } : {};
  const byDateTmp = {};
  mergedRecords.forEach(r => {
    const d = r.date || getTodayStr();
    if (!byDateTmp[d]) byDateTmp[d] = [];
    byDateTmp[d].push(r);
  });
  Object.keys(byDateTmp).forEach(d => {
    if (!dateIndex[d]) {
      const list = byDateTmp[d];
      dateIndex[d] = buildDateIndexMeta(list, list[0].planTitle || '');
    }
  });
  return {
    role: roleName,
    height: defaults.height,
    weight: defaults.weight,
    plans: (Array.isArray(pObj.plans) && pObj.plans.length > 0) ? pObj.plans : getDefaultPlansForRole(roleName),
    customExercises: Array.isArray(pObj.customExercises) ? pObj.customExercises : [],
    records: mergedRecords,
    dateIndex,
    bodyMetrics: mergedMetrics,
    dailyHabits: (dObj.dailyHabits && typeof dObj.dailyHabits === 'object') ? dObj.dailyHabits : {},
    readinessLogs: (dObj.readinessLogs && typeof dObj.readinessLogs === 'object') ? dObj.readinessLogs : {},
    planUpdatedAt: pObj.updatedAt || 0,
    dailyUpdatedAt: dObj.updatedAt || 0,
    updatedAt: Math.max(pObj.updatedAt || 0, dObj.updatedAt || 0)
  };
}

function getDailyDateFilePath(roleName, dateStr) {
  const code = (roleName === '亲亲') ? 'Q' : 'H';
  return `data/fitness/${code}/${dateStr}.json`;
}

function shortenPlanTitle(title, fallbackPart) {
  if (title) {
    const cleaned = String(title)
      .replace(/^哼哼\s*[·•\-]\s*/, '')
      .replace(/^亲亲\s*[·•\-]\s*/, '')
      .replace(/（.*?）/g, '')
      .replace(/\(.*?\)/g, '')
      .replace(/计划$/, '')
      .trim();
    if (cleaned) return cleaned.slice(0, 6);
  }
  const map = { back: '拉日背', legs: '腿臀日', chest: '推日胸', core: '核心日', warmup: '激活', stretch: '恢复日' };
  return map[fallbackPart] || '训练日';
}

function buildDateIndexMeta(dayRecs, explicitPlanTitle) {
  const list = Array.isArray(dayRecs) ? dayRecs : [];
  const totalSets = list.reduce((s, r) => s + (Number(r.sets) || 0), 0);
  const totalVolume = Math.round(list.reduce((s, r) => s + (Number(r.volume) || 0), 0));
  const sumExSec = list.reduce((s, r) => s + (Number(r.exerciseDurationSec) || 0), 0);
  const sumRestSec = list.reduce((s, r) => s + (Number(r.totalRestSec) || 0), 0);
  const maxSessSec = Math.max(0, ...list.map(r => Number(r.sessionTotalSec) || 0));
  const totalDurationSec = Math.max(maxSessSec, sumExSec);
  let fullPlan = explicitPlanTitle || (list[0] && list[0].planTitle) || '';
  let topPart = 'back';
  if (!fullPlan && list.length > 0) {
    const partCnt = {};
    list.forEach(r => {
      if (r.part && r.part !== 'warmup' && r.part !== 'stretch') {
        partCnt[r.part] = (partCnt[r.part] || 0) + (Number(r.sets) || 1);
      }
    });
    topPart = Object.keys(partCnt).sort((a, b) => partCnt[b] - partCnt[a])[0] || (list[0].part || 'back');
    const mapFull = { back: '拉日计划', legs: '腿日计划', chest: '推日计划', core: '核心训练', warmup: '主动恢复', stretch: '拉伸恢复' };
    fullPlan = mapFull[topPart] || '力量训练';
  }
  return {
    planTitle: fullPlan,
    shortTitle: shortenPlanTitle(fullPlan, topPart),
    count: list.length,
    totalSets,
    totalVolume,
    totalDurationSec,
    totalRestSec: sumRestSec,
    updatedAt: Date.now()
  };
}

function getScheduledPlanTitleForDate(dateStr, roleName) {
  const r = (roleName === '亲亲') ? '亲亲' : '哼哼';
  const rData = (r === '亲亲') ? dataQ : dataH;
  const idxEntry = rData.dateIndex && rData.dateIndex[dateStr];
  if (idxEntry && idxEntry.count > 0) {
    return {
      title: idxEntry.shortTitle || shortenPlanTitle(idxEntry.planTitle),
      fullTitle: idxEntry.planTitle || '',
      completed: true,
      meta: idxEntry
    };
  }
  return { title: '', fullTitle: '', completed: false, meta: null };
}

function buildPlanPayload(roleData) {
  return {
    role: roleData.role,
    height: roleData.height,
    weight: roleData.weight,
    plans: Array.isArray(roleData.plans) ? roleData.plans : getDefaultPlansForRole(roleData.role),
    customExercises: Array.isArray(roleData.customExercises) ? roleData.customExercises : [],
    updatedAt: Date.now()
  };
}

function buildDailyPayload(roleData) {
  return {
    storageMode: 'by-date-v1',
    role: roleData.role,
    height: roleData.height,
    weight: roleData.weight,
    dateIndex: (roleData.dateIndex && typeof roleData.dateIndex === 'object') ? roleData.dateIndex : {},
    bodyMetrics: Array.isArray(roleData.bodyMetrics) ? roleData.bodyMetrics : [],
    dailyHabits: roleData.dailyHabits || {},
    readinessLogs: roleData.readinessLogs || {},
    updatedAt: Date.now()
  };
}

function buildSingleDatePayload(roleName, dateStr) {
  const targetData = (roleName === '亲亲') ? dataQ : dataH;
  const dayRecs = (targetData.records || []).filter(r => r.date === dateStr);
  const meta = buildDateIndexMeta(dayRecs, (targetData.dateIndex && targetData.dateIndex[dateStr] && targetData.dateIndex[dateStr].planTitle) || '');
  return {
    role: roleName,
    date: dateStr,
    planTitle: meta.planTitle,
    shortTitle: meta.shortTitle,
    records: dayRecs,
    totalSets: meta.totalSets,
    totalVolume: meta.totalVolume,
    totalDurationSec: meta.totalDurationSec,
    totalRestSec: meta.totalRestSec,
    updatedAt: Date.now()
  };
}

function mergeDatePayloadOnConflict(roleName, dateStr, localPayload, remoteData) {
  const remoteRecs = (remoteData && Array.isArray(remoteData.records)) ? remoteData.records : [];
  const localRecs = (localPayload && Array.isArray(localPayload.records)) ? localPayload.records : [];
  const recMap = new Map();
  remoteRecs.forEach(r => {
    const idKey = String(r && (r.id || r.time));
    if (r && !recentlyDeletedIds.has(idKey)) recMap.set(idKey, { ...r, author: roleName, date: r.date || dateStr });
  });
  localRecs.forEach(r => {
    const idKey = String(r && (r.id || r.time));
    if (r) recMap.set(idKey, { ...r, author: roleName, date: r.date || dateStr });
  });
  const mergedRecs = Array.from(recMap.values()).sort((a, b) => (b.time || 0) - (a.time || 0));
  const targetData = (roleName === '亲亲') ? dataQ : dataH;
  const others = (targetData.records || []).filter(r => r.date !== dateStr);
  targetData.records = [...mergedRecs, ...others].sort((a, b) => (b.time || 0) - (a.time || 0));
  if (!targetData.dateIndex) targetData.dateIndex = {};
  if (mergedRecs.length > 0) {
    targetData.dateIndex[dateStr] = buildDateIndexMeta(mergedRecs, (localPayload && localPayload.planTitle) || (remoteData && remoteData.planTitle) || '');
  } else {
    delete targetData.dateIndex[dateStr];
  }
  saveLocalCache();
  return buildSingleDatePayload(roleName, dateStr);
}

function mergeDailyIndexOnConflict(roleName, remoteData) {
  const targetData = (roleName === '亲亲') ? dataQ : dataH;
  const rObj = (remoteData && typeof remoteData === 'object') ? remoteData : {};
  const mergedIdx = { ...(rObj.dateIndex || {}) };
  Object.keys(targetData.dateIndex || {}).forEach(d => {
    const localM = targetData.dateIndex[d];
    const remoteM = mergedIdx[d];
    if (!remoteM || (Number(localM.updatedAt) || 0) >= (Number(remoteM.updatedAt) || 0)) {
      mergedIdx[d] = localM;
    }
  });
  recentlyDeletedDates.forEach(k => {
    const [rName, d] = k.split('|');
    if (rName === roleName && !(targetData.records || []).some(r => r.date === d)) delete mergedIdx[d];
  });
  targetData.dateIndex = mergedIdx;
  const bmMap = new Map();
  (Array.isArray(rObj.bodyMetrics) ? rObj.bodyMetrics : []).forEach(m => { if (m) bmMap.set(String(m.date || m.id), m); });
  (Array.isArray(targetData.bodyMetrics) ? targetData.bodyMetrics : []).forEach(m => {
    if (!m) return;
    const k = String(m.date || m.id);
    const prev = bmMap.get(k);
    if (!prev || (Number(m.id) || 0) >= (Number(prev.id) || 0)) bmMap.set(k, m);
  });
  targetData.bodyMetrics = sortBodyMetricsDesc(Array.from(bmMap.values()));
  const mergedHabits = { ...(rObj.dailyHabits || {}) };
  Object.keys(targetData.dailyHabits || {}).forEach(d => {
    mergedHabits[d] = { ...(mergedHabits[d] || {}), ...(targetData.dailyHabits[d] || {}) };
  });
  targetData.dailyHabits = mergedHabits;
  targetData.readinessLogs = { ...(rObj.readinessLogs || {}), ...(targetData.readinessLogs || {}) };
  saveLocalCache();
  return buildDailyPayload(targetData);
}

function mergePlanPayloadOnConflict(roleName, remoteData) {
  const targetData = (roleName === '亲亲') ? dataQ : dataH;
  const rObj = (remoteData && typeof remoteData === 'object') ? remoteData : {};
  const planMap = new Map();
  (Array.isArray(rObj.plans) ? rObj.plans : []).forEach(p => {
    if (p && p.id && !recentlyDeletedPlanIds.has(p.id)) planMap.set(p.id, p);
  });
  (Array.isArray(targetData.plans) ? targetData.plans : []).forEach(p => { if (p && p.id) planMap.set(p.id, p); });
  targetData.plans = Array.from(planMap.values());
  const exMap = new Map();
  (Array.isArray(rObj.customExercises) ? rObj.customExercises : []).forEach(e => {
    if (e && e.id && !recentlyDeletedCustomExIds.has(e.id)) exMap.set(e.id, e);
  });
  (Array.isArray(targetData.customExercises) ? targetData.customExercises : []).forEach(e => { if (e && e.id) exMap.set(e.id, e); });
  targetData.customExercises = Array.from(exMap.values());
  invalidateExerciseCache();
  saveLocalCache();
  return buildPlanPayload(targetData);
}

async function syncRoleDailyDateToCloud(roleName, dateStr) {
  const targetData = (roleName === '亲亲') ? dataQ : dataH;
  const dStr = dateStr || getTodayStr();
  const dayRecs = (targetData.records || []).filter(r => r.date === dStr);
  if (!targetData.dateIndex) targetData.dateIndex = {};
  if (dayRecs.length > 0) {
    targetData.dateIndex[dStr] = buildDateIndexMeta(dayRecs, (dayRecs[0] && dayRecs[0].planTitle) || (targetData.dateIndex[dStr] && targetData.dateIndex[dStr].planTitle) || followSession.planName || '');
  } else {
    delete targetData.dateIndex[dStr];
  }
  const filePath = getDailyDateFilePath(roleName, dStr);
  let datePayload = buildSingleDatePayload(roleName, dStr);
  let curSha = dailyFileShas[filePath] || null;
  if (!curSha) {
    const meta = await fetchFile(filePath);
    if (meta.authError) return { success: false, authError: true };
    if (!meta.error && meta.sha) curSha = meta.sha;
  }
  let upDateRes = await updateFile(filePath, datePayload, curSha);
  if (!upDateRes.success && !upDateRes.authError && (upDateRes.status === 409 || upDateRes.status === 422)) {
    const latestMeta = await fetchFile(filePath);
    if (latestMeta.authError) return { success: false, authError: true };
    if (!latestMeta.error) {
      curSha = latestMeta.sha;
      datePayload = mergeDatePayloadOnConflict(roleName, dStr, datePayload, latestMeta.data);
      upDateRes = await updateFile(filePath, datePayload, curSha);
    }
  }
  if (upDateRes.success) {
    dailyFileShas[filePath] = upDateRes.sha;
    loadedDateKeys.add(`${roleName}|${dStr}`);
    const idxRes = await syncRoleDailyToCloud(roleName);
    if (!idxRes || !idxRes.success) {
      return {
        success: false,
        partialDateSaved: true,
        authError: !!(idxRes && idxRes.authError),
        status: idxRes && idxRes.status,
        message: (idxRes && idxRes.message) || '日历索引同步失败'
      };
    }
  }
  return upDateRes;
}

async function fetchRoleDateFromCloud(roleName, dateStr, force = false) {
  const key = `${roleName}|${dateStr}`;
  if (!GITHUB_TOKEN) return { ok: true, localOnly: true };
  if (!force && loadedDateKeys.has(key)) return { ok: true, cached: true };
  const filePath = getDailyDateFilePath(roleName, dateStr);
  const res = await fetchFile(filePath);
  if (res.authError) return { ok: false, authError: true };
  if (res.error) return { ok: false, error: true };
  const targetData = (roleName === '亲亲') ? dataQ : dataH;
  if (res.sha) dailyFileShas[filePath] = res.sha;
  if (res.data && Array.isArray(res.data.records)) {
    const others = (targetData.records || []).filter(r => r.date !== dateStr);
    const incoming = res.data.records.map(r => ({ ...r, author: roleName, date: r.date || dateStr }));
    targetData.records = [...incoming, ...others].sort((a, b) => (b.time || 0) - (a.time || 0));
    if (!targetData.dateIndex) targetData.dateIndex = {};
    if (incoming.length > 0) {
      targetData.dateIndex[dateStr] = buildDateIndexMeta(incoming, res.data.planTitle || (incoming[0] && incoming[0].planTitle) || '');
    }
    saveLocalCache();
  }
  loadedDateKeys.add(key);
  return { ok: true };
}

function loadDirtySyncFlags() {
  try {
    const raw = localStorage.getItem(DIRTY_SYNC_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      dirtySyncFlags = {
        dailyH: !!parsed.dailyH,
        dailyQ: !!parsed.dailyQ,
        planH: !!parsed.planH,
        planQ: !!parsed.planQ,
        dirtyDates: Array.isArray(parsed.dirtyDates) ? parsed.dirtyDates : []
      };
    }
  } catch (e) {}
}

function saveDirtySyncFlags() {
  try { localStorage.setItem(DIRTY_SYNC_KEY, JSON.stringify(dirtySyncFlags)); } catch (e) {}
}

function addDirtyDateFlag(roleName, dateStr) {
  if (!dateStr) return;
  if (!Array.isArray(dirtySyncFlags.dirtyDates)) dirtySyncFlags.dirtyDates = [];
  const k = `${roleName}|${dateStr}`;
  if (!dirtySyncFlags.dirtyDates.includes(k)) dirtySyncFlags.dirtyDates.push(k);
}

function removeDirtyDateFlag(roleName, dateStr) {
  if (!Array.isArray(dirtySyncFlags.dirtyDates)) return;
  const k = `${roleName}|${dateStr}`;
  dirtySyncFlags.dirtyDates = dirtySyncFlags.dirtyDates.filter(x => x !== k);
}

function hasPendingDirtySync() {
  return dirtySyncFlags.dailyH || dirtySyncFlags.dailyQ || dirtySyncFlags.planH || dirtySyncFlags.planQ || (Array.isArray(dirtySyncFlags.dirtyDates) && dirtySyncFlags.dirtyDates.length > 0);
}

function updateSyncBadgeUI(state, text) {
  const el = document.getElementById('syncStatusIndicator');
  if (!el) return;
  el.innerText = text;
  if (state === 'syncing') {
    el.className = 'text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 whitespace-nowrap shrink-0 cursor-pointer';
  } else if (state === 'synced') {
    el.className = 'text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap shrink-0 cursor-pointer';
  } else if (state === 'offline') {
    el.className = 'text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-300 whitespace-nowrap shrink-0 cursor-pointer';
  } else {
    el.className = 'text-[10px] font-medium text-slate-500 bg-white px-2 py-0.5 rounded-full border border-slate-200 whitespace-nowrap shrink-0 cursor-pointer';
  }
}

function queueCloudSync(kind, roleName) {
  const isHeng = (roleName !== '亲亲');
  if (kind === 'plan') {
    if (isHeng) dirtySyncFlags.planH = true; else dirtySyncFlags.planQ = true;
  } else {
    if (isHeng) dirtySyncFlags.dailyH = true; else dirtySyncFlags.dailyQ = true;
  }
  saveDirtySyncFlags();
  saveLocalCache();
  if (!GITHUB_TOKEN) {
    updateSyncBadgeUI('offline', '⚡本地已秒存');
    return;
  }
  updateSyncBadgeUI('syncing', '⚡秒存·同步中');
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => { flushCloudSyncQueue(false); }, 1200);
}

async function flushCloudSyncQueue(manualTrigger = false) {
  if (!GITHUB_TOKEN) {
    if (manualTrigger) showToast('当前为本地离线模式，数据已安全保存在本地缓存');
    updateSyncBadgeUI('offline', '⚡本地已存');
    return true;
  }
  if (isFlushingCloud) return false;
  if (!hasPendingDirtySync() && !manualTrigger) {
    updateSyncBadgeUI('synced', '☁️云端已同步');
    return true;
  }
  isFlushingCloud = true;
  updateSyncBadgeUI('syncing', '⚡云端同步中...');
  let allOk = true;
  try {
    if (Array.isArray(dirtySyncFlags.dirtyDates) && dirtySyncFlags.dirtyDates.length > 0) {
      const pendingList = [...dirtySyncFlags.dirtyDates];
      for (const entryKey of pendingList) {
        const [rName, dStr] = entryKey.split('|');
        if (rName && dStr) {
          const res = await syncRoleDailyDateToCloud(rName, dStr);
          if (res && res.success) removeDirtyDateFlag(rName, dStr);
          else allOk = false;
        }
      }
    }
    if (dirtySyncFlags.dailyH) {
      const res = await syncRoleDailyToCloud('哼哼');
      if (res.success) dirtySyncFlags.dailyH = false; else allOk = false;
    }
    if (dirtySyncFlags.dailyQ) {
      const res = await syncRoleDailyToCloud('亲亲');
      if (res.success) dirtySyncFlags.dailyQ = false; else allOk = false;
    }
    if (dirtySyncFlags.planH) {
      const res = await syncRolePlanToCloud('哼哼');
      if (res.success) dirtySyncFlags.planH = false; else allOk = false;
    }
    if (dirtySyncFlags.planQ) {
      const res = await syncRolePlanToCloud('亲亲');
      if (res.success) dirtySyncFlags.planQ = false; else allOk = false;
    }
    saveDirtySyncFlags();
    if (!hasPendingDirtySync() && manualTrigger) {
      await fetchAllData(true);
      lockReadonlyIdentityUI();
      renderFollowView();
      renderRecordsView();
    }
  } catch (e) {
    allOk = false;
  } finally {
    isFlushingCloud = false;
  }
  if (allOk && !hasPendingDirtySync()) {
    clearCloudSyncError();
    updateSyncBadgeUI('synced', '☁️云端已同步');
    if (manualTrigger) showToast('☁️ 云端数据已最新同步完成！');
    return true;
  }
  const isAuth = lastCloudSyncError && (lastCloudSyncError.status === 401 || lastCloudSyncError.status === 403);
  updateSyncBadgeUI('offline', isAuth ? '🔐权限/Token异常(点此处理)' : '📴待补传(点此重试)');
  if (manualTrigger) {
    if (isAuth) {
      openTokenModal(lastCloudSyncError.shortReason + '，请检查 Token 写入权限后重连');
    } else {
      const reason = lastCloudSyncError ? `（${lastCloudSyncError.shortReason}）` : '';
      showToast(`云端同步失败${reason}，数据已安全保存在本地`);
    }
  }
  return false;
}

window.addEventListener('online', () => {
  if (hasPendingDirtySync()) flushCloudSyncQueue(false);
});

function showBlockingSaveModal(title, sub) {
  const modal = document.getElementById('blockingSaveModal');
  const tEl = document.getElementById('blockingSaveTitle');
  const sEl = document.getElementById('blockingSaveSub');
  if (tEl) tEl.innerText = title || '正在保存中...';
  if (sEl) sEl.innerText = sub || '请稍候，保存完成前请勿操作';
  if (modal) modal.classList.remove('hidden');
}

function hideBlockingSaveModal() {
  const modal = document.getElementById('blockingSaveModal');
  if (modal) modal.classList.add('hidden');
}

async function withBlockingSave(title, sub, taskFn) {
  if (isBlockingActionRunning) return;
  isBlockingActionRunning = true;
  showBlockingSaveModal(title, sub);
  const startTs = Date.now();
  try {
    await taskFn();
  } catch (err) {
    console.error('withBlockingSave error:', err);
    showToast(`⚠️ 保存过程发生异常：${(err && err.message) ? err.message : '未知错误'}`);
  } finally {
    const elapsed = Date.now() - startTs;
    if (elapsed < 220) await new Promise(r => setTimeout(r, 220 - elapsed));
    hideBlockingSaveModal();
    isBlockingActionRunning = false;
  }
}

async function commitSingleRoleSync(kind, roleName, dateStr) {
  const isHeng = (roleName !== '亲亲');
  const flagKey = (kind === 'plan') ? (isHeng ? 'planH' : 'planQ') : (isHeng ? 'dailyH' : 'dailyQ');
  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }
  if (!GITHUB_TOKEN) {
    dirtySyncFlags[flagKey] = true;
    if (dateStr) addDirtyDateFlag(roleName, dateStr);
    saveDirtySyncFlags();
    updateSyncBadgeUI('offline', '⚡本地已保存');
    return false;
  }
  updateSyncBadgeUI('syncing', dateStr ? `⚡写入 ${dateStr}.json...` : '⚡同步云端中...');
  let res;
  if (kind === 'plan') res = await syncRolePlanToCloud(roleName);
  else if (dateStr) res = await syncRoleDailyDateToCloud(roleName, dateStr);
  else res = await syncRoleDailyToCloud(roleName);

  if (res && res.success) {
    dirtySyncFlags[flagKey] = false;
    if (dateStr) removeDirtyDateFlag(roleName, dateStr);
    saveDirtySyncFlags();
    clearCloudSyncError();
    updateSyncBadgeUI('synced', '☁️云端已同步');
    return true;
  } else if (res && res.authError) {
    dirtySyncFlags[flagKey] = true;
    if (dateStr && !res.partialDateSaved) addDirtyDateFlag(roleName, dateStr);
    if (dateStr && res.partialDateSaved) removeDirtyDateFlag(roleName, dateStr);
    saveDirtySyncFlags();
    const isPerm = (res.status === 403);
    updateSyncBadgeUI('offline', isPerm ? '🔐缺少写入权限(点此配置)' : '🔐Token失效(点此重连)');
    openTokenModal(isPerm
      ? 'GitHub 返回 403：当前 Token 缺少写入权限（请开启 repo 或 Contents: Read and write），数据已暂存本地'
      : 'GitHub Token 已失效或过期 (401)，数据已暂存本地，请重新连接');
    return false;
  }
  dirtySyncFlags[flagKey] = true;
  if (dateStr && !res.partialDateSaved) addDirtyDateFlag(roleName, dateStr);
  if (dateStr && res.partialDateSaved) removeDirtyDateFlag(roleName, dateStr);
  saveDirtySyncFlags();
  updateSyncBadgeUI('offline', '📴待补传(点此重试)');
  return false;
}

async function syncRolePlanToCloud(roleName) {
  const isHeng = (roleName !== '亲亲');
  const targetData = isHeng ? dataH : dataQ;
  const planPath = isHeng ? FILE_PLAN_H : FILE_PLAN_Q;
  let curSha = isHeng ? shaPlanH : shaPlanQ;
  let payload = buildPlanPayload(targetData);
  if (!curSha) {
    const meta = await fetchFile(planPath);
    if (meta.authError) return { success: false, authError: true };
    if (!meta.error && meta.sha) curSha = meta.sha;
  }
  let upRes = await updateFile(planPath, payload, curSha);
  if (!upRes.success && !upRes.authError && (upRes.status === 409 || upRes.status === 422)) {
    const latestMeta = await fetchFile(planPath);
    if (latestMeta.authError) return { success: false, authError: true };
    if (!latestMeta.error) {
      curSha = latestMeta.sha;
      payload = mergePlanPayloadOnConflict(roleName, latestMeta.data);
      upRes = await updateFile(planPath, payload, curSha);
    }
  }
  if (upRes.success) {
    if (isHeng) shaPlanH = upRes.sha; else shaPlanQ = upRes.sha;
  }
  return upRes;
}

async function syncRoleDailyToCloud(roleName) {
  const isHeng = (roleName !== '亲亲');
  const targetData = isHeng ? dataH : dataQ;
  const dailyPath = isHeng ? FILE_DAILY_H : FILE_DAILY_Q;
  let curSha = isHeng ? shaDailyH : shaDailyQ;
  let payload = buildDailyPayload(targetData);
  if (!curSha) {
    const meta = await fetchFile(dailyPath);
    if (meta.authError) return { success: false, authError: true };
    if (!meta.error && meta.sha) curSha = meta.sha;
  }
  let upRes = await updateFile(dailyPath, payload, curSha);
  if (!upRes.success && !upRes.authError && (upRes.status === 409 || upRes.status === 422)) {
    const latestMeta = await fetchFile(dailyPath);
    if (latestMeta.authError) return { success: false, authError: true };
    if (!latestMeta.error) {
      curSha = latestMeta.sha;
      payload = mergeDailyIndexOnConflict(roleName, latestMeta.data);
      upRes = await updateFile(dailyPath, payload, curSha);
    }
  }
  if (upRes.success) {
    if (isHeng) shaDailyH = upRes.sha; else shaDailyQ = upRes.sha;
  }
  return upRes;
}

async function fetchAllData(isBg = false) {
  if (!isBg) {
    isLoading = true;
    updateSyncBadgeUI('syncing', '⚡同步中...');
  }
  if (!GITHUB_TOKEN) {
    if (!myIdentity) myIdentity = '哼哼';
    isLoading = false;
    updateSyncBadgeUI('offline', '⚡本地已存');
    return true;
  }
  const [resPlanH, resPlanQ, resDailyH, resDailyQ] = await Promise.all([
    fetchFile(FILE_PLAN_H),
    fetchFile(FILE_PLAN_Q),
    fetchFile(FILE_DAILY_H),
    fetchFile(FILE_DAILY_Q)
  ]);
  if (resPlanH.authError || resPlanQ.authError || resDailyH.authError || resDailyQ.authError) {
    isLoading = false;
    updateSyncBadgeUI('offline', '🔐Token失效(点此重连)');
    showToast('GitHub Token 失效或无权限，请重新连接');
    if (!isBg) openTokenModal('GitHub Token 已失效或过期，请重新输入并连接');
    return false;
  }
  const curIsQ = (myIdentity === '亲亲');
  const myRoleFailed = curIsQ ? (resPlanQ.error && resDailyQ.error) : (resPlanH.error && resDailyH.error);
  if (myRoleFailed) {
    if (!isBg) showToast('云端连接暂不可用，已启用本地缓存（点右上角可重连）');
    isLoading = false;
    updateSyncBadgeUI('offline', '📴连接失败(点此重连)');
    return false;
  }
  if (!resPlanH.error) shaPlanH = resPlanH.sha;
  if (!resPlanQ.error) shaPlanQ = resPlanQ.sha;
  if (!resDailyH.error) shaDailyH = resDailyH.sha;
  if (!resDailyQ.error) shaDailyQ = resDailyQ.sha;
  const prevRecsH = Array.isArray(dataH.records) ? dataH.records : [];
  const prevRecsQ = Array.isArray(dataQ.records) ? dataQ.records : [];
  const prevIdxH = (dataH.dateIndex && typeof dataH.dateIndex === 'object') ? { ...dataH.dateIndex } : {};
  const prevIdxQ = (dataQ.dateIndex && typeof dataQ.dateIndex === 'object') ? { ...dataQ.dateIndex } : {};
  const dirtyDateSet = new Set(Array.isArray(dirtySyncFlags.dirtyDates) ? dirtySyncFlags.dirtyDates : []);
  dataH = normalizeRoleData(resPlanH.data, '哼哼', resDailyH.data);
  dataQ = normalizeRoleData(resPlanQ.data, '亲亲', resDailyQ.data);
  invalidateExerciseCache();

  const mergePreserved = (freshRecs, prevRecs, roleName, roleData) => {
    const map = new Map();
    freshRecs.forEach(r => {
      const idKey = String(r && (r.id || r.time));
      if (r && !recentlyDeletedIds.has(idKey)) map.set(idKey, r);
    });
    prevRecs.forEach(r => {
      if (!r || !r.date) return;
      const idKey = String(r.id || r.time);
      if (recentlyDeletedIds.has(idKey)) return;
      const k = `${roleName}|${r.date}`;
      const hasInIndex = !!(roleData && roleData.dateIndex && roleData.dateIndex[r.date] && roleData.dateIndex[r.date].count > 0);
      if (loadedDateKeys.has(k) || dirtyDateSet.has(k) || hasInIndex) {
        if (!map.has(idKey)) map.set(idKey, r);
      }
    });
    return Array.from(map.values()).sort((a, b) => (b.time || 0) - (a.time || 0));
  };

  dataH.records = mergePreserved(dataH.records, prevRecsH, '哼哼', dataH);
  dataQ.records = mergePreserved(dataQ.records, prevRecsQ, '亲亲', dataQ);
  dirtyDateSet.forEach(k => {
    const [rName, dStr] = k.split('|');
    if (rName === '哼哼' && prevIdxH[dStr]) dataH.dateIndex[dStr] = prevIdxH[dStr];
    if (rName === '亲亲' && prevIdxQ[dStr]) dataQ.dateIndex[dStr] = prevIdxQ[dStr];
  });
  const storedId = localStorage.getItem('loveGacha_myIdentity');
  if (storedId === '哼哼' || storedId === '亲亲') {
    myIdentity = storedId;
  } else {
    myIdentity = '哼哼';
    localStorage.setItem('loveGacha_myIdentity', myIdentity);
  }
  const curToday = getTodayStr();
  const activeDateToFetch = (document.getElementById('logDateInput') && document.getElementById('logDateInput').value) || curToday;
  await Promise.all([
    fetchRoleDateFromCloud(myIdentity, curToday, !isBg),
    activeDateToFetch !== curToday ? fetchRoleDateFromCloud(myIdentity, activeDateToFetch, false) : Promise.resolve(),
    (logbookSelectedDate && logbookSelectedDate !== curToday && logbookSelectedDate !== activeDateToFetch)
      ? fetchRoleDateFromCloud(myIdentity, logbookSelectedDate, false)
      : Promise.resolve()
  ]);
  saveLocalCache();
  isLoading = false;
  updateSyncBadgeUI('synced', '☁️云端按日期已同步');
  prefetchRecentTrainedDates(14);
  return true;
}

async function prefetchRecentTrainedDates(days = 14) {
  if (!GITHUB_TOKEN || isPrefetchingRecent) return;
  isPrefetchingRecent = true;
  try {
    const nowMs = Date.now();
    const tasks = [];
    const rolesToCheck = [[myIdentity, getMyData(), days], [myIdentity === '亲亲' ? '哼哼' : '亲亲', myIdentity === '亲亲' ? dataH : dataQ, 7]];
    rolesToCheck.forEach(([rName, rData, rDays]) => {
      const rCutoff = nowMs - rDays * 24 * 3600 * 1000;
      const idx = (rData && rData.dateIndex) ? rData.dateIndex : {};
      Object.keys(idx).sort((a, b) => b.localeCompare(a)).forEach(dStr => {
        if (!idx[dStr] || idx[dStr].count <= 0) return;
        const t = new Date(dStr + 'T12:00:00').getTime();
        if (!isNaN(t) && t >= rCutoff && !loadedDateKeys.has(`${rName}|${dStr}`)) {
          tasks.push([rName, dStr]);
        }
      });
    });
    let fetchedAny = false;
    for (let i = 0; i < tasks.length; i += 3) {
      const batch = tasks.slice(i, i + 3);
      const results = await Promise.all(batch.map(([r, d]) => fetchRoleDateFromCloud(r, d, false)));
      if (results.some(res => res && res.ok && !res.cached)) fetchedAny = true;
    }
    if (fetchedAny) {
      saveLocalCache();
      lockReadonlyIdentityUI();
      renderFollowView();
      renderRecordsView();
    }
  } finally {
    isPrefetchingRecent = false;
  }
}

function startPolling() {
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(async () => {
    if (isBlockingActionRunning || isFlushingCloud || hasPendingDirtySync()) return;
    if (await fetchAllData(true)) {
      lockReadonlyIdentityUI();
      renderFollowView();
      renderRecordsView();
      renderPlansSubView();
      renderCustomExSubView();
    }
  }, 60000);
}

function loadLocalCache() {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.dataH) dataH = normalizeRoleData(parsed.dataH, '哼哼', parsed.dataH);
      if (parsed.dataQ) dataQ = normalizeRoleData(parsed.dataQ, '亲亲', parsed.dataQ);
      invalidateExerciseCache();
    }
  } catch (e) {}
}

function saveLocalCache() {
  try { localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify({ dataH, dataQ })); } catch (e) {}
}

function onSyncBadgeClick() {
  const badgeEl = document.getElementById('syncStatusIndicator');
  const txt = badgeEl ? badgeEl.innerText : '';
  if (!GITHUB_TOKEN || txt.includes('失效') || txt.includes('权限')) {
    openTokenModal();
  } else {
    flushCloudSyncQueue(true);
  }
}

function openTokenModal(reasonMsg) {
  const inEl = document.getElementById('githubTokenInput');
  if (inEl) inEl.value = GITHUB_TOKEN || '';
  const subEl = document.getElementById('tokenModalSubText');
  if (subEl && reasonMsg) {
    subEl.innerText = reasonMsg;
    subEl.className = 'text-[10.5px] text-amber-400 font-bold';
  } else if (subEl) {
    subEl.innerText = '仅保存在本机浏览器缓存 · 建议用单仓库 Contents 读写 Token';
    subEl.className = 'text-[10.5px] text-slate-400';
  }
  const statusBox = document.getElementById('tokenConnStatusBox');
  if (statusBox) {
    if (lastCloudSyncError) {
      statusBox.innerHTML = `⚠️ <strong class="text-amber-400">最近一次上传失败 (${escapeHtml(lastCloudSyncError.time)})：</strong>${escapeHtml(lastCloudSyncError.shortReason)}${lastCloudSyncError.filePath ? `<br><span class="text-[10px] text-slate-400">目标文件：${escapeHtml(lastCloudSyncError.filePath)}</span>` : ''}${lastCloudSyncError.rawMsg ? `<br><span class="text-[10px] text-slate-400">GitHub 返回：${escapeHtml(lastCloudSyncError.rawMsg)}</span>` : ''}`;
    } else if (GITHUB_TOKEN) {
      statusBox.innerHTML = '✅ 当前已保存 GitHub Token，可点击下方按钮重新检测并同步云端。';
    }
  }
  document.getElementById('tokenModal').classList.remove('hidden');
}

function closeTokenModal() {
  document.getElementById('tokenModal').classList.add('hidden');
}

async function saveAndTestToken() {
  const rawVal = (document.getElementById('githubTokenInput').value || '');
  const inputToken = sanitizeTokenStr(rawVal);
  if (!inputToken) {
    showToast('请输入有效的 GitHub Token（仅支持英文与数字字符）');
    return;
  }
  const btn = document.getElementById('tokenSubmitBtn');
  const statusBox = document.getElementById('tokenConnStatusBox');
  if (btn) { btn.innerText = '🔄 正在验证 GitHub 连接...'; btn.disabled = true; }
  let response = null;
  let netErrMsg = '';
  try {
    const reqUrl = `https://api.github.com/repos/${OWNER_REPO}?t=${Date.now()}`;
    response = await githubApiFetch(reqUrl, { method: 'GET' }, inputToken);
  } catch (err) {
    netErrMsg = (err && err.message) ? err.message : 'NetworkError';
  }
  if (!response) {
    if (statusBox) {
      statusBox.innerHTML = `📴 <strong class="text-amber-400">无法连接到 api.github.com</strong>（${escapeHtml(netErrMsg)}）。请检查当前网络是否可直连 GitHub 或开启代理后重试。`;
    }
    showToast('无法连接 GitHub API，请检查网络/代理');
    if (btn) { btn.innerText = '⚡ 连接验证并同步云端'; btn.disabled = false; }
    return;
  }
  if (!response.ok) {
    if (statusBox) {
      statusBox.innerHTML = `❌ <strong class="text-rose-400">GitHub 拒绝连接 (HTTP ${response.status})</strong>：请检查 Token 是否过期或拼写完整。`;
    }
    showToast(`连接失败 (HTTP ${response.status})，请检查 Token`);
    if (btn) { btn.innerText = '⚡ 连接验证并同步云端'; btn.disabled = false; }
    return;
  }
  const repoInfo = await response.json().catch(() => ({}));
  const canPush = !(repoInfo && repoInfo.permissions && repoInfo.permissions.push === false);
  if (!canPush) {
    if (statusBox) {
      statusBox.innerHTML = '⚠️ <strong class="text-amber-400">Token 仅有只读权限</strong>：请使用具备 <code>repo</code> / <code>Contents: Read and write</code> 权限的 Token。';
    }
    showToast('Token 缺少写入权限，无法上传数据');
    if (btn) { btn.innerText = '⚡ 连接验证并同步云端'; btn.disabled = false; }
    return;
  }
  GITHUB_TOKEN = inputToken;
  localStorage.setItem('loveGacha_githubToken', inputToken);
  if (statusBox) {
    statusBox.innerHTML = '✅ <strong class="text-emerald-400">GitHub 云端读写连接验证通过！</strong> 正在同步数据...';
  }
  showToast('🎉 GitHub 云端连接成功！');
  closeTokenModal();
  try {
    if (hasPendingDirtySync()) await flushCloudSyncQueue(false);
    await fetchAllData(false);
    refreshRoleDynamicMeta();
    lockReadonlyIdentityUI();
    initFollowSessionFromPlan('');
    renderFollowView();
    renderRecordsView();
    renderPlansSubView();
    if (!localStorage.getItem('loveGacha_myIdentity')) openIdentityModal();
  } catch (uiErr) {
    console.error('Post-connect sync UI error:', uiErr);
  } finally {
    if (btn) { btn.innerText = '⚡ 连接验证并同步云端'; btn.disabled = false; }
  }
}

function openIdentityModal() {
  renderIdentityModalUI();
  document.getElementById('identityModal').classList.remove('hidden');
}

function closeIdentityModal() {
  document.getElementById('identityModal').classList.add('hidden');
}

function renderIdentityModalUI() {
  const isQ = (myIdentity === '亲亲');
  const btnH = document.getElementById('roleBtn_heng');
  const btnQ = document.getElementById('roleBtn_qin');
  const tagH = document.getElementById('roleTag_heng');
  const tagQ = document.getElementById('roleTag_qin');
  if (btnH && btnQ) {
    btnH.className = !isQ
      ? 'p-3 rounded-2xl border-2 text-left transition active:scale-95 space-y-1 bg-blue-950/80 border-blue-500 shadow-md'
      : 'p-3 rounded-2xl border-2 text-left transition active:scale-95 space-y-1 bg-slate-800/60 border-slate-700 opacity-80';
    btnQ.className = isQ
      ? 'p-3 rounded-2xl border-2 text-left transition active:scale-95 space-y-1 bg-emerald-950/80 border-emerald-500 shadow-md'
      : 'p-3 rounded-2xl border-2 text-left transition active:scale-95 space-y-1 bg-slate-800/60 border-slate-700 opacity-80';
  }
  if (tagH && tagQ) {
    tagH.innerText = !isQ ? '当前使用' : '点此切换';
    tagH.className = !isQ ? 'px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9.5px] font-black' : 'px-1.5 py-0.5 rounded bg-slate-700 text-slate-300 text-[9.5px] font-bold';
    tagQ.innerText = isQ ? '当前使用' : '点此切换';
    tagQ.className = isQ ? 'px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 text-[9.5px] font-black' : 'px-1.5 py-0.5 rounded bg-slate-700 text-slate-300 text-[9.5px] font-bold';
  }
  const cloudTxt = document.getElementById('modalCloudStatusText');
  if (cloudTxt) {
    if (!GITHUB_TOKEN) {
      cloudTxt.innerText = '未配置 Token (离线模式)';
      cloudTxt.className = 'font-bold text-amber-400';
    } else if (hasPendingDirtySync()) {
      cloudTxt.innerText = '有待同步记录 (点下方立即同步)';
      cloudTxt.className = 'font-bold text-blue-400';
    } else {
      cloudTxt.innerText = '☁️ GitHub 云端已连接';
      cloudTxt.className = 'font-bold text-emerald-400';
    }
  }
}

function setFitnessIdentity(roleName) {
  myIdentity = (roleName === '亲亲') ? '亲亲' : '哼哼';
  localStorage.setItem('loveGacha_myIdentity', myIdentity);
  refreshRoleDynamicMeta();
  lockReadonlyIdentityUI();
  initFollowSessionFromPlan('');
  renderFollowView();
  renderRecordsView();
  renderPlansSubView();
  renderSingleActionView();
  renderIdentityModalUI();
  closeIdentityModal();
  showToast(`⚡ 已切换训练角色为：${ROLES[myIdentity].desc}`);
}

function exportStandaloneBackupJSON() {
  try {
    const payload = {
      app: 'fitness_standalone_v10',
      exportedAt: new Date().toISOString(),
      myIdentity,
      dataH,
      dataQ
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fitness_backup_${getTodayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('📥 已导出全量训练与计划备份 JSON 文件');
  } catch (e) {
    showToast('导出备份失败');
  }
}

function importStandaloneBackupJSON(ev) {
  const file = ev && ev.target && ev.target.files ? ev.target.files[0] : null;
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const parsed = JSON.parse(e.target.result);
      if (parsed.dataH) dataH = normalizeRoleData(parsed.dataH, '哼哼', parsed.dataH);
      if (parsed.dataQ) dataQ = normalizeRoleData(parsed.dataQ, '亲亲', parsed.dataQ);
      invalidateExerciseCache();
      if (parsed.myIdentity === '哼哼' || parsed.myIdentity === '亲亲') {
        myIdentity = parsed.myIdentity;
        localStorage.setItem('loveGacha_myIdentity', myIdentity);
      }
      (dataH.records || []).forEach(r => { if (r && r.date) addDirtyDateFlag('哼哼', r.date); });
      (dataQ.records || []).forEach(r => { if (r && r.date) addDirtyDateFlag('亲亲', r.date); });
      saveDirtySyncFlags();
      saveLocalCache();
      refreshRoleDynamicMeta();
      lockReadonlyIdentityUI();
      initFollowSessionFromPlan('');
      renderFollowView();
      renderRecordsView();
      renderPlansSubView();
      renderCustomExSubView();
      closeIdentityModal();
      queueCloudSync('daily', '哼哼');
      queueCloudSync('plan', '哼哼');
      queueCloudSync('daily', '亲亲');
      queueCloudSync('plan', '亲亲');
      showToast('📤 备份数据恢复成功！已加入双人云端补传队列');
    } catch (err) {
      showToast('备份文件格式无效');
    }
  };
  reader.readAsText(file);
}
