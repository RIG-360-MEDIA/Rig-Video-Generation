import { redirect } from "next/navigation";

export default function VoiceRedirect() {
  redirect("/?scene=voice");
}
