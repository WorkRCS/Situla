import NewCinemaApp from "../../components/new-cinema-app";
import NewTitleDetail from "../../components/new-title-detail";
import PlayerExperience from "../../watch/[imdbId]/player";
import SeriesMediaPlayer from "../../components/media-player";
import CartoonMediaPlayer from "../../components/cartoon-media-player";

export const metadata = { title: "Situla" };

export default async function NewRoutePage({ params, searchParams }) {
  const resolvedParams = await params;
  const resolvedSearch = await searchParams;
  const parts = Array.isArray(resolvedParams?.view) ? resolvedParams.view : [];
  const view = parts[0] || "home";
  const query = String(resolvedSearch?.q || "").slice(0, 120);
  if (parts[0] === "title" && parts.length === 3) {
    const [, kind, id] = parts;
    if (["movie", "tv", "anime", "cartoon_movie", "cartoon_tv"].includes(kind) && id) {
      return <NewCinemaApp view="detail"><NewTitleDetail kind={kind} id={id} /></NewCinemaApp>;
    }
  }
  if (parts[0] === "player") {
    const [, kind, id, first, second] = parts;
    if (kind === "movie" && id) return <PlayerExperience imdbId={id} newExperience />;
    if (kind === "tv" && id && first && second) {
      return <SeriesMediaPlayer kind="tv" tmdbId={id} season={first} episode={second} newExperience />;
    }
    if (kind === "anime" && id && first) {
      return <SeriesMediaPlayer kind="anime" malId={id} episode={first} audio={second || "sub"} newExperience />;
    }
    if (kind === "cartoon_movie" && id) return <CartoonMediaPlayer type="movie" tmdbId={id} newExperience />;
    if (kind === "cartoon_tv" && id && first && second) {
      return <CartoonMediaPlayer type="tv" tmdbId={id} seasonNumber={first} episodeNumber={second} newExperience />;
    }
  }
  return <NewCinemaApp view={view} initialQuery={query} />;
}
