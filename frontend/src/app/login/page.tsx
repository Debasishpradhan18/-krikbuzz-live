import { Navbar } from '@/components/Navbar';
import { AuthForm } from '@/components/auth/AuthForm';

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />
      <main className="mx-auto flex max-w-7xl items-center justify-center px-4 py-12 sm:px-6">
        <AuthForm initialMode="login" />
      </main>
    </div>
  );
}
