import { redirect } from "next/navigation";

export const metadata = { title: "Cartoons" };

export default function CartoonsPage() {
  redirect("/new/cartoons");
}
