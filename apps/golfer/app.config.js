// WEB_PREVIEW=1 builds one self-contained web bundle (no split route files) for the phone preview link.
module.exports = ({ config }) => {
  if (process.env.WEB_PREVIEW !== '1') return config;
  return {
    ...config,
    plugins: config.plugins.map((p) => (p === 'expo-router' ? ['expo-router', { asyncRoutes: false }] : p)),
  };
};
