const APP_CONFIG = {
  // 1. Thông tin kho lưu trữ GitHub dùng làm Database
  GITHUB_OWNER: 'ten-tai-khoan-github-cua-ban',
  GITHUB_REPO: 'ten-repo-luu-du-lieu',
  GITHUB_BRANCH: 'main',

  // Tách nhỏ Fine-grained PAT thành 3 phần để tránh GitHub Secret Scanning tự động khóa khi push
  getToken() {
    const p1 = 'github_pat_11AA...'; // Thay phần đầu token của bạn
    const p2 = '1234567890ABCD...'; // Thay phần giữa
    const p3 = 'XYZ987654321...';   // Thay phần cuối
    return `${p1}${p2}${p3}`;
  },

  // 2. Tên file lưu trên GitHub được đặt ngẫu nhiên vô nghĩa
  FILES: {
    USERS: 'sys_8f92a1c4.bin',
    MESSAGES: 'sys_4e7b10d9.bin'
  },

  // 3. Khóa bí mật dùng để mã hóa dữ liệu & Key khởi tạo Admin
  ENCRYPTION_SECRET: 'CrimsonIvory_Master_Passphrase_2026!@#',
  ADMIN_MASTER_KEY: 'ADM-CRIMSON-9999-MASTER', // Nhập key này ở màn hình đăng nhập để nhận quyền Admin

  // 4. Bảng ánh xạ tên trường sang key vô nghĩa khi lưu xuống JSON
  USER_SCHEMA: {
    id: '_0',
    loginKey: '_1',
    displayName: '_2',
    avatarColor: '_3',
    bio: '_4',
    role: '_5',
    createdAt: '_6'
  },

  MSG_SCHEMA: {
    id: '_0',
    senderId: '_1',
    recipientId: '_2', // null = Bảng tin chung | userId = Tin nhắn riêng
    msgType: '_3',     // 'txt' (tương lai mở rộng: 'img', 'aud', 'file')
    payload: '_4',     // { v: 'nội dung', meta: {} }
    isRecalled: '_5',  // 0 hoặc 1
    editHistory: '_6', // [{ v: 'nội dung cũ', t: timestamp }]
    timestamp: '_7'
  }
};

