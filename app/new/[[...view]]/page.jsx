import NewCinemaApp from "../../components/new-cinema-app";

export const metadata = { title: "Situla" };

export default async function NewRoutePage({ params, searchParams }) {
  const resolvedParams = await params;
  const resolvedSearch = await searchParams;
  const parts = Array.isArray(resolvedParams?.view) ? resolvedParams.view : [];
  const view = parts[0] || "home";
  const query = String(resolvedSearch?.q || "").slice(0, 120);
  return <NewCinemaApp view={view} initialQuery={query} />;
}
