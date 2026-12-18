import { FIREBASE_CONFIG, HOST_PIN, REGIONS, LEVELS, TOOLS, WEEKENDS, KEYWORDS } from "./config.js";

const BASE_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;
const API_KEY = FIREBASE_CONFIG.apiKey;
const MAX_REACT_PER_EMOJI = 5;

// 이모티콘 가중치 (🔥 금손 3점, 😂 웃김 2점, ❤️ 공감 1점)
const calcEmojiScore = (p) => (p.gold || 0) * 3 + (p.laugh || 0) * 2 + (p.heart || 0) * 1;

// 학교명 + 지역/학교급 표시 헬퍼
const formatAffiliation = (p) => (p.school ? `${p.region} · ${p.school}` : `${p.region} ${p.level}`);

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
let myReactCounts = JSON.parse(localStorage.getItem("geg_react_counts") || "{}");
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
let isSpinning = false;
let formPopulated = false;

const $ = (id) => document.getElementById(id);
const toast = (msg) => {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3000);
};

// 🎉 폭죽 효과
function launchConfetti(count = 70) {
  const canvas = $("confetti-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ["#2563eb", "#7c3aed", "#ec4899", "#f59e0b", "#10b981", "#38bdf8"];
  const pieces = Array.from({ length: count }, () => ({
    x: canvas.width * (0.2 + Math.random() * 0.6),
    y: canvas.height * 0.35,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 12 - 4,
    size: 6 + Math.random() * 7,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * 360,
    vrot: (Math.random() - 0.5) * 14,
    life: 1
  }));
  function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    pieces.forEach((p) => {
      if (p.life <= 0) return;
      alive = true;
      p.x += p.vx; p.y += p.vy; p.vy += 0.38; p.rot += p.vrot; p.life -= 0.014;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      ctx.restore();
    });
    if (alive) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  requestAnimationFrame(frame);
}

// 🔥 이모지 플로팅 효과
function spawnFloatingEmoji(btn, emoji) {
  const rect = btn.getBoundingClientRect();
  const el = document.createElement("div");
  el.className = "float-emoji";
  el.textContent = `+1 ${emoji}`;
  el.style.left = `${rect.left + rect.width / 2}px`;
  el.style.top = `${rect.top}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 850);
}

// 🔍 프로필 전체 상세 보기 모달
function openProfileDetail(profileId) {
  const p = profiles.find((x) => x.id === profileId);
  if (!p) return;
  const totalScore = calcEmojiScore(p);
  $("profile-detail-body").innerHTML = `
    <div class="detail-top">
      <img src="${p.avatar}" alt="${p.nickname}" />
      <div>
        <span class="badge" style="margin-bottom:6px;">${p.region} · ${p.level}</span>
        <div class="detail-nick">${p.nickname}</div>
        <div class="detail-sub">${p.name} 선생님${p.school ? ` · ${p.school}` : ""}</div>
      </div>
    </div>
    <div class="detail-quote">"${p.intro}"</div>
    <div class="detail-grid">
      <div class="detail-item"><span>🏫 소속 학교</span><strong>${p.school || "-"} (${p.level})</strong></div>
      <div class="detail-item"><span>🛠️ 최애 구글 도구</span><strong>${p.tool}</strong></div>
      <div class="detail-item"><span>🔋 주말 충전 방식</span><strong>${p.weekend}</strong></div>
      <div class="detail-item"><span>🎯 올해 교실 키워드</span><strong>${p.keyword}</strong></div>
    </div>
    <div class="detail-reacts">
      <span>🔥 ${p.gold || 0}</span>
      <span>😂 ${p.laugh || 0}</span>
      <span>❤️ ${p.heart || 0}</span>
      <span style="color:#2563eb;">🏆 ${totalScore}점</span>
    </div>`;
  $("profile-detail-modal").style.display = "flex";
}

$("btn-close-detail").onclick = () => ($("profile-detail-modal").style.display = "none");
$("profile-detail-modal").onclick = (e) => {
  if (e.target.id === "profile-detail-modal") $("profile-detail-modal").style.display = "none";
};

// Firestore REST 헬퍼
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
  const res = await fetch(`${BASE_URL}/${col}/${encodeURIComponent(id)}?key=${API_KEY}`, { method: "DELETE" });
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
  } else toast(msg);
}

// 내 기존 프로필을 폼에 자동 채우기 (수정 모드)
function populateMyFormIfExists() {
  if (isHost || formPopulated || !myId) return;
  const me = profiles.find((p) => p.id === myId);
  if (!me) return;
  formPopulated = true;

  $("f-name").value = me.name || "";
  $("f-nickname").value = me.nickname || "";
  $("f-region").value = me.region || REGIONS[0];
  $("f-school").value = me.school || "";
  $("f-level").value = me.level || LEVELS[0];
  $("f-tool").value = me.tool || TOOLS[0];
  $("f-intro").value = me.intro || "";

  if (me.avatar) {
    uploadedAvatarData = me.avatar;
    $("avatar-preview").src = me.avatar;
    $("avatar-preview").style.display = "inline-block";
    $("avatar-placeholder").style.display = "none";
  }
  if (me.weekend) {
    selectedWeekend = me.weekend;
    $("weekend-chips").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("selected", c.textContent === me.weekend);
    });
  }
  if (me.keyword) {
    selectedKeyword = me.keyword;
    $("keyword-chips").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("selected", c.textContent === me.keyword);
    });
  }
  $("edit-mode-badge").style.display = "inline-block";
  $("btn-submit-profile").textContent = "✏️ 내 프로필 수정하기";
}

// 데이터 동기화
async function syncData(includeMessages = true) {
  try {
    const pList = await fsList("profiles");
    pList.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    let mList = messages;
    if (includeMessages && !isHost) {
      mList = await fsList("messages");
      mList.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!isFirstLoad && myId) {
        mList.forEach((m) => {
          if (m.toId === myId && !knownMessageIds.has(m.id)) {
            toast(`💌 ${m.fromName}님이 하이파이브를 보냈어요!`);
            launchConfetti(35);
          }
        });
      }
      knownMessageIds = new Set(mList.map((m) => m.id));
    }

    let hasNewArrival = false;
    if (!isFirstLoad) {
      pList.forEach((p) => {
        if (!knownProfileIds.has(p.id)) {
          newlyAddedIds.add(p.id);
          hasNewArrival = true;
          if (isHost) {
            toast(`🎉 ${p.nickname} (${p.name} · ${formatAffiliation(p)}) 선생님이 방금 입장하셨습니다!`);
          }
          setTimeout(() => {
            newlyAddedIds.delete(p.id);
            if (isHost) renderHostViews(false);
          }, 8000);
        }
      });
    }
    if (hasNewArrival && isHost) launchConfetti(55);

    knownProfileIds = new Set(pList.map((p) => p.id));
    isFirstLoad = false;
    profiles = pList;
    messages = mList;

    if (myId && !profiles.some((p) => p.id === myId)) {
      myId = "";
      formPopulated = false;
      localStorage.removeItem("geg_my_id");
      if ($("edit-mode-badge")) $("edit-mode-badge").style.display = "none";
      if ($("btn-submit-profile")) $("btn-submit-profile").textContent = "🚀 충남 GEG 커넥트에 등록하기";
    } else {
      populateMyFormIfExists();
    }

    setConnectionStatus(true, `🟢 실시간 연결됨 (${profiles.length}명)`);
    if ($("host-error-banner")) $("host-error-banner").style.display = "none";
    if ($("total-count")) $("total-count").textContent = profiles.length;
    if ($("host-count")) $("host-count").textContent = profiles.length;

    if (isHost) renderHostViews(false);
    else { renderGallery(); renderMatches(); renderInbox(); }
  } catch (err) {
    console.error("동기화 오류:", err);
    showError(`⚠️ 서버 연결 오류: ${err.message}`);
  }
}

syncData(true);
if (isHost) {
  setInterval(() => { if (document.visibilityState === "visible") syncData(false); }, 5000);
} else {
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (activeClientTab === "match") syncData(true);
    else if (activeClientTab === "gallery") syncData(false);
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

  // 프로필 등록 / 수정 (1인 1프로필 보장)
  $("profile-form").onsubmit = async (e) => {
    e.preventDefault();
    if (!selectedWeekend || !selectedKeyword) {
      return toast("주말 충전 방식과 올해 교실 키워드를 선택해 주세요!");
    }
    const submitBtn = $("btn-submit-profile");
    submitBtn.disabled = true;
    submitBtn.textContent = "⏳ 서버에 저장 중입니다...";

    try {
      const nameVal = $("f-name").value.trim();
      const regionVal = $("f-region").value;
      const schoolVal = $("f-school").value.trim();
      const levelVal = $("f-level").value;

      let existing = profiles.find((p) => p.id === myId);
      if (!existing) {
        existing = profiles.find(
          (p) => p.name === nameVal && p.region === regionVal && p.level === levelVal
        );
      }
      const isEdit = Boolean(existing);
      const id = existing ? existing.id : `user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      await fsSet("profiles", id, {
        name: nameVal,
        nickname: $("f-nickname").value.trim(),
        region: regionVal,
        school: schoolVal,
        level: levelVal,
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
      formPopulated = true;
      await syncData(true);

      $("edit-mode-badge").style.display = "inline-block";
      submitBtn.textContent = "✏️ 내 프로필 수정하기";
      $("complete-modal-title").textContent = isEdit
        ? "프로필 수정이 완료되었습니다!"
        : "프로필 등록이 완료되었습니다!";
      $("complete-modal").style.display = "flex";
      launchConfetti(80);
    } catch (err) {
      alert(`저장에 실패했습니다.\n원인: ${err.message}`);
      submitBtn.textContent = myId ? "✏️ 내 프로필 수정하기" : "🚀 충남 GEG 커넥트에 등록하기";
    } finally {
      submitBtn.disabled = false;
    }
  };

  $("filter-region").onchange = renderGallery;
  $("filter-level").onchange = renderGallery;
}

// 매칭 점수 계산 (학교급 포함 5개 항목)
function getMatchInfo(a, b) {
  let score = 0;
  const commons = [];
  if (a.region === b.region) { score += 20; commons.push(`📍 ${a.region}`); }
  if (a.level === b.level) { score += 20; commons.push(`🏫 ${a.level}`); }
  if (a.tool === b.tool) { score += 20; commons.push(`🛠️ ${a.tool}`); }
  if (a.weekend === b.weekend) { score += 20; commons.push(`🔋 ${a.weekend}`); }
  if (a.keyword === b.keyword) { score += 20; commons.push(`🎯 ${a.keyword}`); }
  return { score, commons };
}

function renderMatches() {
  const me = profiles.find((p) => p.id === myId);
  const others = me
    ? profiles.filter(
        (p) => p.id !== me.id && !(p.name === me.name && p.region === me.region && p.level === me.level)
      )
    : [];

  // 1) 본인이 아직 미등록인 경우
  if (!me) {
    $("match-empty").innerHTML = `<p>먼저 <strong>[2. 프로필 등록]</strong> 탭에서 내 프로필을 등록하면 소울메이트가 자동 매칭됩니다!</p>`;
    $("match-empty").style.display = "block";
    $("match-content").style.display = "none";
    return;
  }

  // 2) 본인은 등록 완료, 다른 선생님이 아직 없는 경우
  if (others.length === 0) {
    $("match-empty").innerHTML = `
      <p style="font-size:16px;font-weight:800;margin-bottom:6px;">🎉 내 프로필 등록이 완료되었습니다!</p>
      <p class="desc" style="margin-bottom:12px;">다른 선생님들이 프로필을 등록하면 소울메이트가 자동으로 매칭됩니다. 잠시만 기다려 주세요!</p>
      <button id="btn-match-refresh" class="btn small primary">🔄 지금 새로고침</button>`;
    $("match-empty").style.display = "block";
    $("match-content").style.display = "none";
    $("btn-match-refresh").onclick = () => syncData(true);
    return;
  }

  $("match-empty").style.display = "none";
  $("match-content").style.display = "block";
  const scored = others.map((o) => ({ ...o, ...getMatchInfo(me, o) })).sort((a, b) => b.score - a.score);
  const soul = scored[0], parallel = scored[scored.length - 1];

  const cardHtml = (p, isSoul) => {
    const scoreLabel = !isSoul && p.score === 0 ? "0% (완전 정반대 반전 매력!)" : `${p.score}%`;
    return `
      <div class="clickable-profile" data-detail-id="${p.id}" style="display:flex;gap:14px;align-items:center;margin-bottom:8px;">
        <img src="${p.avatar}" style="width:82px;height:82px;border-radius:16px;object-fit:cover;border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.12);" />
        <div style="flex:1;">
          <strong style="font-size:17px;">${p.nickname}</strong>
          <div style="font-size:13px;color:#64748b;font-weight:600;">${p.name} · ${formatAffiliation(p)}</div>
          <p style="font-size:13px;color:#334155;margin-top:4px;">"${p.intro}"</p>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:${isSoul ? '#be185d' : '#6d28d9'};">
        <span>${isSoul ? '소울메이트 일치율' : '평행우주 일치율'}</span>
        <span>${scoreLabel}</span>
      </div>
      <div class="match-meter-wrap"><div class="match-meter-bar" style="width:${p.score}%"></div></div>
      <div class="match-common-tags">
        ${p.commons.length ? p.commons.map((c) => `<span class="common-tag">공통점 ${c}</span>`).join("") : `<span class="common-tag">✨ 서로 다른 매력으로 시너지!</span>`}
      </div>
      <div class="quick-hi5-row">
        <button class="quick-hi5-chip" data-to="${p.id}" data-msg="👋 반가워요! 쉬는 시간에 인사 나눠요!">👋 반가워요!</button>
        <button class="quick-hi5-chip" data-to="${p.id}" data-msg="☕ 쉬는 시간에 커피 한 잔 같이해요!">☕ 커피 한 잔!</button>
        <button class="quick-hi5-chip" data-to="${p.id}" data-msg="🔥 AI 캐릭터 정말 금손이시네요!">🔥 캐릭터 금손!</button>
        <button class="quick-hi5-chip custom-hi5" data-to="${p.id}" data-name="${p.name}">✍️ 직접 쓰기</button>
      </div>`;
  };

  $("soulmate-body").innerHTML = cardHtml(soul, true);
  $("parallel-body").innerHTML = cardHtml(parallel, false);

  document.querySelectorAll("#tab-match [data-detail-id]").forEach((el) => {
    el.onclick = () => openProfileDetail(el.dataset.detailId);
  });

  document.querySelectorAll(".quick-hi5-chip").forEach((btn) => {
    btn.onclick = async () => {
      let text = btn.dataset.msg;
      if (btn.classList.contains("custom-hi5")) {
        text = prompt(`${btn.dataset.name} 선생님께 보낼 한 줄 인사:`, "반가워요! 오늘 연수 함께 즐겨요 😊");
      }
      if (!text) return;
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await fsSet("messages", msgId, {
        fromName: `${me.nickname}(${me.name})`, toId: btn.dataset.to, text, createdAt: Date.now()
      });
      launchConfetti(35);
      toast("💌 디지털 하이파이브를 날렸습니다!");
      await syncData(true);
    };
  });
}

function renderInbox() {
  const mine = messages.filter((m) => m.toId === myId);
  $("inbox-list").innerHTML = mine.length
    ? mine.map((m) => `<div class="inbox-item"><strong>💌 ${m.fromName}</strong><div style="margin-top:4px;font-size:14px;">${m.text}</div></div>`).join("")
    : `<p class="desc">아직 도착한 인사가 없습니다. 위의 인사 칩을 눌러 먼저 하이파이브를 보내보세요!</p>`;
}

function renderGallery() {
  const r = $("filter-region").value, l = $("filter-level").value;
  const list = profiles.filter((p) => (!r || p.region === r) && (!l || p.level === l));
  const emojiMap = { gold: "🔥", laugh: "😂", heart: "❤️" };

  $("gallery-grid").innerHTML = list.map((p) => {
    const mkBtn = (type) => {
      const used = myReactCounts[`${p.id}_${type}`] || 0;
      const maxed = used >= MAX_REACT_PER_EMOJI ? "maxed" : "";
      return `<button class="react-btn ${maxed}" data-id="${p.id}" data-type="${type}">${emojiMap[type]} <span>${p[type] || 0}</span></button>`;
    };
    return `
      <div class="profile-card clickable-profile" data-detail-id="${p.id}">
        <img src="${p.avatar}" alt="${p.nickname}" />
        <div class="profile-body">
          <strong>${p.nickname}</strong>
          <span style="font-size:12px;color:#64748b;">${p.name} · ${formatAffiliation(p)}</span>
          <p style="font-size:13px;">${p.intro}</p>
          <div class="tags">
            <span class="tag">#${p.tool}</span><span class="tag">#${p.weekend}</span><span class="tag">#${p.keyword}</span>
          </div>
          <div class="react-row">${mkBtn("gold")}${mkBtn("laugh")}${mkBtn("heart")}</div>
        </div>
      </div>`;
  }).join("");

  document.querySelectorAll("#gallery-grid .profile-card").forEach((card) => {
    card.onclick = (e) => {
      if (e.target.closest(".react-btn")) return;
      openProfileDetail(card.dataset.detailId);
    };
  });

  document.querySelectorAll(".react-btn").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const id = btn.dataset.id, type = btn.dataset.type;
      const key = `${id}_${type}`;
      const used = myReactCounts[key] || 0;
      if (used >= MAX_REACT_PER_EMOJI) {
        btn.classList.remove("shake");
        void btn.offsetWidth;
        btn.classList.add("shake");
        return toast(`${emojiMap[type]} 이모티콘은 선생님당 최대 ${MAX_REACT_PER_EMOJI}번까지 누를 수 있어요!`);
      }
      const target = profiles.find((p) => p.id === id);
      if (!target) return;

      myReactCounts[key] = used + 1;
      localStorage.setItem("geg_react_counts", JSON.stringify(myReactCounts));
      target[type] = (target[type] || 0) + 1;

      btn.querySelector("span").textContent = target[type];
      btn.classList.remove("pop");
      void btn.offsetWidth;
      btn.classList.add("pop");
      if (myReactCounts[key] >= MAX_REACT_PER_EMOJI) btn.classList.add("maxed");
      spawnFloatingEmoji(btn, emojiMap[type]);

      const { id: docId, ...rest } = target;
      await fsSet("profiles", docId, rest);
    };
  });
}

/* ================= 진행자 모드 (?mode=host) ================= */
function initHostMode() {
  const tryUnlock = () => {
    if ($("pin-input").value === HOST_PIN) {
      $("pin-overlay").style.display = "none";
      $("host-dashboard").style.display = "block";
      renderHostViews(true);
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
      if (btn.dataset.htab === "wall") renderHostViews(true);
    };
  });

  $("btn-host-refresh").onclick = async () => {
    await syncData(false);
    toast(`🔄 최신 데이터 ${profiles.length}명을 불러왔습니다.`);
  };

  // 🎰 슬롯머신 랜덤 룰렛
  $("btn-spin-roulette").onclick = () => {
    if (isSpinning) return;
    if (profiles.length === 0) return toast("등록된 선생님이 없습니다.");
    let pool = profiles.filter((p) => !pickedRouletteIds.has(p.id));
    if (pool.length === 0) {
      pickedRouletteIds.clear();
      pool = [...profiles];
      toast("🔄 전원 추첨 완료! 룰렛을 새로 시작합니다.");
    }

    isSpinning = true;
    $("btn-spin-roulette").disabled = true;
    const winner = pool[Math.floor(Math.random() * pool.length)];
    const stage = $("roulette-stage");

    const renderSlot = (p, cls) => {
      stage.innerHTML = `
        <div class="slot-card ${cls} ${cls === "winner" ? "clickable-profile" : ""}" ${cls === "winner" ? `data-detail-id="${p.id}"` : ""}>
          <img src="${p.avatar}" alt="${p.nickname}" />
          <div class="slot-info">
            <h3>${cls === "winner" ? "🎉 " : ""}${p.nickname}</h3>
            <div class="meta">${p.name} · ${formatAffiliation(p)} · #${p.tool}</div>
            <div class="quote">"${p.intro}"</div>
          </div>
        </div>`;
      if (cls === "winner") {
        stage.querySelector("[data-detail-id]").onclick = () => openProfileDetail(p.id);
      }
    };

    let step = 0;
    const totalSteps = 22;
    const tick = () => {
      step++;
      if (step < totalSteps) {
        const rand = profiles[Math.floor(Math.random() * profiles.length)];
        renderSlot(rand, "spinning");
        const delay = 55 + Math.pow(step, 1.7) * 2.2;
        setTimeout(tick, delay);
      } else {
        pickedRouletteIds.add(winner.id);
        renderSlot(winner, "winner");
        launchConfetti(110);
        isSpinning = false;
        $("btn-spin-roulette").disabled = false;
      }
    };
    tick();
  };

  $("btn-export-csv").onclick = () => {
    const header = "이름,부캐별명,지역,학교명,학교급,최애도구,주말충전,교실키워드,한줄인사,금손,웃김,공감,가중치총점\n";
    const rows = profiles.map((p) => [
      p.name, p.nickname, p.region, p.school || "", p.level, p.tool, p.weekend, p.keyword,
      `"${p.intro}"`, p.gold || 0, p.laugh || 0, p.heart || 0, calcEmojiScore(p)
    ].join(",")).join("\n");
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

function renderHostViews(replayCascade = false) {
  $("host-wall-empty").style.display = profiles.length === 0 ? "block" : "none";
  $("host-wall-grid").innerHTML = profiles.map((p, idx) => `
    <div class="host-wall-card ${newlyAddedIds.has(p.id) ? "new-arrival" : ""}" data-detail-id="${p.id}" style="--i:${replayCascade ? idx : 0};${!replayCascade && !newlyAddedIds.has(p.id) ? 'animation:none;opacity:1;' : ''}">
      <img src="${p.avatar}" alt="${p.nickname}" />
      <div class="info">
        <strong>${p.nickname}</strong>
        <div class="sub">${p.name} · ${formatAffiliation(p)}</div>
      </div>
    </div>`).join("");

  // 포디움 (이모티콘 3종 가중치 합산 TOP 3: 🔥×3 + 😂×2 + ❤️×1)
  const topGold = [...profiles]
    .sort((a, b) => calcEmojiScore(b) - calcEmojiScore(a) || (b.gold || 0) - (a.gold || 0))
    .slice(0, 3);

  if (topGold.length) {
    const order = [topGold[1], topGold[0], topGold[2]].filter(Boolean);
    $("award-goldhands").innerHTML = `<div class="podium-wrap">${order.map((p) => {
      const rank = topGold.indexOf(p) + 1;
      const medal = rank === 1 ? "🥇 1위" : rank === 2 ? "🥈 2위" : "🥉 3위";
      const total = calcEmojiScore(p);
      return `
        <div class="podium-item podium-${rank}" data-detail-id="${p.id}">
          <img src="${p.avatar}" alt="${p.nickname}" />
          <div class="podium-bar">
            <div>${medal} · ${total}점</div>
            <div style="font-size:14px;margin:2px 0;">${p.nickname}</div>
            <div class="podium-emojis">🔥${p.gold || 0} · 😂${p.laugh || 0} · ❤️${p.heart || 0}</div>
          </div>
        </div>`;
    }).join("")}</div>`;
  } else {
    $("award-goldhands").innerHTML = `<p class="desc">등록된 데이터가 없습니다.</p>`;
  }

  // 최고의 소울메이트 콤비
  let best = { score: -1, a: null, b: null };
  for (let i = 0; i < profiles.length; i++) {
    for (let j = i + 1; j < profiles.length; j++) {
      const s = getMatchInfo(profiles[i], profiles[j]).score;
      if (s > best.score) best = { score: s, a: profiles[i], b: profiles[j] };
    }
  }
  $("award-couple").innerHTML = best.a
    ? `<div class="couple-stage">
        <div class="couple-person" data-detail-id="${best.a.id}"><img src="${best.a.avatar}" /><div><strong>${best.a.nickname}</strong></div><div style="font-size:12px;color:#64748b;">${best.a.name} (${formatAffiliation(best.a)})</div></div>
        <div style="text-align:center;"><div class="couple-heart">💘</div><div class="badge">${best.score}% 일치</div></div>
        <div class="couple-person" data-detail-id="${best.b.id}"><img src="${best.b.avatar}" /><div><strong>${best.b.nickname}</strong></div><div style="font-size:12px;color:#64748b;">${best.b.name} (${formatAffiliation(best.b)})</div></div>
      </div>`
    : `<p class="desc">2명 이상 등록 시 자동 계산됩니다.</p>`;

  document.querySelectorAll("#host-dashboard [data-detail-id]").forEach((el) => {
    el.onclick = () => openProfileDetail(el.dataset.detailId);
  });

// 실시간 통계 (최애 도구 TOP 5 + 학교급별 전체 + 시·군별 전체 뱃지)
  const totalUsers = profiles.length;
  const countBy = (key, limit = null) => {
    const map = {};
    profiles.forEach((p) => { if (p[key]) map[p[key]] = (map[p[key]] || 0) + 1; });
    const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
    return limit ? sorted.slice(0, limit) : sorted;
  };

  const renderBars = (title, items, showPercent = false) => {
    const max = Math.max(1, ...items.map((x) => x[1]));
    return `<div><h3 style="font-size:15px;margin-bottom:10px;">${title}</h3>${
      items.length ? items.map(([k, v]) => {
        const pct = totalUsers ? Math.round((v / totalUsers) * 100) : 0;
        const labelVal = showPercent ? `${v}명 (${pct}%)` : `${v}명`;
        return `
          <div class="stat-row">
            <div class="stat-label"><span>${k}</span><span>${labelVal}</span></div>
            <div class="stat-track"><div class="stat-fill" style="width:${(v / max) * 100}%"></div></div>
          </div>`;
      }).join("") : `<p class="desc">데이터 대기 중</p>`
    }</div>`;
  };

  const regionItems = countBy("region");
  const maxRegionCount = regionItems.length ? regionItems[0][1] : 0;
  const regionBadgesHtml = `
    <div class="region-stats-box">
      <h3 style="font-size:15px;">📍 시·군별 전체 참여 현황 (${regionItems.length}개 지역)</h3>
      <div class="region-badge-wrap">
        ${regionItems.length
          ? regionItems.map(([k, v]) => `<span class="region-badge ${v === maxRegionCount && v > 1 ? "top-region" : ""}">${k} <strong>${v}명</strong></span>`).join("")
          : `<p class="desc">데이터 대기 중</p>`}
      </div>
    </div>`;

  $("award-stats").innerHTML =
    renderBars("🛠️ 최애 구글 도구 TOP 5", countBy("tool", 5)) +
    renderBars("🏫 학교급별 전체 현황", countBy("level"), true) +
    regionBadgesHtml;
}
