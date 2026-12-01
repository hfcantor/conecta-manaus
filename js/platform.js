// Detecta se o site está aberto dentro do app Android da Google Play (Trusted Web Activity).
// O app abre com "?app=android" (start URL do pacote) e/ou com referrer "android-app://".
// Guardamos só na sessão: o Chrome do celular compartilha o armazenamento com o app,
// então não pode "vazar" para o site aberto no navegador.
const KEY = 'pc_android_app';
function detect() {
  try {
    const fromUrl = new URLSearchParams(location.search).get('app') === 'android';
    const fromRef = (document.referrer || '').startsWith('android-app://');
    if (fromUrl || fromRef) { sessionStorage.setItem(KEY, '1'); return true; }
    return sessionStorage.getItem(KEY) === '1';
  } catch { return false; }
}
export const isAndroidApp = detect();
