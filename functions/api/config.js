import { json, PACKAGES, AD } from '../../lib/util.js';

export function onRequestGet({ env }) {
  return json({ tossClientKey: env.TOSS_CLIENT_KEY || null, packages: PACKAGES, ad: AD });
}
