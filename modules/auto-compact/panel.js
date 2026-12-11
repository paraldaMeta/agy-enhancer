window.PlusPanels.register('auto-compact', (host, api) => {
  const S = {
    state: { 'zh-CN': '会话状态', 'zh-TW': '對話狀態', en: 'Conversations' },
    history: { 'zh-CN': '最近 20 次触发', 'zh-TW': '最近 20 次觸發', en: 'Last 20 triggers' },
    refresh: { 'zh-CN': '刷新', 'zh-TW': '重新整理', en: 'Refresh' },
    recompute: { 'zh-CN': '重算自动阈值', 'zh-TW': '重算自動閾值', en: 'Recompute auto threshold' },
    clear: { 'zh-CN': '清空记录', 'zh-TW': '清除記錄', en: 'Clear history' },
    compact: { 'zh-CN': '压缩', 'zh-TW': '壓縮', en: 'Compact' },
    mode: { 'zh-CN': '模式', 'zh-TW': '模式', en: 'Mode' },
    threshold: { 'zh-CN': '阈值', 'zh-TW': '閾值', en: 'Threshold' },
    auto: { 'zh-CN': '自动（按模型）', 'zh-TW': '自動（依模型）', en: 'Auto (per model)' },
    manual: { 'zh-CN': '手动', 'zh-TW': '手動', en: 'Manual' },
    none: { 'zh-CN': '暂无数据', 'zh-TW': '暫無資料', en: 'Nothing yet' },
    conv: { 'zh-CN': '会话', 'zh-TW': '對話', en: 'Conversation' },
    ctx: { 'zh-CN': '上下文', 'zh-TW': '上下文', en: 'Context' },
    status: { 'zh-CN': '状态', 'zh-TW': '狀態', en: 'Status' },
    time: { 'zh-CN': '时间', 'zh-TW': '時間', en: 'Time' },
    result: { 'zh-CN': '结果', 'zh-TW': '結果', en: 'Result' },
    working: { 'zh-CN': '运行中', 'zh-TW': '執行中', en: 'Working' },
    idle: { 'zh-CN': '空闲', 'zh-TW': '閒置', en: 'Idle' },
    compacted: { 'zh-CN': '已压缩', 'zh-TW': '已壓縮', en: 'Compacted' },
    sentTo: { 'zh-CN': '已推送到页面', 'zh-TW': '已推送到頁面', en: 'Pushed to the window' },
    samples: { 'zh-CN': '样本', 'zh-TW': '樣本', en: 'samples' },
    modes: {
      toast_confirm: { 'zh-CN': '弹窗确认', 'zh-TW': '彈窗確認', en: 'Toast confirm' },
      ui_send: { 'zh-CN': '空闲时自动发送', 'zh-TW': '閒置時自動傳送', en: 'Auto-send when idle' },
      hook_block: { 'zh-CN': 'Hook 拦截', 'zh-TW': 'Hook 攔截', en: 'Hook block' },
      auto_handoff: { 'zh-CN': '自动接力新会话', 'zh-TW': '自動接力新對話', en: 'Auto handoff' }
    }
  };
  const t = key => api.t(S[key]);
  const el = api.el;
  const fmtK = n => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n || 0));
  const fmtTime = ts => (ts ? new Date(ts).toLocaleString() : '—');
  const root = el('div', { class: 'ptmod-plus-auto-compact-panel' });
  host.append(root);

  const table = (headers, rows) => el('table', { class: 'ptmod-plus-auto-compact-table' }, [
    el('thead', {}, [el('tr', {}, headers.map(h => el('th', { text: h })))]),
    el('tbody', {}, rows)
  ]);

  async function render() {
    let state;
    let hist;
    try {
      [state, hist] = await Promise.all([api.get('/state'), api.get('/history')]);
    } catch (err) {
      root.replaceChildren(el('p', { class: 'muted', text: String(err.message || err) }));
      return;
    }
    const summary = [
      `${t('mode')}: ${api.t(S.modes[state.mode] || { en: state.mode })}`,
      `${t('threshold')}: ${state.thresholdMode === 'auto'
        ? `${t('auto')} ${state.auto?.globalK ? `${state.auto.globalK}K` : `${state.manualK}K`} (${state.auto?.samples || 0} ${t('samples')})`
        : `${t('manual')} ${state.manualK}K`}`
    ];
    if (state.auto && Object.keys(state.auto.byModel || {}).length) {
      summary.push(Object.entries(state.auto.byModel).map(([m, k]) => `${m}: ${k}K`).join(' · '));
    }
    const convRows = (state.conversations || []).map(c => el('tr', {}, [
      el('td', { text: c.title, title: c.convId }),
      el('td', { text: `${fmtK(c.contextTotal)} / ${c.thresholdK}K (${c.pct}%)` }),
      el('td', { text: c.compacted ? t('compacted') : c.busy ? t('working') : `${t('idle')} · ${c.verdict}` }),
      el('td', {}, [el('button', {
        type: 'button',
        disabled: c.busy ? true : null,
        text: t('compact'),
        on: {
          click: async e => {
            e.target.disabled = true;
            try {
              const r = await api.post('/trigger', { convId: c.convId });
              e.target.textContent = r.triggered ? t('sentTo') : String(r.error || '');
            } catch (err) {
              e.target.textContent = String(err.message || err);
            }
          }
        }
      })])
    ]));
    const histRows = (hist.items || []).map(h => el('tr', {}, [
      el('td', { text: fmtTime(h.ts) }),
      el('td', { text: h.convTitle || h.convId || '' }),
      el('td', { text: `${h.mode || ''} · ${h.triggerReason || ''}` }),
      el('td', { text: `${h.ok ? '✓' : '✗'} ${h.reason || ''}${h.contextTotal ? ` · ${fmtK(h.contextTotal)}` : ''}` })
    ]));
    root.replaceChildren(
      el('div', { class: 'card' }, [
        el('p', { class: 'muted', text: summary.join(' | ') }),
        el('div', {}, [
          el('button', { type: 'button', text: t('refresh'), on: { click: render } }),
          ' ',
          el('button', { type: 'button', text: t('recompute'), on: { click: () => api.post('/thresholds/refresh').then(render) } })
        ])
      ]),
      el('div', { class: 'card' }, [
        el('h3', { text: t('state') }),
        convRows.length ? table([t('conv'), t('ctx'), t('status'), ''], convRows) : el('p', { class: 'muted', text: t('none') })
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [t('history'), ' ', el('button', { type: 'button', text: t('clear'), on: { click: () => api.post('/history/clear').then(render) } })]),
        histRows.length ? table([t('time'), t('conv'), t('mode'), t('result')], histRows) : el('p', { class: 'muted', text: t('none') })
      ])
    );
  }

  render();
  const timer = setInterval(() => {
    if (!root.isConnected) return clearInterval(timer);
    render();
  }, 5000);
});
