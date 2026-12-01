const APP_CONFIG = {
  GITHUB_OWNER: 'MinhquanLuong2137',
  GITHUB_REPO: 'LiemStyle',
  GITHUB_BRANCH: 'main',

  // Giữ nguyên các phần cũ, bổ sung thêm 2 cấu hình dưới đây vào trong APP_CONFIG:
  MEDIA_DIR: 'b_8f3a9c',       
  POLL_INTERVAL_MS: 6000,      // Chu kỳ tự động đồng bộ (6000ms = 6 giây)

  INTERFACE: '8b9d99a2696c5e65575559687111a7dbdceee198bd9edae37856721b624906443cdbfed6f8cecfc4d8a2bb5d6342544e1a0b7e1f62c4fffa91c6e09d929b9d7d5e24374c6b0e122451fdceeeed9399b9f2c7af6e7f627f4c3222071624',
  SEED: 'CrimsonIvory_SecretSeed_2026',

  
  getToken() {
    const pairs = this.INTERFACE.match(/.{1,2}/g) || [];
    const reversed = pairs.reverse();
    let token = '';
    for (let i = 0; i < reversed.length; i++) {
      const byteVal = parseInt(reversed[i], 16);
      const keyChar = this.SEED.charCodeAt(i % this.SEED.length);
      token += String.fromCharCode(byteVal ^ keyChar ^ ((i * 13) & 0xff));
    }
    return token;
  },

  FILES: {
    USERS: 'sys_8f92a1c4.bin',
    MESSAGES: 'sys_4e7b10d9.bin'
  },

  ENCRYPTION_SECRET: 'CrimsonIvory_Master_Passphrase_2026!@#',
  ADMIN_MASTER_KEY: 'ADM-CRIMSON-9999-MASTER',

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
    recipientId: '_2',
    msgType: '_3',
    payload: '_4',
    isRecalled: '_5',
    editHistory: '_6',
    timestamp: '_7'
  }
};
