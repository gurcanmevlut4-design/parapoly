#!/usr/bin/env bash
# Deneme uygulamasi: ayri paket adiyla kurulur, yayindaki oyunu etkilemez
set -e
export JAVA_HOME="${JAVA_HOME_21_X64:-$JAVA_HOME}"; export PATH="$JAVA_HOME/bin:$PATH"
echo "node $(node -v) / java:"; java -version 2>&1 | head -1
# yalniz deneme icin: her derlemede yeni, gecici imza (gercek imza anahtari kullanilmaz)
KS="${RUNNER_TEMP:-/tmp}/deneme.p12"; KS_PASS="deneme-$(date +%s)-gecici"; export KS_PASS
keytool -genkeypair -keystore "$KS" -storetype PKCS12 -alias deneme -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Deneme" -storepass:env KS_PASS -keypass:env KS_PASS
mkdir -p www assets
cp index.html fb.js firebase-config.js manifest.webmanifest icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon.png www/
cp icon-1024.png assets/icon-only.png
N="${RUN:-1}"
sed -i "s/window.PARAPOLY_VER=0/window.PARAPOLY_VER=$N/" www/index.html
grep -o "PARAPOLY_VER=[0-9]*" www/index.html || true
# --- Google Play derlemesi (Capacitor 8 / Android 16 / AAB / AdMob). Zip'te PLAY dosyasi varsa acilir ---
PLAY=1
if [ "$PLAY" = 1 ]; then
  echo "== GOOGLE PLAY DERLEMESI =="
  NM=$(node -p 'process.versions.node.split(".")[0]')
  if [ "$NM" -lt 22 ]; then
    V=$(curl -fsSL https://nodejs.org/dist/index.json | python3 -c 'import json,sys;print([r["version"] for r in json.load(sys.stdin) if r["version"].startswith("v22.")][0])')
    curl -fsSL "https://nodejs.org/dist/$V/node-$V-linux-x64.tar.xz" | tar -xJ -C "$HOME"
    export PATH="$HOME/node-$V-linux-x64/bin:$PATH"; echo "node $(node -v) kuruldu"
  fi
  # reklam yalnizca firebase-config.js icinde gercek AdMob kimlikleri (test:0) varsa pakete girer
  ADS=$(node -e 'global.window={};require("./www/firebase-config.js");const k=window.PARAPOLY_ADMOB||{};process.stdout.write(k.app&&!k.test&&!/3940256099942544/.test(k.app+(k.iosApp||""))?"1":"0")')
  echo "reklam: $ADS (0 = kapali, gercek AdMob kimlikleri gelince acilir)"
  ADS="$ADS" node -e 'const fs=require("fs"),f="package.json",p=JSON.parse(fs.readFileSync(f));for(const k of ["@capacitor/android","@capacitor/app","@capacitor/core"])p.dependencies[k]="^8.0.0";p.devDependencies["@capacitor/cli"]="^8.0.0";if(process.env.ADS==="1")p.dependencies["@capacitor-community/admob"]="^8.0.0";fs.writeFileSync(f,JSON.stringify(p,null,2))'
  cat package.json
fi
npm install --no-audit --no-fund
npx cap add android
npx cap sync android
R=android/app/src/main/res
if [ -d android-res ]; then
  for d in android-res/mipmap-*; do mkdir -p "$R/$(basename "$d")"; cp -f "$d"/* "$R/$(basename "$d")/"; done
  find "$R" -name 'splash.png' -exec cp -f android-res/splash.png {} \;
  echo "simgeler kopyalandi"
fi
sed -i 's#<item name="windowNoTitle">true</item>#<item name="windowNoTitle">true</item><item name="android:windowFullscreen">true</item>#g' android/app/src/main/res/values/styles.xml || true
# yatay ekrana kilitle (gercek yatay oyun gibi)
sed -i 's#<activity#<activity android:screenOrientation="sensorLandscape"#' android/app/src/main/AndroidManifest.xml
# "bu bir oyun" isareti: tablet ve katlanir ekranlarda (600dp ve ustu) Android yatay kilidi yalniz oyunlarda uygular
grep -q 'android:appCategory' android/app/src/main/AndroidManifest.xml || sed -i 's#<application#<application android:appCategory="game"#' android/app/src/main/AndroidManifest.xml
grep -q 'android:appCategory="game"' android/app/src/main/AndroidManifest.xml || { echo "::error::Oyun isareti eklenemedi"; exit 1; }
# sesli sohbet icin mikrofon izni
grep -q 'RECORD_AUDIO' android/app/src/main/AndroidManifest.xml || sed -i 's#<application#<uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n    <application#' android/app/src/main/AndroidManifest.xml
grep -c 'RECORD_AUDIO\|MODIFY_AUDIO' android/app/src/main/AndroidManifest.xml || true
if [ "$PLAY" = 1 ] && [ "${ADS:-0}" = 1 ]; then
  AID=$(grep -o 'app:"ca-app-pub-[0-9]*~[0-9]*"' www/firebase-config.js | head -1 | sed 's/^app:"//;s/"$//')
  [ -n "$AID" ] || AID="ca-app-pub-3940256099942544~3347511713"
  grep -q 'gms.ads.APPLICATION_ID' android/app/src/main/AndroidManifest.xml || perl -0pi -e 's#(<application\b[^>]*>)#$1\n        <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="'"$AID"'"/>#' android/app/src/main/AndroidManifest.xml
  grep -o 'gms.ads.APPLICATION_ID" android:value="[^"]*"' android/app/src/main/AndroidManifest.xml || { echo "::error::AdMob uygulama kimligi eklenemedi"; exit 1; }
  grep -o 'targetSdkVersion *= *[0-9]*\|compileSdkVersion *= *[0-9]*' android/variables.gradle || true
fi
grep -o 'screenOrientation="[a-zA-Z]*"' android/app/src/main/AndroidManifest.xml || true
# klavye: pencere kaymasin (kaydirmayi oyun yapar)
grep -q 'windowSoftInputMode' android/app/src/main/AndroidManifest.xml || sed -i 's#<activity#<activity android:windowSoftInputMode="adjustResize"#' android/app/src/main/AndroidManifest.xml
# tam ekran: durum ve gezinme cubuklarini gizle (kaydirinca gecici gorunur)
MA=$(find android/app/src/main/java -name MainActivity.java | head -1)
if [ -n "$MA" ]; then
cat > "$MA" <<'JAVA'
package com.lnykox.parapoly.deneme;

import android.graphics.Rect;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideBars();
        watchKeyboard();
    }

    // Klavye bazi telefonlarda (tam ekranda, Android 10 ve oncesi) web gorunumunu kucultmeden ustune biner.
    // Binen yuksekligi oyuna bildir; oyun yazilan kutuyu klavyenin ustune kaydirir.
    private int kbLast = 0;

    private void watchKeyboard() {
        final View root = getWindow().getDecorView();
        root.getViewTreeObserver().addOnGlobalLayoutListener(() -> {
            WebView w = getBridge() == null ? null : getBridge().getWebView();
            if (w == null || w.getHeight() == 0) return;
            Rect r = new Rect();
            root.getWindowVisibleDisplayFrame(r);
            int[] at = new int[2];
            w.getLocationOnScreen(at);
            int over = at[1] + w.getHeight() - r.bottom;
            if (over < root.getHeight() * 0.15) over = 0;
            if (over == kbLast) return;
            kbLast = over;
            int css = Math.round(over / getResources().getDisplayMetrics().density);
            w.evaluateJavascript("window.PARAPOLY_KB&&window.PARAPOLY_KB(" + css + ")", null);
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    private void hideBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
JAVA
echo "MainActivity tam ekran"
fi
sed -i -E "s/versionCode [0-9]+/versionCode $N/; s/versionName \"[^\"]*\"/versionName \"1.0.$N-deneme\"/" android/app/build.gradle || true
# Maven Central gecici sorunlarina karsi Google'in resmi Maven Central aynasini da ekle
mkdir -p "$HOME/.gradle/init.d"
cat > "$HOME/.gradle/init.d/parapoly-mirror.gradle" <<'GRADLE'
def pmirror = 'https://maven-central.storage-download.googleapis.com/maven2/'
allprojects {
  buildscript { repositories { maven { url pmirror } } }
  repositories { maven { url pmirror } }
}
GRADLE
build_g(){ T=$1; shift; (cd android && chmod +x gradlew && ./gradlew $T --no-daemon "$@"); }
build_apk(){ build_g assembleRelease "$@"; }
build_apk || { echo "Derleme hatasi, 40 sn sonra yeniden deneniyor"; sleep 40; build_apk --refresh-dependencies; }
BT=$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
IN=$(ls android/app/build/outputs/apk/release/*.apk | head -1)
"$ANDROID_HOME/build-tools/$BT/zipalign" -f -p 4 "$IN" aligned.apk
"$ANDROID_HOME/build-tools/$BT/apksigner" sign --ks "$KS" --ks-type PKCS12 --ks-key-alias deneme --ks-pass env:KS_PASS --key-pass env:KS_PASS --out TapuBendeDeneme.apk aligned.apk
"$ANDROID_HOME/build-tools/$BT/apksigner" verify TapuBendeDeneme.apk
echo "APK hazir: TapuBendeDeneme.apk"
