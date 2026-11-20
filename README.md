# FilmSim Web

브라우저에서 사진에 FilmSim 카메라 앱의 필름 색감(238종)을 입혀 보는 페이지입니다.
서버도, 설치도, 인터넷 연결도 필요 없습니다. 이 `WEB` 폴더를 통째로 다른 PC에 복사한 뒤
`index.html`을 더블클릭하면 됩니다(Windows, Mac 모두). 사진은 컴퓨터 밖으로 나가지 않습니다.

## 사용법

1. `index.html`을 Chrome, Edge, Firefox, Safari 중 하나로 엽니다.
2. 사진을 창에 끌어다 놓거나, **사진 열기**를 누르거나, 복사한 이미지를 Ctrl+V로 붙여 넣습니다.
3. 오른쪽 목록에서 필름을 고릅니다. 위쪽 칩으로 브랜드를 거르고, 검색창으로 이름을 찾습니다.
4. **강도**로 효과를 줄입니다. 카메라 앱의 Strength와 같은 방식입니다.
5. **원본 비교**를 누르고 있거나, 사진을 누르고 있거나, 스페이스바를 누르고 있으면 원본이 보입니다.
6. **저장**을 누르면 원본 크기 JPEG(품질 92)가 `원본이름_브랜드 필름명.jpg`로 저장됩니다.
   강도가 100%보다 낮으면 이름 끝에 `60%`처럼 강도가 붙습니다.
7. 필름을 여러 장 고르면 **저장 (N장)** 한 번으로 고른 필름마다 한 장씩, 고른 순서대로 저장됩니다.
   - Ctrl+클릭(Mac은 Cmd+클릭): 필름을 하나씩 더하거나 뺍니다.
   - Shift+클릭: 마지막으로 누른 필름부터 지금 누른 필름까지 한꺼번에 고릅니다.
   - **여러 장 선택** 버튼: 켜 두면 그냥 눌러도 Ctrl+클릭처럼 동작합니다(휴대폰용).
   - **선택 해제**: 지금 보고 있는 필름만 남깁니다. **원본**을 누르면 선택이 모두 풀립니다.
   - 처음 여러 장을 저장할 때 브라우저가 "여러 파일 다운로드"를 허용할지 물으면 허용을 누르세요.

키보드: ← → 로 필름 이동(여러 장을 골랐을 때는 고른 필름끼리 이동), 스페이스바를 누르고 있는 동안 원본 보기.

## 파일

| 파일 | 내용 |
| --- | --- |
| `index.html` | 페이지 |
| `style.css` | 화면 꾸밈 |
| `app.js` | 사진 열기, 필름 적용, 저장 |
| `films.js` | 필름 238종의 톤 커브와 색 행렬 (`sonyalpha-film/app/assets`에서 생성) |
| `SPEKTRAFILM_LICENSE.txt` | Spektrafilm 필름의 라이선스 (CC BY-SA 4.0) |
| `assets/` | 앱의 필름 원본 데이터 (`sonyalpha-film/app/assets` 복사본: `films.txt`, `films/*.bin`). 변환 도구의 입력 |
| `tools/make-films.html` | `assets`로 `films.js`를 만드는 변환 도구, 브라우저용 (Java 필요 없음) |
| `tools/WebExport.java` | 같은 변환 도구의 Java 버전 (Java 11 이상) |
| `tools/make-films.bat` | Java 버전을 더블클릭으로 실행 (Windows) |

`assets/`와 `tools/`는 필름 목록을 바꿀 때만 씁니다. 사진에 색감을 입히는 데는 필요 없습니다.

## 색 계산

`app.js`의 계산은 카메라 앱의 `app/src/com/filmsim/app/FilmLook.java`를 그대로 옮긴 것입니다.
1024점 톤 커브를 지난 뒤 3×3 색 행렬을 곱합니다. 238종 × 강도 100/50/25%로 20만 픽셀을 계산해
Java 결과와 비트 단위로 같은 것을 확인했습니다.

카메라 앱에 있는 그레인, 할레이션, 라이트 릭 같은 효과는 들어 있지 않습니다. 색감(커브와 행렬)만 적용합니다.

## 참고

- HEIC, RAW(ARW)는 대부분의 브라우저가 열지 못합니다. JPG나 PNG로 바꿔서 여세요.
- 저장한 JPEG에는 EXIF(촬영 날짜, 위치, 카메라 정보)가 들어가지 않습니다. 세로 사진의 방향은 맞게 저장됩니다.
- 아주 큰 사진은 휴대폰 브라우저에서 저장에 실패할 수 있습니다. iPhone Safari는 약 1,670만 화소까지만 다룹니다.

## 필름 목록이 바뀌었을 때 films.js 다시 만들기

`assets`의 `films.txt`와 `films/*.bin`을 읽어 모든 필름을 `films.js` 하나로 묶습니다.
앱 쪽 필름이 바뀌었다면 먼저 `sonyalpha-film/app/assets`를 `WEB/assets`로 다시 복사하세요.
아래 두 방법은 똑같은 `films.js`를 만듭니다.

**방법 1: 브라우저 (어느 PC에서나, 설치 필요 없음)**

1. `tools/make-films.html`을 브라우저로 엽니다.
2. `WEB/assets` 폴더를 고르고 **films.js 저장**을 누릅니다.
3. 받은 `films.js`로 `WEB/films.js`를 바꿔 넣습니다.

**방법 2: Java 11 이상이 있을 때**

- Windows: `tools/make-films.bat` 더블클릭. `WEB/films.js`를 바로 바꿉니다.
  `JAVA_HOME`이 있으면 그 Java를, 없으면 PATH의 `java`를 씁니다.
- 어느 OS든: `WEB` 폴더에서 `java tools/WebExport.java assets films.js`

Java 8 이하에서는 동작하지 않습니다(`java -version`으로 확인). 그럴 때는 방법 1을 쓰세요.

## 출처

- 필름 색감과 계산 방식은 [sonyalpha-film](https://github.com/jegly/sonyalpha-film)(GPL-3.0)의 FilmSim 앱에서 가져왔습니다.
- 필름 LUT는 [FilmCamera](https://github.com/jegly/FilmCamera)와 [Film-Luts](https://github.com/YahiaAngelo/Film-Luts) 모음에서 왔습니다.
- Spektrafilm 필름은 Andrea Volpato의 [spektrafilm](https://github.com/andreavolpato/spektrafilm)에서 만들었고
  CC BY-SA 4.0을 따릅니다 (`SPEKTRAFILM_LICENSE.txt`).
