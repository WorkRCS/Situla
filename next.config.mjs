/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ["mongoose"],
  async redirects() {
    return [
      // The /new route tree is the only customer-facing catalogue and watch UI.
      { source: "/old/:path*", destination: "/new", permanent: false },

      // Legacy catalogue and account bookmarks.
      { source: "/movies", destination: "/new/movies", permanent: false },
      { source: "/tv", destination: "/new/tv", permanent: false },
      { source: "/anime", destination: "/new/anime", permanent: false },
      { source: "/cartoons", destination: "/new/cartoons", permanent: false },
      { source: "/cartoons/movies", destination: "/new/cartoons", permanent: false },
      { source: "/cartoons/tv", destination: "/new/cartoons", permanent: false },
      { source: "/search", destination: "/new/search", permanent: false },
      { source: "/saved", destination: "/new/saved", permanent: false },
      { source: "/profile", destination: "/new/profile", permanent: false },
      { source: "/settings", destination: "/new/settings", permanent: false },
      { source: "/login", destination: "/new/login", permanent: false },
      { source: "/plans", destination: "/new", permanent: false },
      { source: "/upcoming", destination: "/new", permanent: false },

      // Legacy detail bookmarks.
      { source: "/tv/:tmdbId", destination: "/new/title/tv/:tmdbId", permanent: false },
      { source: "/anime/:malId", destination: "/new/title/anime/:malId", permanent: false },
      { source: "/cartoons/tv/:tmdbId", destination: "/new/title/cartoon_tv/:tmdbId", permanent: false },

      // Legacy watch bookmarks preserve the exact provider ID and episode selection.
      { source: "/watch/:imdbId", destination: "/new/player/movie/:imdbId", permanent: false },
      { source: "/watch/tv/:tmdbId/:season/:episode", destination: "/new/player/tv/:tmdbId/:season/:episode", permanent: false },
      { source: "/watch/anime/:malId/:episode/:audio", destination: "/new/player/anime/:malId/:episode/:audio", permanent: false },
      { source: "/cartoons/watch/movie/:tmdbId", destination: "/new/player/cartoon_movie/:tmdbId", permanent: false },
      { source: "/cartoons/watch/tv/:tmdbId/:seasonNumber/:episodeNumber", destination: "/new/player/cartoon_tv/:tmdbId/:seasonNumber/:episodeNumber", permanent: false }
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()"
          }
        ]
      },
      {
        source: "/new/player/:path*",
        headers: [
          {
            key: "Permissions-Policy",
            value: 'fullscreen=(self "https://vidly.pro"), autoplay=(self "https://vidly.pro"), picture-in-picture=(self "https://vidly.pro")'
          }
        ]
      }
    ];
  }
};

export default nextConfig;
