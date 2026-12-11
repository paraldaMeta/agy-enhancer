window.PlusPanels.register('cockpit-guard', (host, api) => {
  const S = {
    stats: { 'zh-CN': '熔断与测试', 'zh-TW': '熔斷與測試', en: 'Breaker & tests' },
    trips: { 'zh-CN': '熔断次数', 'zh-TW': '熔斷次數', en: 'Breaker trips' },
    redGreen: { 'zh-CN': '测试由红转绿', 'zh-TW': '測試由紅轉綠', en: 'Tests red → green' },
    streak: { 'zh-CN': '当前连续通过', 'zh-TW': '目前連續通過', en: 'Current green streak' },
    checkpoints: { 'zh-CN': '影子检查点', 'zh-TW': '影子檢查點', en: 'Shadow checkpoints' },
    note: {
      'zh-CN': '检查点保存在隐藏引用 refs/ptmod-plus/checkpoints/ 下，不会出现在分支列表里。本模块从不自动恢复；需要时复制下面的命令到终端执行。「全部恢复」会覆盖当前对已跟踪文件的修改，且不会删除检查点之后新建的文件。',
      'zh-TW': '檢查點保存在隱藏參照 refs/ptmod-plus/checkpoints/ 下，不會出現在分支列表裡。本模組從不自動還原；需要時複製下面的指令到終端機執行。「全部還原」會覆寫目前對已追蹤檔案的修改，且不會刪除檢查點之後新建的檔案。',
      en: 'Checkpoints live under the hidden refs/ptmod-plus/checkpoints/ namespace and never show up as branches. This module never restores anything itself; copy a command below into a terminal when you need it. "Restore everything" overwrites current edits to tracked files and does not delete files created after the checkpoint.'
    },
    refresh: { 'zh-CN': '刷新', 'zh-TW': '重新整理', en: 'Refresh' },
    none: { 'zh-CN': '暂无检查点', 'zh-TW': '暫無檢查點', en: 'No checkpoints yet' },
    clean: { 'zh-CN': '工作区干净（指向 HEAD）', 'zh-TW': '工作區乾淨（指向 HEAD）', en: 'Clean tree (points at HEAD)' },
    changed: { 'zh-CN': '{n} 处变更', 'zh-TW': '{n} 處變更', en: '{n} changed' },
    missing: { 'zh-CN': '引用已不存在', 'zh-TW': '參照已不存在', en: 'Ref no longer exists' },
    since: { 'zh-CN': '查看此后的改动', 'zh-TW': '檢視此後的改動', en: 'Changes since then' },
    nothing: { 'zh-CN': '与当前工作区无差异', 'zh-TW': '與目前工作區無差異', en: 'No differences from the working tree' },
    copy: { 'zh-CN': '复制', 'zh-TW': '複製', en: 'Copy' },
    copied: { 'zh-CN': '已复制', 'zh-TW': '已複製', en: 'Copied' },
    inspect: { 'zh-CN': '查看检查点内容', 'zh-TW': '檢視檢查點內容', en: 'Inspect the checkpoint' },
    compare: { 'zh-CN': '对比当前工作区', 'zh-TW': '對比目前工作區', en: 'Compare with the working tree' },
    restoreFile: { 'zh-CN': '恢复单个文件', 'zh-TW': '還原單一檔案', en: 'Restore one file' },
    restoreAll: { 'zh-CN': '全部恢复（覆盖当前修改）', 'zh-TW': '全部還原（覆寫目前修改）', en: 'Restore everything (overwrites current edits)' },
    branch: { 'zh-CN': '另建分支保存（不动工作区）', 'zh-TW': '另建分支保存（不動工作區）', en: 'Keep as a branch (working tree untouched)' },
    forget: { 'zh-CN': '删除这个检查点引用', 'zh-TW': '刪除這個檢查點參照', en: 'Delete this checkpoint ref' },
    lastTrips: { 'zh-CN': '最近熔断', 'zh-TW': '最近熔斷', en: 'Recent trips' }
  };
  const t = (key, vars = {}) => api.t(S[key]).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
  const el = api.el;
  const fmtTime = ts => (ts ? new Date(ts).toLocaleString() : '—');
  const root = el('div', { class: 'ptmod-plus-cockpit-guard-panel' });
  host.append(root);

  const copyButton = text => el('button', {
    type: 'button',
    text: t('copy'),
    on: {
      click: async e => {
        try {
          await navigator.clipboard.writeText(text);
          e.target.textContent = t('copied');
        } catch {}
      }
    }
  });

  const commandRow = (key, cmd) => el('div', {}, [
    el('div', { class: 'muted', text: t(key) }),
    el('div', {}, [el('code', { text: cmd }), ' ', copyButton(cmd)])
  ]);

  function checkpointCard(cp) {
    const status = cp.kind === 'head' ? t('clean') : t('changed', { n: cp.changedCount });
    const head = [fmtTime(cp.ts), cp.repoName, cp.branch, status].filter(Boolean).join(' · ');
    const details = el('details', {}, [
      el('summary', {}, [head, cp.exists ? '' : ` · ⚠ ${t('missing')}`]),
      cp.label ? el('p', { class: 'muted', text: cp.label }) : null,
      el('p', { class: 'muted', text: `${cp.repoRoot} · ${cp.ref}` }),
      cp.changedFiles?.length ? el('pre', { text: cp.changedFiles.join('\n') }) : null
    ]);
    if (cp.exists && cp.commands) {
      const out = el('pre', { class: 'muted' });
      details.append(
        el('button', {
          type: 'button',
          text: t('since'),
          on: {
            click: async () => {
              try {
                const r = await api.get(`/diff?id=${encodeURIComponent(cp.id)}`);
                out.textContent = r.text || t('nothing');
              } catch (err) {
                out.textContent = String(err.message || err);
              }
            }
          }
        }),
        out
      );
      for (const key of ['inspect', 'compare', 'restoreFile', 'restoreAll', 'branch', 'forget']) {
        if (cp.commands[key]) details.append(commandRow(key, cp.commands[key]));
      }
    }
    return el('div', { class: 'card' }, [details]);
  }

  async function render() {
    let stats;
    let list;
    try {
      [stats, list] = await Promise.all([api.get('/stats'), api.get('/checkpoints')]);
    } catch (err) {
      root.replaceChildren(el('p', { class: 'muted', text: String(err.message || err) }));
      return;
    }
    const trips = (stats.trips || []).map(tr => el('li', { text: `${fmtTime(tr.ts)} · ${tr.tool} ×${tr.streak}${tr.snippet ? ` · ${tr.snippet}` : ''}` }));
    root.replaceChildren(
      el('div', { class: 'card' }, [
        el('h3', { text: t('stats') }),
        el('p', { class: 'muted', text: `${t('trips')}: ${stats.totalTrips} · ${t('redGreen')}: ${stats.totalRedToGreen} · ${t('streak')}: ${stats.greenStreak}` }),
        trips.length ? el('div', {}, [el('div', { class: 'muted', text: t('lastTrips') }), el('ul', {}, trips)]) : null
      ]),
      el('div', { class: 'card' }, [
        el('h3', {}, [t('checkpoints'), ' ', el('button', { type: 'button', text: t('refresh'), on: { click: render } })]),
        el('p', { class: 'muted', text: t('note') })
      ]),
      ...((list.items || []).length ? list.items.map(checkpointCard) : [el('p', { class: 'muted', text: t('none') })])
    );
  }

  render();
});
