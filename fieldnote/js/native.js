// Android 앱(Capacitor)으로 실행될 때만 쓰는 기능. 웹 브라우저에서는 아무 일도 하지 않는다.
// 플러그인은 번들러 없이 Capacitor가 주입하는 window.Capacitor.Plugins로 쓴다.

const cap = () => window.Capacitor;
export const isNative = () => Boolean(cap()?.isNativePlatform?.());
const plugin = (name) => (isNative() && cap().isPluginAvailable?.(name) ? cap().Plugins[name] : null);

/** 네이티브 위치. 권한을 먼저 묻는다. 실패하면 이유를 담은 Error */
export async function nativePosition({ timeout = 12000, maximumAge = 30000 } = {}) {
  const Geo = plugin('Geolocation');
  if (!Geo) return null;
  let perm = await Geo.checkPermissions().catch(() => null);
  if (perm?.location !== 'granted' && perm?.coarseLocation !== 'granted') {
    perm = await Geo.requestPermissions({ permissions: ['location', 'coarseLocation'] }).catch(() => null);
  }
  if (perm?.location !== 'granted' && perm?.coarseLocation !== 'granted') {
    throw new Error('위치 권한이 꺼져 있습니다. 휴대폰 설정 → 애플리케이션 → 현장노트 → 권한에서 위치를 허용해 주세요.');
  }
  try {
    const p = await Geo.getCurrentPosition({ enableHighAccuracy: true, timeout, maximumAge });
    return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) };
  } catch (err) {
    const msg = String(err?.message ?? err);
    if (/disabled|location services/i.test(msg)) throw new Error('휴대폰의 위치(GPS)가 꺼져 있습니다. 빠른 설정에서 위치를 켜 주세요.');
    throw new Error('위치를 찾지 못했습니다. 실외에서 다시 시도해 주세요.');
  }
}

/** 버튼을 눌렀다는 짧은 진동. 앱에서는 Haptics, 브라우저에서는 vibrate(지원할 때만) */
export function tapFeedback(strong = false) {
  const H = plugin('Haptics');
  if (H) {
    H.impact({ style: strong ? 'HEAVY' : 'MEDIUM' }).catch(() => {});
    return;
  }
  try {
    navigator.vibrate?.(strong ? 60 : 25);
  } catch {
    /* 무시 */
  }
}

/** 파일을 앱 임시 폴더에 쓰고 공유 시트를 연다(드라이브·카카오톡·메일 등으로 저장). 성공하면 true */
export async function nativeSaveFile(filename, text) {
  const FS = plugin('Filesystem');
  const Share = plugin('Share');
  if (!FS || !Share) return false;
  const { uri } = await FS.writeFile({ path: filename, data: text, directory: 'CACHE', encoding: 'utf8' });
  try {
    await Share.share({ title: filename, files: [uri], dialogTitle: '저장하거나 보낼 곳을 고르세요' });
  } catch (err) {
    // 사용자가 공유 시트를 닫은 경우도 여기로 온다
    if (!/cancel/i.test(String(err?.message ?? err))) throw err;
  }
  return true;
}

/** 안드로이드 뒤로가기: 앱 안의 이전 화면으로, 첫 화면이면 앱을 닫는다 */
export function setupBackButton() {
  const App = plugin('App');
  if (!App) return;
  App.addListener('backButton', () => {
    const sheet = document.querySelector('.sheet-backdrop');
    if (sheet) {
      sheet.click();
      return;
    }
    const path = location.hash.replace(/^#/, '') || '/';
    if (path === '/' || path === '') App.exitApp();
    else if (history.length > 1) history.back();
    else location.hash = '#/';
  });
}
