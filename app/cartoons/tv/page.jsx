import { redirect } from "next/navigation";

export const metadata = { title: "Cartoon TV Series" };

export default function CartoonTvPage() {
  redirect("/new/cartoons");
}
