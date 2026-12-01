const GitHubDB = (() => {
  const BASE_URL = `https://api.github.com/repos/${APP_CONFIG.GITHUB_OWNER}/${APP_CONFIG.GITHUB_REPO}/contents`;

  // Chuyển đổi UTF-8 sang Base64 an toàn cho tiếng Việt có dấu
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => (bin += String.fromCharCode(b)));
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bin = atob(b64.replace(/\n/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // Ánh xạ Object chuẩn <-> Object key vô nghĩa
  function packRecord(obj, schema) {
    const packed = {};
    for (const [cleanKey, obfKey] of Object.entries(schema)) {
      packed[obfKey] = obj[cleanKey];
    }
    return packed;
  }

  function unpackRecord(packed, schema) {
    const obj = {};
    for (const [cleanKey, obfKey] of Object.entries(schema)) {
      obj[cleanKey] = packed[obfKey];
    }
    return obj;
  }

  async function readRawFile(filePath) {
    const res = await fetch(`${BASE_URL}/${filePath}?ref=${APP_CONFIG.GITHUB_BRANCH}&t=${Date.now()}`, {
      headers: {
        Authorization: `Bearer ${APP_CONFIG.getToken()}`,
        Accept: 'application/vnd.github+json'
      }
    });

    if (res.status === 404) {
      return { sha: null, items: [] };
    }
    if (!res.ok) throw new Error(`GitHub Read Error: ${res.status}`);

    const data = await res.json();
    const decryptedText = base64ToUtf8(data.content);
    const items = await CipherEngine.decrypt(decryptedText);
    return { sha: data.sha, items };
  }

  /**
   * Đọc, cập nhật và ghi đè file an toàn với cơ chế tự động thử lại nếu gặp lỗi 409 Conflict
   */
  async function mutateCollection(filePath, schema, mutatorFn, retries = 3) {
    for (let attempt = 0; attempt < retries; attempt++) {
      const { sha, items: packedItems } = await readRawFile(filePath);
      const unpackedList = packedItems.map(item => unpackRecord(item, schema));

      // Thực thi logic thêm/sửa/xóa trên danh sách đã giải mã
      const updatedList = await mutatorFn(unpackedList);
      const repackedList = updatedList.map(item => packRecord(item, schema));
      const encryptedPayload = await CipherEngine.encrypt(repackedList);

      const body = {
        message: `sync: ${Date.now()}`,
        content: utf8ToBase64(encryptedPayload),
        branch: APP_CONFIG.GITHUB_BRANCH
      };
      if (sha) body.sha = sha;

      const putRes = await fetch(`${BASE_URL}/${filePath}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${APP_CONFIG.getToken()}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      if (putRes.ok) return updatedList;
      if (putRes.status === 409 && attempt < retries - 1) continue; // Xung đột SHA -> Thử lại
      throw new Error(`GitHub Write Error: ${putRes.status}`);
    }
  }

  async function fetchCollection(filePath, schema) {
    const { items } = await readRawFile(filePath);
    return items.map(item => unpackRecord(item, schema));
  }

  return {
    getUsers: () => fetchCollection(APP_CONFIG.FILES.USERS, APP_CONFIG.USER_SCHEMA),
    mutateUsers: (fn) => mutateCollection(APP_CONFIG.FILES.USERS, APP_CONFIG.USER_SCHEMA, fn),
    getMessages: () => fetchCollection(APP_CONFIG.FILES.MESSAGES, APP_CONFIG.MSG_SCHEMA),
    mutateMessages: (fn) => mutateCollection(APP_CONFIG.FILES.MESSAGES, APP_CONFIG.MSG_SCHEMA, fn)
  };
})();