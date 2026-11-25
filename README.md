# FilmSim Web

브라우저에서 사진에 FilmSim 카메라 앱의 필름 색감(238종)과 Lightroom 프로필 색감(32종)을 입혀 보는 페이지입니다.
서버도, 설치도, 인터넷 연결도 필요 없습니다. 이 폴더를 통째로 다른 PC에 복사한 뒤
`FilmSim_Web.html`을 더블클릭하면 됩니다(Windows, Mac 모두). 사진은 컴퓨터 밖으로 나가지 않습니다.

## 사용법

1. `FilmSim_Web.html`을 Chrome, Edge, Firefox, Safari 중 하나로 엽니다.
2. 사진을 창에 끌어다 놓거나, **사진 열기**를 누르거나, 복사한 이미지를 Ctrl+V로 붙여 넣습니다.
   JPG, PNG 말고 Sony RAW(ARW)와 Panasonic RAW(.RAW)도 열 수 있습니다 (아래 "RAW 열기").
3. 오른쪽 목록에서 필름을 고릅니다. 위쪽 칩으로 브랜드를 거르고, 검색창으로 이름을 찾습니다.
   `LR_`로 시작하는 칩(**LR_Leica**, **LR_Ricoh**, **LR_Fujifilm**, **LR_Kodak**)에는 `LR` 폴더의 Lightroom 프로필이 브랜드별로 있습니다.
   카메라 앱 필름은 `FILM_`로 시작하는 칩(**FILM_Kodak**, **FILM_Fujifilm**, **FILM_Cine** …)에 있어서, 같은 브랜드도 서로 섞이지 않습니다.
4. **강도**(0~200%)로 효과를 줄이거나 키웁니다. 카메라 앱의 Strength, Lightroom 프로필의 양(Amount)과 같은 방식입니다.
   Lightroom 프로필(`LR_`)은 200%까지 세게 할 수 있고, 카메라 앱 필름(`FILM_`)은 100%까지만 적용됩니다
   (100%를 넘기면 슬라이더 아래에 안내가 나오고, 카메라 앱 필름은 100%로 입혀집니다).
5. **원본 비교**를 누르고 있거나, 사진을 누르고 있거나, 스페이스바를 누르고 있으면 원본이 보입니다.
6. **저장**을 누르면 원본 크기 JPEG(품질 92)가 `원본이름_브랜드 필름명.jpg`(예: `DSC0001_FILM_Kodak Portra 400.jpg`, `DSC0001_LR_Kodak Portra 400 B.jpg`)로 저장됩니다.
   강도가 100%가 아니면 이름 끝에 `60%`, `150%`처럼 그 필름에 실제로 입힌 강도가 붙습니다(카메라 앱 필름은 100%를 넘지 않음).
7. 필름을 여러 장 고르면 **저장 (N장)** 한 번으로 고른 필름마다 한 장씩, 고른 순서대로 저장됩니다.
   - Ctrl+클릭(Mac은 Cmd+클릭): 필름을 하나씩 더하거나 뺍니다.
   - Shift+클릭: 마지막으로 누른 필름부터 지금 누른 필름까지 한꺼번에 고릅니다.
   - **여러 장 선택** 버튼: 켜 두면 그냥 눌러도 Ctrl+클릭처럼 동작합니다(휴대폰용).
   - **선택 해제**: 지금 보고 있는 필름만 남깁니다. **원본**을 누르면 선택이 모두 풀립니다.
   - 처음 여러 장을 저장할 때 브라우저가 "여러 파일 다운로드"를 허용할지 물으면 허용을 누르세요.
8. **폴더 일괄 저장**: 필름을 고른 뒤 이 버튼을 누르고 폴더를 고르면, 폴더 안 사진(하위 폴더 포함, JPG·PNG·ARW·RAW 등) 모두에
   고른 필름 전부를 지금 강도로 입혀 ZIP 하나로 받습니다. 이름은 `폴더이름_필름명.zip`(필름이 여러 개면 `폴더이름_필름 N종.zip`)이고,
   ZIP 안의 파일 이름은 6번과 같으며 하위 폴더 구조를 그대로 둡니다.
   - 진행 중에 **취소**를 누르면 멈춥니다. 열지 못한 파일은 건너뛰고 끝에 알려 줍니다.
   - ZIP이 2GB를 넘으면 `(1)`, `(2)`처럼 나눠 받습니다.
   - 휴대폰처럼 폴더를 고를 수 없는 브라우저에서는 사진 여러 장을 직접 골라도 됩니다.

키보드: ← → 로 필름 이동(여러 장을 골랐을 때는 고른 필름끼리 이동), 스페이스바를 누르고 있는 동안 원본 보기.

## 파일

| 파일 | 내용 |
| --- | --- |
| `FilmSim_Web.html` | 페이지 |
| `style.css` | 화면 꾸밈 |
| `app.js` | 사진 열기, 필름 적용, 저장 |
| `raw.js` | RAW 현상(Sony ARW, Panasonic RAW) |
| `films.js` | 필름 238종의 톤 커브와 색 행렬 (`sonyalpha-film/app/assets`에서 생성) |
| `lr.js` | Lightroom 프로필 32종의 3D 색 표 (`LR` 폴더에서 생성) |
| `SPEKTRAFILM_LICENSE.txt` | Spektrafilm 필름의 라이선스 (CC BY-SA 4.0) |
| `assets/` | 앱의 필름 원본 데이터 (`sonyalpha-film/app/assets` 복사본: `films.txt`, `films/*.bin`). 변환 도구의 입력 |
| `tools/make-films.html` | `assets`로 `films.js`를 만드는 변환 도구, 브라우저용 (Java 필요 없음) |
| `tools/WebExport.java` | 같은 변환 도구의 Java 버전 (Java 11 이상) |
| `tools/make-films.bat` | Java 버전을 더블클릭으로 실행 (Windows) |
| `LR/` | Lightroom 프로필 원본 (`<브랜드>/*.xmp`, 목록은 `LR/README.md`). `lr.js` 변환 도구의 입력 |
| `tools/make-lr.html` | `LR`로 `lr.js`를 만드는 변환 도구, 브라우저용 |
| `tools/LrExport.java`, `tools/make-lr.bat` | 같은 변환 도구의 Java 버전과 더블클릭 실행 파일 |

`assets/`, `LR/`, `tools/`는 필름 목록을 바꿀 때만 씁니다. 사진에 색감을 입히는 데는 필요 없습니다.

## 색 계산

두 종류의 필름은 색을 바꾸는 방식이 다릅니다. 카메라 앱 필름은 "톤 커브 하나 + 3×3 색 행렬"이라는 간단한 공식이고,
Lightroom 프로필은 "모든 색에 대한 변환 표(3D LUT)"입니다.

### 카메라 앱 필름 (`FILM_`, 238종)

`app.js`의 계산은 카메라 앱의 `app/src/com/filmsim/app/FilmLook.java`를 그대로 옮긴 것입니다.
R, G, B를 같은 1024점 톤 커브에 통과시켜 밝기와 대비를 바꾼 뒤, 3×3 색 행렬로 세 채널을 섞어 채도와 색조를 바꿉니다.

```
결과 R = m0·커브(R) + m1·커브(G) + m2·커브(B)
결과 G = m3·커브(R) + m4·커브(G) + m5·커브(B)
결과 B = m6·커브(R) + m7·커브(G) + m8·커브(B)
```

행렬의 세 줄이 같으면 세 채널이 같은 값이 되어 흑백 필름이 됩니다.
계산은 정수로 하며, 238종 × 강도 100/50/25%로 20만 픽셀을 계산해 Java 결과와 비트 단위로 같은 것을 확인했습니다.

카메라 앱에 있는 그레인, 할레이션, 라이트 릭 같은 효과는 들어 있지 않습니다. 색감(커브와 행렬)만 적용합니다.

### Lightroom 프로필 (`LR_`, 32종)

`.xmp`에 들어 있는 32×32×32 RGB 표(ProPhoto RGB, 감마 1.8)를 사진에 적용합니다.
표에는 "이 색이 들어오면 이 색으로 내보낸다"가 3만 2천여 칸 적혀 있습니다.
표를 8비트로 줄여 두고, 사진(sRGB)을 표의 색 공간(순수 1.8 거듭제곱)으로 옮겨 그 색을 둘러싼 표의 꼭짓점 8개를
삼선형 보간한 뒤, 강도만큼 원래 색과 섞어 sRGB로 되돌립니다.

이 프로필은 원래 Sony α7 IV RAW를 Adobe Standard로 현상한 뒤에 쓰도록 만든 것이라,
이미 현상된 JPG에 입히면 Lightroom에서 RAW에 적용했을 때와 색이 조금 다를 수 있습니다.

### 두 방식의 차이

| | 카메라 앱 필름 | Lightroom 프로필 |
| --- | --- | --- |
| 원리 | 톤 커브(세 채널 공통) + 3×3 색 행렬 | 32×32×32 3D 색 표 |
| 계산하는 색 공간 | sRGB 값에 바로 | ProPhoto RGB(넓은 색 공간)로 옮겨서 |
| 계산 | 정수, 카메라 앱과 비트 단위로 같음 | 실수, 정확한 계산과 1단계 이내 |
| 강도 | 0~100%. 커브와 행렬을 각각 "변화 없음" 쪽으로 섞음 | 0~200%. 결과 색과 원래 색을 섞음(Lightroom의 양과 같음) |
| 필름 하나의 데이터 | 약 2KB | 192KB (`lr.js` 32종이 `films.js` 238종의 약 12배) |
| 원래 쓰임 | 카메라 앱이 카메라 JPEG에 바로 입힘 | Lightroom에서 RAW를 현상하는 중간에 입힘 |

표현할 수 있는 것도 다릅니다. 카메라 앱 필름의 행렬은 모든 색에 똑같이 작용하므로 색을 한꺼번에만 움직입니다.
Lightroom 프로필은 색마다 따로 움직일 수 있어 필름 특유의 색 변화를 더 섬세하게 담는 대신, 데이터가 크고 계산이 무겁습니다.

| 효과 | 카메라 앱 필름 | Lightroom 프로필 |
| --- | :---: | :---: |
| 대비, 밝기 톤 | ✅ | ✅ |
| 전체 채도, 전체 색조 이동 | ✅ | ✅ |
| 흑백(채널 혼합) | ✅ | ✅ |
| 채널마다 다른 커브(예: 그림자만 청록) | ❌ | ✅ |
| 특정 색만 바꾸기(예: 하늘은 두고 피부만 따뜻하게) | ❌ | ✅ |
| 밝기마다 다른 색(하이라이트는 노랗게, 그림자는 파랗게) | ❌ | ✅ |
| 채도 높은 색만 누르기 | ❌ | ✅ |

## RAW 열기

Sony 카메라의 `.arw` 파일이나 Panasonic 카메라의 `.raw` 파일을 넣으면 `raw.js`가 브라우저 안에서 직접 현상합니다(1,000만 화소에 2초 정도, 화소가 많으면 더 걸림). 원본 크기로 저장됩니다.

- 압축 방식: Sony는 손실 압축, 무손실 압축, 비압축 모두 읽습니다.
  다만 α7 IV 등에서 무손실 압축 **M·S 크기**로 찍은 파일은 원본 데이터를 읽지 못해, 파일 속 미리보기 JPEG(같은 크기)로 열고 그렇다고 알려 줍니다.
  Panasonic은 비압축 `.raw`(DMC-LX2 등)만 읽습니다. 압축된 `.raw`와 `.rw2`는 열지 못합니다.
- 화이트밸런스는 촬영할 때 카메라 값을 씁니다.
- 밝기와 대비는 파일에 들어 있는 카메라 JPEG 미리보기에 맞춥니다. 그래서 카메라 JPEG와 비슷한 밝기로 나옵니다.
  미리보기가 없는 파일(Panasonic `.raw`)은 톤 커브 없이 sRGB로만 바꾸므로 카메라 JPEG보다 대비가 약해 보일 수 있습니다.
- Sony 카메라에서 크리에이티브 스타일을 **표준(Standard)이 아닌 것**(흑백, 비비드, 딥 등)으로 찍었거나 대비를 바꿨다면,
  미리보기도 그 스타일로 저장되어 있으므로 미리보기 대신 **표준 스타일 톤 커브**로 현상합니다(흑백으로 찍어도 컬러로 나옴).
  이 커브는 α7(ILCE-7)의 표준 스타일 사진 한 장에서 잰 것이라, 다른 기종에서는 카메라 JPEG와 밝기가 조금 다를 수 있습니다.
- 색은 기종별 색 행렬(Adobe DNG Converter 값)로 바꿉니다. `raw.js`의 `CAMERAS` 목록에 없는 기종은 α7 IV 값을 쓰므로 색이 조금 다를 수 있습니다.
- 노이즈를 줄입니다. 불량 화소(검거나 하얀 점)를 고치고, 밝기 입자와 색 얼룩을 고운 것부터 하늘의 굵은 얼룩까지 가장자리는 남기고 부드럽게 합니다.
  얼마나 줄일지는 사진마다 잰 노이즈 양으로 정하므로, 노이즈가 적은 사진은 거의 그대로 나옵니다.
- 렌즈 왜곡·주변부 보정, 선명도 처리는 하지 않습니다. 카메라 JPEG보다 화각이 조금 넓게 보일 수 있습니다.
- 사진 크기는 카메라 JPEG와 같게 자릅니다(예: α7 IV 7008×4672).
- RAW 데이터를 읽지 못하면 파일에 들어 있는 가장 큰 미리보기 JPEG로 열고, 그렇다고 알려 줍니다.
- 원본 크기 그대로 다루므로 메모리를 많이 씁니다(2,400만 화소에 약 300MB). 휴대폰에서는 실패할 수 있습니다.

## 참고

- HEIC와 다른 RAW(CR3, NEF, RW2 등)는 열지 못합니다. JPG나 PNG로 바꿔서 여세요.
- 저장한 JPEG에는 EXIF(촬영 날짜, 위치, 카메라 정보)가 들어가지 않습니다. 세로 사진의 방향은 맞게 저장됩니다.
- 아주 큰 사진은 휴대폰 브라우저에서 저장에 실패할 수 있습니다. iPhone Safari는 약 1,670만 화소까지만 다룹니다.

## 필름 목록이 바뀌었을 때 films.js 다시 만들기

`assets`의 `films.txt`와 `films/*.bin`을 읽어 모든 필름을 `films.js` 하나로 묶습니다.
앱 쪽 필름이 바뀌었다면 먼저 `sonyalpha-film/app/assets`를 이 폴더의 `assets`로 다시 복사하세요.
아래 두 방법은 똑같은 `films.js`를 만듭니다.

**방법 1: 브라우저 (어느 PC에서나, 설치 필요 없음)**

1. `tools/make-films.html`을 브라우저로 엽니다.
2. `assets` 폴더를 고르고 **films.js 저장**을 누릅니다.
3. 받은 `films.js`로 이 폴더의 `films.js`를 바꿔 넣습니다.

**방법 2: Java 11 이상이 있을 때**

- Windows: `tools/make-films.bat` 더블클릭. `films.js`를 바로 바꿉니다.
  `JAVA_HOME`이 있으면 그 Java를, 없으면 PATH의 `java`를 씁니다.
- 어느 OS든: 이 폴더(`FilmSim_Web.html`이 있는 곳)에서 `java tools/WebExport.java assets films.js`

Java 8 이하에서는 동작하지 않습니다(`java -version`으로 확인). 그럴 때는 방법 1을 쓰세요.

## Lightroom 프로필이 바뀌었을 때 lr.js 다시 만들기

`LR/<브랜드>/*.xmp`를 모두 읽어 `lr.js` 하나로 묶습니다. 브랜드는 `LR_` + 폴더 이름(예: `LR_Leica`)이고, 이름은 프로필 이름에서 앞의 브랜드 이름을 뺀 것입니다.
목록 순서는 Leica, Ricoh, Fujifilm, Kodak이고 그 밖의 브랜드는 뒤에 이름순으로 붙습니다(브랜드 안에서는 파일 이름순이고, Ricoh는 Negative Film, Positive Film, Vivid가, Fujifilm은 PROVIA, Velvia, REALA ACE가 맨 앞). 바꾸려면 두 도구의 `BRAND_ORDER`(브랜드 순서)와 `FILE_ORDER`(브랜드 안에서 앞에 둘 파일)를 함께 고칩니다.
프로필을 더하려면 `.xmp`를 브랜드 폴더에 넣고 아래 중 하나를 실행합니다. 두 방법은 똑같은 `lr.js`를 만듭니다.
RGB 표가 들어 있는 Look 프로필(ProPhoto RGB, 감마 1.8)만 읽을 수 있습니다.

- 브라우저: `tools/make-lr.html`을 열고 `LR` 폴더를 고른 뒤 **lr.js 저장**을 누르고, 받은 파일로 `lr.js`를 바꿔 넣습니다.
- Java 11 이상: Windows는 `tools/make-lr.bat` 더블클릭, 어느 OS든 이 폴더에서 `java tools/LrExport.java LR lr.js`

## 출처

- 필름 색감과 계산 방식은 [sonyalpha-film](https://github.com/jegly/sonyalpha-film)(GPL-3.0)의 FilmSim 앱에서 가져왔습니다.
- 필름 LUT는 [FilmCamera](https://github.com/jegly/FilmCamera)와 [Film-Luts](https://github.com/YahiaAngelo/Film-Luts) 모음에서 왔습니다.
- Spektrafilm 필름은 Andrea Volpato의 [spektrafilm](https://github.com/andreavolpato/spektrafilm)에서 만들었고
  CC BY-SA 4.0을 따릅니다 (`SPEKTRAFILM_LICENSE.txt`).
- Lightroom 프로필은 [sony-a7m4-custom-firmware](https://github.com/Erlla/sony-a7m4-custom-firmware)의 필터 라이브러리에서 왔습니다 (`LR/README.md`).
