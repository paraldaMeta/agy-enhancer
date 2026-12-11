// Session Insights panel: request log, session audit, global insights.
// Views modelled on wycocoyu/agy-context-dashboard sidecars/panel/app.js
// (MIT, Copyright (c) 2026 AG Pulse contributors); cost, quota and account views are omitted.
(() => {
  const ID = 'session-insights';
  const P = 'ptmod-plus-session-insights';
  const S = {
    requests: { 'zh-CN': '请求日志', 'zh-TW': '請求日誌', en: 'Requests' },
    audit: { 'zh-CN': '会话审计', 'zh-TW': '對話稽核', en: 'Session audit' },
    insights: { 'zh-CN': '全局洞察', 'zh-TW': '全域洞察', en: 'Insights' },
    allRecent: { 'zh-CN': '最近会话（合并）', 'zh-TW': '最近對話（合併）', en: 'Recent sessions (merged)' },
    allModels: { 'zh-CN': '全部模型', 'zh-TW': '全部模型', en: 'All models' },
    pickSession: { 'zh-CN': '选择会话', 'zh-TW': '選擇對話', en: 'Pick a session' },
    loading: { 'zh-CN': '加载中…', 'zh-TW': '載入中…', en: 'Loading…' },
    scanning: { 'zh-CN': '正在扫描本地会话（首次较慢，之后按修改时间增量更新）…', 'zh-TW': '正在掃描本機對話（首次較慢，之後依修改時間增量更新）…', en: 'Scanning local sessions (first run is slow; later runs only re-read changed files)…' },
    empty: { 'zh-CN': '没有数据。', 'zh-TW': '沒有資料。', en: 'No data.' },
    noSessions: { 'zh-CN': '没有找到带记录的本地会话。', 'zh-TW': '沒有找到帶記錄的本機對話。', en: 'No local sessions with transcripts found.' },
    noTiming: { 'zh-CN': '当前 Node 不支持 node:sqlite，TTFT / 耗时 / 速度不可用，仅显示 token。', 'zh-TW': '目前 Node 不支援 node:sqlite，TTFT / 耗時 / 速度無法使用，僅顯示 token。', en: 'node:sqlite is unavailable in this Node, so TTFT, duration and speed are hidden; tokens only.' },
    time: { 'zh-CN': '时间', 'zh-TW': '時間', en: 'Time' },
    model: { 'zh-CN': '模型', 'zh-TW': '模型', en: 'Model' },
    session: { 'zh-CN': '会话', 'zh-TW': '對話', en: 'Session' },
    input: { 'zh-CN': '输入', 'zh-TW': '輸入', en: 'Input' },
    output: { 'zh-CN': '输出', 'zh-TW': '輸出', en: 'Output' },
    cached: { 'zh-CN': '缓存读', 'zh-TW': '快取讀', en: 'Cached' },
    ttft: { 'zh-CN': '首字', 'zh-TW': '首字', en: 'TTFT' },
    duration: { 'zh-CN': '耗时', 'zh-TW': '耗時', en: 'Duration' },
    speed: { 'zh-CN': '速度', 'zh-TW': '速度', en: 'Speed' },
    step: { 'zh-CN': '步骤', 'zh-TW': '步驟', en: 'Step' },
    summary: { 'zh-CN': '{n} 次请求 · 输入 {i} · 输出 {o} · 缓存读 {c} · 首字中位 {t} · 速度中位 {s}', 'zh-TW': '{n} 次請求 · 輸入 {i} · 輸出 {o} · 快取讀 {c} · 首字中位 {t} · 速度中位 {s}', en: '{n} requests · in {i} · out {o} · cached {c} · median TTFT {t} · median speed {s}' },
    page: { 'zh-CN': '第 {p} / {n} 页', 'zh-TW': '第 {p} / {n} 頁', en: 'Page {p} / {n}' },
    prev: { 'zh-CN': '上一页', 'zh-TW': '上一頁', en: 'Prev' },
    next: { 'zh-CN': '下一页', 'zh-TW': '下一頁', en: 'Next' },
    buffered: { 'zh-CN': '缓冲输出，速度不可信', 'zh-TW': '緩衝輸出，速度不可信', en: 'Buffered burst, speed not meaningful' },
    short: { 'zh-CN': '窗口太短，速度不可信', 'zh-TW': '視窗太短，速度不可信', en: 'Window too short for a stable speed' },
    all: { 'zh-CN': '全部', 'zh-TW': '全部', en: 'All' },
    user: { 'zh-CN': '用户', 'zh-TW': '使用者', en: 'User' },
    thinking: { 'zh-CN': '思考', 'zh-TW': '思考', en: 'Thinking' },
    tools: { 'zh-CN': '工具', 'zh-TW': '工具', en: 'Tools' },
    answer: { 'zh-CN': '回答', 'zh-TW': '回答', en: 'Answer' },
    spikes: { 'zh-CN': '异常', 'zh-TW': '異常', en: 'Spikes' },
    filterSteps: { 'zh-CN': '筛选步骤…', 'zh-TW': '篩選步驟…', en: 'Filter steps…' },
    files: { 'zh-CN': '文件（{n}）', 'zh-TW': '檔案（{n}）', en: 'Files ({n})' },
    commands: { 'zh-CN': '命令（{n}）', 'zh-TW': '指令（{n}）', en: 'Commands ({n})' },
    steps: { 'zh-CN': '步骤（{m} / {n}）', 'zh-TW': '步驟（{m} / {n}）', en: 'Steps ({m} / {n})' },
    thrashing: { 'zh-CN': '反复修改', 'zh-TW': '反覆修改', en: 'thrashing' },
    openInApp: { 'zh-CN': '在 Antigravity 中打开', 'zh-TW': '在 Antigravity 中開啟', en: 'Open in Antigravity' },
    openFailed: { 'zh-CN': '主窗口未连接，已无法跳转。会话链接：{v}', 'zh-TW': '主視窗未連線，無法跳轉。對話連結：{v}', en: 'Main window not attached; cannot jump. Conversation link: {v}' },
    truncated: { 'zh-CN': '记录过长，只显示最近部分。', 'zh-TW': '記錄過長，只顯示最近部分。', en: 'Transcript is long; showing the most recent part.' },
    counts: { 'zh-CN': '用户 {u} · 思考 {th} · 工具 {to} · 回答 {a} · 压缩 {c} · 异常 {s}', 'zh-TW': '使用者 {u} · 思考 {th} · 工具 {to} · 回答 {a} · 壓縮 {c} · 異常 {s}', en: 'user {u} · thinking {th} · tools {to} · answers {a} · compactions {c} · spikes {s}' },
    rescan: { 'zh-CN': '重新扫描', 'zh-TW': '重新掃描', en: 'Rescan' },
    sessions: { 'zh-CN': '会话', 'zh-TW': '對話', en: 'Sessions' },
    tokens: { 'zh-CN': 'Token', 'zh-TW': 'Token', en: 'Tokens' },
    rounds: { 'zh-CN': '轮次', 'zh-TW': '輪次', en: 'Rounds' },
    modelCalls: { 'zh-CN': '模型调用', 'zh-TW': '模型呼叫', en: 'Model calls' },
    toolCalls: { 'zh-CN': '工具调用', 'zh-TW': '工具呼叫', en: 'Tool calls' },
    activeTime: { 'zh-CN': '活跃时长', 'zh-TW': '活躍時長', en: 'Active time' },
    cacheHit: { 'zh-CN': '缓存命中', 'zh-TW': '快取命中', en: 'Cache hit' },
    activeDays: { 'zh-CN': '活跃天数', 'zh-TW': '活躍天數', en: 'Active days' },
    last7: { 'zh-CN': '最近 7 天', 'zh-TW': '最近 7 天', en: 'Last 7 days' },
    vsPrev: { 'zh-CN': '较前 7 天', 'zh-TW': '較前 7 天', en: 'vs previous 7 days' },
    heatmap: { 'zh-CN': '活跃时段（按请求数，{tz}）', 'zh-TW': '活躍時段（依請求數，{tz}）', en: 'Activity by hour ({tz}, requests)' },
    topTools: { 'zh-CN': '常用工具', 'zh-TW': '常用工具', en: 'Top tools' },
    topCommands: { 'zh-CN': '常用命令', 'zh-TW': '常用指令', en: 'Top commands' },
    topModels: { 'zh-CN': '模型分布', 'zh-TW': '模型分佈', en: 'Models' },
    topProjects: { 'zh-CN': '项目', 'zh-TW': '專案', en: 'Projects' },
    topSkills: { 'zh-CN': '技能', 'zh-TW': '技能', en: 'Skills' },
    searchSessions: { 'zh-CN': '搜索会话、项目、模型…', 'zh-TW': '搜尋對話、專案、模型…', en: 'Search sessions, projects, models…' },
    sortRecent: { 'zh-CN': '最近', 'zh-TW': '最近', en: 'Recent' },
    sortTokens: { 'zh-CN': 'Token 最多', 'zh-TW': 'Token 最多', en: 'Most tokens' },
    sortContext: { 'zh-CN': '上下文最大', 'zh-TW': '上下文最大', en: 'Largest context' },
    cacheInfo: { 'zh-CN': '扫描 {n} 个会话 · 新解析 {p} · 命中缓存 {h} · {ms} ms', 'zh-TW': '掃描 {n} 個對話 · 新解析 {p} · 命中快取 {h} · {ms} ms', en: '{n} sessions · {p} parsed · {h} cached · {ms} ms' },
    scanCapped: { 'zh-CN': '已达到扫描上限，可在模块选项中调高。', 'zh-TW': '已達到掃描上限，可在模組選項中調高。', en: 'Scan limit reached; raise it in the module options.' },
    openAudit: { 'zh-CN': '审计', 'zh-TW': '稽核', en: 'Audit' },
    weekdays: { 'zh-CN': '日,一,二,三,四,五,六', 'zh-TW': '日,一,二,三,四,五,六', en: 'Sun,Mon,Tue,Wed,Thu,Fri,Sat' }
  };
  const CSS = `
.${P}{display:grid;gap:10px}
.${P}-tabs,.${P}-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.${P}-tabs button[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff}
.${P} select,.${P} input[type="search"]{font:inherit;padding:3px 6px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--fg);max-width:100%}
.${P} input[type="search"]{min-width:200px;flex:1}
.${P}-scroll{overflow:auto;max-height:60vh}
.${P} td.num,.${P} th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.${P} td.dim{color:var(--muted)}
.${P}-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.${P}-kpi{background:var(--card);border:1px solid var(--border);border-radius:8px;padding:8px}
.${P}-kpi b{display:block;font-size:16px;font-variant-numeric:tabular-nums}
.${P}-kpi small{color:var(--muted)}
.${P}-bars{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;align-items:end;height:110px}
.${P}-bar{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;font-size:11px;color:var(--muted)}
.${P}-bar i{display:block;width:70%;min-height:2px;background:var(--accent);border-radius:3px 3px 0 0}
.${P}-heat{display:grid;grid-template-columns:28px repeat(24,1fr);gap:2px;font-size:10px;color:var(--muted)}
.${P}-heat span{display:block;aspect-ratio:1;border-radius:2px;background:var(--border)}
.${P}-heat span.on{background:var(--accent)}
.${P}-lists{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}
.${P}-step{display:grid;grid-template-columns:52px 1fr auto;gap:6px;padding:3px 4px;border-bottom:1px solid var(--border);align-items:center}
.${P}-step.hl{outline:2px solid var(--accent);border-radius:4px}
.${P}-step .tag{margin-left:4px}
.${P}-step.spike{border-left:3px solid var(--warn)}
.${P}-link{background:none;border:0;padding:0;color:var(--accent);cursor:pointer;text-align:left}
.${P}-note{color:var(--muted);font-size:12px}
.${P}-warn{color:var(--warn);font-size:12px}`;

  const state = { view: 'requests', sessions: null, reqSession: '', reqModel: '', reqPage: 1, auditSession: '', auditCategory: 'all', auditQuery: '', auditFocus: null, insQuery: '', insSort: 'recent' };

  const compact = v => {
    if (v === null || v === undefined || !Number.isFinite(v)) return '--';
    const abs = Math.abs(v);
    for (const [base, s] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (abs >= base) return `${Number((v / base).toFixed(1))}${s}`;
    return String(Math.round(v));
  };
  const pct = v => (v === null || v === undefined ? '--' : `${(v * 100).toFixed(1)}%`);
  const secs = v => (v === null || v === undefined ? '--' : v < 10 ? `${v.toFixed(2)}s` : `${v.toFixed(1)}s`);
  const dur = ms => {
    const m = Math.round((ms || 0) / 60000);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  };
  const when = v => {
    if (!v) return '--';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '--';
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  function render(host, api) {
    const t = (k, vars) => api.t(S[k] || k, vars);
    const el = api.el;
    const body = el('div');
    const tabs = el('div', { class: `${P}-tabs` });
    const root = el('div', { class: P }, [tabs, body]);
    host.replaceChildren(el('style', { text: CSS }), root);

    const fail = err => body.replaceChildren(el('p', { class: `${P}-warn`, text: String(err?.message || err) }));
    const th = (k, num) => el('th', { class: num ? 'num' : null, text: t(k) });
    const card = (children, title) => el('div', { class: 'card' }, [title ? el('h3', { text: title }) : null, ...[].concat(children)]);
    const select = (options, value, onChange) => el('select', { on: { change: e => onChange(e.target.value) } },
      options.map(([v, label]) => el('option', { value: v, selected: v === value ? true : null, text: label })));

    const loadSessions = async () => {
      if (!state.sessions) state.sessions = (await api.get('/sessions?limit=200')).items;
      return state.sessions;
    };
    const sessionLabel = s => `${s.title} · ${when(s.modifiedAt)}`;

    const openInApp = async (conversationId, stepIndex, note) => {
      try {
        const res = await api.post('/open', { conversationId, stepIndex });
        note.textContent = res.delivered ? '' : t('openFailed', { v: res.link });
      } catch (err) { note.textContent = String(err.message || err); }
    };

    function renderTabs() {
      tabs.replaceChildren(...['requests', 'audit', 'insights'].map(v => el('button', {
        type: 'button', 'aria-pressed': String(state.view === v), text: t(v),
        on: { click: () => { state.view = v; renderTabs(); show(); } }
      })));
    }

    async function showRequests() {
      body.replaceChildren(el('p', { class: `${P}-note`, text: t('loading') }));
      const sessions = await loadSessions();
      const params = new URLSearchParams({ page: String(state.reqPage), pageSize: '50' });
      if (state.reqSession) params.set('conversationId', state.reqSession);
      if (state.reqModel) params.set('model', state.reqModel);
      const data = await api.get(`/requests?${params}`);
      const sessSel = select([['', t('allRecent')], ...sessions.map(s => [s.id, sessionLabel(s)])], state.reqSession, v => { state.reqSession = v; state.reqModel = ''; state.reqPage = 1; show(); });
      const modelSel = select([['', t('allModels')], ...data.models.map(m => [m, m])], state.reqModel, v => { state.reqModel = v; state.reqPage = 1; show(); });
      const sm = data.summary;
      const head = el('tr', {}, [th('time'), th('model'), state.reqSession ? null : th('session'), th('input', true), th('output', true), th('cached', true), th('ttft', true), th('duration', true), th('speed', true)]);
      const rows = data.items.map(r => {
        const speed = r.tps !== null ? `${r.tps} tok/s` : r.rawTps !== null ? `~${r.rawTps}` : '--';
        return el('tr', {}, [
          el('td', { class: 'dim', text: when(r.at) }),
          el('td', { text: r.model }),
          state.reqSession ? null : el('td', {}, [el('button', { type: 'button', class: `${P}-link`, text: (r.sessionTitle || r.conversationId || '').slice(0, 40), on: { click: () => { state.view = 'audit'; state.auditSession = r.conversationId; state.auditFocus = r.stepIndex; renderTabs(); show(); } } })]),
          el('td', { class: 'num', text: compact(r.inputTokens) }),
          el('td', { class: 'num', text: compact(r.output) }),
          el('td', { class: 'num', title: r.cacheHitRate !== null ? pct(r.cacheHitRate) : null, text: compact(r.cacheRead) }),
          el('td', { class: 'num', text: secs(r.ttft) }),
          el('td', { class: 'num', text: secs(r.duration) }),
          el('td', { class: r.tps !== null ? 'num' : 'num dim', title: r.rateStatus === 'buffered' ? t('buffered') : r.rateStatus === 'short' ? t('short') : null, text: speed })
        ]);
      });
      const pager = el('div', { class: `${P}-row` }, [
        el('button', { type: 'button', disabled: data.page <= 1 ? true : null, text: t('prev'), on: { click: () => { state.reqPage = data.page - 1; show(); } } }),
        el('span', { class: 'muted', text: t('page', { p: data.page, n: data.totalPages }) }),
        el('button', { type: 'button', disabled: data.page >= data.totalPages ? true : null, text: t('next'), on: { click: () => { state.reqPage = data.page + 1; show(); } } })
      ]);
      body.replaceChildren(
        el('div', { class: `${P}-row` }, [sessSel, modelSel]),
        el('p', { class: `${P}-note`, text: t('summary', { n: sm.requests, i: compact(sm.inputTokens), o: compact(sm.outputTokens), c: compact(sm.cacheReadTokens), t: secs(sm.medianTtft), s: sm.medianTps !== null ? `${sm.medianTps} tok/s` : '--' }) }),
        data.timingAvailable ? null : el('p', { class: `${P}-warn`, text: t('noTiming') }),
        rows.length ? el('div', { class: `${P}-scroll` }, [el('table', {}, [el('thead', {}, [head]), el('tbody', {}, rows)])]) : el('p', { class: 'muted', text: t('empty') }),
        data.totalPages > 1 ? pager : null
      );
    }

    async function showAudit() {
      body.replaceChildren(el('p', { class: `${P}-note`, text: t('loading') }));
      const sessions = await loadSessions();
      if (!sessions.length) return body.replaceChildren(el('p', { class: 'muted', text: t('noSessions') }));
      if (!state.auditSession) state.auditSession = sessions[0].id;
      const params = new URLSearchParams({ conversationId: state.auditSession });
      const data = await api.get(`/audit?${params}`);
      const note = el('span', { class: `${P}-warn` });
      const known = sessions.some(s => s.id === state.auditSession);
      const sessSel = select([...(known ? [] : [[state.auditSession, data.title || state.auditSession]]), ...sessions.map(s => [s.id, sessionLabel(s)])], state.auditSession, v => { state.auditSession = v; state.auditFocus = null; show(); });

      const list = el('div', { class: `${P}-scroll` });
      const stepsTitle = el('h3');
      const drawSteps = () => {
        const q = state.auditQuery.toLowerCase();
        const shown = data.steps.filter(s => (state.auditCategory === 'all' || s.categories.includes(state.auditCategory))
          && (!q || [s.label, s.type, s.model || '', ...s.toolNames].some(x => String(x).toLowerCase().includes(q))));
        stepsTitle.textContent = t('steps', { m: shown.length, n: data.totalSteps });
        list.replaceChildren(...shown.map(s => el('div', { class: `${P}-step${s.spike ? ' spike' : ''}`, 'data-step-index': String(s.index) }, [
          el('span', { class: 'muted', text: `#${s.index}` }),
          el('span', {}, [s.label, ...s.categories.filter(c => c !== 'tools' || s.toolNames.length).map(c => el('span', { class: 'tag', text: t(c) })),
            s.inputTokens !== null ? el('span', { class: 'muted', text: `  ${compact(s.inputTokens + (s.cacheReadTokens || 0))} → ${compact(s.outputTokens)}` }) : null]),
          el('button', { type: 'button', class: `${P}-link`, title: t('openInApp'), text: '↗', on: { click: () => openInApp(data.conversationId, s.index, note) } })
        ])));
      };
      const focus = idx => {
        if (idx === null || idx === undefined) return;
        let node = list.querySelector(`[data-step-index="${idx}"]`);
        if (!node) {
          state.auditCategory = 'all';
          state.auditQuery = '';
          search.value = '';
          renderFilters();
          drawSteps();
          node = list.querySelector(`[data-step-index="${idx}"]`);
        }
        for (const n of list.querySelectorAll(`.${P}-step.hl`)) n.classList.remove('hl');
        if (node) { node.classList.add('hl'); node.scrollIntoView?.({ block: 'center' }); }
      };
      const filters = el('div', { class: `${P}-tabs` });
      const renderFilters = () => filters.replaceChildren(...['all', 'user', 'thinking', 'tools', 'answer', 'spikes'].map(c => el('button', {
        type: 'button', 'aria-pressed': String(state.auditCategory === c), text: t(c), on: { click: () => { state.auditCategory = c; renderFilters(); drawSteps(); } }
      })));
      const search = el('input', { type: 'search', placeholder: t('filterSteps'), value: state.auditQuery, on: { input: e => { state.auditQuery = e.target.value; drawSteps(); } } });

      const files = data.files.slice(0, 200).map(f => el('tr', {}, [
        el('td', {}, [el('button', { type: 'button', class: `${P}-link`, title: f.path, text: f.name, on: { click: () => focus(f.lastStepIndex) } }), f.thrashing ? el('span', { class: 'tag blocked', text: t('thrashing') }) : null]),
        el('td', { class: 'dim', text: f.ops.join(' / ') }),
        el('td', { class: 'num', text: `R${f.reads} E${f.edits} W${f.writes}` })
      ]));
      const cmds = data.commands.slice(0, 200).map(c => el('tr', {}, [
        el('td', { class: 'num dim' }, [el('button', { type: 'button', class: `${P}-link`, text: `#${c.stepIndex}`, on: { click: () => focus(c.stepIndex) } })]),
        el('td', { title: c.cwd || null, text: c.command })
      ]));
      const k = data.counts;
      body.replaceChildren(
        el('div', { class: `${P}-row` }, [sessSel, el('button', { type: 'button', text: t('openInApp'), on: { click: () => openInApp(data.conversationId, null, note) } }), note]),
        el('p', { class: `${P}-note`, text: t('counts', { u: k.user, th: k.thinking, to: k.tools, a: k.answer, c: k.compactions, s: data.spikeCount }) }),
        data.truncated ? el('p', { class: `${P}-warn`, text: t('truncated') }) : null,
        card([el('div', { class: `${P}-scroll` }, [el('table', {}, [el('tbody', {}, files)])])], t('files', { n: data.totalFiles })),
        card([el('div', { class: `${P}-scroll` }, [el('table', {}, [el('tbody', {}, cmds)])])], t('commands', { n: data.totalCommands })),
        card([el('div', { class: `${P}-row` }, [filters, search]), list], null)
      );
      list.parentNode.prepend(stepsTitle);
      renderFilters();
      drawSteps();
      if (state.auditFocus !== null) { focus(state.auditFocus); state.auditFocus = null; }
    }

    async function showInsights(force = false) {
      body.replaceChildren(el('p', { class: `${P}-note`, text: t('scanning') }));
      const params = new URLSearchParams({ sort: state.insSort });
      if (state.insQuery) params.set('q', state.insQuery);
      if (force) params.set('force', '1');
      const d = await api.get(`/insights?${params}`);
      const k = d.kpis;
      const kpi = (label, value) => el('div', { class: `${P}-kpi` }, [el('small', { text: label }), el('b', { text: value })]);
      const tr = d.trend;
      const change = v => (v === null || v === undefined ? '' : ` (${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%)`);
      const maxDay = Math.max(1, ...d.last7Days.map(x => x.totalTokens));
      const bars = el('div', { class: `${P}-bars` }, d.last7Days.map(x => el('div', { class: `${P}-bar`, title: `${x.date}: ${compact(x.totalTokens)} · ${x.requests}` }, [
        el('span', { text: compact(x.totalTokens) }),
        el('i', { style: `height:${Math.round((x.totalTokens / maxDay) * 80)}%` }),
        el('span', { text: x.date.slice(5) })
      ])));
      const wd = t('weekdays').split(',');
      const heat = el('div', { class: `${P}-heat` }, [el('span', { style: 'background:none' }), ...Array.from({ length: 24 }, (_, h) => el('div', { text: h % 3 ? '' : String(h) }))]);
      for (const day of [1, 2, 3, 4, 5, 6, 0]) {
        heat.append(el('div', { text: wd[day] }));
        for (let h = 0; h < 24; h++) {
          const n = d.heatmap.weekdays[day][h];
          const a = d.heatmap.maxRequests ? n / d.heatmap.maxRequests : 0;
          heat.append(el('span', { class: n ? 'on' : null, style: n ? `opacity:${(0.15 + a * 0.85).toFixed(2)}` : null, title: `${wd[day]} ${h}:00 · ${n} · ${compact(d.heatmap.tokens[day][h])}` }));
        }
      }
      const top = (title, items, fmt) => card([el('table', {}, [el('tbody', {}, items.length ? items.map(i => el('tr', {}, [el('td', { text: i.name }), el('td', { class: 'num', text: fmt(i) })])) : [el('tr', {}, [el('td', { class: 'dim', text: '--' })])])])], title);
      const search = el('input', { type: 'search', placeholder: t('searchSessions'), value: state.insQuery, on: { change: e => { state.insQuery = e.target.value; show(); } } });
      const sortSel = select([['recent', t('sortRecent')], ['tokens', t('sortTokens')], ['context', t('sortContext')]], state.insSort, v => { state.insSort = v; show(); });
      const rows = d.sessions.map(s => el('tr', {}, [
        el('td', { class: 'dim', text: when(s.modifiedAt) }),
        el('td', {}, [el('button', { type: 'button', class: `${P}-link`, text: s.title, on: { click: () => { state.view = 'audit'; state.auditSession = s.id; renderTabs(); show(); } } })]),
        el('td', { class: 'dim', text: s.model || '--' }),
        el('td', { class: 'num', text: String(s.rounds) }),
        el('td', { class: 'num', text: compact(s.totalTokens) }),
        el('td', { class: 'num', text: pct(s.cacheHitRate) })
      ]));
      const ci = d.cacheInfo || {};
      body.replaceChildren(
        el('div', { class: `${P}-row` }, [el('button', { type: 'button', text: t('rescan'), on: { click: () => showInsights(true).catch(fail) } }), el('span', { class: `${P}-note`, text: t('cacheInfo', { n: ci.totalScanned ?? 0, p: ci.parsedNow ?? 0, h: ci.cacheHits ?? 0, ms: ci.scanMs ?? 0 }) })]),
        ci.truncated ? el('p', { class: `${P}-warn`, text: t('scanCapped') }) : null,
        el('div', { class: `${P}-kpis` }, [
          kpi(t('sessions'), String(k.totalSessions)),
          kpi(t('tokens'), compact(k.totalTokens)),
          kpi(t('output'), compact(k.outputTokens)),
          kpi(t('cacheHit'), pct(k.avgCacheHitRate)),
          kpi(t('rounds'), String(k.totalRounds)),
          kpi(t('modelCalls'), String(k.totalModelCalls)),
          kpi(t('toolCalls'), String(k.totalToolCalls)),
          kpi(t('activeTime'), dur(k.totalActiveMs)),
          kpi(t('activeDays'), String(k.activeDays))
        ]),
        card([
          el('p', { class: `${P}-note`, text: `${t('vsPrev')}: ${t('sessions')} ${tr.sessions.current}${change(tr.sessions.change)} · ${t('modelCalls')} ${tr.requests.current}${change(tr.requests.change)} · ${t('tokens')} ${compact(tr.totalTokens.current)}${change(tr.totalTokens.change)} · ${t('cacheHit')} ${pct(tr.cacheHitRate.current)}` }),
          bars
        ], t('last7')),
        card([heat], t('heatmap', { tz: d.timeZone })),
        el('div', { class: `${P}-lists` }, [
          top(t('topModels'), d.distributions.models, i => `${compact(i.totalTokens)} · ${i.requests}`),
          top(t('topTools'), d.distributions.tools, i => String(i.count)),
          top(t('topCommands'), d.distributions.commands, i => String(i.count)),
          top(t('topProjects'), d.distributions.projects, i => `${i.sessions} · ${compact(i.tokens)}`),
          top(t('topSkills'), d.distributions.skills, i => String(i.count))
        ]),
        card([
          el('div', { class: `${P}-row` }, [search, sortSel]),
          el('div', { class: `${P}-scroll` }, [el('table', {}, [el('tbody', {}, rows)])])
        ], `${t('sessions')} (${d.totalMatchingSessions})`)
      );
    }

    function show() {
      const run = state.view === 'audit' ? showAudit : state.view === 'insights' ? showInsights : showRequests;
      run().catch(fail);
    }

    renderTabs();
    show();
  }

  window.PlusPanels.register(ID, render);
})();
