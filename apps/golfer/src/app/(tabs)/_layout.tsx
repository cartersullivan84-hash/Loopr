import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { useAuth } from '../../lib/auth';

export default function TabsLayout() {
  const { ready, signedIn } = useAuth();
  if (!ready) return null;
  if (!signedIn) return <Redirect href="/sign-in" />;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: '#000',
        tabBarInactiveTintColor: '#8a8a8a',
        headerShadowVisible: false,
        tabBarLabelStyle: { fontSize: 13, fontWeight: '600' },
        tabBarIconStyle: { display: 'none' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Book', headerShown: false }} />
      <Tabs.Screen name="rounds" options={{ title: 'My rounds' }} />
      <Tabs.Screen name="account" options={{ title: 'Account' }} />
    </Tabs>
  );
}
