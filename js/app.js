(() => {
  const BROWSER_LOCK_KEY = '__crimson_ivory_locked_identity__';
  const LUXURY_AVATAR_COLORS = ['#8B1E24', '#5C1A1B', '#7A3E3E', '#4A2525', '#9E2A2B', '#3D1E22'];

  let state = {
    currentUser: null,
    users: [],
    messages: [],
    settings: {
      globalChatLocked: false,
      chatWhitelist: [],
      registrationLocked: false
    },
    activeDmUserId: null,
    pendingFeedImage: null,
    pendingDmImage: null,
    pollTimer: null,
    isSyncing: false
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
    return `LIEM-${hex.slice(0, 6)}-${hex.slice(6, 12)}-${hex.slice(12, 18)}`;
  }

  function formatTime(ts) {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  // Kiểm tra quyền gửi tin của tài khoản hiện tại
  function getChatRestrictionReason() {
    const u = state.currentUser;
    if (!u) return 'Chưa xác thực danh tính.';
    if (u.role === 'adm') return null;
    if (u.isBanned) {
      return 'Tài khoản của bạn đã bị Quản trị viên cấm chat. Bạn vẫn có thể xem các cuộc hội thoại.';
    }
    if (state.settings.globalChatLocked && !state.settings.chatWhitelist.includes(u.id)) {
      return 'Hệ thống đang bật chế độ cấm chat toàn cục để tránh spam. Chỉ những tài khoản được Admin mở quyền mới có thể gửi tin.';
    }
    return null;
  }

  function compressImageFile(file, maxDimension = 1080, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width > height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function renderMessagePayload(msg) {
    if (msg.msgType === 'img') {
      const caption = msg.payload?.meta?.caption
        ? `<div class="msg-body">${escapeHtml(msg.payload.meta.caption)}</div>`
        : '';
      return `
        ${caption}
        <div class="msg-image-wrap" data-encrypted-src="${escapeHtml(msg.payload?.v || '')}">
          <span class="msg-image-loading">Đang giải mã hình ảnh...</span>
        </div>
      `;
    }
    return `<div class="msg-body">${escapeHtml(msg.payload?.v || '')}</div>`;
  }

  function hydrateEncryptedImages(container = document) {
    container.querySelectorAll('[data-encrypted-src]').forEach(async wrapper => {
      const assetPath = wrapper.dataset.encryptedSrc;
      if (!assetPath || wrapper.dataset.loaded === '1') return;
      wrapper.dataset.loaded = '1';

      try {
        const dataUrl = await GitHubDB.readEncryptedAsset(assetPath);
        const img = document.createElement('img');
        img.src = dataUrl;
        img.className = 'msg-image';
        img.alt = 'Encrypted media';
        img.addEventListener('click', () => window.open(dataUrl, '_blank'));
        wrapper.innerHTML = '';
        wrapper.appendChild(img);
      } catch (err) {
        wrapper.innerHTML = `<span class="msg-image-loading">Không thể tải hình ảnh.</span>`;
      }
    });
  }

  // --- KHỞI TẠO & KHÓA TRÌNH DUYỆT ---
  async function init() {
    bindEvents();
    const lockedSession = localStorage.getItem(BROWSER_LOCK_KEY);

    if (!lockedSession) {
      document.getElementById('auth-screen').classList.remove('hidden');
      try {
        const settingsRes = await GitHubDB.getSettings(false);
        state.settings = settingsRes.data;
        applyRegistrationLockUI();
      } catch (err) {
        console.warn('Không tải được trạng thái khóa hệ thống:', err.message);
      }
      return;
    }

    try {
      const { userId, loginKey } = JSON.parse(lockedSession);
      await syncAllData(false);
      const found = state.users.find(u => u.id === userId && u.loginKey === loginKey);

      if (!found) {
        localStorage.removeItem(BROWSER_LOCK_KEY);
        document.getElementById('auth-screen').classList.remove('hidden');
        applyRegistrationLockUI();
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

  function applyRegistrationLockUI() {
    const regTab = document.querySelector('[data-auth-tab="register"]');
    const loginTab = document.querySelector('[data-auth-tab="login"]');
    const notice = document.getElementById('auth-lock-notice');

    if (state.settings.registrationLocked) {
      notice.classList.remove('hidden');
      regTab.disabled = true;
      regTab.style.opacity = '0.45';
      regTab.style.cursor = 'not-allowed';
      loginTab.click();
    } else {
      notice.classList.add('hidden');
      regTab.disabled = false;
      regTab.style.opacity = '1';
      regTab.style.cursor = 'pointer';
    }
  }

  async function syncAllData(useEtag = true) {
    if (state.isSyncing) return false;
    state.isSyncing = true;
    const dot = document.getElementById('sync-indicator');
    if (dot) dot.classList.add('syncing');

    try {
      const [usersRes, msgsRes, settingsRes] = await Promise.all([
        GitHubDB.getUsers(useEtag),
        GitHubDB.getMessages(useEtag),
        GitHubDB.getSettings(useEtag)
      ]);

      const changed = !usersRes.notModified || !msgsRes.notModified || !settingsRes.notModified;
      if (changed) {
        state.users = usersRes.data;
        state.messages = msgsRes.data;
        state.settings = settingsRes.data;
        if (state.currentUser) {
          state.currentUser = state.users.find(u => u.id === state.currentUser.id) || state.currentUser;
        }
      }
      return changed;
    } finally {
      state.isSyncing = false;
      if (dot) dot.classList.remove('syncing');
    }
  }

  function startAutoPolling() {
    stopAutoPolling();
    const toggle = document.getElementById('toggle-auto-poll');
    if (!toggle || !toggle.checked) return;

    state.pollTimer = setInterval(async () => {
      if (document.hidden || !state.currentUser) return;
      try {
        const hasNewData = await syncAllData(true);
        if (hasNewData) {
          renderSidebarProfile();
          refreshAllViews();
        }
      } catch (err) {
        console.warn('Auto-poll skipped:', err.message);
      }
    }, APP_CONFIG.POLL_INTERVAL_MS || 6000);
  }

  function stopAutoPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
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
    refreshAllViews();
    startAutoPolling();
  }

  // --- ĐĂNG KÝ / ĐĂNG NHẬP ---
  async function handleRegister(e) {
    e.preventDefault();
    const statusEl = document.getElementById('auth-status');
    const name = document.getElementById('reg-name').value.trim();
    const bio = document.getElementById('reg-bio').value.trim();
    if (!name) return;

    statusEl.textContent = 'Đang kiểm tra trạng thái hệ thống...';
    try {
      const latestSettings = await GitHubDB.getSettings(false);
      state.settings = latestSettings.data;
      if (state.settings.registrationLocked) {
        applyRegistrationLockUI();
        statusEl.textContent = 'Admin đã khóa chức năng tạo tài khoản mới.';
        return;
      }

      statusEl.textContent = 'Đang khởi tạo danh tính & mã hóa lên GitHub...';
      const newUser = {
        id: 'u_' + Date.now(),
        loginKey: generateLoginKey(),
        displayName: name,
        avatarColor: LUXURY_AVATAR_COLORS[Math.floor(Math.random() * LUXURY_AVATAR_COLORS.length)],
        bio: bio || 'Thành viên mới',
        role: 'usr',
        createdAt: Date.now(),
        isBanned: false
      };

      state.users = await GitHubDB.mutateUsers(users => [...users, newUser]);
      state.currentUser = newUser;
      localStorage.setItem(BROWSER_LOCK_KEY, JSON.stringify({
        userId: newUser.id,
        loginKey: newUser.loginKey
      }));
      await syncAllData(false);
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
      await syncAllData(false);
      const adminSecret = APP_CONFIG.getAdminKey();
      let matchedUser = state.users.find(u => u.loginKey === inputKey);

      if (!matchedUser && adminSecret && inputKey === adminSecret) {
        const existingAdmin = state.users.find(u => u.role === 'adm');

        if (existingAdmin) {
          state.users = await GitHubDB.mutateUsers(users =>
            users.map(u => (u.id === existingAdmin.id ? { ...u, loginKey: adminSecret } : u))
          );
          matchedUser = state.users.find(u => u.id === existingAdmin.id);
        } else {
          const adminUser = {
            id: 'u_admin_root',
            loginKey: adminSecret,
            displayName: 'Quản Trị Viên',
            avatarColor: '#8B1E24',
            bio: 'Người quản lý hệ thống',
            role: 'adm',
            createdAt: Date.now(),
            isBanned: false
          };
          state.users = await GitHubDB.mutateUsers(users => [...users, adminUser]);
          matchedUser = adminUser;
        }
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

  // --- HIỂN THỊ GIAO DIỆN & TRẠNG THÁI KHÓA CHAT ---
  function updateComposerAccessUI() {
    const reason = getChatRestrictionReason();
    const feedBanner = document.getElementById('feed-lock-banner');
    const feedBox = document.getElementById('feed-composer-box');
    const dmBanner = document.getElementById('dm-lock-banner');
    const dmBox = document.getElementById('dm-composer');

    if (reason) {
      feedBanner.textContent = reason;
      feedBanner.classList.remove('hidden');
      feedBox.classList.add('hidden');

      if (state.activeDmUserId) {
        dmBanner.textContent = reason;
        dmBanner.classList.remove('hidden');
      } else {
        dmBanner.classList.add('hidden');
      }
      dmBox.classList.add('hidden');
    } else {
      feedBanner.classList.add('hidden');
      feedBox.classList.remove('hidden');
      dmBanner.classList.add('hidden');
      if (state.activeDmUserId) dmBox.classList.remove('hidden');
    }
  }

  function renderSidebarProfile() {
    const u = state.currentUser;
    const avatarEl = document.getElementById('my-avatar');
    avatarEl.textContent = getInitials(u.displayName);
    avatarEl.style.backgroundColor = u.avatarColor;
    document.getElementById('my-display-name').textContent = u.displayName;
    document.getElementById('my-role-badge').textContent =
      u.role === 'adm' ? 'Quản trị viên (Admin)' : u.isBanned ? 'Bị hạn chế chat' : 'Thành viên';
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
    const canModifyOwn = isMine && !msg.isRecalled && !getChatRestrictionReason();
    const canEdit = canModifyOwn && msg.msgType === 'txt';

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
      recipientLabel = ` ➔ <strong>${escapeHtml(rec ? rec.displayName : 'Unknown')}</strong> (Nhắn riêng)`;
    }

    return `
      <div class="msg-card ${msg.isRecalled ? 'recalled' : ''}">
        <div class="msg-header">
          <div class="msg-author">
            <div class="avatar" style="background:${sender.avatarColor}">${getInitials(sender.displayName)}</div>
            <div>
              <strong>${escapeHtml(sender.displayName)}</strong>${recipientLabel}
              <div class="msg-meta">${formatTime(msg.timestamp)} ${hasHistory ? '(đã chỉnh sửa)' : ''}</div>
            </div>
          </div>
        </div>
        ${bodyHTML}
        <div class="msg-footer">
          ${hasHistory ? `<button class="msg-action-btn" data-action="history" data-id="${msg.id}">Xem lịch sử sửa (${msg.editHistory.length})</button>` : ''}
          ${canEdit ? `<button class="msg-action-btn" data-action="edit" data-id="${msg.id}">Chỉnh sửa</button>` : ''}
          ${canModifyOwn ? `<button class="msg-action-btn" data-action="recall" data-id="${msg.id}">Thu hồi</button>` : ''}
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
    hydrateEncryptedImages(container);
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
          <div style="font-weight:600; font-size:0.88rem;">${escapeHtml(u.displayName)}</div>
          <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(u.bio || '')}</div>
        </div>
      </div>
    `).join('');
  }

  function renderDmConversation() {
    if (!state.activeDmUserId) return;
    const partner = state.users.find(u => u.id === state.activeDmUserId);
    document.getElementById('dm-chat-header').textContent = `Đang trò chuyện riêng với: ${partner ? partner.displayName : ''}`;
    updateComposerAccessUI();

    const thread = state.messages
      .filter(m =>
        (m.senderId === state.currentUser.id && m.recipientId === state.activeDmUserId) ||
        (m.senderId === state.activeDmUserId && m.recipientId === state.currentUser.id)
      )
      .sort((a, b) => a.timestamp - b.timestamp);

    const msgBox = document.getElementById('dm-messages');
    const wasNearBottom = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 80;

    msgBox.innerHTML = thread.length
      ? thread.map(m => createMessageCardHTML(m)).join('')
      : '<p class="sub-info">Hãy gửi lời chào đầu tiên...</p>';
    hydrateEncryptedImages(msgBox);

    if (wasNearBottom) msgBox.scrollTop = msgBox.scrollHeight;
  }

  function renderAdminPanel() {
    // 1. Nút điều khiển chính sách hệ thống
    const btnRegLock = document.getElementById('btn-toggle-reg-lock');
    btnRegLock.textContent = state.settings.registrationLocked
      ? 'Đang KHÓA tạo acc (Bấm để mở)'
      : 'Đang MỞ tạo acc (Bấm để khóa)';
    btnRegLock.className = state.settings.registrationLocked ? 'btn-primary' : 'btn-outline';

    const btnChatLock = document.getElementById('btn-toggle-chat-lock');
    btnChatLock.textContent = state.settings.globalChatLocked
      ? 'Đang CẤM CHAT toàn cục (Bấm để mở)'
      : 'Đang MỞ CHAT toàn cục (Bấm để khóa)';
    btnChatLock.className = state.settings.globalChatLocked ? 'btn-danger' : 'btn-outline';

    // 2. Danh sách thành viên + Ban / Whitelist / Đổi tên / Xóa
    const tbody = document.getElementById('admin-users-tbody');
    tbody.innerHTML = state.users.map(u => {
      const isWhitelisted = state.settings.chatWhitelist.includes(u.id);
      const statusBadges = u.role === 'adm'
        ? '<span class="badge-tag whitelisted">Admin</span>'
        : `
          ${u.isBanned ? '<span class="badge-tag banned">Bị cấm chat</span>' : '<span class="badge-tag">Bình thường</span>'}
          ${isWhitelisted ? '<span class="badge-tag whitelisted">Mở chat khi khóa</span>' : ''}
        `;

      const isCurrentSelf = u.id === state.currentUser.id && u.loginKey === state.currentUser.loginKey;
      const actionButtons = u.role === 'adm'
        ? `
          <div class="admin-actions-cell">
            <button class="btn-outline" data-action="admin-rename-user" data-id="${u.id}">Sửa tên</button>
            ${!isCurrentSelf
              ? `<button class="btn-danger" data-action="admin-delete-duplicate-admin" data-key="${escapeHtml(u.loginKey)}">Xóa Admin cũ</button>`
              : '<span class="sub-info">Đang dùng</span>'}
          </div>
        `
        : `
          <div class="admin-actions-cell">
            <button class="btn-outline" data-action="admin-rename-user" data-id="${u.id}">Sửa tên</button>
            <button class="${u.isBanned ? 'btn-primary' : 'btn-danger'}" data-action="admin-toggle-ban" data-id="${u.id}">
              ${u.isBanned ? 'Gỡ ban' : 'Ban acc'}
            </button>
            <button class="${isWhitelisted ? 'btn-primary' : 'btn-outline'}" data-action="admin-toggle-whitelist" data-id="${u.id}">
              ${isWhitelisted ? 'Tắt mở chat riêng' : 'Mở chat riêng'}
            </button>
            <button class="btn-danger" data-action="admin-delete-user" data-id="${u.id}">Xóa</button>
          </div>
        `;

      return `
        <tr>
          <td>
            <strong>${escapeHtml(u.displayName)}</strong><br>
            <small>${escapeHtml(u.bio || '')}</small>
          </td>
          <td>${statusBadges}</td>
          <td><code>${escapeHtml(u.loginKey)}</code></td>
          <td>${actionButtons}</td>
        </tr>
      `;
    }).join('');

    // 3. Nhật ký toàn bộ tin nhắn
    const allSorted = [...state.messages].sort((a, b) => b.timestamp - a.timestamp);
    const adminContainer = document.getElementById('admin-all-messages');
    adminContainer.innerHTML = allSorted.map(m => createMessageCardHTML(m, true)).join('');
    hydrateEncryptedImages(adminContainer);
  }

  // --- GỬI / SỬA / THU HỒI TIN NHẮN ---
  async function sendMessage(text, recipientId = null, imageDataUrl = null) {
    const restriction = getChatRestrictionReason();
    if (restriction) {
      alert(restriction);
      return;
    }

    const trimmed = (text || '').trim();
    if (!trimmed && !imageDataUrl) return;

    let newMsg;
    if (imageDataUrl) {
      const assetPath = await GitHubDB.uploadEncryptedAsset(imageDataUrl);
      newMsg = {
        id: 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        senderId: state.currentUser.id,
        recipientId,
        msgType: 'img',
        payload: { v: assetPath, meta: { caption: trimmed } },
        isRecalled: 0,
        editHistory: [],
        timestamp: Date.now()
      };
    } else {
      newMsg = {
        id: 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        senderId: state.currentUser.id,
        recipientId,
        msgType: 'txt',
        payload: { v: trimmed, meta: {} },
        isRecalled: 0,
        editHistory: [],
        timestamp: Date.now()
      };
    }

    state.messages = await GitHubDB.mutateMessages(list => [...list, newMsg]);
    refreshAllViews();
  }

  async function editMessage(msgId) {
    const restriction = getChatRestrictionReason();
    if (restriction) return alert(restriction);

    const target = state.messages.find(m => m.id === msgId);
    if (!target || target.msgType !== 'txt') return;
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
        <div>${escapeHtml(h.v)}</div>
      </div>
    `).join('');
    document.getElementById('history-modal').classList.remove('hidden');
  }

  function refreshAllViews() {
    updateComposerAccessUI();
    renderFeed();
    renderDmUserList();
    renderDmConversation();
    if (state.currentUser.role === 'adm') renderAdminPanel();
  }

  // --- GẮN SỰ KIỆN ---
  function bindEvents() {
    document.querySelectorAll('[data-auth-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        document.querySelectorAll('[data-auth-tab]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.dataset.authTab;
        document.getElementById('register-form').classList.toggle('hidden', tab !== 'register');
        document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
      });
    });

    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('login-form').addEventListener('submit', handleLoginWithKey);

    document.querySelectorAll('[data-set-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.documentElement.setAttribute('data-theme', btn.dataset.setTheme);
        document.querySelectorAll('[data-set-theme]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.getElementById('toggle-auto-poll').addEventListener('change', e => {
      if (e.target.checked) startAutoPolling();
      else stopAutoPolling();
    });

    document.addEventListener('visibilitychange', async () => {
      if (!document.hidden && state.currentUser && document.getElementById('toggle-auto-poll').checked) {
        const changed = await syncAllData(true);
        if (changed) {
          renderSidebarProfile();
          refreshAllViews();
        }
      }
    });

    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const view = btn.dataset.view;
        document.querySelectorAll('.view-section').forEach(sec => sec.classList.add('hidden'));
        document.getElementById(`view-${view}`).classList.remove('hidden');
      });
    });

    document.getElementById('btn-sync').addEventListener('click', async () => {
      await syncAllData(false);
      renderSidebarProfile();
      refreshAllViews();
    });

    // Ảnh & bài viết Bảng tin chung
    const feedFileInput = document.getElementById('feed-file-input');
    const setFeedPreview = async file => {
      if (!file || !file.type.startsWith('image/')) return;
      state.pendingFeedImage = await compressImageFile(file);
      document.getElementById('feed-preview-thumb').src = state.pendingFeedImage;
      document.getElementById('feed-img-preview').classList.remove('hidden');
    };
    const clearFeedPreview = () => {
      state.pendingFeedImage = null;
      feedFileInput.value = '';
      document.getElementById('feed-img-preview').classList.add('hidden');
    };

    document.getElementById('btn-pick-feed-img').addEventListener('click', () => feedFileInput.click());
    feedFileInput.addEventListener('change', e => setFeedPreview(e.target.files[0]));
    document.getElementById('btn-clear-feed-img').addEventListener('click', clearFeedPreview);
    document.getElementById('feed-input').addEventListener('paste', e => {
      const item = Array.from(e.clipboardData?.items || []).find(i => i.type.startsWith('image/'));
      if (item) setFeedPreview(item.getAsFile());
    });

    document.getElementById('btn-post-feed').addEventListener('click', async () => {
      const btn = document.getElementById('btn-post-feed');
      const input = document.getElementById('feed-input');
      btn.disabled = true;
      btn.textContent = 'Đang gửi...';
      try {
        await sendMessage(input.value, null, state.pendingFeedImage);
        input.value = '';
        clearFeedPreview();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Đăng bài';
      }
    });

    // Ảnh & Tin nhắn riêng
    const dmFileInput = document.getElementById('dm-file-input');
    const setDmPreview = async file => {
      if (!file || !file.type.startsWith('image/')) return;
      state.pendingDmImage = await compressImageFile(file);
      document.getElementById('dm-preview-thumb').src = state.pendingDmImage;
      document.getElementById('dm-img-preview').classList.remove('hidden');
    };
    const clearDmPreview = () => {
      state.pendingDmImage = null;
      dmFileInput.value = '';
      document.getElementById('dm-img-preview').classList.add('hidden');
    };

    document.getElementById('btn-pick-dm-img').addEventListener('click', () => dmFileInput.click());
    dmFileInput.addEventListener('change', e => setDmPreview(e.target.files[0]));
    document.getElementById('btn-clear-dm-img').addEventListener('click', clearDmPreview);
    document.getElementById('dm-input').addEventListener('paste', e => {
      const item = Array.from(e.clipboardData?.items || []).find(i => i.type.startsWith('image/'));
      if (item) setDmPreview(item.getAsFile());
    });

    document.getElementById('dm-user-list').addEventListener('click', e => {
      const item = e.target.closest('[data-dm-user]');
      if (!item) return;
      state.activeDmUserId = item.dataset.dmUser;
      renderDmUserList();
      renderDmConversation();
    });

    document.getElementById('btn-send-dm').addEventListener('click', async () => {
      const btn = document.getElementById('btn-send-dm');
      const input = document.getElementById('dm-input');
      if (!state.activeDmUserId) return;
      btn.disabled = true;
      btn.textContent = 'Đang gửi...';
      try {
        await sendMessage(input.value, state.activeDmUserId, state.pendingDmImage);
        input.value = '';
        clearDmPreview();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Gửi';
      }
    });

    // Hồ sơ cá nhân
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

    document.getElementById('btn-toggle-key').addEventListener('click', () => {
      const codeEl = document.getElementById('my-secret-key');
      const isHidden = codeEl.textContent.startsWith('••');
      codeEl.textContent = isHidden ? codeEl.dataset.realKey : '••••••••••••••••••••';
    });

    document.getElementById('btn-copy-key').addEventListener('click', () => {
      navigator.clipboard.writeText(state.currentUser.loginKey);
      alert('Đã sao chép mã Key đăng nhập vào bộ nhớ tạm.');
    });

    // Admin: Bật/tắt khóa đăng ký hệ thống
    document.getElementById('btn-toggle-reg-lock').addEventListener('click', async () => {
      if (state.currentUser.role !== 'adm') return;
      state.settings = await GitHubDB.mutateSettings(s => ({
        ...s,
        registrationLocked: !s.registrationLocked
      }));
      renderAdminPanel();
    });

    // Admin: Bật/tắt cấm chat toàn hệ thống
    document.getElementById('btn-toggle-chat-lock').addEventListener('click', async () => {
      if (state.currentUser.role !== 'adm') return;
      state.settings = await GitHubDB.mutateSettings(s => ({
        ...s,
        globalChatLocked: !s.globalChatLocked
      }));
      refreshAllViews();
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

    // Hành động trên tin nhắn & Bảng quản trị thành viên
    document.body.addEventListener('click', async e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;

      if (action === 'edit') await editMessage(id);
      if (action === 'recall') await recallMessage(id);
      if (action === 'history') showEditHistory(id);

      if (state.currentUser.role !== 'adm') return;

      if (action === 'admin-delete-msg') {
        if (!confirm('Xóa vĩnh viễn tin nhắn này?')) return;
        state.messages = await GitHubDB.mutateMessages(list => list.filter(m => m.id !== id));
        refreshAllViews();
      }

      if (action === 'admin-delete-user') {
        if (!confirm('Xóa vĩnh viễn tài khoản này?')) return;
        state.users = await GitHubDB.mutateUsers(list => list.filter(u => u.id !== id));
        refreshAllViews();
      }

      if (action === 'admin-delete-duplicate-admin') {
        const targetKey = btn.dataset.key;
        if (!confirm('Xóa vĩnh viễn tài khoản Admin cũ mang Key này?')) return;
        state.users = await GitHubDB.mutateUsers(list =>
          list.filter(u => !(u.role === 'adm' && u.loginKey === targetKey))
        );
        refreshAllViews();
      }

      if (action === 'admin-toggle-ban') {
        state.users = await GitHubDB.mutateUsers(list =>
          list.map(u => (u.id === id ? { ...u, isBanned: !u.isBanned } : u))
        );
        refreshAllViews();
      }

      if (action === 'admin-toggle-whitelist') {
        state.settings = await GitHubDB.mutateSettings(s => {
          const exists = s.chatWhitelist.includes(id);
          const nextList = exists
            ? s.chatWhitelist.filter(uid => uid !== id)
            : [...s.chatWhitelist, id];
          return { ...s, chatWhitelist: nextList };
        });
        refreshAllViews();
      }

      if (action === 'admin-rename-user') {
        const target = state.users.find(u => u.id === id);
        if (!target) return;
        const newName = prompt(`Đổi tên hiển thị cho "${target.displayName}":`, target.displayName);
        if (newName === null || !newName.trim() || newName.trim() === target.displayName) return;

        state.users = await GitHubDB.mutateUsers(list =>
          list.map(u => (u.id === id ? { ...u, displayName: newName.trim() } : u))
        );
        if (id === state.currentUser.id) {
          state.currentUser = state.users.find(u => u.id === id);
          renderSidebarProfile();
          renderProfilePage();
        }
        refreshAllViews();
      }
    });

    document.getElementById('btn-close-history').addEventListener('click', () => {
      document.getElementById('history-modal').classList.add('hidden');
    });
  }

  init();
})();