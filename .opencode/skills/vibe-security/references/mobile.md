# Mobile Security (React Native / Expo)

## No Secrets in the JavaScript Bundle

All API keys and secrets in the JavaScript bundle are extractable — even with Hermes bytecode compilation. The bundle is a file on the device that can be read, decompiled, and searched for strings.

- `react-native-config` values are baked into the bundle at build time. They are not secret.
- `EXPO_PUBLIC_` values are baked into the bundle at build time. They are not secret.
- Environment variables set via `eas.json` or `app.config.js` that end up in the JS bundle are not secret.

**Use a backend proxy** for third-party API calls that require a shared secret.
The mobile app sends its user session token to your API. The server verifies
the session, authorizes and rate-limits the operation, then uses its own
credential to call the provider. Set `apiOrigin` to your own trusted HTTPS
API origin in the app's configuration.

```typescript
const response = await fetch(`${apiOrigin}/ai/chat`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${userSessionToken}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ message: userInput }),
});
```

## Secure Token Storage

- **Store only your app's session tokens** using `expo-secure-store` (Expo)
  or `react-native-keychain` (bare React Native).
- Keep session tokens out of `AsyncStorage`; it does not encrypt data at rest.

```typescript
await SecureStore.setItemAsync('authToken', token);
```

## Deep Link Security

Deep links (`myapp://path?param=value`) can be triggered by any app or website. They are an attack surface:

- **Validate and sanitize all parameters.** Never trust deep link input.
- **Never include sensitive data in deep link URLs** (tokens, passwords, user IDs that grant access).
- **Don't perform destructive actions** directly from deep link parameters without user confirmation.

## Biometric Authentication

A simple boolean success check from biometric auth (`isAuthenticated = true`) can be hooked with tools like Frida on a jailbroken device. Proper biometric auth must use **cryptographic verification**:

1. Server sends a challenge (random nonce)
2. App signs the challenge with a hardware-backed key (Secure Enclave / Strongbox)
3. Server verifies the signature

This way, even if the biometric check is bypassed, the attacker can't forge the cryptographic signature.
