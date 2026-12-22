// Preloaded into the production server of the performance run: answers the Cloudflare Access
// key request with the test key. The app still verifies signature, audience, issuer and owner.
const certsUrl = `${process.env.CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`;
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) =>
  String(input instanceof Request ? input.url : input) === certsUrl
    ? Response.json({ keys: [JSON.parse(process.env.E2E_ACCESS_JWK ?? '')] })
    : realFetch(input, init);
