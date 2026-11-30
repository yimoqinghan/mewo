const env = require('../config/env');

const baseUrl = String(env.assetBaseUrl || env.apiBaseUrl || '').replace(/\/$/, '');
const staticBaseUrl = String(env.staticAssetBaseUrl || '').replace(/\/$/, '');

const MASCOT_ASSET_VERSION = '20261129';
const VERSIONED_MASCOT_PATHS = new Set([
  'brand-cat.png',
  'brand-cat.webp',
  'design-webp/cat-home-cool-stand.webp',
  'design-webp/cat-home-cool-stand-blink.webp',
  'design-webp/cat-home.webp',
  'design-webp/cat-touch.webp',
  'design-webp/cat-menu-perched.webp'
]);

function asset(relativePath) {
  const cleanPath = String(relativePath).replace(/^\/+/, '');
  const suffix = VERSIONED_MASCOT_PATHS.has(cleanPath) ? `?v=${MASCOT_ASSET_VERSION}` : '';
  return staticBaseUrl ? `${staticBaseUrl}/${cleanPath}${suffix}` : `${baseUrl}/assets/${cleanPath}${suffix}`;
}

module.exports = { baseUrl, asset };
