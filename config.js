// Firebase 설정 (Firebase 콘솔 > 프로젝트 설정 > 내 앱에서 복사한 값 입력)
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSy...",                  // ← 실제 키 값
  authDomain: "chungnam-geg.firebaseapp.com",
  projectId: "chungnam-geg-xxxx",       // ← 여기가 비었거나 '여기에_'가 남아있던 것!
  storageBucket: "chungnam-geg.firebasestorage.app",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef..."
};

// 진행자 전용 스크린 비밀번호
export const HOST_PIN = "0703";

// 선택지 데이터 (18~20명 맞춤 구성)
export const REGIONS = ["천안", "아산", "공주", "서산", "논산", "당진", "보령", "홍성", "예산", "태안", "부여", "서천", "금산", "청양", "계룡"];
export const LEVELS = ["유치원", "초등학교", "중학교", "고등학교", "특수학교", "교육청/기관"];
export const TOOLS = ["Gemini", "클래스룸", "문서/슬라이드", "스프레드시트", "설문지", "노트북LM", "구글 사이트"];

export const WEEKENDS = [
  "집콕 OTT·유튜브", "감성 카페 투어", "캠핑·등산·자연",
  "헬스·러닝·운동", "맛집·미식 탐방", "독서·전시·공부",
  "게임·보드게임", "드라이브·당일치기", "반려동물·가족시간"
];

export const KEYWORDS = [
  "AI 융합수업", "업무 자동화", "학생 소통·공감",
  "워라밸 사수", "에듀테크 도전", "프로젝트 수업",
  "학급경영 꿀팁", "동료교사 네트워킹", "디지털 리터러시"
];
