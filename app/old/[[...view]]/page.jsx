import SitulaApp from "../../components/situla-app";
import { redirect } from "next/navigation";

const OLD_VIEWS = new Set([
  "movies",
  "tv",
  "anime",
  "upcoming",
  "search",
  "saved",
  "settings",
  "cartoons",
  "profile",
  "login"
]);

export default async function OldRoutePage({ params }) {
  const resolved = await params;
  const parts = Array.isArray(resolved?.view) ? resolved.view : [];
  const view = OLD_VIEWS.has(parts[0]) ? parts[0] : "home";
  if (view === "cartoons") {
    if (parts[1] === "movies") return <SitulaApp key="old-cartoons-movies" view="cartoonMovies" />;
    if (parts[1] === "tv") return <SitulaApp key="old-cartoons-tv" view="cartoonTv" />;
  }
  if (view === "profile" || view === "login") {
    redirect(view === "profile" ? "/profile" : "/login");
  }
  return <SitulaApp key={"old-" + view} view={view} />;
}
