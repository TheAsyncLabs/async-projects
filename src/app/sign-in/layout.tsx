import { Wordmark } from "@/components/shell";

export default function SignInLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <div className="mb-8">
        <Wordmark />
      </div>
      {children}
    </main>
  );
}
