import { redirect } from "next/navigation";

export default function VoicesRedirect() {
  redirect("/?panel=voices");
}
