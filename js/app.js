(() => {
  const BROWSER_LOCK_KEY = '__crimson_ivory_locked_identity__';
  const LUXURY_AVATAR_COLORS = ['#8B1E24', '#5C1A1B', '#7A3E3E', '#4A2525', '#9E2A2B', '#3D1E22'];

  let state = {
    currentUser: null,
    users: [],
    messages: [],
    activeDmUserId: null
  };

  // --- TIỆN ÍCH ---
  function getInitials(name) {
    if (!name) return '??';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function generateLoginKey() {
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    const hex = Array.from(arr, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return `USR-${hex.slice(0, 6)}-${hex.slice(6, 12)}-${hex.slice(12, 18)}`;
  }

  function formatTime(ts) {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
    });
  }

  // Bộ render nội dung tin nhắn tách biệt để tương lai dễ mở rộng ảnh/file/audio
  function renderMessagePayload(msg) {
    switch (msg.msgType) {
      case 'txt':
      default:
        const div = document.createElement('div');
        div.className = 'msg-body';
        div.textContent = msg.payload?.v || '';
        return div.outerHTML;
      // Tương lai mở rộng:
      // case 'img': return `<img src="${msg.payload.v}" class="msg-img" />`;
    }
  }

  // --- KHỞI TẠO & KHÓA TRÌNH DUYỆT ---
  async function init() {
    bindEvents();
    const lockedSession = localStorage.getItem(BROWSER_LOCK_KEY);

    if (!lockedSession) {
      document.getElementById('auth-screen').classList.remove('hidden');
      return;
    }

    try {
      const { userId, loginKey } = JSON.parse(lockedSession);
      await syncAllData();
      const found = state.users.find(u => u.id === userId && u.loginKey === loginKey);

      if (!found) {
        // Trường hợp tài khoản đã bị Admin xóa vĩnh viễn -> Mở khóa trình duyệt
        localStorage.removeItem(BROWSER_LOCK_KEY);
        document.getElementById('auth-screen').classList.remove('hidden');
        document.getElementById('auth-status').textContent = 'Tài khoản gắn với trình duyệt này không còn tồn tại.';
        return;
      }

      state.currentUser = found;
      enterApp();
    } catch (err) {
      console.error(err);
      alert('Không thể kết nối kho dữ liệu GitHub. Vui lòng kiểm tra cấu hình Token/Repo.');
    }
  }

  async function syncAllData() {
    const [users, messages] = await Promise.all([
      GitHubDB.getUsers(),
      GitHubDB.getMessages()
    ]);
    state.users = users;
    state.messages = messages;
    if (state.currentUser) {
      state.currentUser = state.users.find(u => u.id === state.currentUser.id) || state.currentUser;
    }
  }

  function enterApp() {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');

    if (state.currentUser.role === 'adm') {
      document.querySelectorAll('.admin-only').forEach(el => el.classList.remove('hidden'));
    }

    renderSidebarProfile();
    renderProfilePage();
    renderFeed();
    renderDmUserList();
    if (state.currentUser.role === 'adm') renderAdminPanel();
  }

  // --- XỬ LÝ ĐĂNG KÝ / ĐĂNG NHẬP LẦN ĐẦU ---
  async function handleRegister(e) {
    e.preventDefault();
    const statusEl = document.getElementById('auth-status');
    const name = document.getElementById('reg-name').value.trim();
    const bio = document.getElementById('reg-bio').value.trim();
    if (!name) return;

    statusEl.textContent = 'Đang khởi tạo danh tính & mã hóa lên GitHub...';
    const newUser = {
      id: 'u_' + Date.now(),
      loginKey: generateLoginKey(),
      displayName: name,
      avatarColor: LUXURY_AVATAR_COLORS[Math.floor(Math.random() * LUXURY_AVATAR_COLORS.length)],
      bio: bio || 'Thành viên mới',
      role: 'usr',
      createdAt: Date.now()
    };

    try {
      state.users = await GitHubDB.mutateUsers(users => [...users, newUser]);
      state.currentUser = newUser;
      // Khóa cứng trình duyệt vào tài khoản vừa tạo
      localStorage.setItem(BROWSER_LOCK_KEY, JSON.stringify({
        userId: newUser.id,
        loginKey: newUser.loginKey
      }));
      await syncAllData();
      enterApp();
    } catch (err) {
      statusEl.textContent = 'Lỗi kết nối GitHub: ' + err.message;
    }
  }

  async function handleLoginWithKey(e) {
    e.preventDefault();
    const statusEl = document.getElementById('auth-status');
    const inputKey = document.getElementById('login-key-input').value.trim();
    if (!inputKey) return;

    statusEl.textContent = 'Đang xác thực mã Key...';
    try {
      await syncAllData();
      let matchedUser = state.users.find(u => u.loginKey === inputKey);

      // Nếu nhập đúng ADMIN_MASTER_KEY lần đầu và chưa có tài khoản Admin -> Tự động khởi tạo Admin
      if (!matchedUser && inputKey === APP_CONFIG.ADMIN_MASTER_KEY) {
        const adminUser = {
          id: 'u_admin_root',
          loginKey: APP_CONFIG.ADMIN_MASTER_KEY,
          displayName: 'Quản Trị Viên',
          avatarColor: '#8B1E24',
          bio: 'Người quản lý hệ thống',
          role: 'adm',
          createdAt: Date.now()
        };
        state.users = await GitHubDB.mutateUsers(users => [...users, adminUser]);
        matchedUser = adminUser;
      }

      if (!matchedUser) {
        statusEl.textContent = 'Mã Key không hợp lệ hoặc không tồn tại.';
        return;
      }

      state.currentUser = matchedUser;
      localStorage.setItem(BROWSER_LOCK_KEY, JSON.stringify({
        userId: matchedUser.id,
        loginKey: matchedUser.loginKey
      }));
      enterApp();
    } catch (err) {
      statusEl.textContent = 'Lỗi xác thực: ' + err.message;
    }
  }

  // --- HIỂN THỊ GIAO DIỆN ---
  function renderSidebarProfile() {
    const u = state.currentUser;
    const avatarEl = document.getElementById('my-avatar');
    avatarEl.textContent = getInitials(u.displayName);
    avatarEl.style.backgroundColor = u.avatarColor;
    document.getElementById('my-display-name').textContent = u.displayName;
    document.getElementById('my-role-badge').textContent = u.role === 'adm' ? 'Quản trị viên (Admin)' : 'Thành viên';
  }

  function renderProfilePage() {
    const u = state.currentUser;
    const prev = document.getElementById('profile-avatar-preview');
    prev.textContent = getInitials(u.displayName);
    prev.style.backgroundColor = u.avatarColor;

    document.getElementById('edit-display-name').value = u.displayName;
    document.getElementById('edit-avatar-color').value = u.avatarColor;
    document.getElementById('edit-bio').value = u.bio || '';
    document.getElementById('my-secret-key').dataset.realKey = u.loginKey;
    document.getElementById('my-secret-key').textContent = '••••••••••••••••••••';
  }

  function createMessageCardHTML(msg, isAdminMonitor = false) {
    const sender = state.users.find(u => u.id === msg.senderId) || {
      displayName: 'Tài khoản đã xóa',
      avatarColor: '#555555'
    };
    const isMine = msg.senderId === state.currentUser.id;
    const isAdmin = state.currentUser.role === 'adm';
    const hasHistory = Array.isArray(msg.editHistory) && msg.editHistory.length > 0;

    let bodyHTML = '';
    if (msg.isRecalled) {
      bodyHTML = `<div class="msg-body recalled-notice">Tin nhắn đã được thu hồi.</div>`;
      if (isAdmin) {
        bodyHTML += `
          <div class="admin-ghost-view">
            <strong>[Admin - Nội dung gốc trước thu hồi]:</strong>
            ${renderMessagePayload(msg)}
          </div>`;
      }
    } else {
      bodyHTML = renderMessagePayload(msg);
    }

    let recipientLabel = '';
    if (isAdminMonitor && msg.recipientId) {
      const rec = state.users.find(u => u.id === msg.recipientId);
      recipientLabel = ` ➔ <strong>${rec ? rec.displayName : 'Unknown'}</strong> (Nhắn riêng)`;
    }

    return `
      <div class="msg-card ${msg.isRecalled ? 'recalled' : ''}">
        <div class="msg-header">
          <div class="msg-author">
            <div class="avatar" style="background:${sender.avatarColor}">${getInitials(sender.displayName)}</div>
            <div>
              <strong>${sender.displayName}</strong>${recipientLabel}
              <div class="msg-meta">${formatTime(msg.timestamp)} ${hasHistory ? '(đã chỉnh sửa)' : ''}</div>
            </div>
          </div>
        </div>
        ${bodyHTML}
        <div class="msg-footer">
          ${hasHistory ? `<button class="msg-action-btn" data-action="history" data-id="${msg.id}">Xem lịch sử sửa (${msg.editHistory.length})</button>` : ''}
          ${isMine && !msg.isRecalled ? `<button class="msg-action-btn" data-action="edit" data-id="${msg.id}">Chỉnh sửa</button>` : ''}
          ${isMine && !msg.isRecalled ? `<button class="msg-action-btn" data-action="recall" data-id="${msg.id}">Thu hồi</button>` : ''}
          ${isAdmin ? `<button class="msg-action-btn" style="color:var(--danger)" data-action="admin-delete-msg" data-id="${msg.id}">[Admin] Xóa vĩnh viễn</button>` : ''}
        </div>
      </div>
    `;
  }

  function renderFeed() {
    const publicMsgs = state.messages
      .filter(m => !m.recipientId)
      .sort((a, b) => b.timestamp - a.timestamp);

    const container = document.getElementById('feed-list');
    container.innerHTML = publicMsgs.length
      ? publicMsgs.map(m => createMessageCardHTML(m)).join('')
      : '<p class="sub-info">Chưa có bài viết nào trên bảng tin chung.</p>';
  }

  function renderDmUserList() {
    const others = state.users.filter(u => u.id !== state.currentUser.id);
    const listEl = document.getElementById('dm-user-list');
    listEl.innerHTML = others.map(u => `
      <div class="dm-user-item ${state.activeDmUserId === u.id ? 'active' : ''}" data-dm-user="${u.id}">
        <div class="avatar" style="background:${u.avatarColor}; width:32px; height:32px; font-size:0.8rem;">
          ${getInitials(u.displayName)}
        </div>
        <div>
          <div style="font-weight:600; font-size:0.88rem;">${u.displayName}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${u.bio || ''}</div>
        </div>
      </div>
    `).join('');
  }

  function renderDmConversation() {
    if (!state.activeDmUserId) return;
    const partner = state.users.find(u => u.id === state.activeDmUserId);
    document.getElementById('dm-chat-header').textContent = `Đang trò chuyện riêng với: ${partner ? partner.displayName : ''}`;
    document.getElementById('dm-composer').classList.remove('hidden');

    const thread = state.messages
      .filter(m =>
        (m.senderId === state.currentUser.id && m.recipientId === state.activeDmUserId) ||
        (m.senderId === state.activeDmUserId && m.recipientId === state.currentUser.id)
      )
      .sort((a, b) => a.timestamp - b.timestamp);

    const msgBox = document.getElementById('dm-messages');
    msgBox.innerHTML = thread.length
      ? thread.map(m => createMessageCardHTML(m)).join('')
      : '<p class="sub-info">Hãy gửi lời chào đầu tiên...</p>';
    msgBox.scrollTop = msgBox.scrollHeight;
  }

  function renderAdminPanel() {
    // 1. Bảng User + Login Key
    const tbody = document.getElementById('admin-users-tbody');
    tbody.innerHTML = state.users.map(u => `
      <tr>
        <td><strong>${u.displayName}</strong><br><small>${u.bio || ''}</small></td>
        <td>${u.role === 'adm' ? 'Admin' : 'Thành viên'}</td>
        <td><code>${u.loginKey}</code></td>
        <td>
          ${u.role !== 'adm'
            ? `<button class="btn-danger" data-action="admin-delete-user" data-id="${u.id}">Xóa tài khoản</button>`
            : '<span class="sub-info">Tài khoản gốc</span>'}
        </td>
      </tr>
    `).join('');

    // 2. Toàn bộ tin nhắn (kể cả DM và tin thu hồi)
    const allSorted = [...state.messages].sort((a, b) => b.timestamp - a.timestamp);
    document.getElementById('admin-all-messages').innerHTML = allSorted
      .map(m => createMessageCardHTML(m, true))
      .join('');
  }

  // --- TÁC VỤ GỬI / SỬA / THU HỒI TIN NHẮN ---
  async function sendMessage(text, recipientId = null) {
    if (!text.trim()) return;
    const newMsg = {
      id: 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      senderId: state.currentUser.id,
      recipientId,
      msgType: 'txt',
      payload: { v: text.trim(), meta: {} },
      isRecalled: 0,
      editHistory: [],
      timestamp: Date.now()
    };

    state.messages = await GitHubDB.mutateMessages(list => [...list, newMsg]);
    refreshAllViews();
  }

  async function editMessage(msgId) {
    const target = state.messages.find(m => m.id === msgId);
    if (!target) return;
    const newText = prompt('Nhập nội dung chỉnh sửa mới:', target.payload.v);
    if (newText === null || !newText.trim() || newText.trim() === target.payload.v) return;

    state.messages = await GitHubDB.mutateMessages(list =>
      list.map(m => {
        if (m.id !== msgId) return m;
        const history = Array.isArray(m.editHistory) ? [...m.editHistory] : [];
        history.push({ v: m.payload.v, t: Date.now() });
        return {
          ...m,
          payload: { ...m.payload, v: newText.trim() },
          editHistory: history
        };
      })
    );
    refreshAllViews();
  }

  async function recallMessage(msgId) {
    if (!confirm('Thu hồi tin nhắn này? (Người dùng thường sẽ không thấy nội dung nữa)')) return;
    state.messages = await GitHubDB.mutateMessages(list =>
      list.map(m => (m.id === msgId ? { ...m, isRecalled: 1 } : m))
    );
    refreshAllViews();
  }

  function showEditHistory(msgId) {
    const target = state.messages.find(m => m.id === msgId);
    if (!target || !target.editHistory?.length) return;

    const listEl = document.getElementById('history-list');
    listEl.innerHTML = target.editHistory.map((h, idx) => `
      <div class="history-item">
        <div class="msg-meta">Phiên bản #${idx + 1} — Sửa lúc ${formatTime(h.t)}</div>
        <div>${h.v}</div>
      </div>
    `).join('');
    document.getElementById('history-modal').classList.remove('hidden');
  }

  function refreshAllViews() {
    renderFeed();
    renderDmUserList();
    renderDmConversation();
    if (state.currentUser.role === 'adm') renderAdminPanel();
  }

  // --- GẮN SỰ KIỆN ---
  function bindEvents() {
    // Chuyển tab Auth
    document.querySelectorAll('[data-auth-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-auth-tab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.dataset.authTab;
        document.getElementById('register-form').classList.toggle('hidden', tab !== 'register');
        document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
      });
    });

    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('login-form').addEventListener('submit', handleLoginWithKey);

    // Chuyển Theme (Sáng / Tối / Tương phản)
    document.querySelectorAll('[data-set-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.documentElement.setAttribute('data-theme', btn.dataset.setTheme);
        document.querySelectorAll('[data-set-theme]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Điều hướng Sidebar
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const view = btn.dataset.view;
        document.querySelectorAll('.view-section').forEach(sec => sec.classList.add('hidden'));
        document.getElementById(`view-${view}`).classList.remove('hidden');
      });
    });

    // Đồng bộ thủ công
    document.getElementById('btn-sync').addEventListener('click', async () => {
      await syncAllData();
      refreshAllViews();
    });

    // Đăng bài chung
    document.getElementById('btn-post-feed').addEventListener('click', async () => {
      const input = document.getElementById('feed-input');
      await sendMessage(input.value, null);
      input.value = '';
    });

    // Chọn người nhắn riêng
    document.getElementById('dm-user-list').addEventListener('click', e => {
      const item = e.target.closest('[data-dm-user]');
      if (!item) return;
      state.activeDmUserId = item.dataset.dmUser;
      renderDmUserList();
      renderDmConversation();
    });

    // Gửi tin nhắn riêng
    document.getElementById('btn-send-dm').addEventListener('click', async () => {
      const input = document.getElementById('dm-input');
      if (!state.activeDmUserId) return;
      await sendMessage(input.value, state.activeDmUserId);
      input.value = '';
    });

    // Lưu cập nhật hồ sơ cá nhân (Chỉ được đổi tên nick, màu, bio - không đổi tài khoản)
    document.getElementById('btn-save-profile').addEventListener('click', async () => {
      const newName = document.getElementById('edit-display-name').value.trim();
      const newColor = document.getElementById('edit-avatar-color').value;
      const newBio = document.getElementById('edit-bio').value.trim();
      if (!newName) return alert('Tên hiển thị không được để trống.');

      state.users = await GitHubDB.mutateUsers(users =>
        users.map(u =>
          u.id === state.currentUser.id
            ? { ...u, displayName: newName, avatarColor: newColor, bio: newBio }
            : u
        )
      );
      state.currentUser = state.users.find(u => u.id === state.currentUser.id);
      renderSidebarProfile();
      renderProfilePage();
      refreshAllViews();
      alert('Đã cập nhật hồ sơ thành công.');
    });

    // Hiện / Copy Key cá nhân
    document.getElementById('btn-toggle-key').addEventListener('click', () => {
      const codeEl = document.getElementById('my-secret-key');
      const isHidden = codeEl.textContent.startsWith('••');
      codeEl.textContent = isHidden ? codeEl.dataset.realKey : '••••••••••••••••••••';
    });

    document.getElementById('btn-copy-key').addEventListener('click', () => {
      navigator.clipboard.writeText(state.currentUser.loginKey);
      alert('Đã sao chép mã Key đăng nhập vào bộ nhớ tạm.');
    });

    // Admin: Xóa hàng loạt theo thời gian
    document.getElementById('btn-admin-purge').addEventListener('click', async () => {
      const hours = Number(document.getElementById('purge-timeframe').value);
      if (!confirm('Hành động này sẽ xóa vĩnh viễn dữ liệu khỏi file GitHub. Tiếp tục?')) return;

      const cutoff = hours === 0 ? Infinity : Date.now() - hours * 3600 * 1000;
      state.messages = await GitHubDB.mutateMessages(list =>
        hours === 0 ? [] : list.filter(m => m.timestamp >= cutoff)
      );
      refreshAllViews();
      alert('Đã dọn dẹp dữ liệu thành công.');
    });

    // Delegation cho các nút trên từng tin nhắn & bảng Admin
    document.body.addEventListener('click', async e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;

      if (action === 'edit') await editMessage(id);
      if (action === 'recall') await recallMessage(id);
      if (action === 'history') showEditHistory(id);

      if (action === 'admin-delete-msg' && state.currentUser.role === 'adm') {
        if (!confirm('Xóa vĩnh viễn tin nhắn này?')) return;
        state.messages = await GitHubDB.mutateMessages(list => list.filter(m => m.id !== id));
        refreshAllViews();
      }

      if (action === 'admin-delete-user' && state.currentUser.role === 'adm') {
        if (!confirm('Xóa vĩnh viễn tài khoản này?')) return;
        state.users = await GitHubDB.mutateUsers(list => list.filter(u => u.id !== id));
        refreshAllViews();
      }
    });

    document.getElementById('btn-close-history').addEventListener('click', () => {
      document.getElementById('history-modal').classList.add('hidden');
    });
  }

  init();
})();