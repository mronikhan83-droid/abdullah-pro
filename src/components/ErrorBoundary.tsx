import { Component, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/lib/theme';

/**
 * Catches JavaScript render errors anywhere below it and shows a retry
 * screen instead of letting the error kill the whole app. Without this, a
 * single bad render (for example a native plugin that failed to load, as
 * happened with the hand tracker in Nov 2026) force-closes VYBE on launch.
 *
 * This only catches errors during rendering, lifecycle methods and
 * constructors — not errors inside event handlers or native code. Those
 * still need their own guards where they can happen.
 */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // The error itself is intentionally not logged to any service yet;
    // the user can still report it through the OS crash dialog.
  }

  private retry = () => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <View style={styles.center}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.body}>
            VYBE hit an unexpected error. Try again — if it keeps happening, restart the app.
          </Text>
          <Pressable style={styles.button} onPress={this.retry}>
            <Text style={styles.buttonText}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: { color: colors.text, fontSize: 20, fontWeight: '700', marginBottom: 8 },
  body: { color: colors.textMuted, fontSize: 15, textAlign: 'center', marginBottom: 20 },
  button: {
    backgroundColor: colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 999,
  },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
});
