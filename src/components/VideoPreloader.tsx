import { useVideoPlayer } from 'expo-video';

/**
 * Headless video preloader (2026-12-04, slow-start fix).
 *
 * Creates a VideoPlayer for a video that is NOT on screen yet, with no
 * VideoView attached. The native player starts filling its buffers as soon
 * as it is created with a source — verified in the installed expo-video
 * source (VideoPlayer.js: `useVideoPlayer` constructs
 * `new NativeVideoModule.VideoPlayer(parsedSource, …)`), and the SDK 57
 * docs say the same ("Even when the player is not connected to a
 * VideoView, it will fill the buffers"). With `useCaching: true` the bytes
 * land in the shared disk cache, so when the real VideoPost mounts, its
 * player starts from cache instead of the network.
 *
 * The player never plays: it is created paused and nothing here calls
 * play(). Unmounting releases it (useVideoPlayer's releasing hook).
 *
 * Rendered by Feed for the two videos beyond the mounted ±1 window
 * (index+2, index+3). The mounted window itself is NOT widened: more
 * mounted VideoPosts would mean more standby cameras and detectors.
 */
export function VideoPreloader({ uri }: { uri: string }) {
  useVideoPlayer({ uri, useCaching: true });
  return null;
}
