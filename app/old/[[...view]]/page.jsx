import { redirect } from "next/navigation";

export default async function OldRoutePage({ params, searchParams }) {
  const resolved = await params;
  const queryParams = await searchParams;
  const parts = Array.isArray(resolved?.view) ? resolved.view : [];
  const view = String(parts[0] || "");
  const subview = String(parts[1] || "");

  if (view === "profile") redirect("/new/profile");
  if (view === "login") redirect("/new/login");
  if (view === "cartoons") redirect("/new/cartoons");
  if (["movies", "tv", "anime", "saved", "settings"].includes(view)) {
    redirect("/new/" + view);
  }
  if (view === "search") {
    const query = typeof queryParams?.q === "string" ? queryParams.q.slice(0, 120) : "";
    redirect(query ? "/new/search?q=" + encodeURIComponent(query) : "/new/search");
  }
  if (view === "upcoming" || view === "plans") redirect("/new");

  // Legacy nested paths no longer render the retired interface.
  if (subview) redirect("/new");
  redirect("/new");
}
