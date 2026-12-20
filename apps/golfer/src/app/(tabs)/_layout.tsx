import { useEffect, useState } from 'react';
import { Redirect, usePathname } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { useAuth } from '../../lib/auth';
import { myApplication } from '../../lib/caddie';

export default function TabsLayout() {
  const { ready, signedIn } = useAuth();
  const pathname = usePathname();
  const [isCaddie, setIsCaddie] = useState(false);

  // Re-check after every navigation so the Caddie tab appears as soon as the owner approves.
  useEffect(() => {
    if (!signedIn) return;
    myApplication().then((a) => setIsCaddie(a?.status === 'approved')).catch(() => {});
  }, [signedIn, pathname]);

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
      <Tabs.Screen name="index" options={{ title: 'Home', headerShown: false }} />
      <Tabs.Screen name="rounds" options={{ title: 'Activity' }} />
      <Tabs.Screen name="caddie-loops" options={{ title: 'Caddie', href: isCaddie ? undefined : null }} />
      <Tabs.Screen name="account" options={{ title: 'Account' }} />
    </Tabs>
  );
}
