/**
 * Raise the Gradle daemon heap to 6 GB.
 *
 * Why: the CI build on 2026-12-01 failed at `:app:mergeDexRelease` after
 * lint analysis of HandLandmarkerPlugin.kt died with "Java heap space" /
 * OutOfMemoryError. The app now pulls in many large native libraries
 * (VisionCamera, MediaPipe, Reanimated, Gluestack...), and the default
 * 2 GB heap Expo generates in android/gradle.properties is not enough to
 * merge their dex archives on the GitHub runner (16 GB RAM). Raising the
 * heap fixes both the lint OOM and the dex-merge failure.
 *
 * The value is set via withGradleProperties (replaces the existing
 * org.gradle.jvmargs line if present), so repeated prebuilds stay
 * idempotent.
 */
const { withGradleProperties } = require('@expo/config-plugins');

const JVM_ARGS = '-Xmx6144m -XX:MaxMetaspaceSize=1024m';

function withGradleHeap(config) {
  return withGradleProperties(config, (config) => {
    const props = config.modResults;
    const existing = props.find((p) => p.key === 'org.gradle.jvmargs');
    if (existing) {
      existing.value = JVM_ARGS;
    } else {
      props.push({ type: 'property', key: 'org.gradle.jvmargs', value: JVM_ARGS });
    }
    return config;
  });
}

module.exports = withGradleHeap;
