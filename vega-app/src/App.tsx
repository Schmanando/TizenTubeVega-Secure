import {WebView} from '@amazon-devices/webview';
import * as React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  useKeplerBackHandler,
  usePreventHideSplashScreen,
} from '@amazon-devices/react-native-kepler';
import {
  ClientCertAuthenticationCallback,
  ClientCertAuthenticationRequest,
  OnSslErrorCallback,
  ShouldStartLoadRequest,
  SslErrorData,
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewMethods,
  WebViewNavigationEvent,
  WebViewPermissionRequest,
} from '@amazon-devices/webview/dist/types/WebViewTypes';
import {buildInjectionStatements} from './injectionBootstrap';
import {TIZENTUBE_SCRIPT} from './tizenTubeScript';
import {
  isAllowedNavigationUrl,
  isPrimaryYouTubeUrl,
  isYouTubeInjectionTarget,
  YOUTUBE_TV_URL,
} from './urlPolicy';

const SPLASH_FALLBACK_TIMEOUT_MS = 10000;
const COBALT_USER_AGENT =
  'Mozilla/5.0 (LINUX) Cobalt/25.lts.30.1034943-gold (unlike Gecko) v8/8.8.278.17-jit gles Starboard/16, Amazon_ATV_mt8696_2020/1 (Amazon, AFTKA, Wireless)';

interface ErrorBannerState {
  title: string;
  message: string;
}

export const App = () => {
  const webRef = useRef<WebViewMethods | null>(null);
  const splashHiddenRef = useRef(false);
  const hasLoadedMainPageRef = useRef(false);
  const [errorState, setErrorState] = useState<ErrorBannerState | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();
  const keplerBackHandler = useKeplerBackHandler();

  const hideSplashOnce = useCallback(() => {
    if (!splashHiddenRef.current) {
      splashHiddenRef.current = true;
      hideSplashScreenCallback();
    }
  }, [hideSplashScreenCallback]);

  useEffect(() => {
    const timer = setTimeout(() => {
      hideSplashOnce();
    }, SPLASH_FALLBACK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [hideSplashOnce]);

  const injectTizenTube = useCallback((loadedUrl: string) => {
    if (!isYouTubeInjectionTarget(loadedUrl) || !webRef.current) {
      return;
    }
    const statements = buildInjectionStatements(TIZENTUBE_SCRIPT);
    for (const statement of statements) {
      webRef.current.injectJavaScript(statement);
    }
  }, []);

  const handleShouldStartLoad = useCallback(
    (request: ShouldStartLoadRequest): boolean => {
      const allowed = isAllowedNavigationUrl(request.url);
      if (!allowed) {
        console.warn('[Security] Blocked untrusted navigation');
      }
      return allowed;
    },
    [],
  );

  const handlePermissionRequest = useCallback(
    (request: WebViewPermissionRequest) => {
      // Deny camera, microphone, and geolocation permissions unconditionally.
      request.deny();
    },
    [],
  );

  const handleClientCertAuthentication = useCallback(
    (
      _event: ClientCertAuthenticationRequest,
      callback: ClientCertAuthenticationCallback,
    ) => {
      callback.cancel();
    },
    [],
  );

  const handleSslError = useCallback(
    (sslError: SslErrorData, callback: OnSslErrorCallback) => {
      // Always reject invalid/untrusted TLS certificates immediately.
      callback.cancel();
      console.error(`[Security] Rejected TLS certificate error (${sslError.code})`);

      if (isPrimaryYouTubeUrl(sslError.url) || !hasLoadedMainPageRef.current) {
        webRef.current?.stopLoading();
        hideSplashOnce();
        setErrorState({
          title: 'Secure Connection Failed',
          message:
            'The TLS certificate for this connection could not be verified and was blocked for your security.',
        });
      }
    },
    [hideSplashOnce],
  );

  const handleCloseWindow = useCallback(() => {
    keplerBackHandler?.exitApp?.();
  }, [keplerBackHandler]);

  const handleRetry = useCallback(() => {
    setErrorState(null);
    setReloadKey(prev => prev + 1);
  }, []);

  if (errorState) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorTitle}>{errorState.title}</Text>
        <Text style={styles.errorMessage}>{errorState.message}</Text>
        <TouchableOpacity
          hasTVPreferredFocus
          onPress={handleRetry}
          style={styles.retryButton}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <WebView
        key={reloadKey}
        ref={webRef}
        style={styles.webview}
        allowFileAccess={false}
        allowJavaScriptInBackground={false}
        allowSystemKeyEvents
        allowsDefaultMediaControl
        domStorageEnabled
        hasTVPreferredFocus
        javaScriptEnabled
        mediaPlaybackRequiresUserAction={false}
        mixedContentMode="never"
        thirdPartyCookiesEnabled={false}
        userAgent={COBALT_USER_AGENT}
        source={{
          uri: YOUTUBE_TV_URL,
        }}
        onShouldStartLoadWithRequest={handleShouldStartLoad}
        onPermissionRequest={handlePermissionRequest}
        onClientCertAuthentication={handleClientCertAuthentication}
        onSslError={handleSslError}
        onCloseWindow={handleCloseWindow}
        onLoad={(event: WebViewNavigationEvent) => {
          const loadedUrl = event?.nativeEvent?.url || YOUTUBE_TV_URL;
          hasLoadedMainPageRef.current = true;
          hideSplashOnce();
          injectTizenTube(loadedUrl);
        }}
        onLoadStart={(event: WebViewNavigationEvent) => {
          const targetUrl = event?.nativeEvent?.url;
          if (targetUrl && !isAllowedNavigationUrl(targetUrl)) {
            webRef.current?.stopLoading();
          }
        }}
        onError={({nativeEvent: {code, url}}: WebViewErrorEvent) => {
          console.error(`[WebView] Load error (${code})`);
          hideSplashOnce();
          if (!hasLoadedMainPageRef.current || isPrimaryYouTubeUrl(url)) {
            setErrorState({
              title: 'Unable to Load YouTube TV',
              message:
                'Please check your network connection and try again.',
            });
          }
        }}
        onHttpError={({
          nativeEvent: {statusCode, isMainFrame},
        }: WebViewHttpErrorEvent) => {
          if (isMainFrame) {
            console.error(`[WebView] Main frame HTTP error (${statusCode})`);
            hideSplashOnce();
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#000000'},
  webview: {backgroundColor: '#000000'},
  errorContainer: {
    flex: 1,
    backgroundColor: '#0f0f0f',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 48,
  },
  errorTitle: {
    color: '#ffffff',
    fontSize: 36,
    fontWeight: '700',
    marginBottom: 16,
    textAlign: 'center',
  },
  errorMessage: {
    color: '#cccccc',
    fontSize: 22,
    marginBottom: 32,
    maxWidth: 720,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 36,
    paddingVertical: 14,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#0f0f0f',
    fontSize: 22,
    fontWeight: '600',
  },
});
