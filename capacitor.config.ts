/// <reference types="@codetrix-studio/capacitor-google-auth" />
import { loadEnvConfig } from '@next/env'
import { clientId } from './src/lib/sync/googleProject.cjs'
import type { CapacitorConfig } from '@capacitor/cli';

loadEnvConfig(__dirname, false)
const googleAndroidClientId = clientId(process.env.NEXT_PUBLIC_GOOGLE_ANDROID_CLIENT_ID, 'android');
const googleWebClientId = clientId(process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID, 'web');

const config: CapacitorConfig = {
  appId: 'com.selfsync.app',
  appName: 'SelfSync',
  webDir: 'out',
  server: {
    androidScheme: 'https',
    allowNavigation: [],
  },
  android: {
    loggingBehavior: 'none',
    webContentsDebuggingEnabled: false,
    initialFocus: true,
  },
  ios: {
    contentInset: 'always',
    scrollEnabled: false,
  },
  plugins: {
    GmailConsent: { androidClientId: googleAndroidClientId },
    GoogleAuth: {
      clientId: googleWebClientId,
      androidClientId: googleAndroidClientId,
      serverClientId: googleWebClientId,
      scopes: ['profile', 'email', 'https://www.googleapis.com/auth/drive.appdata'],
      forceCodeForRefreshToken: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_selfsync',
      iconColor: '#63f18b',
    },
    SplashScreen: {
      // The OS launch theme hands off to the branded web frame without an overlay timer.
      launchShowDuration: 0,
    },
  },
};
export default config;
