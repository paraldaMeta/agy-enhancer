// Adapted from L245T/antigravity-plugin common/project-presentation.js and common/renderer.js
// (0BSD, Copyright (c) 2026 Antigravity Plugin contributors).
globalThis.__ptmodPlus.define('project-icons', ctx => {
  const P = 'ptmod-plus-project-icons';
  const STYLED = 'data-ptmod-plus-project-icons';
  const ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;
  const PATHS = {
    folder: ['M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z'],
    terminal: ['M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z', 'm7 8 4 4-4 4', 'M13 16h4'],
    code: ['m8 6-6 6 6 6', 'm16 6 6 6-6 6', 'm14 3-4 18'],
    monitor: ['M3 3h18v13H3Z', 'M8 21h8', 'M12 16v5'],
    server: ['M3 3h18v7H3Z', 'M3 14h18v7H3Z', 'M6 6h.01', 'M6 17h.01', 'M10 6h8', 'M10 17h8'],
    chip: ['M6 6h12v12H6Z', 'M9 9h6v6H9Z', 'M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4'],
    cloud: ['M260-180q-82.92,0-141.46-57.61T60-378.15q0-73.38 47-130.54t119.92-67.61Q246.15-666 317.12-723T480-780q108.54,0 184.27,75.73T740-520v20h12.31q63.23,4.92 105.46,50.85T900-340q0,66.92-46.54,113.46T740-180H260Zm0-60H740q42,0 71-29t29-71t-29-71t-71-29H680v-80q0-83-58.5-141.5T480-720T338.5-661.5T280-520H260q-58,0-99,41t-41,99t41,99t99,41ZM480-480Z'],
    robot: ['M5 7h14v13H5Z', 'M12 3v4', 'M9 11h.01m6 0h.01', 'M9 16h6', 'M2 11v5m20-5v5'],
    settings: ['m9 3-1 3-3 1-2 4 2 2v3l3 2 1 3h6l1-3 3-2v-3l2-2-2-4-3-1-1-3Z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
    wrench: ['M14 3a6 6 0 0 0-6 8L3 16a3 3 0 0 0 5 5l5-5a6 6 0 0 0 8-6l-4 3-4-4 3-4Z'],
    briefcase: ['M3 7h18v14H3Z', 'M8 7V3h8v4', 'M3 12c5 3 13 3 18 0', 'M10 13v3h4v-3'],
    book: ['M3 3h7l2 2 2-2h7v17h-7l-2 2-2-2H3Z', 'M12 5v17'],
    notebook: ['M6 3h14v18H6Z', 'M3 6h5m-5 6h5m-5 6h5', 'M11 7h5m-5 4h5'],
    graduation: ['m2 9 10-6 10 6-10 6Z', 'M6 12v6c4 3 8 3 12 0v-6', 'M22 9v9'],
    pencil: ['m4 16 12-12 4 4L8 20l-5 1Z', 'm13 7 4 4'],
    pen: ['m4 20 3-11 10-6 4 4-6 10-11 3Z', 'm4 20 8-8', 'M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0'],
    music: ['M9 18V5l12-2v13', 'M9 5v5l12-2', 'M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0', 'M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
    film: ['M3 3h18v18H3Z', 'M7 3v18m10-18v18', 'M3 8h4m-4 8h4m10-8h4m-4 8h4'],
    atom: ['M22 12a10 4 0 1 1-20 0 10 4 0 0 1 20 0', 'M17 3c3 2 2 8-1 13s-7 7-9 5-2-8 1-13 7-7 9-5Z', 'M7 3c-3 2-2 8 1 13s7 7 9 5 2-8-1-13S9 1 7 3Z'],
    palette: ['M12 3a9 9 0 1 0 0 18c4 0 0-4 3-5h3c5-2 2-13-6-13Z', 'M7 8h.01m5-2h.01m5 3h.01M6 13h.01'],
    stethoscope: ['M3 3v5a5 5 0 0 0 10 0V3', 'M2 3h3m7 0h3', 'M8 13v3a5 5 0 0 0 10 0v-2', 'M21 11a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
    puzzle: ['M3 3h6a3 3 0 1 0 6 0h6v6a3 3 0 1 1 0 6v6h-6a3 3 0 1 0-6 0H3v-6a3 3 0 1 0 0-6Z'],
    leaf: ['M20 3C8 2 2 9 5 16c7 7 17-1 15-13Z', 'M4 21 15 10'],
    shopping: ['M4 7h16l1 14H3Z', 'M8 7V5a4 4 0 0 1 8 0v2'],
    chart: ['M4 21V10h4v11m2 0V3h4v18m2 0V7h4v14', 'M2 21h20'],
    money: ['M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0', 'M15 8h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9', 'M12 6v12'],
    dumbbell: ['m6 6-3 3 12 12 3-3Z', 'm8 4 12 12', 'm4 8 12 12', 'm12 9-3 3'],
    scales: ['M12 3v18', 'M6 21h12', 'M3 7h18', 'm6 7-4 8h8Zm12 0-4 8h8Z'],
    globe: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', 'M3 12h18', 'M12 3c5 5 5 13 0 18-5-5-5-13 0-18'],
    plane: ['m22 2-7 20-4-9-9-4Z', 'm11 13 5-5'],
    heart: ['M20 5c-3-3-7-1-8 1-1-2-5-4-8-1s-2 6 0 8l8 8 8-8c2-2 3-5 0-8Z'],
    paw: ['M8 13c-1 2-4 3-3 6s4 1 7 1 6 2 7-1-2-4-3-6-6-2-8 0Z', 'M5 9a2 3 0 1 1-4 0 2 3 0 0 1 4 0', 'M11 5a2 3 0 1 1-4 0 2 3 0 0 1 4 0', 'M17 5a2 3 0 1 1-4 0 2 3 0 0 1 4 0', 'M23 9a2 3 0 1 1-4 0 2 3 0 0 1 4 0'],
    flask: ['M9 3h6', 'M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3', 'M7 15h10'],
    brain: ['M12 5c-3-5-8-1-7 3-5 2-3 8 0 8-1 5 5 7 7 3 2 4 8 2 7-3 3 0 5-6 0-8 1-4-4-8-7-3Z', 'M12 5v14', 'M5 8l3 2m11-2-3 2M5 16l3-2m11 2-3-2'],
    flower: ['M12 9c-6-12-11-1-3 3-12 6-1 11 3 3 6 12 11 1 3-3 12-6 1-11-3-3Z', 'M12 15v7'],
    home: ['m3 10 9-8 9 8v11h-7v-7h-4v7H3Z'],
    camera: ['M3 7h5l2-3h4l2 3h5v14H3Z', 'M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0'],
    phone: ['M6 2h12v20H6Z', 'M10 18h4'],
    shield: ['m12 2 9 4v6c0 5-6 9-9 10-3-1-9-5-9-10V6Z', 'm8 12 3 3 5-6'],
    rocket: ['M8 16c0-7 5-12 13-13 0 8-5 13-12 13Z', 'm9 9-6 1-1 5 6-1m6 1-1 6 5-1 1-6', 'm3 21 3-3', 'M17 7h.01'],
    gamepad: ['M7 7h10q4 0 5 8 1 7-5 3H7q-6 4-5-3 1-8 5-8Z', 'M7 10v6m-3-3h6m6-2h.01m3 4h.01'],
    coffee: ['M3 3h14v12q0 4-7 4t-7-4Z', 'M17 4h3q3 5-3 8', 'M2 22h17'],
    bicycle: ['M10 17a4 4 0 1 1-8 0 4 4 0 0 1 8 0', 'M22 17a4 4 0 1 1-8 0 4 4 0 0 1 8 0', 'm6 17 5-9 7 9-4-13h3', 'M8 8h6'],
    lightbulb: ['M8 17c0-3-4-4-4-8a8 8 0 0 1 16 0c0 4-4 5-4 8Z', 'M8 20h8m-7 3h6'],
    flag: ['M4 22V3c6-5 10 5 16 0v11c-6 5-10-5-16 0'],
    tree: ['m12 2-7 9h3l-5 7h7v4h4v-4h7l-5-7h3Z'],
    mail: ['M3 4h18v16H3Z', 'm3 4 9 9 9-9'],
    star: ['m12 2 3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1Z']
  };
  const COLORS = ['#ebebeb', '#ff666a', '#ff914d', '#ffd647', '#41c878', '#329bff', '#b17afb', '#ff83c2'];
  const EMOJIS = ['📁', '💻', '🛠️', '⚙️', '🧪', '🔬', '🧠', '🤖', '💼', '📚', '🎓', '✏️', '🎨', '🎵', '🎬', '🎮', '🌱', '🌍', '✈️', '🏠', '💰', '📊', '⚖️', '🏋️', '❤️', '🩺', '🐾', '☕', '📷', '📱', '🛡️', '🚀', '💡', '⭐', '🍀', '🧩', '🗂️', '🏦', '📝', '🎯'];
  const T = {
    title: { 'zh-CN': '项目图标', 'zh-TW': '專案圖示', en: 'Project icon' },
    menu: { 'zh-CN': '更改图标…', 'zh-TW': '變更圖示…', en: 'Change icon…' },
    icons: { 'zh-CN': '图标', 'zh-TW': '圖示', en: 'Icons' },
    emoji: { 'zh-CN': 'Emoji', 'zh-TW': 'Emoji', en: 'Emoji' },
    reset: { 'zh-CN': '恢复默认', 'zh-TW': '恢復預設', en: 'Reset' },
    search: { 'zh-CN': '搜索图标', 'zh-TW': '搜尋圖示', en: 'Search icons' },
    noIcons: { 'zh-CN': '没有匹配的图标', 'zh-TW': '沒有符合的圖示', en: 'No icons found' },
    customEmoji: { 'zh-CN': '输入任意 emoji', 'zh-TW': '輸入任意 emoji', en: 'Type any emoji' },
    color: { 'zh-CN': '颜色', 'zh-TW': '顏色', en: 'Color' },
    customColor: { 'zh-CN': '自定义颜色', 'zh-TW': '自訂顏色', en: 'Custom color' },
    badHex: { 'zh-CN': '请输入 #41C878 这样的颜色。', 'zh-TW': '請輸入 #41C878 這樣的顏色。', en: 'Enter a color such as #41C878.' },
    cancel: { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
    save: { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
    saving: { 'zh-CN': '保存中…', 'zh-TW': '儲存中…', en: 'Saving…' },
    close: { 'zh-CN': '关闭', 'zh-TW': '關閉', en: 'Close' },
    failed: { 'zh-CN': '保存失败，请确认 Plus 侧车正在运行。', 'zh-TW': '儲存失敗，請確認 Plus 側車正在執行。', en: 'Could not save. Check that the Plus sidecar is running.' }
  };
  const t = key => ctx.t(T[key]);

  let config = { projects: {} };
  let options = ctx.options || {};
  let queued = false;
  let disposed = false;
  let editor = null;
  const touched = new Set();
  const menuHandlers = new Map();

  ctx.style(`
[${STYLED}]{position:relative!important}
[${STYLED}] > div > svg:first-child,
[${STYLED}][data-testid="project-header-icon"] > span:not(.${P}-glyph) > svg:first-child,
[${STYLED}] > svg:not(.${P}-svg){visibility:hidden!important}
.${P}-glyph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;font-size:16px;line-height:1;color:var(--muted-foreground,#aaa)}
.${P}-hover{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;flex-shrink:0;padding:0;border:0;border-radius:6px;background:transparent;color:var(--muted-foreground,#888);cursor:pointer}
.${P}-hover:hover,.${P}-hover:focus-visible{color:var(--foreground,#eee);background:color-mix(in srgb,var(--foreground,#888) 10%,transparent);outline:none}
[data-testid="project-header-container"]:is(:hover,:focus-within):has(.${P}-hover) [data-testid="project-header"]{padding-inline-end:86px!important}
[data-testid="project-header-container"]:is(:hover,:focus-within):has(.${P}-hover):has(.ptmod-plus-sidebar-tree-pin) [data-testid="project-header"]{padding-inline-end:112px!important}
.${P}-menu-item{display:flex;align-items:center;gap:8px;cursor:pointer}
.${P}-dialog{box-sizing:border-box;width:min(480px,calc(100vw - 40px));max-height:calc(100vh - 48px);overflow:auto;margin:auto;border:1px solid var(--border,#444);border-radius:16px;padding:18px;background:var(--popover,var(--card,#2b2b2b));color:var(--popover-foreground,var(--foreground,#eee));font:13px/1.4 system-ui,sans-serif;box-shadow:0 24px 80px #0006}
.${P}-dialog::backdrop{background:rgba(0,0,0,.36)}
.${P}-dialog *{box-sizing:border-box}
.${P}-dialog [hidden]{display:none!important}
.${P}-dialog button{font:inherit;color:inherit;border:0;cursor:pointer}
.${P}-head{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.${P}-preview{width:38px;height:38px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border-radius:10px;background:var(--secondary,#383838);font-size:20px}
.${P}-name{flex:1;min-width:0;font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.${P}-close{background:transparent;font-size:18px;border-radius:7px;padding:2px 8px;opacity:.65}
.${P}-close:hover{opacity:1;background:var(--secondary,#444)}
.${P}-toolbar{display:flex;align-items:center;gap:5px;margin-bottom:10px}
.${P}-tab,.${P}-reset{padding:4px 10px;border-radius:20px;background:transparent;font-size:12px;color:var(--muted-foreground,#aaa)}
.${P}-tab[aria-selected="true"]{background:var(--secondary,#444);color:var(--foreground,#eee)}
.${P}-reset{margin-left:auto;background:var(--secondary,#444)}
.${P}-input{display:block;width:100%;height:30px;padding:4px 9px;margin-bottom:10px;font:inherit;color:inherit;background:var(--background,#303030);border:1px solid var(--border,#555);border-radius:7px;outline:none}
.${P}-input:focus{border-color:var(--ring,#398bdb)}
.${P}-colors{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:4px 0 12px;padding:2px}
.${P}-swatch{width:22px;height:22px;border-radius:50%;padding:0}
.${P}-swatch[aria-pressed="true"]{box-shadow:0 0 0 2px var(--background,#222),0 0 0 4px currentColor}
.${P}-grid{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:4px;max-height:210px;overflow:auto;padding:2px}
.${P}-choice{display:flex;align-items:center;justify-content:center;min-height:32px;border-radius:8px;background:transparent;font-size:19px}
.${P}-choice:hover,.${P}-choice[aria-pressed="true"]{background:var(--secondary,#444)}
.${P}-empty{grid-column:1/-1;padding:18px;text-align:center;color:var(--muted-foreground,#aaa)}
.${P}-custom{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:12px;color:var(--muted-foreground,#aaa)}
.${P}-custom input[type=color]{width:28px;height:24px;padding:0;border:0;background:none;cursor:pointer}
.${P}-hex{width:84px;height:26px;margin:0;text-transform:uppercase;font-size:12px}
.${P}-status{min-height:17px;margin-top:10px;font-size:12px;color:var(--destructive,#ff777c)}
.${P}-footer{display:flex;justify-content:flex-end;gap:10px;margin-top:12px}
.${P}-cancel{padding:6px 12px;border-radius:8px;background:transparent;color:var(--muted-foreground,#aaa)}
.${P}-save{min-width:68px;padding:6px 16px;border-radius:8px;background:var(--primary,#eee);color:var(--primary-foreground,#222);font-weight:600}
.${P}-save:disabled{opacity:.5;cursor:wait}
.${P}-dialog button:focus-visible{outline:2px solid var(--ring,#398bdb);outline-offset:2px}
`);

  function svg(name, size = 18) {
    const cloud = name === 'cloud';
    const node = ctx.el('svg:svg', {
      class: `${P}-svg`,
      viewBox: cloud ? '0 -960 960 960' : '0 0 24 24',
      width: size,
      height: size,
      fill: cloud ? 'currentColor' : 'none',
      stroke: cloud ? 'none' : 'currentColor',
      'stroke-width': '1.7',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    });
    for (const d of PATHS[name] || PATHS.folder) node.append(ctx.el('svg:path', { d }));
    return node;
  }

  const visual = (value, size) => value.kind === 'emoji' ? document.createTextNode(value.emoji) : svg(value.icon, size);
  const foreign = node => !!node?.closest?.('[data-agy-powertools-root],[data-ptmod-plus]');

  // Never fall back to a display label: two projects may share one.
  function projectFrom(element) {
    const section = element?.closest?.('[data-sidebar-section-drop-id]');
    if (section) {
      const headers = section.querySelectorAll('[data-testid="project-header"]');
      const id = section.getAttribute('data-sidebar-section-drop-id');
      if (headers.length === 1 && ID_RE.test(id || '')) {
        const header = headers[0];
        return { id, name: (header.getAttribute('data-project-label') || header.textContent || '').trim(), header, section };
      }
    }
    let node = element;
    for (let i = 0; node && i < 8; i++, node = node.parentElement) {
      const header = node.matches?.('[data-testid="project-header"]') ? node : node.querySelector?.('[data-testid="project-header"]');
      const link = node.querySelector?.('a[href*="section="],a[href*="project="]');
      if (!header || !link || node.querySelectorAll('[data-testid="project-header"]').length > 1) continue;
      let url;
      try { url = new URL(link.getAttribute('href'), location.origin); } catch { continue; }
      if (url.origin !== location.origin) continue;
      const id = url.searchParams.get('project') || url.searchParams.get('section');
      if (!id || !ID_RE.test(id)) continue;
      return { id, name: (header.getAttribute('data-project-label') || header.textContent || '').trim(), header, section: node };
    }
    return null;
  }

  function decorate(holder, value) {
    let glyph = holder.querySelector(`:scope > .${P}-glyph`);
    if (!value) {
      glyph?.remove();
      holder.removeAttribute(STYLED);
      touched.delete(holder);
      return;
    }
    const sig = JSON.stringify(value);
    if (glyph && holder.getAttribute(STYLED) === sig) return;
    if (!glyph) {
      glyph = ctx.mark(ctx.el('span', { class: `${P}-glyph`, 'aria-hidden': 'true' }));
      holder.append(glyph);
    }
    glyph.replaceChildren(visual(value, 17));
    glyph.style.color = value.color || '';
    holder.setAttribute(STYLED, sig);
    touched.add(holder);
  }

  function hoverButton(project) {
    const container = project.header.closest('[data-testid="project-header-container"]') || project.section || project.header.parentElement;
    const actions = container?.querySelector('[data-testid="project-header-actions"]');
    const existing = container?.querySelector(`.${P}-hover`);
    if (options.hoverButton === false || !actions || foreign(actions)) {
      existing?.remove();
      return;
    }
    if (existing?.dataset.project === project.id && existing.parentElement === actions) return;
    existing?.remove();
    const label = t('title');
    const btn = ctx.mark(ctx.el('button', {
      type: 'button',
      class: `${P}-hover`,
      title: label,
      'aria-label': label,
      'data-no-drag': '',
      dataset: { project: project.id },
      on: {
        pointerdown: e => e.stopPropagation(),
        click: e => {
          e.preventDefault();
          e.stopPropagation();
          const current = projectFrom(btn) || project;
          openEditor(current, btn);
        }
      }
    }, [svg('palette', 15)]));
    actions.prepend(btn);
  }

  function applyHeaders() {
    for (const header of document.querySelectorAll('[data-testid="project-header"]')) {
      if (foreign(header)) continue;
      const project = projectFrom(header);
      if (!project) continue;
      const holder = header.querySelector('[data-testid="project-header-icon"]') || header.querySelector('div[class~="w-6"][class~="h-6"]');
      if (holder) decorate(holder, config.projects?.[project.id] || null);
      hoverButton(project);
    }
    for (const holder of [...touched]) {
      if (!holder.isConnected) touched.delete(holder);
    }
  }

  function menuProject(menu) {
    for (const id of (menu.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)) {
      const trigger = document.getElementById(id);
      if (trigger?.matches('button[aria-haspopup="menu"]')) {
        const project = projectFrom(trigger);
        if (project) return { ...project, trigger };
      }
    }
    return null;
  }

  function closeMenu(menu, trigger) {
    if (trigger?.getAttribute('aria-expanded') === 'true') trigger.click();
    else menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  function applyMenus() {
    for (const [menu, handler] of menuHandlers) {
      if (!menu.isConnected) {
        menu.removeEventListener('keydown', handler, true);
        menuHandlers.delete(menu);
      }
    }
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      const existing = menu.querySelector(`:scope > .${P}-menu-item`);
      if (options.menuItem === false || foreign(menu)) {
        existing?.remove();
        continue;
      }
      const reference = menu.querySelector('[data-testid="group-header-settings-item"],[data-testid="group-header-copy-item"]');
      if (!reference) continue;
      const project = menuProject(menu);
      if (!project) continue;
      if (existing?.dataset.project === project.id) continue;
      existing?.remove();
      const item = ctx.mark(ctx.el('div', {
        role: 'menuitem',
        tabindex: '-1',
        dataset: { project: project.id },
        on: {
          pointerdown: e => e.stopPropagation(),
          pointerenter: () => item.setAttribute('data-highlighted', ''),
          pointerleave: () => item.removeAttribute('data-highlighted'),
          click: e => {
            e.preventDefault();
            e.stopPropagation();
            closeMenu(menu, project.trigger);
            openEditor(project, project.trigger);
          },
          keydown: e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.stopImmediatePropagation();
            item.click();
          }
        }
      }, [svg('palette', 16), ctx.el('span', { class: 'ptmod-plus-project-icons-menu-label', text: t('menu') })]));
      item.className = reference.className;
      item.classList.add(`${P}-menu-item`);
      menu.prepend(item);
      if (!menuHandlers.has(menu)) {
        const handler = e => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || e.target.closest?.('[role="menu"]') !== menu) return;
          const items = [...menu.querySelectorAll(':scope > [role="menuitem"]')].filter(x => !x.hasAttribute('data-disabled'));
          if (!items.length) return;
          let index = items.indexOf(document.activeElement);
          if (e.key === 'Home') index = 0;
          else if (e.key === 'End') index = items.length - 1;
          else index = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          e.preventDefault();
          e.stopImmediatePropagation();
          items[index].focus();
        };
        menu.addEventListener('keydown', handler, true);
        menuHandlers.set(menu, handler);
      }
    }
  }

  function apply() {
    if (disposed) return;
    applyHeaders();
    applyMenus();
  }

  function schedule() {
    if (queued || disposed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      apply();
    });
  }

  function openEditor(project, returnFocus) {
    if (editor) {
      editor.focus();
      return;
    }
    const saved = config.projects?.[project.id];
    let draft = { kind: 'icon', icon: 'folder', emoji: '📁', color: null, ...(saved || {}) };
    let reset = false;
    let tab = draft.kind === 'emoji' ? 'emoji' : 'icon';
    let query = '';

    const dialog = ctx.root('editor', { tag: 'dialog' });
    dialog.classList.add(`${P}-dialog`);
    dialog.setAttribute('aria-label', t('title'));
    editor = dialog;

    const preview = ctx.el('div', { class: `${P}-preview`, 'aria-hidden': 'true' });
    const close = ctx.el('button', { type: 'button', class: `${P}-close`, 'aria-label': t('close'), text: '×' });
    const iconTab = ctx.el('button', { type: 'button', role: 'tab', class: `${P}-tab`, text: t('icons') });
    const emojiTab = ctx.el('button', { type: 'button', role: 'tab', class: `${P}-tab`, text: t('emoji') });
    const resetBtn = ctx.el('button', { type: 'button', class: `${P}-reset`, text: t('reset') });
    const search = ctx.el('input', { type: 'search', class: `${P}-input`, placeholder: t('search'), 'aria-label': t('search'), autocomplete: 'off' });
    const emojiInput = ctx.el('input', { type: 'text', class: `${P}-input`, placeholder: t('customEmoji'), 'aria-label': t('customEmoji'), maxlength: '16', autocomplete: 'off' });
    const colorRow = ctx.el('div', { class: `${P}-colors`, role: 'group', 'aria-label': t('color') });
    const grid = ctx.el('div', { class: `${P}-grid` });
    const custom = ctx.el('input', { type: 'color', 'aria-label': t('customColor') });
    const hex = ctx.el('input', { type: 'text', class: `${P}-input ${P}-hex`, 'aria-label': t('customColor'), maxlength: '7', placeholder: '#41C878' });
    const status = ctx.el('div', { class: `${P}-status`, role: 'status', 'aria-live': 'polite' });
    const cancel = ctx.el('button', { type: 'button', class: `${P}-cancel`, text: t('cancel') });
    const save = ctx.el('button', { type: 'button', class: `${P}-save`, text: t('save') });

    const swatches = COLORS.map(color => {
      const b = ctx.el('button', { type: 'button', class: `${P}-swatch`, 'aria-label': `${t('color')} ${color}`, style: { background: color, color } });
      b.addEventListener('click', () => { draft.color = color; reset = false; paint(); });
      colorRow.append(b);
      return [b, color];
    });

    dialog.append(
      ctx.el('div', { class: `${P}-head` }, [preview, ctx.el('span', { class: `${P}-name`, text: project.name || project.id, title: project.name || project.id }), close]),
      ctx.el('div', { class: `${P}-toolbar`, role: 'tablist' }, [iconTab, emojiTab, resetBtn]),
      search,
      emojiInput,
      colorRow,
      grid,
      ctx.el('div', { class: `${P}-custom` }, [ctx.el('span', { text: t('customColor') }), custom, hex]),
      status,
      ctx.el('div', { class: `${P}-footer` }, [cancel, save])
    );

    function choice(label, pressed, content, pick) {
      const b = ctx.el('button', { type: 'button', class: `${P}-choice`, title: label, 'aria-label': label, 'aria-pressed': String(pressed) }, [content]);
      b.addEventListener('click', pick);
      return b;
    }

    function paint() {
      preview.replaceChildren(visual(draft, 20));
      preview.style.color = draft.color || '';
      iconTab.setAttribute('aria-selected', String(tab === 'icon'));
      emojiTab.setAttribute('aria-selected', String(tab === 'emoji'));
      for (const [b, c] of swatches) b.setAttribute('aria-pressed', String(c === draft.color));
      custom.value = draft.color || '#41c878';
      if (document.activeElement !== hex) hex.value = draft.color || '';
      search.hidden = tab !== 'icon';
      emojiInput.hidden = tab !== 'emoji';
      grid.style.color = draft.color || '';
      grid.replaceChildren();
      if (tab === 'icon') {
        const q = query.trim().toLowerCase();
        const names = Object.keys(PATHS).filter(n => !q || n.includes(q));
        for (const name of names) {
          grid.append(choice(name, draft.kind === 'icon' && draft.icon === name, svg(name, 20), () => {
            draft = { ...draft, kind: 'icon', icon: name };
            reset = false;
            paint();
          }));
        }
        if (!names.length) grid.append(ctx.el('div', { class: `${P}-empty`, text: t('noIcons') }));
      } else {
        for (const emoji of EMOJIS) {
          grid.append(choice(emoji, draft.kind === 'emoji' && draft.emoji === emoji, document.createTextNode(emoji), () => {
            draft = { ...draft, kind: 'emoji', emoji };
            emojiInput.value = emoji;
            reset = false;
            paint();
          }));
        }
      }
    }

    function finish() {
      if (editor !== dialog) return;
      editor = null;
      try { dialog.close?.(); } catch {}
      dialog.remove();
      if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
    }
    const dismiss = () => { if (!save.disabled) finish(); };

    close.addEventListener('click', dismiss);
    cancel.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
    dialog.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    });
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (r.width && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dismiss();
    });
    iconTab.addEventListener('click', () => { tab = 'icon'; paint(); search.focus(); });
    emojiTab.addEventListener('click', () => { tab = 'emoji'; paint(); emojiInput.focus(); });
    resetBtn.addEventListener('click', () => {
      draft = { kind: 'icon', icon: 'folder', emoji: '📁', color: null };
      reset = true;
      query = '';
      search.value = '';
      emojiInput.value = '';
      paint();
    });
    search.addEventListener('input', () => { query = search.value; paint(); });
    emojiInput.addEventListener('input', () => {
      const value = emojiInput.value.trim();
      if (value && !/[\u0000-\u001f\u007f]/.test(value)) {
        draft = { ...draft, kind: 'emoji', emoji: value };
        reset = false;
        paint();
      }
    });
    custom.addEventListener('input', () => { draft.color = custom.value.toLowerCase(); reset = false; paint(); });
    hex.addEventListener('input', () => {
      if (/^#[\da-f]{6}$/i.test(hex.value)) {
        hex.removeAttribute('aria-invalid');
        draft.color = hex.value.toLowerCase();
        reset = false;
        paint();
      } else if (hex.value) hex.setAttribute('aria-invalid', 'true');
      else hex.removeAttribute('aria-invalid');
    });
    hex.addEventListener('blur', () => { hex.value = draft.color || ''; hex.removeAttribute('aria-invalid'); });
    save.addEventListener('click', async () => {
      if (hex.getAttribute('aria-invalid') === 'true') {
        status.textContent = t('badHex');
        hex.focus();
        return;
      }
      save.disabled = true;
      save.textContent = t('saving');
      status.textContent = '';
      const style = reset ? null : { kind: draft.kind, icon: draft.icon, emoji: draft.emoji, color: draft.color || null };
      try {
        const next = await ctx.call('set', { projectId: project.id, style });
        if (disposed) return;
        if (next?.projects) config = next;
        schedule();
        save.disabled = false;
        finish();
      } catch {
        if (disposed) return;
        status.textContent = t('failed');
        save.disabled = false;
        save.textContent = t('save');
      }
    });

    paint();
    if (typeof dialog.showModal === 'function') {
      try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
    } else dialog.setAttribute('open', '');
    (tab === 'icon' ? search : emojiInput).focus();
  }

  const watched = '[data-sidebar-section-drop-id],[data-testid="project-header"],[data-testid="project-header-icon"],[data-testid="project-header-actions"],[data-testid="project-header-container"],[role="menu"]';
  const ownNode = node => node.nodeType === 1 && node.hasAttribute('data-ptmod-plus');
  ctx.observe(document.body, records => {
    const relevant = records.some(r => {
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!target) return false;
      if (r.type === 'attributes') return r.attributeName !== STYLED;
      const changed = [...r.addedNodes, ...r.removedNodes];
      if (changed.length && changed.every(ownNode)) return false;
      return !!target.closest(watched) || changed.some(n => n.nodeType === 1 && (n.matches(watched) || n.querySelector(watched)));
    });
    if (relevant) schedule();
  }, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-sidebar-section-drop-id', 'data-project-label', 'aria-labelledby', 'data-open', 'href'] });
  ctx.on(window, 'popstate', schedule);

  ctx.onOptions(next => {
    options = next || {};
    schedule();
  });
  ctx.onEvent('changed', next => {
    if (next?.projects) {
      config = next;
      schedule();
    }
  });
  ctx.call('get').then(next => {
    if (disposed || !next?.projects) return;
    config = next;
    schedule();
  }).catch(() => {});

  ctx.cleanup(() => {
    disposed = true;
    for (const [menu, handler] of menuHandlers) menu.removeEventListener('keydown', handler, true);
    menuHandlers.clear();
    if (editor) {
      try { editor.close?.(); } catch {}
      editor = null;
    }
    for (const holder of touched) holder.removeAttribute(STYLED);
    touched.clear();
    document.querySelectorAll('[data-ptmod-plus="project-icons"]').forEach(n => n.remove());
  });

  apply();
});
