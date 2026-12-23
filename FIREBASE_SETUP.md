# Let's go Home v2.00 — Google Firebase 클라우드 자동 백업 설정 가이드

이 안내대로 **한 번만(약 3분)** 설정하시면, 이후부터는 스마트폰과 PC에서 **Google 로그인**만으로 근무·연차·테마 기록이 Google Cloud(서울 리전)에 **실시간 자동 백업 & 자동 복구**됩니다. (무료 Spark 플랜 · 신용카드 등록 불필요)

---

## 1단계: Firebase 무료 프로젝트 만들기
1. [Firebase Console](https://console.firebase.google.com)에 본인 Google 계정으로 로그인합니다.
2. **`프로젝트 만들기` (또는 `새 Firebase 프로젝트 만들기`)** 클릭
3. 프로젝트 이름 입력: 예) `lets-go-home` → **`계속`**
4. Google 애널리틱스 사용 여부는 **꺼도(해제해도) 무방**합니다 → **`프로젝트 만들기`** → 완료 후 **`계속`**

---

## 2단계: Google 로그인(Authentication) 활성화
1. 좌측 메뉴 **`빌드` → `Authentication`** 클릭 → **`시작하기`** 클릭
2. **`Sign-in method`** 탭에서 **`Google`** 선택
3. 우측 상단 **`사용 설정`** 토글 ON
4. 프로젝트 지원 이메일에서 **본인 Gmail 주소** 선택 → **`저장`**
5. 같은 `Authentication` 화면의 **`Settings` → `승인된 도메인`** 탭에서 **`도메인 추가`** 클릭:
   * 본인 GitHub Pages 도메인 추가: 예) `<본인아이디>.github.io`
   * *(로컬 PC 테스트용 `localhost`는 기본으로 이미 등록되어 있습니다.)*

---

## 3단계: Cloud Firestore 데이터베이스 만들기 (서울 리전)
1. 좌측 메뉴 **`빌드` → `Firestore Database`** 클릭 → **`데이터베이스 만들기`** 클릭
2. **위치(리전)**: **`asia-northeast3 (서울)`** 선택 → **`다음`**
3. **보안 규칙**: **`프로덕션 모드에서 시작`** 선택 → **`만들기`**
4. 생성이 완료되면 상단 **`규칙(Rules)`** 탭을 클릭하고, 기존 내용을 아래 코드로 교체한 뒤 **`게시(Publish)`** 클릭:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```
> **보안 설명**: 위 규칙은 **로그인한 본인 계정(`uid`)만 본인의 근무 데이터를 읽고 쓸 수 있도록** 서버 단에서 원천 차단합니다.

---

## 4단계: 웹 앱 등록 및 `firebaseConfig` 연결
1. 좌측 상단 **톱니바퀴(⚙️) → `프로젝트 설정`** 클릭
2. 화면 아래 **`내 앱`** 섹션에서 **웹 아이콘(`</>`)** 클릭
3. 앱 닉네임 입력(예: `LetsGoHome`) → **`앱 등록`** 클릭 *(Firebase Hosting 체크 불필요)*
4. 화면에 표시되는 **`firebaseConfig`** 값 6개(`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`)를 복사합니다.
5. `Gohome\v2.00\firebase-config.js` 파일을 메모장/에디터로 열어 `YOUR_...` 부분을 복사한 값으로 교체 후 저장합니다.
   *(또는 앱 상단의 **`☁️ 클라우드 백업 설정 필요`** 버튼을 눌러 붙여넣으면 즉시 테스트할 수 있습니다.)*

---

## 5단계: GitHub에 v2.00 업로드
1. GitHub 저장소의 **`Code` → `Add file` → `Upload files`** 클릭
2. `Gohome\v2.00` 폴더 안의 파일들을 드래그 앤 드롭 (`index.html`, `styles.css`, `app.js`, `cloud.js`, `firebase-config.js`, `sw.js`, `manifest.json`) → **`Commit changes`**
3. 1~2분 후 스마트폰에서 앱을 새로고침하고 상단 **`☁️ Google 로그인으로 자동 백업 시작`**을 눌러 Google 로그인하면 완료됩니다!
   * 기존 스마트폰에 저장되어 있던 근무 기록은 로그인과 동시에 **자동으로 클라우드에 첫 백업**됩니다.
   * 이후 브라우저 데이터를 삭제하거나 새 스마트폰에 앱을 설치해도 **Google 로그인만으로 모든 기록이 100% 자동 복구**됩니다.
