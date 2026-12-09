# Lightroom 프로필 더하기 / 순서 바꾸기

## 더하기

1. 출처에서 받는다: https://erlla.github.io/sony-a7m4-custom-firmware/ 의 `filters/<브랜드>/<이름>.xmp`
   (브랜드 폴더: `fuji`, `kodak`, `leica`, `ricoh`). 받은 파일은 먼저 열어 `crs:Name`과 RGBTable이 있는지 본다.
2. `LR/<브랜드>/`에 넣는다(`Fujifilm`, `Kodak`, `Leica`, `Ricoh`). 새 브랜드면 폴더를 만든다.
3. 이름이 중국어 등 영어가 아니면 `.xmp`의 `crs:Name`을 영어로 바꾼다(Ricoh Positive/Negative처럼). 한 번 바꾼 파일은 다시 받아 덮어쓰지 않는다.
4. 새 브랜드 폴더라면 **세 곳**에 브랜드를 넣는다. 빠뜨리면 순서가 서로 어긋난다.
   - `app.js`의 `BRAND_ORDER`(없으면 맨 뒤에 붙음)
   - `tools/make-lr.html`의 `BRAND_ORDER`
   - `tools/LrExport.java`의 `BRAND_ORDER`
5. 브랜드 안에서 맨 앞에 둘 파일이 있으면 두 도구의 `FILE_ORDER`를 **똑같이** 고친다(나머지는 파일 이름순).
6. `lr.js`를 다시 만든다. 쓸 수 있는 방법이 둘이다.
   - Java판: `tools/make-lr.bat`(Java 11 이상 필요. 기본 `java`는 1.8이므로 `C:\Program Files\Microsoft\jdk-11.0.16.101-hotspot`).
   - 브라우저판: `tools/make-lr.html`.
7. `LR/README.md`의 표를 고친다: ΔE00 평균/P95와 날짜는 출처 페이지 값, 행 순서는 `lr.js`와 같게, 브랜드 제목의 개수도 맞춘다.
8. `verify-changes.md`의 확인을 한다(특히 새 프로필이 목록에 나오고 사진에 입혀지는지).

## 만든 `lr.js` 점검

- 기존 프로필 표가 바뀌지 않았는지: 더하기 전 `lr.js`(`git show HEAD:lr.js`)와 새 `lr.js`를 node에서 읽어 **이름별로 `t`가 같은지** 비교한다. 새로 더한 것만 달라야 한다.
- 새 프로필이 흑백(ACROS 같은)이면 컬러 패치가 회색(채널 차이 ±2 정도)이 나오는지 본다. 이것이 표 축 순서 확인이다.
- 표 다듬기·`limitFall`은 변환 도구가 알아서 건다. 새 프로필에 맞춰 상수를 만지지 않는다.

## 순서만 바꿀 때

- 두 변환 도구의 `BRAND_ORDER`/`FILE_ORDER`를 똑같이 고친다.
- 다시 만든 `lr.js`의 표가 예전 것과 이름별로 같은지 본다(순서만 바뀌고 내용은 같아야 함).
- 사용자가 정한 앞쪽 순서(CLAUDE.md "브랜드 이름과 순서")를 깨지 않았는지 본다.
- `LR/README.md`의 행 순서를 새 `lr.js` 순서에 맞춘다.
