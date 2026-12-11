// 核心交互控制器：日期/计时、专注跟练弹窗、日历记录本、计划管理、动作库与引导启动

function formatDateYYYYMMDD(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function getTodayStr() {
  return formatDateYYYYMMDD(new Date());
}

let lastKnownTodayStr = getTodayStr();
let logbookCalYear = new Date().getFullYear();
let logbookCalMonth = new Date().getMonth();
let logbookSelectedDate = getTodayStr();
let isLogbookDateLoading = false;
let currentMainTab = 'follow';
let currentRecordSubTab = 'logbook';
let currentWeekOffset = 0;
let editingPlanObj = null;
let editingPlanItemIdx = -1;
let planAddCategory = 'back';
let showOnlyCurrentRoleInLog = true;

let stopwatchBaseSec = 0;
let stopwatchStartEpochMs = 0;
let restEndEpochMs = 0;
let restTotalSec = 90;
let restRemainSec = 0;
let lastCompletedSetIdx = 0;
let activeSetStartEpochMs = 0;
let activeRestStartEpochMs = 0;
let activeRestItemExId = '';
let activeTrainingSetIdx = 0;
let masterTimerInterval = null;
let wakeLockSentinel = null;
let guidedModalMode = 'work';

let lastTodayWorkoutPersistMs = 0;
let lastHeroBtnResumeState = null;
let cachedResumeMeta = null;
let persistTodayDebounceTimer = null;
let appBooted = false;
let toastHideTimer = null;

let followSession = {
  planId: '',
  planName: '',
  currentIdx: 0,
  elapsedSec: 0,
  stopwatchRunning: false,
  items: []
};
let followAddCat = 'back';

function formatDurationCN(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s <= 0) return '0秒';
  if (s < 60) return `${s}秒`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}时${m}分`;
  return rem > 0 ? `${m}分${rem}秒` : `${m}分`;
}

function formatHHMMSS(ms) {
  const d = new Date(ms || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function finalizeActiveRestDuration(nowMs) {
  if (activeRestStartEpochMs > 0) {
    const curItem = getFollowActiveItem();
    if (curItem && curItem.exId === activeRestItemExId && curItem.setsList[lastCompletedSetIdx]) {
      const st = curItem.setsList[lastCompletedSetIdx];
      if (!st.restSec || st.restSec <= 0) {
        st.restSec = Math.max(1, Math.min(900, Math.round((nowMs - activeRestStartEpochMs) / 1000)));
      }
    }
    activeRestStartEpochMs = 0;
    activeRestItemExId = '';
  }
}

function getMondayOfDate(dateStr, weekOffset = 0) {
  const base = dateStr ? new Date(dateStr + 'T12:00:00') : new Date();
  const d = isNaN(base.getTime()) ? new Date() : base;
  const day = d.getDay();
  const diffToMon = (day === 0 ? -6 : 1 - day) + (weekOffset * 7);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMon, 12, 0, 0);
}

function getWeekDatesList() {
  const mon = getMondayOfDate(getTodayStr(), currentWeekOffset);
  return WEEKDAY_LABELS.map(item => {
    const dt = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + item.offset, 12, 0, 0);
    const dateStr = formatDateYYYYMMDD(dt);
    const mmdd = `${dt.getMonth() + 1}/${dt.getDate()}`;
    return { ...item, dateStr, mmdd, dayNum: dt.getDate() };
  });
}

function shiftWeekOffset(delta) {
  if (delta === 0) currentWeekOffset = 0;
  else currentWeekOffset += delta;
  const wkList = getWeekDatesList();
  const curToday = getTodayStr();
  const targetDay = wkList.find(d => d.dateStr === curToday) || wkList[0];
  if (targetDay) selectWeekDate(targetDay.dateStr, false);
}

async function selectWeekDate(dateStr, showMsg = true) {
  const dateIn = document.getElementById('logDateInput');
  if (dateIn) dateIn.value = dateStr;
  if (GITHUB_TOKEN && !loadedDateKeys.has(`${myIdentity}|${dateStr}`)) {
    await fetchRoleDateFromCloud(myIdentity, dateStr, false);
  }
  const myData = getMyData();
  const dayRecs = (myData.records || []).filter(r => r.date === dateStr);
  if (dayRecs.length > 0) {
    const partCount = {};
    dayRecs.forEach(r => {
      if (r.part && r.part !== 'warmup' && r.part !== 'stretch') {
        partCount[r.part] = (partCount[r.part] || 0) + (Number(r.sets) || 1);
      }
    });
    const topPart = Object.keys(partCount).sort((a, b) => partCount[b] - partCount[a])[0];
    const role = (myIdentity === '亲亲') ? '亲亲' : '哼哼';
    let matchSuffix = '';
    if (topPart === 'back') matchSuffix = 'pull';
    else if (topPart === 'legs') matchSuffix = 'legs';
    else if (topPart === 'chest') matchSuffix = 'push';
    if (matchSuffix) {
      const matchedPlan = (myData.plans || []).find(p => p.id === `plan_${role}_${matchSuffix}`);
      if (matchedPlan && followSession.planId !== matchedPlan.id) {
        initFollowSessionFromPlan(matchedPlan.id);
      }
    }
  }
  renderFollowView();
  renderRecordsView();
  if (showMsg) {
    const wkItem = getWeekDatesList().find(x => x.dateStr === dateStr);
    const label = wkItem ? `${wkItem.short} (${wkItem.mmdd})` : dateStr;
    showToast(`已切换至 ${label} · 完成 ${dayRecs.length} 项训练`);
  }
}

function openLogbookForDate(dateStr) {
  switchMainTab('records');
  switchRecordSubTab('logbook');
  selectLogbookCalendarDate(dateStr, false);
}

function loadDayRecordsIntoFollowSession(dateStr) {
  const myData = getMyData();
  const dayRecs = (myData.records || []).filter(r => r.date === dateStr);
  if (!dayRecs.length) {
    showToast('当日暂无已打卡动作可载入');
    return;
  }
  followSession.planName = `${dateStr} 当日实训复盘`;
  followSession.currentIdx = 0;
  followSession.items = dayRecs.slice().reverse().map(r => {
    const totalSets = Math.max(1, Number(r.sets) || 4);
    const setsList = [];
    for (let s = 1; s <= totalSets; s++) {
      setsList.push({
        setNo: s,
        type: '正式',
        weight: Number(r.weight) || 0,
        reps: Number(r.reps) || 10,
        rpe: '到位(RIR2)',
        done: true
      });
    }
    return {
      exId: r.exerciseId || 'pull_up',
      name: r.exerciseName || '训练动作',
      part: r.part || 'back',
      unit: r.unit || '次',
      note: r.note || '',
      savedToCloud: true,
      setsList
    };
  });
  renderFollowView();
  showToast(`已将 ${dateStr} 的 ${dayRecs.length} 项训练内容载入跟练列表`);
}

function renderWeeklyScheduleBar() {
  const bar = document.getElementById('weeklyScheduleBar');
  if (!bar) return;
  const curToday = getTodayStr();
  const selDate = (document.getElementById('logDateInput') && document.getElementById('logDateInput').value) || curToday;
  const wkList = getWeekDatesList();
  const myData = getMyData();
  const myRecs = myData.records || [];
  const dateIdx = myData.dateIndex || {};
  const titleEl = document.getElementById('weekRangeTitleText');
  if (titleEl && wkList.length === 7) {
    const prefix = currentWeekOffset === 0 ? '本周' : (currentWeekOffset === -1 ? '上周' : `${currentWeekOffset > 0 ? '+' : ''}${currentWeekOffset}周`);
    titleEl.innerText = `${prefix}训练日历 (${wkList[0].mmdd} - ${wkList[6].mmdd})`;
  }
  bar.innerHTML = wkList.map(item => {
    const isSelected = (item.dateStr === selDate);
    const isToday = (item.dateStr === curToday);
    const dayRecs = myRecs.filter(r => r.date === item.dateStr);
    const idxMeta = dateIdx[item.dateStr];
    const hasTrained = dayRecs.length > 0 || !!(idxMeta && idxMeta.count > 0);
    const totalSets = dayRecs.length > 0
      ? dayRecs.reduce((acc, r) => acc + (Number(r.sets) || 0), 0)
      : (idxMeta ? Number(idxMeta.totalSets) || 0 : 0);
    let cls = 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100';
    if (isSelected) cls = 'bg-slate-900 text-white border-slate-900 font-extrabold shadow-sm';
    else if (hasTrained) cls = 'bg-emerald-50 text-emerald-800 border-emerald-300 font-bold';
    else if (isToday) cls = 'bg-blue-50 text-blue-700 border-blue-300 font-bold';
    return `
      <button type="button" onclick="selectWeekDate('${item.dateStr}')" class="py-1.5 px-0.5 rounded-xl border text-[10px] leading-tight flex flex-col items-center justify-center gap-0.5 transition active:scale-95 ${cls}">
        <span class="font-bold">${item.short}${isToday ? '·今' : ''}</span>
        <span class="text-[9px] opacity-85">${hasTrained ? `✓${totalSets}组` : item.mmdd}</span>
      </button>
    `;
  }).join('');
  renderSelectedDayDetailPanel(selDate, wkList);
}

function renderSelectedDayDetailPanel(selDate, wkList) {
  const panel = document.getElementById('selectedDayDetailPanel');
  if (!panel) return;
  const curToday = getTodayStr();
  const myData = getMyData();
  const dayRecs = (myData.records || []).filter(r => r.date === selDate);
  const idxMeta = myData.dateIndex && myData.dateIndex[selDate];
  const wkItem = (wkList || []).find(x => x.dateStr === selDate);
  const dayTitle = wkItem ? `${wkItem.short} (${selDate})` : selDate;

  // 当天尚未打卡时隐藏摘要框，保持跟练主页清爽
  if (selDate === curToday && dayRecs.length === 0 && !(idxMeta && idxMeta.count > 0)) {
    panel.classList.add('hidden');
    panel.innerHTML = '';
    return;
  }
  panel.classList.remove('hidden');

  if (dayRecs.length > 0) {
    const totalSets = dayRecs.reduce((s, r) => s + (Number(r.sets) || 0), 0);
    const totalVol = Math.round(dayRecs.reduce((s, r) => s + (Number(r.volume) || 0), 0));
    const sumExSec = dayRecs.reduce((s, r) => s + (Number(r.exerciseDurationSec) || 0), 0);
    const maxSessSec = Math.max(0, ...dayRecs.map(r => Number(r.sessionTotalSec) || 0));
    const dayTotalSec = Math.max(maxSessSec, sumExSec);
    const itemsHtml = dayRecs.slice(0, 5).map((r, i) => `
      <div onclick="openExerciseAnimModal('${escapeJsAttr(r.exerciseId)}')" class="flex items-center justify-between py-1 px-2 rounded-lg bg-white border border-slate-200/80 text-[10.5px] cursor-pointer hover:border-blue-300">
        <span class="font-bold text-slate-800 truncate">${i + 1}. ${escapeHtml(cleanDisplayExName(r.exerciseName))}</span>
        <span class="text-blue-600 font-bold shrink-0 ml-2">${r.sets}组×${r.reps}${escapeHtml(r.unit || '次')}${r.weight > 0 ? ` · ${r.weight}kg` : ''}</span>
      </div>
    `).join('');
    panel.innerHTML = `
      <div class="flex items-center justify-between gap-1">
        <span class="font-extrabold text-slate-900">📅 ${escapeHtml(dayTitle)} 已完成记录</span>
        <span class="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">${dayRecs.length}项 · ${totalSets}组${dayTotalSec > 0 ? ` · ${formatDurationCN(dayTotalSec)}` : ` · ${totalVol}kg`}</span>
      </div>
      <div class="space-y-1 max-h-28 overflow-y-auto custom-scroll pr-0.5">${itemsHtml}</div>
      <div class="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-200/70 text-[10px]">
        <button type="button" onclick="openLogbookForDate('${selDate}')" class="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700 font-bold">查看记录本</button>
        ${selDate === curToday ? `<button type="button" onclick="loadDayRecordsIntoFollowSession('${selDate}')" class="px-2 py-0.5 rounded bg-blue-600 text-white font-bold">载入复盘</button>` : ''}
      </div>
    `;
  } else if (idxMeta && idxMeta.count > 0) {
    panel.innerHTML = `
      <div class="flex items-center justify-between gap-2 text-[10.5px]">
        <span class="font-bold text-slate-800 truncate">📅 ${escapeHtml(dayTitle)} · ${escapeHtml(idxMeta.planTitle || idxMeta.shortTitle || '已归档')} (${idxMeta.count}项/${idxMeta.totalSets || 0}组)</span>
        <button type="button" onclick="selectWeekDate('${selDate}', false)" class="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold shrink-0">读取明细</button>
      </div>
    `;
  } else {
    panel.innerHTML = `
      <div class="flex items-center justify-between gap-2 text-[10.5px] text-slate-500">
        <span>📅 ${escapeHtml(dayTitle)} · 当日暂无打卡记录</span>
        <button type="button" onclick="selectWeekDate('${curToday}', false)" class="px-2 py-0.5 rounded bg-blue-50 text-blue-600 border border-blue-200 text-[10px] font-bold shrink-0">回今天</button>
      </div>
    `;
  }
}

async function requestScreenWakeLock() {
  const badge = document.getElementById('wakeLockBadge');
  try {
    if ('wakeLock' in navigator && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      if (badge) {
        badge.innerText = '屏幕常亮中';
        badge.className = 'text-[9.5px] px-1.5 py-0.5 rounded-full bg-emerald-600 text-white font-bold whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition';
      }
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
        if (badge) {
          badge.innerText = '防锁屏';
          badge.className = 'text-[9.5px] px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-600 border border-slate-300/70 font-bold whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition';
        }
      });
    }
  } catch (e) {}
}

function unlockBackgroundAudioKeepAlive() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume();
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    gain.gain.value = 0.00001;
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + 0.05);
  } catch (e) {}
}

function initCachedResumeMeta() {
  try {
    const raw = localStorage.getItem(TODAY_WORKOUT_KEY);
    if (!raw) { cachedResumeMeta = null; return; }
    const parsed = JSON.parse(raw);
    if (parsed && parsed.date && parsed.role && parsed.lastActiveAtMs) {
      cachedResumeMeta = { date: parsed.date, role: parsed.role, lastActiveAtMs: Number(parsed.lastActiveAtMs) || 0 };
    } else {
      cachedResumeMeta = null;
    }
  } catch (e) { cachedResumeMeta = null; }
}

function hasResumableTodayWorkout(roleName) {
  if (!cachedResumeMeta) return false;
  const targetRole = roleName || myIdentity;
  if (cachedResumeMeta.date !== getTodayStr() || cachedResumeMeta.role !== targetRole) return false;
  return cachedResumeMeta.lastActiveAtMs > 0 && (Date.now() - cachedResumeMeta.lastActiveAtMs) < TODAY_WORKOUT_RESUME_MS;
}

function saveTodayWorkoutLocal(nowMs) {
  try {
    const ts = nowMs || Date.now();
    const curToday = getTodayStr();
    lastTodayWorkoutPersistMs = ts;
    cachedResumeMeta = { date: curToday, role: myIdentity, lastActiveAtMs: ts };
    localStorage.setItem(TODAY_WORKOUT_KEY, JSON.stringify({
      date: curToday,
      role: myIdentity,
      lastActiveAtMs: ts,
      planId: followSession.planId || '',
      planName: followSession.planName || '',
      currentIdx: followSession.currentIdx || 0,
      items: followSession.items || [],
      stopwatchBaseSec,
      stopwatchStartEpochMs,
      restEndEpochMs,
      restTotalSec,
      activeSetStartEpochMs
    }));
  } catch (e) {}
}

function schedulePersistTodayWorkout() {
  const selDate = (document.getElementById('logDateInput') && document.getElementById('logDateInput').value) || getTodayStr();
  if (selDate !== getTodayStr()) return;
  if (persistTodayDebounceTimer) clearTimeout(persistTodayDebounceTimer);
  persistTodayDebounceTimer = setTimeout(() => {
    persistTodayDebounceTimer = null;
    saveTodayWorkoutLocal(Date.now());
  }, 400);
}

function getResumableTodayWorkout(roleName) {
  try {
    const raw = localStorage.getItem(TODAY_WORKOUT_KEY);
    if (!raw) { cachedResumeMeta = null; return null; }
    const parsed = JSON.parse(raw);
    const targetRole = roleName || myIdentity;
    if (!parsed || parsed.date !== getTodayStr() || parsed.role !== targetRole) return null;
    const lastTs = Number(parsed.lastActiveAtMs) || 0;
    if (!lastTs || (Date.now() - lastTs) >= TODAY_WORKOUT_RESUME_MS) return null;
    cachedResumeMeta = { date: parsed.date, role: parsed.role, lastActiveAtMs: lastTs };
    return parsed;
  } catch (e) { return null; }
}

function clearTodayWorkoutLocal() {
  try { localStorage.removeItem(TODAY_WORKOUT_KEY); } catch (e) {}
  lastTodayWorkoutPersistMs = 0;
  cachedResumeMeta = null;
  if (persistTodayDebounceTimer) { clearTimeout(persistTodayDebounceTimer); persistTodayDebounceTimer = null; }
}

function restoreTodayWorkoutFromLocal(saved) {
  if (!saved) return false;
  if (saved.planId) followSession.planId = saved.planId;
  if (saved.planName) followSession.planName = saved.planName;
  if (Array.isArray(saved.items) && saved.items.length > 0) {
    followSession.items = saved.items;
    followSession.currentIdx = Math.max(0, Math.min(Number(saved.currentIdx) || 0, saved.items.length - 1));
  }
  const selEl = document.getElementById('followPlanSelect');
  if (selEl && followSession.planId) selEl.value = followSession.planId;
  stopwatchBaseSec = Number(saved.stopwatchBaseSec) || 0;
  stopwatchStartEpochMs = Number(saved.stopwatchStartEpochMs) || 0;
  restEndEpochMs = Number(saved.restEndEpochMs) || 0;
  restTotalSec = Number(saved.restTotalSec) || 90;
  activeSetStartEpochMs = Number(saved.activeSetStartEpochMs) || 0;
  followSession.stopwatchRunning = (stopwatchStartEpochMs > 0);
  ensureMasterTimerRunning();
  syncMasterTimersNow();
  return true;
}

function saveTimerStateToStorage() {
  try {
    localStorage.setItem(TIMER_PERSIST_KEY, JSON.stringify({
      stopwatchBaseSec, stopwatchStartEpochMs, restEndEpochMs, restTotalSec
    }));
  } catch (e) {}
}

function restoreTimerStateFromStorage() {
  try {
    const resumable = getResumableTodayWorkout(myIdentity);
    if (!resumable) {
      stopwatchBaseSec = 0;
      stopwatchStartEpochMs = 0;
      restEndEpochMs = 0;
      restTotalSec = 90;
      followSession.elapsedSec = 0;
      followSession.stopwatchRunning = false;
      syncMasterTimersNow();
      return;
    }
    const raw = localStorage.getItem(TIMER_PERSIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      stopwatchBaseSec = Number(parsed.stopwatchBaseSec) || 0;
      stopwatchStartEpochMs = Number(parsed.stopwatchStartEpochMs) || 0;
      restEndEpochMs = Number(parsed.restEndEpochMs) || 0;
      restTotalSec = Number(parsed.restTotalSec) || 90;
      followSession.stopwatchRunning = (stopwatchStartEpochMs > 0);
    }
    ensureMasterTimerRunning();
    syncMasterTimersNow();
  } catch (e) {}
}

let _lastTimerRender = { total: '', ex: '', set: '', restDigits: '', restPct: -1, restUrgent: null };

function ensureMasterTimerRunning() {
  if ((stopwatchStartEpochMs > 0 || restEndEpochMs > 0) && !masterTimerInterval) {
    masterTimerInterval = setInterval(syncMasterTimersNow, 250);
  }
}

function stopMasterTimerIfIdle() {
  if (stopwatchStartEpochMs <= 0 && restEndEpochMs <= 0 && masterTimerInterval) {
    clearInterval(masterTimerInterval);
    masterTimerInterval = null;
  }
}

function checkDateRollover() {
  const curToday = getTodayStr();
  if (curToday === lastKnownTodayStr) return;
  const prevToday = lastKnownTodayStr;
  lastKnownTodayStr = curToday;
  const dateIn = document.getElementById('logDateInput');
  if (dateIn && (!dateIn.value || dateIn.value === prevToday)) dateIn.value = curToday;
  if (logbookSelectedDate === prevToday) {
    logbookSelectedDate = curToday;
    const d = new Date();
    logbookCalYear = d.getFullYear();
    logbookCalMonth = d.getMonth();
  }
  cachedResumeMeta = null;
  renderFollowView();
  renderRecordsView();
}

function syncMasterTimersNow() {
  const nowMs = Date.now();
  if (stopwatchStartEpochMs > 0) {
    followSession.elapsedSec = stopwatchBaseSec + Math.max(0, Math.floor((nowMs - stopwatchStartEpochMs) / 1000));
    followSession.stopwatchRunning = true;
  } else {
    followSession.elapsedSec = stopwatchBaseSec;
    followSession.stopwatchRunning = false;
  }
  const swFmt = formatMMSS(followSession.elapsedSec);
  if (_lastTimerRender.total !== swFmt) {
    _lastTimerRender.total = swFmt;
    const mTotalEl = document.getElementById('trainModalTotalClock');
    if (mTotalEl) mTotalEl.innerText = swFmt;
  }
  const curExItem = getFollowActiveItem();
  const exSec = (curExItem && curExItem.startedAtMs > 0) ? Math.max(0, Math.floor((nowMs - curExItem.startedAtMs) / 1000)) : 0;
  const exFmt = formatMMSS(exSec);
  if (_lastTimerRender.ex !== exFmt) {
    _lastTimerRender.ex = exFmt;
    const mExEl = document.getElementById('trainModalExClock');
    if (mExEl) mExEl.innerText = exFmt;
  }
  let setFmt = '00:00';
  if (restEndEpochMs > 0) {
    setFmt = formatMMSS(Math.max(0, Math.ceil((restEndEpochMs - nowMs) / 1000)));
  } else {
    const setSec = activeSetStartEpochMs > 0 ? Math.max(0, Math.floor((nowMs - activeSetStartEpochMs) / 1000)) : 0;
    setFmt = formatMMSS(setSec);
  }
  if (_lastTimerRender.set !== setFmt) {
    _lastTimerRender.set = setFmt;
    const mSetEl = document.getElementById('trainModalSetClock');
    if (mSetEl) mSetEl.innerText = setFmt;
  }
  const modalEl = document.getElementById('activeTrainingFocusModal');
  const isModalOpen = modalEl && !modalEl.classList.contains('hidden');
  if (isModalOpen && followSession.stopwatchRunning && (nowMs - lastTodayWorkoutPersistMs) >= 5000) {
    saveTodayWorkoutLocal(nowMs);
  }
  const curResumeFlag = hasResumableTodayWorkout(myIdentity);
  if (lastHeroBtnResumeState !== null && lastHeroBtnResumeState !== curResumeFlag) {
    renderFollowView();
  }
  if (restEndEpochMs > 0) {
    const remainSec = Math.max(0, Math.ceil((restEndEpochMs - nowMs) / 1000));
    restRemainSec = remainSec;
    const fmt = formatMMSS(remainSec);
    const pct = Math.max(0, Math.min(100, Math.round((remainSec / Math.max(1, restTotalSec)) * 100)));
    const isUrgent = remainSec <= 10;
    const guidedRestDigits = document.getElementById('trainModalRestDigits');
    const guidedRestFill = document.getElementById('trainModalRestFill');
    if (guidedRestDigits && (_lastTimerRender.restDigits !== fmt || _lastTimerRender.restUrgent !== isUrgent)) {
      _lastTimerRender.restDigits = fmt;
      _lastTimerRender.restUrgent = isUrgent;
      guidedRestDigits.innerText = fmt;
      guidedRestDigits.className = isUrgent
        ? 'text-6xl font-black text-amber-400 tabular-nums tracking-wider leading-none py-1'
        : 'text-6xl font-black text-emerald-400 tabular-nums tracking-wider leading-none py-1';
    }
    if (guidedRestFill && _lastTimerRender.restPct !== pct) {
      _lastTimerRender.restPct = pct;
      guidedRestFill.style.width = `${pct}%`;
    }
    if (remainSec <= 0) {
      finalizeActiveRestDuration(nowMs);
      activeSetStartEpochMs = nowMs;
      restEndEpochMs = 0;
      _lastTimerRender.restDigits = '';
      _lastTimerRender.restPct = -1;
      _lastTimerRender.restUrgent = null;
      saveTimerStateToStorage();
      playTone(587.33, 0.16, 0.16);
      setTimeout(() => playTone(880, 0.22, 0.18), 180);
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      const curIt = getFollowActiveItem();
      if (curIt) activeTrainingSetIdx = findNextUncompletedSetIndex(curIt);
      switchGuidedModalMode('work');
      renderActiveTrainingModal();
      showToast('⏱ 间歇结束！已自动开启下一组训练');
    }
  }
  stopMasterTimerIfIdle();
}

function startMasterTimerTicker() {
  ensureMasterTimerRunning();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      checkDateRollover();
      syncMasterTimersNow();
      ensureMasterTimerRunning();
      if (stopwatchStartEpochMs > 0 || restEndEpochMs > 0) requestScreenWakeLock();
    }
  });
  window.addEventListener('pageshow', () => { checkDateRollover(); syncMasterTimersNow(); ensureMasterTimerRunning(); });
  window.addEventListener('focus', () => { checkDateRollover(); syncMasterTimersNow(); ensureMasterTimerRunning(); });
}

function toggleWorkoutStopwatch() {
  unlockBackgroundAudioKeepAlive();
  requestScreenWakeLock();
  const nowMs = Date.now();
  if (stopwatchStartEpochMs > 0) {
    stopwatchBaseSec += Math.max(0, Math.floor((nowMs - stopwatchStartEpochMs) / 1000));
    stopwatchStartEpochMs = 0;
    followSession.stopwatchRunning = false;
  } else {
    stopwatchStartEpochMs = nowMs;
    followSession.stopwatchRunning = true;
  }
  saveTimerStateToStorage();
  ensureMasterTimerRunning();
  syncMasterTimersNow();
}

function resetWorkoutStopwatch() {
  stopwatchBaseSec = 0;
  stopwatchStartEpochMs = 0;
  followSession.elapsedSec = 0;
  followSession.stopwatchRunning = false;
  saveTimerStateToStorage();
  syncMasterTimersNow();
}

function adjustRestTimer(deltaSec) {
  if (restEndEpochMs <= 0) return;
  restEndEpochMs = Math.max(Date.now() + 1000, restEndEpochMs + deltaSec * 1000);
  const newRemain = Math.ceil((restEndEpochMs - Date.now()) / 1000);
  restTotalSec = Math.max(restTotalSec, newRemain);
  saveTimerStateToStorage();
  ensureMasterTimerRunning();
  syncMasterTimersNow();
}

function stopRestTimer() {
  const nowMs = Date.now();
  finalizeActiveRestDuration(nowMs);
  activeSetStartEpochMs = nowMs;
  restEndEpochMs = 0;
  restRemainSec = 0;
  saveTimerStateToStorage();
  syncMasterTimersNow();
}

function findNextUncompletedSetIndex(item) {
  if (!item || !item.setsList || !item.setsList.length) return 0;
  const idx = item.setsList.findIndex(s => !s.done);
  return idx >= 0 ? idx : item.setsList.length - 1;
}

function startGuidedWorkoutModal() {
  const curToday = getTodayStr();
  const selDate = (document.getElementById('logDateInput') && document.getElementById('logDateInput').value) || curToday;
  if (selDate !== curToday) {
    currentWeekOffset = 0;
    selectWeekDate(curToday, false);
    showToast('仅限当天（今天）训练，已为您切换回今天！');
    return;
  }
  if (!followSession.items || !followSession.items.length) {
    showToast('请先选择一个包含动作的训练计划');
    return;
  }
  const nowMs = Date.now();
  const resumable = getResumableTodayWorkout(myIdentity);
  if (resumable) {
    if (!followSession.stopwatchRunning && stopwatchBaseSec === 0 && stopwatchStartEpochMs === 0) {
      restoreTodayWorkoutFromLocal(resumable);
    }
    const firstUnsavedIdx = followSession.items.findIndex(it => !it.savedToCloud);
    if (firstUnsavedIdx >= 0 && followSession.items[followSession.currentIdx] && followSession.items[followSession.currentIdx].savedToCloud) {
      followSession.currentIdx = firstUnsavedIdx;
    }
    if (!followSession.stopwatchRunning) {
      unlockBackgroundAudioKeepAlive();
      requestScreenWakeLock();
      stopwatchStartEpochMs = nowMs;
      followSession.stopwatchRunning = true;
      saveTimerStateToStorage();
    }
    const curItem = getFollowActiveItem();
    if (curItem && !curItem.startedAtMs) curItem.startedAtMs = nowMs;
    if (restEndEpochMs > nowMs) {
      switchGuidedModalMode('rest');
      renderGuidedRestNextBox();
    } else {
      if (activeSetStartEpochMs <= 0) activeSetStartEpochMs = nowMs;
      activeTrainingSetIdx = findNextUncompletedSetIndex(curItem);
      switchGuidedModalMode('work');
    }
    saveTodayWorkoutLocal(nowMs);
  } else {
    unlockBackgroundAudioKeepAlive();
    requestScreenWakeLock();
    stopwatchBaseSec = 0;
    stopwatchStartEpochMs = nowMs;
    followSession.elapsedSec = 0;
    followSession.stopwatchRunning = true;
    restEndEpochMs = 0;
    restRemainSec = 0;
    activeRestStartEpochMs = 0;
    activeRestItemExId = '';
    activeSetStartEpochMs = nowMs;
    const firstUnsavedIdx = followSession.items.findIndex(it => !it.savedToCloud);
    if (firstUnsavedIdx >= 0 && followSession.items[followSession.currentIdx] && followSession.items[followSession.currentIdx].savedToCloud) {
      followSession.currentIdx = firstUnsavedIdx;
    }
    const curItem = getFollowActiveItem();
    if (curItem) curItem.startedAtMs = nowMs;
    activeTrainingSetIdx = findNextUncompletedSetIndex(curItem);
    saveTimerStateToStorage();
    saveTodayWorkoutLocal(nowMs);
    switchGuidedModalMode('work');
  }
  ensureMasterTimerRunning();
  renderActiveTrainingModal();
  renderFollowView();
  document.getElementById('activeTrainingFocusModal').classList.remove('hidden');
  syncMasterTimersNow();
}

function openActiveTrainingModal(setIdx) {
  const curItem = getFollowActiveItem();
  if (!curItem) return;
  const nowMs = Date.now();
  if (!followSession.stopwatchRunning) toggleWorkoutStopwatch();
  if (!curItem.startedAtMs) curItem.startedAtMs = nowMs;
  if (activeSetStartEpochMs <= 0) activeSetStartEpochMs = nowMs;
  activeTrainingSetIdx = (setIdx !== undefined && curItem.setsList[setIdx]) ? setIdx : findNextUncompletedSetIndex(curItem);
  ensureMasterTimerRunning();
  switchGuidedModalMode('work');
  renderActiveTrainingModal();
  document.getElementById('activeTrainingFocusModal').classList.remove('hidden');
  syncMasterTimersNow();
}

function closeActiveTrainingModal() {
  if (followSession.stopwatchRunning || stopwatchBaseSec > 0) saveTodayWorkoutLocal(Date.now());
  document.getElementById('activeTrainingFocusModal').classList.add('hidden');
  renderFollowView();
}

function triggerGuidedSmoothAnim(el, animCls) {
  if (!el) return;
  el.classList.remove('animate-smooth-switch', 'animate-next-ex');
  void el.offsetWidth;
  el.classList.add(animCls || 'animate-smooth-switch');
}

function openSummaryFromGuidedModal() {
  closeActiveTrainingModal();
  openFollowSummaryModal();
}

function cancelGuidedWorkoutModal() {
  if (!confirm('确定要取消本次训练吗？当前计时将清零，未保存的进度将被重置。')) return;
  resetWorkoutStopwatch();
  restEndEpochMs = 0;
  restRemainSec = 0;
  activeSetStartEpochMs = 0;
  activeRestStartEpochMs = 0;
  activeRestItemExId = '';
  saveTimerStateToStorage();
  clearTodayWorkoutLocal();
  (followSession.items || []).forEach(it => {
    if (!it.savedToCloud) {
      it.startedAtMs = 0;
      (it.setsList || []).forEach(st => {
        st.done = false;
        st.trainSec = 0;
        st.restSec = 0;
        st.doneAt = '';
      });
    }
  });
  closeActiveTrainingModal();
  renderFollowView();
  showToast('已取消本次训练并重置计时');
}

function switchGuidedModalMode(mode, isNewExercise = false) {
  guidedModalMode = mode;
  const workView = document.getElementById('trainModalWorkView');
  const restView = document.getElementById('trainModalRestView');
  const exCard = document.getElementById('trainModalExCard');
  const card = document.getElementById('trainModalCard');
  const pill = document.getElementById('trainModalModePill');
  const modeLabel = document.getElementById('trainModalModeLabel');
  const thirdBox = document.getElementById('trainModalThirdClockBox');
  const thirdLabel = document.getElementById('trainModalThirdClockLabel');
  const setClock = document.getElementById('trainModalSetClock');
  if (mode === 'rest') {
    if (workView) workView.classList.add('hidden');
    if (restView) {
      restView.classList.remove('hidden');
      triggerGuidedSmoothAnim(restView, 'animate-smooth-switch');
    }
    if (card) card.className = 'bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 text-white rounded-[28px] w-full max-w-[390px] max-h-[92dvh] overflow-y-auto custom-scroll p-4 shadow-2xl border border-emerald-500/50 space-y-3.5 transition-all duration-300';
    if (pill) pill.className = 'px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-[10.5px] font-black flex items-center gap-1.5 whitespace-nowrap transition-all duration-300';
    if (modeLabel) modeLabel.innerText = '组间间歇中';
    if (thirdBox) thirdBox.className = 'bg-slate-900/90 rounded-2xl p-2.5 border border-amber-500/40 text-center transition-all duration-300';
    if (thirdLabel) { thirdLabel.innerText = '间歇剩余'; thirdLabel.className = 'text-[9.5px] text-amber-300 font-bold tracking-wide'; }
    if (setClock) setClock.className = 'text-lg font-black text-amber-400 tabular-nums tracking-wider mt-0.5 leading-none transition-colors duration-300';
  } else {
    if (restView) restView.classList.add('hidden');
    if (workView) {
      workView.classList.remove('hidden');
      triggerGuidedSmoothAnim(workView, isNewExercise ? 'animate-next-ex' : 'animate-smooth-switch');
    }
    if (isNewExercise && exCard) triggerGuidedSmoothAnim(exCard, 'animate-next-ex');
    if (card) card.className = 'bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 text-white rounded-[28px] w-full max-w-[390px] max-h-[92dvh] overflow-y-auto custom-scroll p-4 shadow-2xl border border-blue-500/40 space-y-3.5 transition-all duration-300';
    if (pill) pill.className = 'px-2.5 py-1 rounded-full bg-blue-500/20 border border-blue-400/50 text-blue-300 text-[10.5px] font-black flex items-center gap-1.5 whitespace-nowrap transition-all duration-300';
    if (modeLabel) modeLabel.innerText = '正在训练中';
    if (thirdBox) thirdBox.className = 'bg-slate-900/90 rounded-2xl p-2.5 border border-emerald-500/30 text-center transition-all duration-300';
    if (thirdLabel) { thirdLabel.innerText = '本组时间'; thirdLabel.className = 'text-[9.5px] text-emerald-300 font-bold tracking-wide'; }
    if (setClock) setClock.className = 'text-lg font-black text-emerald-400 tabular-nums tracking-wider mt-0.5 leading-none transition-colors duration-300';
  }
}

function renderActiveTrainingModal() {
  const curItem = getFollowActiveItem();
  const exObj = getFollowActiveExerciseObj();
  if (!curItem || !exObj) return;
  if (activeTrainingSetIdx < 0 || activeTrainingSetIdx >= curItem.setsList.length) {
    activeTrainingSetIdx = findNextUncompletedSetIndex(curItem);
  }
  const st = curItem.setsList[activeTrainingSetIdx] || curItem.setsList[0];
  const meta = MUSCLE_MAP_META[exObj.animType || exObj.id] || { pText: exObj.target };
  document.getElementById('trainModalExOrderTag').innerText = `动作 ${followSession.currentIdx + 1}/${followSession.items.length}`;
  document.getElementById('trainModalExName').innerText = cleanDisplayExName(exObj.name);
  document.getElementById('trainModalMuscleTarget').innerText = `主发力肌群：${meta.pText}`;
  const dotsEl = document.getElementById('trainModalSetDots');
  if (dotsEl) {
    dotsEl.innerHTML = curItem.setsList.map((s, idx) => {
      const isCur = (idx === activeTrainingSetIdx && guidedModalMode === 'work');
      let cls = 'bg-slate-800 text-slate-500 border-slate-700';
      if (s.done) cls = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50';
      else if (isCur) cls = 'bg-blue-600 text-white border-blue-400 shadow-sm shadow-blue-500/40';
      return `<div class="flex-1 py-1 rounded-lg border text-center text-[10px] font-extrabold ${cls}">${s.done ? `✓${idx + 1}` : `组${idx + 1}`}</div>`;
    }).join('');
  }
  const totalSets = curItem.setsList.length;
  document.getElementById('trainModalSetBadge').innerText = `第 ${activeTrainingSetIdx + 1} / ${totalSets} 组 · ${st.type}组`;
  document.getElementById('trainModalRpeBadge').innerText = st.rpe || '到位(RIR2)';
  document.getElementById('trainModalWeightVal').innerText = st.weight;
  document.getElementById('trainModalRepsVal').innerText = st.reps;
  document.getElementById('trainModalUnitVal').innerText = curItem.unit || '次';
  const step = getWeightStep(st.weight);
  const decBtn = document.getElementById('trainModalWeightDecBtn');
  const incBtn = document.getElementById('trainModalWeightIncBtn');
  if (decBtn) decBtn.innerText = `-${step}`;
  if (incBtn) incBtn.innerText = `+${step}`;
  const btn = document.getElementById('trainModalCompleteBtn');
  const undoneCount = curItem.setsList.filter(s => !s.done).length;
  if (btn) {
    if (undoneCount <= 1) {
      const hasNextEx = (followSession.currentIdx < followSession.items.length - 1);
      btn.innerText = hasNextEx ? '✓ 完成本组 · 保存并开启下一动作' : '✓ 完成最后一组 · 保存并结束训练';
      btn.className = 'w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-emerald-500 hover:from-blue-500 hover:to-emerald-400 text-white text-sm font-black shadow-lg shadow-blue-500/25 active:scale-[0.98] transition';
    } else {
      btn.innerText = `✓ 完成第 ${activeTrainingSetIdx + 1} 组（进入组间休息）`;
      btn.className = 'w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-slate-950 text-sm font-black shadow-lg shadow-emerald-500/25 active:scale-[0.98] transition';
    }
  }
  if (guidedModalMode === 'rest') renderGuidedRestNextBox();
}

function renderGuidedRestNextBox() {
  const box = document.getElementById('trainModalRestNextBox');
  const curItem = getFollowActiveItem();
  if (!box || !curItem) return;
  const nextIdx = curItem.setsList.findIndex(s => !s.done);
  const completedSet = curItem.setsList[lastCompletedSetIdx] || curItem.setsList[0];
  const curRpe = (completedSet && completedSet.rpe) ? completedSet.rpe : '到位(RIR2)';
  const rpeOptions = [
    { val: '轻松(RIR3+)', short: '轻松 RIR3+' },
    { val: '到位(RIR2)', short: '到位 RIR2' },
    { val: '准力竭(RIR1)', short: '准力竭 RIR1' },
    { val: '力竭(RIR0)', short: '极限 RIR0' }
  ];
  const rpeBarHtml = `
    <div class="space-y-1">
      <div class="flex items-center justify-between text-[10px] text-slate-400 whitespace-nowrap">
        <span>刚完成第 ${lastCompletedSetIdx + 1} 组体感反馈 (RIR余力)：</span>
        <span class="text-emerald-400 font-bold">已完成 ${curItem.setsList.filter(s => s.done).length}/${curItem.setsList.length} 组</span>
      </div>
      <div class="grid grid-cols-4 gap-1">
        ${rpeOptions.map(opt => `
          <button type="button" onclick="selectRestCompletedRpe('${opt.val}')" class="py-1 rounded-lg text-[10px] font-bold border transition ${curRpe === opt.val ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm' : 'bg-slate-800 text-slate-300 border-slate-700'}">${opt.short}</button>
        `).join('')}
      </div>
    </div>
  `;
  if (nextIdx >= 0) {
    const nextSet = curItem.setsList[nextIdx];
    const step = getWeightStep(nextSet.weight);
    let smartAdviceHtml = '';
    if (curRpe === '力竭(RIR0)') {
      smartAdviceHtml = `
        <div class="p-2 rounded-xl bg-rose-950/70 border border-rose-500/40 space-y-1.5">
          <div class="text-[10px] text-rose-300 font-bold truncate">⚠️ 上组已极限力竭(RIR0)，防动作变形代偿建议：</div>
          <div class="grid grid-cols-2 gap-1.5">
            <button type="button" onclick="applyRestSmartAdjust(-${step}, 0, 0)" class="py-1 px-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] font-bold">下一组减重 -${step}kg</button>
            <button type="button" onclick="applyRestSmartAdjust(0, 0, 30)" class="py-1 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-rose-200 border border-rose-500/40 text-[10.5px] font-bold">延长休息 +30s</button>
          </div>
        </div>
      `;
    } else if (curRpe === '轻松(RIR3+)') {
      smartAdviceHtml = `
        <div class="p-2 rounded-xl bg-blue-950/70 border border-blue-500/40 space-y-1.5">
          <div class="text-[10px] text-blue-300 font-bold truncate">🚀 上组余力充足(RIR3+)，渐进超负荷微调建议：</div>
          <div class="grid grid-cols-2 gap-1.5">
            <button type="button" onclick="applyRestSmartAdjust(${step}, 0, 0)" class="py-1 px-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10.5px] font-bold">下一组升重 +${step}kg</button>
            <button type="button" onclick="applyRestSmartAdjust(0, 2, 0)" class="py-1 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-200 border border-blue-500/40 text-[10.5px] font-bold">下一组目标 +2次</button>
          </div>
        </div>
      `;
    } else {
      smartAdviceHtml = `
        <div class="grid grid-cols-3 gap-1.5">
          <button type="button" onclick="applyRestSmartAdjust(-${step}, 0, 0)" class="py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10.5px] font-bold">太累 -${step}kg</button>
          <button type="button" onclick="applyRestSmartAdjust(${step}, 0, 0)" class="py-1.5 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[10.5px] font-bold">轻松 +${step}kg</button>
          <button type="button" onclick="applyRestSmartAdjust(0, 2, 0)" class="py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10.5px] font-bold">加量 +2${escapeHtml(curItem.unit || '次')}</button>
        </div>
      `;
    }
    box.innerHTML = `
      ${rpeBarHtml}
      <div class="flex items-center justify-between pt-1 border-t border-slate-800">
        <span class="text-blue-400 font-extrabold">下一组：第 ${nextIdx + 1} / ${curItem.setsList.length} 组 (${escapeHtml(nextSet.type)})</span>
        <span class="text-amber-300 font-black text-sm">${nextSet.weight > 0 ? nextSet.weight + 'kg' : '自重'} × ${nextSet.reps}${escapeHtml(curItem.unit || '次')}</span>
      </div>
      ${smartAdviceHtml}
      <div class="text-[10px] text-slate-400 flex items-center justify-between pt-0.5 whitespace-nowrap">
        <span>⌚ Apple Watch 心率锚点：</span>
        <span class="text-emerald-300 font-bold">回落至 &lt;120 bpm 再开练下一组</span>
      </div>
    `;
  } else {
    box.innerHTML = `
      ${rpeBarHtml}
      <div class="text-emerald-400 font-extrabold text-xs pt-1">🎉 本动作全部组次已完成！</div>
      <div class="text-[10px] text-slate-400 flex items-center justify-between whitespace-nowrap">
        <span>⌚ Apple Watch 心率锚点：</span>
        <span class="text-emerald-300 font-bold">回落 &lt;115 bpm 后切下一动作</span>
      </div>
    `;
  }
}

function setGuidedRestSeconds(sec) {
  restTotalSec = sec;
  restEndEpochMs = Date.now() + sec * 1000;
  saveTimerStateToStorage();
  ensureMasterTimerRunning();
  syncMasterTimersNow();
}

function finishGuidedRestAndNextSet() {
  const nowMs = Date.now();
  finalizeActiveRestDuration(nowMs);
  restEndEpochMs = 0;
  restRemainSec = 0;
  activeSetStartEpochMs = nowMs;
  saveTimerStateToStorage();
  const curItem = getFollowActiveItem();
  if (curItem) activeTrainingSetIdx = findNextUncompletedSetIndex(curItem);
  switchGuidedModalMode('work');
  renderActiveTrainingModal();
  renderFollowView();
  syncMasterTimersNow();
}

function stepExerciseInGuidedModal(delta) {
  const nowMs = Date.now();
  finalizeActiveRestDuration(nowMs);
  restEndEpochMs = 0;
  stepFollowExercise(delta);
  const curItem = getFollowActiveItem();
  if (curItem && !curItem.startedAtMs) curItem.startedAtMs = nowMs;
  activeSetStartEpochMs = nowMs;
  activeTrainingSetIdx = findNextUncompletedSetIndex(curItem);
  switchGuidedModalMode('work', true);
  renderActiveTrainingModal();
  syncMasterTimersNow();
}

function adjustModalTrainingSet(field, deltaOrDir) {
  const curItem = getFollowActiveItem();
  if (!curItem || !curItem.setsList[activeTrainingSetIdx]) return;
  const st = curItem.setsList[activeTrainingSetIdx];
  if (field === 'weight') {
    const dir = deltaOrDir >= 0 ? 1 : -1;
    const step = getWeightStep(st.weight);
    st.weight = Math.max(0, Number((Number(st.weight || 0) + dir * step).toFixed(2)));
  } else if (field === 'reps') {
    st.reps = Math.max(1, (parseInt(st.reps) || 1) + deltaOrDir);
  }
  schedulePersistTodayWorkout();
  renderActiveTrainingModal();
  renderFollowView();
}

async function completeSetFromTrainingModal() {
  const curItem = getFollowActiveItem();
  if (!curItem) return;
  const nowMs = Date.now();
  const st = curItem.setsList[activeTrainingSetIdx];
  if (st && !st.done) {
    st.done = true;
    const defaultEstTrain = curItem.unit === '秒' ? (Number(st.reps) || 30) : Math.max(15, (Number(st.reps) || 10) * 3);
    st.trainSec = activeSetStartEpochMs > 0 ? Math.max(1, Math.min(600, Math.round((nowMs - activeSetStartEpochMs) / 1000))) : defaultEstTrain;
    st.doneAt = formatHHMMSS(nowMs);
    lastCompletedSetIdx = activeTrainingSetIdx;
    if (navigator.vibrate) navigator.vibrate(40);
  }
  const nextUndoneIdx = curItem.setsList.findIndex(s => !s.done);
  if (nextUndoneIdx >= 0) {
    let restTarget = 90;
    if (st && st.type === '热身') restTarget = 45;
    else if (st && st.type === '暂停') restTarget = 20;
    else if (curItem.part === 'warmup' || curItem.part === 'stretch') restTarget = 30;
    activeRestStartEpochMs = nowMs;
    activeRestItemExId = curItem.exId;
    activeSetStartEpochMs = 0;
    restTotalSec = restTarget;
    restEndEpochMs = nowMs + restTarget * 1000;
    saveTimerStateToStorage();
    saveTodayWorkoutLocal(nowMs);
    ensureMasterTimerRunning();
    switchGuidedModalMode('rest');
    renderActiveTrainingModal();
    renderFollowView();
    syncMasterTimersNow();
  } else {
    const wasLastExercise = (followSession.currentIdx >= followSession.items.length - 1);
    await finishCurrentFollowExercise();
    if (wasLastExercise) {
      closeActiveTrainingModal();
      openFollowSummaryModal();
    } else {
      const nextNow = Date.now();
      const nextItem = getFollowActiveItem();
      if (nextItem) nextItem.startedAtMs = nextNow;
      activeSetStartEpochMs = nextNow;
      activeTrainingSetIdx = findNextUncompletedSetIndex(nextItem);
      switchGuidedModalMode('work', true);
      renderActiveTrainingModal();
      syncMasterTimersNow();
    }
  }
}

function selectRestCompletedRpe(rpeVal) {
  const curItem = getFollowActiveItem();
  if (!curItem || !curItem.setsList[lastCompletedSetIdx]) return;
  curItem.setsList[lastCompletedSetIdx].rpe = rpeVal;
  schedulePersistTodayWorkout();
  renderFollowView();
  renderGuidedRestNextBox();
}

function applyRestSmartAdjust(weightDelta, repsDelta, restDeltaSec) {
  const curItem = getFollowActiveItem();
  if (!curItem) return;
  const nextIdx = curItem.setsList.findIndex(s => !s.done);
  if (nextIdx >= 0) {
    const nextSet = curItem.setsList[nextIdx];
    if (weightDelta !== 0) {
      nextSet.weight = Math.max(0, Number((Number(nextSet.weight || 0) + weightDelta).toFixed(2)));
    }
    if (repsDelta !== 0) {
      nextSet.reps = Math.max(1, (parseInt(nextSet.reps) || 1) + repsDelta);
    }
  }
  if (restDeltaSec && restEndEpochMs > 0) adjustRestTimer(restDeltaSec);
  schedulePersistTodayWorkout();
  renderFollowView();
  renderGuidedRestNextBox();
  const msgParts = [];
  if (weightDelta !== 0) msgParts.push(`配重${weightDelta > 0 ? '+' : ''}${weightDelta}kg`);
  if (repsDelta !== 0) msgParts.push(`目标${repsDelta > 0 ? '+' : ''}${repsDelta}次`);
  if (restDeltaSec) msgParts.push(`休息${restDeltaSec > 0 ? '+' : ''}${restDeltaSec}s`);
  showToast(`已微调下一组：${msgParts.join(' · ')}`);
}

function renderExerciseDetailsHtml(ex, isModal = false) {
  const wHeng = ex.weightHeng > 0 ? `${ex.weightHeng} kg` : '自重';
  const wQin = ex.weightQin > 0 ? `${ex.weightQin} kg` : '自重';
  const hint = myIdentity === '亲亲' ? ex.hintQin : ex.hintHeng;
  const titleLabel = isModal ? '推荐' : '训练安排';
  const hintCls = isModal ? 'text-slate-600' : 'text-slate-600 whitespace-nowrap truncate';
  return `
    <div class="bg-slate-50 p-2 rounded-xl border border-slate-100 text-[11px] space-y-0.5">
      <div class="flex items-center justify-between font-bold text-slate-800 gap-1 whitespace-nowrap">
        <span>${titleLabel}：${ex.defaultSets} 组 × ${ex.defaultReps} ${escapeHtml(ex.unit || '次')}</span>
        <span class="text-blue-600">哼哼 ${wHeng} ｜ 亲亲 ${wQin}</span>
      </div>
      <div class="${hintCls}">${escapeHtml(hint)}</div>
    </div>
    <div class="space-y-1">
      <div class="text-[11px] font-bold text-slate-900">动作四步拆解</div>
      <ol class="text-[11px] text-slate-700 space-y-1 pl-4 list-decimal leading-snug m-0">
        ${(ex.steps || []).map(s => `<li>${escapeHtml(s)}</li>`).join('')}
      </ol>
    </div>
    <div class="pt-1.5 border-t border-slate-100 text-[11px] space-y-1 leading-snug">
      <div class="text-slate-700"><strong class="text-slate-900">发力原理：</strong>${escapeHtml(ex.explanation)}</div>
      <div class="text-rose-600"><strong class="text-rose-700">注意事项：</strong>${escapeHtml(ex.precautions)}</div>
    </div>
  `;
}

function openExerciseAnimModal(exId) {
  const targetId = exId || (getFollowActiveItem() ? getFollowActiveItem().exId : 'pull_up');
  const ex = getExerciseById(targetId) || getAllExercises()[0];
  if (!ex) return;
  modalAnimExId = ex.id;
  isAnimModalOpen = true;
  if (!animStates[ex.id]) animStates[ex.id] = { mode: 'loop' };
  renderExerciseAnimModalContent();
  document.getElementById('exerciseAnimModal').classList.remove('hidden');
  const canvas = document.getElementById('modal_anim_canvas');
  if (canvas) drawStage(canvas, ex, performance.now());
  syncAnimationLoopState();
}

function closeExerciseAnimModal() {
  isAnimModalOpen = false;
  document.getElementById('exerciseAnimModal').classList.add('hidden');
  syncAnimationLoopState();
}

function renderExerciseAnimModalContent() {
  const ex = getExerciseById(modalAnimExId) || getAllExercises()[0];
  if (!ex) return;
  const mode = (animStates[ex.id] && animStates[ex.id].mode !== undefined) ? animStates[ex.id].mode : 'loop';
  ['loop', 0, 1, 2, 3].forEach(m => {
    const b = document.getElementById(`mStepBtn_${m}`);
    if (!b) return;
    b.className = (m === mode)
      ? 'py-1 rounded-lg text-[11px] font-bold bg-slate-900 text-white'
      : 'py-1 rounded-lg text-[11px] font-medium bg-slate-100 text-slate-600';
  });
  document.getElementById('animModalTitle').innerText = ex.name;
  const meta = MUSCLE_MAP_META[ex.animType || ex.id] || { pText: ex.target, sText: '核心稳定肌群' };
  const altId = ALTERNATIVE_MAP[ex.id];
  const altEx = altId ? getExerciseById(altId) : null;
  document.getElementById('animModalMuscles').innerHTML = `
    <span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-200 text-[10px] font-bold whitespace-nowrap">主发力肌：${escapeHtml(meta.pText)}</span>
    ${meta.sText ? `<span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-medium whitespace-nowrap">协同：${escapeHtml(meta.sText)}</span>` : ''}
    ${altEx ? `<span onclick="swapModalAnimToAlt()" class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 border border-blue-200 text-[10px] font-bold cursor-pointer whitespace-nowrap">平替：${escapeHtml(altEx.shortTab || cleanDisplayExName(altEx.name))}</span>` : ''}
  `;
  document.getElementById('animModalDetailsBox').innerHTML = renderExerciseDetailsHtml(ex, true);
}

function setModalAnimStep(mode) {
  const ex = getExerciseById(modalAnimExId) || getAllExercises()[0];
  if (!ex) return;
  animStates[ex.id] = { mode };
  ['loop', 0, 1, 2, 3].forEach(m => {
    const b = document.getElementById(`mStepBtn_${m}`);
    if (!b) return;
    b.className = (m === mode)
      ? 'py-1 rounded-lg text-[11px] font-bold bg-slate-900 text-white'
      : 'py-1 rounded-lg text-[11px] font-medium bg-slate-100 text-slate-600';
  });
  const canvas = document.getElementById('modal_anim_canvas');
  if (canvas) drawStage(canvas, ex, performance.now());
  syncAnimationLoopState();
}

function swapModalAnimToAlt() {
  const cur = getExerciseById(modalAnimExId);
  if (!cur) return;
  const altId = ALTERNATIVE_MAP[cur.id];
  const all = getAllExercises();
  const altEx = getExerciseById(altId) || all.filter(e => e.part === cur.part && e.id !== cur.id)[0];
  if (!altEx) { showToast('当前动作暂无其他平替'); return; }
  modalAnimExId = altEx.id;
  renderExerciseAnimModalContent();
  const canvas = document.getElementById('modal_anim_canvas');
  if (canvas) drawStage(canvas, altEx, performance.now());
  syncAnimationLoopState();
  showToast(`已切换演示平替动作：${altEx.shortTab || cleanDisplayExName(altEx.name)}`);
}

function startFollowFromAnimModal() {
  const ex = getExerciseById(modalAnimExId);
  if (!ex) return;
  closeExerciseAnimModal();
  startFollowByExerciseObj(ex);
}

function getExerciseHistoryStats(exId) {
  const myRecs = (getMyData().records || []).filter(r => r.exerciseId === exId);
  if (!myRecs.length) return null;
  const lastRec = myRecs[0];
  const maxWeight = Math.max(...myRecs.map(r => Number(r.weight) || 0));
  return { lastRec, maxWeight, count: myRecs.length, list: myRecs };
}

function computeSmartProgressionPrescription(exObj) {
  if (!exObj) return null;
  const isQ = (myIdentity === '亲亲');
  const defaultW = isQ ? exObj.weightQin : exObj.weightHeng;
  const targetTopReps = exObj.defaultReps || 12;
  const targetBottomReps = Math.max(6, targetTopReps - 2);
  const hist = getExerciseHistoryStats(exObj.id);
  if (!hist) {
    return {
      mode: 'baseline',
      recWeight: defaultW,
      recReps: targetTopReps,
      label: `首训基准处方：${defaultW > 0 ? defaultW + 'kg' : '自重'} × ${targetTopReps}${exObj.unit || '次'} (RIR2到位)`
    };
  }
  const lr = hist.lastRec;
  const lastW = Number(lr.weight) || 0;
  const lastReps = Number(lr.reps) || targetTopReps;
  if (exObj.part === 'warmup' || exObj.part === 'stretch') {
    return {
      mode: 'maintain',
      recWeight: 0,
      recReps: targetTopReps,
      label: `激活/拉伸建议：${targetTopReps}${exObj.unit || '次'} · 配合深长呼吸`
    };
  }
  if (lastW > 0 && lastReps >= targetTopReps) {
    const stepW = getWeightStep(lastW);
    const nextW = Number((lastW + stepW).toFixed(2));
    return {
      mode: 'weight_up',
      recWeight: nextW,
      recReps: targetBottomReps,
      label: `智能进阶：上次已满${lastReps}次 → 建议升重 ${nextW}kg × ${targetBottomReps}次`
    };
  } else if (lastW === 0 && lastReps >= targetTopReps) {
    return {
      mode: 'reps_up',
      recWeight: 0,
      recReps: lastReps + 2,
      label: `智能进阶：上次完成${lastReps}次 → 建议冲击 ${lastReps + 2}${exObj.unit || '次'}`
    };
  }
  const nextReps = Math.min(targetTopReps + 2, lastReps + 1);
  return {
    mode: 'reps_up',
    recWeight: lastW,
    recReps: nextReps,
    label: `智能进阶：稳住 ${lastW > 0 ? lastW + 'kg' : '自重'} × 冲击 ${nextReps}${exObj.unit || '次'}`
  };
}

function applySmartProgressionPrescription() {
  const curItem = getFollowActiveItem();
  const exObj = getFollowActiveExerciseObj();
  if (!curItem || !exObj) return;
  const pres = computeSmartProgressionPrescription(exObj);
  if (!pres) return;
  curItem.setsList.forEach(s => {
    if (!s.done && s.type !== '热身') {
      s.weight = pres.recWeight;
      s.reps = pres.recReps;
    }
  });
  schedulePersistTodayWorkout();
  renderFollowView();
  showToast(`已套用智能进阶：${pres.recWeight > 0 ? pres.recWeight + 'kg' : '自重'} × ${pres.recReps}${curItem.unit}`);
}

function batchSyncWorkingSetsWeight() {
  const curItem = getFollowActiveItem();
  if (!curItem || !curItem.setsList.length) return;
  const refSet = curItem.setsList.find(s => s.type === '正式') || curItem.setsList[0];
  if (!refSet) return;
  let cnt = 0;
  curItem.setsList.forEach(s => {
    if (!s.done && s.type === '正式') {
      s.weight = refSet.weight;
      s.reps = refSet.reps;
      cnt++;
    }
  });
  schedulePersistTodayWorkout();
  renderFollowView();
  showToast(`已将 ${cnt} 组未打卡正式组统一同步为：${refSet.weight}kg × ${refSet.reps}${curItem.unit}`);
}

function initFollowSessionFromPlan(planId) {
  refreshRoleDynamicMeta();
  const myData = getMyData();
  const role = (myIdentity === '亲亲') ? '亲亲' : '哼哼';
  if (!myData.plans || !myData.plans.length) myData.plans = getDefaultPlansForRole(role);
  if (!myData.plans.some(p => p.id === `plan_${role}_recovery`)) {
    const recovPlan = getDefaultPlansForRole(role).find(p => p.id === `plan_${role}_recovery`);
    if (recovPlan) myData.plans.push(recovPlan);
  }
  const selEl = document.getElementById('followPlanSelect');
  if (selEl) {
    selEl.innerHTML = myData.plans.map(pl => `<option value="${escapeHtml(pl.id)}">${escapeHtml(pl.name)}</option>`).join('');
  }
  const resolvedPlanId = planId || followSession.planId || `plan_${role}_pull`;
  const targetPlan = myData.plans.find(p => p.id === resolvedPlanId) || myData.plans[0];
  if (!targetPlan) return;
  if (selEl) selEl.value = targetPlan.id;
  followSession.planId = targetPlan.id;
  followSession.planName = targetPlan.name;
  followSession.currentIdx = 0;
  followSession.items = targetPlan.items.map(it => {
    const totalSets = Math.max(1, Number(it.sets) || 4);
    const hist = getExerciseHistoryStats(it.exId);
    const dynamicBw = getRoleCurrentWeight(role);
    const baseItWeight = BODYWEIGHT_EX_IDS.includes(it.exId) ? dynamicBw : it.weight;
    const recWeight = BODYWEIGHT_EX_IDS.includes(it.exId) ? dynamicBw : (hist ? hist.lastRec.weight : baseItWeight);
    const recReps = hist ? hist.lastRec.reps : it.reps;
    const setsList = [];
    for (let s = 1; s <= totalSets; s++) {
      setsList.push({
        setNo: s,
        type: '正式',
        weight: recWeight,
        reps: recReps,
        rpe: '到位(RIR2)',
        done: false,
        trainSec: 0,
        restSec: 0,
        doneAt: ''
      });
    }
    return {
      exId: it.exId,
      name: it.name,
      part: it.part || 'back',
      unit: it.unit || '次',
      note: '',
      savedToCloud: false,
      savedLocally: false,
      startedAtMs: 0,
      setsList
    };
  });
  renderFollowView();
}

function onFollowPlanSelectChange() {
  const selEl = document.getElementById('followPlanSelect');
  if (!selEl) return;
  initFollowSessionFromPlan(selEl.value);
  schedulePersistTodayWorkout();
  showToast('已切换跟练计划');
}

function onFollowDateChange() {
  renderFollowView();
  renderRecordsView();
}

function getFollowActiveItem() {
  if (!followSession.items.length) return null;
  if (followSession.currentIdx < 0) followSession.currentIdx = 0;
  if (followSession.currentIdx >= followSession.items.length) followSession.currentIdx = followSession.items.length - 1;
  return followSession.items[followSession.currentIdx];
}

function getFollowActiveExerciseObj() {
  const item = getFollowActiveItem();
  if (!item) return getAllExercises()[0];
  return getExerciseById(item.exId) || getAllExercises()[0];
}

function onFollowNoteInput(val) {
  const curItem = getFollowActiveItem();
  if (curItem) {
    curItem.note = val;
    schedulePersistTodayWorkout();
  }
}

function renderFollowView() {
  renderWeeklyScheduleBar();
  const items = followSession.items || [];
  const totalEx = items.length;
  const doneEx = items.filter(it => it.savedToCloud || (it.setsList.length > 0 && it.setsList.every(s => s.done))).length;
  let totalSets = 0, doneSets = 0;
  items.forEach(it => {
    it.setsList.forEach(s => {
      totalSets++;
      if (s.done) doneSets++;
    });
  });

  const curToday = getTodayStr();
  const selDate = (document.getElementById('logDateInput') && document.getElementById('logDateInput').value) || curToday;
  const badge = document.getElementById('followProgressBadge');
  if (badge) badge.innerText = `${doneEx}/${totalEx}`;

  const isViewingToday = (selDate === curToday);
  const heroBtn = document.getElementById('startWorkoutHeroBtn');
  const modCCard = document.getElementById('followActiveExerciseCard');
  if (heroBtn) {
    if (isViewingToday) {
      const resumableToday = hasResumableTodayWorkout(myIdentity);
      lastHeroBtnResumeState = !!resumableToday;
      if (resumableToday) {
        heroBtn.className = 'w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-white text-sm font-black shadow-md shadow-emerald-500/25 active:scale-[0.98] transition flex items-center justify-center gap-2';
        heroBtn.innerHTML = `<span>▶ 继续训练</span><span id="startWorkoutHeroSub" class="text-[10.5px] font-bold bg-white/20 px-2 py-0.5 rounded-full">${doneEx > 0 ? `今日进度 ${doneEx}/${totalEx}项` : `已计时 ${formatMMSS(followSession.elapsedSec)}`}</span>`;
      } else {
        heroBtn.className = 'w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-500 hover:from-blue-500 hover:to-emerald-400 text-white text-sm font-black shadow-md shadow-blue-500/20 active:scale-[0.98] transition flex items-center justify-center gap-2';
        heroBtn.innerHTML = `<span>▶ 开始训练</span><span id="startWorkoutHeroSub" class="text-[10.5px] font-bold bg-white/20 px-2 py-0.5 rounded-full">共 ${totalEx} 项动作</span>`;
      }
    } else {
      const relLabel = selDate < curToday ? '过去日期仅可查看' : '未来日期仅可查看';
      heroBtn.className = 'w-full py-2.5 px-4 rounded-2xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-extrabold active:scale-[0.98] transition flex items-center justify-center gap-2';
      heroBtn.innerHTML = `<span>🔒 ${relLabel}</span><span id="startWorkoutHeroSub" class="text-[10px] font-bold bg-white text-blue-600 px-2 py-0.5 rounded-full">点此回今天训练</span>`;
    }
  }
  if (modCCard) modCCard.classList.toggle('hidden', !isViewingToday);

  const pBar = document.getElementById('followOverallProgressBar');
  if (pBar) pBar.style.width = `${totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0}%`;

  const qGrid = document.getElementById('followQueueGrid');
  if (qGrid) {
    qGrid.innerHTML = items.map((it, idx) => {
      const isCur = (idx === followSession.currentIdx);
      const allSetsDone = it.savedToCloud || (it.setsList.length > 0 && it.setsList.every(s => s.done));
      const doneCnt = it.setsList.filter(s => s.done).length;
      let cls = 'bg-slate-50 text-slate-600 border-slate-200';
      if (isCur) cls = 'bg-blue-600 text-white border-blue-600 font-bold shadow-sm';
      else if (allSetsDone) cls = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold';
      return `
        <button type="button" onclick="selectFollowQueueIdx(${idx})" class="px-2 py-1 rounded-lg border text-[10px] whitespace-nowrap shrink-0 flex items-center gap-1 transition ${cls}">
          <span>${idx + 1}.${escapeHtml(cleanDisplayExName(it.name).replace(/^.*：/, ''))}</span>
          <span class="opacity-80 text-[9px]">${it.savedToCloud ? '✓' : `${doneCnt}/${it.setsList.length}`}</span>
        </button>
      `;
    }).join('');
  }

  const curItem = getFollowActiveItem();
  const exObj = getFollowActiveExerciseObj();
  if (!curItem || !exObj) return;
  document.getElementById('followCurrentIdxTag').innerText = `第${followSession.currentIdx + 1}/${totalEx}项`;
  document.getElementById('followCurrentExTitle').innerText = cleanDisplayExName(exObj.name);
  const meta = MUSCLE_MAP_META[exObj.animType || exObj.id] || { pText: exObj.target, sText: '' };
  const hist = getExerciseHistoryStats(exObj.id);
  const maxHistoricalW = hist ? hist.maxWeight : 0;
  const pres = computeSmartProgressionPrescription(exObj);
  const cueBox = document.getElementById('followCueBox');
  if (cueBox) {
    const shortPres = pres ? pres.label.replace(/^智能进阶：|^首训基准处方：/, '') : '';
    cueBox.innerHTML = `
      <div class="flex items-center justify-between gap-1 overflow-hidden">
        <div class="flex items-center gap-1 min-w-0 truncate">
          <span class="px-1.5 py-[1px] rounded bg-rose-50 text-rose-600 border border-rose-200 text-[9.5px] font-bold shrink-0">${escapeHtml(meta.pText)}</span>
          <span class="text-slate-700 font-medium truncate">${escapeHtml(shortPres)}</span>
        </div>
        <button type="button" onclick="applySmartProgressionPrescription()" class="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold shrink-0">智能进阶</button>
      </div>
    `;
  }

  const matrixEl = document.getElementById('followSetsMatrixContainer');
  let curExDoneSets = 0, curExVol = 0, isNewPr = false;
  if (matrixEl) {
    matrixEl.innerHTML = curItem.setsList.map((st, sIdx) => {
      const setVol = Math.round((Number(st.weight) || 0) * (Number(st.reps) || 0));
      const beatsPr = maxHistoricalW > 0 && st.weight > maxHistoricalW;
      if (st.done) {
        curExDoneSets++;
        curExVol += setVol;
        if (beatsPr) isNewPr = true;
      }
      let typeBadgeCls = 'bg-blue-50 text-blue-700 border-blue-200';
      if (st.type === '热身') typeBadgeCls = 'bg-amber-50 text-amber-700 border-amber-200';
      else if (st.type === '递减') typeBadgeCls = 'bg-purple-50 text-purple-700 border-purple-200';
      else if (st.type === '暂停') typeBadgeCls = 'bg-rose-50 text-rose-700 border-rose-200';
      const step = getWeightStep(st.weight);
      return `
        <div class="px-2 py-1.5 rounded-xl border transition-all ${st.done ? 'bg-emerald-50/90 border-emerald-300 shadow-sm' : 'bg-slate-50 border-slate-200'}">
          <div class="flex items-center justify-between gap-1 text-xs overflow-hidden">
            <div onclick="openActiveTrainingModal(${sIdx})" title="点击打开本组专注弹窗" class="flex items-center gap-1 shrink-0 cursor-pointer">
              <span class="px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${typeBadgeCls}">${escapeHtml(st.type)}${sIdx + 1}</span>
              ${beatsPr ? '<span class="px-1 py-[1px] rounded bg-rose-600 text-white text-[9px] font-bold">PR</span>' : ''}
            </div>
            <div class="flex items-center bg-white px-1 py-0.5 rounded-lg border border-slate-200 shrink-0">
              <button type="button" onclick="adjustFollowSetWeight(${sIdx}, -${step})" class="w-4 h-5 font-bold text-slate-500">-</button>
              <input type="number" value="${st.weight}" step="0.25" onchange="updateFollowSetVal(${sIdx}, 'weight', this.value)" class="w-10 text-center font-bold text-blue-600 text-xs focus:outline-none">
              <span class="text-[9px] text-slate-400">kg</span>
              <button type="button" onclick="adjustFollowSetWeight(${sIdx}, ${step})" class="w-4 h-5 font-bold text-slate-500">+</button>
            </div>
            <div class="flex items-center bg-white px-1 py-0.5 rounded-lg border border-slate-200 shrink-0">
              <button type="button" onclick="adjustFollowSetReps(${sIdx}, -1)" class="w-4 h-5 font-bold text-slate-500">-</button>
              <input type="number" value="${st.reps}" onchange="updateFollowSetVal(${sIdx}, 'reps', this.value)" class="w-7 text-center font-bold text-slate-800 text-xs focus:outline-none">
              <span class="text-[9px] text-slate-400">${escapeHtml(curItem.unit)}</span>
              <button type="button" onclick="adjustFollowSetReps(${sIdx}, 1)" class="w-4 h-5 font-bold text-slate-500">+</button>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${st.done ? '<span class="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 text-[10px] font-bold">✓ 已完成</span>' : ''}
              ${curItem.setsList.length > 1 ? `<button type="button" onclick="removeFollowSet(${sIdx})" title="删除本组" class="w-6 h-6 flex items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-400 hover:text-rose-500 font-bold text-sm">&times;</button>` : ''}
            </div>
          </div>
          ${st.done && (st.trainSec > 0 || st.restSec > 0) ? `
            <div class="flex items-center justify-between text-[10px] text-emerald-700/90 mt-1 pt-1 border-t border-emerald-200/70">
              <span>⏱ 本组训练 ${formatDurationCN(st.trainSec)}${st.restSec > 0 ? ` · 组间间歇 ${formatDurationCN(st.restSec)}` : ''}</span>
              <span class="text-emerald-600/75">${escapeHtml(st.doneAt || '')}</span>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }
  const liveStatEl = document.getElementById('followActiveExLiveStat');
  if (liveStatEl) liveStatEl.innerText = `${curExDoneSets}/${curItem.setsList.length}组 · ${Math.round(curExVol)}kg`;
  const prTagEl = document.getElementById('followActiveExPrTag');
  if (prTagEl) prTagEl.classList.toggle('hidden', !isNewPr);
  const noteIn = document.getElementById('followExNoteInput');
  if (noteIn) noteIn.value = curItem.note || '';
}

function selectFollowQueueIdx(idx) {
  if (followSession.currentIdx === idx) { openExerciseAnimModal(); return; }
  followSession.currentIdx = idx;
  schedulePersistTodayWorkout();
  renderFollowView();
}

function stepFollowExercise(delta) {
  const len = followSession.items.length;
  if (!len) return;
  followSession.currentIdx = (followSession.currentIdx + delta + len) % len;
  schedulePersistTodayWorkout();
  renderFollowView();
}

function swapFollowCurrentToAlt() {
  const curItem = getFollowActiveItem();
  if (!curItem) return;
  const altId = ALTERNATIVE_MAP[curItem.exId];
  const all = getAllExercises();
  const altEx = getExerciseById(altId) || all.filter(e => e.part === curItem.part && e.id !== curItem.exId)[0];
  if (!altEx) { showToast('当前动作暂无其他平替'); return; }
  const isQ = (myIdentity === '亲亲');
  const newW = isQ ? altEx.weightQin : altEx.weightHeng;
  curItem.exId = altEx.id;
  curItem.name = altEx.name;
  curItem.unit = altEx.unit || '次';
  curItem.setsList.forEach(s => { s.weight = newW; s.reps = altEx.defaultReps; });
  schedulePersistTodayWorkout();
  renderFollowView();
  showToast(`已切换平替动作：${altEx.shortTab || cleanDisplayExName(altEx.name)}`);
}

function adjustFollowSetWeight(sIdx, delta) {
  const curItem = getFollowActiveItem();
  if (!curItem || !curItem.setsList[sIdx]) return;
  curItem.setsList[sIdx].weight = Math.max(0, Number((Number(curItem.setsList[sIdx].weight || 0) + delta).toFixed(2)));
  schedulePersistTodayWorkout();
  renderFollowView();
}

function adjustFollowSetReps(sIdx, delta) {
  const curItem = getFollowActiveItem();
  if (!curItem || !curItem.setsList[sIdx]) return;
  curItem.setsList[sIdx].reps = Math.max(1, (parseInt(curItem.setsList[sIdx].reps) || 1) + delta);
  schedulePersistTodayWorkout();
  renderFollowView();
}

function updateFollowSetVal(sIdx, field, val) {
  const curItem = getFollowActiveItem();
  if (!curItem || !curItem.setsList[sIdx]) return;
  curItem.setsList[sIdx][field] = Math.max(0, parseFloat(val) || 0);
  schedulePersistTodayWorkout();
  renderFollowView();
}

function addFollowWarmupSet() {
  const curItem = getFollowActiveItem();
  if (!curItem) return;
  const baseW = curItem.setsList[0] ? curItem.setsList[0].weight : 30;
  const warmW = baseW > 20 ? Math.max(20, Math.round((baseW * 0.6) / 2.5) * 2.5) : Math.round(baseW * 0.5);
  curItem.setsList.unshift({ setNo: 1, type: '热身', weight: warmW, reps: 12, rpe: '轻松(RIR3+)', done: false });
  schedulePersistTodayWorkout();
  renderFollowView();
  showToast('已在首行插入 60% 配重热身组');
}

function addFollowWorkingSet(isDropSet) {
  const curItem = getFollowActiveItem();
  if (!curItem) return;
  const last = curItem.setsList[curItem.setsList.length - 1] || { weight: 30, reps: 12 };
  const newW = isDropSet ? Math.max(0, Math.round((last.weight * 0.8) / 2.5) * 2.5) : last.weight;
  curItem.setsList.push({
    setNo: curItem.setsList.length + 1,
    type: isDropSet ? '递减' : '正式',
    weight: newW,
    reps: last.reps,
    rpe: isDropSet ? '力竭(RIR0)' : '到位(RIR2)',
    done: false
  });
  schedulePersistTodayWorkout();
  renderFollowView();
  showToast(isDropSet ? `已追加递减组 (${newW}kg)` : '已追加 1 组正式组');
}

function removeFollowSet(sIdx) {
  const curItem = getFollowActiveItem();
  if (!curItem || curItem.setsList.length <= 1) return;
  curItem.setsList.splice(sIdx, 1);
  schedulePersistTodayWorkout();
  renderFollowView();
}

function buildExerciseTimingStats(item, setsSubset, nowMs) {
  finalizeActiveRestDuration(nowMs);
  const list = setsSubset || item.setsList || [];
  const defaultRest = (item.part === 'warmup' || item.part === 'stretch') ? 30 : 90;
  const setTimings = list.map((s, idx) => {
    const estTrain = item.unit === '秒' ? (Number(s.reps) || 30) : Math.max(15, (Number(s.reps) || 10) * 3);
    const trainSec = (Number(s.trainSec) > 0) ? Math.round(Number(s.trainSec)) : estTrain;
    const restSec = (Number(s.restSec) > 0) ? Math.round(Number(s.restSec)) : (idx < list.length - 1 ? defaultRest : 0);
    return {
      setNo: idx + 1,
      type: s.type || '正式',
      weight: Number(s.weight) || 0,
      reps: Number(s.reps) || 0,
      trainSec,
      restSec,
      doneAt: s.doneAt || formatHHMMSS(nowMs)
    };
  });
  const totalTrainSec = setTimings.reduce((acc, s) => acc + s.trainSec, 0);
  const totalRestSec = setTimings.reduce((acc, s) => acc + s.restSec, 0);
  const wallExSec = item.startedAtMs ? Math.max(0, Math.round((nowMs - item.startedAtMs) / 1000)) : 0;
  const exerciseDurationSec = Math.max(totalTrainSec + totalRestSec, wallExSec > 0 && wallExSec <= 3600 ? wallExSec : 0);
  const sessionTotalSec = Math.max(followSession.elapsedSec || 0, exerciseDurationSec);
  return { setTimings, totalTrainSec, totalRestSec, exerciseDurationSec, sessionTotalSec };
}

async function finishCurrentFollowExercise() {
  const curItem = getFollowActiveItem();
  if (!curItem) return;
  if (curItem.savedToCloud) {
    if (followSession.currentIdx < followSession.items.length - 1) {
      followSession.currentIdx++;
      renderFollowView();
    } else {
      openFollowSummaryModal();
    }
    return;
  }
  const cleanName = cleanDisplayExName(curItem.name);
  await withBlockingSave(`正在保存「${cleanName}」...`, '正在写入本地并上传至 GitHub 云端，请稍候', async () => {
    curItem.setsList.forEach(s => { s.done = true; });
    const myData = myIdentity === '哼哼' ? dataH : dataQ;
    const nowMs = Date.now();
    const targetDate = getTodayStr();
    if (!curItem.savedLocally) {
      const setsCount = curItem.setsList.length;
      const maxW = Math.max(...curItem.setsList.map(s => Number(s.weight) || 0));
      const avgReps = Math.round(curItem.setsList.reduce((acc, s) => acc + (Number(s.reps) || 0), 0) / setsCount);
      const totalVol = Math.round(curItem.setsList.reduce((acc, s) => acc + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0) * 10) / 10;
      const timing = buildExerciseTimingStats(curItem, curItem.setsList, nowMs);
      const setDetailsStr = timing.setTimings.map(s => `${s.type}${s.setNo}:${s.weight}kg×${s.reps}(练${s.trainSec}s${s.restSec > 0 ? '/休' + s.restSec + 's' : ''})`).join(' / ');
      const userNote = (curItem.note || '').trim();
      const finalNote = userNote ? `${userNote} [${setDetailsStr}]` : setDetailsStr;
      const newRec = {
        id: `rec_${nowMs}`,
        time: nowMs,
        date: targetDate,
        part: curItem.part,
        exerciseId: curItem.exId,
        exerciseName: curItem.name,
        unit: curItem.unit || '次',
        sets: setsCount,
        reps: avgReps,
        weight: maxW,
        volume: totalVol,
        totalTrainSec: timing.totalTrainSec,
        totalRestSec: timing.totalRestSec,
        exerciseDurationSec: timing.exerciseDurationSec,
        sessionTotalSec: timing.sessionTotalSec,
        setTimings: timing.setTimings,
        planTitle: followSession.planName || '',
        note: finalNote,
        author: myIdentity
      };
      myData.records.unshift(newRec);
      myData.dailyUpdatedAt = nowMs;
      myData.updatedAt = nowMs;
      curItem.savedLocally = true;
      if (!myData.dateIndex) myData.dateIndex = {};
      const dayRecsNow = myData.records.filter(r => r.date === targetDate);
      myData.dateIndex[targetDate] = buildDateIndexMeta(dayRecsNow, followSession.planName || '');
      saveLocalCache();
    }
    const syncOk = await commitSingleRoleSync('daily', myIdentity, targetDate);
    if (syncOk) {
      curItem.savedToCloud = true;
      (followSession.items || []).forEach(it => { if (it.savedLocally) it.savedToCloud = true; });
    }
    renderRecordsView();
    if (followSession.currentIdx < followSession.items.length - 1) {
      followSession.currentIdx++;
      activeSetStartEpochMs = Date.now();
      const nextIt = getFollowActiveItem();
      if (nextIt && !nextIt.startedAtMs) nextIt.startedAtMs = activeSetStartEpochMs;
    }
    renderFollowView();
    if (syncOk) showToast(`✅ 已保存「${cleanName}」并上传云端`);
    else {
      const reason = lastCloudSyncError ? `（${lastCloudSyncError.shortReason}）` : '';
      showToast(`⚠️ 「${cleanName}」已存本地，云端上传失败${reason}`);
    }
  });
}

function openFollowAddExModal() {
  selectFollowAddCat(followAddCat || 'back');
  document.getElementById('followAddExModal').classList.remove('hidden');
}

function closeFollowAddExModal() {
  document.getElementById('followAddExModal').classList.add('hidden');
}

function selectFollowAddCat(cat) {
  followAddCat = cat;
  ['warmup', 'back', 'legs', 'chest', 'core', 'stretch'].forEach(c => {
    const b = document.getElementById(`fAddCat_${c}`);
    if (!b) return;
    b.className = (c === cat)
      ? 'py-1 rounded text-[10px] font-bold text-center bg-blue-600 text-white'
      : 'py-1 rounded text-[10px] text-center text-slate-600';
  });
  const list = getAllExercises().filter(e => e.part === cat);
  document.getElementById('followAddExSelect').innerHTML = list.map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join('');
}

function confirmFollowAddEx() {
  const exId = document.getElementById('followAddExSelect').value;
  const ex = getExerciseById(exId);
  if (!ex) return;
  closeFollowAddExModal();
  startFollowByExerciseObj(ex);
}

function startFollowByExerciseObj(ex) {
  if (!ex) return;
  const existingIdx = followSession.items.findIndex(it => it.exId === ex.id && !it.savedToCloud);
  if (existingIdx >= 0) {
    followSession.currentIdx = existingIdx;
  } else {
    const isQ = (myIdentity === '亲亲');
    const hist = getExerciseHistoryStats(ex.id);
    const w = hist ? hist.lastRec.weight : (isQ ? ex.weightQin : ex.weightHeng);
    const reps = hist ? hist.lastRec.reps : ex.defaultReps;
    const setsList = [];
    for (let s = 1; s <= ex.defaultSets; s++) {
      setsList.push({ setNo: s, type: '正式', weight: w, reps, rpe: '到位(RIR2)', done: false });
    }
    followSession.items.push({
      exId: ex.id,
      name: ex.name,
      part: ex.part,
      unit: ex.unit || '次',
      note: '',
      savedToCloud: false,
      savedLocally: false,
      setsList
    });
    followSession.currentIdx = followSession.items.length - 1;
  }
  switchMainTab('follow');
  schedulePersistTodayWorkout();
  renderFollowView();
}

function startFollowSingleExercise() {
  const ex = getCurrentEx();
  if (ex) startFollowByExerciseObj(ex);
}

function startFollowFromModalPlan() {
  if (!editingPlanObj) return;
  initFollowSessionFromPlan(editingPlanObj.id);
  closePlanDetailModal();
  switchMainTab('follow');
  renderFollowView();
}

function openFollowSummaryModal() {
  const items = followSession.items || [];
  let doneSets = 0, totalSets = 0, totalVol = 0;
  items.forEach(it => {
    it.setsList.forEach(s => {
      totalSets++;
      if (s.done) {
        doneSets++;
        totalVol += (Number(s.weight) || 0) * (Number(s.reps) || 0);
      }
    });
  });
  const mins = Math.max(1, Math.round(followSession.elapsedSec / 60));
  const kcalBurned = Math.round(mins * 6.5 + doneSets * 8);
  const bodyEl = document.getElementById('followSummaryBody');
  bodyEl.innerHTML = `
    <div class="p-3 rounded-xl bg-slate-900 text-white grid grid-cols-4 gap-1.5 text-center whitespace-nowrap">
      <div><div class="text-[10px] text-slate-400">训练用时</div><div class="text-xs font-bold text-emerald-400 mt-0.5">${mins} 分钟</div></div>
      <div><div class="text-[10px] text-slate-400">打卡组数</div><div class="text-xs font-bold text-blue-400 mt-0.5">${doneSets}/${totalSets} 组</div></div>
      <div><div class="text-[10px] text-slate-400">总容量</div><div class="text-xs font-bold text-amber-400 mt-0.5">${Math.round(totalVol)} kg</div></div>
      <div><div class="text-[10px] text-slate-400">估算消耗</div><div class="text-xs font-bold text-rose-400 mt-0.5">${kcalBurned} 千卡</div></div>
    </div>
    <div class="space-y-1.5">
      ${items.map((it, i) => {
        const dCnt = it.setsList.filter(s => s.done).length;
        return `
          <div class="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 whitespace-nowrap">
            <span onclick="closeFollowSummaryModal(); openExerciseAnimModal('${escapeJsAttr(it.exId)}')" class="font-bold text-slate-800 truncate flex-1 cursor-pointer hover:text-blue-600 underline decoration-dotted">${i + 1}. ${escapeHtml(cleanDisplayExName(it.name))}</span>
            <span class="text-[11px] text-slate-500 shrink-0">${dCnt}/${it.setsList.length}组</span>
            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${it.savedToCloud ? 'bg-emerald-100 text-emerald-700' : (it.savedLocally || dCnt > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600')}">
              ${it.savedToCloud ? '已上传云端' : (it.savedLocally ? '待上传云端' : (dCnt > 0 ? '待归档' : '未开始'))}
            </span>
          </div>
        `;
      }).join('')}
    </div>
  `;
  document.getElementById('followSummaryModal').classList.remove('hidden');
}

function closeFollowSummaryModal() {
  document.getElementById('followSummaryModal').classList.add('hidden');
}

async function saveRemainingFollowAndFinish() {
  const needLocalAdd = (followSession.items || []).filter(it => !it.savedLocally && !it.savedToCloud && it.setsList.some(s => s.done));
  const needCloudRetry = (followSession.items || []).filter(it => it.savedLocally && !it.savedToCloud);
  const hasDirty = hasPendingDirtySync();
  if (!needLocalAdd.length && !needCloudRetry.length && !hasDirty) {
    closeFollowSummaryModal();
    showToast('✅ 所有已打卡动作均已同步至云端');
    return;
  }
  const actionLabel = needLocalAdd.length > 0 ? `正在归档 ${needLocalAdd.length} 项记录...` : '正在补传未同步记录到云端...';
  await withBlockingSave(actionLabel, '正在上传至 GitHub 云端，请稍候', async () => {
    const myData = myIdentity === '哼哼' ? dataH : dataQ;
    const nowMs = Date.now();
    const dateStr = getTodayStr();
    if (needLocalAdd.length > 0) {
      const added = needLocalAdd.map((it, idx) => {
        const doneList = it.setsList.filter(s => s.done);
        const setsCount = doneList.length;
        const maxW = Math.max(...doneList.map(s => Number(s.weight) || 0));
        const avgReps = Math.round(doneList.reduce((a, s) => a + (Number(s.reps) || 0), 0) / setsCount);
        const totalVol = Math.round(doneList.reduce((a, s) => a + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0) * 10) / 10;
        const timing = buildExerciseTimingStats(it, doneList, nowMs);
        const details = timing.setTimings.map(s => `${s.type}${s.setNo}:${s.weight}kg×${s.reps}(练${s.trainSec}s${s.restSec > 0 ? '/休' + s.restSec + 's' : ''})`).join('/');
        return {
          id: `rec_${nowMs}_${idx}`,
          time: nowMs + idx,
          date: dateStr,
          part: it.part,
          exerciseId: it.exId,
          exerciseName: it.name,
          unit: it.unit || '次',
          sets: setsCount,
          reps: avgReps,
          weight: maxW,
          volume: totalVol,
          totalTrainSec: timing.totalTrainSec,
          totalRestSec: timing.totalRestSec,
          exerciseDurationSec: timing.exerciseDurationSec,
          sessionTotalSec: timing.sessionTotalSec,
          setTimings: timing.setTimings,
          planTitle: followSession.planName || '',
          note: it.note ? `${it.note} [${details}]` : `跟练归档 [${details}]`,
          author: myIdentity
        };
      });
      myData.records.unshift(...added);
      myData.dailyUpdatedAt = nowMs;
      myData.updatedAt = nowMs;
      needLocalAdd.forEach(it => { it.savedLocally = true; });
      if (!myData.dateIndex) myData.dateIndex = {};
      const dayRecsNow = myData.records.filter(r => r.date === dateStr);
      myData.dateIndex[dateStr] = buildDateIndexMeta(dayRecsNow, followSession.planName || '');
      saveLocalCache();
    }
    const syncOk = await commitSingleRoleSync('daily', myIdentity, dateStr);
    if (syncOk) {
      (followSession.items || []).forEach(it => { if (it.savedLocally) it.savedToCloud = true; });
      if (hasPendingDirtySync()) await flushCloudSyncQueue(false);
    }
    renderFollowView();
    renderRecordsView();
    closeFollowSummaryModal();
    if (syncOk) showToast('✅ 今日训练记录已成功上传至 GitHub 云端！');
    else {
      const reason = lastCloudSyncError ? `（${lastCloudSyncError.shortReason}）` : '';
      showToast(`⚠️ 已存本地，云端上传失败${reason}，点右上角可重试`);
    }
  });
}

function lockReadonlyIdentityUI() {
  if (myIdentity !== '哼哼' && myIdentity !== '亲亲') myIdentity = '哼哼';
  refreshRoleDynamicMeta();
  const roleInfo = ROLES[myIdentity];
  document.getElementById('headerRoleReadonly').innerText = roleInfo.desc;
  document.getElementById('currentIdentityLabel').innerText = roleInfo.desc;
  document.getElementById('planOwnerTitle').innerText = roleInfo.desc;
  const ownerTag = document.getElementById('recordOwnerTag');
  if (ownerTag) {
    ownerTag.innerText = showOnlyCurrentRoleInLog ? roleInfo.name : '双人全部';
    ownerTag.className = `px-1.5 py-0.5 rounded text-[10px] font-bold ${myIdentity === '亲亲' ? 'bg-rose-50 text-rose-600' : 'bg-blue-50 text-blue-600'}`;
  }
  const myData = getMyData();
  document.getElementById('planCountLabel').innerText = (myData.plans || []).length;
}

function switchMainTab(tab) {
  currentMainTab = tab;
  document.getElementById('view_follow').classList.toggle('hidden', tab !== 'follow');
  document.getElementById('view_records').classList.toggle('hidden', tab !== 'records');
  document.getElementById('view_actions').classList.toggle('hidden', tab !== 'actions');
  document.getElementById('partTabsRow').classList.toggle('hidden', tab !== 'actions');
  ['follow', 'records', 'actions'].forEach(k => {
    const b = document.getElementById(`mainTab_${k}`);
    if (!b) return;
    b.className = (k === tab)
      ? 'seg-btn active py-1.5 rounded-lg text-xs flex items-center justify-center gap-1'
      : 'seg-btn py-1.5 rounded-lg text-xs text-slate-600 flex items-center justify-center gap-1';
  });
  if (tab === 'follow') {
    renderFollowView();
  } else if (tab === 'records') {
    renderRecordsView();
  } else {
    renderSingleActionView();
    const canvas = document.getElementById('active_anim_canvas');
    const ex = getCurrentEx();
    if (canvas && ex) drawStage(canvas, ex, performance.now());
  }
  syncAnimationLoopState();
}

function switchRecordSubTab(sub) {
  currentRecordSubTab = sub;
  ['logbook', 'plans', 'custom'].forEach(k => {
    document.getElementById(`subView_${k}`).classList.toggle('hidden', k !== sub);
    document.getElementById(`subTab_${k}`).className = (k === sub)
      ? 'sub-seg active py-1 rounded-lg text-[11px] border text-center'
      : 'sub-seg py-1 rounded-lg text-[11px] border border-transparent text-slate-600 text-center';
  });
  if (sub === 'logbook') renderRecordsView();
  else if (sub === 'plans') renderPlansSubView();
  else if (sub === 'custom') {
    updateCustomExAnimOptions();
    renderCustomExSubView();
  }
}

function switchPartTab(part) {
  currentPartTab = part;
  const sInput = document.getElementById('actionSearchInput');
  if (sInput && sInput.value) sInput.value = '';
  ['warmup', 'back', 'legs', 'chest', 'core', 'stretch'].forEach(p => {
    const el = document.getElementById(`partTab_${p}`);
    if (!el) return;
    el.className = (p === part)
      ? 'part-tab active py-1 rounded-lg text-[11px] text-center'
      : 'part-tab py-1 rounded-lg text-[11px] text-slate-600 text-center';
  });
  if (currentMainTab === 'actions') {
    renderSingleActionView();
    const canvas = document.getElementById('active_anim_canvas');
    const ex = getCurrentEx();
    if (canvas && ex) drawStage(canvas, ex, performance.now());
    syncAnimationLoopState();
  }
}

function clearActionSearch() {
  const sInput = document.getElementById('actionSearchInput');
  if (sInput) sInput.value = '';
  renderSingleActionView();
}

function selectExercise(exId) {
  const ex = getExerciseById(exId);
  if (!ex) return;
  currentPartTab = ex.part;
  selectedExByPart[ex.part] = ex.id;
  ['warmup', 'back', 'legs', 'chest', 'core', 'stretch'].forEach(p => {
    const el = document.getElementById(`partTab_${p}`);
    if (!el) return;
    el.className = (p === ex.part)
      ? 'part-tab active py-1 rounded-lg text-[11px] text-center'
      : 'part-tab py-1 rounded-lg text-[11px] text-slate-600 text-center';
  });
  if (currentMainTab === 'actions') {
    renderSingleActionView();
    const canvas = document.getElementById('active_anim_canvas');
    if (canvas) drawStage(canvas, ex, performance.now());
    syncAnimationLoopState();
  }
}

function swapToAlternativeEx() {
  const cur = getCurrentEx();
  if (!cur) return;
  const altId = ALTERNATIVE_MAP[cur.id];
  const all = getAllExercises();
  const altEx = getExerciseById(altId) || all.filter(e => e.part === cur.part && e.id !== cur.id)[0];
  if (!altEx) { showToast('当前动作暂无其他平替'); return; }
  selectedExByPart[altEx.part] = altEx.id;
  if (altEx.part !== currentPartTab) switchPartTab(altEx.part);
  else selectExercise(altEx.id);
  showToast(`已切换平替动作：${altEx.shortTab || cleanDisplayExName(altEx.name)}`);
}

function toggleRoleViewMode() {
  showOnlyCurrentRoleInLog = !showOnlyCurrentRoleInLog;
  document.getElementById('roleViewBtn').innerText = showOnlyCurrentRoleInLog ? '只看自己' : '双人全部';
  lockReadonlyIdentityUI();
  renderRecordsView();
}

async function deleteRecord(recId, author) {
  if (!confirm('确定要删除这条训练记录吗？')) return;
  await withBlockingSave('正在删除记录...', '正在更新本地并同步云端，请稍候', async () => {
    const isHeng = (author !== '亲亲');
    const roleName = isHeng ? '哼哼' : '亲亲';
    const targetData = isHeng ? dataH : dataQ;
    const removedRec = (targetData.records || []).find(r => String(r.id || r.time) === String(recId));
    targetData.records = (targetData.records || []).filter(r => String(r.id || r.time) !== String(recId));
    targetData.dailyUpdatedAt = Date.now();
    targetData.updatedAt = Date.now();
    recentlyDeletedIds.add(String(recId));
    if (removedRec && removedRec.date === ((document.getElementById('logDateInput') && document.getElementById('logDateInput').value) || getTodayStr())) {
      (followSession.items || []).forEach(it => {
        if (it.exId === removedRec.exerciseId) {
          it.savedToCloud = false;
          it.savedLocally = false;
        }
      });
    }
    const delDate = (removedRec && removedRec.date) || logbookSelectedDate || getTodayStr();
    if (!targetData.dateIndex) targetData.dateIndex = {};
    const leftDayRecs = (targetData.records || []).filter(r => r.date === delDate);
    if (leftDayRecs.length > 0) targetData.dateIndex[delDate] = buildDateIndexMeta(leftDayRecs, '');
    else {
      delete targetData.dateIndex[delDate];
      recentlyDeletedDates.add(`${roleName}|${delDate}`);
    }
    saveLocalCache();
    const syncOk = await commitSingleRoleSync('daily', roleName, delDate);
    renderFollowView();
    renderRecordsView();
    showToast(syncOk ? '✅ 已删除该条记录并同步云端' : '⚡ 已在本地删除（联网后自动同步）');
  });
}

function getAllMergedRecords() {
  const hList = (dataH.records || []).map(r => ({ ...r, author: '哼哼' }));
  const qList = (dataQ.records || []).map(r => ({ ...r, author: '亲亲' }));
  const map = new Map();
  [...hList, ...qList].forEach(r => map.set(r.id || r.time, r));
  return Array.from(map.values()).sort((a, b) => (b.time || 0) - (a.time || 0));
}

function shiftLogbookMonth(delta) {
  if (delta === 0) {
    const d = new Date();
    logbookCalYear = d.getFullYear();
    logbookCalMonth = d.getMonth();
    selectLogbookCalendarDate(getTodayStr(), false);
    return;
  }
  logbookCalMonth += delta;
  if (logbookCalMonth < 0) { logbookCalMonth = 11; logbookCalYear--; }
  else if (logbookCalMonth > 11) { logbookCalMonth = 0; logbookCalYear++; }
  renderMonthlyFitnessCalendar();
}

async function selectLogbookCalendarDate(dateStr, forceCloud = false) {
  logbookSelectedDate = dateStr;
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    logbookCalYear = parseInt(parts[0], 10);
    logbookCalMonth = parseInt(parts[1], 10) - 1;
  }
  renderMonthlyFitnessCalendar();
  const box = document.getElementById('dailyRecordsListContainer');
  const titleEl = document.getElementById('logbookSelectedDateTitle');
  if (titleEl) titleEl.innerText = `${dateStr} 训练记录`;
  if (GITHUB_TOKEN && (forceCloud || !loadedDateKeys.has(`${myIdentity}|${dateStr}`) || (!showOnlyCurrentRoleInLog && !loadedDateKeys.has(`${myIdentity === '亲亲' ? '哼哼' : '亲亲'}|${dateStr}`)))) {
    isLogbookDateLoading = true;
    if (box) {
      box.innerHTML = `<div class="py-6 flex flex-col items-center justify-center gap-2 text-xs text-slate-500"><div class="w-6 h-6 rounded-full border-2 border-slate-200 border-t-blue-600 animate-spin"></div><span>正在按日期从云端读取 ${escapeHtml(dateStr)}.json...</span></div>`;
    }
    const rolesToLoad = showOnlyCurrentRoleInLog ? [myIdentity] : ['哼哼', '亲亲'];
    await Promise.all(rolesToLoad.map(r => fetchRoleDateFromCloud(r, dateStr, forceCloud)));
    isLogbookDateLoading = false;
  }
  renderMonthlyFitnessCalendar();
  renderLogbookSelectedDateRecords();
}

function renderMonthlyFitnessCalendar() {
  const grid = document.getElementById('monthlyFitnessCalendarGrid');
  const titleEl = document.getElementById('logbookMonthTitle');
  if (!grid) return;
  if (titleEl) titleEl.innerText = `${logbookCalYear}年${logbookCalMonth + 1}月`;
  const firstDay = new Date(logbookCalYear, logbookCalMonth, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(logbookCalYear, logbookCalMonth + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push('<div class="h-11 rounded-xl bg-slate-50/40"></div>');
  const curToday = getTodayStr();
  let trainedDaysInMonth = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dStr = `${logbookCalYear}-${String(logbookCalMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isToday = (dStr === curToday);
    const isSel = (dStr === logbookSelectedDate);
    const info = getScheduledPlanTitleForDate(dStr, myIdentity);
    if (info.completed) trainedDaysInMonth++;
    let cellCls = 'bg-slate-50 border-slate-200/80 text-slate-700 hover:bg-blue-50/50';
    let labelCls = 'text-slate-400';
    if (isSel) {
      cellCls = 'bg-slate-900 border-slate-900 text-white shadow-sm ring-2 ring-blue-400/60';
      labelCls = info.completed ? 'text-emerald-300 font-bold' : 'text-blue-200';
    } else if (info.completed) {
      cellCls = 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold';
      labelCls = 'text-emerald-700 font-extrabold';
    } else if (isToday) {
      cellCls = 'bg-blue-50 border-blue-300 text-blue-900 font-bold';
      labelCls = 'text-blue-600 font-bold';
    }
    const isPast = (dStr < curToday);
    const shortTag = info.completed ? (info.title || '已练').slice(0, 4) : (isPast ? '无训练' : '');
    const tagSizeCls = info.completed ? 'text-[8.5px]' : 'text-[7.5px] tracking-tighter';
    cells.push(`
      <button type="button" onclick="selectLogbookCalendarDate('${dStr}', false)" class="h-11 px-0.5 py-1 rounded-xl border flex flex-col items-center ${shortTag ? 'justify-between' : 'justify-center'} transition active:scale-95 overflow-hidden ${cellCls}">
        <span class="text-[10.5px] leading-none font-bold">${d}${isToday ? '·今' : ''}</span>
        ${shortTag ? `<span class="${tagSizeCls} leading-tight truncate w-full text-center ${labelCls}">${escapeHtml(shortTag)}</span>` : ''}
      </button>
    `);
  }
  grid.innerHTML = cells.join('');
  const statEl = document.getElementById('statSummaryText');
  if (statEl) statEl.innerText = `${logbookCalYear}年${logbookCalMonth + 1}月已打卡 ${trainedDaysInMonth} 天 · 点击日期按需读取`;
}

function renderRecordCardHtml(r, i, dateStr) {
  const isQin = (r.author === '亲亲');
  const tagCls = isQin ? 'bg-rose-50 text-rose-600 border-rose-200' : 'bg-blue-50 text-blue-600 border-blue-200';
  const u = escapeHtml(r.unit || '次');
  const hasTimings = Array.isArray(r.setTimings) && r.setTimings.length > 0;
  const timeBadgesHtml = (r.exerciseDurationSec > 0 || r.totalRestSec > 0 || r.sessionTotalSec > 0) ? `
    <div class="flex flex-wrap items-center gap-1 mt-1 text-[10px]">
      ${r.exerciseDurationSec > 0 ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">动作耗时 ${formatDurationCN(r.exerciseDurationSec)}</span>` : ''}
      ${r.totalRestSec > 0 ? `<span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-bold">间歇 ${formatDurationCN(r.totalRestSec)}</span>` : ''}
      ${r.sessionTotalSec > 0 ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-medium">总计时 ${formatDurationCN(r.sessionTotalSec)}</span>` : ''}
    </div>
  ` : '';
  const setTimingsHtml = hasTimings ? `
    <div class="mt-1.5 pt-1.5 border-t border-slate-200/80 space-y-1">
      ${r.setTimings.map(st => `
        <div class="flex items-center justify-between text-[10px] bg-white px-2 py-1 rounded-lg border border-slate-200/70">
          <span class="font-bold text-slate-700">${escapeHtml(st.type)}${st.setNo} · ${st.weight > 0 ? st.weight + 'kg' : '自重'}×${st.reps}${u}</span>
          <span class="text-slate-500">练<strong class="text-emerald-600">${formatDurationCN(st.trainSec)}</strong>${st.restSec > 0 ? ` · 休<strong class="text-amber-600">${formatDurationCN(st.restSec)}</strong>` : ''}</span>
        </div>
      `).join('')}
    </div>
  ` : (r.note ? `<div class="text-[11px] text-slate-500 mt-0.5 truncate">明细：${escapeHtml(r.note)}</div>` : '');
  return `
    <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
      <div class="flex items-start justify-between gap-2">
        <div onclick="openExerciseAnimModal('${escapeJsAttr(r.exerciseId)}')" class="min-w-0 flex-1 cursor-pointer overflow-hidden">
          <div class="flex items-center gap-1 whitespace-nowrap">
            <span class="px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${tagCls}">${escapeHtml(r.author)}</span>
            <span class="text-xs font-bold text-slate-900 hover:text-blue-600 underline decoration-dotted truncate">${i + 1}. ${escapeHtml(cleanDisplayExName(r.exerciseName))}</span>
          </div>
          <div class="text-xs font-bold text-blue-700 mt-1 whitespace-nowrap">
            ${r.sets} 组 × ${r.reps} ${u} × ${r.weight > 0 ? r.weight + ' kg' : '自重'}
            ${r.volume > 0 ? `<span class="text-[10px] font-normal text-slate-400 ml-1">(容量 ${r.volume}kg)</span>` : ''}
          </div>
          ${timeBadgesHtml}
        </div>
        ${r.author === myIdentity ? `<button type="button" onclick="event.stopPropagation(); deleteRecord('${escapeJsAttr(r.id || r.time)}', '${escapeJsAttr(r.author)}')" class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 font-bold text-xs shrink-0 active:scale-95 transition">删除</button>` : ''}
      </div>
      ${setTimingsHtml}
    </div>
  `;
}

function renderLogbookSelectedDateRecords() {
  const curToday = getTodayStr();
  const dateStr = logbookSelectedDate || curToday;
  const titleEl = document.getElementById('logbookSelectedDateTitle');
  const subEl = document.getElementById('logbookSelectedDateSub');
  const box = document.getElementById('dailyRecordsListContainer');
  if (!box) return;
  if (titleEl) titleEl.innerText = `${dateStr} 训练记录`;
  const all = getAllMergedRecords().filter(r => r.date === dateStr);
  const list = showOnlyCurrentRoleInLog ? all.filter(r => r.author === myIdentity) : all;
  const planInfo = getScheduledPlanTitleForDate(dateStr, myIdentity);
  if (!list.length) {
    const isPastSel = (dateStr < curToday);
    const isTodaySel = (dateStr === curToday);
    if (subEl) subEl.innerText = isPastSel ? `${dateStr} 当日无训练` : `${dateStr} 暂无训练记录`;
    box.innerHTML = `
      <div class="text-center py-5 space-y-2 bg-slate-50 rounded-xl border border-dashed border-slate-200">
        <div class="text-xs font-bold text-slate-500">${dateStr} ${isPastSel ? '当日无训练' : '尚无训练记录'}</div>
        <div class="text-[10.5px] text-slate-400">${isTodaySel ? '今天还未开始训练，可前往跟练页开启今日训练' : '非今天日期仅支持查看历史记录，无法补练或提前训练'}</div>
        ${isTodaySel ? `<button type="button" onclick="selectWeekDate('${curToday}'); switchMainTab('follow');" class="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold active:scale-95">前往今天开始训练 →</button>` : ''}
      </div>
    `;
    return;
  }
  const totalSets = list.reduce((s, r) => s + (Number(r.sets) || 0), 0);
  const totalVol = list.reduce((s, r) => s + (Number(r.volume) || 0), 0);
  const sumExSec = list.reduce((s, r) => s + (Number(r.exerciseDurationSec) || 0), 0);
  const sumRestSec = list.reduce((s, r) => s + (Number(r.totalRestSec) || 0), 0);
  const maxSessSec = Math.max(0, ...list.map(r => Number(r.sessionTotalSec) || 0));
  const dayTotalSec = Math.max(maxSessSec, sumExSec);
  if (subEl) {
    subEl.innerText = `${planInfo.fullTitle ? planInfo.fullTitle + ' · ' : ''}${list.length}项 · ${totalSets}组 · ${Math.round(totalVol)}kg${dayTotalSec > 0 ? ` · 总时${formatDurationCN(dayTotalSec)}` : ''}${sumRestSec > 0 ? ` · 间歇${formatDurationCN(sumRestSec)}` : ''}`;
  }
  box.innerHTML = list.map((r, i) => renderRecordCardHtml(r, i, dateStr)).join('');
}

function renderRecordsView() {
  const all = getAllMergedRecords();
  const roleFiltered = showOnlyCurrentRoleInLog ? all.filter(r => r.author === myIdentity) : all;
  const todayCnt = roleFiltered.filter(r => r.date === getTodayStr()).length;
  const badge = document.getElementById('todayCountBadge');
  if (badge) {
    badge.innerText = todayCnt;
    badge.classList.toggle('hidden', todayCnt === 0);
  }
  renderMonthlyFitnessCalendar();
  if (!isLogbookDateLoading) renderLogbookSelectedDateRecords();
}

function renderPlansSubView() {
  const myData = getMyData();
  if (!myData.plans || !myData.plans.length) myData.plans = getDefaultPlansForRole(myIdentity);
  document.getElementById('planCountLabel').innerText = myData.plans.length;
  const box = document.getElementById('myPlansListContainer');
  box.innerHTML = myData.plans.map(pl => `
    <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 whitespace-nowrap">
      <div onclick="openPlanDetailModal('${escapeJsAttr(pl.id)}')" class="min-w-0 flex-1 cursor-pointer overflow-hidden">
        <div class="text-xs font-bold text-slate-900 truncate">${escapeHtml(pl.name)}</div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button onclick="openPlanDetailModal('${escapeJsAttr(pl.id)}')" class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-blue-600 text-[11px] font-bold">详情</button>
        <button onclick="initFollowSessionFromPlan('${escapeJsAttr(pl.id)}'); switchMainTab('follow'); openActiveTrainingModal(0);" class="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold">去跟练</button>
        <button onclick="deletePlan('${escapeJsAttr(pl.id)}')" class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-400 hover:text-rose-500 text-[11px]">删除</button>
      </div>
    </div>
  `).join('');
}

function openPlanDetailModal(planId) {
  const myData = getMyData();
  const found = (myData.plans || []).find(p => p.id === planId);
  if (!found) return;
  editingPlanObj = JSON.parse(JSON.stringify(found));
  editingPlanItemIdx = -1;
  document.getElementById('planModalHeaderTitle').innerText = `计划详情与修改（${ROLES[myIdentity].name}）`;
  document.getElementById('modalPlanNameInput').value = editingPlanObj.name;
  selectPlanAddCategory(planAddCategory || 'back');
  renderModalPlanItemsList();
  document.getElementById('planDetailModal').classList.remove('hidden');
}

function openNewPlanModal() {
  editingPlanObj = { id: `plan_${myIdentity}_${Date.now()}`, name: `${myIdentity} · 自定义训练计划`, items: [] };
  editingPlanItemIdx = -1;
  document.getElementById('planModalHeaderTitle').innerText = `新建训练计划（${ROLES[myIdentity].name}）`;
  document.getElementById('modalPlanNameInput').value = editingPlanObj.name;
  selectPlanAddCategory('back');
  renderModalPlanItemsList();
  document.getElementById('planDetailModal').classList.remove('hidden');
}

function closePlanDetailModal() {
  editingPlanObj = null;
  editingPlanItemIdx = -1;
  document.getElementById('planDetailModal').classList.add('hidden');
}

function selectPlanAddCategory(cat) {
  planAddCategory = cat;
  ['warmup', 'back', 'legs', 'chest', 'core', 'stretch'].forEach(c => {
    const btn = document.getElementById(`planCat_${c}`);
    if (!btn) return;
    btn.className = (c === cat)
      ? 'py-1 rounded text-[10px] font-bold text-center bg-blue-600 text-white'
      : 'py-1 rounded text-[10px] font-medium text-center text-slate-600 hover:bg-slate-100';
  });
  const sel = document.getElementById('planAddExSelect');
  if (!sel) return;
  const list = getAllExercises().filter(e => e.part === cat);
  sel.innerHTML = list.map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join('');
  onPlanAddExChange();
}

function onPlanAddExChange() {
  const sel = document.getElementById('planAddExSelect');
  if (!sel) return;
  const ex = getExerciseById(sel.value);
  if (!ex) return;
  document.getElementById('planAddSets').value = ex.defaultSets;
  document.getElementById('planAddReps').value = ex.defaultReps;
  document.getElementById('planAddWeight').value = (myIdentity === '亲亲') ? ex.weightQin : ex.weightHeng;
}

function renderModalPlanItemsList() {
  const box = document.getElementById('modalPlanItemsList');
  const countLabel = document.getElementById('modalPlanItemCount');
  if (!editingPlanObj || !editingPlanObj.items.length) {
    countLabel.innerText = '0';
    box.innerHTML = `<div class="text-center py-4 text-xs text-slate-400 bg-slate-50 rounded-xl border border-slate-100">当前计划暂无动作，请在下方先选择分类再加入动作</div>`;
    return;
  }
  const totalItems = editingPlanObj.items.length;
  countLabel.innerText = totalItems;
  box.innerHTML = editingPlanObj.items.map((it, idx) => {
    const isEdit = (editingPlanItemIdx === idx);
    const partTag = PART_NAMES[it.part] || '动作';
    return `
      <div class="rounded-xl bg-slate-50 border ${isEdit ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200'} p-2 text-xs transition-all">
        <div class="flex items-center justify-between gap-1 whitespace-nowrap">
          <div onclick="openExerciseAnimModal('${escapeJsAttr(it.exId)}')" class="min-w-0 flex-1 flex items-center gap-1 cursor-pointer overflow-hidden">
            <span class="px-1.5 py-[1px] bg-white border border-slate-200 rounded text-[10px] text-slate-500 shrink-0">${escapeHtml(partTag)}</span>
            <span class="font-bold text-slate-800 hover:text-blue-600 underline decoration-dotted truncate">${idx + 1}. ${escapeHtml(cleanDisplayExName(it.name))}</span>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span class="text-[10.5px] text-slate-600 font-medium">${it.sets}×${it.reps}${escapeHtml(it.unit || '次')}·<strong class="text-blue-600">${it.weight > 0 ? it.weight + 'kg' : '自重'}</strong></span>
            <button type="button" onclick="moveModalPlanItem(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} title="上移" class="px-1 py-0.5 rounded bg-white border border-slate-200 text-[10px] ${idx === 0 ? 'text-slate-300' : 'text-slate-600 hover:text-blue-600'}">↑</button>
            <button type="button" onclick="moveModalPlanItem(${idx}, 1)" ${idx === totalItems - 1 ? 'disabled' : ''} title="下移" class="px-1 py-0.5 rounded bg-white border border-slate-200 text-[10px] ${idx === totalItems - 1 ? 'text-slate-300' : 'text-slate-600 hover:text-blue-600'}">↓</button>
            <button type="button" onclick="toggleModalPlanItemEdit(${idx})" class="px-2 py-0.5 rounded ${isEdit ? 'bg-blue-600 text-white font-bold' : 'bg-white border border-slate-200 text-slate-600'} text-[11px]">${isEdit ? '收起' : '修改'}</button>
            <button type="button" onclick="removeModalPlanItem(${idx})" class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-400 hover:text-rose-500 text-[11px]">&times;</button>
          </div>
        </div>
        ${isEdit ? `
          <div class="mt-2 pt-2 border-t border-slate-200/80 space-y-1.5 animate-fade-in">
            <div class="grid grid-cols-3 gap-1.5">
              <div class="flex items-center bg-white px-2 py-1 rounded border border-slate-200 min-w-0"><span class="text-[10px] text-slate-400 mr-1 shrink-0">组:</span><input type="number" id="planItemEditSets_${idx}" value="${it.sets}" min="1" max="30" class="w-full min-w-0 font-bold text-center focus:outline-none text-xs"></div>
              <div class="flex items-center bg-white px-2 py-1 rounded border border-slate-200 min-w-0"><span class="text-[10px] text-slate-400 mr-1 shrink-0">${escapeHtml(it.unit || '次')}:</span><input type="number" id="planItemEditReps_${idx}" value="${it.reps}" min="1" max="300" class="w-full min-w-0 font-bold text-center focus:outline-none text-xs"></div>
              <div class="flex items-center bg-white px-2 py-1 rounded border border-blue-200 min-w-0"><span class="text-[10px] text-blue-500 mr-1 shrink-0">kg:</span><input type="number" id="planItemEditWeight_${idx}" value="${it.weight}" min="0" max="500" step="0.5" class="w-full min-w-0 font-bold text-blue-600 text-center focus:outline-none text-xs"></div>
            </div>
            <div class="flex justify-end gap-1.5">
              <button type="button" onclick="toggleModalPlanItemEdit(-1)" class="px-2.5 py-1 bg-white border border-slate-200 text-slate-600 rounded text-[11px] font-medium">取消</button>
              <button type="button" onclick="applyModalPlanItemEdit(${idx})" class="px-3 py-1 bg-blue-600 text-white rounded text-[11px] font-bold">确认修改此项</button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

function toggleModalPlanItemEdit(idx) {
  editingPlanItemIdx = (editingPlanItemIdx === idx) ? -1 : idx;
  renderModalPlanItemsList();
}

function applyModalPlanItemEdit(idx) {
  if (!editingPlanObj || !editingPlanObj.items[idx]) return;
  const it = editingPlanObj.items[idx];
  it.sets = Math.max(1, parseInt(document.getElementById(`planItemEditSets_${idx}`).value) || it.sets);
  it.reps = Math.max(1, parseInt(document.getElementById(`planItemEditReps_${idx}`).value) || it.reps);
  it.weight = Math.max(0, parseFloat(document.getElementById(`planItemEditWeight_${idx}`).value) || 0);
  editingPlanItemIdx = -1;
  renderModalPlanItemsList();
  showToast('已更新该动作参数，点击底部“保存计划到云端”可同步云端');
}

function moveModalPlanItem(idx, delta) {
  if (!editingPlanObj || !editingPlanObj.items) return;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= editingPlanObj.items.length) return;
  const [item] = editingPlanObj.items.splice(idx, 1);
  editingPlanObj.items.splice(nextIdx, 0, item);
  if (editingPlanItemIdx === idx) editingPlanItemIdx = nextIdx;
  else if (editingPlanItemIdx === nextIdx) editingPlanItemIdx = idx;
  renderModalPlanItemsList();
}

function removeModalPlanItem(idx) {
  if (!editingPlanObj) return;
  editingPlanObj.items.splice(idx, 1);
  if (editingPlanItemIdx === idx) editingPlanItemIdx = -1;
  renderModalPlanItemsList();
}

function addExerciseToModalPlan() {
  if (!editingPlanObj) return;
  const exId = document.getElementById('planAddExSelect').value;
  const ex = getExerciseById(exId);
  if (!ex) return;
  const sets = Math.max(1, parseInt(document.getElementById('planAddSets').value) || 4);
  const reps = Math.max(1, parseInt(document.getElementById('planAddReps').value) || 12);
  const weight = Math.max(0, parseFloat(document.getElementById('planAddWeight').value) || 0);
  editingPlanObj.items.push({ exId: ex.id, name: ex.name, part: ex.part, sets, reps, weight, unit: ex.unit || '次' });
  renderModalPlanItemsList();
  showToast(`已从「${PART_NAMES[ex.part]}」加入：${ex.shortTab || cleanDisplayExName(ex.name)}`);
}

async function saveModalPlanToCloud() {
  if (!editingPlanObj) return;
  if (editingPlanItemIdx >= 0 && editingPlanObj.items[editingPlanItemIdx]) {
    const idx = editingPlanItemIdx;
    const sEl = document.getElementById(`planItemEditSets_${idx}`);
    const rEl = document.getElementById(`planItemEditReps_${idx}`);
    const wEl = document.getElementById(`planItemEditWeight_${idx}`);
    if (sEl && rEl && wEl) {
      editingPlanObj.items[idx].sets = Math.max(1, parseInt(sEl.value) || editingPlanObj.items[idx].sets);
      editingPlanObj.items[idx].reps = Math.max(1, parseInt(rEl.value) || editingPlanObj.items[idx].reps);
      editingPlanObj.items[idx].weight = Math.max(0, parseFloat(wEl.value) || 0);
    }
    editingPlanItemIdx = -1;
  }
  const nameVal = document.getElementById('modalPlanNameInput').value.trim();
  if (!nameVal) { showToast('请输入计划名称'); return; }
  if (!editingPlanObj.items.length) { showToast('请至少添加 1 个动作'); return; }
  const planToSave = JSON.parse(JSON.stringify(editingPlanObj));
  planToSave.name = nameVal;
  await withBlockingSave('正在保存训练计划...', '正在同步至云端，请稍候', async () => {
    const myData = myIdentity === '哼哼' ? dataH : dataQ;
    if (!myData.plans) myData.plans = [];
    const existingIdx = myData.plans.findIndex(p => p.id === planToSave.id);
    if (existingIdx >= 0) myData.plans[existingIdx] = planToSave;
    else myData.plans.unshift(planToSave);
    myData.updatedAt = Date.now();
    saveLocalCache();
    const syncOk = await commitSingleRoleSync('plan', myIdentity);
    closePlanDetailModal();
    renderPlansSubView();
    initFollowSessionFromPlan(planToSave.id);
    showToast(syncOk ? '✅ 计划已保存并同步云端' : '⚡ 计划已保存至本地');
  });
}

async function deletePlan(planId) {
  if (!confirm('确定要删除这个训练计划吗？')) return;
  recentlyDeletedPlanIds.add(planId);
  await withBlockingSave('正在删除训练计划...', '正在同步至云端，请稍候', async () => {
    const myData = myIdentity === '哼哼' ? dataH : dataQ;
    myData.plans = (myData.plans || []).filter(p => p.id !== planId);
    myData.updatedAt = Date.now();
    saveLocalCache();
    const syncOk = await commitSingleRoleSync('plan', myIdentity);
    renderPlansSubView();
    initFollowSessionFromPlan('');
    showToast(syncOk ? '✅ 计划已删除并同步云端' : '⚡ 计划已在本地删除');
  });
}

async function addCurrentExToMyPlanQuick() {
  const ex = getCurrentEx();
  if (!ex) return;
  await withBlockingSave(`正在加入「${cleanDisplayExName(ex.name)}」...`, '正在更新训练计划并同步云端', async () => {
    const myData = myIdentity === '哼哼' ? dataH : dataQ;
    if (!myData.plans || !myData.plans.length) myData.plans = getDefaultPlansForRole(myIdentity);
    let targetPlan = myData.plans[0];
    if ((ex.part === 'legs' || ex.part === 'core') && myData.plans[1]) targetPlan = myData.plans[1];
    else if (ex.part === 'chest' && myData.plans[2]) targetPlan = myData.plans[2];
    const w = (myIdentity === '亲亲') ? ex.weightQin : ex.weightHeng;
    targetPlan.items.push({ exId: ex.id, name: ex.name, part: ex.part, sets: ex.defaultSets, reps: ex.defaultReps, weight: w, unit: ex.unit || '次' });
    myData.updatedAt = Date.now();
    saveLocalCache();
    const syncOk = await commitSingleRoleSync('plan', myIdentity);
    renderPlansSubView();
    if (followSession.planId === targetPlan.id) initFollowSessionFromPlan(targetPlan.id);
    showToast(syncOk ? `✅ 已将动作加入「${targetPlan.name}」并同步云端` : `⚡ 已将动作加入「${targetPlan.name}」（离线待同步）`);
  });
}

function updateCustomExAnimOptions() {
  const partEl = document.getElementById('custExPart');
  const animSel = document.getElementById('custExAnimSelect');
  if (!partEl || !animSel) return;
  const part = partEl.value || 'back';
  const list = BUILTIN_EXERCISES.filter(e => e.part === part);
  animSel.innerHTML = list.map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.shortTab || cleanDisplayExName(e.name))} 动画模板</option>`).join('');
}

async function saveCustomExerciseToCloud() {
  const name = document.getElementById('custExName').value.trim();
  const part = document.getElementById('custExPart').value;
  const target = document.getElementById('custExTarget').value.trim() || '目标肌群';
  const sets = Math.max(1, parseInt(document.getElementById('custExSets').value) || 4);
  const reps = Math.max(1, parseInt(document.getElementById('custExReps').value) || 12);
  const unitEl = document.getElementById('custExUnit');
  const unit = (unitEl && unitEl.value === '秒') ? '秒' : '次';
  const weight = Math.max(0, parseFloat(document.getElementById('custExWeight').value) || 0);
  const desc = document.getElementById('custExDesc').value.trim() || '保持核心收紧，向心吐气发力，离心慢速吸气控制还原。';
  const prec = document.getElementById('custExPrec').value.trim() || '注意控制离心节奏，避免惯性借力与关节锁死。';
  const animSelEl = document.getElementById('custExAnimSelect');
  if (!name) { showToast('请输入动作名称'); return; }
  await withBlockingSave(`正在保存动作「${name}」...`, '正在同步至动作库，请稍候', async () => {
    const myData = myIdentity === '哼哼' ? dataH : dataQ;
    const defaultAnimMap = { warmup: 'warmup_open_chest', back: 'cable_row', legs: 'smith_squat', chest: 'chest_press', core: 'plank', stretch: 'stretch_chest' };
    const chosenAnim = (animSelEl && animSelEl.value) ? animSelEl.value : (defaultAnimMap[part] || 'cable_row');
    const newEx = {
      id: `custom_${Date.now()}`,
      isCustom: true,
      creator: myIdentity,
      part,
      animType: chosenAnim,
      shortTab: name,
      name,
      target,
      defaultSets: sets,
      defaultReps: reps,
      unit,
      weightHeng: weight,
      weightQin: weight,
      hintHeng: `哼哼推荐：${weight > 0 ? weight + ' kg' : '自重'} × ${reps}${unit}（共${sets}组）`,
      hintQin: `亲亲推荐：${weight > 0 ? weight + ' kg' : '自重'} × ${reps}${unit}（共${sets}组）`,
      steps: [
        `准备姿势：调整器械与站坐姿，稳定核心，使 ${target} 预先建立张力。`,
        `向心发力：吐气发力带动负重移动，专注感受 ${target} 主动收缩。`,
        `顶峰收缩：在动作终点停顿 1 秒挤压目标肌群。`,
        `离心回放：吸气用 2~3 秒缓慢控制还原，保持肌肉持续张力。`
      ],
      explanation: desc,
      precautions: prec
    };
    if (!myData.customExercises) myData.customExercises = [];
    myData.customExercises.push(newEx);
    invalidateExerciseCache();
    myData.updatedAt = Date.now();
    saveLocalCache();
    const syncOk = await commitSingleRoleSync('plan', myIdentity);
    document.getElementById('custExName').value = '';
    document.getElementById('custExTarget').value = '';
    document.getElementById('custExDesc').value = '';
    document.getElementById('custExPrec').value = '';
    if (unitEl) unitEl.value = '次';
    selectedExByPart[part] = newEx.id;
    renderCustomExSubView();
    renderSingleActionView();
    showToast(syncOk ? `✅ 已将动作「${name}」存入云端` : `⚡ 已将动作「${name}」存入本地`);
  });
}

function renderCustomExSubView() {
  const myData = getMyData();
  const list = myData.customExercises || [];
  const box = document.getElementById('customExListWrapper');
  if (!box) return;
  if (!list.length) {
    box.innerHTML = `<div class="text-center py-2 text-xs text-slate-400 whitespace-nowrap">当前尚无自建动作（内置动作库已收录 90 个标准动作）</div>`;
    return;
  }
  box.innerHTML = `<div class="text-[11px] font-bold text-slate-600 mb-1 whitespace-nowrap">已创建的自建动作 (${list.length})：</div>` + list.map(ex => `
    <div class="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs whitespace-nowrap">
      <span onclick="openExerciseAnimModal('${escapeJsAttr(ex.id)}')" class="font-bold text-slate-800 truncate cursor-pointer hover:text-blue-600 underline decoration-dotted">${escapeHtml(ex.name)} <span class="text-slate-400 font-normal">(${escapeHtml(ex.target)})</span></span>
      <button onclick="deleteCustomEx('${escapeJsAttr(ex.id)}')" class="text-slate-400 hover:text-rose-500 font-bold px-1 shrink-0">删除</button>
    </div>
  `).join('');
}

async function deleteCustomEx(exId) {
  if (!confirm('确定要删除这个自建动作吗？')) return;
  recentlyDeletedCustomExIds.add(exId);
  await withBlockingSave('正在删除自建动作...', '正在同步至云端，请稍候', async () => {
    const myData = myIdentity === '哼哼' ? dataH : dataQ;
    myData.customExercises = (myData.customExercises || []).filter(e => e.id !== exId);
    invalidateExerciseCache();
    myData.updatedAt = Date.now();
    saveLocalCache();
    const syncOk = await commitSingleRoleSync('plan', myIdentity);
    renderCustomExSubView();
    renderSingleActionView();
    showToast(syncOk ? '✅ 已删除该自建动作并同步云端' : '⚡ 已在本地删除该自建动作');
  });
}

function renderSingleActionView() {
  const all = getAllExercises();
  const sInput = document.getElementById('actionSearchInput');
  const clearBtn = document.getElementById('clearActionSearchBtn');
  const kw = sInput ? sInput.value.trim().toLowerCase() : '';
  if (clearBtn) clearBtn.classList.toggle('hidden', !kw);
  const list = kw
    ? all.filter(e =>
        (e.name && e.name.toLowerCase().includes(kw)) ||
        (e.shortTab && e.shortTab.toLowerCase().includes(kw)) ||
        (e.target && e.target.toLowerCase().includes(kw))
      )
    : all.filter(e => e.part === currentPartTab);
  let ex = getCurrentEx();
  if (kw && list.length > 0 && !list.some(i => i.id === ex.id)) ex = list[0];
  document.getElementById('partActionCountLabel').innerText = kw
    ? `全库搜索「${kw}」匹配 ${list.length} 项（共 ${all.length} 项动作）：`
    : `${PART_NAMES[currentPartTab] || '动作'}分类共 ${list.length} 项（全库共 ${all.length} 项标准动作）：`;
  const tabsBar = document.getElementById('exerciseTabsBar');
  if (list.length === 0) {
    tabsBar.innerHTML = `<div class="col-span-3 text-center py-2 text-xs text-slate-400">未找到匹配动作，请更换关键词</div>`;
  } else {
    tabsBar.innerHTML = list.map(item => {
      const isAct = (item.id === ex.id);
      return `
        <button type="button" onclick="selectExercise('${escapeJsAttr(item.id)}')" class="ex-tab px-1.5 py-1 rounded-lg text-[10.5px] border truncate text-center ${isAct ? 'active' : 'bg-slate-50 text-slate-600 border-slate-200'}">
          ${escapeHtml(item.shortTab || cleanDisplayExName(item.name))}
        </button>
      `;
    }).join('');
  }
  if (!animStates[ex.id]) animStates[ex.id] = { mode: 'loop' };
  const mode = animStates[ex.id].mode;
  ['loop', 0, 1, 2, 3].forEach(m => {
    const b = document.getElementById(`stepBtn_${m}`);
    if (!b) return;
    b.className = (m === mode)
      ? 'py-1 rounded-lg text-[11px] font-bold bg-slate-900 text-white'
      : 'py-1 rounded-lg text-[11px] font-medium bg-slate-100 text-slate-600';
  });
  document.getElementById('actionTitleText').innerText = cleanDisplayExName(ex.name);
  const meta = MUSCLE_MAP_META[ex.animType || ex.id] || { pText: ex.target, sText: '核心稳定肌群' };
  const altId = ALTERNATIVE_MAP[ex.id];
  const altEx = altId ? getExerciseById(altId) : null;
  document.getElementById('actionMuscleChips').innerHTML = `
    <span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-200 text-[10px] font-bold whitespace-nowrap shrink-0">主发力肌：${escapeHtml(meta.pText)}</span>
    ${meta.sText ? `<span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-medium whitespace-nowrap shrink-0">协同：${escapeHtml(meta.sText)}</span>` : ''}
    ${altEx ? `<span onclick="swapToAlternativeEx()" class="px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 border border-blue-200 text-[10px] font-bold cursor-pointer whitespace-nowrap shrink-0">平替：${escapeHtml(altEx.shortTab || cleanDisplayExName(altEx.name))}</span>` : ''}
  `;
  document.getElementById('singleExerciseDetailsBox').innerHTML = renderExerciseDetailsHtml(ex, false);
}

function exportRecordsCSV() {
  const all = getAllMergedRecords();
  if (!all.length) { showToast('当前暂无打卡记录可导出'); return; }
  const headers = ['日期', '打卡人', '部位', '动作名称', '组数', '次数或时长', '单位', '配重(kg)', '总容量(kg)', '动作耗时(秒)', '纯训练时间(秒)', '累计间歇(秒)', '当次总时间(秒)', '每组时间明细', '训练备注'];
  const rows = all.map(r => {
    const stStr = Array.isArray(r.setTimings)
      ? r.setTimings.map(s => `${s.type}${s.setNo}:${s.weight}kgx${s.reps}(练${s.trainSec}s/休${s.restSec}s)`).join(' | ')
      : '';
    return [
      r.date, r.author, PART_NAMES[r.part] || r.part, `"${(r.exerciseName || '').replace(/"/g, '""')}"`,
      r.sets, r.reps, r.unit || '次', r.weight, r.volume,
      r.exerciseDurationSec || 0, r.totalTrainSec || 0, r.totalRestSec || 0, r.sessionTotalSec || 0,
      `"${stStr.replace(/"/g, '""')}"`, `"${(r.note || '').replace(/"/g, '""')}"`
    ];
  });
  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `双人健身打卡记录_${getTodayStr()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('已导出 CSV 记录表');
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.innerText = msg;
  toast.classList.remove('hidden');
  toast.classList.remove('toast-animate');
  void toast.offsetWidth;
  toast.classList.add('toast-animate');
  if (toastHideTimer) clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => { toast.classList.add('hidden'); toastHideTimer = null; }, 2600);
}

async function bootFitnessApp() {
  if (appBooted) return;
  appBooted = true;
  const dateIn = document.getElementById('logDateInput');
  if (dateIn) dateIn.value = getTodayStr();
  GITHUB_TOKEN = loadSavedGithubToken();
  loadDirtySyncFlags();
  initCachedResumeMeta();
  loadLocalCache();
  refreshRoleDynamicMeta();
  restoreTimerStateFromStorage();
  startMasterTimerTicker();
  startAnimationLoop();
  lockReadonlyIdentityUI();
  updateCustomExAnimOptions();
  initFollowSessionFromPlan('');
  const bootResumable = getResumableTodayWorkout(myIdentity);
  if (bootResumable) { restoreTodayWorkoutFromLocal(bootResumable); renderFollowView(); }
  renderRecordsView();
  renderPlansSubView();
  renderCustomExSubView();
  renderSingleActionView();
  if (GITHUB_TOKEN) {
    updateSyncBadgeUI('syncing', '⚡自动连接中...');
    if (hasPendingDirtySync()) await flushCloudSyncQueue(false);
    let ok = await fetchAllData(true);
    if (!ok) {
      await new Promise(r => setTimeout(r, 1200));
      ok = await fetchAllData(true);
    }
    refreshRoleDynamicMeta();
    lockReadonlyIdentityUI();
    renderFollowView();
    renderRecordsView();
    renderPlansSubView();
  }
  startPolling();
  if (!GITHUB_TOKEN) {
    updateSyncBadgeUI('offline', '🔐点此连接GitHub');
    openTokenModal('当前环境尚未保存 GitHub Token，输入后即可自动连接并同步云端');
  } else if (!localStorage.getItem('loveGacha_myIdentity')) {
    openIdentityModal();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootFitnessApp);
} else {
  bootFitnessApp();
}
