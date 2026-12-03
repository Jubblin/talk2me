// Extends app.json. EXPO_BASE_URL serves the web build from a subpath, for
// example "/talk2me" on GitHub Pages (https://<owner>.github.io/talk2me/).
// Leave it unset for local dev and for hosts that serve the app at the root.
module.exports = ({ config }) => {
  const baseUrl = (process.env.EXPO_BASE_URL || '').replace(/\/+$/, '');
  if (!baseUrl) return config;
  return { ...config, experiments: { ...config.experiments, baseUrl } };
};
