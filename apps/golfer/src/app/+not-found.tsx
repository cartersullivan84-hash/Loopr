import { Redirect } from 'expo-router';

// Unknown addresses (for example when the app is opened from a preview link) go to the start screen.
export default function NotFound() {
  return <Redirect href="/" />;
}
