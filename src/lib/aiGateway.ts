/**
 * Whether the Vercel AI Gateway can be used for this request.
 *
 * Locally that needs AI_GATEWAY_API_KEY (or a pulled VERCEL_OIDC_TOKEN). On
 * Vercel the OIDC token arrives as the `x-vercel-oidc-token` request header,
 * not as an environment variable, so checking only process.env wrongly reports
 * "no AI" in production.
 */
export function gatewayAvailable(request?: Request): boolean {
  if (process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN) return true;
  if (request?.headers.get('x-vercel-oidc-token')) return true;
  return process.env.VERCEL === '1';
}
