# CLAUDE.md

FilmSim 카메라 앱의 필름 색감(238종)을 브라우저에서 사진에 입혀 보는 정적 웹 페이지입니다.
사용법과 파일 설명은 `README.md`에 있습니다. 이 파일에는 코드를 고칠 때 지켜야 할 것만 적습니다.

## 실행

- 빌드, 서버, 패키지 설치가 없습니다. `index.html`을 브라우저로 직접 엽니다(`file://`).
- 인터넷 없이 동작해야 합니다. CDN이나 외부 라이브러리를 넣지 말고, 필요한 것은 직접 작성합니다.
- 스크립트는 `<script src>` 두 개(`films.js`, `app.js`)뿐입니다. `file://`에서는 ES 모듈과 `fetch`가 막히므로 쓰지 않습니다.

## 파일과 역할

- `app.js`: 화면 동작 전부(IIFE 하나). 구역은 `// ----` 주석으로 나뉩니다: look maths, images, preview, film list, open / save, wiring.
- `films.js`: **생성 파일이라 손으로 고치지 않습니다.** `assets/`에서 `tools/make-films.html` 또는 `tools/WebExport.java`로 다시 만듭니다.
  필드는 `n` 이름, `b` 브랜드, `k` 종류, `g` 톤 커브(base64, u16 × 1024), `m` 3×3 행렬(×1024)입니다.
- `assets/`: 카메라 앱(`sonyalpha-film/app/assets`)에서 복사한 원본 데이터. 변환 도구의 입력일 뿐 페이지는 읽지 않습니다.
- `tools/`: `films.js` 변환 도구. 브라우저판과 Java판은 똑같은 결과를 내야 합니다. 한쪽을 고치면 다른 쪽도 고칩니다.

## 고칠 때 주의할 점

- **색 계산(`tables`, `apply`)은 카메라 앱 `FilmLook.java`를 그대로 옮긴 것이고, Java 결과와 비트 단위로 같게 맞춰 두었습니다.**
  반올림, 시프트(`>> 14`), 정수 테이블 방식을 바꾸지 마세요. 속도 개선도 결과가 1비트라도 달라지면 안 됩니다.
- 브랜드 순서는 `films.js`가 아니라 `app.js`의 `BRAND_ORDER`에서 정합니다. 목록에 없는 브랜드는 맨 뒤에 `films.js` 순서로 붙습니다.
- 필름 선택은 `state.picked`(저장할 필름들, 고른 순서)와 `state.film`(미리보기에 보이는 필름)으로 나뉩니다.
  선택을 바꾼 뒤에는 `refresh()`로 썸네일 표시와 저장 버튼을 맞추고, 미리보기는 `show()`/`render()`로 갱신합니다.
- 여러 장 저장은 필름마다 JPEG를 따로 내려받습니다(사이에 400ms 간격). ZIP으로 묶는 방식은 사용자가 원하지 않아 되돌렸습니다.
- 코드 스타일: `var`와 `function`을 쓰는 ES5 위주(비동기 저장에만 `async/await`). 화면 문구는 한국어, 코드 주석은 영어입니다.
- 휴대폰 화면(`@media (max-width: 820px)`)도 지원합니다. Ctrl/Shift 클릭처럼 키보드가 필요한 기능에는 터치용 대안을 둡니다.
- 동작을 바꾸면 `README.md`의 사용법도 같이 고칩니다.

## 확인 방법

자동 테스트는 없습니다. 고친 뒤 최소한 다음을 확인합니다.

- `node --check app.js`로 문법 확인.
- 클릭이나 저장 같은 동작은 헤드리스 Chrome으로 확인할 수 있습니다. 확인용 HTML을 프로젝트 밖에 만들어 `films.js`, `app.js`를 불러오고,
  `HTMLAnchorElement.prototype.click`을 바꿔 다운로드 이름을 기록한 뒤 결과를 `<pre>`에 적습니다. 사진은 `DataTransfer`로 만든 `drop` 이벤트로 넣습니다.
  ```
  chrome --headless=new --disable-gpu --allow-file-access-from-files --virtual-time-budget=60000 --dump-dom file:///.../test.html
  ```
  헤드리스에서는 `requestAnimationFrame`이 드물게 돌아 캡션 같은 화면 갱신이 늦게 보일 수 있습니다. 결과는 고정 시간 대신 조건이 맞을 때까지 기다려서 읽습니다.
