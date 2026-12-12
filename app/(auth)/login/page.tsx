"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, Suspense } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signInWithIdentifier } from "@/lib/actions/auth-extra";
import { loginSchema } from "@/lib/validation";
import { PasswordInput } from "@/components/password-input";
import { Button, Field, Input } from "@/components/ui";
import { PersonaSwitcher } from "@/components/persona-switcher";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: "", password: "", remember: false },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit(async (values) => {
        setError(null);
        const result = await signInWithIdentifier({
          identifier: values.identifier,
          password: values.password,
          remember: Boolean(values.remember),
        });
        if (result.error) {
          setError(result.error);
          return;
        }
        router.push(result.mustChangePassword ? "/first-password" : params.get("next") || "/dashboard");
        router.refresh();
      })}
    >
      <div className="pb-2">
        <h2 className="text-[28px] font-extrabold tracking-tight">Welcome back</h2>
        <p className="mt-1 text-sm text-muted">Sign in to continue to your workspace.</p>
      </div>
      <Field label="Email or username">
        <Input type="text" autoComplete="username" className="kagum-auth-input" {...form.register("identifier")} />
      </Field>
      <Field label="Password">
        <PasswordInput autoComplete="current-password" className="kagum-auth-input" {...form.register("password")} />
      </Field>
      <div className="flex items-center justify-between gap-3 text-sm">
        <label className="flex cursor-pointer items-center gap-2 text-secondary">
          <input type="checkbox" className="h-4 w-4 accent-primary" {...form.register("remember")} /> Remember me
        </label>
        <Link className="font-semibold text-primary" href="/forgot-password">
          Forgot password
        </Link>
      </div>
      {params.get("ended") === "1" ? <p className="text-sm text-secondary">Your session ended. Sign in again.</p> : null}
      {error ? <p className="text-sm text-error">{error}</p> : null}
      <Button className="w-full py-3 text-base" type="submit" disabled={form.formState.isSubmitting}>
        Log in <ArrowRight size={18} aria-hidden />
      </Button>
      <p className="text-center text-xs leading-relaxed text-muted">Without Remember me, the session ends after 30 minutes away or when the browser closes. With it, the session ends after 8 hours away.</p>
      <PersonaSwitcher />
    </form>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
