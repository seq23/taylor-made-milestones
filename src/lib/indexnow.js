// IndexNow (https://www.indexnow.org/documentation): a public key file proves we own the host; scripts/indexnow.mjs then tells
// Bing and the other IndexNow engines about each new or changed address. The key is public by design (it is served at /<key>.txt),
// so it is a constant here, not a secret. The Worker never calls IndexNow, so a failure there cannot break a page.
export const INDEXNOW_KEY = '5b1e7c0d93a24f68b2d0c4a7e91f3d56';
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
