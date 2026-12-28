import * as React from 'react';
import {act, render} from '@testing-library/react-native';
import {App} from '../src/App';

const mockInjectJavaScript = jest.fn();
const mockStopLoading = jest.fn();
const mockHideSplash = jest.fn();
const mockExitApp = jest.fn();

jest.mock('@amazon-devices/webview', () => {
  const ReactMock = require('react');
  return {
    WebView: ReactMock.forwardRef((props: any, ref: any) => {
      ReactMock.useImperativeHandle(ref, () => ({
        injectJavaScript: mockInjectJavaScript,
        stopLoading: mockStopLoading,
      }));
      return ReactMock.createElement('WebView', props);
    }),
  };
});

jest.mock('@amazon-devices/react-native-kepler', () => ({
  usePreventHideSplashScreen: jest.fn(),
  useHideSplashScreenCallback: jest.fn(() => mockHideSplash),
  useKeplerBackHandler: jest.fn(() => ({
    exitApp: mockExitApp,
    addEventListener: jest.fn(() => ({remove: jest.fn()})),
  })),
  StyleSheet: {create: (styles: unknown) => styles},
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
}));

describe('App security and lifecycle behavior', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders WebView with strict security configuration', () => {
    const {UNSAFE_getByType} = render(<App />);
    const webview = UNSAFE_getByType('WebView' as any);

    expect(webview.props.mixedContentMode).toBe('never');
    expect(webview.props.allowFileAccess).toBe(false);
    expect(webview.props.allowJavaScriptInBackground).toBe(false);
    expect(webview.props.thirdPartyCookiesEnabled).toBe(false);
    expect(webview.props.source).toEqual({uri: 'https://www.youtube.com/tv'});
  });

  it('enforces navigation allowlist in onShouldStartLoadWithRequest', () => {
    const {UNSAFE_getByType} = render(<App />);
    const webview = UNSAFE_getByType('WebView' as any);

    expect(
      webview.props.onShouldStartLoadWithRequest({
        url: 'https://www.youtube.com/tv',
        canGoBack: false,
        canGoForward: false,
        lockIdentifier: 1,
      }),
    ).toBe(true);

    expect(
      webview.props.onShouldStartLoadWithRequest({
        url: 'http://www.youtube.com/tv',
        canGoBack: false,
        canGoForward: false,
        lockIdentifier: 2,
      }),
    ).toBe(false);

    expect(
      webview.props.onShouldStartLoadWithRequest({
        url: 'https://evil.example/phish',
        canGoBack: false,
        canGoForward: false,
        lockIdentifier: 3,
      }),
    ).toBe(false);
  });

  it('denies WebView permission and client certificate requests unconditionally', () => {
    const {UNSAFE_getByType} = render(<App />);
    const webview = UNSAFE_getByType('WebView' as any);

    const denyMock = jest.fn();
    webview.props.onPermissionRequest({
      origin: 'https://www.youtube.com',
      permissions: [0, 1],
      accept: jest.fn(),
      deny: denyMock,
    });
    expect(denyMock).toHaveBeenCalledTimes(1);

    const cancelCertMock = jest.fn();
    webview.props.onClientCertAuthentication(
      {hostName: 'www.youtube.com', portNumber: 443},
      {handleWithPkcs12: jest.fn(), cancel: cancelCertMock},
    );
    expect(cancelCertMock).toHaveBeenCalledTimes(1);
  });

  it('cancels TLS/SSL certificate errors immediately and shows security warning', () => {
    const {UNSAFE_getByType, toJSON} = render(<App />);
    const webview = UNSAFE_getByType('WebView' as any);

    const proceedSsl = jest.fn();
    const cancelSsl = jest.fn();

    act(() => {
      webview.props.onSslError(
        {
          code: -200,
          url: 'https://www.youtube.com/tv',
          description: 'ERR_CERT_COMMON_NAME_INVALID',
        },
        {proceed: proceedSsl, cancel: cancelSsl},
      );
    });

    expect(cancelSsl).toHaveBeenCalledTimes(1);
    expect(proceedSsl).not.toHaveBeenCalled();
    expect(mockHideSplash).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(toJSON())).toContain('Secure Connection Failed');
  });

  it('injects TizenTube on youtube.com/tv load, but NOT on accounts.google.com', () => {
    const {UNSAFE_getByType} = render(<App />);
    const webview = UNSAFE_getByType('WebView' as any);

    act(() => {
      webview.props.onLoad({
        nativeEvent: {
          url: 'https://accounts.google.com/ServiceLogin',
          canGoBack: true,
          canGoForward: false,
        },
      });
    });
    expect(mockInjectJavaScript).not.toHaveBeenCalled();

    act(() => {
      webview.props.onLoad({
        nativeEvent: {
          url: 'https://www.youtube.com/tv',
          canGoBack: false,
          canGoForward: false,
        },
      });
    });
    expect(mockInjectJavaScript).toHaveBeenCalled();
  });

  it('exits app cleanly via KeplerBackHandler when YouTube triggers onCloseWindow', () => {
    const {UNSAFE_getByType} = render(<App />);
    const webview = UNSAFE_getByType('WebView' as any);

    webview.props.onCloseWindow();
    expect(mockExitApp).toHaveBeenCalledTimes(1);
  });
});
