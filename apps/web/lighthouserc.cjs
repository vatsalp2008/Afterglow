// Lighthouse CI (docs/benchmarks.md): the landing page and the Filter Lab, against the budgets
// below. CI's lighthouse job audits the build from a local server. With LIGHTHOUSE_URL set, it
// audits the site at that address instead: a deploy checks a version there before it goes live
// (ADR 0019).
const deployed = process.env.LIGHTHOUSE_URL;
const pages = (origin) => [new URL('/', origin).href, new URL('/lab/', origin).href];

// Cloudflare marks a version's own address noindex (an x-robots-tag header), so that search
// engines keep to the live site. Auditing such an address (LIGHTHOUSE_NOINDEX=1), every SEO audit
// but crawlability must pass, and the deploy checks the live address for the header instead.
const SEO_BUT_CRAWLABLE = [
  'document-title',
  'meta-description',
  'http-status-code',
  'link-text',
  'crawlable-anchors',
  'robots-txt',
  'hreflang',
  'canonical',
  'image-alt',
];
const seo =
  process.env.LIGHTHOUSE_NOINDEX === '1'
    ? Object.fromEntries(SEO_BUT_CRAWLABLE.map((id) => [id, ['error', { minScore: 1 }]]))
    : { 'categories:seo': ['error', { minScore: 1 }] };

module.exports = {
  ci: {
    collect: {
      ...(deployed ? { url: pages(deployed) } : { staticDistDir: './dist', url: pages('http://localhost') }),
      numberOfRuns: 3,
      settings: {
        preset: 'desktop',
        chromeFlags: '--use-angle=swiftshader --enable-unsafe-swiftshader',
      },
    },
    assert: {
      assertMatrix: [
        {
          matchingUrlPattern: '.*',
          assertions: {
            'categories:accessibility': ['error', { minScore: 1 }],
            'categories:best-practices': ['error', { minScore: 1 }],
            ...seo,
            'first-contentful-paint': ['error', { maxNumericValue: 1800, aggregationMethod: 'median' }],
            'largest-contentful-paint': ['error', { maxNumericValue: 2500, aggregationMethod: 'median' }],
            'cumulative-layout-shift': ['error', { maxNumericValue: 0.1, aggregationMethod: 'median' }],
          },
        },
        {
          // The landing page, wherever it's served from.
          matchingUrlPattern: '^https?://[^/]+/$',
          assertions: {
            'categories:performance': ['error', { minScore: 0.6, aggregationMethod: 'median-run' }],
            'user-timings:hero-start': ['error', { maxNumericValue: 2000, aggregationMethod: 'median' }],
          },
        },
        {
          matchingUrlPattern: '/lab/$',
          assertions: {
            'categories:performance': ['error', { minScore: 0.9, aggregationMethod: 'median-run' }],
          },
        },
      ],
    },
    upload: {
      target: 'filesystem',
      outputDir: './lighthouse',
    },
  },
};
