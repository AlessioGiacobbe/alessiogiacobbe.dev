const nextTranslate = require('next-translate')

module.exports = nextTranslate({
  reactStrictMode: true,
  // apex -> www, as Vercel's domain redirect did
  async redirects() {
    return [{
      source: '/:path*',
      has: [{ type: 'host', value: 'alessiogiacobbe.dev' }],
      destination: 'https://www.alessiogiacobbe.dev/:path*',
      permanent: true,
      locale: false,
    }]
  },
})
