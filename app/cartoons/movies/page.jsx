import { redirect } from "next/navigation";

export const metadata = { title: "Cartoon Movies" };

export default function CartoonMoviesPage() {
  redirect("/new/cartoons");
}
