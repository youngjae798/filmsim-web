# CLAUDE.md

FilmSim 카메라 앱의 필름 색감(238종)과 Lightroom 프로필(32종)을 브라우저에서 사진(JPG, PNG, Sony ARW, Panasonic RAW)에 입혀 보는 정적 웹 페이지입니다.
사진 한 장을 미리보며 저장하거나, 폴더 안 사진 전체를 ZIP으로 받을 수 있습니다.
사용법과 파일 설명은 `README.md`에 있습니다. 이 파일에는 코드를 고칠 때 지켜야 할 것만 적습니다.

## 사용자가 정한 것 (되돌리지 않음)

- Lightroom 프로필은 8비트 표 · 순수 감마 1.8 · 삼선형 보간으로 입힙니다(예전 WEB 룩 미리보기 페이지와 같은 방식). 사면체 보간이나 Camera Raw식 직선 구간으로 되돌리지 않습니다.
- 강도는 0~200%입니다. Lightroom 프로필만 100%를 넘고, 카메라 앱 필름은 100%에서 멈춥니다.
- Sony RAW는 카메라의 크리에이티브 스타일과 상관없이 언제나 표준 스타일로 현상합니다.
- RAW 현상에서 노이즈를 줄입니다(불량 화소, 밝기 입자, 색 얼룩). 노이즈 감소를 빼거나 끄지 않습니다.
- **저장**은 필름마다 JPEG를 따로 내려받습니다(ZIP 아님). **폴더 일괄 저장**만 ZIP입니다.

## 실행

- 빌드, 서버, 패키지 설치가 없습니다. `FilmSim_Web.html`을 브라우저로 직접 엽니다(`file://`).
- 인터넷 없이 동작해야 합니다. CDN이나 외부 라이브러리를 넣지 말고, 필요한 것은 직접 작성합니다.
- 스크립트는 `<script src>` 네 개(`films.js`, `lr.js`, `raw.js`, `app.js`)뿐입니다. `file://`에서는 ES 모듈과 `fetch`가 막히므로 쓰지 않습니다.

## 파일과 역할

손으로 쓰는 코드:

- `app.js`: 화면 동작 전부(IIFE 하나). 구역은 `// ----` 주석으로 나뉩니다:
  look maths, Lightroom looks, images, preview, film list, open / save, folder to ZIP, wiring.
- `raw.js`: RAW 현상(IIFE 하나, `window.CameraRaw`). 아래 "RAW 현상" 참고.
- `FilmSim_Web.html`, `style.css`: 페이지와 꾸밈.

생성 파일(**손으로 고치지 않습니다**):

- `films.js`: `assets/`에서 `tools/make-films.html` 또는 `tools/WebExport.java`로 만듭니다. `window.FILMS`.
  필드는 `n` 이름, `b` 브랜드(`FILM_<브랜드>`), `k` 종류, `g` 톤 커브(base64, u16 × 1024), `m` 3×3 행렬(×1024)입니다.
- `lr.js`: `LR/<브랜드>/*.xmp`에서 `tools/make-lr.html` 또는 `tools/LrExport.java`로 만듭니다. `window.LR_FILMS`.
  필드는 `n` 이름(앞에 붙은 브랜드 이름은 뺌), `b` 브랜드(`LR_<폴더 이름>`), `k` 빈 값, `d` 표 한 변 크기,
  `t` 3D 표(base64, u16 × d³ × RGB, 빨강이 가장 느리게 바뀜, 0..65535 = ProPhoto RGB 감마 1.8)입니다.

변환 도구와 그 입력(페이지는 읽지 않음):

- `assets/`: 카메라 앱(`sonyalpha-film/app/assets`)에서 복사한 필름 데이터.
- `LR/`: Lightroom Look 프로필(.xmp, Camera Raw RGBTable). 브랜드는 폴더 이름이고, 출처와 목록은 `LR/README.md`에 있습니다.
- `tools/`: `films.js`용(`make-films.html`, `WebExport.java`)과 `lr.js`용(`make-lr.html`, `LrExport.java`).
  **브라우저판과 Java판은 바이트 단위로 똑같은 결과를 내야 합니다.** 한쪽을 고치면 다른 쪽도 고칩니다.
  Java판은 Java 11 이상이 필요합니다(이 PC의 기본 `java`는 1.8, JDK 11은 `C:\Program Files\Microsoft\jdk-11.0.16.101-hotspot`).

## Lightroom 프로필 더하기

- 출처는 https://erlla.github.io/sony-a7m4-custom-firmware/ 의 `filters/<브랜드>/<이름>.xmp`입니다(브랜드 폴더는 `fuji`, `kodak`, `leica`, `ricoh`).
  받은 파일을 `LR/<브랜드>/`(`Fujifilm`, `Kodak`, `Leica`, `Ricoh`)에 넣고 `lr.js`를 다시 만든 뒤, `LR/README.md` 표(ΔE00, 날짜는 그 페이지 값)를 고칩니다.
- Ricoh Positive/Negative는 원본 이름이 중국어(`理光正片`/`理光负片`)라 `.xmp`의 `crs:Name`을 영어로 바꿔 두었습니다. 다시 받을 때 덮어쓰지 않습니다.

## 브랜드 이름과 순서

- 화면의 브랜드 칩은 `b` 값 그대로입니다. Lightroom 프로필은 `LR_`, 카메라 앱 필름은 `FILM_`로 시작해서 같은 브랜드끼리도 섞이지 않습니다.
  이 접두사는 변환 도구가 붙입니다.
- 칩 순서는 `app.js`의 `BRAND_ORDER`입니다. 목록에 없는 브랜드는 맨 뒤에 데이터 순서로 붙으니, `LR`에 브랜드 폴더를 더하면 여기에도 넣습니다.
  칩은 `_` 앞부분(`brandGroup()`)이 바뀔 때마다 `.chip-break`로 줄을 나눕니다(전체 / LR_ / FILM_).
- 한 브랜드 안의 필름 순서는 데이터 순서입니다. `lr.js`는 두 변환 도구의 `BRAND_ORDER`(브랜드)와
  `FILE_ORDER`(브랜드 안에서 맨 앞에 둘 파일, 나머지는 파일 이름순)로 정합니다. 바꿀 때는 두 도구를 똑같이 고칩니다.

## 색 계산

- 필름 적용은 `paint()` 하나로 합니다. `t`가 있는 필름(Lightroom)은 `applyLut`, 나머지는 `tables`/`apply`로 갑니다.
- **카메라 앱 필름: `tables`, `apply`는 카메라 앱 `FilmLook.java`를 그대로 옮긴 것이고, Java 결과와 비트 단위로 같습니다.**
  반올림, 시프트(`>> 14`), 정수 테이블 방식을 바꾸지 마세요. 속도 개선도 결과가 1비트라도 달라지면 안 됩니다.
- Lightroom 프로필(`applyLut`):
  1. `lutOf()`가 u16 표를 8비트로 줄입니다: `floor((v × 255 + 32767) / 65535) / 255`.
  2. sRGB → 선형 → ProPhoto(행렬 `TO_PRO`) → `[0, 1]`로 자르고 `x^(1/1.8)`(아래쪽 직선 구간 없음).
  3. 삼선형 보간으로 표를 찾고, 강도만큼 입력과 섞어(감마 1.8 공간) `[0, 1]`로 자릅니다.
  4. `x^1.8` → sRGB(행렬 `TO_SRGB`) → 자르고 sRGB 인코딩. 거듭제곱과 sRGB 인코딩은 `lutCurves()`의 65536칸 1D 표로 합니다.
  - 비트 단위로 맞출 기준은 없습니다. 같은 방법을 `Math.pow`로 정확히 계산한 값과 최대 1단계 차이,
    강도 0%에서 모든 색이 원본 그대로가 되도록 맞춰 두었습니다(0~200% 확인). 1D 표나 보간을 바꾸면 이 두 가지를 다시 확인합니다.
  - 흑백 프로필(ACROS)을 입히면 컬러 패치가 회색(채널 차이 ±2 정도)이 나와야 합니다(표 축 순서 확인용).
    아주 진한 빨강은 원래 표 때문에 47 정도 차이가 납니다.
- 강도: 슬라이더는 0~200%이고, 실제로 입히는 강도는 `strengthOf()`가 정합니다(Lightroom 200%, 카메라 앱 필름 100%까지).
  `tables`도 자체로 100%에서 자르므로 카메라 앱 결과는 바뀌지 않습니다.
  캡션과 파일 이름에는 `strengthTag()`로 실제 강도를 적습니다. 100%를 넘기고 카메라 앱 필름이 보이거나 골라져 있으면 `#strengthNote`가 나옵니다.
  썸네일은 언제나 100%로 그립니다.

## RAW 현상 (`raw.js`)

- 흐름: `open()`이 파일을 읽고, 제조사별 함수가 센서 데이터를 같은 모양
  `{w, h, data, cfa, black, white, wb}`(레벨은 `data` 단위)로 만든 뒤, 공통 `develop()`이 현상합니다.
  - Sony(TIFF 매직 42): `sensor()`. SR2 암호 블록(화이트밸런스, 블랙·화이트 레벨), 손실(ARW2)·무손실(무손실 JPEG 타일)·비압축.
    끝에 raw IFD의 DNG `DefaultCropOrigin`/`DefaultCropSize`(50719/50720)로 카메라 JPEG와 같은 영역만 남깁니다(`defaultCrop()`).
    무손실 파일은 512px 타일 단위로 덧붙인 빈 영역이 있어서 이 자르기가 꼭 필요합니다.
    무손실 압축 M·S 크기(사진 해석 6 = YCbCr 4:2:0, 15비트)는 읽지 않습니다. `supported: false`가 되어 미리보기 JPEG로 열립니다.
  - Panasonic(TIFF 매직 0x55): `panaLayout()`/`panaSensor()`. IFD0의 전용 태그를 씁니다. 센서 크기 0x02/0x03,
    이미지 영역 0x04~0x07(위·왼쪽·아래·오른쪽), CFA 0x09(센서 전체 기준이라 잘라 낸 위치만큼 옮김),
    화이트 0x0e, 블랙 0x1c~0x1e, 화이트밸런스 0x24~0x26. 값은 16비트 칸의 위쪽 12비트에 있어 `>> 4` 합니다.
    비압축(픽셀당 2바이트)만 읽습니다. 압축 `.raw`(약 8/7바이트)와 `.rw2`는 `supported: false`가 됩니다.
  - 새 제조사를 넣을 때도 같은 모양을 돌려주는 함수를 만들어 `develop()`에 넘깁니다. 확장자는 `isRaw()`에 더합니다.
- `develop()` 순서: 레벨 정규화 → 불량 화소 보정 → Malvar-He-Cutler 디모자이크 → 기종별 색 행렬(`CAMERAS`, 키는 EXIF 모델 이름)
  → 톤 커브 → 노이즈 감소 → EXIF 방향대로 돌려 RGBA로 씁니다.
- 톤 커브(`tone`, 0..255 반올림 전 값의 표)는 둘 중 하나입니다.
  - 보통은 카메라 미리보기 JPEG의 밝기 분포에 맞춥니다(`toneTable()`). 미리보기가 없으면(Panasonic `.raw`) sRGB로만 바꿉니다.
  - Sony 파일의 크리에이티브 스타일이 Standard(Creative Look 기종은 `ST`)가 아니거나 대비가 0이 아니면 고정 커브
    `STANDARD_TONE`을 씁니다(`curveTable()`). 미리보기가 그 스타일(예: 흑백, 대비 +2)로 되어 있어 맞추면 안 되기 때문입니다.
    스타일은 `creativeStyle()`이 MakerNote 0xb020(이름)과 0x2004(대비)에서 읽고, 태그가 없으면 미리보기에 맞춥니다.
- 노이즈 감소(`// ---- noise` 구역). 카메라는 자기 JPEG에서 노이즈를 지우므로 현상에서도 줄입니다.
  없으면 LR 프로필이 대비·채도를 올리면서 색 얼룩과 입자가 도드라집니다.
  - `fixDefects()`: 같은 색 이웃 8개(2칸 거리)보다 크게 벗어난 화소(0이 된 화소 등)를 가까운 이웃 4개 평균으로 바꿉니다.
    진짜 작은 반짝임을 지우지 않도록 기준을 엄격하게 두었습니다(이웃 최댓값의 2배 + 4096 초과, 최솟값의 절반 − 2048 미만).
  - 현상은 `NR_STRIP`줄씩, 위아래로 `NR_MARGIN`줄을 더 현상해 필터 여유로 씁니다. 톤까지 입힌 값을 Y, B−Y, R−Y 평면에 담고
    `denoise()`가 다듬습니다. 밝기는 원본 크기 5탭, 색은 절반 크기 7탭 양방향(bilateral) 필터를 가로·세로로 한 번씩 돌립니다.
    색 필터는 밝기 경계에서도 멈춥니다. 색은 절반 크기에서 다시 선형 보간으로 키웁니다.
  - 거친 단계: 위 필터는 몇 화소 거리만 닿아 4~28화소 크기 얼룩이 남으므로(LR 프로필이 하늘에서 키움), 한 단계 작은 크기에서
    같은 필터를 한 번 더 돌리고 "다듬은 값 − 다듬기 전 값"만 선형 보간으로 키워 더합니다(`addScaledUp()`).
    색은 다듬은 절반 크기 색을 ¼ 크기에서(`smoothChroma`, 같은 한계값), 밝기는 다듬기 전 밝기를 절반·¼ 크기에서
    (`smoothPlane`, 7탭, 한계값은 `noise.hy`의 `NR_LUMA`배) 다듬고, 두 밝기 차이는 절반 크기에서 합친 뒤 한 번에 `L`로 키웁니다.
    ¼ 크기 필터 때문에 `NR_MARGIN`은 16이고, 띠 시작이 4의 배수여야 띠마다 ¼ 격자가 맞습니다(`NR_STRIP`은 4의 배수로 둠).
  - 세기는 `noiseLevel()`이 사진마다 잽니다(띠 몇 개를 현상해 8×8 블록 중 조용한 20%). 필터 폭은 그 값의 `NR_LUMA`·`NR_CHROMA`배라
    노이즈가 적은 사진은 거의 그대로 나옵니다.
  - 속도: 1,000만 화소 현상이 거친 단계 전 약 1.5~1.8초(노이즈 감소 전 0.3초)였습니다. 2,400만 화소(α7)는 거친 단계 전 3.4~4.2초,
    뒤 node 4.5초·Chrome 5.0초입니다. 밝기 필터 두 개(`smoothLuma`, `smoothPlane`)의 안쪽은 펼쳐 써서 빠르게 했습니다.
- 실제 파일로 확인한 범위(시험 파일은 저장소에 넣지 않습니다):
  - ILCE-7M4(α7 IV): 비압축, 무손실 L, 손실 압축. 카메라 미리보기와 채널 평균 0.4 이내, 픽셀 평균 차이 약 4/255.
    표본은 https://dl.photoprism.app/samples/Brands/Sony/Sony%20a7IV/ (CC BY-NC-SA, 같은 장면을 압축 방식별로 찍은 파일).
  - ILCE-7(α7): 손실 압축. DefaultCrop 태그가 없어 6048×4024로 나옵니다(카메라 JPEG는 6000×4000이고 렌즈 왜곡이 보정됨).
    `STANDARD_TONE`은 이 기종의 Standard(대비 0, DRO Auto) 파일 한 장과 그 카메라 JPEG에서 쟀습니다. 화면 가운데에서
    블록마다 위치를 맞춘 픽셀 쌍(선형 sRGB 인코딩 값 → JPEG 값)의 중앙값을 단조 증가로 다듬은 것입니다.
    같은 파일에 쓰면 카메라 JPEG와 채널 평균 3 이내이고, BW·대비 +2로 찍은 파일이 표준 톤으로 나오는 것을 눈으로 확인했습니다.
    Standard로 찍은 다른 장면의 ARW·JPEG 쌍이 생기면 커브를 다시 재 봅니다.
  - Panasonic DMC-LX2: 비압축 `.raw` 하나. 노이즈 감소도 이 파일로 맞췄습니다. 하늘의 노이즈(7×7 평균과의 차이 표준편차)가
    밝기 2.4 → 0.8, 색 1.4~2.1 → 0.2로 카메라 JPEG(0.8, 0.6) 수준이 되었습니다.
  - `CAMERAS`의 나머지 행렬은 검증하지 않았습니다. 다른 기종 파일이 생기면 카메라 미리보기와 색을 비교합니다.
  - ILCE-7(α7) 노이즈 감소: Standard·대비 +2(`STANDARD_TONE`)로 파란 하늘을 찍은 손실 압축 파일 하나. 거친 단계는 이 파일로 넣었습니다.
    - 고운 노이즈: 하늘의 빨강 채널이 노이즈 감소 없이 4.6(LR M9 Standard를 입히면 7.4), 노이즈 감소 뒤 0.95로 카메라 JPEG(0.94) 수준입니다.
    - 굵은 얼룩(4×4로 줄여 잰 밝기 / B−Y / R−Y, 카메라 JPEG 0.48 / 0.34 / 0.43): 거친 단계 전에는 현상 0.64 / 0.22 / 0.54,
      M9 Standard 1.19 / 0.45 / 0.86, REALA ACE 0.96 / 0.47 / 0.74로 대비를 키운 그림에서 얼룩이 보였습니다.
      거친 단계 뒤에는 현상 0.22 / 0.10 / 0.21, M9 0.43 / 0.20 / 0.34, REALA ACE 0.36 / 0.22 / 0.30입니다.
      나무껍질·가지의 세부(7×7 평균과의 차이)와 띠 경계(256줄마다)는 그대로입니다.
    - 웹 페이지에서 ARW를 열어 M9 Standard로 저장한 JPEG도 같습니다. 얼룩 1.23 / 0.51 / 0.88 → 0.49 / 0.29 / 0.43, 세부 그대로.
      node 현상에 LR을 입힌 결과와 페이지 저장 JPEG는 평균 1.5단계 안으로 맞습니다(미리보기 크기 조절과 JPEG 압축 차이).
    - 남은 점: 하늘 밝기 입자(현상 0.41)가 카메라 JPEG(0.83)보다 매끈해서, 대비를 5배로 키우면 8비트 반올림 경계가 조금 큰 덩어리로 보입니다.
      보통 크기에서는 보이지 않습니다. 하늘에 띠(밴딩)가 보이는 사진이 나오면 RGBA로 쓸 때 ±0.5 디더를 검토합니다.
      거친 단계는 Panasonic 파일로 다시 보지 않았습니다.

## 화면 상태

- 필름 선택은 `state.picked`(저장할 필름들, 고른 순서)와 `state.film`(미리보기에 보이는 필름)으로 나뉩니다.
  선택을 바꾼 뒤에는 `refresh()`로 썸네일 표시, 저장 버튼, 강도 안내를 맞추고, 미리보기는 `show()`/`render()`로 갱신합니다.
- `state.image`는 `<img>`(JPG, PNG) 또는 `<canvas>`(현상한 RAW)입니다. 둘 다 `drawImage`로 그리고, 크기는 `sizeOf()`로 읽습니다.
  다 쓴 사진은 `release()`로 비웁니다(원본 크기 사진은 장당 수백 MB를 쓰므로 바로 비워야 합니다).
- RAW는 `loadRaw()`가 엽니다(`open()`과 `batch()`가 같이 씀). 현상에 실패하면 파일 속 미리보기 JPEG를 돌려주고 `preview: true`로 알립니다.

## 저장

- 사진 한 장을 필름마다 원본 크기 JPEG(품질 0.92)로 만드는 일은 `eachFilm()`이 합니다. 파일 이름은 `outName()`이 정합니다.
- **저장**(`save()`): 필름마다 JPEG를 따로 내려받습니다(사이에 400ms 간격).
- **폴더 일괄 저장**(`batch()`): ZIP으로 받습니다. 폴더 구조를 ZIP 안에 그대로 두고, 겹치는 이름에는 ` (2)`를 붙입니다.
  ZIP은 `Zip`이 직접 만들고(무압축, UTF-8 이름, CRC32), `ZIP_LIMIT`(2GB)을 넘으면 다음 ZIP으로 나눕니다. ZIP64는 쓰지 않습니다.
  ZIP 이름의 강도는 고른 필름들이 실제로 받는 강도 중 가장 높은 값입니다.
- 진행 표시는 `busyOn()`/`busyOff()`, 취소는 `cancelled` 플래그, 겹쳐 실행 막기는 `saving` 플래그입니다.

## 고칠 때 주의할 점

- 코드 스타일: `var`와 `function`을 쓰는 ES5 위주(파일 읽기와 저장에만 `async/await`). 화면 문구는 한국어, 코드 주석은 영어입니다.
- 휴대폰 화면(`@media (max-width: 820px)`)도 지원합니다. Ctrl/Shift 클릭처럼 키보드가 필요한 기능에는 터치용 대안을 둡니다.
  폴더를 고를 수 없는 브라우저에서는 `#folder` 입력이 여러 파일 선택으로 동작합니다.
- 동작을 바꾸면 `README.md`의 사용법도 같이 고칩니다.

## 확인 방법

자동 테스트는 없습니다. 고친 뒤 최소한 다음을 확인합니다.

- `node --check app.js`, `node --check raw.js`로 문법 확인(`--check`는 파일 하나만 봅니다).
- 계산만 볼 때는 node에서 `app.js`의 해당 구역을 잘라(예: `function mul3`부터 `/** Applies any film` 앞까지) `new Function`으로 꺼내고,
  `lr.js`는 `window`를 빈 객체로, `atob`은 `Buffer`로 채운 뒤 `eval`합니다.
- 화면 동작은 헤드리스 Chrome으로 확인합니다. 확인용 HTML을 프로젝트 밖(scratchpad)에 만들어 `FilmSim_Web.html`을 `<iframe>`으로 띄우고,
  iframe의 `HTMLAnchorElement.prototype.click`(다운로드 이름과 blob 주소 기록)과 `alert`를 바꾼 뒤 결과를 `<pre>`에 적습니다.
  ```
  chrome --headless=new --disable-gpu --allow-file-access-from-files --virtual-time-budget=120000 --dump-dom file:///.../test.html
  ```
  - 사진 한 장은 `DataTransfer`로 만든 `drop` 이벤트로 넣습니다. `File`·`DataTransfer`·`DragEvent`는 iframe의 것(`contentWindow.…`)으로 만들어
    iframe의 `window`에 보냅니다. 2,400만 화소 ARW를 열고 LR 필름 하나로 저장하는 데까지는 `--virtual-time-budget=300000`으로 끝납니다.
  - 폴더는 `webkitRelativePath`를 `Object.defineProperty`로 단 `File`들을 `#folder` 입력의 `files`에 넣고 `change`를 보냅니다.
  - RAW 같은 바이너리는 `XMLHttpRequest`에 `overrideMimeType('text/plain; charset=x-user-defined')`로 읽어 `File`로 만듭니다.
  - 받은 ZIP은 blob 주소를 `fetch`해 항목, CRC, JPEG 시작·끝을 검사하고, base64로 꺼내 .NET `ZipFile`로도 풀어 봅니다.
    ZIP 나누기는 `ZIP_LIMIT`을 작게 바꾼 `app.js` 사본으로 확인합니다.
  - 헤드리스에서는 `requestAnimationFrame`이 드물게 돌거나 아예 멈춰 `render()`가 그려지지 않습니다.
    iframe이 뜨자마자 `requestAnimationFrame`을 `setTimeout(…, 16)`으로 바꿔 끼우고, 결과는 고정 시간 대신 조건이 맞을 때까지 기다려 읽습니다
    (사진 열기는 `#view`의 너비가 커지고 픽셀 알파가 255가 될 때까지, 저장은 `#save`가 켜질 때까지, 강도는 `#caption`이 기대한 글자가 될 때까지).
    썸네일 캔버스도 있으니 "아무 캔버스나 생김"으로 기다리지 않습니다.
  - 필름 카드를 누르고 나면 `#caption`이 그 필름 이름이 될 때까지 기다립니다. 첫 클릭이나 연달아 누른 클릭은
    가끔 반영되지 않으니, 안 바뀌면 다시 누릅니다. `.film`은 목록을 다시 그리면 바뀌므로 누를 때마다 새로 찾습니다.
  - 저장하려면 먼저 필름을 골라야 합니다. `.film` 목록의 0번은 "원본"이라 1번 이후를 누릅니다.
  - 원본 크기 RAW로 저장과 폴더 일괄 저장을 한 번에 돌리면 `--virtual-time-budget` 안에 끝나지 않아 결과가 잘립니다. 한 번에 하나씩 확인합니다.
  - 결과 그림은 `canvas.toDataURL()`을 `<pre>`에 적어 파일로 꺼내 눈으로 봅니다.
- `raw.js`를 고쳤다면:
  - 구조만 바꿨을 때는 `git show HEAD:raw.js`로 꺼낸 예전 파일과 새 파일을 node에서 같은 입력으로 돌려
    RGBA가 바이트 단위로 같은지 봅니다(`window`를 빈 객체로 두고 `eval`. 실제 파일이 없으면 작은 비압축 TIFF나 Panasonic 파일을 직접 만듦).
    노이즈 감소가 있으면 두 쪽 결과가 다르므로, 새 파일에서 `fixDefects(…)`와 `denoise(…)` 호출을 빼고
    출력에 `P.L`·`fU`·`fV` 대신 `P.Y`·`P.U`·`P.V`를 쓰게 소스 문자열을 바꾼 뒤 비교합니다. 방향(orientation) 1, 3, 6에서 모두 봅니다.
  - 노이즈는 같은 영역에서 Y, Cb, Cr마다 "픽셀 − 7×7 평균"의 표준편차로 재서 카메라 JPEG와 비교하고, 100% 크기로 잘라 눈으로 봅니다
    (하늘처럼 평평한 곳, 어두운 곳, 글자처럼 가는 곳). 굵은 얼룩은 이 값에 잘 안 잡히므로 4×4 평균으로 줄인 뒤 같은 방법으로 따로 재고,
    눈으로 볼 때는 "픽셀 − 15×15 평균"을 8배로 키운 그림을 씁니다. LR을 입히면 얼룩이 커지므로 대비가 센 프로필(M9 Standard)로도 봅니다.
  - node에서 현상할 때 `develop()`에 넘기는 미리보기는 `{width, height, data}`(RGBA, 긴 변 1024 정도)입니다. 카메라 JPEG를 줄여 넣어도 됩니다.
    LR을 입힐 때는 `app.js`의 `function mul3`부터 `/** Applies any film` 앞까지를 꺼내 `applyLut`을 씁니다.
  - 현상 결과는 카메라 미리보기와 비교합니다. 헤드리스 Chrome은 수십 MB짜리 RAW를 비동기로 읽으면 다 읽기 전에 `--dump-dom` 결과를 내보냅니다.
    `<script>` 안에서 동기 `XMLHttpRequest`로 읽고 바로 `CameraRaw.open(…).develop()`하면 끝까지 돌고 결과가 남습니다(20MB 파일 확인).
    node와 결과가 같은지는 픽셀 몇 개와 해시로 비교합니다. 원본 크기 RAW 현상에는 `node --max-old-space-size=4096`이 필요합니다.
  - 카메라 JPEG(원본 크기)를 node에서 픽셀로 쓰려면 PowerShell `System.Drawing.Bitmap`의 `LockBits`(24bpp, BGR 순서)로 풀어 파일로 씁니다.
  - 내부 함수가 필요하면 `eval` 전에 소스 문자열을 바꿔 꺼냅니다(예: `develop()` 첫 줄에서 센서 데이터를 그대로 돌려주게 함).
- 변환 도구를 고쳤다면 Java판과 브라우저판 출력이 같은지 비교합니다(브라우저판은 `#dir` 입력의 `files`를 `Object.defineProperty`로 채우고 `change`를 보냄).
  - 내려받은 blob을 `crypto.subtle.digest('SHA-256')`으로 재서 Java 출력의 `sha256sum`과 비교합니다. 정렬도 확인하도록 파일을 거꾸로 넣습니다.
  - `make-films.html`은 파일이 239개라 오래 걸립니다. `#save`가 켜질 때까지 넉넉히(가상 시간 수백 초) 기다립니다.
  - 도구를 고치기 전에 지금 도구로 다시 만든 결과가 저장소의 `films.js`/`lr.js`와 같은지 먼저 봅니다. 그래야 바뀐 부분만 비교할 수 있습니다.
