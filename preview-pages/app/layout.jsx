import "./preview.css";
import Link from "next/link";
export const metadata = { title: "Ascend KV pool preview · vLLM Recipes" };
export default function Layout({ children }) {
  return <html lang="en"><body className="min-h-screen bg-background text-foreground antialiased">
    <nav className="border-b border-border py-4 px-5"><Link href="/" className="font-semibold">vLLM Recipes · Ascend KV pool preview</Link></nav>
    <main className="mx-auto w-full max-w-6xl px-4 py-7">{children}</main>
  </body></html>;
}
