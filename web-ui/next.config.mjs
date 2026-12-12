import { randomBytes } from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))

// `next dev` without AUTH_SECRET/ACCESS_PIN: pick one random value per run and
// share it through the environment, so API routes and the Edge middleware sign
// and verify sessions with the same secret. Production still requires both.
if (process.env.NODE_ENV !== 'production') {
  if (!process.env.AUTH_SECRET) {
    process.env.AUTH_SECRET = randomBytes(32).toString('hex')
    // Old cookies won't verify after a restart — don't treat them as forged
    process.env.GF_EPHEMERAL_AUTH_SECRET = '1'
  }
  if (!process.env.ACCESS_PIN && !process.env.GF_DEV_ACCESS_PIN) {
    process.env.GF_DEV_ACCESS_PIN = randomBytes(3).toString('hex')
    console.log(`\n  ➜ Dev login PIN: ${process.env.GF_DEV_ACCESS_PIN}  (set ACCESS_PIN in .env.local to choose your own)\n`)
  }
}
/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: path.join(__dirname, '..'),
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  // G.F.A.I voice, voice sign-in and the camera need the microphone and camera on
  // this site itself (self); other sites in frames still get neither. Browsers
  // ignore Strict-Transport-Security over plain http (localhost), so it only
  // takes effect behind HTTPS.
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }, { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' }, { key: 'Strict-Transport-Security', value: 'max-age=31536000' }] },
      // Agent Town renders in an iframe on /agent-world (React 18 for @pixi/react 7); allow same-origin framing for that page only.
      { source: '/agent-world/town-frame', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }, { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" }] }]
  },
}

export default nextConfig
