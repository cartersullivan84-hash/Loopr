import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../lib/auth';

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerTintColor: '#000', headerShadowVisible: false }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="book/[courseId]" options={{ headerShown: false }} />
        <Stack.Screen name="round/[id]" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="caddie/apply" options={{ title: 'Become a caddie' }} />
        <Stack.Screen name="caddie/test/[id]" options={{ title: 'Caddie test' }} />
        <Stack.Screen name="owner" options={{ title: 'Owner tools' }} />
      </Stack>
    </AuthProvider>
  );
}
