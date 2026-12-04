/**
 * Make the Android system UI match the app's dark theme: the navigation
 * bar (back / home / recents) black with light buttons, and the launch
 * (splash) background dark instead of white.
 *
 * Why the nav bar was white: Expo SDK 57 enables edge-to-edge by default,
 * so the generated styles.xml sets `android:navigationBarColor` to
 * transparent and — crucially — sets NO `android:windowLightNavigationBar`
 * item at all (verified in a baseline prebuild, 2026-12-04). With contrast
 * enforcement on (the Android default) and no light-navigation-bar flag,
 * the system draws its own light scrim behind the navigation buttons, so
 * the bar looks white / light grey even though the app's tab bar above it
 * is dark.
 *
 * This plugin writes three items into the AppTheme style in styles.xml:
 *   - android:windowLightNavigationBar = false  → light buttons on dark bar
 *   - android:enforceNavigationBarContrast = false → no forced light scrim
 *   - android:navigationBarColor = #000000     → black on older APIs / when
 *     edge-to-edge is off
 *
 * It also writes `splashscreen_background` into colors.xml from the
 * `splash.backgroundColor` in app.json: `expo-splash-screen` is not
 * installed, so nothing else reads that key and the launch screen stayed
 * white (#FFFFFF) despite the app.json entry.
 *
 * No new package: expo-navigation-bar (~57.0.3) would give the same result
 * at runtime (and a JS API to change it per screen), and expo-system-ui
 * would make `userInterfaceStyle` work on Android — both are intentionally
 * NOT installed here; they need the user's approval first (see the report).
 */
const { withAndroidColors, withAndroidStyles } = require('@expo/config-plugins');

const NAV_BAR_ITEMS = [
  { name: 'android:windowLightNavigationBar', value: 'false' },
  { name: 'android:enforceNavigationBarContrast', value: 'false' },
  { name: 'android:navigationBarColor', value: '#000000' },
];

function upsertItem(style, name, value) {
  style.item = style.item || [];
  const existing = style.item.find((i) => i.$ && i.$.name === name);
  if (existing) existing._ = value;
  else style.item.push({ $: { name }, _: value });
}

function withNavigationBar(config) {
  config = withAndroidStyles(config, (config) => {
    const styles = config.modResults.resources.style || [];
    // The main theme Expo generates is AppTheme; fall back to the first
    // style if its name ever changes, so the items still land somewhere.
    const theme = styles.find((s) => s.$ && s.$.name === 'AppTheme') || styles[0];
    if (!theme) return config;
    for (const { name, value } of NAV_BAR_ITEMS) upsertItem(theme, name, value);
    return config;
  });
  config = withAndroidColors(config, (config) => {
    const colors = config.modResults.resources.color || [];
    const splash = (config.splash && config.splash.backgroundColor) || '#0B0B10';
    const existing = colors.find((c) => c.$ && c.$.name === 'splashscreen_background');
    if (existing) existing._ = splash;
    else colors.push({ $: { name: 'splashscreen_background' }, _: splash });
    return config;
  });
  return config;
}

module.exports = withNavigationBar;
