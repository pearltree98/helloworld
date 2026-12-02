# 전도노트 Android 앱

`../gospelnote` 웹앱을 Capacitor 8로 감싼 앱입니다(앱 ID `app.fieldnote.gospel`). 구성과 빌드 방법, 서명 키 규칙은 [현장노트 Android](../fieldnote-android/README.md)와 같고, 같은 서명 키를 씁니다.

```bash
cd gospelnote-android
npm ci
echo "sdk.dir=/path/to/android-sdk" > android/local.properties
# android/keystore.properties 와 키 파일을 넣는다(커밋하지 않음)
npx cap sync android && cd android && ./gradlew assembleRelease
```

현장노트와 다른 점: 연락처 화면의 전화·문자 버튼이 기본 전화·문자 앱을 엽니다(`tel:`, `sms:`).
