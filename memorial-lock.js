/**
 * LovePlan 全站只读纪念封存保护引擎 (memorial-lock.js)
 * 封存时间：2026年11月29日 00:13
 *
 * 作用：
 * 1. 网络层硬锁：拦截所有非 GET/HEAD 请求（PUT / POST / DELETE / PATCH），包括 fetch 与 XMLHttpRequest，
 *    确保云端 GitHub 仓库中的所有已有数据、照片、语音、日记与记录绝对不会被修改、新增或删除。
 * 2. 完整保留只读体验：所有 GET 请求及 crypto-media.js 媒体解密正常放行，原有内容均可正常浏览与回看。
 * 3. 界面层交互保护：自动禁用文件上传、写入表单、浮动新增按钮、左滑删除以及各类提交/修改/创建/互动写入操作，
 *    并在右下角展示柔和的只读纪念封存标识。
 */
(function (window) {
    'use strict';

    if (window.__LOVEPLAN_MEMORIAL_LOCKED__) return;
    window.__LOVEPLAN_MEMORIAL_LOCKED__ = true;

    const FROZEN_DATE_STR = '2026-11-29T00:13:00';
    const FROZEN_DISPLAY = '2026年11月29日 00:13';
    const FROZEN_SHORT = '2026.11.29 00:13';
    const LOCK_MSG = `时光已定格于 ${FROZEN_DISPLAY}，内容仅作只读纪念，无法修改或新增`;

    window.LOVEPLAN_MEMORIAL_MODE = true;
    window.LOVEPLAN_FROZEN_TIME_STR = FROZEN_DATE_STR;
    window.LOVEPLAN_FROZEN_TIME = new Date(FROZEN_DATE_STR);

    // =========================================================================
    // 1. 轻提示（独立样式，不依赖各页原有 toast）
    // =========================================================================
    let toastTimer = null;
    function showMemorialToast(customMsg) {
        if (!document.body) return;
        let el = document.getElementById('lpMemorialToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'lpMemorialToast';
            el.style.cssText = [
                'position: fixed',
                'bottom: 4.5rem',
                'left: 50%',
                'transform: translateX(-50%) translateY(10px)',
                'background: rgba(30, 41, 59, 0.92)',
                'color: #f8fafc',
                'padding: 10px 18px',
                'border-radius: 9999px',
                'font-size: 12px',
                'font-weight: 700',
                'letter-spacing: 0.02em',
                'box-shadow: 0 10px 25px rgba(15, 23, 42, 0.25)',
                'border: 1px solid rgba(255, 255, 255, 0.14)',
                'backdrop-filter: blur(8px)',
                '-webkit-backdrop-filter: blur(8px)',
                'z-index: 99999',
                'max-width: 88vw',
                'text-align: center',
                'line-height: 1.4',
                'opacity: 0',
                'pointer-events: none',
                'transition: opacity 0.22s ease, transform 0.22s ease'
            ].join(';');
            document.body.appendChild(el);
        }
        el.textContent = `⏳ ${customMsg || LOCK_MSG}`;
        el.style.opacity = '1';
        el.style.transform = 'translateX(-50%) translateY(0)';
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            el.style.opacity = '0';
            el.style.transform = 'translateX(-50%) translateY(10px)';
        }, 2800);
    }

    window.showMemorialToast = showMemorialToast;

    // =========================================================================
    // 2. 网络层硬锁：拦截所有非 GET/HEAD 的 fetch 与 XMLHttpRequest 请求
    // =========================================================================
    const rawFetch = window.fetch;
    if (typeof rawFetch === 'function') {
        window.fetch = function (input, init) {
            let method = 'GET';
            if (init && init.method) {
                method = String(init.method).toUpperCase();
            } else if (input && typeof input === 'object' && input.method) {
                method = String(input.method).toUpperCase();
            }

            if (method !== 'GET' && method !== 'HEAD') {
                showMemorialToast();
                const payload = JSON.stringify({
                    error: 'MEMORIAL_READ_ONLY',
                    message: LOCK_MSG
                });
                return Promise.resolve(new Response(payload, {
                    status: 403,
                    statusText: 'Memorial Archive Read-Only',
                    headers: { 'Content-Type': 'application/json' }
                }));
            }
            return rawFetch.apply(this, arguments);
        };
    }

    const origXhrOpen = XMLHttpRequest.prototype.open;
    const origXhrSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
        this._lpMemorialMethod = method ? String(method).toUpperCase() : 'GET';
        this._lpMemorialUrl = url ? String(url) : '';
        return origXhrOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
        const m = this._lpMemorialMethod || 'GET';
        if (m !== 'GET' && m !== 'HEAD') {
            showMemorialToast();
            try {
                Object.defineProperty(this, 'readyState', { value: 4, configurable: true });
                Object.defineProperty(this, 'status', { value: 403, configurable: true });
                Object.defineProperty(this, 'responseText', {
                    value: JSON.stringify({ error: 'MEMORIAL_READ_ONLY', message: LOCK_MSG }),
                    configurable: true
                });
            } catch (e) {}
            setTimeout(() => {
                if (typeof this.onerror === 'function') {
                    try { this.onerror(new Event('error')); } catch (e) {}
                } else if (typeof this.onload === 'function') {
                    try { this.onload(new Event('load')); } catch (e) {}
                }
            }, 0);
            return;
        }
        return origXhrSend.apply(this, arguments);
    };

    // =========================================================================
    // 3. 界面层保护：保留全部浏览/切换/查看功能，拦截所有新增/编辑/删除/互动写入
    // =========================================================================
    const SAFE_ONCLICK_RE = /(saveAndTestToken|setIdentity|close|switch|tab|openCategory|openPendingCenterModal|showUpdateModal|openImage|openFirstImageViewer|closeFirstImageViewer|viewImage|preview|lightbox|toggle|refresh|filter|sort|play|pause|stopAudio|zoom|back|cancel|showDetail|openDetail|selectMonth|selectYear|selectCity|selectProvince|focusCity|flyTo|prev|next|copy)/i;

    const BLOCK_ONCLICK_RE = /(save|submit|delete|remove|del[A-Z]|create|add[A-Z]|upload|post|send|edit|update|reset|clear|buy|purchase|redeem|useItem|verify|checkin|checkIn|draw|spin|feed|care|interact|quickSetHomeMood|promptAdd|promptEdit|openAdd|openCreate|openUpload|openEdit|startRecord|stopRecord|publish|record|reply|comment|like|vote|answer|challenge|adopt|wake|hatch|rename|deposit|withdraw|trade|sell|startGame|createRoom|joinRoom|makeMove|passTurn|offerPeace|sendTelegram|addManual|encryptAllCloudMedia)/i;

    const BLOCK_TEXT_RE = /(发布|发送|保存|提交|创建|新建|添加|新增|删除|清空|修改|编辑|封存入档|上传|打卡|签到|喂零食|扔飞盘|洗个澡|挠痒痒|去遛弯|梳梳毛|特训|领养|唤醒|购买|兑换|核销|存入|抽卡|抽奖|开盲盒|开启盲盒|出题|提交答案|写日记|写悄悄话|写信|录语音|开始录音|递台阶|悄悄递台阶|换我状态|买入|卖出|建仓|平仓|重置数据|一键加密|开始匹配|创建房间|加入房间|发布回忆|记录事件|记录摩擦|记录期待|保存节点|保存记录|确认修改|保存感悟|更新感悟)/;

    const ALLOW_INPUT_IDS = new Set([
        'githubTokenInput',
        'dagSortSelect',
        'firstSortSelect',
        'searchInput',
        'citySearchInput',
        'travelSearchInput',
        'movieSearchInput',
        'diarySearchInput'
    ]);

    function isAllowedInput(el) {
        if (!el) return false;
        if (ALLOW_INPUT_IDS.has(el.id)) return true;
        if (el.tagName === 'SELECT') {
            const id = (el.id || '').toLowerCase();
            const cls = (el.className || '').toLowerCase();
            if (id.includes('sort') || id.includes('filter') || id.includes('year') || id.includes('category') || cls.includes('sort') || cls.includes('filter')) {
                return true;
            }
        }
        if (el.tagName === 'INPUT') {
            const type = (el.type || '').toLowerCase();
            const ph = (el.placeholder || '').toLowerCase();
            const id = (el.id || '').toLowerCase();
            if (type === 'search' || id.includes('search') || id.includes('filter') || ph.includes('搜索') || ph.includes('筛选') || ph.includes('查找') || ph.includes('token') || ph.includes('ghp_')) {
                return true;
            }
        }
        return false;
    }

    function isBlockedButton(btn) {
        if (!btn) return false;
        if (btn.id === 'lpMemorialBadge' || btn.id === 'lpMemorialInfoClose') return false;
        if (btn.closest && btn.closest('#tokenModal, #identityModal, #updateModal, #categoryModal, #pendingCenterModal, #imageViewerModal, #lpMemorialInfoModal')) {
            return false;
        }
        const id = (btn.id || '');
        if (id === 'fabBtn' || /fab/i.test(id) || /uploadBtn|submitBtn|saveBtn|addBtn|deleteBtn|recordBtn/i.test(id)) {
            return true;
        }
        const onclickAttr = btn.getAttribute ? (btn.getAttribute('onclick') || '') : '';
        if (onclickAttr) {
            if (SAFE_ONCLICK_RE.test(onclickAttr) && !BLOCK_ONCLICK_RE.test(onclickAttr)) {
                return false;
            }
            if (BLOCK_ONCLICK_RE.test(onclickAttr)) {
                return true;
            }
        }
        const text = (btn.innerText || btn.textContent || '').trim();
        if (text && text.length <= 24 && BLOCK_TEXT_RE.test(text)) {
            // 排除顶部选项卡/纯导航
            if (/^btnTab/i.test(id)) return false;
            if (btn.tagName === 'A' && btn.getAttribute('href') && !btn.getAttribute('href').startsWith('javascript:')) {
                return false;
            }
            return true;
        }
        return false;
    }

    function applyReadOnlyToDom(root) {
        if (!root || !root.querySelectorAll) return;

        // 1. 隐藏浮动新增按钮 (#fabBtn 等)
        const fab = document.getElementById('fabBtn');
        if (fab) {
            fab.style.display = 'none';
        }

        // 2. 隐藏旧的“图片乱码盾”写操作按钮
        const shieldBtn = document.getElementById('lpFloatingShieldBtn');
        if (shieldBtn) {
            shieldBtn.style.display = 'none';
        }

        // 3. 禁用文件上传控件，锁定写操作输入框
        root.querySelectorAll('input, textarea, select').forEach(el => {
            if (el.dataset.lpMemorialChecked) return;
            if (isAllowedInput(el)) return;
            if (el.closest && el.closest('#tokenModal, #identityModal')) return;

            const type = (el.type || '').toLowerCase();
            if (type === 'file' || type === 'checkbox' || type === 'radio' || type === 'range' || el.tagName === 'SELECT') {
                el.disabled = true;
                el.style.cursor = 'not-allowed';
                el.dataset.lpMemorialChecked = '1';
            } else {
                el.readOnly = true;
                el.disabled = true;
                el.style.cursor = 'not-allowed';
                el.dataset.lpMemorialChecked = '1';
            }
        });

        // 4. 柔和标记所有写入类按钮
        root.querySelectorAll('button, [role="button"]').forEach(btn => {
            if (btn.dataset.lpMemorialBtnChecked) return;
            if (isBlockedButton(btn)) {
                btn.dataset.lpMemorialBlocked = '1';
                btn.dataset.lpMemorialBtnChecked = '1';
                btn.style.opacity = '0.52';
                btn.style.cursor = 'not-allowed';
                btn.title = '已封存 · 仅作只读纪念';
            }
        });
    }

    // 捕获阶段拦截：先于任何页面内联 onclick / addEventListener 执行
    document.addEventListener('click', function (e) {
        const target = e.target;
        if (!target || !target.closest) return;

        // 拦截点击文件上传区域
        const fileTrigger = target.closest('[onclick*="click()"]');
        if (fileTrigger) {
            const oc = fileTrigger.getAttribute('onclick') || '';
            if (/file|image|photo|upload|audio/i.test(oc)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                showMemorialToast();
                return;
            }
        }

        const btn = target.closest('button, [role="button"], input[type="submit"], input[type="file"]');
        if (btn && (btn.dataset.lpMemorialBlocked === '1' || isBlockedButton(btn))) {
            e.preventDefault();
            e.stopImmediatePropagation();
            showMemorialToast();
        }
    }, true);

    document.addEventListener('submit', function (e) {
        if (e.target && e.target.closest && e.target.closest('#tokenModal, #identityModal')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        showMemorialToast();
    }, true);

    // =========================================================================
    // 4. 挂载全站统一的只读纪念封存徽章与说明弹窗
    // =========================================================================
    function openMemorialInfoModal() {
        let modal = document.getElementById('lpMemorialInfoModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'lpMemorialInfoModal';
            modal.style.cssText = [
                'position: fixed',
                'inset: 0',
                'background: rgba(15, 23, 42, 0.45)',
                'backdrop-filter: blur(4px)',
                '-webkit-backdrop-filter: blur(4px)',
                'z-index: 99998',
                'display: flex',
                'align-items: center',
                'justify-content: center',
                'padding: 1rem'
            ].join(';');
            modal.innerHTML = `
                <div style="background:#ffffff;border-radius:1.75rem;max-width:21rem;width:100%;padding:1.5rem;box-shadow:0 20px 50px rgba(15,23,42,0.2);border:2px solid #e2e8f0;text-align:center;color:#334155;font-family:-apple-system,BlinkMacSystemFont,'Noto Sans SC',sans-serif;">
                    <div style="font-size:2.25rem;margin-bottom:0.5rem;">⏳</div>
                    <h3 style="font-size:1.05rem;font-weight:800;color:#1e293b;margin:0 0 0.4rem 0;">时光已封存 · 仅作纪念</h3>
                    <p style="font-size:0.75rem;font-weight:700;color:#64748b;background:#f1f5f9;display:inline-block;padding:0.25rem 0.75rem;border-radius:9999px;margin:0 0 0.9rem 0;">定格时间：${FROZEN_DISPLAY}</p>
                    <p style="font-size:0.8rem;line-height:1.65;color:#475569;margin:0 0 1.15rem 0;text-align:left;">
                        所有页面已切换为<strong>只读纪念模式</strong>。过去记录的照片、悄悄话、旅行足迹、档案与时光数据均完整保留、随时可回看，同时已锁定全部新增、编辑、删除与云端写入操作。
                    </p>
                    <button id="lpMemorialInfoClose" type="button" style="width:100%;padding:0.7rem 1rem;border:none;border-radius:0.9rem;background:#334155;color:#ffffff;font-size:0.82rem;font-weight:700;cursor:pointer;">知道了</button>
                </div>
            `;
            modal.addEventListener('click', (ev) => {
                if (ev.target === modal) modal.style.display = 'none';
            });
            document.body.appendChild(modal);
            document.getElementById('lpMemorialInfoClose').onclick = () => {
                modal.style.display = 'none';
            };
        } else {
            modal.style.display = 'flex';
        }
    }

    function mountMemorialBadge() {
        if (!document.body || document.getElementById('lpMemorialBadge')) return;
        const badge = document.createElement('button');
        badge.id = 'lpMemorialBadge';
        badge.type = 'button';
        badge.onclick = openMemorialInfoModal;
        badge.style.cssText = [
            'position: fixed',
            'bottom: max(0.6rem, env(safe-area-inset-bottom))',
            'right: 0.75rem',
            'z-index: 9999',
            'background: rgba(255, 255, 255, 0.94)',
            'color: #64748b',
            'border: 1px solid #cbd5e1',
            'border-radius: 9999px',
            'padding: 4px 10px',
            'font-size: 11px',
            'font-weight: 700',
            'box-shadow: 0 2px 10px rgba(15, 23, 42, 0.08)',
            'backdrop-filter: blur(8px)',
            '-webkit-backdrop-filter: blur(8px)',
            'display: inline-flex',
            'align-items: center',
            'gap: 4px',
            'cursor: pointer'
        ].join(';');
        badge.innerHTML = `<span>⏳</span><span>已封存 · ${FROZEN_SHORT}</span>`;
        document.body.appendChild(badge);
    }

    function initMemorialLock() {
        mountMemorialBadge();
        applyReadOnlyToDom(document);

        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type === 'childList' && m.addedNodes.length > 0) {
                    m.addedNodes.forEach(node => {
                        if (node.nodeType === 1) {
                            applyReadOnlyToDom(node);
                        }
                    });
                }
            }
            const shield = document.getElementById('lpFloatingShieldBtn');
            if (shield && shield.style.display !== 'none') shield.style.display = 'none';
            const fab = document.getElementById('fabBtn');
            if (fab && fab.style.display !== 'none') fab.style.display = 'none';
        });

        if (document.documentElement) {
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initMemorialLock);
    } else {
        initMemorialLock();
    }
})(window);
