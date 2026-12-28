import {
  isAllowedNavigationUrl,
  isPrimaryYouTubeUrl,
  isYouTubeInjectionTarget,
  parseHttpsUrl,
  YOUTUBE_TV_URL,
} from '../src/urlPolicy';

describe('urlPolicy security checks', () => {
  it('allows legitimate HTTPS YouTube and Google sign-in origins', () => {
    expect(isAllowedNavigationUrl(YOUTUBE_TV_URL)).toBe(true);
    expect(isAllowedNavigationUrl('https://youtube.com/tv#/watch?v=abc12345678')).toBe(true);
    expect(isAllowedNavigationUrl('https://accounts.google.com/ServiceLogin')).toBe(true);
    expect(isAllowedNavigationUrl('https://consent.google.com/ml')).toBe(true);
    expect(isAllowedNavigationUrl('https://i.ytimg.com/vi/abc12345678/hqdefault.jpg')).toBe(true);
    expect(isAllowedNavigationUrl('https://rr1---sn-abcd.googlevideo.com/videoplayback')).toBe(true);
    expect(isAllowedNavigationUrl('https://redirector.gvt1.com/videoplayback')).toBe(true);
    expect(isAllowedNavigationUrl('blob:https://www.youtube.com/550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isAllowedNavigationUrl('blob:https://evil.example/550e8400')).toBe(false);
    expect(isAllowedNavigationUrl('about:blank')).toBe(true);
  });

  it('blocks insecure protocols, script URIs, local file URIs, and unknown schemes', () => {
    expect(isAllowedNavigationUrl('http://www.youtube.com/tv')).toBe(false);
    // eslint-disable-next-line no-script-url
    expect(isAllowedNavigationUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedNavigationUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedNavigationUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedNavigationUrl('intent://www.youtube.com#Intent;end')).toBe(false);
    expect(isAllowedNavigationUrl('about:srcdoc')).toBe(false);
  });

  it('blocks lookalike domains, userinfo spoofing, backslash tricks, and non-443 ports', () => {
    expect(isAllowedNavigationUrl('https://evilyoutube.com/tv')).toBe(false);
    expect(isAllowedNavigationUrl('https://youtube.com.evil.example/tv')).toBe(false);
    expect(isAllowedNavigationUrl('https://www.youtube.com@evil.example/tv')).toBe(false);
    expect(isAllowedNavigationUrl('https://evil.example\\@www.youtube.com/tv')).toBe(false);
    expect(isAllowedNavigationUrl('https://www.youtube.com:8443/tv')).toBe(false);
    expect(isAllowedNavigationUrl('https://www.youtube.com:443/tv')).toBe(true);
    expect(parseHttpsUrl('https://127.0.0.1/tv')).toBeNull();
  });

  it('restricts userscript injection strictly to YouTube app hosts (excluding auth hosts)', () => {
    expect(isYouTubeInjectionTarget('https://www.youtube.com/tv')).toBe(true);
    expect(isYouTubeInjectionTarget('https://youtube.com/tv')).toBe(true);
    expect(isYouTubeInjectionTarget('https://accounts.youtube.com/accounts/SetSID')).toBe(false);
    expect(isYouTubeInjectionTarget('https://accounts.google.com/o/oauth2/auth')).toBe(false);
    expect(isYouTubeInjectionTarget('about:blank')).toBe(false);
    expect(isYouTubeInjectionTarget('http://www.youtube.com/tv')).toBe(false);
  });

  it('identifies primary YouTube main-frame URLs accurately', () => {
    expect(isPrimaryYouTubeUrl('https://www.youtube.com/tv')).toBe(true);
    expect(isPrimaryYouTubeUrl('https://youtube.com/tv')).toBe(true);
    expect(isPrimaryYouTubeUrl('https://i.ytimg.com/vi/test/hqdefault.jpg')).toBe(false);
  });
});
