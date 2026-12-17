import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, doc, setDoc, addDoc, getDocs, updateDoc, deleteDoc,
  onSnapshot, increment, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { FIREBASE_CONFIG, HOST_PIN, REGIONS, LEVELS, TOOLS, WEEKENDS, KEYWORDS } from "./config.js";

// Firebase 초기화
const app = initializeApp(FIREBASE_CONFIG);
const db = getFirestore(app);

let profiles = [];
let messages = [];
let myId = localStorage.getItem("geg_my_id") || "";
let uploadedAvatarData = "";
let selectedWeekend = "";
let selectedKeyword = "";
let camStream = null;
let pickedRouletteIds = new Set();

const $ = (id) => document.getElementById(id);
const toast = (msg) => {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2200);
};

// 모드 분기 (?mode=host)
const isHost = new URLSearchParams(window.location.search).get("mode") === "host";
if (isHost) {
  $("client-app").style.display = "none";
  $("host-app").style.display = "block";
  initHostMode();
} else {
  initClientMode();
}

// 실시간 Firestore 구독
onSnapshot(collection(db, "profiles"), (snap) => {
  profiles = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if ($("connection-status")) {
    $("connection-status").textContent = "🟢 실시간 연결됨";
    $("connection-status").classList.add("live");
  }
  if ($("total-count")) $("total-count").textContent = profiles.length;
  if ($("host-count")) $("host-count").textContent = profiles.length;

  if (isHost) renderHostViews();
  else { renderGallery(); renderMatches(); }
});

onSnapshot(collection(db, "messages"), (snap) => {
  messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (!isHost) renderInbox();
});

/* ================= 참여자 모드 ================= */
function initClientMode() {
  // 탭 전환
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".tab-btn, .tab-panel").forEach((el) => el.classList.remove("active"));
      btn.classList.add("active");
      $(`tab-${btn.dataset.tab}`).classList.add("active");
    };
  });

  // 셀렉트 & 칩 생성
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

  // Step 3 프롬프트 빌더
  const updateNickPrompt = () => {
    const r = $("pb-region").value || "천안 초등";
    const h = $("pb-hobby").value || "캠핑, 커피";
    const g = $("pb-goal").value || "AI로 업무 자동화";
    $("p-nickname").textContent =
      `방금 만든 내 캐릭터 이미지 분위기와 아래 정보를 섞어서, 충남 GEG 선생님들과 친해질 프로필을 만들어 줘.\n- 지역/학교급: ${r}\n- 취미/특기: ${h}\n- 올해 목표: ${g}\n1. 기억에 남는 '부캐 별명' 3개 (8글자 이내)\n2. 말을 걸고 싶어지는 '한 줄 인사' 3개 (30자 이내)`;
  };
  ["pb-region", "pb-hobby", "pb-goal"].forEach((id) => $(id).addEventListener("input", updateNickPrompt));
  updateNickPrompt();

  // 복사 버튼
  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.onclick = () => {
      navigator.clipboard.writeText($(btn.dataset.target).textContent);
      toast("📋 프롬프트가 복사되었습니다!");
    };
  });

  // 웹캠 촬영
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

  // 이미지 자동 압축 업로드 (400x400)
  $("avatar-input").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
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

  // 프로필 등록
  $("profile-form").onsubmit = async (e) => {
    e.preventDefault();
    if (!selectedWeekend || !selectedKeyword) return toast("주말 충전 방식과 올해 교실 키워드를 선택해 주세요!");
    const id = myId || `user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultAvatar = `https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent($("f-name").value)}`;
    await setDoc(doc(db, "profiles", id), {
      name: $("f-name").value.trim(),
      nickname: $("f-nickname").value.trim(),
      region: $("f-region").value,
      level: $("f-level").value,
      tool: $("f-tool").value,
      weekend: selectedWeekend,
      keyword: selectedKeyword,
      intro: $("f-intro").value.trim(),
      avatar: uploadedAvatarData || defaultAvatar,
      gold: 0, laugh: 0, heart: 0,
      createdAt: serverTimestamp()
    }, { merge: true });
    myId = id;
    localStorage.setItem("geg_my_id", id);
    toast("🎉 부캐가 등록되었습니다! 매칭 탭을 확인해 보세요.");
    document.querySelector('[data-tab="match"]').click();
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
      <img src="${p.avatar}" style="width:72px;height:72px;border-radius:12px;object-fit:cover;" />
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
      await addDoc(collection(db, "messages"), {
        fromName: `${me.nickname}(${me.name})`, toId: btn.dataset.to, text, createdAt: serverTimestamp()
      });
      toast("💌 디지털 하이파이브를 보냈습니다!");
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
      await updateDoc(doc(db, "profiles", btn.dataset.id), { [btn.dataset.type]: increment(1) });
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

  // 🎲 비중복 랜덤 룰렛
  $("btn-spin-roulette").onclick = () => {
    const pool = profiles.filter((p) => !pickedRouletteIds.has(p.id));
    if (pool.length === 0) {
      pickedRouletteIds.clear();
      return toast("전원 추첨 완료! 룰렛을 초기화했습니다.");
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    pickedRouletteIds.add(pick.id);
    $("roulette-display").innerHTML = `🎉 ${pick.nickname}<br/><span style="font-size:18px;color:#94a3b8;">${pick.name} (${pick.region} ${pick.level}) — "${pick.intro}"</span>`;
  };

  // 📥 CSV 백업
  $("btn-export-csv").onclick = () => {
    const header = "이름,부캐별명,지역,학교급,최애도구,주말충전,교실키워드,한줄인사,금손,웃김,공감\n";
    const rows = profiles.map((p) => [p.name, p.nickname, p.region, p.level, p.tool, p.weekend, p.keyword, `"${p.intro}"`, p.gold||0, p.laugh||0, p.heart||0].join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + header + rows], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "chungnam-geg-profiles.csv";
    a.click();
  };

  // 🗑️ 관리자 화면 원클릭 전체 초기화 모달
  $("btn-open-reset").onclick = () => {
    $("reset-pin-input").value = "";
    $("reset-error").textContent = "";
    $("reset-modal").style.display = "flex";
  };
  $("btn-cancel-reset").onclick = () => ($("reset-modal").style.display = "none");
  $("btn-confirm-reset").onclick = async () => {
    if ($("reset-pin-input").value !== HOST_PIN) {
      $("reset-error").textContent = "PIN 번호(0703)가 올바르지 않습니다.";
      return;
    }
    $("btn-confirm-reset").disabled = true;
    $("btn-confirm-reset").textContent = "삭제 중...";
    try {
      const [pSnap, mSnap] = await Promise.all([
        getDocs(collection(db, "profiles")),
        getDocs(collection(db, "messages"))
      ]);
      await Promise.all([
        ...pSnap.docs.map((d) => deleteDoc(d.ref)),
        ...mSnap.docs.map((d) => deleteDoc(d.ref))
      ]);
      pickedRouletteIds.clear();
      $("reset-modal").style.display = "none";
      toast("✅ 모든 데이터가 깔끔하게 초기화되었습니다!");
    } catch (err) {
      $("reset-error").textContent = "초기화 실패: Firestore 규칙에서 delete 권한을 확인해 주세요.";
    } finally {
      $("btn-confirm-reset").disabled = false;
      $("btn-confirm-reset").textContent = "🗑️ 전체 삭제 실행";
    }
  };
}

function renderHostViews() {
  $("host-wall-grid").innerHTML = profiles.map((p) => `
    <div class="host-wall-card">
      <img src="${p.avatar}" alt="${p.nickname}" />
      <div class="info"><strong>${p.nickname}</strong><br/>${p.name} (${p.region})</div>
    </div>`).join("");

  const topGold = [...profiles].sort((a, b) => (b.gold || 0) - (a.gold || 0)).slice(0, 3);
  $("award-goldhands").innerHTML = topGold.map((p, i) => `<p style="margin:10px 0;">${i + 1}위. <strong>${p.nickname}</strong> (${p.name}) — 🔥 ${p.gold || 0}</p>`).join("") || "데이터 대기 중";

  let best = { score: -1, a: null, b: null };
  for (let i = 0; i < profiles.length; i++) {
    for (let j = i + 1; j < profiles.length; j++) {
      const s = calcScore(profiles[i], profiles[j]);
      if (s > best.score) best = { score: s, a: profiles[i], b: profiles[j] };
    }
  }
  $("award-couple").innerHTML = best.a
    ? `<p style="font-size:20px;margin-top:12px;"><strong>${best.a.nickname}(${best.a.name})</strong> ❤️ <strong>${best.b.nickname}(${best.b.name})</strong></p><p style="color:#38bdf8;margin-top:6px;">일치율 ${best.score}%</p>`
    : "2명 이상 등록 시 자동 계산됩니다.";
}