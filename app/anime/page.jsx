import { redirect } from "next/navigation";

export const metadata = { title: "Anime" };

export default function AnimeCatalogPage() {
  redirect("/new/anime");
}
