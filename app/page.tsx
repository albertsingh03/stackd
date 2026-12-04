import { Dumbbell, ShieldCheck } from "lucide-react";
import WorkoutApp from "@/components/workout-app";
import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "./chatgpt-auth";

// Identity comes from the hosting platform's signed-in ChatGPT headers; the API routes enforce it again on every request.
export const dynamic = "force-dynamic";
export default async function Page() {
  const user = await getChatGPTUser();
  if (!user) {
    return <main className="signin-screen"><section className="signin-card">
      <span className="brand-mark"><Dumbbell size={26} strokeWidth={2.7} /></span>
      <h1>stackd<span className="brand-stop">.</span></h1>
      <p>Sign in to open your training log.</p>
      <a className="primary-button" href={chatGPTSignInPath("/")}>Sign in with ChatGPT</a>
      <span className="signin-note"><ShieldCheck size={15} />Your workouts stay private to your account.</span>
    </section></main>;
  }
  return <WorkoutApp account={{ name: user.displayName, email: user.email, signOutHref: chatGPTSignOutPath("/") }} />;
}
