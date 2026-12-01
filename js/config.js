const APP_CONFIG = {
  GITHUB_OWNER: 'MinhquanLuong2137',
  GITHUB_REPO: 'LiemStyle',
  GITHUB_BRANCH: 'main',

  MEDIA_DIR: 'b_8f3a9c',       
  POLL_INTERVAL_MS: 6000,      // Chu kỳ tự động đồng bộ (6000ms = 6 giây)

  INTERFACE: '8b9d99a2696c5e65575559687111a7dbdceee198bd9edae37856721b624906443cdbfed6f8cecfc4d8a2bb5d6342544e1a0b7e1f62c4fffa91c6e09d929b9d7d5e24374c6b0e122451fdceeeed9399b9f2c7af6e7f627f4c3222071624',
  SESSIONS: '283135f7dff58f99eac3fadbbe554d5f697c04673e3b02',
  TOKEN_SEED: 'CrimsonIvory_SecretSeed_2026',

  decodeHex(hexStr) {
    const pairs = (hexStr || '').match(/.{1,2}/g) || [];
    const reversed = pairs.reverse();
    let result = '';
    for (let i = 0; i < reversed.length; i++) {
      const byteVal = parseInt(reversed[i], 16);
      const keyChar = this.TOKEN_SEED.charCodeAt(i % this.TOKEN_SEED.length);
      result += String.fromCharCode(byteVal ^ keyChar ^ ((i * 13) & 0xff));
    }
    return result;
  },


getToken() {
    return this.decodeHex(this.INTERFACE);
  },

  getAdminKey() {
    return this.decodeHex(this.SESSIONS);
  },

  FILES: {
    USERS: 'sys_8f92a1c4.bin',
    MESSAGES: 'sys_4e7b10d9.bin',
    SETTINGS: 'sys_2c91f0a7.bin'
  },
  MEDIA_DIR: 'b_8f3a9c',
  POLL_INTERVAL_MS: 6000,

  ENCRYPTION_SECRET: 'CrimsonIvory_Master_Passphrase_2026!@#',

  USER_SCHEMA: {
    id: '_0',
    loginKey: '_1',
    displayName: '_2',
    avatarColor: '_3',
    bio: '_4',
    role: '_5',
    createdAt: '_6',
    isBanned: '_7'
  },

  MSG_SCHEMA: {
    id: '_0',
    senderId: '_1',
    recipientId: '_2',
    msgType: '_3',
    payload: '_4',
    isRecalled: '_5',
    editHistory: '_6',
    timestamp: '_7'
  },

  SETTINGS_SCHEMA: {
    globalChatLocked: '_0',   // true = Khóa chat toàn hệ thống
    chatWhitelist: '_1',      // Mảng userId được phép chat khi hệ thống đang khóa
    registrationLocked: '_2'  // true = Khóa tạo tài khoản mới trên trình duyệt lạ
  }
};