function readSharedCookie(name) {
  const m = (document.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}
function writeSharedCookie(name, value) {
  let c = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax`;
  if (location.hostname === 'cybersma.org' || location.hostname.endsWith('.cybersma.org')) c += '; Domain=.cybersma.org';
  if (location.protocol === 'https:') c += '; Secure';
  document.cookie = c;
}
function currentLang() {
  const stored = localStorage.getItem('cybersma_lang') || readSharedCookie('cybersma_lang') || 'vi';
  return stored === 'en' ? 'en' : 'vi';
}
function applyDeskTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('cybersma_theme', next);
  writeSharedCookie('cybersma_theme', next);
}
function applyDeskLang(lang) {
  const next = lang === 'en' ? 'en' : 'vi';
  localStorage.setItem('cybersma_lang', next);
  writeSharedCookie('cybersma_lang', next);
  document.documentElement.lang = next;
  document.querySelectorAll('[data-lang-btn]').forEach(btn => {
    const active = btn.dataset.langBtn === next;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const en = next === 'en';
  const setTxt = (sel, text) => { const n = document.querySelector(sel); if (n) n.textContent = text; };
  setTxt('[data-mode="submit"]', en ? 'Submit request' : 'Gửi yêu cầu');
  setTxt('#mine-tab', en ? 'My tickets' : 'Ticket của tôi');
  setTxt('[data-mode="track"]', en ? 'Track ticket' : 'Tra cứu mã cũ');
  setTxt('#agent-tab', en ? 'Agent queue' : 'Hàng đợi Agent');
  setTxt('#logout-btn', en ? 'Sign out' : 'Đăng xuất');
  setTxt('#employee-logout-btn', en ? 'Sign out' : 'Đăng xuất');
  setTxt('#sso-login-btn', en ? 'IT Admin sign in' : 'Đăng nhập IT Admin');
  const search = document.getElementById('agent-search');
  if (search) search.placeholder = en ? 'Search code, title, email...' : 'Tìm mã, tiêu đề, email...';
  const firstOpt = document.querySelector('#agent-status-filter option[value=""]');
  if (firstOpt) firstOpt.textContent = en ? 'All statuses' : 'Tất cả trạng thái';
  const emptyDetail = document.querySelector('#agent-detail > p.muted');
  if (emptyDetail && !state.selectedId) {
    emptyDetail.textContent = en ? 'Select a ticket on the left to view details, linked IT Asset devices, and reply.' : 'Chọn một ticket bên trái để xem chi tiết, thiết bị IT Asset liên quan và phản hồi.';
  }
}
(function initPrefs() {
  const initialTheme = localStorage.getItem('cybersma_theme') || readSharedCookie('cybersma_theme') || 'light';
  document.documentElement.dataset.theme = initialTheme === 'dark' ? 'dark' : 'light';
  document.getElementById('theme-toggle-btn')?.addEventListener('click', () => {
    applyDeskTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  document.querySelectorAll('[data-lang-btn]').forEach(btn => {
    btn.addEventListener('click', () => applyDeskLang(btn.dataset.langBtn));
  });
  applyDeskLang(currentLang());
})();

const state = {
  me: null,
  employee: null,
  mailConfigured: true,
  otpEmail: '',
  otpCooldownTimer: null,
  otpCooldownLeft: 0,
  mode: 'submit',
  tickets: [],
  myTickets: [],
  selectedId: null,
  selectedMineCode: null,
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function toast(msg) {
  const node = document.getElementById('toast');
  if (!node) return;
  node.textContent = msg;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 3500);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

function formatDate(unixSec) {
  if (!unixSec) return '';
  return new Date(Number(unixSec) * 1000).toLocaleString('vi-VN');
}

function switchMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('is-active', b.dataset.mode === mode));
  document.getElementById('view-submit').hidden = mode !== 'submit';
  document.getElementById('view-mine').hidden = mode !== 'mine';
  document.getElementById('view-track').hidden = mode !== 'track';
  document.getElementById('view-agent').hidden = mode !== 'agent';
  if (mode === 'agent') loadAgentQueue();
  if (mode === 'mine') loadMyTickets();
}

function slaBadge(ticket) {
  if (['resolved', 'closed'].includes(ticket.status)) return el('span', 'badge ok', 'Hoàn tất');
  if (ticket.resolutionBreached || ticket.firstResponseBreached) return el('span', 'badge breach', 'Quá hạn SLA');
  const minsLeft = Math.max(0, Math.round((ticket.resolutionDueAt - Math.floor(Date.now() / 1000)) / 60));
  return el('span', minsLeft < 120 ? 'badge warn' : 'badge ok', `SLA còn ${minsLeft >= 60 ? `${Math.round(minsLeft / 60)}h` : `${minsLeft}p`}`);
}

function renderEmployeeAuthState() {
  const emp = state.employee;
  const gate = document.getElementById('otp-gate');
  const formWrap = document.getElementById('submit-verified');
  const mineTab = document.getElementById('mine-tab');
  const empUser = document.getElementById('employee-user');
  const empName = document.getElementById('employee-name');
  const warnBox = document.getElementById('otp-mail-warning');
  const profileCard = document.getElementById('employee-profile-card');

  warnBox.hidden = Boolean(state.mailConfigured);

  if (emp) {
    gate.hidden = true;
    formWrap.hidden = false;
    mineTab.hidden = false;
    empUser.hidden = false;
    empName.textContent = emp.department ? `${emp.fullName} · ${emp.department}` : emp.fullName;
    const infoLeft = el('div');
    infoLeft.append(
      el('strong', '', `${emp.fullName}${emp.employeeId ? ` (${emp.employeeId})` : ''}`),
      el('div', 'muted', `${emp.email}${emp.department ? ` · ${emp.department}` : ''}${emp.jobTitle ? ` · ${emp.jobTitle}` : ''}`),
    );
    infoLeft.lastChild.style.margin = '2px 0 0';
    profileCard.replaceChildren(infoLeft, el('span', 'badge ok', 'Đã xác thực IT Asset'));
  } else {
    gate.hidden = false;
    formWrap.hidden = true;
    mineTab.hidden = true;
    empUser.hidden = true;
  }
}

function startOtpCooldown(seconds = 60) {
  clearInterval(state.otpCooldownTimer);
  state.otpCooldownLeft = Math.max(0, Number(seconds || 0));
  const btn = document.getElementById('otp-resend-btn');
  const paint = () => {
    if (state.otpCooldownLeft > 0) {
      btn.disabled = true;
      btn.textContent = `Gửi lại (${state.otpCooldownLeft}s)`;
    } else {
      btn.disabled = false;
      btn.textContent = 'Gửi lại mã';
      clearInterval(state.otpCooldownTimer);
    }
  };
  paint();
  if (state.otpCooldownLeft > 0) {
    state.otpCooldownTimer = setInterval(() => {
      state.otpCooldownLeft -= 1;
      paint();
    }, 1000);
  }
}

function renderTicketConversation(host, ticket, comments, { token = '', onReload }) {
  const convStatusLabel = { open: 'Đang mở', in_progress: 'Đang xử lý', waiting: 'Chờ phản hồi', resolved: 'Đã xử lý', closed: 'Đã đóng' }[ticket.status] || ticket.status;
  const convPriorityLabel = { low: 'Thấp', medium: 'Trung bình', high: 'Cao', urgent: 'Khẩn cấp' }[ticket.priority] || ticket.priority;
  const nodes = [
    el('h2', '', `${ticket.ticketCode} — ${ticket.title}`),
    el('div', 'badges'),
    el('p', 'muted', `Trạng thái: ${convStatusLabel} · Ưu tiên: ${convPriorityLabel}`),
  ];
  nodes[1].append(slaBadge(ticket));
  if (ticket.itAssetTicketCode) nodes[1].append(el('span', 'badge info', `IT Asset: ${ticket.itAssetTicketCode}`));
  if (ticket.csatScore) nodes[1].append(el('span', 'badge ok', `CSAT: ${ticket.csatScore}/5 ★`));
  if (ticket.description) nodes.push(el('p', '', ticket.description));

  const stack = el('div', 'comment-stack');
  for (const c of comments) {
    const box = el('div', 'comment');
    box.append(el('div', 'comment-meta', `${c.authorName} · ${formatDate(c.createdAt)}`), el('div', '', c.body));
    stack.append(box);
  }
  if (!comments.length) stack.append(el('p', 'muted', 'Chưa có phản hồi nào.'));
  nodes.push(el('h3', '', 'Trao đổi'), stack);

  if (ticket.status === 'closed') {
    nodes.push(el('p', 'muted', 'Ticket đã đóng. Nếu phát sinh lỗi mới, vui lòng tạo yêu cầu hỗ trợ mới.'));
  } else {
    const replyForm = el('form', 'form-stack');
    const ta = el('textarea');
    ta.rows = 3;
    ta.placeholder = 'Phản hồi thêm cho đội IT...';
    ta.required = true;
    const btn = el('button', 'btn-primary btn-sm', 'Gửi phản hồi');
    btn.type = 'submit';
    replyForm.addEventListener('submit', async e => {
      e.preventDefault();
      try {
        await api(`/api/public/tickets/${encodeURIComponent(ticket.ticketCode)}/comments`, {
          method: 'POST',
          body: JSON.stringify({ ...(token ? { token } : {}), body: ta.value }),
        });
        toast('Đã gửi phản hồi.');
        await onReload();
      } catch (err) {
        toast(err.message);
      }
    });
    replyForm.append(ta, btn);
    nodes.push(replyForm);
  }

  if (['resolved', 'closed'].includes(ticket.status)) {
    const csatBox = el('div', 'csat-row');
    csatBox.append(el('strong', '', ticket.csatScore ? `Đánh giá của bạn: ${ticket.csatScore}/5 ★` : 'Đánh giá hỗ trợ:'));
    if (!ticket.csatScore) {
      [1, 2, 3, 4, 5].forEach(score => {
        const sbtn = el('button', 'btn-ghost btn-sm', `${score} ★`);
        sbtn.type = 'button';
        sbtn.addEventListener('click', async () => {
          try {
            await api(`/api/public/tickets/${encodeURIComponent(ticket.ticketCode)}/csat`, {
              method: 'POST',
              body: JSON.stringify({ ...(token ? { token } : {}), score }),
            });
            toast('Cảm ơn bạn đã đánh giá!');
            await onReload();
          } catch (err) {
            toast(err.message);
          }
        });
        csatBox.append(sbtn);
      });
    }
    nodes.push(csatBox);
  }
  host.replaceChildren(...nodes);
}

async function loadMyTickets() {
  if (!state.employee) return;
  try {
    const data = await api('/api/public/my-tickets');
    state.myTickets = data.tickets || [];
    const subtitle = document.getElementById('mine-subtitle');
    subtitle.textContent = `${state.myTickets.length} yêu cầu từ ${state.employee.email}`;
    const list = document.getElementById('mine-ticket-list');
    if (!state.myTickets.length) {
      list.replaceChildren(el('p', 'muted', 'Bạn chưa gửi yêu cầu nào.'));
      return;
    }
    list.replaceChildren(...state.myTickets.map(t => {
      const row = el('button', `ticket-row${state.selectedMineCode === t.ticketCode ? ' is-active' : ''}`);
      row.type = 'button';
      const top = el('div', 'badges');
      const prioLabel = { low: 'Thấp', medium: 'Trung bình', high: 'Cao', urgent: 'Khẩn cấp' }[t.priority] || t.priority;
      top.append(el('span', 'badge info', t.ticketCode), el('span', 'badge', prioLabel), slaBadge(t));
      const stLabel = { open: 'Đang mở', in_progress: 'Đang xử lý', waiting: 'Chờ phản hồi', resolved: 'Đã xử lý', closed: 'Đã đóng' }[t.status] || t.status;
      row.append(top, el('strong', '', t.title), el('small', '', `${stLabel} · ${formatDate(t.createdAt)}`));
      row.addEventListener('click', () => openMyTicket(t.ticketCode));
      return row;
    }));
  } catch (err) {
    toast(err.message);
  }
}

async function openMyTicket(ticketCode) {
  state.selectedMineCode = ticketCode;
  try {
    const { ticket, comments } = await api(`/api/public/tickets/${encodeURIComponent(ticketCode)}`);
    const host = document.getElementById('mine-detail');
    renderTicketConversation(host, ticket, comments, {
      onReload: async () => {
        await loadMyTickets();
        await openMyTicket(ticketCode);
      },
    });
  } catch (err) {
    toast(err.message);
  }
}

async function loadAgentQueue() {
  try {
    const status = document.getElementById('agent-status-filter').value;
    const q = document.getElementById('agent-search').value.trim();
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    const data = await api(`/api/tickets${params.toString() ? `?${params}` : ''}`);
    state.tickets = data.tickets || [];

    const m = document.getElementById('agent-metrics');
    const c = data.counts || {};
    const metric = (label, value, danger = false) => {
      const box = el('div', `metric${danger ? ' danger' : ''}`);
      box.append(el('small', '', label), el('strong', '', value));
      return box;
    };
    m.replaceChildren(
      metric('Đang mở', c.open || 0),
      metric('Đang xử lý', c.in_progress || 0),
      metric('Chờ phản hồi', c.waiting || 0),
      metric('Quá hạn SLA', c.breached || 0, (c.breached || 0) > 0),
      metric('Đã xử lý', c.resolved || 0),
    );

    const list = document.getElementById('agent-ticket-list');
    if (!state.tickets.length) {
      const box = el('div', 'empty-queue');
      box.append(el('p', 'muted', currentLang() === 'en' ? 'No matching tickets yet.' : 'Chưa có ticket nào trong hàng đợi.'));
      const actions = el('div', 'empty-queue-actions');
      const createBtn = el('button', 'btn-primary btn-sm', currentLang() === 'en' ? 'Submit first ticket' : 'Tạo ticket đầu tiên');
      createBtn.type = 'button';
      createBtn.addEventListener('click', () => switchMode('submit'));
      const copyBtn = el('button', 'btn-ghost btn-sm', currentLang() === 'en' ? 'Copy request link' : 'Sao chép link gửi yêu cầu');
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(location.origin);
          toast(currentLang() === 'en' ? 'Request link copied.' : 'Đã sao chép đường dẫn gửi yêu cầu cho nhân viên.');
        } catch {
          toast(location.origin);
        }
      });
      actions.append(createBtn, copyBtn);
      box.append(actions);
      list.replaceChildren(box);
      return;
    }
    list.replaceChildren(...state.tickets.map(t => {
      const row = el('button', `ticket-row${state.selectedId === t.id ? ' is-active' : ''}`);
      row.type = 'button';
      const top = el('div', 'badges');
      const prioLabel = { low: 'Thấp', medium: 'Trung bình', high: 'Cao', urgent: 'Khẩn cấp' }[t.priority] || t.priority;
      top.append(el('span', 'badge info', t.ticketCode), el('span', 'badge', prioLabel), slaBadge(t));
      if (t.itAssetTicketCode) top.append(el('span', 'badge warn', `IT Asset: ${t.itAssetTicketCode}`));
      const statusText = { open: 'Đang mở', in_progress: 'Đang xử lý', waiting: 'Chờ phản hồi', resolved: 'Đã xử lý', closed: 'Đã đóng' }[t.status] || t.status;
      row.append(top, el('strong', '', t.title), el('small', '', `${t.requesterName} · ${statusText}`));
      row.addEventListener('click', () => openAgentTicket(t.id));
      return row;
    }));
  } catch (err) {
    toast(err.message);
  }
}

async function openAgentTicket(id) {
  state.selectedId = id;
  try {
    const { ticket, comments, itAssetContext } = await api(`/api/tickets/${encodeURIComponent(id)}`);
    const host = document.getElementById('agent-detail');
    const nodes = [];

    const STATUS_LABELS = {
      open: 'Đang mở',
      in_progress: 'Đang xử lý',
      waiting: 'Chờ phản hồi',
      resolved: 'Đã xử lý',
      closed: 'Đã đóng',
    };
    const PRIORITY_LABELS = {
      low: 'Thấp',
      medium: 'Trung bình',
      high: 'Cao',
      urgent: 'Khẩn cấp',
    };
    const statusLabel = STATUS_LABELS[ticket.status] || ticket.status;
    const priorityLabel = PRIORITY_LABELS[ticket.priority] || ticket.priority;

    // Header
    const head = el('div', 'ticket-detail-head');
    const badges = el('div', 'badges');
    badges.append(el('span', 'badge info', ticket.ticketCode), el('span', 'badge', statusLabel), el('span', 'badge', priorityLabel), slaBadge(ticket));
    if (ticket.csatScore) badges.append(el('span', 'badge ok', `CSAT: ${ticket.csatScore}/5 ★`));
    head.append(badges, el('h2', '', ticket.title), el('p', 'ticket-meta-line', `${ticket.requesterName} <${ticket.requesterEmail}> · Tạo lúc ${formatDate(ticket.createdAt)}`));
    nodes.push(head);

    // Grouped Action Toolbar (status + assign | escalate to IT Asset)
    if (state.me?.canManage) {
      const bar = el('div', 'ticket-action-bar');
      const leftGroup = el('div', 'ticket-action-group');
      const statusSel = el('select');
      [['open', 'Đang mở'], ['in_progress', 'Đang xử lý'], ['waiting', 'Chờ phản hồi'], ['resolved', 'Đã xử lý'], ['closed', 'Đóng']].forEach(([v, l]) => statusSel.append(new Option(l, v, false, v === ticket.status)));
      statusSel.addEventListener('change', async () => {
        await api(`/api/tickets/${encodeURIComponent(ticket.id)}`, { method: 'PATCH', body: JSON.stringify({ status: statusSel.value }) });
        toast('Đã cập nhật trạng thái.');
        await loadAgentQueue();
        await openAgentTicket(ticket.id);
      });
      const assignBtn = el('button', 'btn-ghost btn-sm', ticket.assigneeName ? `Phụ trách: ${ticket.assigneeName}` : 'Nhận xử lý');
      assignBtn.addEventListener('click', async () => {
        await api(`/api/tickets/${encodeURIComponent(ticket.id)}`, { method: 'PATCH', body: JSON.stringify({ assignToMe: true, status: 'in_progress' }) });
        toast('Đã nhận ticket.');
        await loadAgentQueue();
        await openAgentTicket(ticket.id);
      });
      leftGroup.append(statusSel, assignBtn);
      bar.append(leftGroup);

      const rightGroup = el('div', 'ticket-action-group');
      if (ticket.itAssetTicketCode) {
        rightGroup.append(el('span', 'badge ok', `Đã đẩy sang IT Asset: ${ticket.itAssetTicketCode}`));
      } else if (ticket.status !== 'closed') {
        const tplSel = el('select');
        [
          ['STANDARD', 'Mẫu thường'],
          ['DEVICE_SWAP', 'Đổi / sửa thiết bị'],
          ['ACCESS', 'Cấp quyền / License'],
          ['MAILING', 'Mailing List'],
          ['ONBOARDING', 'Nhận việc (Onboarding)'],
          ['RESIGN', 'Nghỉ việc (Offboarding)'],
        ].forEach(([v, l]) => tplSel.append(new Option(l, v)));
        const escBtn = el('button', 'btn-info btn-sm', 'Đẩy sang IT Asset');
        escBtn.addEventListener('click', async () => {
          escBtn.disabled = true;
          try {
            const res = await api(`/api/tickets/${encodeURIComponent(ticket.id)}/escalate-it-asset`, {
              method: 'POST',
              body: JSON.stringify({ template: tplSel.value }),
            });
            toast(`Đã tạo ticket trên IT Asset: ${res.itAssetTicketCode}`);
            await loadAgentQueue();
            await openAgentTicket(ticket.id);
          } catch (err) {
            toast(err.message);
            escBtn.disabled = false;
          }
        });
        rightGroup.append(tplSel, escBtn);
      }
      if (rightGroup.children.length) bar.append(rightGroup);
      nodes.push(bar);
    }

    // 2-column Ticket Body
    const body = el('div', 'ticket-detail-body');
    const mainCol = el('div', 'ticket-main-col');
    const sideCol = el('aside', 'ticket-side-col');

    if (ticket.description) {
      mainCol.append(el('p', 'ticket-desc-box', ticket.description));
    }

    // Comments
    const convSection = el('div');
    const convHead = el('div', 'ticket-section-head');
    convHead.append(el('h3', '', 'Trao đổi'), el('span', 'ticket-count-pill', comments.length));
    const stack = el('div', 'comment-stack');
    for (const c of comments) {
      const box = el('div', `comment${c.isInternal ? ' internal' : ''}${c.authorType === 'system' ? ' system' : ''}`);
      const meta = el('div', 'comment-meta');
      const author = el('strong', '', `${c.authorName}${c.isInternal ? ' · Ghi chú nội bộ' : ''}`);
      meta.append(author, el('span', '', formatDate(c.createdAt)));
      box.append(meta, el('div', 'comment-body', c.body));
      stack.append(box);
    }
    if (!comments.length) stack.append(el('p', 'muted', 'Chưa có phản hồi nào.'));
    convSection.append(convHead, stack);
    mainCol.append(convSection);

    // Agent Reply Composer + Collapsible Docs Picker
    if (state.me?.canManage) {
      const isClosed = ticket.status === 'closed';
      const replyForm = el('form', 'reply-composer');
      const textarea = el('textarea');
      textarea.rows = 3;
      textarea.placeholder = isClosed
        ? 'Ticket đã đóng — chỉ có thể lưu ghi chú nội bộ (hoặc đổi trạng thái về Đang mở để trả lời).'
        : 'Nhập phản hồi cho người gửi hoặc ghi chú nội bộ...';
      textarea.required = true;
      const internalChk = el('input');
      internalChk.type = 'checkbox';
      if (isClosed) {
        internalChk.checked = true;
        internalChk.disabled = true;
      }
      const chkLabel = el('label', 'reply-internal-toggle');
      chkLabel.append(internalChk, el('span', '', isClosed ? 'Ghi chú nội bộ (ticket đã đóng)' : 'Ghi chú nội bộ (chỉ IT thấy)'));

      const submitBtn = el('button', 'btn-primary', isClosed ? 'Lưu ghi chú nội bộ' : 'Gửi phản hồi');
      submitBtn.type = 'submit';
      const toolbar = el('div', 'reply-toolbar');
      toolbar.append(chkLabel, submitBtn);

      const docsDetails = el('details', 'docs-picker-details');
      docsDetails.append(el('summary', '', 'Chèn SOP / Runbook từ CyberSMA Docs'));
      const docsBox = el('div', 'docs-picker');
      const docsRow = el('div', 'inline-row');
      const docsQuery = el('input');
      docsQuery.placeholder = 'Tìm SOP / Runbook từ CyberSMA Docs...';
      const docsBtn = el('button', 'btn-ghost btn-sm', 'Tìm Docs');
      docsBtn.type = 'button';
      const docsResults = el('div', 'suggest-list');
      docsBtn.addEventListener('click', async () => {
        const res = await api(`/api/docs/search?q=${encodeURIComponent(docsQuery.value.trim())}`);
        docsResults.replaceChildren(...(res.items || []).map(item => {
          const r = el('div', 'suggest-item');
          const lbl = el('span', '', `${item.title} (${item.visibility === 'public' ? 'Public' : 'Nội bộ IT'})`);
          const insert = el('button', 'btn-ghost btn-sm', 'Chèn');
          insert.type = 'button';
          insert.addEventListener('click', () => {
            textarea.value += `${textarea.value ? '\n' : ''}Hướng dẫn tham khảo: ${item.title}${item.url ? ` — ${item.url}` : ''}`;
            textarea.focus();
          });
          r.append(lbl, insert);
          return r;
        }));
        if (!(res.items || []).length) docsResults.replaceChildren(el('small', 'muted', 'Không tìm thấy bài phù hợp trong Docs.'));
      });
      docsRow.append(docsQuery, docsBtn);
      docsBox.append(docsRow, docsResults);
      docsDetails.append(docsBox);

      replyForm.addEventListener('submit', async event => {
        event.preventDefault();
        try {
          await api(`/api/tickets/${encodeURIComponent(ticket.id)}/comments`, {
            method: 'POST',
            body: JSON.stringify({ body: textarea.value, isInternal: internalChk.checked }),
          });
          toast(internalChk.checked ? 'Đã lưu ghi chú nội bộ.' : 'Đã gửi phản hồi.');
          await openAgentTicket(ticket.id);
        } catch (err) {
          toast(err.message);
        }
      });
      replyForm.append(textarea, toolbar, docsDetails);
      mainCol.append(replyForm);
    }

    // Side Column: Ticket Info Card
    const metaCard = el('div', 'ticket-meta-card');
    metaCard.append(el('h3', '', 'Thông tin ticket'));
    const dl = el('dl', 'ticket-meta-list');
    const addMetaRow = (label, value) => {
      const row = el('div', 'ticket-meta-row');
      row.append(el('dt', '', label), el('dd', '', value));
      dl.append(row);
    };
    addMetaRow('Người gửi', ticket.requesterName);
    addMetaRow('Email', ticket.requesterEmail);
    addMetaRow('Trạng thái', statusLabel);
    addMetaRow('Ưu tiên', priorityLabel);
    addMetaRow('Phụ trách', ticket.assigneeName || 'Chưa phân công');
    if (ticket.itAssetTicketCode) addMetaRow('IT Asset', ticket.itAssetTicketCode);
    metaCard.append(dl);
    sideCol.append(metaCard);

    // Side Column: Structured IT Asset Context Box
    const itBox = el('div', 'it-context-box');
    itBox.append(el('strong', '', 'Thiết bị & License từ IT Asset'));
    const addDeviceItem = (ul, kind, text) => {
      const li = el('li', 'it-device-item');
      li.append(el('span', 'it-device-kind', kind), el('span', 'it-device-text', text));
      ul.append(li);
    };
    if (itAssetContext?.available && itAssetContext.employees?.length) {
      for (const emp of itAssetContext.employees) {
        const sub = el('div');
        sub.append(el('div', 'it-emp-head', `${emp.fullName}${emp.department ? ` · ${emp.department}` : ''}`));
        sub.append(el('div', 'it-emp-sub', emp.email));
        const ul = el('ul', 'it-device-list');
        (emp.laptops || []).forEach(l => addDeviceItem(ul, 'Laptop', `${l.model || l.serialNumber} (${l.serialNumber})`));
        (emp.desktopPcs || []).forEach(p => addDeviceItem(ul, 'PC', p.assetCode || p.model || p.id));
        (emp.monitors || []).forEach(m => addDeviceItem(ul, 'Màn hình', m.assetCode || m.model || m.id));
        (emp.licenses || []).forEach(lic => addDeviceItem(ul, 'License', lic.softwareName || lic.name));
        if (!ul.children.length) addDeviceItem(ul, 'Info', 'Chưa gắn thiết bị nào.');
        sub.append(ul);
        itBox.append(sub);
      }
    } else if (itAssetContext?.configured === false) {
      itBox.append(el('div', 'muted', 'Chưa cấu hình IT Asset Service token.'));
    } else {
      itBox.append(el('div', 'muted', `Không tìm thấy hồ sơ "${ticket.requesterEmail}" trong IT Asset.`));
    }
    sideCol.append(itBox);

    body.append(mainCol, sideCol);
    nodes.push(body);
    host.replaceChildren(...nodes);
  } catch (err) {
    toast(err.message);
  }
}

async function loadPublicTrack(ticketCode, token) {
  try {
    const { ticket, comments } = await api(`/api/public/tickets/${encodeURIComponent(ticketCode)}?token=${encodeURIComponent(token)}`);
    const host = document.getElementById('track-detail');
    host.hidden = false;
    renderTicketConversation(host, ticket, comments, {
      token,
      onReload: () => loadPublicTrack(ticketCode, token),
    });
  } catch (err) {
    toast(err.message);
  }
}

async function doRequestOtp(email) {
  const btn = document.getElementById('otp-request-btn');
  const resendBtn = document.getElementById('otp-resend-btn');
  btn.disabled = true;
  resendBtn.disabled = true;
  try {
    const res = await api('/api/public/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    state.otpEmail = email;
    document.getElementById('otp-request-form').hidden = true;
    document.getElementById('otp-verify-form').hidden = false;
    document.getElementById('otp-sent-info').textContent = `Đã gửi mã OTP 6 số tới ${res.email || email}. Hiệu lực ${Math.round((res.expiresInSeconds || 600) / 60)} phút.`;
    document.getElementById('otp-code-input').value = '';
    document.getElementById('otp-code-input').focus();
    startOtpCooldown(res.cooldownSeconds || 60);
    toast('Đã gửi mã OTP vào email công ty.');
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
    if (state.otpCooldownLeft <= 0) resendBtn.disabled = false;
  }
}

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => switchMode(btn.dataset.mode)));

  document.getElementById('otp-request-form').addEventListener('submit', event => {
    event.preventDefault();
    const email = document.getElementById('otp-email-input').value.trim().toLowerCase();
    if (email) doRequestOtp(email);
  });
  document.getElementById('otp-resend-btn').addEventListener('click', () => {
    if (state.otpEmail && state.otpCooldownLeft <= 0) doRequestOtp(state.otpEmail);
  });
  document.getElementById('otp-change-email-btn').addEventListener('click', () => {
    clearInterval(state.otpCooldownTimer);
    state.otpCooldownLeft = 0;
    document.getElementById('otp-verify-form').hidden = true;
    document.getElementById('otp-request-form').hidden = false;
    document.getElementById('otp-email-input').focus();
  });
  document.getElementById('otp-verify-form').addEventListener('submit', async event => {
    event.preventDefault();
    const code = document.getElementById('otp-code-input').value.trim();
    const btn = document.getElementById('otp-verify-btn');
    btn.disabled = true;
    try {
      const res = await api('/api/public/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ email: state.otpEmail, code }),
      });
      state.employee = res.employee;
      clearInterval(state.otpCooldownTimer);
      renderEmployeeAuthState();
      toast(`Xin chào ${res.employee.fullName}!`);
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  });
  document.getElementById('employee-logout-btn').addEventListener('click', async () => {
    await fetch('/api/public/auth/logout', { method: 'POST', credentials: 'same-origin' });
    state.employee = null;
    state.myTickets = [];
    state.selectedMineCode = null;
    document.getElementById('otp-verify-form').hidden = true;
    document.getElementById('otp-request-form').hidden = false;
    renderEmployeeAuthState();
    switchMode('submit');
  });

  let suggestTimer;
  document.getElementById('ticket-title-input').addEventListener('input', event => {
    clearTimeout(suggestTimer);
    const q = event.target.value.trim();
    const box = document.getElementById('docs-suggest-box');
    if (q.length < 3) { box.hidden = true; return; }
    suggestTimer = setTimeout(async () => {
      try {
        const res = await api(`/api/public/docs-suggest?q=${encodeURIComponent(q)}`);
        const items = res.items || [];
        if (!items.length) { box.hidden = true; return; }
        box.hidden = false;
        document.getElementById('docs-suggest-list').replaceChildren(...items.map(item => {
          const row = el('div', 'suggest-item');
          row.append(el('span', '', item.title));
          if (item.url && /^https:\/\//.test(item.url)) {
            const a = el('a', '', 'Xem hướng dẫn ↗');
            a.href = item.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            row.append(a);
          }
          return row;
        }));
      } catch {
        box.hidden = true;
      }
    }, 280);
  });

  document.getElementById('submit-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const res = await api('/api/public/tickets', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title.value,
          category: form.category.value,
          priority: form.priority.value,
          description: form.description.value,
        }),
      });
      form.reset();
      document.getElementById('docs-suggest-box').hidden = true;
      const box = document.getElementById('submit-result');
      box.hidden = false;
      const openMine = el('button', 'btn-ghost btn-sm', 'Mở Ticket của tôi');
      openMine.type = 'button';
      openMine.style.marginTop = '8px';
      openMine.addEventListener('click', () => {
        state.selectedMineCode = res.ticketCode;
        switchMode('mine');
        openMyTicket(res.ticketCode);
      });
      box.replaceChildren(
        el('strong', '', `Đã tiếp nhận ticket: ${res.ticketCode}`),
        el('div', 'muted', 'Bạn có thể theo dõi, nhắn tin và đánh giá CSAT ngay trong mục Ticket của tôi.'),
        openMine,
      );
      toast(`Đã tạo ticket ${res.ticketCode}`);
    } catch (err) {
      toast(err.message);
    }
  });

  document.getElementById('track-form').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    loadPublicTrack(form.ticketCode.value.trim(), form.token.value.trim());
  });

  document.getElementById('agent-status-filter').addEventListener('change', loadAgentQueue);
  document.getElementById('agent-search').addEventListener('input', () => {
    clearTimeout(bindEvents.qTimer);
    bindEvents.qTimer = setTimeout(loadAgentQueue, 200);
  });
  document.getElementById('logout-btn').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    window.location.reload();
  });
}

(async function init() {
  bindEvents();
  try {
    const info = await api('/api/public/info');
    if (info.portalTitle) document.getElementById('portal-title').textContent = info.portalTitle;
    if (info.workspaceSlug) document.getElementById('workspace-badge').textContent = `desk-${info.workspaceSlug}.cybersma.org`;
    state.mailConfigured = info.mailConfigured !== false;
  } catch { /* ignore when not yet provisioned */ }

  try {
    const empMe = await api('/api/public/auth/me');
    state.employee = empMe?.authenticated ? empMe.employee : null;
  } catch {
    state.employee = null;
  }
  renderEmployeeAuthState();

  try {
    state.me = await api('/api/auth/me');
  } catch {
    state.me = { authenticated: false };
  }
  if (state.me?.authenticated) {
    document.getElementById('sso-login-btn').hidden = true;
    document.getElementById('agent-user').hidden = false;
    document.getElementById('agent-name').textContent = state.me.name || state.me.email;
    document.getElementById('agent-tab').hidden = false;
    switchMode('agent');
    return;
  }

  const hash = window.location.hash || '';
  if (hash.startsWith('#track=')) {
    const params = new URLSearchParams(hash.slice(1));
    const code = params.get('track') || '';
    const token = params.get('token') || '';
    if (code && token) {
      switchMode('track');
      const form = document.getElementById('track-form');
      form.ticketCode.value = code;
      form.token.value = token;
      await loadPublicTrack(code, token);
    }
  }
})();
