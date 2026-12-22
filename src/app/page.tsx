import { redirect } from 'next/navigation';

// Nothing to render here: without this, `next dev` reports the redirect as a failed instant page.
export const instant = false;

export default function Home() {
  redirect('/dashboard');
}
