import { FIREBASE_CONFIG, HOST_PIN, REGIONS, LEVELS, TOOLS, WEEKENDS, KEYWORDS } from "./config.js";

const BASE_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;
const API_KEY = FIREBASE_CONFIG.apiKey;

// 프리셋 캐릭터 6종
const makePresetSvg = (bg, emoji, label) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" rx="32" fill="${bg}"/><text x="100" y="118" font-size="84" text-anchor="middle">${emoji}</text></svg>`;
  return { label, src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg) };
};
const PRESET_AVATARS = [
  makePresetSvg("#FEF3C7", "🍌", "바나나쌤"),
  makePresetSvg("#DBEAFE", "🤖", "AI마법사"),
  makePresetSvg("#FCE7F3", "🦊", "센스여우"),
  makePresetSvg("#DCFCE7", "🦉", "지혜부엉"),
  makePresetSvg("#EDE9FE", "🚀", "에듀로켓"),
  makePresetSvg("#FFEDD5", "☕", "커피수혈")
];

let profiles = [];
let messages = [];
let myId = localStorage.getItem("geg_my_id") || "";
let uploadedAvatarData = "";
let selectedWeekend = "";
let selectedKeyword = "";
let camStream = null;
let pickedRouletteIds = new Set();
let knownProfileIds = new Set();
let knownMessageIds = new Set();
let isFirstLoad = true;
let newlyAddedIds = new Set();
let activeClientTab = "studio";

const $ = (id) => document.getElementById(id);
const toast = (msg) => {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3000);
};

// Firestore REST 변환 헬퍼
const toFsFields = (obj) => {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "number") fields[k] = { integerValue: String(Math.floor(v)) };
    else fields[k] = { stringValue: String(v ?? "") };
  }
  return { fields };
};

const fromFsDoc = (doc) => {
  const id = doc.name.split("/").pop();
  const data = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    if ("integerValue" in v) data[k] = Number(v.integerValue);
    else if ("doubleValue" in v) data[k] = Number(v.doubleValue);
    else data[k] = v.stringValue ?? "";
  }
  return data;
};

async function fsList(col) {
  const res = await fetch(`${BASE_URL}/${col}?pageSize=100&key=${API_KEY}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `HTTP ${res.status}`);
  }
  const json = await res.json();
  return (json.documents || []).map(fromFsDoc);
}

async function fsSet(col, id, obj) {
  const res = await fetch(`${BASE_URL}/${col}/${encodeURIComponent(id)}?key=${API_KEY}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(toFsFields(obj))
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `HTTP ${res.status}`);
  }
}

async function fsDelete(col, id) {
  const res = await fetch(`${BASE_URL}/${col}/${encodeURIComponent(id)}?key=${API_KEY}`, {
    method: "DELETE"
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

// 모드 분기 (?mode=host)
const isHost = new URLSearchParams(window.location.search).get("mode") === "host";
if (isHost) {
  $("client-app").style.display = "none";
  $("host-app").style.display = "block";
  initHostMode();
} else {
  initClientMode();
}

function setConnectionStatus(ok, text) {
  const el = isHost ? $("host-connection-status") : $("connection-status");
  if (!el) return;
  el.textContent = text;
  el.classList.remove("live", "error");
  el.classList.add(ok ? "live" : "error");
}

function showError(msg) {
  setConnectionStatus(false, "🔴 연결 오류");
  if (isHost && $("host-error-banner")) {
    $("host-error-banner").style.display = "block";
    $("host-error-banner").textContent = msg;
  } else {
    toast(msg);
  }
}

// 데이터 동기화 (필요한 컬렉션만 효율적으로 갱신)
async function syncData(includeMessages = true) {
  try {
    const pList = await fsList("profiles");
    pList.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    let mList = messages;
    if (includeMessages && !isHost) {
      mList = await fsList("messages");
      mList.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      // 나에게 새로 도착한 하이파이브 알림
      if (!isFirstLoad && myId) {
        mList.forEach((m) => {
          if (m.toId === myId && !knownMessageIds.has(m.id)) {
            toast(`💌 ${m.fromName}님이 하이파이브를 보냈어요!`);
          }
        });
      }
      knownMessageIds = new Set(mList.map((m) => m.id));
    }

    if (!isFirstLoad) {
      pList.forEach((p) => {
        if (!knownProfileIds.has(p.id)) {
          newlyAddedIds.add(p.id);
          if (isHost) {
            toast(`🎉 ${p.nickname} (${p.name} · ${p.region}) 선생님이 방금 등록하셨습니다!`);
          }
          setTimeout(() => {
            newlyAddedIds.delete(p.id);
            if (isHost) renderHostViews();
          }, 8000);
        }
      });
    }

    knownProfileIds = new Set(pList.map((p) => p.id));
    isFirstLoad = false;
    profiles = pList;
    messages = mList;

    setConnectionStatus(true, `🟢 실시간 연결됨 (${profiles.length}명)`);
    if ($("host-error-banner")) $("host-error-banner").style.display = "none";
    if ($("total-count")) $("total-count").textContent = profiles.length;
    if ($("host-count")) $("host-count").textContent = profiles.length;

    if (isHost) renderHostViews();
    else { renderGallery(); renderMatches(); renderInbox(); }
  } catch (err) {
    console.error("동기화 오류:", err);
    showError(`⚠️ 서버 연결 오류: ${err.message}`);
  }
}

// 최초 1회 즉시 동기화
syncData(true);

// 실시간 자동 갱신 주기 설정
if (isHost) {
  setInterval(() => {
    if (document.visibilityState === "visible") syncData(false);
  }, 5000); // 관리자는 5초마다 자동 갱신
} else {
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (activeClientTab === "match") syncData(true);      // 매칭/하이파이브 탭: 프로필+메시지 8초마다 갱신
    else if (activeClientTab === "gallery") syncData(false); // 우리들의 프로필 탭: 이모티콘/프로필 8초마다 갱신
  }, 8000);
}

/* ================= 참여자 모드 ================= */
function initClientMode() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.onclick = () => {
      activeClientTab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn, .tab-panel").forEach((el) => el.classList.remove("active"));
      btn.classList.add("active");
      $(`tab-${activeClientTab}`).classList.add("active");
      if (activeClientTab === "match") syncData(true);
      else if (activeClientTab === "gallery") syncData(false);
    };
  });

  const presetBox = $("preset-grid");
  PRESET_AVATARS.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-item";
    btn.innerHTML = `<img src="${item.src}" alt="${item.label}" /><span>${item.label}</span>`;
    btn.onclick = () => {
      presetBox.querySelectorAll(".preset-item").forEach((el) => el.classList.remove("selected"));
      btn.classList.add("selected");
      uploadedAvatarData = item.src;
      $("avatar-preview").src = item.src;
      $("avatar-preview").style.display = "inline-block";
      $("avatar-placeholder").style.display = "none";
      toast(`🎨 '${item.label}' 프리셋이 선택되었습니다!`);
    };
    presetBox.appendChild(btn);
  });

  const fillSelect = (id, list, keepFirst = false) => {
    const sel = $(id);
    if (!keepFirst) sel.innerHTML = "";
    list.forEach((v) => sel.insertAdjacentHTML("beforeend", `<option value="${v}">${v}</option>`));
  };
  fillSelect("f-region", REGIONS);
  fillSelect("f-level", LEVELS);
  fillSelect("f-tool", TOOLS);
  fillSelect("filter-region", REGIONS, true);
  fillSelect("filter-level", LEVELS, true);

  const renderChips = (id, list, onPick) => {
    const box = $(id);
    list.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = item;
      btn.onclick = () => {
        box.querySelectorAll(".chip").forEach((c) => c.classList.remove("selected"));
        btn.classList.add("selected");
        onPick(item);
      };
      box.appendChild(btn);
    });
  };
  renderChips("weekend-chips", WEEKENDS, (v) => (selectedWeekend = v));
  renderChips("keyword-chips", KEYWORDS, (v) => (selectedKeyword = v));

  const updateNickPrompt = () => {
    const r = $("pb-region").value || "천안 초등";
    const h = $("pb-hobby").value || "캠핑, 커피";
    const g = $("pb-goal").value || "AI로 업무 자동화";
    $("p-nickname").textContent =
      `방금 만든 내 캐릭터 이미지 분위기와 아래 정보를 섞어서, 충남 GEG 선생님들과 친해질 프로필을 만들어 줘.\n- 지역/학교급: ${r}\n- 취미/특기: ${h}\n- 올해 목표: ${g}\n1. 기억에 남는 '부캐 별명' 3개 (8글자 이내)\n2. 말을 걸고 싶어지는 '한 줄 인사' 3개 (30자 이내)`;
  };
  ["pb-region", "pb-hobby", "pb-goal"].forEach((id) => $(id).addEventListener("input", updateNickPrompt));
  updateNickPrompt();

  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.onclick = () => {
      navigator.clipboard.writeText($(btn.dataset.target).textContent);
      toast("📋 프롬프트가 복사되었습니다!");
    };
  });

  $("btn-start-cam").onclick = async () => {
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: true });
      $("webcam").srcObject = camStream;
      $("webcam").style.display = "block";
      $("captured-preview").style.display = "none";
      $("btn-capture").disabled = false;
    } catch { toast("카메라 권한을 허용해 주세요."); }
  };
  $("btn-capture").onclick = () => {
    const video = $("webcam"), canvas = $("snapshot-canvas");
    canvas.width = 480; canvas.height = 480;
    const ctx = canvas.getContext("2d");
    const size = Math.min(video.videoWidth, video.videoHeight);
    ctx.drawImage(video, (video.videoWidth - size) / 2, (video.videoHeight - size) / 2, size, size, 0, 0, 480, 480);
    $("captured-preview").src = canvas.toDataURL("image/png");
    $("captured-preview").style.display = "block";
    $("webcam").style.display = "none";
    $("btn-download-cam").disabled = false;
  };
  $("btn-download-cam").onclick = () => {
    const a = document.createElement("a");
    a.href = $("captured-preview").src;
    a.download = "chungnam-geg-selfie.png";
    a.click();
  };

  $("avatar-input").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    document.querySelectorAll(".preset-item").forEach((el) => el.classList.remove("selected"));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = 400; c.height = 400;
      const s = Math.min(img.width, img.height);
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 400, 400);
      uploadedAvatarData = c.toDataURL("image/jpeg", 0.78);
      $("avatar-preview").src = uploadedAvatarData;
      $("avatar-preview").style.display = "inline-block";
      $("avatar-placeholder").style.display = "none";
    };
    img.src = URL.createObjectURL(file);
  };

  $("btn-complete-ok").onclick = () => {
    $("complete-modal").style.display = "none";
    document.querySelector('[data-tab="match"]').click();
  };

  $("profile-form").onsubmit = async (e) => {
    e.preventDefault();
    if (!selectedWeekend || !selectedKeyword) {
      return toast("주말 충전 방식과 올해 교실 키워드를 선택해 주세요!");
    }
    const submitBtn = $("btn-submit-profile");
    submitBtn.disabled = true;
    submitBtn.textContent = "⏳ 서버에 등록 중입니다...";

    try {
      const id = myId || `user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const existing = profiles.find((p) => p.id === id);
      await fsSet("profiles", id, {
        name: $("f-name").value.trim(),
        nickname: $("f-nickname").value.trim(),
        region: $("f-region").value,
        level: $("f-level").value,
        tool: $("f-tool").value,
        weekend: selectedWeekend,
        keyword: selectedKeyword,
        intro: $("f-intro").value.trim(),
        avatar: uploadedAvatarData || existing?.avatar || PRESET_AVATARS[0].src,
        gold: existing?.gold || 0,
        laugh: existing?.laugh || 0,
        heart: existing?.heart || 0,
        createdAt: existing?.createdAt || Date.now()
      });

      myId = id;
      localStorage.setItem("geg_my_id", id);
      await syncData(true);
      submitBtn.textContent = "✅ 등록 완료! (다시 수정하기)";
      $("complete-modal").style.display = "flex";
    } catch (err) {
      alert(`등록에 실패했습니다.\n원인: ${err.message}`);
      submitBtn.textContent = "🚀 충남 GEG 커넥트에 등록하기";
    } finally {
      submitBtn.disabled = false;
    }
  };

  $("filter-region").onchange = renderGallery;
  $("filter-level").onchange = renderGallery;
}

function calcScore(a, b) {
  let s = 0;
  if (a.region === b.region) s += 20;
  if (a.level === b.level) s += 20;
  if (a.tool === b.tool) s += 20;
  if (a.weekend === b.weekend) s += 20;
  if (a.keyword === b.keyword) s += 20;
  return s;
}

function renderMatches() {
  const me = profiles.find((p) => p.id === myId);
  const others = profiles.filter((p) => p.id !== myId);
  if (!me || others.length === 0) {
    $("match-empty").style.display = "block";
    $("match-content").style.display = "none";
    return;
  }
  $("match-empty").style.display = "none";
  $("match-content").style.display = "block";
  const scored = others.map((o) => ({ ...o, score: calcScore(me, o) })).sort((a, b) => b.score - a.score);
  const soul = scored[0], parallel = scored[scored.length - 1];

  const cardHtml = (p) => `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:10px;">
      <img src="${p.avatar}" style="width:72px;height:72px;border-radius:12px;object-fit:cover;border:1px solid #e2e8f0;" />
      <div>
        <strong>${p.nickname}</strong> (${p.name} · ${p.region} ${p.level})<br/>
        <span class="badge">일치율 ${p.score}%</span>
        <p style="font-size:13px;color:#475569;margin-top:4px;">"${p.intro}"</p>
      </div>
    </div>
    <div class="btn-row">
      <button class="btn small primary hi5-btn" data-to="${p.id}" data-name="${p.name}">👋 반가워요 하이파이브!</button>
    </div>`;

  $("soulmate-body").innerHTML = cardHtml(soul);
  $("parallel-body").innerHTML = cardHtml(parallel);

  document.querySelectorAll(".hi5-btn").forEach((btn) => {
    btn.onclick = async () => {
      const text = prompt(`${btn.dataset.name} 선생님께 보낼 한 줄 인사:`, "반가워요! 쉬는 시간에 인사 나눠요 😊");
      if (!text) return;
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await fsSet("messages", msgId, {
        fromName: `${me.nickname}(${me.name})`, toId: btn.dataset.to, text, createdAt: Date.now()
      });
      toast("💌 디지털 하이파이브를 보냈습니다!");
      await syncData(true);
    };
  });
}

function renderInbox() {
  const mine = messages.filter((m) => m.toId === myId);
  $("inbox-list").innerHTML = mine.length
    ? mine.map((m) => `<div style="padding:8px 0;border-bottom:1px solid #e2e8f0;"><strong>${m.fromName}</strong>: ${m.text}</div>`).join("")
    : `<p class="desc">아직 도착한 인사가 없습니다. 먼저 하이파이브를 보내보세요!</p>`;
}

function renderGallery() {
  const r = $("filter-region").value, l = $("filter-level").value;
  const list = profiles.filter((p) => (!r || p.region === r) && (!l || p.level === l));
  $("gallery-grid").innerHTML = list.map((p) => `
    <div class="profile-card">
      <img src="${p.avatar}" alt="${p.nickname}" />
      <div class="profile-body">
        <strong>${p.nickname}</strong>
        <span style="font-size:12px;color:#64748b;">${p.name} · ${p.region} ${p.level}</span>
        <p style="font-size:13px;">${p.intro}</p>
        <div class="tags">
          <span class="tag">#${p.tool}</span><span class="tag">#${p.weekend}</span><span class="tag">#${p.keyword}</span>
        </div>
        <div class="react-row">
          <button class="react-btn" data-id="${p.id}" data-type="gold">🔥 ${p.gold || 0}</button>
          <button class="react-btn" data-id="${p.id}" data-type="laugh">😂 ${p.laugh || 0}</button>
          <button class="react-btn" data-id="${p.id}" data-type="heart">❤️ ${p.heart || 0}</button>
        </div>
      </div>
    </div>`).join("");

  document.querySelectorAll(".react-btn").forEach((btn) => {
    btn.onclick = async () => {
      const target = profiles.find((p) => p.id === btn.dataset.id);
      if (!target) return;
      const type = btn.dataset.type;
      target[type] = (target[type] || 0) + 1;
      renderGallery(); // 클릭 즉시 숫자 반영
      const { id, ...rest } = target;
      await fsSet("profiles", id, rest);
    };
  });
}

/* ================= 진행자 모드 (?mode=host) ================= */
function initHostMode() {
  const tryUnlock = () => {
    if ($("pin-input").value === HOST_PIN) {
      $("pin-overlay").style.display = "none";
      $("host-dashboard").style.display = "block";
      renderHostViews();
    } else {
      $("pin-error").textContent = "PIN 번호가 일치하지 않습니다.";
    }
  };
  $("btn-pin-submit").onclick = tryUnlock;
  $("pin-input").onkeydown = (e) => { if (e.key === "Enter") tryUnlock(); };

  document.querySelectorAll(".host-tab").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".host-tab, .host-panel").forEach((el) => el.classList.remove("active"));
      btn.classList.add("active");
      $(`htab-${btn.dataset.htab}`).classList.add("active");
    };
  });

  $("btn-host-refresh").onclick = async () => {
    await syncData(false);
    toast(`🔄 최신 데이터 ${profiles.length}명을 불러왔습니다.`);
  };

  $("btn-spin-roulette").onclick = () => {
    if (profiles.length === 0) return toast("등록된 선생님이 없습니다.");
    const pool = profiles.filter((p) => !pickedRouletteIds.has(p.id));
    if (pool.length === 0) {
      pickedRouletteIds.clear();
      return toast("전원 추첨 완료! 룰렛을 초기화했습니다.");
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    pickedRouletteIds.add(pick.id);
    $("roulette-display").innerHTML = `🎉 ${pick.nickname}<br/><span style="font-size:18px;color:#475569;font-weight:600;">${pick.name} (${pick.region} ${pick.level}) — "${pick.intro}"</span>`;
  };

  $("btn-export-csv").onclick = () => {
    const header = "이름,부캐별명,지역,학교급,최애도구,주말충전,교실키워드,한줄인사,금손,웃김,공감\n";
    const rows = profiles.map((p) => [p.name, p.nickname, p.region, p.level, p.tool, p.weekend, p.keyword, `"${p.intro}"`, p.gold||0, p.laugh||0, p.heart||0].join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + header + rows], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "chungnam-geg-profiles.csv";
    a.click();
  };

  $("btn-open-reset").onclick = () => {
    $("reset-pin-input").value = "";
    $("reset-error").textContent = "";
    $("reset-modal").style.display = "flex";
  };
  $("btn-cancel-reset").onclick = () => ($("reset-modal").style.display = "none");
  $("btn-confirm-reset").onclick = async () => {
    if ($("reset-pin-input").value !== HOST_PIN) {
      $("reset-error").textContent = "PIN 번호가 올바르지 않습니다.";
      return;
    }
    $("btn-confirm-reset").disabled = true;
    $("btn-confirm-reset").textContent = "삭제 중...";
    try {
      const [pList, mList] = await Promise.all([fsList("profiles"), fsList("messages")]);
      await Promise.all([
        ...pList.map((p) => fsDelete("profiles", p.id)),
        ...mList.map((m) => fsDelete("messages", m.id))
      ]);
      pickedRouletteIds.clear();
      knownProfileIds.clear();
      $("reset-modal").style.display = "none";
      await syncData(false);
      toast("✅ 모든 데이터가 깔끔하게 초기화되었습니다!");
    } catch (err) {
      $("reset-error").textContent = `초기화 실패: ${err.message}`;
    } finally {
      $("btn-confirm-reset").disabled = false;
      $("btn-confirm-reset").textContent = "🗑️ 전체 삭제 실행";
    }
  };
}

function renderHostViews() {
  $("host-wall-empty").style.display = profiles.length === 0 ? "block" : "none";
  $("host-wall-grid").innerHTML = profiles.map((p) => `
    <div class="host-wall-card ${newlyAddedIds.has(p.id) ? "new-arrival" : ""}">
      <img src="${p.avatar}" alt="${p.nickname}" />
      <div class="info">
        <strong>${p.nickname}</strong>
        <div class="sub">${p.name} · ${p.region} ${p.level}</div>
      </div>
    </div>`).join("");

  const topGold = [...profiles].sort((a, b) => (b.gold || 0) - (a.gold || 0)).slice(0, 3);
  $("award-goldhands").innerHTML = topGold.length
    ? topGold.map((p, i) => `<p style="margin:10px 0;font-size:16px;">${i + 1}위. <strong>${p.nickname}</strong> (${p.name}) — 🔥 ${p.gold || 0}</p>`).join("")
    : `<p class="desc">등록된 데이터가 없습니다.</p>`;

  let best = { score: -1, a: null, b: null };
  for (let i = 0; i < profiles.length; i++) {
    for (let j = i + 1; j < profiles.length; j++) {
      const s = calcScore(profiles[i], profiles[j]);
      if (s > best.score) best = { score: s, a: profiles[i], b: profiles[j] };
    }
  }
  $("award-couple").innerHTML = best.a
    ? `<p style="font-size:20px;margin-top:12px;"><strong>${best.a.nickname}(${best.a.name})</strong> ❤️ <strong>${best.b.nickname}(${best.b.name})</strong></p><p style="color:#2563eb;font-weight:700;margin-top:6px;">일치율 ${best.score}%</p>`
    : `<p class="desc">2명 이상 등록 시 자동 계산됩니다.</p>`;
}
