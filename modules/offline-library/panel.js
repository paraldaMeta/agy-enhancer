// Offline Library panel. Behaviour adapted from L245T/antigravity-plugin common/library-ui.js
// Copyright (c) 2026 Antigravity Plugin contributors — BSD Zero Clause License (0BSD)
(() => {
  const ID = 'offline-library';
  const P = 'ptmod-plus-offline-library';
  const S = {
    search: { 'zh-CN': '搜索文件名或摘要…', 'zh-TW': '搜尋檔名或摘要…', en: 'Search name or summary…' },
    refresh: { 'zh-CN': '重新扫描', 'zh-TW': '重新掃描', en: 'Rescan' },
    favorites: { 'zh-CN': '只看收藏', 'zh-TW': '只看收藏', en: 'Favorites only' },
    allTypes: { 'zh-CN': '全部类型', 'zh-TW': '全部類型', en: 'All types' },
    images: { 'zh-CN': '图片', 'zh-TW': '圖片', en: 'Images' },
    documents: { 'zh-CN': '文档', 'zh-TW': '文件', en: 'Documents' },
    data: { 'zh-CN': '数据/表格', 'zh-TW': '資料/表格', en: 'Data & sheets' },
    presentations: { 'zh-CN': '演示文稿', 'zh-TW': '簡報', en: 'Presentations' },
    pdf: { 'zh-CN': 'PDF', 'zh-TW': 'PDF', en: 'PDF' },
    models: { 'zh-CN': '3D 模型', 'zh-TW': '3D 模型', en: '3D models' },
    interactive: { 'zh-CN': '网页', 'zh-TW': '網頁', en: 'Web pages' },
    media: { 'zh-CN': '音视频', 'zh-TW': '影音', en: 'Audio & video' },
    anyTime: { 'zh-CN': '任意时间', 'zh-TW': '任何時間', en: 'Any time' },
    d1: { 'zh-CN': '最近 24 小时', 'zh-TW': '最近 24 小時', en: 'Last 24 hours' },
    d7: { 'zh-CN': '最近 7 天', 'zh-TW': '最近 7 天', en: 'Last 7 days' },
    d30: { 'zh-CN': '最近 30 天', 'zh-TW': '最近 30 天', en: 'Last 30 days' },
    d365: { 'zh-CN': '最近一年', 'zh-TW': '最近一年', en: 'Last year' },
    allConversations: { 'zh-CN': '全部会话', 'zh-TW': '全部對話', en: 'All conversations' },
    allSources: { 'zh-CN': '全部来源', 'zh-TW': '全部來源', en: 'All sources' },
    generated: { 'zh-CN': '会话产物', 'zh-TW': '對話產物', en: 'Artifacts' },
    uploaded: { 'zh-CN': '用户上传', 'zh-TW': '使用者上傳', en: 'Uploads' },
    referenced: { 'zh-CN': '写入工作区', 'zh-TW': '寫入工作區', en: 'Workspace files' },
    newest: { 'zh-CN': '最新优先', 'zh-TW': '最新優先', en: 'Newest' },
    oldest: { 'zh-CN': '最早优先', 'zh-TW': '最早優先', en: 'Oldest' },
    name: { 'zh-CN': '按名称', 'zh-TW': '依名稱', en: 'Name' },
    size: { 'zh-CN': '按大小', 'zh-TW': '依大小', en: 'Size' },
    count: { 'zh-CN': '{n} 个文件', 'zh-TW': '{n} 個檔案', en: '{n} files' },
    loading: { 'zh-CN': '正在查找产物…', 'zh-TW': '正在尋找產物…', en: 'Finding artifacts…' },
    empty: { 'zh-CN': '没有匹配的文件，换个搜索词或筛选条件试试。', 'zh-TW': '沒有符合的檔案，換個搜尋詞或篩選條件試試。', en: 'No matching files. Try another search or change the filters.' },
    unavailable: { 'zh-CN': '找不到 Antigravity 的 brain 目录。', 'zh-TW': '找不到 Antigravity 的 brain 目錄。', en: 'Antigravity brain folder not found.' },
    truncated: { 'zh-CN': '结果已截断（条目过多或扫描超时），可提高上限或稍后重新扫描。', 'zh-TW': '結果已截斷（條目過多或掃描逾時），可提高上限或稍後重新掃描。', en: 'Results truncated (too many items or scan budget hit). Raise the limit or rescan later.' },
    more: { 'zh-CN': '加载更多', 'zh-TW': '載入更多', en: 'Load more' },
    back: { 'zh-CN': '← 返回', 'zh-TW': '← 返回', en: '← Back' },
    open: { 'zh-CN': '用默认应用打开', 'zh-TW': '用預設應用程式開啟', en: 'Open in default app' },
    reveal: { 'zh-CN': '在文件夹中显示', 'zh-TW': '在資料夾中顯示', en: 'Show in folder' },
    copy: { 'zh-CN': '复制路径', 'zh-TW': '複製路徑', en: 'Copy path' },
    copied: { 'zh-CN': '已复制', 'zh-TW': '已複製', en: 'Copied' },
    star: { 'zh-CN': '收藏', 'zh-TW': '收藏', en: 'Favorite' },
    unstar: { 'zh-CN': '取消收藏', 'zh-TW': '取消收藏', en: 'Unfavorite' },
    noPreview: { 'zh-CN': '这种格式不支持内置预览，请用默认应用打开。', 'zh-TW': '這種格式不支援內建預覽，請用預設應用程式開啟。', en: 'No built-in preview for this format. Open it in its desktop app.' },
    tooLarge: { 'zh-CN': '文件太大，无法内置预览。', 'zh-TW': '檔案太大，無法內建預覽。', en: 'This file is too large for the built-in preview.' },
    failed: { 'zh-CN': '无法读取该文件：{e}', 'zh-TW': '無法讀取該檔案：{e}', en: 'Could not read this file: {e}' },
    textCut: { 'zh-CN': '只显示前 1 MB。', 'zh-TW': '只顯示前 1 MB。', en: 'Showing the first 1 MB only.' },
    raw: { 'zh-CN': '源文本', 'zh-TW': '原始文字', en: 'Source' },
    rendered: { 'zh-CN': '渲染', 'zh-TW': '渲染', en: 'Rendered' }
  };
  const TYPES = ['images', 'documents', 'data', 'presentations', 'pdf', 'models', 'interactive', 'media'];
  const ICON = { images: '🖼', documents: '📄', data: '📊', presentations: '📽', pdf: '📕', models: '🧊', interactive: '🌐', media: '🎞' };
  const CSS = `
.${P}{display:grid;gap:10px}
.${P}-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.${P}-bar input[type=search]{flex:1 1 200px;min-width:160px}
.${P}-bar input,.${P}-bar select{font:inherit;padding:3px 6px;border:1px solid var(--border);border-radius:6px;background:var(--card);color:var(--fg)}
.${P}-status{font-size:12px;color:var(--muted)}
.${P}-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}
.${P}-card{display:flex;flex-direction:column;text-align:left;padding:0;overflow:hidden;border:1px solid var(--border);border-radius:10px;background:var(--card);color:inherit;font:inherit;cursor:pointer;min-width:0}
.${P}-card:hover{border-color:var(--muted)}
.${P}-thumb{height:110px;width:100%;display:flex;align-items:center;justify-content:center;font-size:34px;background:var(--bg);overflow:hidden}
.${P}-thumb img{width:100%;height:100%;object-fit:contain}
.${P}-cap{padding:8px 10px;min-width:0;width:100%}
.${P}-cap strong{display:block;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${P}-cap small{display:block;color:var(--muted);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${P}-fav{color:#e0a800}
.${P}-view{display:grid;gap:8px}
.${P}-view header{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.${P}-view header strong{flex:1 1 200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${P}-summary{color:var(--muted);margin:0}
.${P}-body{border:1px solid var(--border);border-radius:10px;background:var(--card);min-height:200px;overflow:auto;max-height:calc(100vh - 200px)}
.${P}-body img,.${P}-body video{display:block;max-width:100%;max-height:calc(100vh - 220px);margin:auto}
.${P}-body audio{display:block;width:100%;margin:16px 0}
.${P}-pdf{display:block;width:100%;height:calc(100vh - 210px);border:0}
.${P}-pre{margin:0;padding:12px;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
.${P}-md{padding:4px 16px 16px;max-width:900px}
.${P}-md pre{background:var(--bg);padding:8px;border-radius:6px;overflow:auto;font:12px/1.5 ui-monospace,Menlo,monospace}
.${P}-md code{background:var(--bg);padding:1px 4px;border-radius:4px;font:12px ui-monospace,Menlo,monospace}
.${P}-md blockquote{margin:6px 0;padding-left:10px;border-left:3px solid var(--border);color:var(--muted)}
.${P}-note{padding:16px;color:var(--muted)}
`;

  const state = {
    q: '', type: 'all', range: '0', conversation: '', source: 'all', sort: 'newest', favorites: false,
    items: [], total: 0, limit: 120, data: null, loading: false, viewing: null, error: ''
  };
  const token = new URLSearchParams(location.search).get('token') || '';
  const RANGES = { 0: 0, 1: 1, 7: 7, 30: 30, 365: 365 };

  const fmtSize = n => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const fileUrl = id => `/api/m/${ID}/file?id=${encodeURIComponent(id)}${token ? `&token=${encodeURIComponent(token)}` : ''}`;

  function inline(api, text) {
    const out = [];
    for (const part of String(text).split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/)) {
      if (!part) continue;
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) out.push(api.el('code', { text: part.slice(1, -1) }));
      else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) out.push(api.el('strong', { text: part.slice(2, -2) }));
      else out.push(part.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
    }
    return out;
  }

  // Block-level Markdown to DOM nodes; links become plain text so the panel never navigates.
  function markdown(api, text) {
    const root = api.el('div', { class: `${P}-md` });
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    let para = [];
    let list = null;
    const flush = () => {
      if (para.length) root.append(api.el('p', {}, inline(api, para.join(' '))));
      para = [];
      list = null;
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fence = line.match(/^\s*(```|~~~)/);
      if (fence) {
        flush();
        const code = [];
        while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
        root.append(api.el('pre', {}, [api.el('code', { text: code.join('\n') })]));
        continue;
      }
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) { flush(); root.append(api.el(`h${Math.min(6, h[1].length + 2)}`, {}, inline(api, h[2]))); continue; }
      const li = line.match(/^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/);
      if (li) {
        if (para.length) flush();
        const tag = li[1] ? 'ul' : 'ol';
        if (!list || list.tagName.toLowerCase() !== tag) { list = api.el(tag); root.append(list); }
        list.append(api.el('li', {}, inline(api, li[3])));
        continue;
      }
      const bq = line.match(/^>\s?(.*)$/);
      if (bq) { flush(); root.append(api.el('blockquote', {}, inline(api, bq[1]))); continue; }
      if (/^\s*\|.*\|\s*$/.test(line)) {
        flush();
        const rows = [line];
        while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) rows.push(lines[++i]);
        root.append(api.el('pre', { text: rows.join('\n') }));
        continue;
      }
      if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { flush(); root.append(api.el('hr')); continue; }
      if (!line.trim()) { flush(); continue; }
      list = null;
      para.push(line.trim());
    }
    flush();
    return root;
  }

  function render(host, api) {
    const t = (key, vars = {}) => api.t(S[key] || key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
    const option = (value, label, current) => api.el('option', { value, selected: value === current ? true : null, text: label });
    const root = api.el('div', { class: P });
    host.replaceChildren(api.el('style', { text: CSS }), root);

    async function load({ refresh = false, append = false } = {}) {
      state.loading = true;
      state.error = '';
      if (!append) draw();
      const params = new URLSearchParams({
        q: state.q, type: state.type, source: state.source, sort: state.sort,
        offset: String(append ? state.items.length : 0), limit: String(state.limit)
      });
      const days = RANGES[state.range] || 0;
      if (days) params.set('since', String(Date.now() - days * 86400000));
      if (state.conversation) params.set('conversation', state.conversation);
      if (state.favorites) params.set('favorites', '1');
      if (refresh) params.set('refresh', '1');
      try {
        const data = await api.get(`/list?${params}`);
        state.data = data;
        state.items = append ? state.items.concat(data.items) : data.items;
        state.total = data.total;
      } catch (err) {
        state.error = String(err.message || err);
      }
      state.loading = false;
      draw();
    }

    let searchTimer = 0;
    function toolbar() {
      const d = state.data;
      const search = api.el('input', {
        type: 'search', placeholder: t('search'), value: state.q,
        on: { input: e => { clearTimeout(searchTimer); state.q = e.target.value; searchTimer = setTimeout(() => load(), 250); } }
      });
      const select = (key, opts) => api.el('select', { on: { change: e => { state[key] = e.target.value; load(); } } }, opts);
      const typeSel = select('type', [option('all', t('allTypes'), state.type), ...TYPES.map(k => option(k, `${t(k)}${d?.counts?.[k] ? ` (${d.counts[k]})` : ''}`, state.type))]);
      const rangeSel = select('range', [option('0', t('anyTime'), state.range), option('1', t('d1'), state.range), option('7', t('d7'), state.range), option('30', t('d30'), state.range), option('365', t('d365'), state.range)]);
      const convs = d?.conversations || [];
      const convSel = select('conversation', [option('', t('allConversations'), state.conversation), ...convs.map(c => option(c.id, `${c.id.slice(0, 8)} · ${c.label} (${c.count})`, state.conversation))]);
      const sourceSel = select('source', ['all', 'generated', 'uploaded', 'referenced'].map(k => option(k, t(k === 'all' ? 'allSources' : k), state.source)));
      const sortSel = select('sort', ['newest', 'oldest', 'name', 'size'].map(k => option(k, t(k), state.sort)));
      const fav = api.el('label', { class: `${P}-status` }, [
        api.el('input', { type: 'checkbox', checked: state.favorites ? true : null, on: { change: e => { state.favorites = e.target.checked; load(); } } }),
        ' ', t('favorites')
      ]);
      const refresh = api.el('button', { type: 'button', text: t('refresh'), on: { click: () => load({ refresh: true }) } });
      return api.el('div', { class: `${P}-bar` }, [search, typeSel, rangeSel, convSel, sourceSel, sortSel, fav, refresh]);
    }

    function thumb(item) {
      const box = api.el('div', { class: `${P}-thumb` });
      if (item.preview === 'image') box.append(api.el('img', { src: fileUrl(item.id), alt: '', loading: 'lazy', on: { error: () => box.replaceChildren(ICON.images) } }));
      else box.append(ICON[item.category] || '📁');
      return box;
    }

    function card(item) {
      const date = new Date(item.modified).toLocaleString(api.lang);
      return api.el('button', { type: 'button', class: `${P}-card`, title: item.path, on: { click: () => { state.viewing = item; draw(); } } }, [
        thumb(item),
        api.el('div', { class: `${P}-cap` }, [
          api.el('strong', {}, [item.favorite ? api.el('span', { class: `${P}-fav`, text: '★ ' }) : null, item.name]),
          api.el('small', { text: `${t(item.category)} · ${fmtSize(item.size)} · ${date}` }),
          api.el('small', { text: item.summary || (item.conversationId ? item.conversationId.slice(0, 8) : '') })
        ])
      ]);
    }

    function listView() {
      const d = state.data;
      const status = [];
      if (state.loading && !state.items.length) status.push(t('loading'));
      else status.push(t('count', { n: state.total }));
      if (state.error) status.push(t('failed', { e: state.error }));
      if (d?.unavailable) status.push(t('unavailable'));
      if (d?.truncated) status.push(t('truncated'));
      const nodes = [toolbar(), api.el('div', { class: `${P}-status`, text: status.join(' · ') })];
      if (!state.loading && !state.items.length && !state.error) nodes.push(api.el('p', { class: `${P}-note`, text: t('empty') }));
      nodes.push(api.el('div', { class: `${P}-grid` }, state.items.map(card)));
      if (state.items.length < state.total) nodes.push(api.el('button', { type: 'button', text: t('more'), on: { click: () => load({ append: true }) } }));
      return nodes;
    }

    function previewBody(item, body) {
      if (item.preview === 'image') body.append(api.el('img', { src: fileUrl(item.id), alt: item.name }));
      else if (item.preview === 'pdf') body.append(api.el('iframe', { class: `${P}-pdf`, src: fileUrl(item.id), title: item.name }));
      else if (item.preview === 'media') body.append(api.el(/^(mp3|wav|ogg|m4a)$/.test(item.extension) ? 'audio' : 'video', { src: fileUrl(item.id), controls: true }));
      else if (item.preview === 'text') {
        body.append(api.el('p', { class: `${P}-note`, text: t('loading') }));
        api.get(`/text?id=${encodeURIComponent(item.id)}`).then(res => {
          if (state.viewing?.id !== item.id) return;
          const isMd = /^(md|markdown)$/.test(item.extension);
          const pre = () => api.el('pre', { class: `${P}-pre`, text: res.text });
          const nodes = [];
          if (res.truncated) nodes.push(api.el('p', { class: `${P}-note`, text: t('textCut') }));
          nodes.push(isMd ? markdown(api, res.text) : pre());
          body.replaceChildren(...nodes);
        }).catch(err => {
          body.replaceChildren(api.el('p', { class: `${P}-note`, text: t('failed', { e: err.message }) }));
        });
      } else body.append(api.el('p', { class: `${P}-note`, text: item.size > 25 * 1024 * 1024 ? t('tooLarge') : t('noPreview') }));
    }

    function detailView(item) {
      const act = (label, fn) => api.el('button', { type: 'button', text: label, on: { click: fn } });
      const note = api.el('span', { class: `${P}-status` });
      const fail = err => { note.textContent = t('failed', { e: err.message }); };
      const favBtn = act(item.favorite ? t('unstar') : t('star'), () => {
        api.post('/favorite', { id: item.id, value: !item.favorite }).then(res => {
          item.favorite = res.favorite;
          favBtn.textContent = item.favorite ? t('unstar') : t('star');
          const hit = state.items.find(x => x.id === item.id);
          if (hit) hit.favorite = item.favorite;
        }).catch(fail);
      });
      const body = api.el('div', { class: `${P}-body` });
      previewBody(item, body);
      return [api.el('div', { class: `${P}-view` }, [
        api.el('header', {}, [
          act(t('back'), () => { state.viewing = null; draw(); }),
          api.el('strong', { text: item.name, title: item.path }),
          act(t('open'), () => api.post('/open', { id: item.id }).catch(fail)),
          act(t('reveal'), () => api.post('/reveal', { id: item.id }).catch(fail)),
          act(t('copy'), () => navigator.clipboard?.writeText(item.path).then(() => { note.textContent = t('copied'); }).catch(fail)),
          favBtn,
          note
        ]),
        item.summary ? api.el('p', { class: `${P}-summary`, text: item.summary }) : null,
        api.el('small', { class: `${P}-status`, text: `${item.path} · ${fmtSize(item.size)} · ${new Date(item.modified).toLocaleString(api.lang)}` }),
        body
      ])];
    }

    function draw() {
      if (!root.isConnected && host.isConnected === false) return;
      const active = document.activeElement;
      const hadSearch = active && active.type === 'search' && root.contains(active);
      const caret = hadSearch ? active.selectionStart : null;
      root.replaceChildren(...(state.viewing ? detailView(state.viewing) : listView()));
      if (hadSearch) {
        const input = root.querySelector('input[type=search]');
        input?.focus();
        if (input && caret !== null) input.setSelectionRange(caret, caret);
      }
    }

    if (state.data) draw();
    load();
  }

  window.PlusPanels.register(ID, render);
})();
