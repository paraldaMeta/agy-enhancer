window.PlusPanels.register('im-remote', (host, api) => {
  const S = {
    feishu: { 'zh-CN': '飞书 / Lark', 'zh-TW': '飛書 / Lark', en: 'Feishu / Lark' },
    wecom: { 'zh-CN': '企业微信', 'zh-TW': '企業微信', en: 'WeCom' },
    onboard: { 'zh-CN': '扫码创建机器人', 'zh-TW': '掃碼建立機器人', en: 'Create a bot by scanning' },
    onboardHint: { 'zh-CN': '用手机扫码后会自动创建一个只属于你的机器人，凭据保存在本机（权限 0600），不会上传。', 'zh-TW': '用手機掃碼後會自動建立一個只屬於你的機器人，憑證儲存在本機（權限 0600），不會上傳。', en: 'Scanning with your phone creates a bot that belongs to you. Credentials stay on this machine (mode 0600).' },
    qrFeishu: { 'zh-CN': '飞书扫码', 'zh-TW': '飛書掃碼', en: 'Feishu QR' },
    qrLark: { 'zh-CN': 'Lark 扫码', 'zh-TW': 'Lark 掃碼', en: 'Lark QR' },
    qrWecom: { 'zh-CN': '企业微信扫码', 'zh-TW': '企業微信掃碼', en: 'WeCom QR' },
    cancel: { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
    qr_loading: { 'zh-CN': '正在申请二维码…', 'zh-TW': '正在申請 QR 碼…', en: 'Requesting QR code…' },
    qr_waiting: { 'zh-CN': '请用手机 App「扫一扫」扫描并确认（{s} 秒内有效）', 'zh-TW': '請用手機 App「掃一掃」掃描並確認（{s} 秒內有效）', en: 'Scan with the mobile app and confirm (valid for {s}s)' },
    qr_successOwner: { 'zh-CN': '✅ 机器人已创建，并已绑定扫码的账号为机主。扫下方二维码打开机器人聊天。', 'zh-TW': '✅ 機器人已建立，並已綁定掃碼的帳號為機主。掃下方 QR 碼開啟機器人聊天。', en: '✅ Bot created and the scanning account is bound as owner. Scan below to open the bot chat.' },
    qr_successClaim: { 'zh-CN': '✅ 机器人已创建。请在 5 分钟内私聊机器人发任意一条消息完成认主。', 'zh-TW': '✅ 機器人已建立。請在 5 分鐘內私訊機器人任意一則訊息完成認主。', en: '✅ Bot created. Send it any direct message within 5 minutes to claim it.' },
    qr_expired: { 'zh-CN': '二维码已过期，请重新开始。', 'zh-TW': 'QR 碼已過期，請重新開始。', en: 'QR code expired; start again.' },
    qr_denied: { 'zh-CN': '手机端取消了授权。', 'zh-TW': '手機端取消了授權。', en: 'Authorization was cancelled on the phone.' },
    qr_error: { 'zh-CN': '获取二维码失败：{e}', 'zh-TW': '取得 QR 碼失敗：{e}', en: 'QR onboarding failed: {e}' },
    openPage: { 'zh-CN': '在浏览器打开二维码页', 'zh-TW': '在瀏覽器開啟 QR 碼頁', en: 'Open QR page in browser' },
    state: { 'zh-CN': '连接', 'zh-TW': '連線', en: 'Connection' },
    st_connected: { 'zh-CN': '已连接', 'zh-TW': '已連線', en: 'Connected' },
    st_connecting: { 'zh-CN': '连接中', 'zh-TW': '連線中', en: 'Connecting' },
    st_reconnecting: { 'zh-CN': '重连中', 'zh-TW': '重新連線中', en: 'Reconnecting' },
    st_disconnected: { 'zh-CN': '未连接', 'zh-TW': '未連線', en: 'Disconnected' },
    st_error: { 'zh-CN': '错误', 'zh-TW': '錯誤', en: 'Error' },
    notConfigured: { 'zh-CN': '未配置', 'zh-TW': '未設定', en: 'Not configured' },
    disabledOpt: { 'zh-CN': '已在模块选项中关闭', 'zh-TW': '已在模組選項中關閉', en: 'Turned off in module options' },
    owners: { 'zh-CN': '已绑定机主', 'zh-TW': '已綁定機主', en: 'Bound owners' },
    noOwners: { 'zh-CN': '尚未绑定。生成配对码后私聊机器人发送。', 'zh-TW': '尚未綁定。產生配對碼後私訊機器人傳送。', en: 'None yet. Generate a pairing code and send it to the bot in a direct chat.' },
    claimWindow: { 'zh-CN': '认主窗口剩余 {s} 秒：第一个私聊机器人的人将成为机主', 'zh-TW': '認主視窗剩餘 {s} 秒：第一個私訊機器人的人將成為機主', en: 'Claim window {s}s left: the first person to message the bot becomes owner' },
    remove: { 'zh-CN': '解绑', 'zh-TW': '解除綁定', en: 'Unbind' },
    pinned: { 'zh-CN': '后台锁定对话', 'zh-TW': '背景鎖定對話', en: 'Pinned conversation' },
    follow: { 'zh-CN': '跟随桌面', 'zh-TW': '跟隨桌面', en: 'Following desktop' },
    unpin: { 'zh-CN': '取消锁定', 'zh-TW': '取消鎖定', en: 'Unpin' },
    botChat: { 'zh-CN': '打开机器人聊天', 'zh-TW': '開啟機器人聊天', en: 'Open bot chat' },
    creds: { 'zh-CN': '手动填写凭据', 'zh-TW': '手動填寫憑證', en: 'Enter credentials manually' },
    keep: { 'zh-CN': '留空则保持不变（当前 {m}）', 'zh-TW': '留空則保持不變（目前 {m}）', en: 'Leave blank to keep ({m})' },
    domain: { 'zh-CN': '域名', 'zh-TW': '網域', en: 'Domain' },
    save: { 'zh-CN': '保存并连接', 'zh-TW': '儲存並連線', en: 'Save & connect' },
    reconnect: { 'zh-CN': '重连', 'zh-TW': '重新連線', en: 'Reconnect' },
    clear: { 'zh-CN': '清除凭据和绑定', 'zh-TW': '清除憑證和綁定', en: 'Clear credentials & owners' },
    confirmClear: { 'zh-CN': '确定清除该平台的凭据和所有绑定？', 'zh-TW': '確定清除該平台的憑證和所有綁定？', en: 'Clear this platform’s credentials and all owners?' },
    pairing: { 'zh-CN': '配对码', 'zh-TW': '配對碼', en: 'Pairing code' },
    pairBtn: { 'zh-CN': '生成 6 位配对码', 'zh-TW': '產生 6 位配對碼', en: 'Generate 6-digit code' },
    pairHint: { 'zh-CN': '私聊机器人发送这 6 位数字（{s} 秒内有效，错 5 次作废）', 'zh-TW': '私訊機器人傳送這 6 位數字（{s} 秒內有效，錯 5 次作廢）', en: 'Send these 6 digits to the bot in a direct chat (valid {s}s, 5 wrong tries revoke it)' },
    test: { 'zh-CN': '发送测试消息', 'zh-TW': '傳送測試訊息', en: 'Send test message' },
    testOk: { 'zh-CN': '{p}：已发送', 'zh-TW': '{p}：已傳送', en: '{p}: sent' },
    testFail: { 'zh-CN': '{p}：失败（{e}）', 'zh-TW': '{p}：失敗（{e}）', en: '{p}: failed ({e})' },
    delivery: { 'zh-CN': '投递方式', 'zh-TW': '投遞方式', en: 'Delivery' },
    agentapiYes: { 'zh-CN': '检测到官方 agentapi：远程消息以你的身份出现在对话里，锁定对话时桌面不动', 'zh-TW': '偵測到官方 agentapi：遠端訊息以你的身分出現在對話裡，鎖定對話時桌面不動', en: 'Official agentapi found: remote messages appear as your own; pinned chats are delivered without touching the desktop' },
    agentapiNo: { 'zh-CN': '未检测到 agentapi：通过桌面输入框投递（锁定对话时会切换桌面）', 'zh-TW': '未偵測到 agentapi：透過桌面輸入框投遞（鎖定對話時會切換桌面）', en: 'agentapi not found: messages are typed into the desktop composer (pinning switches the desktop)' },
    lsYes: { 'zh-CN': '本地对话服务可用（对话列表、后台新建、完成通知）', 'zh-TW': '本機對話服務可用（對話列表、背景新建、完成通知）', en: 'Local conversation service available (lists, background new chats, finish notices)' },
    lsNo: { 'zh-CN': '本地对话服务不可用，对话列表只取侧栏', 'zh-TW': '本機對話服務不可用，對話列表只取側欄', en: 'Local conversation service unavailable; lists come from the sidebar only' },
    logs: { 'zh-CN': '最近事件', 'zh-TW': '最近事件', en: 'Recent events' },
    commands: { 'zh-CN': '手机端可用指令：文字消息、/projects、/list、/use、/new、/open、/status、/shot、/shot full、/help。不会执行任何命令行。', 'zh-TW': '手機端可用指令：文字訊息、/projects、/list、/use、/new、/open、/status、/shot、/shot full、/help。不會執行任何命令列。', en: 'Phone commands: plain text, /projects, /list, /use, /new, /open, /status, /shot, /shot full, /help. No shell commands are ever run.' }
  };
  const t = (key, vars = {}) => api.t(S[key] || { en: key }).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
  const el = api.el;
  const root = el('div', { class: 'ptmod-plus-im-remote-panel' });
  host.append(root);
  let snap = null;
  let busy = false;
  let note = '';

  const act = async (path, body) => {
    if (busy) return;
    busy = true;
    try {
      snap = await api.post(path, body);
      note = '';
    } catch (err) {
      note = String(err?.message || err);
    } finally {
      busy = false;
    }
    render();
  };

  const field = (label, input) => [el('label', { text: label }), input];
  const input = (name, { type = 'text', value = '', placeholder = '' } = {}) => el('input', { type, name, value, placeholder, autocomplete: 'off', spellcheck: 'false' });

  function qrCard() {
    const q = snap.qr;
    const card = el('div', { class: 'card' }, [
      el('h3', { text: t('onboard') }),
      el('p', { class: 'muted', text: t('onboardHint') }),
      el('div', { class: 'row', style: 'margin-top:8px;flex-wrap:wrap' }, [
        el('button', { type: 'button', class: 'primary', text: t('qrFeishu'), on: { click: () => act('/qr/start', { platform: 'feishu', domain: 'feishu' }) } }),
        el('button', { type: 'button', text: t('qrLark'), on: { click: () => act('/qr/start', { platform: 'feishu', domain: 'lark' }) } }),
        el('button', { type: 'button', class: 'primary', text: t('qrWecom'), on: { click: () => act('/qr/start', { platform: 'wecom' }) } })
      ])
    ]);
    if (!q) return card;
    const msg = q.status === 'waiting' ? t('qr_waiting', { s: q.expiresInSec })
      : q.status === 'success' ? t(q.ownerBound ? 'qr_successOwner' : 'qr_successClaim')
      : q.status === 'error' ? t('qr_error', { e: q.error || '' })
      : t(`qr_${q.status}`);
    const box = el('div', { style: 'margin-top:10px' }, [el('p', { text: `${t(q.platform)} · ${msg}` })]);
    if (q.status === 'waiting' && q.qrImage) box.append(el('img', { src: q.qrImage, width: '196', height: '196', alt: 'QR' }));
    if (q.status === 'waiting' && q.pageUrl) box.append(el('p', {}, [el('a', { href: q.pageUrl, target: '_blank', rel: 'noreferrer', text: t('openPage') })]));
    if (q.status === 'success' && q.botLinkImage) box.append(el('img', { src: q.botLinkImage, width: '160', height: '160', alt: 'QR' }));
    if (q.status === 'loading' || q.status === 'waiting') box.append(el('button', { type: 'button', text: t('cancel'), on: { click: () => act('/qr/cancel', {}) } }));
    card.append(box);
    return card;
  }

  function platformCard(p) {
    const s = snap[p];
    const stateText = !s.enabled ? t('disabledOpt') : !s.configured ? t('notConfigured') : t(`st_${s.state}`);
    const card = el('div', { class: 'card' }, [
      el('h3', {}, [
        el('span', { class: 'grow', text: t(p) }),
        el('span', { class: s.state === 'connected' ? 'tag on' : s.state === 'error' ? 'tag blocked' : 'tag', text: stateText })
      ])
    ]);
    if (s.lastError && s.state !== 'connected') card.append(el('p', { class: 'muted', text: `⚠ ${s.lastError}` }));
    if (p === 'feishu' && s.appId) card.append(el('p', { class: 'muted', text: `App ID ${s.appId} · ${s.domain === 'lark' ? 'Lark' : 'Feishu'} · Secret ${s.secretMask || '—'}` }));
    if (p === 'wecom' && s.botId) card.append(el('p', { class: 'muted', text: `Bot ID ${s.botId} · Secret ${s.secretMask || '—'}` }));
    if (p === 'feishu' && s.botLink) card.append(el('p', {}, [el('a', { href: s.botLink, target: '_blank', rel: 'noreferrer', text: t('botChat') })]));

    const owners = el('div', { style: 'margin-top:8px' }, [el('strong', { text: t('owners') })]);
    if (!s.owners.length) owners.append(el('p', { class: 'muted', text: t('noOwners') }));
    s.owners.forEach((o, i) => owners.append(el('div', { class: 'row' }, [
      el('code', { class: 'grow', text: o }),
      el('button', { type: 'button', text: t('remove'), on: { click: () => act('/owners/remove', { platform: p, index: i }) } })
    ])));
    if (s.autoClaimSec > 0) owners.append(el('p', { class: 'muted', text: t('claimWindow', { s: s.autoClaimSec }) }));
    card.append(owners);

    card.append(el('div', { class: 'row', style: 'margin-top:8px' }, [
      el('span', { class: 'grow muted', text: `${t('pinned')}: ${s.pinnedConvId ? s.pinnedConvId.slice(0, 8) : t('follow')}` }),
      s.pinnedConvId ? el('button', { type: 'button', text: t('unpin'), on: { click: () => act('/unpin', { platform: p }) } }) : null
    ]));

    const form = el('form', { class: 'options' });
    if (p === 'feishu') {
      const dom = el('select', { name: 'domain' }, [
        el('option', { value: 'feishu', text: 'Feishu (open.feishu.cn)', selected: s.domain !== 'lark' ? true : null }),
        el('option', { value: 'lark', text: 'Lark (open.larksuite.com)', selected: s.domain === 'lark' ? true : null })
      ]);
      form.append(
        ...field('App ID', input('appId', { value: s.appId || '', placeholder: 'cli_…' })),
        ...field('App Secret', input('appSecret', { type: 'password', placeholder: s.secretMask ? t('keep', { m: s.secretMask }) : '' })),
        ...field(t('domain'), dom),
        ...field('Verification Token', input('verificationToken', { type: 'password', placeholder: s.hasVerificationToken ? t('keep', { m: '••••' }) : '' })),
        ...field('Encrypt Key', input('encryptKey', { type: 'password', placeholder: s.hasEncryptKey ? t('keep', { m: '••••' }) : '' }))
      );
    } else {
      form.append(
        ...field('Bot ID', input('botId', { value: s.botId || '' })),
        ...field('Secret', input('secret', { type: 'password', placeholder: s.secretMask ? t('keep', { m: s.secretMask }) : '' }))
      );
    }
    form.append(el('span'), el('div', { class: 'row' }, [el('button', { type: 'submit', class: 'primary', text: t('save') })]));
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const body = { platform: p };
      for (const [k, v] of new FormData(form).entries()) body[k] = String(v);
      void act('/creds', body);
    });
    card.append(el('details', { style: 'margin-top:8px' }, [el('summary', { text: t('creds') }), form]));

    card.append(el('div', { class: 'row', style: 'margin-top:8px' }, [
      el('button', { type: 'button', text: t('reconnect'), on: { click: () => act('/reconnect', { platform: p }) } }),
      el('button', { type: 'button', text: t('test'), on: { click: () => act('/test', { platform: p }) } }),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', text: t('clear'), on: { click: () => { if (window.confirm(t('confirmClear'))) void act('/clear', { platform: p }); } } })
    ]));
    return card;
  }

  function pairCard() {
    const card = el('div', { class: 'card' }, [
      el('h3', {}, [el('span', { class: 'grow', text: t('pairing') }), el('button', { type: 'button', text: t('pairBtn'), on: { click: () => act('/pair', {}) } })])
    ]);
    if (snap.pairing) {
      card.append(el('p', {}, [
        el('strong', { style: 'font-size:18px;letter-spacing:3px', text: snap.pairing.code }),
        ' ',
        el('span', { class: 'muted', text: t('pairHint', { s: snap.pairing.expiresInSec }) })
      ]));
    }
    card.append(el('p', { class: 'muted', text: t('commands') }));
    return card;
  }

  function deliveryCard() {
    const d = snap.delivery;
    const card = el('div', { class: 'card' }, [
      el('h3', { text: t('delivery') }),
      el('p', { class: 'muted', text: d.agentapi && d.mode !== 'composer' ? t('agentapiYes') : t('agentapiNo') }),
      el('p', { class: 'muted', text: d.localService ? t('lsYes') : t('lsNo') })
    ]);
    if (snap.logs?.length) {
      card.append(el('h3', { style: 'margin-top:10px', text: t('logs') }));
      card.append(el('table', {}, [el('tbody', {}, snap.logs.map(l => el('tr', {}, [
        el('td', { class: 'muted', text: new Date(l.at).toLocaleTimeString() }),
        el('td', { text: l.platform }),
        el('td', { text: l.msg })
      ])))]));
    }
    return card;
  }

  function render() {
    if (!snap) {
      root.replaceChildren(el('p', { class: 'muted', text: note || '…' }));
      return;
    }
    const kids = [];
    if (note) kids.push(el('div', { class: 'finding high', text: note }));
    if (snap.results) {
      for (const r of snap.results) kids.push(el('div', { class: 'finding', text: r.ok ? t('testOk', { p: t(r.platform) }) : t('testFail', { p: t(r.platform), e: r.error }) }));
    }
    kids.push(qrCard(), pairCard(), platformCard('feishu'), platformCard('wecom'), deliveryCard());
    root.replaceChildren(...kids);
  }

  const refresh = async () => {
    if (busy) return;
    try {
      snap = await api.get('/status');
      note = '';
    } catch (err) {
      note = String(err?.message || err);
    }
    render();
  };

  // Keep countdowns and QR status fresh while the panel is visible; stop once the tab is switched away.
  const editing = () => root.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) || Boolean(root.querySelector('details[open]'));
  const timer = setInterval(() => {
    if (!host.isConnected) return clearInterval(timer);
    if (!editing()) void refresh();
  }, 3000);
  void refresh();
});
