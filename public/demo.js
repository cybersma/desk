(() => {
  'use strict';

  const DEMO_OTP_CODE = '123456';
  const SLA_MINS = {
    urgent: { firstResponse: 30, resolution: 240 },
    high: { firstResponse: 120, resolution: 480 },
    medium: { firstResponse: 240, resolution: 1440 },
    low: { firstResponse: 480, resolution: 2880 },
  };
  const STATUS_LABELS = {
    open: 'Mở',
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

  const DEMO_EMPLOYEES = [
    {
      employeeId: 'NV-1042',
      email: 'minh.tran@acme-demo.vn',
      fullName: 'Trần Quang Minh',
      department: 'Kỹ thuật phần mềm',
      jobTitle: 'Senior Backend Engineer',
      laptops: [{ model: 'MacBook Pro 14" M3 Pro', serialNumber: 'C02YM4K2MD6R' }],
      desktopPcs: [],
      monitors: [{ assetCode: 'MON-0218', model: 'Dell U2723QE 4K' }],
      licenses: [{ softwareName: 'Microsoft 365 E3' }, { softwareName: 'JetBrains All Products' }, { softwareName: 'WireGuard VPN' }],
    },
    {
      employeeId: 'NV-1088',
      email: 'lan.nguyen@acme-demo.vn',
      fullName: 'Nguyễn Ngọc Lan',
      department: 'Kế toán - Tài chính',
      jobTitle: 'Accountant',
      laptops: [{ model: 'ThinkPad X1 Carbon Gen 11', serialNumber: 'PF4H8N29' }],
      desktopPcs: [],
      monitors: [{ assetCode: 'MON-0104', model: 'LG 27UL500' }],
      licenses: [{ softwareName: 'Microsoft 365 Business' }, { softwareName: 'MISA AMIS' }],
    },
    {
      employeeId: 'NV-1125',
      email: 'huy.pham@acme-demo.vn',
      fullName: 'Phạm Gia Huy',
      department: 'Marketing',
      jobTitle: 'Content Designer',
      laptops: [{ model: 'Dell XPS 15 9530', serialNumber: '8JKL9Q3' }],
      desktopPcs: [{ assetCode: 'PC-MKT-07', model: 'Workstation i7 / 64GB' }],
      monitors: [{ assetCode: 'MON-0309', model: 'BenQ PD2705U' }],
      licenses: [{ softwareName: 'Adobe Creative Cloud' }, { softwareName: 'Microsoft 365 Business' }],
    },
  ];

  const DEMO_DOCS = [
    {
      title: 'Khắc phục lỗi không kết nối được VPN WireGuard',
      keywords: ['vpn', 'wireguard', 'kết nối', 'mạng', 'remote'],
      visibility: 'public',
      url: 'https://cybersma.org/blog.html',
    },
    {
      title: 'Hướng dẫn tự xử lý Wi-Fi văn phòng chập chờn / mất mạng',
      keywords: ['wifi', 'wi-fi', 'mạng', 'ngắt', 'dns', 'internet'],
      visibility: 'public',
      url: 'https://cybersma.org/blog.html',
    },
    {
      title: 'SOP cấp quyền Microsoft 365, Outlook & Mailing List',
      keywords: ['outlook', 'm365', 'microsoft', 'email', 'mail', 'license', 'cấp quyền', 'quyền'],
      visibility: 'internal',
      url: 'https://cybersma.org/blog.html',
    },
    {
      title: 'Runbook đổi / bảo hành màn hình & laptop Dell/MacBook',
      keywords: ['màn hình', 'laptop', 'macbook', 'dell', 'phần cứng', 'nhấp nháy', 'pin', 'sạc'],
      visibility: 'internal',
      url: 'https://cybersma.org/blog.html',
    },
    {
      title: 'Checklist Onboarding cấp tài khoản & thiết bị cho nhân viên mới',
      keywords: ['onboarding', 'nhận việc', 'nhân viên mới', 'tài khoản', 'thiết bị'],
      visibility: 'internal',
      url: 'https://cybersma.org/blog.html',
    },
  ];

  function createSeedState() {
    const now = Math.floor(Date.now() / 1000);
    const tickets = [
      {
        id: 'demo-t-1',
        ticketCode: 'DSK-2026-0001',
        title: 'Không kết nối được VPN WireGuard khi làm việc từ xa',
        description: 'Từ sáng nay khi bật VPN trên MacBook Pro báo lỗi Handshake timeout. Đã thử đổi từ Wi-Fi nhà sang 4G vẫn không vào được Jira nội bộ.',
        category: 'network',
        priority: 'urgent',
        status: 'open',
        requesterName: 'Trần Quang Minh',
        requesterEmail: 'minh.tran@acme-demo.vn',
        requesterToken: 'demo-track-0001',
        assigneeId: null,
        assigneeName: null,
        firstResponseAt: null,
        firstResponseDueAt: now - 900,
        resolutionDueAt: now - 300,
        resolvedAt: null,
        csatScore: null,
        itAssetTicketCode: null,
        createdAt: now - 15000,
        updatedAt: now - 15000,
        comments: [
          {
            id: 'c-101',
            authorType: 'requester',
            authorName: 'Trần Quang Minh',
            body: 'Mình đang cần vào gấp server staging để xử lý deploy trước 11h, nhờ IT xem giúp sớm nhé.',
            isInternal: false,
            createdAt: now - 14200,
          },
          {
            id: 'c-102',
            authorType: 'system',
            authorName: 'CyberSMA System',
            body: 'Đã tự động đối chiếu hồ sơ IT Asset: NV-1042 (MacBook Pro 14" M3 Pro · WireGuard VPN).',
            isInternal: true,
            createdAt: now - 14100,
          },
        ],
      },
      {
        id: 'demo-t-2',
        ticketCode: 'DSK-2026-0002',
        title: 'Màn hình LG 27UL500 bị nhấp nháy ở cạnh phải',
        description: 'Cắm cáp HDMI vào ThinkPad X1 Carbon khoảng 15 phút là màn hình chớp liên tục. Đã thử khởi động lại máy vẫn bị.',
        category: 'hardware',
        priority: 'high',
        status: 'in_progress',
        requesterName: 'Nguyễn Ngọc Lan',
        requesterEmail: 'lan.nguyen@acme-demo.vn',
        requesterToken: 'demo-track-0002',
        assigneeId: 'demo-admin',
        assigneeName: 'IT Admin (Demo)',
        firstResponseAt: now - 5400,
        firstResponseDueAt: now + 1800,
        resolutionDueAt: now + 12600,
        resolvedAt: null,
        csatScore: null,
        itAssetTicketCode: 'ITA-2026-0142',
        createdAt: now - 7200,
        updatedAt: now - 1800,
        comments: [
          {
            id: 'c-201',
            authorType: 'agent',
            authorName: 'IT Admin (Demo)',
            body: 'Mình đã tiếp nhận và mang sẵn cáp USB-C mới + màn hình dự phòng lên tầng 3 kiểm tra cho bạn vào 10h30 nhé.',
            isInternal: false,
            createdAt: now - 5400,
          },
          {
            id: 'c-202',
            authorType: 'system',
            authorName: 'CyberSMA System',
            body: 'Đã đẩy sang IT Asset (DEVICE_SWAP): ITA-2026-0142 ([DSK-2026-0002] Màn hình LG 27UL500 bị nhấp nháy).',
            isInternal: true,
            createdAt: now - 3600,
          },
        ],
      },
      {
        id: 'demo-t-3',
        ticketCode: 'DSK-2026-0003',
        title: 'Cấp thêm license Adobe Illustrator cho nhân sự mới',
        description: 'Team Marketing có 1 bạn Designer mới vào thứ Hai, nhờ IT cấp bổ sung 1 seat Creative Cloud và thêm vào mailing list mkt-design@.',
        category: 'software',
        priority: 'medium',
        status: 'waiting',
        requesterName: 'Phạm Gia Huy',
        requesterEmail: 'huy.pham@acme-demo.vn',
        requesterToken: 'demo-track-0003',
        assigneeId: 'demo-admin',
        assigneeName: 'IT Admin (Demo)',
        firstResponseAt: now - 18000,
        firstResponseDueAt: now + 3600,
        resolutionDueAt: now + 54000,
        resolvedAt: null,
        csatScore: null,
        itAssetTicketCode: null,
        createdAt: now - 21600,
        updatedAt: now - 10800,
        comments: [
          {
            id: 'c-301',
            authorType: 'agent',
            authorName: 'IT Admin (Demo)',
            body: 'Chào Huy, bạn gửi giúp email công ty của bạn mới và xác nhận từ trưởng bộ phận để IT cấp license ngay nhé.',
            isInternal: false,
            createdAt: now - 18000,
          },
          {
            id: 'c-302',
            authorType: 'agent',
            authorName: 'IT Admin (Demo)',
            body: 'Đã kiểm tra kho IT Asset còn 2 seat Adobe Creative Cloud trống.',
            isInternal: true,
            createdAt: now - 17500,
          },
        ],
      },
      {
        id: 'demo-t-4',
        ticketCode: 'DSK-2026-0004',
        title: 'Không mở được file Excel báo cáo quý trên OneDrive',
        description: 'Mở file chia sẻ từ phòng Kế toán báo lỗi Access Denied. Trước đây vẫn xem được bình thường.',
        category: 'access',
        priority: 'medium',
        status: 'resolved',
        requesterName: 'Nguyễn Ngọc Lan',
        requesterEmail: 'lan.nguyen@acme-demo.vn',
        requesterToken: 'demo-track-0004',
        assigneeId: 'demo-admin',
        assigneeName: 'IT Admin (Demo)',
        firstResponseAt: now - 82000,
        firstResponseDueAt: now - 70000,
        resolutionDueAt: now - 20000,
        resolvedAt: now - 14400,
        csatScore: null,
        itAssetTicketCode: null,
        createdAt: now - 86400,
        updatedAt: now - 14400,
        comments: [
          {
            id: 'c-401',
            authorType: 'agent',
            authorName: 'IT Admin (Demo)',
            body: 'Mình đã cấp lại quyền Read/Edit trên thư mục SharePoint Q4-2026. Lan kiểm tra lại và đánh giá hỗ trợ giúp IT nếu đã vào được nhé!',
            isInternal: false,
            createdAt: now - 14400,
          },
        ],
      },
      {
        id: 'demo-t-5',
        ticketCode: 'DSK-2026-0005',
        title: 'Cài đặt chứng chỉ SSL nội bộ trên máy MacBook mới',
        description: 'Nhờ IT hỗ trợ import root CA nội bộ để test API môi trường staging trên Chrome và Postman.',
        category: 'support',
        priority: 'low',
        status: 'closed',
        requesterName: 'Trần Quang Minh',
        requesterEmail: 'minh.tran@acme-demo.vn',
        requesterToken: 'demo-track-0005',
        assigneeId: 'demo-admin',
        assigneeName: 'IT Admin (Demo)',
        firstResponseAt: now - 170000,
        firstResponseDueAt: now - 150000,
        resolutionDueAt: now - 90000,
        resolvedAt: now - 120000,
        csatScore: 5,
        itAssetTicketCode: null,
        createdAt: now - 172800,
        updatedAt: now - 100000,
        comments: [
          {
            id: 'c-501',
            authorType: 'agent',
            authorName: 'IT Admin (Demo)',
            body: 'Đã cấu hình root CA trong Keychain và bật trust cho Chrome/Postman. Ticket hoàn tất.',
            isInternal: false,
            createdAt: now - 120000,
          },
          {
            id: 'c-502',
            authorType: 'system',
            authorName: 'CyberSMA System',
            body: 'Người gửi đã đánh giá CSAT 5/5 ★ — Ticket tự động chuyển sang Đã đóng.',
            isInternal: true,
            createdAt: now - 100000,
          },
        ],
      },
    ];
    return {
      role: 'admin',
      adminLoggedIn: true,
      employee: null,
      otpEmail: '',
      mode: 'agent',
      tickets,
      nextTicketSeq: 6,
      nextItAssetSeq: 143,
      selectedId: 'demo-t-1',
      selectedMineCode: null,
      trackCode: '',
      trackToken: '',
    };
  }

  let state = createSeedState();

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

  function formatDate(unixSec) {
    if (!unixSec) return '';
    return new Date(Number(unixSec) * 1000).toLocaleString('vi-VN');
  }

  function findEmployee(email) {
    const normalized = String(email || '').trim().toLowerCase();
    const matched = DEMO_EMPLOYEES.find(e => e.email.toLowerCase() === normalized);
    if (matched) return matched;
    const localPart = (normalized.split('@')[0] || 'nhan.vien').replace(/[._-]+/g, ' ');
    const displayName = localPart.replace(/\b\w/g, c => c.toUpperCase());
    return {
      employeeId: 'NV-DEMO',
      email: normalized,
      fullName: displayName,
      department: 'Khối Văn phòng',
      jobTitle: 'Nhân viên (Demo)',
      laptops: [{ model: 'Laptop công ty (mẫu)', serialNumber: 'SN-DEMO-2026' }],
      desktopPcs: [],
      monitors: [],
      licenses: [{ softwareName: 'Microsoft 365 Business' }],
    };
  }

  function searchDocs(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return DEMO_DOCS.slice(0, 3);
    const terms = q.split(/\s+/).filter(Boolean);
    return DEMO_DOCS.filter(doc => {
      const hay = `${doc.title} ${doc.keywords.join(' ')}`.toLowerCase();
      return terms.some(term => hay.includes(term));
    }).slice(0, 4);
  }

  function slaBadge(ticket) {
    if (['resolved', 'closed'].includes(ticket.status)) return el('span', 'badge ok', 'Hoàn tất');
    const nowSec = Math.floor(Date.now() / 1000);
    if (ticket.resolutionDueAt < nowSec || (!ticket.firstResponseAt && ticket.firstResponseDueAt < nowSec)) {
      return el('span', 'badge breach', 'Quá hạn SLA');
    }
    const minsLeft = Math.max(0, Math.round((ticket.resolutionDueAt - nowSec) / 60));
    return el('span', minsLeft < 120 ? 'badge warn' : 'badge ok', `SLA còn ${minsLeft >= 60 ? `${Math.round(minsLeft / 60)}h` : `${minsLeft}p`}`);
  }

  function syncRoleHeader() {
    document.getElementById('demo-role-admin').classList.toggle('is-active', state.adminLoggedIn);
    document.getElementById('demo-role-employee').classList.toggle('is-active', !state.adminLoggedIn);

    document.getElementById('agent-tab').hidden = !state.adminLoggedIn;
    document.getElementById('agent-user').hidden = !state.adminLoggedIn;
    document.getElementById('sso-login-btn').hidden = state.adminLoggedIn;

    const emp = state.employee;
    document.getElementById('mine-tab').hidden = !emp;
    document.getElementById('employee-user').hidden = !emp;
    if (emp) {
      document.getElementById('employee-name').textContent = emp.department ? `${emp.fullName} · ${emp.department}` : emp.fullName;
    }

    const gate = document.getElementById('otp-gate');
    const verified = document.getElementById('submit-verified');
    if (emp) {
      gate.hidden = true;
      verified.hidden = false;
      const profileCard = document.getElementById('employee-profile-card');
      const left = el('div');
      left.append(
        el('strong', '', `${emp.fullName} (${emp.employeeId})`),
        el('div', 'muted', `${emp.email} · ${emp.department} · ${emp.jobTitle}`),
      );
      left.lastChild.style.margin = '2px 0 0';
      profileCard.replaceChildren(left, el('span', 'badge ok', 'Đã xác thực IT Asset'));
    } else {
      gate.hidden = false;
      verified.hidden = true;
    }
  }

  function switchMode(mode) {
    if (mode === 'agent' && !state.adminLoggedIn) {
      state.adminLoggedIn = true;
      syncRoleHeader();
    }
    state.mode = mode;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('is-active', b.dataset.mode === mode));
    document.getElementById('view-submit').hidden = mode !== 'submit';
    document.getElementById('view-mine').hidden = mode !== 'mine';
    document.getElementById('view-track').hidden = mode !== 'track';
    document.getElementById('view-agent').hidden = mode !== 'agent';
    if (mode === 'agent') renderAgentQueue();
    if (mode === 'mine') renderMyTickets();
  }

  function renderTicketConversation(host, ticket, { onReload }) {
    const badges = el('div', 'badges');
    badges.append(slaBadge(ticket));
    if (ticket.itAssetTicketCode) badges.append(el('span', 'badge info', `IT Asset: ${ticket.itAssetTicketCode}`));
    if (ticket.csatScore) badges.append(el('span', 'badge ok', `CSAT: ${ticket.csatScore}/5 ★`));

    const nodes = [
      el('h2', '', `${ticket.ticketCode} — ${ticket.title}`),
      badges,
      el('p', 'muted', `Trạng thái: ${STATUS_LABELS[ticket.status] || ticket.status} · Ưu tiên: ${PRIORITY_LABELS[ticket.priority] || ticket.priority}`),
    ];
    if (ticket.description) nodes.push(el('p', '', ticket.description));

    const publicComments = ticket.comments.filter(c => !c.isInternal);
    const stack = el('div', 'comment-stack');
    for (const c of publicComments) {
      const box = el('div', 'comment');
      box.append(el('div', 'comment-meta', `${c.authorName} · ${formatDate(c.createdAt)}`), el('div', '', c.body));
      stack.append(box);
    }
    if (!publicComments.length) stack.append(el('p', 'muted', 'Chưa có phản hồi nào.'));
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
      replyForm.addEventListener('submit', e => {
        e.preventDefault();
        const now = Math.floor(Date.now() / 1000);
        ticket.comments.push({
          id: `c-${now}-${Math.random()}`,
          authorType: 'requester',
          authorName: ticket.requesterName,
          body: ta.value.trim(),
          isInternal: false,
          createdAt: now,
        });
        ticket.updatedAt = now;
        if (ticket.status === 'waiting') ticket.status = 'in_progress';
        toast('Đã gửi phản hồi (demo).');
        onReload();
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
          sbtn.addEventListener('click', () => {
            const now = Math.floor(Date.now() / 1000);
            ticket.csatScore = score;
            ticket.status = 'closed';
            ticket.updatedAt = now;
            ticket.comments.push({
              id: `c-sys-${now}`,
              authorType: 'system',
              authorName: 'CyberSMA System',
              body: `Người gửi đã đánh giá CSAT ${score}/5 ★ — Ticket tự động chuyển sang Đã đóng.`,
              isInternal: true,
              createdAt: now,
            });
            toast('Cảm ơn bạn đã đánh giá! Ticket đã tự động đóng.');
            onReload();
          });
          csatBox.append(sbtn);
        });
      }
      nodes.push(csatBox);
    }

    host.replaceChildren(...nodes);
  }

  function renderMyTickets() {
    if (!state.employee) return;
    const mine = state.tickets.filter(t => t.requesterEmail.toLowerCase() === state.employee.email.toLowerCase());
    document.getElementById('mine-subtitle').textContent = `${mine.length} yêu cầu từ ${state.employee.email}`;
    const list = document.getElementById('mine-ticket-list');
    if (!mine.length) {
      list.replaceChildren(el('p', 'muted', 'Bạn chưa gửi yêu cầu nào.'));
      document.getElementById('mine-detail').replaceChildren(el('p', 'muted', 'Hãy tạo yêu cầu ở tab Gửi yêu cầu để theo dõi tại đây.'));
      return;
    }
    list.replaceChildren(...mine.map(t => {
      const row = el('button', `ticket-row${state.selectedMineCode === t.ticketCode ? ' is-active' : ''}`);
      row.type = 'button';
      const top = el('div', 'badges');
      top.append(el('span', 'badge info', t.ticketCode), el('span', 'badge', PRIORITY_LABELS[t.priority] || t.priority), slaBadge(t));
      row.append(top, el('strong', '', t.title), el('small', '', `${STATUS_LABELS[t.status] || t.status} · ${formatDate(t.createdAt)}`));
      row.addEventListener('click', () => {
        state.selectedMineCode = t.ticketCode;
        renderMyTickets();
        renderTicketConversation(document.getElementById('mine-detail'), t, { onReload: renderMyTickets });
      });
      return row;
    }));
    const active = mine.find(t => t.ticketCode === state.selectedMineCode) || mine[0];
    state.selectedMineCode = active.ticketCode;
    renderTicketConversation(document.getElementById('mine-detail'), active, { onReload: renderMyTickets });
  }

  function renderAgentQueue() {
    const status = document.getElementById('agent-status-filter').value;
    const q = document.getElementById('agent-search').value.trim().toLowerCase();
    const nowSec = Math.floor(Date.now() / 1000);

    const counts = { open: 0, in_progress: 0, waiting: 0, breached: 0, resolved: 0 };
    for (const t of state.tickets) {
      if (t.status === 'open') counts.open += 1;
      if (t.status === 'in_progress') counts.in_progress += 1;
      if (t.status === 'waiting') counts.waiting += 1;
      if (t.status === 'resolved') counts.resolved += 1;
      if (!['resolved', 'closed'].includes(t.status) && (t.resolutionDueAt < nowSec || (!t.firstResponseAt && t.firstResponseDueAt < nowSec))) {
        counts.breached += 1;
      }
    }

    const metric = (label, value, danger = false) => {
      const box = el('div', `metric${danger ? ' danger' : ''}`);
      box.append(el('small', '', label), el('strong', '', value));
      return box;
    };
    document.getElementById('agent-metrics').replaceChildren(
      metric('Đang mở', counts.open),
      metric('Đang xử lý', counts.in_progress),
      metric('Chờ phản hồi', counts.waiting),
      metric('Quá hạn SLA', counts.breached, counts.breached > 0),
      metric('Đã xử lý', counts.resolved),
    );

    const filtered = state.tickets.filter(t => {
      if (status && t.status !== status) return false;
      if (!q) return true;
      return `${t.ticketCode} ${t.title} ${t.requesterName} ${t.requesterEmail}`.toLowerCase().includes(q);
    });

    const list = document.getElementById('agent-ticket-list');
    if (!filtered.length) {
      list.replaceChildren(el('p', 'muted', 'Không có ticket nào phù hợp.'));
      return;
    }
    list.replaceChildren(...filtered.map(t => {
      const row = el('button', `ticket-row${state.selectedId === t.id ? ' is-active' : ''}`);
      row.type = 'button';
      const top = el('div', 'badges');
      top.append(el('span', 'badge info', t.ticketCode), el('span', 'badge', PRIORITY_LABELS[t.priority] || t.priority), slaBadge(t));
      if (t.itAssetTicketCode) top.append(el('span', 'badge warn', `IT Asset: ${t.itAssetTicketCode}`));
      row.append(top, el('strong', '', t.title), el('small', '', `${t.requesterName} · ${STATUS_LABELS[t.status] || t.status}`));
      row.addEventListener('click', () => {
        state.selectedId = t.id;
        renderAgentQueue();
        renderAgentTicket(t);
      });
      return row;
    }));

    const selected = filtered.find(t => t.id === state.selectedId) || filtered[0];
    state.selectedId = selected.id;
    renderAgentTicket(selected);
  }

  function renderAgentTicket(ticket) {
    const host = document.getElementById('agent-detail');
    const nodes = [];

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

    // Grouped Action Toolbar
    const bar = el('div', 'ticket-action-bar');
    const leftGroup = el('div', 'ticket-action-group');
    const statusSel = el('select');
    [['open', 'Đang mở'], ['in_progress', 'Đang xử lý'], ['waiting', 'Chờ phản hồi'], ['resolved', 'Đã xử lý'], ['closed', 'Đóng']]
      .forEach(([v, l]) => statusSel.append(new Option(l, v, false, v === ticket.status)));
    statusSel.addEventListener('change', () => {
      ticket.status = statusSel.value;
      ticket.updatedAt = Math.floor(Date.now() / 1000);
      if (['resolved', 'closed'].includes(ticket.status)) ticket.resolvedAt = ticket.resolvedAt || ticket.updatedAt;
      else ticket.resolvedAt = null;
      toast(`Đã cập nhật trạng thái → ${STATUS_LABELS[ticket.status]}`);
      renderAgentQueue();
    });
    const assignBtn = el('button', 'btn-ghost btn-sm', ticket.assigneeName ? `Phụ trách: ${ticket.assigneeName}` : 'Nhận xử lý');
    assignBtn.addEventListener('click', () => {
      ticket.assigneeId = 'demo-admin';
      ticket.assigneeName = 'IT Admin (Demo)';
      if (ticket.status === 'open') ticket.status = 'in_progress';
      ticket.updatedAt = Math.floor(Date.now() / 1000);
      toast('Đã nhận xử lý ticket (demo).');
      renderAgentQueue();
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
      escBtn.addEventListener('click', () => {
        const now = Math.floor(Date.now() / 1000);
        const code = `ITA-2026-${String(state.nextItAssetSeq++).padStart(4, '0')}`;
        ticket.itAssetTicketCode = code;
        ticket.updatedAt = now;
        ticket.comments.push({
          id: `c-esc-${now}`,
          authorType: 'system',
          authorName: 'CyberSMA System',
          body: `Đã đẩy sang IT Asset (${tplSel.value}): ${code} ([${ticket.ticketCode}] ${ticket.title}).`,
          isInternal: true,
          createdAt: now,
        });
        toast(`Đã tạo ticket mô phỏng trên IT Asset: ${code}`);
        renderAgentQueue();
      });
      rightGroup.append(tplSel, escBtn);
    }
    if (rightGroup.children.length) bar.append(rightGroup);
    nodes.push(bar);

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
    convHead.append(el('h3', '', 'Trao đổi'), el('span', 'ticket-count-pill', ticket.comments.length));
    const stack = el('div', 'comment-stack');
    for (const c of ticket.comments) {
      const box = el('div', `comment${c.isInternal ? ' internal' : ''}${c.authorType === 'system' ? ' system' : ''}`);
      const meta = el('div', 'comment-meta');
      const author = el('strong', '', `${c.authorName}${c.isInternal ? ' · Ghi chú nội bộ' : ''}`);
      meta.append(author, el('span', '', formatDate(c.createdAt)));
      box.append(meta, el('div', 'comment-body', c.body));
      stack.append(box);
    }
    convSection.append(convHead, stack);
    mainCol.append(convSection);

    // Reply Composer + Collapsible Docs Picker
    const isClosed = ticket.status === 'closed';
    const replyForm = el('form', 'reply-composer');
    const textarea = el('textarea');
    textarea.rows = 3;
    textarea.required = true;
    textarea.placeholder = isClosed
      ? 'Ticket đã đóng — chỉ có thể lưu ghi chú nội bộ (hoặc đổi trạng thái về Đang mở để trả lời).'
      : 'Nhập phản hồi cho người gửi hoặc ghi chú nội bộ...';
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
    docsBtn.addEventListener('click', () => {
      const items = searchDocs(docsQuery.value);
      if (!items.length) {
        docsResults.replaceChildren(el('small', 'muted', 'Không tìm thấy bài phù hợp trong Docs.'));
        return;
      }
      docsResults.replaceChildren(...items.map(item => {
        const r = el('div', 'suggest-item');
        r.append(el('span', '', `${item.title} (${item.visibility === 'public' ? 'Public' : 'Nội bộ IT'})`));
        const insert = el('button', 'btn-ghost btn-sm', 'Chèn');
        insert.type = 'button';
        insert.addEventListener('click', () => {
          textarea.value += `${textarea.value ? '\n' : ''}Hướng dẫn tham khảo: ${item.title} — ${item.url}`;
          textarea.focus();
        });
        r.append(insert);
        return r;
      }));
    });
    docsRow.append(docsQuery, docsBtn);
    docsBox.append(docsRow, docsResults);
    docsDetails.append(docsBox);

    replyForm.addEventListener('submit', e => {
      e.preventDefault();
      const now = Math.floor(Date.now() / 1000);
      ticket.comments.push({
        id: `c-ag-${now}`,
        authorType: 'agent',
        authorName: 'IT Admin (Demo)',
        body: textarea.value.trim(),
        isInternal: internalChk.checked,
        createdAt: now,
      });
      if (!internalChk.checked && !ticket.firstResponseAt) {
        ticket.firstResponseAt = now;
        if (ticket.status === 'open') ticket.status = 'in_progress';
      }
      ticket.updatedAt = now;
      toast(internalChk.checked ? 'Đã lưu ghi chú nội bộ (demo).' : 'Đã gửi phản hồi (demo).');
      renderAgentQueue();
    });
    replyForm.append(textarea, toolbar, docsDetails);
    mainCol.append(replyForm);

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
    const emp = findEmployee(ticket.requesterEmail);
    const itBox = el('div', 'it-context-box');
    itBox.append(el('strong', '', 'Thiết bị & License từ IT Asset'));
    const addDeviceItem = (ul, kind, text) => {
      const li = el('li', 'it-device-item');
      li.append(el('span', 'it-device-kind', kind), el('span', 'it-device-text', text));
      ul.append(li);
    };
    const sub = el('div');
    sub.append(el('div', 'it-emp-head', `${emp.fullName} · ${emp.department}`));
    sub.append(el('div', 'it-emp-sub', emp.email));
    const ul = el('ul', 'it-device-list');
    emp.laptops.forEach(l => addDeviceItem(ul, 'Laptop', `${l.model} (${l.serialNumber})`));
    emp.desktopPcs.forEach(p => addDeviceItem(ul, 'PC', `${p.assetCode} — ${p.model}`));
    emp.monitors.forEach(m => addDeviceItem(ul, 'Màn hình', `${m.assetCode} — ${m.model}`));
    emp.licenses.forEach(lic => addDeviceItem(ul, 'License', lic.softwareName));
    sub.append(ul);
    itBox.append(sub);
    sideCol.append(itBox);

    body.append(mainCol, sideCol);
    nodes.push(body);
    host.replaceChildren(...nodes);
  }

  function showTrackTicket(code, token) {
    const match = state.tickets.find(t =>
      t.ticketCode.toLowerCase() === String(code || '').trim().toLowerCase()
      && t.requesterToken === String(token || '').trim(),
    );
    const host = document.getElementById('track-detail');
    if (!match) {
      host.hidden = true;
      toast('Không tìm thấy mã/token mẫu. Thử bấm gợi ý DSK-2026-0002 bên trên.');
      return;
    }
    host.hidden = false;
    renderTicketConversation(host, match, { onReload: () => showTrackTicket(code, token) });
  }

  function switchToRole(role) {
    if (role === 'admin') {
      state.adminLoggedIn = true;
      syncRoleHeader();
      switchMode('agent');
      toast('Đang xem góc nhìn IT Admin (Hàng đợi xử lý).');
      return;
    }
    state.adminLoggedIn = false;
    syncRoleHeader();
    switchMode(state.employee ? 'submit' : 'submit');
    toast('Đang xem góc nhìn Nhân viên (Cổng OTP tự phục vụ).');
  }

  function bindEvents() {
    document.getElementById('demo-role-admin').addEventListener('click', () => switchToRole('admin'));
    document.getElementById('demo-role-employee').addEventListener('click', () => switchToRole('employee'));
    document.getElementById('demo-reset-btn').addEventListener('click', () => {
      state = createSeedState();
      document.getElementById('otp-request-form').hidden = false;
      document.getElementById('otp-verify-form').hidden = true;
      document.getElementById('submit-result').hidden = true;
      document.getElementById('track-detail').hidden = true;
      document.getElementById('agent-search').value = '';
      document.getElementById('agent-status-filter').value = '';
      syncRoleHeader();
      switchMode('agent');
      toast('Đã đặt lại toàn bộ dữ liệu mẫu.');
    });

    document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => switchMode(btn.dataset.mode)));
    document.getElementById('sso-login-btn').addEventListener('click', () => switchToRole('admin'));
    document.getElementById('logout-btn').addEventListener('click', () => switchToRole('employee'));

    document.querySelectorAll('[data-fill-email]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById('otp-email-input').value = btn.dataset.fillEmail;
      });
    });

    document.querySelectorAll('[data-fill-title]').forEach(btn => {
      btn.addEventListener('click', () => {
        const input = document.getElementById('ticket-title-input');
        input.value = btn.dataset.fillTitle;
        input.dispatchEvent(new Event('input'));
      });
    });

    document.getElementById('otp-request-form').addEventListener('submit', e => {
      e.preventDefault();
      const email = document.getElementById('otp-email-input').value.trim().toLowerCase();
      if (!email) return;
      state.otpEmail = email;
      document.getElementById('otp-request-form').hidden = true;
      document.getElementById('otp-verify-form').hidden = false;
      const info = document.getElementById('otp-sent-info');
      info.replaceChildren(
        document.createTextNode(`Bản demo không gửi email thật. Mã OTP mô phỏng cho ${email}:`),
        el('span', 'demo-otp-code-pill', DEMO_OTP_CODE),
      );
      document.getElementById('otp-code-input').value = DEMO_OTP_CODE;
      toast(`Mã OTP mô phỏng: ${DEMO_OTP_CODE}`);
    });

    document.getElementById('otp-resend-btn').addEventListener('click', () => {
      document.getElementById('otp-code-input').value = DEMO_OTP_CODE;
      toast(`Đã tạo lại mã OTP mô phỏng: ${DEMO_OTP_CODE}`);
    });

    document.getElementById('otp-change-email-btn').addEventListener('click', () => {
      document.getElementById('otp-verify-form').hidden = true;
      document.getElementById('otp-request-form').hidden = false;
    });

    document.getElementById('otp-verify-form').addEventListener('submit', e => {
      e.preventDefault();
      const code = document.getElementById('otp-code-input').value.trim();
      if (code !== DEMO_OTP_CODE) {
        toast(`Trong bản demo hãy nhập mã ${DEMO_OTP_CODE}.`);
        return;
      }
      state.employee = findEmployee(state.otpEmail);
      syncRoleHeader();
      toast(`Xin chào ${state.employee.fullName}!`);
    });

    document.getElementById('employee-logout-btn').addEventListener('click', () => {
      state.employee = null;
      state.selectedMineCode = null;
      document.getElementById('otp-verify-form').hidden = true;
      document.getElementById('otp-request-form').hidden = false;
      syncRoleHeader();
      switchMode('submit');
    });

    document.getElementById('ticket-title-input').addEventListener('input', e => {
      const q = e.target.value.trim();
      const box = document.getElementById('docs-suggest-box');
      if (q.length < 3) { box.hidden = true; return; }
      const items = searchDocs(q);
      if (!items.length) { box.hidden = true; return; }
      box.hidden = false;
      document.getElementById('docs-suggest-list').replaceChildren(...items.map(item => {
        const row = el('div', 'suggest-item');
        row.append(el('span', '', item.title));
        const a = el('a', '', 'Xem hướng dẫn ↗');
        a.href = item.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        row.append(a);
        return row;
      }));
    });

    document.getElementById('submit-form').addEventListener('submit', e => {
      e.preventDefault();
      if (!state.employee) return;
      const form = e.currentTarget;
      const fd = new FormData(form);
      const priority = String(fd.get('priority') || 'medium');
      const sla = SLA_MINS[priority] || SLA_MINS.medium;
      const now = Math.floor(Date.now() / 1000);
      const ticketCode = `DSK-2026-${String(state.nextTicketSeq++).padStart(4, '0')}`;
      const token = `demo-track-${String(state.nextTicketSeq - 1).padStart(4, '0')}`;
      const newTicket = {
        id: `demo-t-${now}`,
        ticketCode,
        title: String(fd.get('title') || '').trim(),
        description: String(fd.get('description') || '').trim(),
        category: String(fd.get('category') || 'support'),
        priority,
        status: 'open',
        requesterName: state.employee.fullName,
        requesterEmail: state.employee.email,
        requesterToken: token,
        assigneeId: null,
        assigneeName: null,
        firstResponseAt: null,
        firstResponseDueAt: now + sla.firstResponse * 60,
        resolutionDueAt: now + sla.resolution * 60,
        resolvedAt: null,
        csatScore: null,
        itAssetTicketCode: null,
        createdAt: now,
        updatedAt: now,
        comments: [],
      };
      state.tickets.unshift(newTicket);
      state.selectedId = newTicket.id;
      state.selectedMineCode = newTicket.ticketCode;
      form.reset();
      document.getElementById('docs-suggest-box').hidden = true;

      const box = document.getElementById('submit-result');
      box.hidden = false;
      const openMine = el('button', 'btn-info btn-sm', 'Mở Ticket của tôi');
      openMine.type = 'button';
      openMine.addEventListener('click', () => switchMode('mine'));
      const openAdmin = el('button', 'btn-ghost btn-sm', 'Xem trên Hàng đợi IT Admin');
      openAdmin.type = 'button';
      openAdmin.addEventListener('click', () => switchToRole('admin'));
      const actions = el('div', 'inline-row');
      actions.style.marginTop = '10px';
      actions.style.marginBottom = '0';
      actions.append(openMine, openAdmin);
      box.replaceChildren(
        el('strong', '', `Đã tạo ticket demo ${ticketCode}`),
        el('p', 'muted', `Token tra cứu: ${token}. Ticket đã xuất hiện trong cả "Ticket của tôi" và "Hàng đợi IT Admin".`),
        actions,
      );
      toast(`Đã tạo ticket mẫu ${ticketCode}`);
    });

    document.getElementById('demo-fill-track-btn').addEventListener('click', () => {
      document.getElementById('track-code-input').value = 'DSK-2026-0002';
      document.getElementById('track-token-input').value = 'demo-track-0002';
      showTrackTicket('DSK-2026-0002', 'demo-track-0002');
    });

    document.getElementById('track-form').addEventListener('submit', e => {
      e.preventDefault();
      const form = e.currentTarget;
      showTrackTicket(form.ticketCode.value, form.token.value);
    });

    document.getElementById('agent-status-filter').addEventListener('change', renderAgentQueue);
    document.getElementById('agent-search').addEventListener('input', renderAgentQueue);
  }

  bindEvents();
  syncRoleHeader();
  switchMode('agent');
})();
