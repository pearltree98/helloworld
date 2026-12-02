# 현장노트 Android 앱

`../fieldnote`의 웹앱을 [Capacitor](https://capacitorjs.com) 8로 감싼 Android 앱입니다. 웹 코드는 하나이고, 앱에서만 쓰는 기능은 `fieldnote/js/native.js`에 있습니다.

| 기능 | 웹 | 앱 |
|---|---|---|
| 위치 | 브라우저 위치 권한 | `@capacitor/geolocation` (안드로이드 위치 권한) |
| 백업·CSV 저장 | 파일 다운로드 | `@capacitor/filesystem` + `@capacitor/share` 공유 창(드라이브·카카오톡 등) |
| 뒤로가기 | 브라우저 | `@capacitor/app` — 이전 화면, 홈에서는 앱 종료 |
| 누를 때 진동 | `navigator.vibrate`(지원할 때) | `@capacitor/haptics` |
| 오프라인 | 서비스 워커 | 파일이 APK 안에 있음(서비스 워커 끔) |

앱의 데이터 저장소는 웹 사이트와 따로입니다. 웹에서 쓰던 기록은 웹의 ‘백업 파일 저장’ → 앱의 ‘백업 불러오기’로 옮깁니다.

## 빌드

필요한 것: Node 22+, JDK 21, Android SDK(platform 36, build-tools 35·36).

```bash
cd fieldnote-android
npm ci
echo "sdk.dir=/path/to/android-sdk" > android/local.properties
npx cap sync android                # ../fieldnote 웹 파일을 앱 안으로 복사
cd android && ./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
```

웹 코드(`fieldnote/`)를 고친 뒤에는 항상 `npx cap sync android`를 먼저 실행합니다. 업데이트를 낼 때는 `android/app/build.gradle`의 `versionCode`를 1씩 올립니다.

## 서명 키

공개 저장소라서 서명 키는 커밋하지 않습니다(`.gitignore`). release 빌드는 `android/keystore.properties`가 있을 때 그 키로 서명합니다.

```properties
storeFile=fieldnote-release.jks
storePassword=…
keyAlias=fieldnote
keyPassword=…
```

**같은 키로 서명해야 기존 앱 위에 업데이트가 설치됩니다.** 키를 잃어버리면 앱을 지우고 다시 설치해야 하고, 그때 기기 안의 기록도 지워집니다(먼저 백업). 키 파일과 `keystore.properties`는 안전한 곳에 따로 보관하세요.

현재 키의 인증서 SHA-256: `5f549d25424f6ad099565d812c0aa899ff8d80071b7b3d5339158cf96d06281f`
