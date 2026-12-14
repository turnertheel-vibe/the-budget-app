/** Sign-in screen — Google only. No password exists for this app. */
import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { hairline, radius, space, type } from '../design';
import { PrimaryButton } from '../components/ui';
import { signInWithGoogle } from '../lib/auth';
import { isSupabaseConfigured } from '../lib/supabase';

export function SignInScreen() {
  const { tokens } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSignIn = async () => {
    setBusy(true);
    setError(null);
    const message = await signInWithGoogle();
    setBusy(false);
    if (message) setError(message);
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.bg }]}>
      <Image
        source={require('../../assets/icon.png')}
        style={styles.logo}
        accessibilityLabel="The Budget App compass logo"
      />
      <Text style={[type.largeTitle, { color: tokens.ink, marginTop: space.xl, textAlign: 'center' }]}>
        The Budget App
      </Text>
      <Text style={[type.body, { color: tokens.ink2, marginTop: space.sm, textAlign: 'center' }]}>
        A mobile-first budget you can control with AI — monthly budgets, custom labels, and receipt-level detail.
      </Text>
      {!isSupabaseConfigured && (
        <View style={[styles.warn, { backgroundColor: tokens.dangerSoft, borderColor: tokens.danger }]}>
          <Text style={[type.subhead, { color: tokens.danger }]}>
            Supabase is not configured yet. Copy .env.example to .env and fill in your own values, then restart the app.
          </Text>
        </View>
      )}
      <View style={{ alignSelf: 'stretch' }}>
        <PrimaryButton
          label={busy ? 'Opening Google…' : 'Sign in with Google'}
          disabled={busy || !isSupabaseConfigured}
          onPress={onSignIn}
        />
      </View>
      {error && (
        <Text style={[type.subhead, { color: tokens.danger, marginTop: space.lg, textAlign: 'center' }]}>
          {error}
        </Text>
      )}
      <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.lg, textAlign: 'center' }]}>
        You sign in with your Google account — no separate password for this app.
      </Text>
      <Text style={[type.footnote, { color: tokens.ink2, marginTop: space.lg, textAlign: 'center' }]}>
        Remaining setup (not code): sign-in works end to end only once the Google Cloud OAuth client is
        created and the Google provider is enabled in the Supabase dashboard, with this app&apos;s redirect
        URI allow-listed. Until then, sign-in fails at the provider step and the error above is shown.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: space.xxl,
    paddingVertical: space.xxl,
  },
  logo: { borderRadius: 24, height: 96, width: 96 },
  warn: {
    alignSelf: 'stretch',
    borderRadius: radius.card,
    borderWidth: hairline,
    marginTop: space.xl,
    padding: space.lg,
  },
});
