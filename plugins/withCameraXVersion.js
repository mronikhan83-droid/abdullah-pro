/**
 * Pin CameraX to 1.5.0.
 *
 * Why: react-native-vision-camera 4.7.x was compiled against CameraX
 * 1.5.0-alpha03 and calls the internal class
 * `androidx.camera.camera2.internal.Camera2CameraInfoImpl` when it lists
 * camera devices at startup. Expo SDK 57's expo-camera pulls CameraX 1.6.0,
 * and Gradle resolves the newest version, so the app was built with 1.6.0 —
 * where that class no longer exists. The app then crashed on launch with
 * `java.lang.NoClassDefFoundError: Failed resolution of:
 * Landroidx/camera/camera2/internal/Camera2CameraInfoImpl`.
 *
 * CameraX 1.5.0 (stable) still contains the class, is binary-compatible with
 * what VisionCamera was built against, and is only one minor behind what
 * expo-camera wants, so both libraries keep working. Forcing the version in
 * android/app/build.gradle is the standard Gradle way to resolve this kind
 * of conflict; the block is appended once (guarded by a marker comment) so
 * repeated prebuilds stay idempotent.
 */
const { withAppBuildGradle } = require('@expo/config-plugins');

const CAMERAX_VERSION = '1.5.0';
const CAMERAX_MODULES = [
  'camera-core',
  'camera-camera2',
  'camera-lifecycle',
  'camera-video',
  'camera-view',
  'camera-extensions',
  'camera-mlkit-vision',
];

const MARKER = '// withCameraXVersion: pin CameraX to 1.5.0 (VisionCamera 4.7.x)';

function withCameraXVersion(config) {
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.contents.includes(MARKER)) {
      return config;
    }
    const forceLines = CAMERAX_MODULES.map(
      (mod) => `    force 'androidx.camera:${mod}:${CAMERAX_VERSION}'`,
    ).join('\n');
    config.modResults.contents += `\n${MARKER}\nconfigurations.all {\n  resolutionStrategy {\n${forceLines}\n  }\n}\n`;
    return config;
  });
}

module.exports = withCameraXVersion;
