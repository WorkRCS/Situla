import { redirect } from "next/navigation";

export const metadata = { title: "Movies" };

export default function MoviesPage() {
  redirect("/new/movies");
}
